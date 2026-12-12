import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import sharp from 'sharp';
import {pluginRoot} from './paths.js';
import {atomicJson} from './store.js';
import {localPython} from './local-extractor.js';
import {templateRoot,importTemplatePackage} from './template-library.js';
import {canvasObjects,normalizeCanvasDocument} from './canvas-document.js';
import {fitTemplateDocuments} from './render-canvas.js';
const execute=promisify(execFile);
const staged=id=>{if(!/^[a-f0-9-]{36}$/.test(id))throw Error('invalid_pptx_preview_id');return path.join(templateRoot,'pptx-previews',id+'.json');};
export async function previewPptxTemplate({data,name='Imported design.pptx'}){
  if(typeof data!=='string'||data.length>16*1024*1024||!/^[A-Za-z0-9+/]+={0,2}$/.test(data))throw Error('invalid_pptx_data_or_size');
  const bytes=Buffer.from(data,'base64');if(bytes.subarray(0,2).toString()!=='PK')throw Error('choose_a_valid_pptx');
  const importId=randomUUID(),folder=path.join(templateRoot,'pptx-previews');await fs.mkdir(folder,{recursive:true});
  for(const item of await fs.readdir(folder))if(/^[a-f0-9-]{36}\.(json|pptx)$/.test(item)){const candidate=path.join(folder,item),stat=await fs.stat(candidate);if(Date.now()-stat.mtimeMs>24*60*60*1000)await fs.rm(candidate,{force:true});}
  const file=path.join(folder,importId+'.pptx');await fs.writeFile(file,bytes);
  let result;try{const {stdout}=await execute(await localPython(['pptx','PIL']),[path.join(pluginRoot,'server','import-template-pptx.py'),file],{timeout:45000,maxBuffer:40*1024*1024});result=JSON.parse(stdout);if(result.error)throw Error(result.error,{cause:new Error(result.detail||result.error)});}finally{await fs.rm(file,{force:true});}
  const assets={},assetViews={};
  for(const [id,value] of Object.entries(result.assets)){
    const source=Buffer.from(value,'base64'),original=await sharp(source,{limitInputPixels:40_000_000}).metadata();let buffer;
    for(const size of [1600,1360,1080,900]){buffer=await sharp(source,{limitInputPixels:40_000_000}).rotate().resize(size,Math.round(size*4/3),{fit:'inside',withoutEnlargement:true}).png({compressionLevel:9}).toBuffer();if(buffer.length<=3*1024*1024)break;}
    if(buffer.length>3*1024*1024)throw Error('pptx_images_too_large');
    const hash=createHash('sha256').update(buffer).digest('hex'),{width,height}=await sharp(buffer).metadata();assets[id]={hash,data:buffer.toString('base64'),width,height,ratioX:width/original.width,ratioY:height/original.height};assetViews[JSON.stringify({kind:'design',id:hash})]={dataUrl:'data:image/png;base64,'+buffer.toString('base64'),width,height};
  }
  const variants=result.pages.map((p,i)=>{
    for(const o of canvasObjects(p.canvas).filter(o=>o.type==='Image')){const asset=assets[o.pendingAsset];if(!asset)throw Error('pptx_image_missing');o.assetRef={kind:'design',id:asset.hash};o.width*=asset.ratioX;o.height*=asset.ratioY;o.cropX*=asset.ratioX;o.cropY*=asset.ratioY;o.scaleX/=asset.ratioX;o.scaleY/=asset.ratioY;delete o.pendingAsset;}
    const canvas=normalizeCanvasDocument(p.canvas),text=canvasObjects(canvas).filter(o=>typeof o.text==='string'&&o.text.trim()&&!['Chart label', '\u56fe\u8868\u6807\u7b7e'].includes(o.name)),title=text.slice().sort((a,b)=>b.fontSize-a.fontSize||a.top-b.top)[0],body=text.filter(o=>o!==title).sort((a,b)=>b.text.length-a.text.length)[0];
    if(!title)throw Error("pptx_requires_editable_text",{cause:new Error(`No editable text on slide ${i+1}`)});
    title.binding='title';title.role='title';if(body){body.binding='body';body.role='body';}
    const slots=canvasObjects(canvas).filter(o=>o.binding||o.type==='Image').map(o=>({objectId:o.id,field:o.type==='Image'?'image':o.binding,height:o.height,width:o.width}));
    return {id:'pptx-'+i,name:`Page ${i+1}`,kind:p.kind,canvas,slots};
  });
  // A substituted display font can be much wider than Canva's source font. Fit every
  // original text box, including fixed labels, before previewing or storing it.
  if(Object.keys(result.report.fontSubstitutions).length){
    const fitted=await fitTemplateDocuments(variants.map(v=>({canvas:v.canvas,slots:canvasObjects(v.canvas).filter(o=>typeof o.text==='string').map(o=>({objectId:o.id,field:'source',height:o.height}))})));
    for(const [i,page] of fitted.entries()){
      const previous=new Map(canvasObjects(variants[i].canvas).filter(o=>typeof o.text==='string').map(o=>[o.id,o.fontSize]));
      for(const o of canvasObjects(page.canvas).filter(o=>typeof o.text==='string'))o.top-=(previous.get(o.id)-o.fontSize)*1.13*.222;
      variants[i].canvas=page.canvas;if(page.warnings.length)result.warnings.push({slideIndex:i,message:'pptx_replacement_font_overflow'});
    }
  }
  const pkg={format:'content-studio-template',version:1,template:{name:String(name).replace(/\.pptx$/i,'').slice(0,80),description:'Editable design imported from a PowerPoint file',tags:['PPTX','Imported'],originalSize:{width:result.report.sourceWidth,height:result.report.sourceHeight,unit:'emu'},variants},assets:Object.fromEntries(Object.values(assets).map(a=>[a.hash,a.data]))};
  await atomicJson(staged(importId),{package:pkg,createdAt:Date.now(),warnings:result.warnings,report:result.report});
  return {importId,name:pkg.template.name,warnings:result.warnings,report:result.report,pages:variants.map((v,i)=>({slideIndex:i,variantId:v.id,variantName:v.name,canvas:v.canvas,slots:v.slots,assets:assetViews}))};
}
export async function commitPptxTemplate({importId,name,tags,slotMappings={}}){
  let stagedInput;try{stagedInput=JSON.parse(await fs.readFile(staged(importId),'utf8'));}catch(e){if(e.code==='ENOENT')throw Error('pptx_preview_expired');throw e;}
  if(Date.now()-stagedInput.createdAt>24*60*60*1000)throw Error('pptx_preview_older_than_one_day');
  const pkg=stagedInput.package;if(name)pkg.template.name=String(name).slice(0,80);if(tags)pkg.template.tags=String(tags).split(/[\s,，]+/).filter(Boolean);
  for(const v of pkg.template.variants){v.slots=canvasObjects(v.canvas).flatMap(o=>{const m=slotMappings[o.id],field=m?(typeof m==='string'?m:m.field):o.type==='Image'?'image':o.binding;if(!field)return [];return [{objectId:o.id,field,height:Math.min(1440,Math.max(16,Number(m?.height)||o.height)),width:o.width}];});}
  return importTemplatePackage(pkg);
}
