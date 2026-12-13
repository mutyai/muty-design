import {previewIndex,previewVersion,validatePreview} from './template-previews.js';
import templateSample from '../web/locales/templates/library-examples.zh-CN.json' with {type:'json'};
import {templateCategoryId} from './template-category.js';
import {cloudLibrary} from './template-cloud.js';
import {contentPlan,condenseBody} from './template-content.js';
import {CANVAS_RATIOS,MAX_CANVAS_PAGES,MAX_CANVAS_EDGE,aspectRatioKey,canvasRatio,canvasDimensions,canvasLayoutDistance} from '../web/canvas-limits.js';
import {distributeBoundText as distribute} from './canvas-text.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import sharp from 'sharp';
import {dataRoot} from './paths.js';
import {atomicJson} from './store.js';
import {canvasTemplates,templateDocument} from './canvas-templates.js';
import {canvasObjects,canvasAsset,normalizeCanvasDocument} from './canvas-document.js';
import {uploadBackground} from './design.js';
import {isDesignSuite,selectSuiteLayout,suiteSlots} from './design-suites.js';
import {fitTemplateDocuments} from './render-canvas.js';
import {adaptTemplatePages} from './template-adaptation.js';
import {repairTemplateTextRegions} from './template-text-regions.js';

export const templateRoot=path.join(dataRoot,'template-library');
const idPattern=/^[a-zA-Z0-9_-]{1,100}$/;
const fields=new Set(['title','body','note','kicker','footer','pageNumber','image']);
let writeQueue=Promise.resolve();
function locked(fn){const p=writeQueue.catch(()=>{}).then(fn);writeQueue=p;return p;}
const filename=id=>{if(!idPattern.test(id))throw Error('invalid_template_id');return path.join(templateRoot,'entries',id+'.json');};
const assetFile=id=>{if(!/^[a-f0-9]{64}$/.test(id))throw Error('invalid_template_image_id');return path.join(templateRoot,'assets',id+'.png');};
const tags=value=>(Array.isArray(value)?value:String(value||'').split(/[\s,，]+/)).map(v=>String(v).trim().slice(0,30)).filter(Boolean).slice(0,15);
function sourceInfo(value){if(value?.provider!=='canva')return undefined;return {provider:'canva',sourceDesignId:String(value.sourceDesignId||'').slice(0,80),sourceTitle:String(value.sourceTitle||'').slice(0,150),method:'official-pptx-export',warnings:(Array.isArray(value.warnings)?value.warnings:[]).slice(0,20).map(w=>String(w).slice(0,300))};}
async function preferences(){try{return JSON.parse(await fs.readFile(path.join(templateRoot,'preferences.json'),'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;return {favorites:[],recent:[]};}}
export function builtin(item){return {...item,category:templateCategoryId(item.category)||({magazine:'editorial',photostory:'lifestyle',journal:'lifestyle',knowledge:'educational',tech:'educational',bold:'bold_posters'})[item.id],origin:'builtin',variantCount:item.suite?item.variants.length:3,variants:item.suite?item.variants:[{id:'cover',name:'cover',kind:'cover'},{id:'content',name:'body',kind:'content'},{id:'closing',name:'template_closing_page',kind:'summary'}]};}
function validateLocalEntry(entry) {
  if (typeof entry?.name !== 'string' || !entry.name.trim() ||
      !Array.isArray(entry.variants) || !entry.variants.length ||
      entry.variants.some(variant => !variant?.id || typeof variant.name !== 'string')) {
    throw Error('the_template_is_incomplete_import_it_again');
  }
  return entry;
}
function summary(entry){const {variants,...meta}=entry;return {...meta,...(entry.id?.startsWith("tpl-")?{previewVersion:previewVersion(entry)}:{}),...(meta.originalSize?{originalRatio:aspectRatioKey(meta.originalSize)}:{}),ratio:canvasRatio(variants[0]?.canvas),variantCount:variants.length,variants:variants.map(({id,name,kind})=>({id,name,kind}))};}
export async function readTemplate(id){
  if(typeof id==='string'&&id.startsWith('cloud-'))return cloudLibrary.entry(id);
  const preset=canvasTemplates.find(t=>t.id===id);if(preset)return builtin(preset);
  try {const entry=JSON.parse(await fs.readFile(filename(id),'utf8'));if(entry?.archived)throw Error('this_template_was_removed');return validateLocalEntry(entry);}
  catch(e){if(e.code==='ENOENT')throw Error('template_not_found');if(e instanceof SyntaxError)throw Error('template_data_unreadable',{cause:e});throw e;}
}
export async function listTemplates({query='',tab='all',kind='all',category='all',pageCount='all',ratio,refreshCloud=false}={}){
  if(pageCount!=='all'&&(!/^[1-9]\d*$/.test(String(pageCount))||!Number.isSafeInteger(Number(pageCount))))throw Error('enter_a_positive_whole_number_for_page_count');
  const pref=await preferences();
  if(tab==='recommended'){
    const remote=await cloudLibrary.metadata({refresh:refreshCloud===true});
    return {templates:filterTemplates(remote.templates,pref,{query,tab,kind,category,pageCount,ratio}),
      cloud:{enabled:remote.enabled,offline:!!remote.offline,warning:remote.warning||'',count:remote.templates.length}};
  }
  const entries=canvasTemplates.map(builtin);
  let files=[];try{files=await fs.readdir(path.join(templateRoot,'entries'));}catch(e){if(e.code!=='ENOENT')throw e;}
  for (const file of files.filter(f => /^tpl-[a-f0-9-]{36}\.json$/.test(f))) {
    try {
      const entry = await readTemplate(path.basename(file, '.json'));
      const item=summary(entry);
      if(tab==='mine'){
        const files=await fs.readdir(previewDir(entry)).catch(()=>[]);
        item.variants.forEach((v,i)=>{v.previewReady=files.includes(item.previewVersion+'-'+i+'.json');});
      }
      entries.push(item);
    } catch (error) {
      if (error.message !== 'this_template_was_removed' && error.message !== 'template_not_found') {
        console.warn('[Muty Design] Could not read template entry', file, error);
      }
    }
  }
  const remote=await cloudLibrary.metadata({refresh:refreshCloud===true&&tab!=='mine'}),localIds=new Set(entries.map(e=>e.id));
  entries.push(...remote.templates.filter(t=>!localIds.has(t.sourceId)));
  return {templates:filterTemplates(entries,pref,{query,tab,kind,category,pageCount,ratio}),cloud:{enabled:remote.enabled,offline:remote.offline||false,warning:remote.warning||'',count:remote.templates.length}};
}

export function filterTemplates(entries,pref,{query='',tab='recommended',kind='all',category='all',pageCount='all',ratio}={}){
  if(tab==='recommended')entries=entries.filter(t=>t.origin==='cloud');
  entries=entries.map(e=>({...e,ratio:e.ratio||'3:4',favorite:pref.favorites.includes(e.id)}));
  const time=value=>{const n=Date.parse(value);return Number.isFinite(n)?n:0;};
  if(tab==='mine')entries=entries.filter(e=>!['builtin','cloud'].includes(e.origin));
  if(tab==='favorites')entries=entries.filter(e=>e.favorite);
  if(tab==='recent')entries=entries.filter(e=>pref.recent.includes(e.id));
  if(pageCount!=='all')entries=entries.filter(e=>e.variants.length===Number(pageCount));
  if(kind!=='all')entries=entries.filter(e=>e.variants.some(v=>v.kind===kind));
  if(category!=='all'){
    entries=entries.filter(e=>templateCategoryId(e.category)===templateCategoryId(category));
  }
  const terms=String(query).trim().toLowerCase().split(/\s+/).filter(Boolean);
  if(terms.length)entries=entries.map(e=>{const words=[e.name,...(Array.isArray(e.tags)?e.tags:[])].filter(v=>typeof v==='string').map(v=>v.toLowerCase()),haystack=[...words,e.description].join(' ').toLowerCase(),queryText=String(query).toLowerCase();return {...e,searchScore:terms.reduce((n,q)=>n+(haystack.includes(q)?5:0),0)+words.filter(w=>w.length>1&&queryText.includes(w)).length*3};}).filter(e=>e.searchScore>0);
  const ratios=Object.keys(CANVAS_RATIOS);
  const rank=new Map(ratios.map((key,index)=>[key,index]));
  const group=item=>rank.get(item.ratio)??ratios.length;
  const published=item=>time(item.publishedAt)||time(item.createdAt);
  if(tab==='mine')entries.sort((a,b)=>time(b.createdAt)-time(a.createdAt));
  else if(tab==='favorites'){
    const savedOrder=new Map(pref.favorites.map((id,index)=>[id,index]));
    const favorited=item=>time(pref.favoriteTimes?.[item.id]);
    entries.sort((a,b)=>favorited(b)-favorited(a)||(favorited(a)?savedOrder.get(b.id)-savedOrder.get(a.id):published(b)-published(a))||a.id.localeCompare(b.id));
  }else entries.sort((a,b)=>group(a)-group(b)||published(b)-published(a));
  if(ratio&&tab!=='mine'&&tab!=='favorites'){
    const target=canvasDimensions(ratio);
    entries.sort((a,b)=>canvasLayoutDistance(canvasDimensions(a.ratio),target)-canvasLayoutDistance(canvasDimensions(b.ratio),target));
  }
  return entries;
}
export async function templatePreference({templateId,favorite,recent}) {
  if(templateId?.startsWith('cloud-')) {
    if(!(await cloudLibrary.metadata()).templates.some(t=>t.id===templateId))throw Error('this_public_template_is_unavailable');
  } else await readTemplate(templateId);
  return locked(async()=>{
    const p=await preferences();
    if(favorite!==undefined) {
      p.favoriteTimes ||= {};
      if(favorite && !p.favorites.includes(templateId)) {
        p.favorites.push(templateId);
        p.favoriteTimes[templateId]=new Date().toISOString();
      } else if(!favorite) {
        p.favorites=p.favorites.filter(id=>id!==templateId);
        delete p.favoriteTimes[templateId];
      }
    }
    if(recent)p.recent=[templateId,...p.recent.filter(id=>id!==templateId)].slice(0,30);
    await atomicJson(path.join(templateRoot,'preferences.json'),p);
    return {favorite:p.favorites.includes(templateId)};
  });
}
function slotsOf(doc,overrides={}){
  return canvasObjects(doc).flatMap(o=>{
    const field=Object.hasOwn(overrides,o.id)?(typeof overrides[o.id]==='object'?overrides[o.id].field:overrides[o.id]):o.type==='Image'?(o.role==='background'?'':'image'):o.binding||(['title','body'].includes(o.role)?o.role:'');
    if(!field||!fields.has(field)||field==='image'&&o.type!=='Image'||field!=='image'&&typeof o.text!=='string')return [];
    const height=typeof overrides[o.id]==='object'?Number(overrides[o.id].height)||o.height:o.height;if(!Number.isFinite(height)||height<=0||height>MAX_CANVAS_EDGE)throw Error('invalid_template_text_region_height');
    return [{objectId:o.id,field,height,width:o.width}];
  });
}
function builtinSlots(canvas,id){if(isDesignSuite(id))return suiteSlots(canvas);const slots=slotsOf(canvas);if(id==='magazine')for(const s of slots){const o=canvasObjects(canvas).find(o=>o.id===s.objectId);if(s.field==='title'){const body=canvasObjects(canvas).find(o=>o.binding==='body');s.height=Math.max(o.height,(body?.top||650)-o.top-38);}if(s.field==='body')s.height=Math.max(o.height,1188-o.top);if(s.field==='note')s.height=96;}return slots;}
async function templateAssetBytes(id){try{return await fs.readFile(assetFile(id));}catch(e){if(e.code!=='ENOENT')throw e;return cloudLibrary.asset(id);}}
export async function templateImage(ref){const data=await templateAssetBytes(ref.id);const {width,height}=await sharp(data).metadata();return {dataUrl:'data:image/png;base64,'+data.toString('base64'),width,height};}
export async function storeTemplateAsset(data){const png=await sharp(data,{limitInputPixels:40_000_000}).rotate().resize(1600,2134,{fit:'inside',withoutEnlargement:true}).png().toBuffer();if(png.length>3*1024*1024)throw Error('compress_the_template_image_to_3_mb');const id=createHash('sha256').update(png).digest('hex');await fs.mkdir(path.dirname(assetFile(id)),{recursive:true});await fs.writeFile(assetFile(id),png);return id;}
export async function saveTemplate(project,{name,description='',tags:inputTags=[],scope='page',slideIndex=0,slotMappings={},updateId}={}){
  if(!String(name||'').trim())throw Error('enter_a_template_name');
  if(!project.draft?.slides[slideIndex])throw Error('select_a_valid_page');
  const slides=scope==='deck'?project.draft.slides:[project.draft.slides[slideIndex]];
  const variants=[];
  const assetIds = new Map();
  for(const [i,slide] of slides.entries()){
    const canvas=normalizeCanvasDocument(slide.canvas);
    for (const object of canvasObjects(canvas)) {
      if (object.type !== 'Image') continue;
      const key = JSON.stringify(object.assetRef);
      if (!assetIds.has(key)) {
        const {dataUrl} = await canvasAsset(project, object.assetRef);
        assetIds.set(key, await storeTemplateAsset(Buffer.from(dataUrl.split(',')[1], 'base64')));
      }
      object.assetRef = {kind:'design', id:assetIds.get(key)};
    }
    const slots=slotsOf(canvas,slotMappings);if(!slots.some(s=>s.field==='title'||s.field==='body'))throw Error(`Add at least one title or body slot to page ${i+1}.`);
    variants.push({id:'variant-'+i,name:scope==='deck'?`Page ${i+1}`:'current_page',kind:['cover','summary'].includes(slide.kind)?slide.kind:'content',canvas,slots});
  }
  return registerTemplate({id:updateId,name:String(name).trim().slice(0,80),description:String(description).slice(0,250),tags:tags(inputTags),origin:'personal',variants});
}
export async function registerTemplate(input){
  return locked(async()=>{
    let old;if(input.id){old=await readTemplate(input.id);if(['builtin','cloud'].includes(old.origin))throw Error('save_a_copy_to_my_templates_first');}
    const now=new Date().toISOString(),entry={...input,id:old?.id||'tpl-'+randomUUID(),version:(old?.version||0)+1,createdAt:old?.createdAt||now,updatedAt:now};
    if(!entry.name||!entry.variants?.length||entry.variants.length>MAX_CANVAS_PAGES||new Set(entry.variants.map(v=>v.id)).size!==entry.variants.length)throw Error(`A template requires 1 to ${MAX_CANVAS_PAGES} pages.`);
    for(const v of entry.variants){if(!idPattern.test(v.id))throw Error('invalid_template_variant_id');v.canvas=normalizeCanvasDocument(v.canvas);const ids=new Set(canvasObjects(v.canvas).map(o=>o.id));if(!Array.isArray(v.slots)||v.slots.some(s=>!ids.has(s.objectId)||!fields.has(s.field)))throw Error('invalid_template_slot');}
    if(old)await atomicJson(path.join(templateRoot,'history',old.id+'-'+old.version+'.json'),old);
    await atomicJson(filename(entry.id),entry);if(old)await discardPreviews(entry);return summary(entry);
  });
}
export async function updateTemplate({templateId,name,description,tags:inputTags,archived}){
  return locked(async()=>{const entry=await readTemplate(templateId);if(['builtin','cloud'].includes(entry.origin))throw Error('save_a_copy_to_my_templates_before_editing');if(name!==undefined){if(!String(name).trim())throw Error('enter_a_name');entry.name=String(name).trim().slice(0,80);}if(description!==undefined)entry.description=String(description).slice(0,250);if(inputTags!==undefined)entry.tags=tags(inputTags);if(archived!==undefined)entry.archived=!!archived;if(entry.archived)await discardPreviews(entry);entry.updatedAt=new Date().toISOString();await atomicJson(filename(entry.id),entry);return summary(entry);});
}
function boundValues(slide,index,count,project){return {title:slide.title||'',body:slide.body||'',note:slide.note||'',footer:(project.name||'').replace(/\s+/g,' '),kicker:canvasObjects(slide.canvas||{objects:[]}).find(o=>o.binding==='kicker')?.text||'',pageNumber:`${String(index+1).padStart(2,'0')} / ${String(count).padStart(2,'0')}`};}
function chooseVariant(entry,slide,index,count,variantId,slides){
  if(variantId){if(entry.suite&&variantId==='content')variantId='reading';const found=entry.variants.find(v=>v.id===variantId);if(!found)throw Error('template_page_not_found');return found;}
  if(entry.suite)return entry.variants.find(v=>v.id===selectSuiteLayout(slide,index,count));
  const kind=slide.kind==='cover'?'cover':slide.kind==='summary'||count>1&&index===count-1?'summary':'content';
  const matches=entry.variants.filter(v=>v.kind===kind);if(matches.length){const before=slides.slice(0,index).filter((s,i)=>(s.kind==='cover'?'cover':s.kind==='summary'||count>1&&i===count-1?'summary':'content')===kind).length;return matches[before%matches.length];}return entry.variants.find(v=>v.kind==='content')||entry.variants[0];
}
function renewDocument(canvas,slots){const ids=new Map();for(const o of canvasObjects(canvas)){const id=randomUUID();ids.set(o.id,id);o.id=id;}for(const s of slots)s.objectId=ids.get(s.objectId);}
// Catalogue previews show the master design, without binding any project content.
function previewDir(t){
  if(!/^tpl-[a-f0-9-]{36}$/.test(t.id))throw Error('invalid_template_id');
  return path.join(templateRoot,'previews',t.id);
}
async function discardPreviews(t){
  await fs.rm(previewDir(t),{recursive:true,force:true}).catch(()=>{});
}
export async function saveTemplatePreview(args){
  return locked(async()=>{
    if(!/^tpl-[a-f0-9-]{36}$/.test(args.templateId))throw Error('invalid_template_id');
    const t=await readTemplate(args.templateId),index=previewIndex(t,args);
    const data=await validatePreview(t,args);
    if(!data)return {saved:false};
    await atomicJson(path.join(previewDir(t),data.version+'-'+index+'.json'),data);
    return {saved:true};
  });
}
export async function templateThumbnail({templateId,variantId,preferPreview}={},overrideEntry){
  if(!overrideEntry&&templateId?.startsWith('cloud-'))return cloudLibrary.thumbnail(templateId,variantId);
  const entry=overrideEntry||await readTemplate(templateId);
  const index=variantId?entry.variants.findIndex(v=>v.id===variantId):0;
  if(index<0)throw Error('template_page_not_found');
  if(preferPreview&&/^tpl-[a-f0-9-]{36}$/.test(entry.id)){
    const version=previewVersion(entry);
    try{
      const data=JSON.parse(await fs.readFile(path.join(previewDir(entry),version+'-'+index+'.json'),'utf8'));
      if(data.version===version&&data.previewImage?.startsWith('data:image/webp;base64,'))return {previewImage:data.previewImage};
    }catch{/* Missing or damaged derivatives can be rebuilt from the original. */}
  }
  const variant=entry.variants[index],assets={};
  const canvas=entry.origin==='builtin'?templateDocument(entry.id,{
    kind:variant.kind,variant:variant.id,index,count:entry.variants.length,
    title:templateSample.title,body:templateSample.body,note:templateSample.note,footer:templateSample.footer,
  }):structuredClone(variant.canvas);
  for(const o of canvasObjects(canvas).filter(o=>o.type==='Image')){
    const key=JSON.stringify(o.assetRef);if(!assets[key])assets[key]=await templateImage(o.assetRef);
  }
  return {template:summary(entry),page:{canvas,assets,slots:[],variantId:variant.id,variantName:variant.name,slideIndex:index}};
}
export async function prepareTemplate(project,{templateId,slideIndex=0,scope='page',variantId,measure=true,fitMode,loadAssets=true}={},overrideEntry){
  if(!project.draft?.slides[slideIndex])throw Error('select_a_valid_page');
  const plan=fitMode?contentPlan(project.draft,slideIndex,scope,fitMode):null;
  const entry=overrideEntry||await readTemplate(templateId),draft=plan?.draft||structuredClone(project.draft),pages=[];
  const indices=scope==='deck'?draft.slides.map((_,i)=>i):Array.from({length:plan?.count||1},(_,i)=>(plan?.index??slideIndex)+i);
  let condensedPages=0;
  for(const index of indices){const slide=draft.slides[index],v=chooseVariant(entry,slide,index,draft.slides.length,scope==='deck'?null:variantId,draft.slides),values=boundValues(slide,index,draft.slides.length,project);
    if(fitMode==='smart'){const result=condenseBody(slide.body,170);slide.body=result.body;values.body=result.body;if(result.changed)condensedPages++;}
    let canvas,slots,assets={},textRegionsRepaired=false;
    if(entry.origin==='builtin'){
      canvas=templateDocument(entry.id,{...values,kind:v.kind,variant:v.id,index,count:draft.slides.length});slots=builtinSlots(canvas,entry.id);
    }else{
      canvas=structuredClone(v.canvas);slots=structuredClone(v.slots);
      textRegionsRepaired=repairTemplateTextRegions(canvas,slots);
      for(const field of fields){if(field==='image')continue;const bound=slots.filter(s=>s.field===field),parts=distribute(values[field]||'',bound);bound.forEach((s,i)=>{const o=canvasObjects(canvas).find(o=>o.id===s.objectId);o.text=parts[i];o.styles=[];o.binding=field;if(bound.length>1)o.bindingJoin='concat';else delete o.bindingJoin;if(['title','body'].includes(field))o.role=field;});}
      // Image slots in old imports include rasterized decorations and background fragments.
      // Applying a design keeps its own artwork; image replacement is an explicit canvas action.
      if(loadAssets)for(const o of canvasObjects(canvas).filter(o=>o.type==='Image'))assets[JSON.stringify(o.assetRef)]=await templateImage(o.assetRef);
    }
    // Every editable text node must belong to the new work or be cleared, including nested labels.
    const slotIds=new Set(slots.filter(s=>s.field!=='image').map(s=>s.objectId));
    for(const o of canvasObjects(canvas))if(typeof o.text==='string'&&!slotIds.has(o.id)){
      o.text='';o.styles=[];delete o.binding;delete o.bindingJoin;
    }
    renewDocument(canvas,slots);canvas.templateId=entry.id;canvas.templateVersion=entry.version;canvas=normalizeCanvasDocument(canvas);
    if(loadAssets)for(const o of canvasObjects(canvas).filter(o=>o.type==='Image'))assets[JSON.stringify(o.assetRef)]||=await canvasAsset(project,o.assetRef);
    pages.push({slideIndex:index,sourceKind:v.kind,variantId:v.id,variantName:v.name,canvas,slots,assets,textRegionsRepaired,semantic:!!fitMode});slide.canvas=canvas;
  }
  let fitted=measure?await fitTemplateDocuments(pages):pages.map(p=>({...p,warnings:[]}));
  const needsFlow=measure&&(!!fitMode||fitted.some(p=>{
    const slide=draft.slides[p.slideIndex],nodes=canvasObjects(p.canvas);
    return p.textRegionsRepaired||p.warnings.some(w=>w.severity==='error')||['title','body','note'].some(field=>slide[field]&&!p.slots.some(s=>s.field===field))||nodes.some(o=>o.text&&o.binding==='body'&&o.fontSize*o.scaleY<30);
  }));
  let adaptation;
  if(needsFlow){
    const result=await adaptTemplatePages(pages,indices.map(i=>draft.slides[i]),{maxPages:MAX_CANVAS_PAGES-(draft.slides.length-indices.length)});
    if(result.error){fitted.forEach(p=>p.warnings=[]);fitted[0].warnings=[{severity:'error',message:result.error,messageValues:result.messageValues}];}
    else{
      const original=structuredClone(draft.slides),start=indices[0],expanded=result.pages.map(page=>({...original[page.sourceSlideIndex],body:page.body,kind:page.continuation?'content':original[page.sourceSlideIndex].kind,canvas:page.canvas}));
      draft.slides.splice(start,indices.length,...expanded);fitted=result.pages.map((p,i)=>({...p,slideIndex:start+i}));
      adaptation={mode:'dynamic-style',originalPageCount:plan?.originalCount??original.length,pageCount:draft.slides.length,reflowedPages:indices.length,addedPages:expanded.length-indices.length,contentPreserved:!condensedPages,fitMode:fitMode||'full',condensedPages,originalSaved:!!fitMode};
    }
  }
  if(!adaptation)for(const page of fitted)draft.slides[page.slideIndex].canvas=page.canvas;
  if(fitMode)for(const page of fitted){const slide=draft.slides[page.slideIndex];if(slide.templateContent)slide.templateContent.rendered={title:slide.title,body:slide.body,note:slide.note};}
  for(const [i,slide]of draft.slides.entries())if(slide.canvas)for(const o of canvasObjects(slide.canvas))if(o.binding==='pageNumber')o.text=`${String(i+1).padStart(2,'0')} / ${String(draft.slides.length).padStart(2,'0')}`;
  const warnings=[...new Map(fitted.flatMap(p=>p.warnings.map(w=>({...w,slideIndex:p.slideIndex}))).map(w=>[w.slideIndex+':'+w.message,w])).values()];
  return {template:summary(entry),revision:project.revision,draft,pages:fitted,warnings,adaptation};
}

export async function materializeTemplate(project,preview,{preserveAssets=false}={}){
  const assets=new Map();for(const page of preview.pages)for(const [key,image] of Object.entries(page.assets))assets.set(key,image);
  preview.templateAssetRefs={};
  if(preserveAssets)for(const [key,image]of assets){const ref=JSON.parse(key);if(ref.kind==='source'||project.designAssets?.some(a=>a.id===ref.id)){preview.templateAssetRefs[key]=ref;continue;}const asset=await uploadBackground(project,{name:'Artwork saved for template undo',data:image.dataUrl.split(',')[1]});preview.templateAssetRefs[key]={kind:'design',id:asset.id};}
  for(const slide of preview.draft.slides)if(slide.canvas)for(const o of canvasObjects(slide.canvas).filter(o=>o.type==='Image')){
    if(preview.templateAssetRefs[JSON.stringify(o.assetRef)]){o.assetRef=structuredClone(preview.templateAssetRefs[JSON.stringify(o.assetRef)]);continue;}
    if(o.assetRef.kind==='source'||project.designAssets?.some(a=>a.id===o.assetRef.id))continue;
    const image=assets.get(JSON.stringify(o.assetRef));if(!image)throw Error('a_template_image_is_missing_import_the_template');
    const key=JSON.stringify(o.assetRef),asset=await uploadBackground(project,{name:'Template artwork',data:image.dataUrl.split(',')[1]});o.assetRef={kind:'design',id:asset.id};preview.templateAssetRefs[key]=structuredClone(o.assetRef);
  }return preview.draft;
}
export async function exportTemplate(templateId){
  let entry=await readTemplate(templateId);
  if(entry.origin==='builtin')entry={...entry,variants:entry.variants.map(v=>{const canvas=templateDocument(entry.id,{title:templateSample.exportTitle,body:templateSample.exportBody,kind:v.kind,variant:v.id,note:templateSample.exportNote});return {...v,canvas,slots:builtinSlots(canvas,entry.id)};})};
  const assets={};for(const v of entry.variants)for(const o of canvasObjects(v.canvas).filter(o=>o.type==='Image'))assets[o.assetRef.id]||=(await templateAssetBytes(o.assetRef.id)).toString('base64');
  const bundle={format:'content-studio-template',version:1,template:{name:entry.name,description:entry.description,tags:entry.tags,category:entry.category,provenance:sourceInfo(entry.provenance),originalSize:entry.originalSize,variants:entry.variants},assets};if(Buffer.byteLength(JSON.stringify(bundle))>12*1024*1024)throw Error('compress_images_or_split_the_set_before_exporting');return bundle;
}
export async function importTemplatePackage(input){
  if(!input||input.format!=='content-studio-template'||input.version!==1||!input.template||JSON.stringify(input).length>12*1024*1024)throw Error('the_template_package_is_invalid_or_exceeds_12');
  const candidate=structuredClone(input.template);if(!Array.isArray(candidate.variants)||!candidate.variants.length||candidate.variants.length>MAX_CANVAS_PAGES)throw Error(`A template package requires 1 to ${MAX_CANVAS_PAGES} pages.`);
  const pending=new Map();
  for(const v of candidate.variants){v.canvas=normalizeCanvasDocument(v.canvas);v.id=String(v.id||randomUUID()).slice(0,100);v.name=String(v.name||'Template page').slice(0,80);v.kind=['cover','summary'].includes(v.kind)?v.kind:'content';
    for(const o of canvasObjects(v.canvas).filter(o=>o.type==='Image')){if(o.assetRef.kind!=='design')throw Error('template_references_project_material');const data=input.assets?.[o.assetRef.id];if(typeof data!=='string'||data.length>4*1024*1024||!/^[A-Za-z0-9+/]+={0,2}$/.test(data))throw Error('invalid_template_image_data');const bytes=Buffer.from(data,'base64');const inputImage=sharp(bytes,{limitInputPixels:40_000_000}),metadata=await inputImage.metadata();if(!['png','jpeg','webp'].includes(metadata.format))throw Error('use_a_png_jpeg_or_webp_template_image');const png=metadata.format==='png'&&metadata.width<=1600&&metadata.height<=2134&&(!metadata.orientation||metadata.orientation===1)?bytes:await inputImage.rotate().resize(1600,2134,{fit:'inside',withoutEnlargement:true}).png().toBuffer();const hash=createHash('sha256').update(png).digest('hex');pending.set(hash,png);o.assetRef={kind:'design',id:hash};}
    if(!Array.isArray(v.slots)||!v.slots.some(s=>s.field==='title'||s.field==='body'))throw Error('add_at_least_one_title_or_body_slot');
    const nodes=canvasObjects(v.canvas);v.slots=v.slots.map(s=>{const o=nodes.find(o=>o.id===s.objectId);if(!o||!fields.has(s.field)||s.field==='image'&&o.type!=='Image'||s.field!=='image'&&typeof o.text!=='string')throw Error('invalid_template_slot');return {objectId:o.id,field:s.field,width:o.width,height:Math.min(v.canvas.height,Math.max(1,Number(s.height)||o.height))};});
  }
  for(const [id,bytes] of pending){await fs.mkdir(path.dirname(assetFile(id)),{recursive:true});await fs.writeFile(assetFile(id),bytes);}
  const originalSize=candidate.originalSize;
  if(originalSize&&(![originalSize.width,originalSize.height].every(n=>Number.isSafeInteger(n)&&n>0)||![undefined,'emu'].includes(originalSize.unit)))throw Error('invalid_template_original_size');
  return registerTemplate({originalSize,name:String(candidate.name||'Imported template').slice(0,80),description:String(candidate.description||'').slice(0,250),tags:tags(candidate.tags),category:['educational','editorial','lifestyle','bold_posters'].includes(templateCategoryId(candidate.category))?templateCategoryId(candidate.category):undefined,provenance:sourceInfo(candidate.provenance),origin:'imported',variants:candidate.variants});
}
