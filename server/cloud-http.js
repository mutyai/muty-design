import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import remote from '../api/remote.js';
import mcp from '../api/mcp.js';
import cleanup from '../api/cleanup.js';
import stripeWebhook from '../api/stripe-webhook.js';
import {GET as oauthResource} from '../api/oauth-resource.js';
import {GET as openAIChallenge} from '../api/openai-apps-challenge.js';
import {workbenchOrigin} from '../cloud/public-address.js';
import {convertPptx} from './cloud-pptx.js';

const staticRoot=fileURLToPath(new URL('../cloud-dist/',import.meta.url));
const maxBodyBytes=32*1024*1024;
const typeByExtension=new Map(Object.entries({
  '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8','.json':'application/json','.svg':'image/svg+xml','.png':'image/png',
  '.jpg':'image/jpeg','.webp':'image/webp','.wasm':'application/wasm','.xml':'application/xml',
  '.txt':'text/plain; charset=utf-8',
}));
const handlers=new Map([
  ['/api/remote',remote.fetch],['/api/mcp',mcp.fetch],['/api/cleanup',cleanup.fetch],
  ['/api/stripe-webhook',stripeWebhook.fetch],['/api/pptx',convertPptx],
  ['/.well-known/openai-apps-challenge',openAIChallenge],
  ['/.well-known/oauth-protected-resource/api/mcp',oauthResource],
  ['/.well-known/oauth-protected-resource/design/api/mcp',oauthResource],
]);
const workspace=new Set(['/','/auth/callback','/oauth/consent']);

async function bodyFor(req,limit) {
  if (Number(req.headers['content-length'])>limit) return null;
  const chunks=[];
  let bytes=0;
  for await(const chunk of req.iterator({destroyOnReturn:false})){
    bytes+=chunk.length;
    if(bytes>limit)return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function staticFile(url,route,res,sendBody){
  const requested=workspace.has(route)?'index.html':decodeURIComponent(route).replace(/^\/+|\/+$/g,'');
  const filename=path.resolve(staticRoot,requested);
  if(!filename.startsWith(staticRoot)) {res.writeHead(404).end();return;}
  const candidates=path.extname(requested)?[filename]:[filename+'.html',path.join(filename,'index.html')];
  for(const candidate of candidates){
    const stat=await fs.stat(candidate).catch(error=>{
      if(error.code==='ENOENT'||error.code==='ENOTDIR')return null;
      throw error;
    });
    if(!stat?.isFile())continue;
    const headers={
      'Content-Type':typeByExtension.get(path.extname(candidate))||'application/octet-stream',
      'Content-Length':stat.size,
      'Cache-Control':path.basename(candidate).startsWith('muty-web-')?'public, max-age=31536000, immutable':'no-cache',
      'Access-Control-Allow-Origin':'*',
    };
    if(route.startsWith('/cutout/'))headers['Cross-Origin-Resource-Policy']='cross-origin';
    if(workspace.has(route) && ['work','task','auth','checkout_session'].some(key=>url.searchParams.has(key)))
      headers['X-Robots-Tag']='noindex';
    res.writeHead(200,headers);
    if(sendBody)await pipeline(createReadStream(candidate),res);
    else res.end();
    return;
  }
  res.writeHead(404).end();
}

export function createCloudServer(){
  return createServer(async(req,res)=>{
    const abort=new AbortController();
    res.once('close',()=>{if(!res.writableFinished)abort.abort();});
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    try{
      // Treat the public origin as configuration, rather than trusting proxy or Host headers.
      if(!req.url?.startsWith('/')||req.url.startsWith('//')){res.writeHead(400).end();return;}
      const url=new URL(workbenchOrigin);
      const query=req.url.indexOf('?');
      url.pathname=query===-1?req.url:req.url.slice(0,query);
      url.search=query===-1?'':req.url.slice(query);
      const route=url.pathname.replace(/^\/design(?=\/|$)/,'')||'/';
      if(route==='/healthz' && req.method==='GET'){res.writeHead(200,{'Content-Type':'text/plain'}).end('ok');return;}
      const share=route.match(/^\/share\/([a-f0-9-]{36})$/);
      if(share)url.searchParams.set('share',share[1]);
      const handler=share?remote.fetch:handlers.get(route);
      if(!handler){
        if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405).end();return;}
        await staticFile(url,route,res,req.method==='GET');
        return;
      }
      const method=req.method;
      const body=method==='GET'||method==='HEAD'||method==='OPTIONS'?undefined:
        await bodyFor(req,route==='/api/pptx'?24000:maxBodyBytes);
      if(body===null){res.writeHead(413,{Connection:'close'}).end();return;}
      const response=await handler(new Request(url,{method,headers:req.headers,body,signal:abort.signal}));
      res.writeHead(response.status,Object.fromEntries(response.headers));
      if(response.body&&method!=='HEAD')await pipeline(Readable.fromWeb(response.body),res);
      else res.end();
    }catch(error){
      if(abort.signal.aborted || res.destroyed)return;
      if(res.headersSent){res.destroy();return;}
      res.writeHead(error instanceof URIError?400:500).end();
    }
  });
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  await fs.access(path.join(staticRoot,'index.html'));
  const port=Number(process.env.PORT||3000);
  createCloudServer().listen(port,process.env.MUTY_HTTP_HOST||'127.0.0.1',()=>{
    console.log('Muty Design standalone listening on port',port);
  });
}
