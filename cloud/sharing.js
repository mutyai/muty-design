import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {usageDB} from './entitlements.js';
import {CloudError,unwrap,assetId,workId,signedBlob,resolveAssets,storeWorkflowPhoto} from './backend.js';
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

  if(action==='share_status'){
    const row=unwrap(await filter(owned().select('token:value->>token')).maybeSingle());
    return {url:row?workbenchOrigin+path(workId.parse(row.token)):null};
  }
  const p=await load(user,id);
  if(!p.draft||(args.revision!==undefined&&p.revision!==args.revision)||!p.draft.slides.length||p.draft.slides.length>30)
    throw new CloudError(409,'Reopen the design and try again.');
  const value={token:randomUUID(),title:p.name,pages:p.draft.slides.map(s=>publishedCanvas(s.canvas))};
  if(preview.safeParse(p.cover).success)value.cover=p.cover;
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
  // Source paths are owner-scoped. The storage collector retains assets
  // referenced by other works, so an owner's copy can use the same bytes.
  if(owner_id!==user.id){
    const nodes=pages.flatMap(canvasObjects).filter(n=>n.assetRef?.kind==='source');
    const ids=[...new Set(nodes.map(n=>n.assetRef.sourceId))];
    const copied=new Map();
    async function worker(){
      while(ids.length){
        const id=ids.shift();
        try{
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
        }catch(error){
          ids.length=0;
          throw error;
        }
      }
    }
    // Bound concurrent decodes for large photos.
    await Promise.all(Array.from({length:Math.min(2,ids.length)},worker));
    for(const node of nodes)node.assetRef=copied.get(node.assetRef.sourceId);
  }
  return {title:z.string().max(150).parse(value.title),document:{pages}};
}
// Replace storage references with indices scoped to the visible snapshot.
function viewModel(value){
  const pages=z.array(z.unknown()).min(1).max(30).parse(value.pages).map(publishedCanvas);
  const refs=[],indices=new Map();
  for(const page of pages)for(const node of canvasObjects(page)){
    if(!node.assetRef)continue;
    const key=JSON.stringify(node.assetRef);
    if(!indices.has(key))indices.set(key,refs.push(node.assetRef)-1);
    node.assetRef=indices.get(key);
  }
  return {pages,refs};
}
const headers={'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
export async function sharedPage(token,image=null){
  const {value,owner_id}=await lookup(token);
  const legacy=Array.isArray(value.images);
  const {pages,refs}=legacy?{}:viewModel(value);
  if(image!==null){
    if(!refs||!/^\d{1,5}$/.test(image)||!refs[Number(image)])throw unavailable();
    const ref=refs[Number(image)];
    const links=await resolveAssets({id:workId.parse(owner_id)},[ref]);
    const link=links[ref.sourceId||ref.id];
    const response=await fetch(link.url||link,{signal:AbortSignal.timeout(15000)});
    if(!response.ok)throw unavailable();
    const sharp=(await import('sharp')).default;
    const input=sharp(Buffer.from(await response.arrayBuffer()),{limitInputPixels:48000000});
    const info=await input.metadata();
    if(!['png','jpeg','webp','avif','heif','gif'].includes(info.format))throw unavailable();
    let data=await input.rotate().webp({quality:88}).toBuffer();
    for(const quality of [68,45,25]){
      if(data.length<4100000)break;
      data=await input.webp({quality}).toBuffer();
    }
    return new Response(data,{headers:{...headers,'Content-Type':'image/webp'}});
  }
  const {publicPage}=await import('./public-design/gallery.mjs');
  const html=publicPage({title:value.title,images:legacy?previews.parse(value.images):null,pages,cover:preview.safeParse(value.cover).data,token});
  return new Response(html,{headers:{...headers,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; script-src 'self'; connect-src 'self'; img-src 'self' data: blob:; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}});
}
