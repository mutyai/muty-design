import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { z } from 'zod';
import { normalizeCanvasDocument } from '../server/canvas-document.js';
import { systemCanvasFont } from '../web/canvas-fonts.js';
import { quickPlanSchema } from '../server/quick-design-plan.js';

const oldPage = quickPlanSchema.shape.pages.element;
const oldStyle = quickPlanSchema.shape.style;
const cell = z.enum(['title', 'image', 'block1', 'block2', 'block3', 'art1', 'art2', 'art3']);
const row = z.object({
  cells: z.array(cell).min(1).max(3),
  firstShare: z.number().min(.28).max(.72).optional().describe('Width fraction of the first cell in a two-column row.'),
}).strict();
const composition = z.object({
  rows: z.array(row).min(1).max(8).describe('Top to bottom. In each row, cells read left to right. Use title once; block1..3 = heading and body; image = page picture; art1..3 = block pictures. Use each relevant cell once.'),
  titleAlign: z.enum(['left','center','right']).optional(),
  treatment: z.enum(['plain','numbered','edge','panels']).optional().describe('Treatment of text blocks on this page.'),
  imageWeight: z.number().min(.2).max(1).optional().describe('Share of spare height allocated to artwork. Use 1 for a photo-led page.'),
  anchor: z.enum(['top','center','bottom']).optional().describe('Position of the composed rows in spare vertical space.'),
}).strict();

export const cloudDesignPlan = quickPlanSchema.extend({
  style: oldStyle.extend({
    titleFont: z.enum([...oldStyle.shape.titleFont.options,systemCanvasFont]).default(systemCanvasFont),
    motif: oldStyle.shape.motif.optional().describe('Optional legacy decoration hint.'),
    direction: z.string().max(300).optional().describe('The visual direction chosen for this brief: audience, tone, hierarchy and role of images.'),
    density: z.enum(['airy','balanced','compact']).optional(),
    titleSize: z.number().int().min(56).max(112).optional(),
  }),
  pages: z.array(oldPage.extend({ composition: composition.optional() })).min(1).max(15),
});

export class DesignLayoutError extends Error {}
const WIDTH = 1080, HEIGHT = 1440;
const graphemes = new Intl.Segmenter(undefined, {granularity:'grapheme'});
const segment = text => Array.from(graphemes.segment(text), part => part.segment);
const fullWidth = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Extended_Pictographic}\u3000-\u303f\uff01-\uff60]/u;
const escapeMarkup = value => value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');

// Pango (already shipped with Sharp) measures advances between two fixed markers,
// including spaces and narrow/wide Latin letters. Ideographs occupy one em.
// Cache only for this design; no user copy is retained between requests.
async function measureRuns(runs) {
  const byFont = new Map();
  for (const {text, font, bold} of runs) {
    const key = font + (bold ? ' Bold' : '');
    if (!byFont.has(key)) byFont.set(key, new Map());
    for (const ch of segment(text)) {
      if (!fullWidth.test(ch) && !/[\r\n\t]/.test(ch)) byFont.get(key).set(ch, 0);
    }
  }
  for (const [font, widths] of byFont) {
    const measure = async str => (await sharp({text:{text:escapeMarkup(str),font:font+' 100',dpi:72}}).metadata()).width;
    // Minimal server images may lack this font. Use a conservative advance in that case.
    const base = await measure('||').catch(() => null);
    const keys = [...widths.keys()];
    for (let start = 0; start < keys.length; start += 16) {
      await Promise.all(keys.slice(start,start+16).map(async ch => {
        const ink = base === null ? null : await measure('|'+ch+'|').catch(() => null);
        const advance = ink === null ? (/^\s$/u.test(ch) ? .5 : 1.1) : (ink - base) / 100;
        // Cloud and editor can resolve different fallback fonts.
        const floor = /[A-Z]/.test(ch) ? .72 : /[a-z0-9]/.test(ch) ? .55 : .32;
        widths.set(ch, Math.max(floor, advance * 1.09));
      }));
    }
  }
  return (run, width, size) => {
    const widths = byFont.get(run.font + (run.bold ? ' Bold' : ''));
    let used = 0, lines = 1;
    for (const ch of segment(run.text.replace(/\r\n?/g,'\n'))) {
      if (ch === '\n') { lines++; used = 0; continue; }
      const advance = (ch === '\t' ? 4 : widths.get(ch) ?? (ch.length > 1 && !fullWidth.test(ch) ? 1.8 : 1.05)) * size;
      if (used && used + advance > width - 3) { lines++; used = 0; }
      used += advance;
    }
    // Fabric multiplies font size by 1.13 before applying lineHeight.
    return Math.ceil(size * 1.16 * (1 + (lines - 1) * run.lineHeight)) + 3;
  };
}

function textRun(text, binding, font, size, options = {}) {
  return {text, binding, font, size, lineHeight:1.24, ...options};
}

function editable(type, properties) {
  return {type, id:randomUUID(), originX:'left',originY:'top', ...properties};
}

function putText(objects, run, x, y, width, height, size, ink) {
  objects.push(editable('Textbox', {
    text:run.text, binding:run.binding, role:run.binding === 'title' ? 'title' : 'body',
    left:x, top:y, width, height, fontFamily:run.font, fontSize:size,
    fontWeight:run.bold ? 'bold' : 'normal', lineHeight:run.lineHeight,
    textAlign:run.align || 'left', splitByGrapheme:true, fill:run.fill || ink,
  }));
}

function illustrationSlots(page) {
  const blocks = page.blocks.flatMap((b,i) => b.imageBrief ? [{key:'art'+(i+1),brief:b.imageBrief}] : []);
  const main = page.imageBrief ? [{key:'image',brief:page.imageBrief}] : [];
  if (page.composition) return [...main,...blocks];
  // Existing tool clients assigned cover and body uploads in these orders.
  return page.kind === 'cover' ? [...main,...blocks].slice(0,1) : blocks.length ? blocks : main;
}

function pageContent(page, style, index, count) {
  const sans = systemCanvasFont, titleFont = style.titleFont;
  const run = (value, binding, font, size, opts) => value.trim() ? [textRun(value,binding,font,size,opts)] : [];
  const cells = new Map();
  if (!page.title.trim()) throw new DesignLayoutError('Supply a visible title for page '+(index+1)+'.');
  cells.set('title',run(page.title,'title',titleFont,style.titleSize || (page.kind==='cover'?94:76),{bold:true,lineHeight:1.12,align:page.composition?.titleAlign}));
  page.blocks.forEach((block,i) => {
    const content = [...run(block.heading,'body',titleFont,45,{bold:true,lineHeight:1.15}),...run(block.body,'body',sans,35)];
    if (content.length) cells.set('block'+(i+1),content);
  });
  const kicker = run(page.kicker,'kicker',sans,27,{fill:style.muted})[0];
  const footer = run(page.footer,'footer',sans,27)[0];
  const folio = textRun((index+1)+' / '+count,'pageNumber',sans,24,{align:'right',fill:style.muted});
  return {cells,kicker,footer,folio};
}

function rowsFor(page, cells, slots) {
  const keys = new Set([...cells.keys(),...slots.map(a=>a.key)]);
  if (page.composition) {
    const rows = page.composition.rows;
    const supplied = rows.flatMap(r=>r.cells);
    if (new Set(supplied).size!==supplied.length || supplied.length!==keys.size || supplied.some(key=>!keys.has(key)))
      throw new DesignLayoutError('Include the title and each nonempty text block and picture exactly once in composition.rows.');
    return rows;
  }
  const rows = [{cells:['title']}];
  const blocks = [...cells.keys()].filter(key=>key!=='title');
  for (const key of blocks) {
    const art = 'art'+key.slice(-1);
    rows.push({cells:keys.has(art) ? [key,art] : [key]});
  }
  for (const {key} of slots) if (!rows.some(r=>r.cells.includes(key))) {
    if(page.layout==='sidebar' && blocks.length) rows[1].cells.push(key);
    else rows.push({cells:[key]});
  }
  return rows;
}

const scaledSize = (run, scale) => Math.max(run.binding==='title'?42:23, Math.round(run.size*scale));
function arrange({rows, cells, measure, width, gap, scale, treatment, imageDimensions}) {
  return rows.map(row => {
    const space = width-gap*(row.cells.length-1);
    let x = 0;
    const items = row.cells.map((key,index) => {
      const w = row.cells.length===2 && row.firstShare ? space*(index===0 ? row.firstShare : 1-row.firstShare) : space/row.cells.length;
      const block = key.startsWith('block');
      const inset = block && treatment==='panels' ? 18 : 0;
      const gutter = block ? ({numbered:58,edge:18}[treatment] || 0) : 0;
      const textWidth = w-2*inset-gutter;
      const runs = (cells.get(key)||[]).map(run=>{
        const size=scaledSize(run,scale);
        return {run,size,height:measure(run,textWidth,size)};
      });
      const image = !cells.has(key);
      const h = image ? Math.min(150, w * imageDimensions(key)) : 2*inset + runs.reduce((sum,r)=>sum+r.height,0)+Math.max(0,runs.length-1)*10;
      const item={key,x,w,h,runs,inset,gutter,textWidth,image};
      x+=w+gap;return item;
    });
    const h=Math.max(...items.map(it=>it.h));
    const ideal=Math.max(h,...items.filter(it=>it.image).map(it=>it.w*imageDimensions(it.key)));
    return {items,h,ideal};
  });
}

function drawPage({page,style,content,rows,visibleArt,measure,dimensions,index}) {
  const margin=({airy:96,compact:60}[style.density]||76), width=WIDTH-2*margin;
  const originalGap=({airy:48,compact:24}[style.density]||36);
  const treatment=page.composition?.treatment || (page.layout==='cards'?'panels':style.nativeIcons?'numbered':'plain');
  const {kicker,footer,folio,cells}=content;
  const activeRows=rows.map(r=>({...r,cells:r.cells.filter(k=>cells.has(k)||visibleArt.has(k))})).filter(r=>r.cells.length);
  let chosen;
  const stacked=activeRows.flatMap(r=>r.cells.map(key=>({cells:[key]})));
  // Preserve the requested grid if possible. Try wider text before the smallest type.
  for(const scale of [1,.9,.8,.7,.62]) {
    for(const grid of (scale<=.8?[activeRows,stacked]:[activeRows])) {
      const gap=Math.round(originalGap*scale);
      const headH=kicker?measure(kicker,width,scaledSize(kicker,scale))+gap:0;
      const footerW=width-160, footH=Math.max(footer?measure(footer,footerW,scaledSize(footer,scale)):0,measure(folio,140,24));
      const start=margin+headH,end=HEIGHT-margin-footH-gap;
      const bands=arrange({rows:grid,cells,measure,width,gap,scale,treatment,imageDimensions:dimensions});
      const used=bands.reduce((n,b)=>n+b.h,0)+(bands.length-1)*gap;
      if(used<=end-start){chosen={scale,gap,bands,start,footH,footerW,free:end-start-used};break;}
    }
    if(chosen) break;
  }
  if(!chosen)throw new DesignLayoutError('Page '+(index+1)+' exceeds readable capacity. Shorten the copy or split it across pages, then retry.');
  const {scale,gap,bands,start,footH,footerW}=chosen;
  let free=chosen.free;
  const objects=[], boxes=new Map();
  const rect=(left,top,width,height,fill,extra={})=>objects.push(editable('Rect',{left,top,width,height,fill,...extra}));
  if (!page.composition && style.motif==='bold') rect(0,0,WIDTH,16,style.accent);
  if (!page.composition && style.motif==='notebook') {
    rect(28,30,WIDTH-56,HEIGHT-60,'transparent',{stroke:style.muted,strokeWidth:2,rx:24,ry:24});
  }
  if(kicker)putText(objects,kicker,margin,margin,width,start-margin-gap,scaledSize(kicker,scale),style.ink);
  const growth=bands.map(b=>b.ideal-b.h);
  const totalGrowth=growth.reduce((a,b)=>a+b,0);
  const expand=Math.min(totalGrowth,free*(page.composition?.imageWeight??1));
  if(totalGrowth)bands.forEach((b,i)=>{b.h+=expand*growth[i]/totalGrowth});
  free-=expand;
  const extraGap=Math.min(free/Math.max(1,bands.length-1),originalGap*.75);
  free-=extraGap*(bands.length-1);
  let y=start+free*({bottom:1,center:.5}[page.composition?.anchor]??0);
  for(const band of bands) {
    for(const it of band.items) {
      const x=margin+it.x;
      if(it.image){boxes.set(it.key,{left:x,top:y,width:it.w,height:band.h});continue;}
      if(it.key.startsWith('block')) {
        if(treatment==='panels')rect(x,y,it.w,band.h,style.secondary,{opacity:.22});
        if(treatment==='edge')rect(x,y,5,it.h,style.accent);
        if(treatment==='numbered'){
          const num=textRun(it.key.slice(-1),'kicker','Georgia',33,{bold:true});
          putText(objects,num,x,y,48,44,33,style.ink);
        }
      }
      let top=y+it.inset;
      for(const {run,height,size} of it.runs){
        putText(objects,run,x+it.inset+it.gutter,top,it.textWidth,height,size,style.ink);
        top+=height+10;
      }
    }
    y+=band.h+gap+extraGap;
  }
  const footY=HEIGHT-margin-footH;
  rect(margin,footY-12,width,2,style.accent);
  if(footer)putText(objects,footer,margin,footY,footerW,footH,scaledSize(footer,scale),style.ink);
  putText(objects,folio,WIDTH-margin-140,footY,140,footH,24,style.ink);
  return {canvas:normalizeCanvasDocument({version:1,width:WIDTH,height:HEIGHT,background:style.background,objects,designPrompt:style.direction||style.artwork}),boxes};
}

export async function composeCloudPlan(plan, artwork=[]) {
  const bySlot=new Map(artwork.map(ref=>[ref.slot,ref]));
  const art=[], pages=plan.pages.map((page,index)=>{
    const content=pageContent(page,plan.style,index,plan.pages.length);
    const slots=illustrationSlots(page).map(item=>{
      const slot={...item,page:index,slot:art.length};art.push(slot);return slot;
    });
    return {page,index,content,slots,rows:rowsFor(page,content.cells,slots)};
  });
  const measure=await measureRuns(pages.flatMap(({content:c})=>[...c.cells.values()].flat().concat(c.kicker,c.footer,c.folio).filter(Boolean)));
  const slides=pages.map(({page,index,content,slots,rows})=>{
    const assigned=new Map(slots.filter(a=>bySlot.has(a.slot)).map(a=>[a.key,bySlot.get(a.slot)]));
    const {canvas,boxes}=drawPage({page,index,style:plan.style,content,rows,visibleArt:assigned,measure,
      dimensions:key=>{const ref=assigned.get(key);return Math.min(1.7,ref.height/ref.width)}});
    for(const item of slots) item.box=boxes.get(item.key);
    return {kind:page.kind,title:page.title,body:page.blocks.map(b=>[b.heading,b.body].filter(Boolean).join('\n')).filter(Boolean).join('\n'),note:'',sourceIds:page.sourceIds,imageSourceId:null,canvas};
  });
  return {draft:{title:plan.title,alternatives:[],body:plan.caption,tags:plan.tags,slides},art};
}
