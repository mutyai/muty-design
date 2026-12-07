import { execFile } from 'node:child_process';
import { timingSafeEqual } from 'node:crypto';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { objectStorage } from '../cloud/storage/index.js';
import { maxConvertedBytes,maxPptxBytes,pptxPath,signPptxPayload } from '../cloud/pptx-import.js';

const run=promisify(execFile);
const compress=promisify(gzip);
const parser=fileURLToPath(new URL('./import-template-pptx.py',import.meta.url));
const headers={'Access-Control-Allow-Origin':'*','Cache-Control':'no-store'};
const invalid=error=>Response.json({error},{status:400,headers});

export async function convertPptx(request) {
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{...headers,
    'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type'}});
  if(request.method!=='POST')return new Response(null,{status:405,headers});
  let job,input,output;
  try {
    const {payload,signature}=await request.json();
    if(typeof payload!=='string'||payload.length>16000||typeof signature!=='string'||!(/^[0-9a-f]{64}$/).test(signature)
      || !timingSafeEqual(Buffer.from(signature,'hex'),Buffer.from(signPptxPayload(payload),'hex'))) return invalid('Invalid import ticket');
    job=JSON.parse(Buffer.from(payload,'base64url'));
    if(!Number.isFinite(job.expires)||job.expires<Date.now()||!Number.isSafeInteger(job.bytes)||job.bytes<1||job.bytes>maxPptxBytes)
      return invalid('Import expired or invalid. Select the file again.');
    input=pptxPath(job.owner,job.id,'input');
    output=pptxPath(job.owner,job.id,'output');
  } catch {return invalid('Invalid import ticket');}

  let directory;
  try {
    const storage=await objectStorage();
    const url=await storage.signedUrl(input,'get');
    const response=await fetch(url,{redirect:'error',signal:AbortSignal.any([request.signal,AbortSignal.timeout(25000)])});
    if(!response.ok || !response.body)return invalid('Upload the presentation before conversion.');
    if(Number(response.headers.get('content-length'))!==job.bytes) {
      await response.body.cancel();
      return invalid('The uploaded presentation size does not match its ticket.');
    }
    const chunks=[];
    let received=0;
    for await (const chunk of response.body) {
      received+=chunk.length;
      if(received>job.bytes)return invalid('The uploaded presentation size does not match its ticket.');
      chunks.push(chunk);
    }
    if(received!==job.bytes)return invalid('The uploaded presentation size does not match its ticket.');
    directory=await fs.mkdtemp(path.join(tmpdir(),'muty-pptx-'));
    const file=path.join(directory,'source.pptx');
    await fs.writeFile(file,Buffer.concat(chunks));
    const {stdout}=await run(process.env.MUTY_PYTHON || 'python3',[parser,file],{
      timeout:50000,maxBuffer:64*1024*1024,encoding:'buffer',signal:request.signal,
    });
    const result=JSON.parse(stdout);
    if(result.error)return invalid(String(result.error).slice(0,400));
    const compressed=await compress(stdout);
    if(compressed.length>maxConvertedBytes)return invalid('The converted presentation exceeds the size limit.');
    await storage.put(output,compressed,{contentType:'application/octet-stream',abortSignal:AbortSignal.timeout(30000)});
    return Response.json({converted:true},{headers});
  }catch{
    return Response.json({error:'Presentation conversion failed. Please retry.'},{status:503,headers});
  }finally{
    if(directory)await fs.rm(directory,{recursive:true,force:true});
  }
}
