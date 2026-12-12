import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {dataRoot} from './paths.js';
import sharp from 'sharp';
import {renderAnimatedSvg} from './animated-image.js';
import {animationPath,uploadBackground} from './design.js';

const root=path.join(dataRoot,'personal-assets');
const cloudRoot=process.env.MUTY_PERSONAL_ASSET_URL;
const useLocalAssets=!cloudRoot || process.env.CONTENT_STUDIO_PERSONAL_ASSETS_LOCAL==='1';
let cloudCatalog, loadingCatalog;
const remoteFiles=new Map();
async function download(relative,maxBytes){
  const response=await fetch(new URL(relative,cloudRoot),{redirect:'error',signal:AbortSignal.timeout(18000)});
  if(!response.ok)throw Error(`Could not read the cloud asset (HTTP ${response.status}).`);
  if(Number(response.headers.get('content-length'))>maxBytes)throw Error('cloud_asset_too_large');
  const bytes=Buffer.from(await response.arrayBuffer());
  if(bytes.length>maxBytes)throw Error('cloud_asset_too_large');
  return bytes;
}
// Version 1 catalogues and older clients use translated category names.
const legacyCategories=new Map([
  ['\u63d2\u753b', 'illustrations'],
  ['\u56fe\u7247', 'photos'],
  ['\u52a8\u6548', 'motion'],
  ['\u5f62\u72b6', 'shape'],
]);
const categoryId=category=>legacyCategories.get(category)??category;
async function catalog(){
  if(!useLocalAssets){
    if(cloudCatalog?.expires>Date.now())return cloudCatalog.items;
    if(!loadingCatalog)loadingCatalog=(async()=>{
      const data=JSON.parse(await download('catalog.json',10*1024*1024));
      if(data.version!==1||!Array.isArray(data.items)||data.items.some(item=>
        !item||!item.files?.original||!item.files?.still||!item.files?.thumbnail||
        (categoryId(item.category)==='motion'&&!item.files.motion)))throw Error('invalid_cloud_asset_catalog');
      cloudCatalog={items:data.items,expires:Date.now()+60_000};
      return data.items;
    })().finally(()=>{loadingCatalog=null;});
    return loadingCatalog;
  }
  try{return JSON.parse(await fs.readFile(path.join(root,'catalog.json'),'utf8'));}
  catch(error){if(error.code==='ENOENT')return [];throw error;}
}
async function assetBytes(item,kind,localName){
  if(!item.files)return fs.readFile(path.join(root,localName));
  const ref=item.files[kind];
  if(!ref||!/^objects\/[0-9a-f]{64}\.(png|webp|jpg|svg)$/.test(ref.path)||
    !/^[0-9a-f]{64}$/.test(ref.sha256)||!Number.isSafeInteger(ref.bytes)||ref.bytes<1||ref.bytes>50_000_000)
    throw Error('invalid_cloud_asset_file_index');
  if(!remoteFiles.has(ref.path)){
    const task=(async()=>{
      const bytes=await download(ref.path,ref.bytes);
      if(bytes.length!==ref.bytes||createHash('sha256').update(bytes).digest('hex')!==ref.sha256)
        throw Error('cloud_asset_integrity_check_failed');
      return bytes;
    })().finally(()=>remoteFiles.delete(ref.path));
    remoteFiles.set(ref.path,task);
  }
  return remoteFiles.get(ref.path);
}
export async function listPersonalAssets({category,query='',offset=0}){
  const terms=String(query).toLowerCase().slice(0,150).trim().split(/\s+/).filter(Boolean);
  const matches=(await catalog()).filter(item=>{
    const searchable=[item.displayName,item.name,item.author,item.tags,item.category].join(' ').toLowerCase();
    return categoryId(item.category)===categoryId(category)&&terms.every(term=>searchable.includes(term));
  });
  const start=Math.max(0,Number.isSafeInteger(offset)?offset:0);
  return {items:matches.slice(start,start+24).map(({files,...item})=>item),total:matches.length};
}
async function personalAsset(id){
  if(!/^[0-9a-f]{64}$/.test(id||''))throw Error('invalid_personal_asset_id');
  const item=(await catalog()).find(entry=>entry.id===id);
  if(!item)throw Error('personal_asset_unavailable');
  return item;
}
export async function publicAssetLinks(id) {
  const item=await personalAsset(id);
  const url=kind=>{
    const file=item.files?.[kind];
    if(!file||!/^objects\/[a-f0-9]{64}\.(png|jpg|webp)$/.test(file.path))throw Error('Invalid public material');
    return new URL(file.path,cloudRoot).href;
  };
  return {name:item.name,url:url('still'),animationUrl:item.files?.motion?url('motion'):undefined};
}
export async function personalAssetPreview(id){
  const item=await personalAsset(id);
  const webp=categoryId(item.category)==='motion'&&item.previewFormat==='webp';
  const svg=categoryId(item.category)==='motion'&&!webp;
  const extension=webp?'.webp':svg?'.svg':'.thumb.png';
  const contentType=webp?'image/webp':svg?'image/svg+xml':'image/png';
  const bytes=await assetBytes(item,categoryId(item.category)==='motion'?'original':'thumbnail',id+extension);
  return {dataUrl:'data:'+contentType+';base64,'+bytes.toString('base64')};
}
const conversions=new Map();
export async function preparePersonalMotion(id,width,height){
  const original=await fs.readFile(path.join(root,id+'.svg'));
  const hash=createHash('sha256').update(`svg-motion-v1:${width}x${height}:`).update(original).digest('hex');
  const filename=path.join(root,'motion-cache',hash+'.webp');
  try{return await fs.readFile(filename);}catch(error){if(error.code!=='ENOENT')throw error;}
  if(!conversions.has(hash)){
    const conversion=(async()=>{
      const motion=await renderAnimatedSvg(original,width,height);
      const temporary=filename+'.'+randomUUID()+'.tmp';
      await fs.mkdir(path.dirname(filename),{recursive:true});
      try{await fs.writeFile(temporary,motion);await fs.rename(temporary,filename);}
      finally{await fs.rm(temporary,{force:true});}
      return motion;
    })().finally(()=>conversions.delete(hash));
    conversions.set(hash,conversion);
  }
  return conversions.get(hash);
}
export async function importPersonalAsset(project,id){
  const item=await personalAsset(id);
  const [bytes,cloudMotion]=await Promise.all([
    assetBytes(item,'still',id+'.png'),
    item.files&&categoryId(item.category)==='motion'?assetBytes(item,'motion',id+'.webp'):null,
  ]);
  const asset=await uploadBackground(project,{name:item.name,data:bytes.toString('base64')});
  const {width,height}=await sharp(bytes).metadata();
  if(categoryId(item.category)==='motion'&&!asset.animated){
    const motion=cloudMotion||(item.previewFormat==='webp'
      ? await assetBytes(item,'motion',id+'.webp')
      : await preparePersonalMotion(id,width,height));
    await fs.writeFile(animationPath(project.id,asset.id),motion);
    asset.animated=true;
  }
  asset.attribution={source:item.source,author:item.author,license:item.license,licenseUrl:item.licenseUrl};
  return {asset,still:{width,height,dataUrl:'data:image/png;base64,'+bytes.toString('base64')}};
}
