import {canvasRatio,aspectRatioKey} from '../web/canvas-limits.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {dataRoot} from '../server/paths.js';
import {normalizeCanvasDocument,canvasObjects} from '../server/canvas-document.js';
import {renderCanvasPages} from '../server/render-canvas.js';
import {cloudTemplateFiles,digest,validateCatalog} from '../server/template-cloud.js';
import {fileURLToPath} from 'node:url';
export async function buildLibrary({source=path.join(dataRoot,'template-library'),output=path.join(dataRoot,'public-template-release'),ids,render=renderCanvasPages,onProgress=console.log}={}){
 source=path.resolve(source);output=path.resolve(output);if(output===source||output.startsWith(source+path.sep))throw Error('The release directory must be outside the source template library');
 const staging=output+'.building-'+randomUUID(),catalog={format:'content-studio-catalog',version:1,publishedAt:new Date().toISOString(),templates:[],assets:[]},assetMap=new Map(),slides=[],pngPaths=[],jobs=[];
 let previousCatalog;try{previousCatalog=JSON.parse(await fs.readFile(path.join(output,'catalog.json'),'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
 await fs.mkdir(staging,{recursive:true});
 const put=async(relative,bytes)=>{const dest=path.join(staging,relative);await fs.mkdir(path.dirname(dest),{recursive:true});await fs.writeFile(dest,bytes);return {path:relative,sha256:digest(bytes),bytes:bytes.length};};
 for(const file of (await fs.readdir(path.join(source,'entries'))).sort()){
  if(!/^tpl-[a-f0-9-]{36}\.json$/.test(file))continue;const entry=JSON.parse(await fs.readFile(path.join(source,'entries',file),'utf8'));
  if(entry.archived||ids&&!ids.includes(entry.id)||!ids&&entry.provenance?.provider!=='canva')continue;
  const assetIds=new Set(),variants=entry.variants.map(v=>({id:v.id,name:v.name,kind:v.kind,canvas:normalizeCanvasDocument(v.canvas),slots:structuredClone(v.slots)}));
  for(const v of variants)for(const o of canvasObjects(v.canvas))if(o.type==='Image'){
   if(o.assetRef.kind!=='design'||!/^[a-f0-9]{64}$/.test(o.assetRef.id))throw Error('Templates must use standalone image assets');const id=o.assetRef.id;assetIds.add(id);
   if(!assetMap.has(id)){const bytes=await fs.readFile(path.join(source,'assets',id+'.png'));if(digest(bytes)!==id)throw Error(`Asset verification failed: ${id}`);assetMap.set(id,{id,...await put('assets/'+id+'.png',bytes)});}
  }
  const provenance=entry.provenance?{provider:entry.provenance.provider,sourceDesignId:entry.provenance.sourceDesignId,sourceTitle:entry.provenance.sourceTitle,method:entry.provenance.method,license:entry.provenance.license,licenseUrl:entry.provenance.licenseUrl,sourceUrl:entry.provenance.sourceUrl}:undefined;
  const publishedAt=previousCatalog?.templates?.find(t=>t.id===entry.id)?.publishedAt||entry.publishedAt||catalog.publishedAt;
  const originalSize=entry.originalSize;
  const original=originalSize?{originalSize,originalRatio:entry.originalRatio||aspectRatioKey(originalSize)}:{};
  const published={...original,publishedAt,id:entry.id,version:entry.version||1,name:entry.name,description:entry.description||'',tags:entry.tags||[],category:entry.category,provenance,origin:'cloud',variants};
  const bytes=Buffer.from(JSON.stringify(published));
  const document=await put(`templates/${entry.id}/${digest(bytes)}.json`,bytes);
  const item={...original,publishedAt,ratio:canvasRatio(variants[0].canvas),canvasSize:{width:variants[0].canvas.width,height:variants[0].canvas.height},id:entry.id,version:published.version,name:published.name,description:published.description,tags:published.tags,category:published.category,provenance,document,assetIds:[...assetIds],variants:[]};
  catalog.templates.push(item);
  for(const [i,v]of variants.entries()){const png=path.join(staging,'_render',entry.id+'-'+i+'.png');slides.push({canvas:v.canvas});pngPaths.push(png);jobs.push({item,v,png});}
 }
 if(!catalog.templates.length)throw Error('No templates to publish');onProgress(`Prepared ${catalog.templates.length} templates and ${assetMap.size} unique assets. Rendering ${jobs.length} thumbnails.`);
 const previewWidths=new Map();
 for(const [index,slide] of slides.entries()){
  const width=canvasRatio(slide.canvas)==='16:9'?960:480;
  const batch=previewWidths.get(width)||{slides:[],outputs:[]};
  batch.slides.push(slide);batch.outputs.push(pngPaths[index]);previewWidths.set(width,batch);
 }
 for(const [width,batch] of previewWidths){
 await render(null,batch.slides,batch.outputs,{width,resolveAsset:async ref=>{const bytes=await fs.readFile(path.join(staging,'assets',ref.id+'.png')),meta=await sharp(bytes).metadata();return {dataUrl:'data:image/png;base64,'+bytes.toString('base64'),width:meta.width,height:meta.height};}});
 }
 for(const {item,v,png}of jobs){
   const bytes=await sharp(png).webp({quality:88}).toBuffer();
   const thumbnail=await put(`thumbnails/${item.id}/${digest(bytes)}.webp`,bytes);
   const variant={id:v.id,name:v.name,kind:v.kind,ratio:canvasRatio(v.canvas),canvasSize:{width:v.canvas.width,height:v.canvas.height},thumbnail};
   item.variants.push(variant);
 }
 catalog.assets=[...assetMap.values()];validateCatalog(catalog);await put('catalog.json',Buffer.from(JSON.stringify(catalog,null,2)));await fs.rm(path.join(staging,'_render'),{recursive:true,force:true});
 let previous;try{await fs.access(output);previous=output+'.previous-'+Date.now();await fs.rename(output,previous);}catch(e){if(e.code!=='ENOENT')throw e;}
 try{await fs.rename(staging,output);}catch(error){if(previous)await fs.rename(previous,output);throw error;}
 const files=[...catalog.assets,...catalog.templates.flatMap(cloudTemplateFiles)];
 const report={output,templates:catalog.templates.length,pages:jobs.length,assets:assetMap.size,totalBytes:files.reduce((n,f)=>n+f.bytes,0)+(await fs.stat(path.join(output,'catalog.json'))).size,files:files.length+1,maxFileBytes:Math.max(...files.map(f=>f.bytes)),previous};await fs.writeFile(output+'.report.json',JSON.stringify(report,null,2));onProgress(JSON.stringify(report));return report;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const args=process.argv.slice(2),option=name=>{const i=args.indexOf(name);return i>=0?args[i+1]:undefined;};
 await buildLibrary({source:option('--source'),output:option('--output'),ids:option('--ids')?.split(',')});
}
