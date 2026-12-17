// Stage original files without importing, extracting text, OCR or model calls.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createReadStream} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {dataRoot} from './paths.js';
const directory=path.join(dataRoot,'attachments');
export async function stageAttachments(paths){
 if(!Array.isArray(paths)||!paths.length||paths.length>100)throw Error('choose_files_or_folders');
 const results=[];
 for(const filename of paths){
  if(typeof filename!=='string'||!path.isAbsolute(filename))throw Error('invalid_attachment_path');
  const stat=await fs.stat(filename);if(!stat.isFile()&&!stat.isDirectory())throw Error('choose_files_or_folders');
  const id=randomUUID(),folder=path.join(directory,id),label=path.basename(filename),target=path.join(folder,label);
  await fs.mkdir(folder,{recursive:true});
  try{
   await fs.cp(filename,target,{recursive:true});
   let thumbnail='';
   if(stat.isFile()&&/\.(png|jpe?g|webp|gif|avif|heic|tiff?|bmp)$/i.test(label))try{const bytes=await sharp(target).rotate().resize(100,100,{fit:'cover'}).jpeg({quality:75}).toBuffer();thumbnail=`data:image/jpeg;base64,${bytes.toString('base64')}`;}catch{}
   const meta={id,label,path:target,thumbnail,directory:stat.isDirectory()};
   if(stat.isFile()){
     const hash=createHash('sha256');
     for await(const bytes of createReadStream(target))hash.update(bytes);
     meta.contentHash=hash.digest('hex');
   }
   await fs.writeFile(path.join(folder,'attachment.json'),JSON.stringify(meta));results.push(meta);
  }catch(error){await fs.rm(folder,{recursive:true,force:true});throw error;}
 }
 return {attachments:results};
}
export async function readAttachments(ids){
 if(!Array.isArray(ids)||ids.length>100)throw Error('invalid_attachment_list');
 return Promise.all([...new Set(ids)].map(async id=>{if(typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id))throw Error('invalid_attachment_id');try{return JSON.parse(await fs.readFile(path.join(directory,id,'attachment.json'),'utf8'));}catch{throw Error('attachment_unavailable_add_again');}}));
}
