import {templateCategoryId} from './template-category.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {dataRoot,pluginRoot} from './paths.js';
import {atomicJson} from './store.js';
import {fetchPublic} from './web-materials.js';
import {normalizeCanvasDocument,canvasObjects} from './canvas-document.js';
import {MAX_CANVAS_PAGES} from '../web/canvas-limits.js';
export const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const idPattern=/^tpl-[a-f0-9-]{36}$/,hashPattern=/^[a-f0-9]{64}$/;
const configPath=path.join(dataRoot,'template-library','cloud.json');
function publicUrl(value){const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.port)throw Error('public_catalog_requires_safe_https');return u.href;}
function descriptor(value,max){if(!value||typeof value.path!=='string'||! /^(assets|templates|thumbnails)\/[a-zA-Z0-9/_-]+\.(json|png|webp)$/.test(value.path)||value.path.split('/').includes('..')||!hashPattern.test(value.sha256)||!Number.isSafeInteger(value.bytes)||value.bytes<1||value.bytes>max)throw Error('invalid_public_template_file_index');return value;}
function validatePages(template,maxPages){
 descriptor(template.document,3*1024*1024);
 const variants=template.variants;
 if(!Array.isArray(variants)||!variants.length||variants.length>maxPages||new Set(variants.map(v=>v.id)).size!==variants.length)throw Error('invalid_public_template_page_count');
 for(const v of variants){
   if(!/^[a-zA-Z0-9_-]{1,100}$/.test(v.id)||typeof v.name!=='string'||v.name.length>150||!['cover','content','summary','quiz','answer'].includes(v.kind))throw Error('invalid_public_template_page');
   descriptor(v.thumbnail,3*1024*1024);
 }
}

export function cloudTemplateFiles(template){
 const files=[template.document,...template.variants.map(v=>v.thumbnail)];
 if(template.full)files.push(template.full.document,...template.full.variants.map(v=>v.thumbnail));
 return [...new Map(files.map(file=>[file.path,file])).values()];
}
function fullTemplate(template){
 return template.full?{...template,document:template.full.document,variants:template.full.variants}:template;
}

export function validateCatalog(catalog){
 if(catalog?.format!=='content-studio-catalog'||catalog.version!==1||!Array.isArray(catalog.templates)||catalog.templates.length>5000||!Array.isArray(catalog.assets)||catalog.assets.length>50000)throw Error('unsupported_public_template_catalog');
 const ids=new Set(),assets=new Set();
 for(const a of catalog.assets){if(!hashPattern.test(a.id)||a.id!==a.sha256||assets.has(a.id))throw Error('invalid_public_template_asset_id');descriptor(a,12*1024*1024);assets.add(a.id);}
 for(const t of catalog.templates){
  if(t.description!==undefined&&typeof t.description!=='string'||t.tags!==undefined&&(!Array.isArray(t.tags)||t.tags.length>30||t.tags.some(tag=>typeof tag!=='string'||tag.length>100))||t.category!==undefined&&!['educational','editorial','lifestyle','bold_posters'].includes(templateCategoryId(t.category)))throw Error('invalid_public_template_search_metadata');
  if(!idPattern.test(t.id)||ids.has(t.id)||typeof t.name!=='string'||t.name.length>150||!t.name||!Number.isSafeInteger(t.version)||t.version<1||!Array.isArray(t.assetIds)||t.assetIds.some(id=>!assets.has(id)))throw Error('invalid_public_template_entry');
  ids.add(t.id);
  validatePages(t,MAX_CANVAS_PAGES);
  if(t.full){
    validatePages(t.full,MAX_CANVAS_PAGES);
    if(t.full.variants.length<=t.variants.length||t.variants.some((v,i)=>v.id!==t.full.variants[i].id))throw Error('invalid_public_template_suite_order');
  }
 }
 return catalog;
}
export async function cloudConfig(input){
 if(input!==undefined){const next={enabled:input.enabled===true,catalogUrl:input.catalogUrl?publicUrl(input.catalogUrl):''};if(next.enabled&&!next.catalogUrl)throw Error('enter_public_template_catalog_address');await atomicJson(configPath,next);return next;}
 let config;try{config=JSON.parse(await fs.readFile(configPath,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;try{config=JSON.parse(await fs.readFile(path.join(pluginRoot,'config/public-template-library.json'),'utf8'));}catch{config={enabled:false,catalogUrl:''};}}
 if(process.env.CONTENT_STUDIO_TEMPLATE_CATALOG)config={enabled:true,catalogUrl:process.env.CONTENT_STUDIO_TEMPLATE_CATALOG};
 return {enabled:config.enabled===true,catalogUrl:config.catalogUrl?publicUrl(config.catalogUrl):''};
}
// The injectable transport is used by offline integration tests. Production pins public DNS
// addresses via fetchPublic and never sends a publishing credential to readers.
export function createCloudLibrary({root=path.join(dataRoot,'template-library','cloud-cache'),config=cloudConfig,fetcher=fetchPublic,ttl=300000}={}){
 let state,loading,checked=0;
 const pending=new Map();
 async function context(){const cfg=await config();if(!cfg.enabled||!cfg.catalogUrl)return {enabled:false};const url=publicUrl(cfg.catalogUrl);return {enabled:true,url,dir:path.join(root,digest(url))};}
 async function catalog({refresh=false}={}){
  const ctx=await context();if(!ctx.enabled)return {...ctx,templates:[],warning:''};
  if(loading){await loading;if(state?.url===ctx.url)return state;}
  if(state?.url===ctx.url&&!refresh&&Date.now()-checked<ttl)return state;
  loading=(async()=>{let cached;try{cached=validateCatalog(JSON.parse(await fs.readFile(path.join(ctx.dir,'catalog.json'),'utf8')));}catch{}
   const requestUrl=new URL(ctx.url);
   if(refresh&&requestUrl.hostname.endsWith('.supabase.co'))requestUrl.searchParams.set('refresh',randomUUID());
   try{const r=await fetcher(requestUrl.href,{maxBytes:8*1024*1024}),data=validateCatalog(JSON.parse(r.buffer));await atomicJson(path.join(ctx.dir,'catalog.json'),data);state={...ctx,templates:data.templates,assets:data.assets,publishedAt:data.publishedAt,warning:'',offline:false};}
   catch{state={...ctx,templates:cached?.templates||[],assets:cached?.assets||[],publishedAt:cached?.publishedAt,offline:!!cached,warning:cached?'public_template_offline_cache_in_use':'public_template_catalog_not_ready'};}
   checked=Date.now();return state;
  })().finally(()=>{loading=null;});return loading;
 }
 async function file(info,ctx){
  const key=ctx.url+':'+info.sha256;if(pending.has(key))return pending.get(key);
  const task=(async()=>{const dest=path.join(ctx.dir,'objects',info.sha256);try{const data=await fs.readFile(dest);if(data.length===info.bytes&&digest(data)===info.sha256)return data;}catch{}
   const url=new URL(info.path,new URL('./',ctx.url));if(!url.href.startsWith(new URL('./',ctx.url).href))throw Error('public_template_asset_outside_catalog');
   const r=await fetcher(url.href,{maxBytes:info.bytes});if(r.buffer.length!==info.bytes||digest(r.buffer)!==info.sha256)throw Error('public_template_file_integrity_check_failed');
   await fs.mkdir(path.dirname(dest),{recursive:true});const tmp=dest+'.'+process.pid+'.tmp';await fs.writeFile(tmp,r.buffer);await fs.rename(tmp,dest);return r.buffer;
  })().finally(()=>pending.delete(key));pending.set(key,task);return task;
 }
 async function find(id){const c=await catalog(),t=c.templates.find(t=>'cloud-'+t.id===id);if(!t)throw Error('public_template_not_found_or_cached');return {c,t:fullTemplate(t)};}
 async function metadata(options){const c=await catalog(options);return {...c,templates:c.templates.map(fullTemplate).map(t=>({...t,id:'cloud-'+t.id,sourceId:t.id,origin:'cloud',variantCount:t.variants.length,cloud:true}))};}
 async function entry(id){const {c,t}=await find(id),doc=JSON.parse(await file(t.document,c));if(doc.id!==t.id||doc.version!==t.version||doc.variants?.length!==t.variants.length)throw Error('public_template_document_index_mismatch');
  for(const [i,v]of doc.variants.entries()){if(v.id!==t.variants[i].id)throw Error('public_template_page_index_mismatch');v.canvas=normalizeCanvasDocument(v.canvas);const nodes=canvasObjects(v.canvas),nodeIds=new Set(nodes.map(n=>n.id));if(!Array.isArray(v.slots)||v.slots.some(s=>!nodeIds.has(s.objectId)||!['title','body','note','kicker','footer','pageNumber','image'].includes(s.field)||!Number.isFinite(s.height)||s.height<=0||s.height>1440))throw Error('invalid_public_template_text_slots');for(const o of nodes)if(o.type==='Image'&&(o.assetRef.kind!=='design'||!t.assetIds.includes(o.assetRef.id)))throw Error('public_template_uses_unlisted_image');}
  return {...doc,id,sourceId:t.id,origin:'cloud'};
 }
 async function asset(id){const c=await catalog(),info=c.assets?.find(a=>a.id===id);if(!info)throw Error('public_template_image_not_found_or_cached');const bytes=await file(info,c),meta=await sharp(bytes,{limitInputPixels:40_000_000}).metadata();if(!['png','webp','jpeg'].includes(meta.format))throw Error('invalid_public_template_artwork_format');return bytes;}
 async function thumbnail(id,variantId){const {c,t}=await find(id),v=t.variants.find(v=>v.id===(variantId||t.variants[0].id));if(!v)throw Error('template_page_not_found');const bytes=await file(v.thumbnail,c);const meta=await sharp(bytes,{limitInputPixels:4_000_000}).metadata();if(meta.format!=='webp')throw Error('invalid_public_template_thumbnail_format');return {previewImage:'data:image/webp;base64,'+bytes.toString('base64')};}
 return {catalog,metadata,entry,asset,thumbnail};
}
export const cloudLibrary=createCloudLibrary();
