import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {atomicJson,projectDir,withProject} from './store.js';
import {inside} from './paths.js';

const file=(workId,id)=>{
 if(!/^[a-f0-9-]{36}$/.test(id))throw Error('invalid_artwork_request_id');
 return path.join(projectDir(workId),'artwork-requests',id+'.json');
};

// The host already owns ImageGen. Let that same Agent supply the finished
// artwork rather than launching another Codex agent just to call one tool.
export async function requestHostArtwork(project,{prompt,referenceImages=[],imageAspect},signal,onProgress,{timeoutMs=180000}={}){
 const request={id:randomUUID(),jobId:project.job.id,status:'waiting',createdAt:new Date().toISOString(),prompt,referenceImages,imageAspect};
 const filename=file(project.id,request.id);await atomicJson(filename,request);
 await onProgress({phase:'awaiting-assets',message:'generating_standalone_artwork',assetRequest:{requestId:request.id,intent:'generate',referenceRole:'style',prompt,referenceImages,imageAspect}});
 const deadline=Date.now()+timeoutMs;
 try{
  while(Date.now()<deadline){
   signal?.throwIfAborted();const current=JSON.parse(await fs.readFile(filename,'utf8'));
   if(current.status==='ready')return {image:{data:(await fs.readFile(current.imagePath)).toString('base64'),provenance:{provider:'Host ImageGen',generatedAt:current.receivedAt}}};
   await new Promise(resolve=>setTimeout(resolve,100));
  }
  throw Error('host_artwork_wait_timed_out');
 }catch(error){
  const current=JSON.parse(await fs.readFile(filename,'utf8'));if(current.status==='waiting')await atomicJson(filename,{...current,status:signal?.aborted?'cancelled':'expired'});throw error;
 }
}

export async function provideHostArtwork({workId,requestId,imagePath}){
 return withProject(workId,async project=>{
  const filename=file(workId,requestId),request=JSON.parse(await fs.readFile(filename,'utf8'));
  if(request.status==='ready'&&project.job?.id===request.jobId)return {workId,requestId,accepted:true};
  if(project.job?.status!=='running'||project.job.id!==request.jobId||project.job.progress?.assetRequest?.requestId!==requestId)throw Error('artwork_request_ended_or_mismatched');
  // Only the native generated-image directory is accepted, never arbitrary files.
  const allowed=await fs.realpath(path.join(process.env.CODEX_HOME||path.join(os.homedir(),'.codex'),'generated_images'));
  if(!path.isAbsolute(imagePath))throw Error('artwork_requires_absolute_path');
  const actual=await fs.realpath(imagePath);if(!inside(allowed,actual))throw Error('artwork_outside_trusted_directory');
  const stat=await fs.stat(actual);
  if(!stat.isFile())throw Error('choose_image_in_artwork_directory');
  if(stat.size>40*1024*1024)throw Error('artwork_exceeds_size_limit');
  if(request.status!=='waiting')throw Error('artwork_request_stopped');
  const bytes=await sharp(actual,{limitInputPixels:40_000_000}).rotate().resize(2400,2400,{fit:'inside',withoutEnlargement:true}).png().toBuffer();
  const destination=filename.replace(/\.json$/,'.png'),temporary=destination+'.'+randomUUID()+'.tmp';await fs.writeFile(temporary,bytes);await fs.rename(temporary,destination);
  await atomicJson(filename,{...request,status:'ready',imagePath:destination,receivedAt:new Date().toISOString()});
  return {workId,requestId,accepted:true};
 });
}
