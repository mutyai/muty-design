import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {dataRoot} from '../server/paths.js';
import {cloudTemplateFiles,digest,validateCatalog,cloudConfig} from '../server/template-cloud.js';
import {atomicJson} from '../server/store.js';
import {serviceOrigin} from '../config/service-origin.js';
export async function uploadLibrary({directory=path.join(dataRoot,'public-template-release'),projectUrl=process.env.MUTY_SUPABASE_URL||process.env.SUPABASE_URL,bucket=process.env.SUPABASE_TEMPLATE_BUCKET||'lex-template',key=process.env.MUTY_SUPABASE_SERVICE_ROLE_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||process.env.SUPABASE_SECRET_KEY,upload=false,activate=false,fetcher=fetch,onProgress=console.log}={}){
 directory=path.resolve(directory);const catalogBytes=await fs.readFile(path.join(directory,'catalog.json')),catalog=validateCatalog(JSON.parse(catalogBytes)),all=[...catalog.assets,...catalog.templates.flatMap(cloudTemplateFiles),{path:'catalog.json',sha256:digest(catalogBytes),bytes:catalogBytes.length}];
 const files=[...new Map(all.map(f=>[f.path,f])).values()];let totalBytes=0;
 // Complete local preflight before sending a single object.
 for(const f of files){const bytes=await fs.readFile(path.join(directory,f.path));if(bytes.length!==f.bytes||digest(bytes)!==f.sha256)throw Error(`Release file changed or is incomplete: ${f.path}`);if(bytes.length>50_000_000)throw Error(`File exceeds 50 MB: ${f.path}`);totalBytes+=bytes.length;}
 onProgress(`Preflight passed for ${files.length} files (${(totalBytes/1e6).toFixed(2)} MB). The index will be published last.`);
 if(!upload)return {dryRun:true,files:files.length,totalBytes};
 if(!projectUrl)throw Error('Set MUTY_SUPABASE_URL explicitly');const base=serviceOrigin(projectUrl);if(!/^[a-zA-Z0-9_-]{1,100}$/.test(bucket))throw Error('Invalid bucket name');
 if(!key)throw Error('Set SUPABASE_SERVICE_ROLE_KEY or SUPABASE_SECRET_KEY in your local environment');if(key.startsWith('sb_publishable_'))throw Error('Publishing templates requires a secret key or a legacy service_role key in your local environment. The configured key is publishable.');if(key.startsWith('eyJ')){let role;try{role=JSON.parse(Buffer.from(key.split('.')[1],'base64url').toString()).role;}catch{}if(role!=='service_role')throw Error('Uploads using legacy keys require the service_role key. Anon and user access keys lack this permission.');}
 const target=new URL(`/storage/v1/object/${bucket}/`,base),publicBase=new URL(`/storage/v1/object/public/${bucket}/`,base),statePath=directory+'.upload-state.json',scope=digest(target.href);let state={scope,files:{}};try{const old=JSON.parse(await fs.readFile(statePath));if(old.scope===scope)state=old;}catch{}
 const headers={apikey:key,...(key.startsWith('eyJ')?{Authorization:'Bearer '+key}:{})};let sent=0,skipped=0;let stateWrite=Promise.resolve();
 async function sendFile(f,i){
  if(f.path!=='catalog.json'&&state.files[f.path]===f.sha256){try{const check=await fetcher(new URL(f.path,publicBase),{method:'HEAD',signal:AbortSignal.timeout(20000)});if(check.ok&&Number(check.headers.get('content-length'))===f.bytes){skipped++;return;}}catch{}}
  const bytes=await fs.readFile(path.join(directory,f.path));let complete=false;
  for(let attempt=0;attempt<4&&!complete;attempt++){
   try{const r=await fetcher(new URL(f.path,target),{method:'POST',redirect:'error',headers:{...headers,'Content-Type':f.path.endsWith('.json')?'application/json':f.path.endsWith('.png')?'image/png':'image/webp','cache-control':f.path==='catalog.json'?'max-age=60':'max-age=31536000','x-upsert':'true'},body:bytes,signal:AbortSignal.timeout(120000)});if(!r.ok){if(r.status<500&&r.status!==429)throw Object.assign(Error(`Upload failed with HTTP ${r.status} for ${f.path}. Check the bucket name and administrator permissions.`),{permanent:true});throw Error(`Temporary upload failure, HTTP ${r.status}`);}await r.arrayBuffer();complete=true;}
   catch(error){if(error.permanent||attempt===3)throw error;await new Promise(resolve=>setTimeout(resolve,Math.min(8000,500*2**attempt)));}
  }
  state.files[f.path]=f.sha256;stateWrite=stateWrite.then(()=>atomicJson(statePath,state));await stateWrite;sent++;if(i%25===0||f.path==='catalog.json')onProgress(`Processed ${i+1}/${files.length} files: ${f.path}`);
 }
 const pending=files.filter(f=>f.path!=='catalog.json');let cursor=0;await Promise.all(Array.from({length:4},async()=>{while(cursor<pending.length){const i=cursor++;await sendFile(pending[i],i);}}));await sendFile(files.find(f=>f.path==='catalog.json'),files.length-1);
 const catalogUrl=new URL('catalog.json',publicBase).href;
 // Verify the published index through the public reader, without any administrator header.
 const verifyUrl=new URL(catalogUrl);verifyUrl.searchParams.set('release',digest(catalogBytes));const response=await fetcher(verifyUrl.href,{signal:AbortSignal.timeout(25000),cache:'no-store'});if(!response.ok||digest(Buffer.from(await response.arrayBuffer()))!==digest(catalogBytes))throw Error('Files uploaded, but public index verification failed. Check that the bucket is public and retry.');
 if(activate)await cloudConfig({enabled:true,catalogUrl});const result={uploaded:sent,skipped,catalogUrl,activated:activate};onProgress(JSON.stringify(result));return result;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const args=process.argv.slice(2),i=args.indexOf('--directory');await uploadLibrary({directory:i>=0?args[i+1]:undefined,upload:args.includes('--upload'),activate:args.includes('--activate')});
}
