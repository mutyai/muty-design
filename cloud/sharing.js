import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {usageDB} from './entitlements.js';
import {CloudError,unwrap,assetId,workId,signedBlob,storeWorkflowPhoto} from './backend.js';
import {canvasObjects,normalizeCanvasDocument} from '../server/canvas-document.js';
import {workbenchOrigin} from './public-address.js';

const table='muty_studio_library';
const unavailable=()=>new CloudError(404,'This share is unavailable.');
const preview=z.string().max(450000).regex(/^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/);
const previews=z.array(preview).min(1).max(30);
const path=token=>'/design/share/'+token;
export function publishedCanvas(input){
  const page=normalizeCanvasDocument(input);
  const clean=nodes=>nodes.filter(n=>n.visible&&n.opacity>0).map(n=>{
    n.name=n.type;
    if(n.objects)n.objects=clean(n.objects);
    if(n.assetRef?.kind==='source')assetId.parse(n.assetRef.sourceId);
    return n;
  }).filter(n=>!n.objects||n.objects.length);
  page.objects=clean(page.objects);
  return normalizeCanvasDocument(page);
}
export async function manageShare(user,action,args,load){
  const id=workId.parse(args.id),key='share:'+id;
  const owned=()=>user.client.from(table);
  const filter=q=>q.eq('owner_id',user.id).eq('key',key);
  if(action==='share_revoke'){
    unwrap(await filter(owned().delete()));
    return {url:null};
  }
  const p=await load(user,id);
  if(action==='share_status'){
    const row=unwrap(await filter(owned().select('token:value->>token')).maybeSingle());
    return {url:row?workbenchOrigin+path(workId.parse(row.token)):null};
  }
  const images=previews.parse(args.images);
  if(!p.draft||p.revision!==args.revision||images.length!==p.draft.slides.length)
    throw new CloudError(409,'Reopen the design and try again.');
  const value={token:randomUUID(),title:p.name,images,pages:p.draft.slides.map(s=>publishedCanvas(s.canvas))};
  if(JSON.stringify(images).length>3000000)throw new CloudError(413,'Preview too large.');
  unwrap(await owned().upsert({owner_id:user.id,key,value},{onConflict:'owner_id,key'}));
  return {url:workbenchOrigin+path(value.token)};
}
async function lookup(token){
  if(!workId.safeParse(token).success)throw unavailable();
  const row=unwrap(await usageDB().from(table).select('owner_id,key,value').like('key','share:%').eq('value->>token',token).limit(1).maybeSingle());
  if(!row||row.value.token!==token)throw unavailable();
  return row;
}
export async function remix(user,token){
  const {owner_id,value}=await lookup(token);
  const pages=z.array(z.unknown()).min(1).max(30).parse(value.pages).map(publishedCanvas);
  const copied=new Map();
  for(const page of pages)for(const node of canvasObjects(page)){
    if(node.assetRef?.kind!=='source')continue;
    const id=node.assetRef.sourceId;
    if(!copied.has(id)){
      const url=await signedBlob({id:workId.parse(owner_id)},id,'get');
      const res=await fetch(url,{signal:AbortSignal.timeout(15000)});
      if(!res.ok)throw unavailable();
      const bytes=Buffer.from(await res.arrayBuffer());
      const sharp=(await import('sharp')).default;
      const image=sharp(bytes,{limitInputPixels:48000000});
      const info=await image.metadata();
      if(!['png','jpeg','webp','avif','heif','gif'].includes(info.format))throw unavailable();
      const clean=await image.rotate().webp({quality:94}).toBuffer();
      copied.set(id,await storeWorkflowPhoto(user,clean,'image/webp'));
    }
    node.assetRef=copied.get(id);
  }
  return {title:z.string().max(150).parse(value.title),document:{pages}};
}
export async function sharedPage(token){
  const {value}=await lookup(token);
  const {publicPage}=await import('./public-design/gallery.mjs');
  const html=publicPage({title:value.title,images:previews.parse(value.images),token});
  return new Response(html,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'none'; base-uri 'none'"}});
}
