import {createHash} from 'node:crypto';
import sharp from 'sharp';

// Only the owner can read/write derivatives. Keep them out of template exports.
export function previewVersion(t){
  return createHash('sha256').update('webp-v1:').update(JSON.stringify([t.version,t.variants],(_,value)=>
    value&&typeof value==='object'&&!Array.isArray(value)
      ?Object.fromEntries(Object.keys(value).sort().map(key=>[key,value[key]])):value)).digest('hex');
}
export function previewIndex(t,args){
  const index=args.variantId===undefined?0:t.variants.findIndex(v=>v.id===args.variantId);
  if(index<0)throw Error('template_page_not_found');
  return index;
}
export async function validatePreview(t,args){
  const version=previewVersion(t);
  if(args.previewVersion!==version)return null;
  const src=args.previewImage;
  const format=typeof src==='string'&&/^data:image\/(webp|png);base64,/.exec(src)?.[1];
  if(!format||src.length>3200000)throw Error('invalid_template_image_id');
  let bytes=Buffer.from(src.slice(src.indexOf(',')+1),'base64');
  const image=sharp(bytes,{limitInputPixels:1800000});
  const meta=await image.metadata();
  if(meta.format!==format||meta.width>1280||meta.height>1800||meta.pages>1)throw Error('invalid_template_image_id');
  if(format==='png'||bytes.length>262000){
    bytes=await image.resize(640,1280,{fit:'inside',withoutEnlargement:true}).webp({quality:82}).toBuffer();
  }else await image.stats();
  if(bytes.length>262000)return null;
  return {version,previewImage:'data:image/webp;base64,'+bytes.toString('base64')};
}
