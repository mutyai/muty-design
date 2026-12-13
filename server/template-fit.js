import {referenceGuide,referenceDirection,styleRule,verifyReference} from '../cloud/restyle-guide.js';
import {fitPhoto} from '../cloud/photo-fit.js';
import {canvasDimensions,canvasRatio,canvasLayoutDistance,canReuseCanvasRatio,resizeCanvasLayout} from '../web/canvas-limits.js';
// Both creation and canvas editing trial the same editable masters before requesting AI.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {z} from 'zod';
import {readTemplate,prepareTemplate,templateImage,templateThumbnail} from './template-library.js';
import {masterCanvas,templateDocument,imageNode} from './canvas-templates.js';
import {canvasObjects,canvasAsset} from './canvas-document.js';
import {fitTemplateDocuments,renderCanvasPages} from './render-canvas.js';

// A cloud master has a published preview. Personal and built-in masters use their editable layers.
export async function templateReferenceImage(templateId,variantId){
  const {previewImage,page}=await templateThumbnail({templateId,variantId});
  if(previewImage)return Buffer.from(previewImage.split(',')[1],'base64');
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'muty-reference-'));
  try{
    const filename=path.join(dir,'page.png');
    await renderCanvasPages(null,[page],[filename],{width:480,resolveAsset:ref=>page.assets[JSON.stringify(ref)]});
    return await fs.readFile(filename);
  }finally{await fs.rm(dir,{recursive:true,force:true});}
}

// Both generators use these constraints even though they produce different kinds of layers.
export function referenceColors(guide){
  const color=z.string().regex(/^#[a-f0-9]{6}$/i);
  return {
    background:/^#[a-f0-9]{6}$/i.test(guide.background)?z.literal(guide.background):color,
    ink:guide.inks.length?z.enum(guide.inks):color,
    panel:guide.panelColors.length?z.enum(guide.panelColors):color,
  };
}

function bounds(o){
  return [o.left,o.top,o.width*(o.scaleX||1),o.height*(o.scaleY||1)].map(Math.round);
}
const profiles=new Map();
export async function planningDirection(templateId){
  if(!templateId)return '';
  const entry=await readTemplate(templateId);
  return referenceDirection(suiteProfile(entry).variants.map(v=>v.master));
}

function suiteProfile(entry){
  const key=JSON.stringify([entry.id,entry.version,entry.updatedAt]);
  if(profiles.has(key))return profiles.get(key);
  const variants=entry.variants.map((v,index)=>{
    const canvas=masterCanvas(entry,v,index);
    const nodes=canvasObjects(canvas);
    const body=nodes.filter(o=>o.binding==='body'||v.slots?.some(s=>s.objectId===o.id&&s.field==='body'));
    const capacity=body.reduce((sum,o)=>sum+o.width*o.height/Math.max(28,o.fontSize||32)**2,0);
    const text=nodes.filter(o=>o.text);
    // Keep the spatial cues of this particular master when its text slots are too small.
    const panels=canvas.objects.filter(o=>o.type==='Rect'&&o.visible!==false&&o.opacity!==0&&o.fill!=='transparent')
      .map(o=>({box:bounds(o),fill:typeof o.fill==='string'?o.fill:o.fill?.colorStops?.map(stop=>stop.color)}))
      .sort((a,b)=>b.box[2]*b.box[3]-a.box[2]*a.box[3]).slice(0,4);
    const textSlots=text.filter(o=>['title','body'].includes(o.binding)||v.slots?.some(s=>s.objectId===o.id&&['title','body'].includes(s.field)));
    const inks=[...new Set(text.filter(o=>o.visible!==false&&o.opacity!==0).map(o=>o.fill).filter(fill=>typeof fill==='string'&&/^#[a-f0-9]{6}$/i.test(fill)))].slice(0,12);
    const panelColors=[...new Set(panels.map(p=>p.fill).filter(fill=>typeof fill==='string'&&/^#[a-f0-9]{6}$/i.test(fill)))];
    const guide={width:canvas.width,height:canvas.height,background:canvas.background,inks,panelColors,panels,text:textSlots.slice(0,4).map(o=>({
      role:o.binding||v.slots?.find(s=>s.objectId===o.id)?.field,box:bounds(o),font:o.fontFamily,size:o.fontSize,ink:o.fill,align:o.textAlign
    })),artwork:canvas.objects.filter(o=>o.type==='Image').slice(0,6).map(bounds)};
    return {master:referenceGuide(canvas),id:v.id,number:index+1,kind:v.kind,capacity,guide,description:[v.name,v.id,...text.map(o=>o.text)].join(' '),
      style:{background:canvas.background,colors:[...new Set(nodes.map(o=>o.fill).filter(x=>typeof x==='string'&&x.startsWith('#')))].slice(0,8),
        typography:text.slice(0,5).map(o=>[o.fontFamily,o.fontSize,o.fill]),margins:text.slice(0,3).map(o=>[Math.round(o.left),Math.round(o.top)])}};
  });
  const common=values=>{
    const counts=new Map();
    for(const value of values)counts.set(value,(counts.get(value)||0)+1);
    return [...counts.keys()].sort((a,b)=>counts.get(b)-counts.get(a)).slice(0,8);
  };
  const styles=variants.map(v=>v.style);
  const style={backgrounds:common(styles.map(s=>s.background)),palette:common(styles.flatMap(s=>s.colors)),
    typography:common(styles.flatMap(s=>s.typography.map(t=>JSON.stringify(t)))),
    textOrigins:common(styles.flatMap(s=>s.margins.map(m=>m.join(','))))};
  const profile={variants,style:JSON.stringify(style)};
  if(profiles.size>=48)profiles.delete(profiles.keys().next().value);
  profiles.set(key,profile);
  return profile;
}
const structures=[/\u8def\u7ebf|\u6b65\u9aa4|\u6d41\u7a0b|step|route|flow/i,/\u6e05\u5355|\u8981\u70b9|\u5217\u8868|checklist|list|points/i,/\u5bf9\u7167|\u5bf9\u6bd4|comparison|compare/i];
export async function trialTemplate(project,templateId,indices,{canvas=false,entry,signal,size=canvasDimensions(canvasRatio(project.draft?.slides[0]?.canvas))}={}){
  entry??=await readTemplate(templateId);
  const {variants,style}=suiteProfile(entry);
  const draft=structuredClone(project.draft);

  const pages=new Map();
  const pending=[];
  const guides=new Map();
  for(const index of indices){
    const slide=draft.slides[index],original=canvas?canvasObjects(slide.canvas):[];
    if(canvas){
      for(const field of ['title','body','note']){
        const parts=original.filter(o=>o.binding===field&&typeof o.text==='string');
        slide[field]=parts.map(o=>o.text).join(parts.every(o=>o.bindingJoin==='concat')?'':'\n');
      }
    }else{
      delete slide.canvas;
    }
    const structure=structures.find(re=>re.test([slide.title,project.outline?.pages?.[index]?.expression,slide.body].join(' ')));
    const rank=v=>(v.kind===slide.kind?4:0)+(structure?.test(v.description)?3:0)-Math.abs(Math.log((v.capacity+1)/(slide.body.length+1)));
    const target=canvas?canvasDimensions(canvasRatio(slide.canvas)):size;
    const distance=v=>canvasLayoutDistance(v.guide,target);
    const candidates=variants.filter(v=>variants.length===1||v.kind===slide.kind||(slide.kind!=='cover'&&v.kind!=='cover')).sort((a,b)=>distance(a)-distance(b)||rank(b)-rank(a));
    const anchor=candidates[0]||variants[0];
    guides.set(index,{master:anchor.master,variantId:anchor.id,number:anchor.number,background:anchor.guide.background,inks:anchor.guide.inks,panelColors:anchor.guide.panelColors,
      instructions:styleRule+' '+(!canReuseCanvasRatio(anchor.guide,target)?'The canvas aspect ratios differ significantly. Keep the reference palette, typography, and signature elements, then recompose for the target canvas. ':'Follow the reference composition, typographic hierarchy, palette, text and image positions, and negative space. Preserve its signature design elements and adapt the layout to the target size and content. ')+
        'Reference page geometry and style: '+JSON.stringify(anchor.guide)+'. Shared design style: '+style});
    // Free text and grouped artwork need unrestricted placement to preserve the edit.
    if(original.some(o=>o.type==='Group'||o.text&&!['body','title','note','kicker','footer','pageNumber'].includes(o.binding)))continue;
    pending.push({index,slide,original,target,candidates:candidates.filter(v=>canReuseCanvasRatio(v.guide,target))});
  }
  while(pending.some(p=>p.candidates.length&&!pages.has(p.index))){
    signal?.throwIfAborted();
    const batch=[];
    for(const p of pending){
      if(pages.has(p.index)||!p.candidates.length)continue;
      const v=p.candidates.shift();
      const preview=await prepareTemplate({...project,draft},{templateId,variantId:v.id,slideIndex:p.index,measure:false,loadAssets:false},entry);
      const page=preview.pages[0],nodes=canvasObjects(page.canvas);
      const bound=field=>nodes.filter(o=>o.binding===field);
      if(['title','body','note'].some(k=>bound(k).map(o=>o.text).join('')!==(p.slide[k]||'')))continue;
      let compatible=true;
      for(const field of canvas?['kicker','footer','pageNumber']:[]){
        const old=p.original.filter(o=>o.binding===field);
        const slots=bound(field);
        if(!old.length){slots.forEach(o=>o.text='');continue;}
        if(slots.length!==old.length){compatible=false;break;}
        slots.forEach((o,i)=>o.text=old[i].text);
      }
      if(!compatible)continue;
      const pictures=p.original.filter(o=>o.type==='Image');
      if(!canvas&&p.slide.imageSourceId){
        const ref={kind:'source',sourceId:p.slide.imageSourceId,imageIndex:0};
        const meta=await canvasAsset(project,ref);pictures.push(imageNode(ref,meta.width,meta.height));
      }
      const targets=page.slots.filter(s=>s.field==='image').map(s=>nodes.find(o=>o.id===s.objectId));
      if(pictures.length>targets.length||nodes.filter(o=>o.type==='Image').length>pictures.length)continue;
      if(!canvas&&!pictures.length&&['photo','illustration'].includes(project.outline?.pages?.[p.index]?.expression))continue;
      pictures.forEach((o,i)=>{
        const t=targets[i],width=t.width*(t.scaleX||1),height=t.height*(t.scaleY||1);
        const fit=o.assetRef.kind==='source'&&fitPhoto(o,{left:t.left,top:t.top,width,height});
        if(fit){
          const radius=(t.cornerRadius||0)*(t.scaleX||1)/fit.scaleX;
          Object.assign(t,structuredClone(o),{id:t.id,originX:'left',originY:'top',...fit,cornerRadius:radius});
          return;
        }
        const scale=Math.min(width/o.width,height/o.height);
        Object.assign(t,structuredClone(o),{id:t.id,left:t.left+(width-o.width*scale)/2,top:t.top+(height-o.height*scale)/2,scaleX:scale,scaleY:scale});
      });
      for(const slot of page.slots)if(slot.field==='body')slot.minFontSize=Math.max(slot.minFontSize||0,28);
      page.canvas=resizeCanvasLayout(page.canvas,p.target);
      batch.push({...page,referencePage:v.number,heights:{},layoutMode:'reuse'});
    }
    if(batch.length)for(const page of await fitTemplateDocuments(batch)){
      try{verifyReference(page.canvas,variants[page.referencePage-1].master);}
      catch(error){if(error.message==='restyled_reference_mismatch')continue;throw error;}
      if(!page.warnings.length&&canvasObjects(page.canvas).every(o=>!o.text||o.binding!=='body'||o.fontSize*(o.scaleY||1)>=28))pages.set(page.slideIndex,page);
    }
  }
  const assets=new Map();
  for(const page of pages.values()){
    for(const node of canvasObjects(page.canvas).filter(o=>o.type==='Image')){
      const ref=node.assetRef,key=JSON.stringify(ref);
      if(!assets.has(key)){
        const local=ref.kind==='source'||project.designAssets?.some(a=>a.id===ref.id);
        assets.set(key,local?await canvasAsset(project,ref):await templateImage(ref));
      }
      page.assets[key]=assets.get(key);
    }
  }
  return {pages,guides,style,version:entry.version};
}
