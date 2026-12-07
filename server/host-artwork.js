import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {atomicJson,projectDir,withProject} from './store.js';
import {inside} from './paths.js';

const file=(workId,id)=>{
 if(!/^[a-f0-9-]{36}$/.test(id))throw Error('素材请求编号无效');
 return path.join(projectDir(workId),'artwork-requests',id+'.json');
};

// The host already owns ImageGen. Let that same Agent supply the finished
// artwork rather than launching another Codex agent just to call one tool.
export async function requestHostArtwork(project,{prompt,referenceImages=[],imageAspect},signal,onProgress,{timeoutMs=180000}={}){
 const request={id:randomUUID(),jobId:project.job.id,status:'waiting',createdAt:new Date().toISOString(),prompt,referenceImages,imageAspect};
 const filename=file(project.id,request.id);await atomicJson(filename,request);
 await onProgress({phase:'awaiting-assets',message:'正在生成独立素材…',assetRequest:{requestId:request.id,intent:'generate',referenceRole:'style',prompt,referenceImages,imageAspect}});
 const deadline=Date.now()+timeoutMs;
 try{
  while(Date.now()<deadline){
   signal?.throwIfAborted();const current=JSON.parse(await fs.readFile(filename,'utf8'));
   if(current.status==='ready')return {image:{data:(await fs.readFile(current.imagePath)).toString('base64'),provenance:{provider:'Host ImageGen',generatedAt:current.receivedAt}}};
   await new Promise(resolve=>setTimeout(resolve,100));
  }
  throw Error('等待当前 Agent 的素材超过3分钟，可在原任务重试');
 }catch(error){
  const current=JSON.parse(await fs.readFile(filename,'utf8'));if(current.status==='waiting')await atomicJson(filename,{...current,status:signal?.aborted?'cancelled':'expired'});throw error;
 }
}

export async function provideHostArtwork({workId,requestId,imagePath}){
 return withProject(workId,async project=>{
  const filename=file(workId,requestId),request=JSON.parse(await fs.readFile(filename,'utf8'));
  if(request.status==='ready'&&project.job?.id===request.jobId)return {workId,requestId,accepted:true};
  if(project.job?.status!=='running'||project.job.id!==request.jobId||project.job.progress?.assetRequest?.requestId!==requestId)throw Error('素材请求已结束或与当前任务不匹配');
  // Only the native generated-image directory is accepted, never arbitrary files.
  const allowed=await fs.realpath(path.join(process.env.CODEX_HOME||path.join(os.homedir(),'.codex'),'generated_images'));
  if(!path.isAbsolute(imagePath))throw Error('请提供原生生图返回的绝对路径');
  const actual=await fs.realpath(imagePath);if(!inside(allowed,actual))throw Error('素材不在受信任的原生生图目录');
  const stat=await fs.stat(actual);
  if(!stat.isFile())throw Error('请选择原生生图目录中的图片文件');
  if(stat.size>40*1024*1024)throw Error('素材超过40 MB');
  if(request.status!=='waiting')throw Error('素材请求已停止');
  const bytes=await sharp(actual,{limitInputPixels:40_000_000}).rotate().resize(2400,2400,{fit:'inside',withoutEnlargement:true}).png().toBuffer();
  const destination=filename.replace(/\.json$/,'.png'),temporary=destination+'.'+randomUUID()+'.tmp';await fs.writeFile(temporary,bytes);await fs.rename(temporary,destination);
  await atomicJson(filename,{...request,status:'ready',imagePath:destination,receivedAt:new Date().toISOString()});
  return {workId,requestId,accepted:true};
 });
}
