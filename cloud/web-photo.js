import {lookup} from 'node:dns/promises';
import {request} from 'node:https';
import ipaddr from 'ipaddr.js';
import sharp from 'sharp';

const maxBytes=8*1024*1024;
const photoType=/^image\/(jpeg|png|webp)(?:;|$)/i;
export function publicPhotoUrl(value){
  const url=URL.parse(typeof value==='string'?value:'');
  if(url?.protocol!=='https:'||url.username||url.password||url.port||!url.hostname.includes('.')||
    ipaddr.isValid(url.hostname)||url.hostname.endsWith('.'))return null;
  url.hash='';
  return url;
}

async function responseFor(url,signal){
  const addresses=await lookup(url.hostname,{all:true});
  if(!addresses.length||addresses.some(({address})=>ipaddr.process(address).range()!=='unicast')){
    throw Error('Image host must resolve to public addresses.');
  }
  const {address,family}=addresses[0];
  // Pin the checked address while retaining the original HTTPS hostname for TLS.
  return await new Promise((resolve,reject)=>{
    request(url,{signal,agent:false,autoSelectFamily:false,lookup:(_host,_options,callback)=>callback(null,address,family),
      headers:{Accept:'image/jpeg,image/png,image/webp'}},resolve).once('error',reject).end();
  });
}

export async function downloadWebPhoto(input){
  const signal=AbortSignal.timeout(8000);
  let url=publicPhotoUrl(input);
  for(let i=0;url&&i<3;i++){
    const response=await responseFor(url,signal);
    if([301,302,303,307,308].includes(response.statusCode)&&response.headers.location){
      response.destroy();
      url=publicPhotoUrl(new URL(response.headers.location,url).href);
      continue;
    }
    if(response.statusCode!==200||!photoType.test(response.headers['content-type']||'')||
       Number(response.headers['content-length'])>maxBytes){
      response.destroy();
      return null;
    }
    const chunks=[];
    let size=0;
    for await(const chunk of response){
      size+=chunk.length;
      if(size>maxBytes)return null;
      chunks.push(chunk);
    }
    const image=sharp(Buffer.concat(chunks),{limitInputPixels:25_000_000});
    const {format}=await image.metadata();
    if(!['jpeg','png','webp'].includes(format))return null;
    return image.rotate().resize({width:1280,height:1280,fit:'inside',withoutEnlargement:true}).jpeg({quality:90}).toBuffer();
  }
  return null;
}
