import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { z } from 'zod';
import { normalizeCanvasDocument } from './canvas-document.js';
import { systemCanvasFont } from '../web/canvas-fonts.js';
import { quickPlanSchema, pagePlanBody, pageIllustrationSlots, frame, doodle } from './design-spec.js';
import { checkDesign } from './design-quality.js';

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
  return metrics(byFont);
}

function metrics(byFont=new Map()) {
  const cache=new WeakMap();
  return (run,width,size) => {
    if(!cache.has(run)){
      const widths=byFont.get(run.font+(run.bold?' Bold':''));
      const chars=segment(run.text.replace(/\r\n?/g,'\n'));
      const advances=chars.map(ch=>ch==='\t'?4:widths?.get(ch)??(/[a-z0-9 ]/i.test(ch) ? .76 : ch.length>1 ? 1.8 : 1));
      const words=[];
      let word=0;
      for(const [i,ch] of chars.entries()){
        if(/\s/.test(ch)){
          if(word)words.push(word);
          words.push(ch==='\n'?0:-advances[i]);word=0;
        }else word+=advances[i];
      }
      if(word)words.push(word);
      cache.set(run,{chars,advances,words,longest:Math.max(...words)});
    }
    const {chars,advances,words,longest}=cache.get(run);
    const limit=(width-4)/size;
    const splitByGrapheme=fullWidth.test(run.text)||longest>limit;
    let used=0,lines=1,orphan=0,tail=0;
    if(!splitByGrapheme){
      // Fabric wraps Latin copy on whitespace. Keep the source text intact.
      let spaces=0;
      for(const word of words){
        if(word===0){lines++;used=0;spaces=0;continue;}
        if(word<0){spaces-=word;continue;}
        if(used&&used+spaces+word>limit){lines++;used=0;spaces=0;}
        used+=word+spaces;spaces=0;
      }
    }else{
      for(const [i,ch] of chars.entries()){
        if(ch==='\n'){lines++;used=0;tail=0;continue;}
        if(used&&used+advances[i]>limit){
          lines++;used=0;tail=0;
          if(/^[\p{Pe}\p{Pf}\u3001\u3002\uff0c\uff01\uff1f,.;:!?]/u.test(ch))orphan++;
        }
        tail++;used+=advances[i];
      }
      if(!fullWidth.test(run.text))orphan+=3;
    }
    // Fabric multiplies font size by 1.13 before applying lineHeight.
    return {height:Math.ceil(size * 1.16 * (1 + (lines - 1) * run.lineHeight)) + 3,
      splitByGrapheme,lines,orphan:orphan+(lines>1&&tail===1?1:0)};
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
    textAlign:run.align || 'left', splitByGrapheme:run.splitByGrapheme??true, fill:run.fill || ink,
  }));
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
      const inset = block && treatment==='panels' ? 26 : 0;
      const gutter = block ? ({numbered:58,edge:18}[treatment] || 0) : 0;
      const textWidth = w-2*inset-gutter;
      const runs = (cells.get(key)||[]).map(run=>{
        let size=scaledSize(run,scale), fit=measure(run,textWidth,size);
        for(let d=1;fit.orphan && d<=3 && size-d>=23;d++){
          const next=measure(run,textWidth,size-d);
          if(next.orphan<fit.orphan){size-=d;fit=next;break;}
        }
        return {run:{...run,splitByGrapheme:fit.splitByGrapheme},size,...fit};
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

function grids(page,rows,cells,visibleArt,icons) {
  const active=rows.map(r=>({...r,cells:r.cells.filter(k=>cells.has(k)||visibleArt.has(k))})).filter(r=>r.cells.length);
  const stack=active.flatMap(r=>r.cells.map(key=>({cells:[key]})));
  if(page.composition)return [['requested',active],['stack',stack]];
  const blocks=[...cells.keys()].filter(k=>k.startsWith('block'));
  const title={cells:['title']};
  if(icons)return [['icons',[title,...blocks.map(key=>({cells:[key,'icon'+key.slice(-1)],firstShare:.66}))]]];
  if(!visibleArt.size)return [['type',stack]];
  if(page.layout==='sidebar'&&blocks.length&&visibleArt.has('image'))
    return [['sidebar',active.map(r=>r.cells.includes('image')?{...r,firstShare:.72}:r)]];
  if(visibleArt.size===1&&visibleArt.has('image')){
    const copy=blocks.map(key=>({cells:[key]}));
    const hero={cells:['image']};
    return [['hero',[title,hero,...copy]],['caption',[title,...copy,hero]],
      ...(blocks.length?[['split',[title,{cells:[blocks[0],'image'],firstShare:.49},...copy.slice(1)]]]:[])];
  }
  return [.55,.63,.47].map(share=>['paired',active.map(r=>({...r,firstShare:share}))]).concat([['stack',stack]]);
}

// Choose a grid and a type scale together. Keep the deck's type hierarchy and
// spacing; pay for shrinking, broken lines, small visible artwork and dead space.
const labelSize=run=>run.size;
function planPage({page,style,content,rows,visibleArt,measure,dimensions,index}) {
  const margin=({airy:96,compact:60}[style.density]||76), width=WIDTH-2*margin;
  const originalGap=({airy:48,compact:24}[style.density]||36);
  const cards=['cards','sidebar'].includes(page.layout);
  const treatment=page.composition?.treatment || (cards?'panels':style.nativeIcons?'numbered':'plain');
  const {kicker,footer,folio,cells}=content;

  const icons=!page.composition&&style.nativeIcons&&!visibleArt.size&&page.kind!=='cover';
  const choices=grids(page,rows,cells,visibleArt,icons);
  const scales=page.composition?[1,.9,.8,.7,.62]:visibleArt.size||icons?[1.08,1,.94,.88,.8,.7,.62]:[1.36,1.24,1.12,1,.94,.88,.8,.7,.62];
  const candidates=[];
  for(const scale of scales){
    const gap=Math.round(originalGap*Math.min(1.2,scale));
    const headH=kicker?measure(kicker,width,labelSize(kicker)).height+gap:0;
    const footerW=width-160, footH=Math.max(footer?measure(footer,footerW,labelSize(footer)).height:0,measure(folio,140,24).height);
    const start=margin+headH,end=HEIGHT-margin-footH-gap;
    for(const [name,grid] of choices){
      const bands=arrange({rows:grid,cells,measure,width,gap,scale,treatment,
        imageDimensions:key=>key.startsWith('icon') ? .8 : dimensions(key)});
      const used=bands.reduce((n,b)=>n+b.h,0)+(bands.length-1)*gap;
      const free=end-start-used;
      if(free<0)continue;
      const growth=bands.reduce((sum,b)=>sum+b.ideal-b.h,0);
      const expand=Math.min(growth,free*(page.composition?.imageWeight??1));
      const empty=(free-expand)/(end-start);
      let score=100-90*Math.max(0,1-scale)-28*Math.max(0,scale-1)-80*Math.max(0,empty-.16);
      for(const b of bands){
        const height=b.h+(growth?expand*(b.ideal-b.h)/growth:0);
        for(const it of b.items){
          for(const {run,orphan,lines} of it.runs){
            score-=12*orphan;
            if(run.bold&&run.binding==='body')score-=6*(lines-run.text.split('\n').length);
          }
          if(it.image&&!icons){
            const ratio=dimensions(it.key);
            const visible=Math.min(it.w,height/ratio);
            score+=45*visible**2*ratio/(width*(end-start));
            score-=8*(1-visible**2*ratio/(it.w*height));
          }
        }
      }
      if(name==='stack')score-=page.composition?28:12;
      if(name==='hero'&&page.kind==='cover')score+=3;
      if(name==='caption'&&page.kind!=='cover')score+=2;
      candidates.push({scale,gap,bands,start,footH,footerW,free,score,name});
    }
  }
  if(!candidates.length)throw new DesignLayoutError('Page '+(index+1)+' exceeds readable capacity. Shorten the copy or split it across pages, then retry.');
  candidates.sort((a,b)=>b.score-a.score);
  return {candidates,margin,width,originalGap,treatment,kicker,footer,folio,measure,page,style,visibleArt,index};
}

// Use a single scale for comparable interior pages when all of them fit.
// Dense outliers may depart from it rather than shrinking every other page.
function deckScales(layouts){
  const groups=new Map(),scales=new Map();
  for(const page of layouts){
    if(page.page.composition||page.page.kind==='cover')continue;
    const key=page.treatment+':'+page.visibleArt.size;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(page);
  }
  for(const peers of groups.values()){
    if(peers.length<2)continue;
    const options=new Set(peers.flatMap(p=>p.candidates.map(c=>c.scale)));
    const cost=scale=>peers.reduce((total,{candidates})=>{
      const match=candidates.find(c=>c.scale===scale);
      return total+(match?Math.min(12,candidates[0].score-match.score):12);
    },0);
    const [best]=[...options].sort((a,b)=>cost(a)-cost(b));
    for(const peer of peers)scales.set(peer,best);
  }
  return scales;
}

function drawPage(layout,preferred){
  const {candidates,margin,width,originalGap,treatment,kicker,footer,folio,measure,page,style,visibleArt,index}=layout;
  const chosen=candidates.find(c=>c.scale===preferred&&c.score>=candidates[0].score-10)??candidates[0];
  const {scale,gap,bands,start,footH,footerW}=chosen;
  let free=chosen.free;
  const objects=[], boxes=new Map();
  const rect=(left,top,width,height,fill,extra={})=>objects.push(editable('Rect',{left,top,width,height,fill,...extra}));
  if(!page.composition)objects.push(...frame(style));
  if(kicker)kicker.splitByGrapheme=measure(kicker,width,labelSize(kicker)).splitByGrapheme;
  if(footer)footer.splitByGrapheme=measure(footer,footerW,labelSize(footer)).splitByGrapheme;
  if(kicker)putText(objects,kicker,margin,margin,width,start-margin-gap,labelSize(kicker),style.ink);
  const growth=bands.map(b=>b.ideal-b.h);
  const totalGrowth=growth.reduce((a,b)=>a+b,0);
  const expand=Math.min(totalGrowth,free*(page.composition?.imageWeight??1));
  if(totalGrowth)bands.forEach((b,i)=>{b.h+=expand*growth[i]/totalGrowth});
  free-=expand;
  const extraGap=Math.min(free/Math.max(1,bands.length-1),originalGap*.75);
  free-=extraGap*(bands.length-1);
  let y=start+free*({bottom:1,center:.5,top:0}[page.composition?.anchor]??(page.composition?0:.45));
  if(!page.composition&&!visibleArt.size&&style.motif!=='notebook'&&y-start>48)
    rect(margin,y-38,page.kind==='cover'?136:76,9,style.accent);
  for(const band of bands) {
    for(const it of band.items) {
      const x=margin+it.x;
      if(it.key.startsWith('icon')){
        if(it.w>=240&&band.h>=205)objects.push(...doodle(style,Number(it.key.slice(-1))-1,x+(it.w-235)/2,y+(band.h-170)/2));
        continue;
      }
      if(it.image){boxes.set(it.key,{left:x,top:y,width:it.w,height:band.h});continue;}
      if(it.key.startsWith('block')) {
        if(treatment==='panels'){
          rect(x,y,it.w,band.h,style.secondary,{opacity:.4,rx:22,ry:22,name:'canvas_card_background'});
          if(!page.composition&&!visibleArt.size)rect(x,y+24,5,Math.min(48,band.h-24),style.accent);
        }
        if(treatment==='edge')rect(x,y,5,it.h,style.accent);
        if(treatment==='numbered'){
          const num=textRun(it.key.slice(-1),'kicker','Georgia',33,{bold:true});
          putText(objects,num,x,y,48,44,33,style.ink);
        }
      }
      let top=y+it.inset+(page.composition?0:(band.h-it.h)/2);
      for(const {run,height,size} of it.runs){
        putText(objects,run,x+it.inset+it.gutter,top,it.textWidth,height,size,style.ink);
        top+=height+10;
      }
    }
    y+=band.h+gap+extraGap;
  }
  const footY=HEIGHT-margin-footH;
  rect(margin,footY-12,width,2,style.accent);
  if(footer)putText(objects,footer,margin,footY,footerW,footH,labelSize(footer),style.ink);
  putText(objects,folio,WIDTH-margin-140,footY,140,footH,24,style.ink);
  const canvas=normalizeCanvasDocument({version:1,width:WIDTH,height:HEIGHT,background:style.background,objects,designPrompt:style.direction||style.artwork});
  const expected=[kicker,...bands.flatMap(b=>b.items.flatMap(it=>[
    ...(it.key.startsWith('block')&&treatment==='numbered'?[{text:it.key.slice(-1)}]:[]),
    ...it.runs.map(r=>r.run)])),footer,folio].filter(Boolean).map(r=>r.text);
  const quality=checkDesign(canvas,{images:[...boxes.values()],expected,palette:[style.ink,style.muted,style.accent]});
  if(quality.issues.length)throw new DesignLayoutError('Page '+(index+1)+' failed layout checks: '+quality.issues.join(', '));
  return {canvas,boxes,quality:{...quality,scale,candidates:candidates.length,score:chosen.score,layout:chosen.name,images:boxes.size}};
}

function prepare(plan,artwork) {
  const bySlot=new Map(artwork.map(ref=>[ref.slot,ref]));
  const art=[], pages=plan.pages.map((page,index)=>{
    const content=pageContent(page,plan.style,index,plan.pages.length);
    const slots=pageIllustrationSlots(page).map(item=>{
      const slot={...item,page:index,slot:art.length};art.push(slot);return slot;
    });
    return {page,index,content,slots,rows:rowsFor(page,content.cells,slots)};
  });
  const runs=pages.flatMap(({content:c})=>[...c.cells.values()].flat().concat(c.kicker,c.footer,c.folio).filter(Boolean));
  return {plan,bySlot,pages,art,runs};
}

function compose({plan,bySlot,pages,art},measure) {
  const diagnostics=[];
  const layouts=pages.map(({page,index,content,slots,rows})=>{
    const assigned=new Map(slots.filter(a=>bySlot.has(a.slot)).map(a=>[a.key,bySlot.get(a.slot)]));
    return planPage({page,index,style:plan.style,content,rows,visibleArt:assigned,measure,
      dimensions:key=>{const ref=assigned.get(key);return Math.min(1.7,ref.height/ref.width)}});
  });
  const preferred=deckScales(layouts);
  const slides=pages.map(({page,index,slots})=>{
    const layout=layouts[index];
    const {canvas,boxes,quality}=drawPage(layout,preferred.get(layout));
    diagnostics.push(quality);
    for(const item of slots) item.box=boxes.get(item.key);
    return {kind:page.kind,title:page.title,body:pagePlanBody(page),note:'',sourceIds:page.sourceIds,imageSourceId:null,canvas};
  });
  return {draft:{title:plan.title,alternatives:[],body:plan.caption,tags:plan.tags,slides},art,diagnostics};
}

export async function composeCloudPlan(plan,artwork=[]) {
  const input=prepare(plan,artwork);
  return compose(input,await measureRuns(input.runs));
}

function sheetSlots(plan) {
  return plan.pages.flatMap(pageIllustrationSlots).map((_,slot)=>({slot,width:4,height:3}));
}

function desktop(result) {
  const pages=result.draft.slides.map(({canvas},slideIndex)=>({
    slideIndex,canvas,assets:{},slots:canvas.objects.filter(o=>o.type==='Textbox').map(o=>({
      objectId:o.id,field:o.binding,height:o.height,width:o.width,minFontSize:Math.min(o.fontSize,23),
    })),
  }));
  return {...result,pages};
}

export async function composeDesktopPlan(plan) {
  return desktop(await composeCloudPlan(plan,sheetSlots(plan)));
}

// Synchronous callers can draft without loading font metrics. Production uses
// the same measured pipeline on both hosts.
export function composeQuickPlan(plan) {
  return desktop(compose(prepare(plan,sheetSlots(plan)),metrics()));
}
