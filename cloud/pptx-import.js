import { createHmac, randomUUID } from 'node:crypto';
import { objectStorage, storageProvider } from './storage/index.js';
import { z } from 'zod';

export const maxPptxBytes=12*1024*1024;
export const maxConvertedBytes=40*1024*1024;
const uploadType='application/octet-stream';
const importOwner=z.string().uuid();
export const importId=z.string().uuid();
export const pptxPath=(owner,id,part)=>'imports/'+importOwner.parse(owner)+'/'+importId.parse(id)+'/'+part;

export function signPptxPayload(payload) {
  const standalone=process.env.MUTY_RUNTIME==='standalone';
  // Existing Vercel Python deployments keep their current signing key.
  const secret=standalone ? process.env.MUTY_PPTX_TICKET_SECRET : process.env.BLOB_READ_WRITE_TOKEN;
  if (!secret || (standalone && Buffer.byteLength(secret)<32)) throw Error('The PPTX ticket secret is not configured.');
  return createHmac('sha256',secret).update('pptx:'+payload).digest('hex');
}

export async function preparePptx(user,bytes) {
  z.number().int().min(1).max(maxPptxBytes).parse(bytes);
  const id=randomUUID(),input=pptxPath(user.id,id,'input'),output=pptxPath(user.id,id,'output');
  const storage=await objectStorage();
  const standalone=process.env.MUTY_RUNTIME==='standalone';
  const expires=Date.now()+300000;
  if (!standalone && storageProvider()!=='vercel') throw Error('Use the standalone runtime for PPTX import with S3 storage.');
  const [upload,read]=await Promise.all([
    storage.signedUrl(input,'put',{allowedContentTypes:[uploadType],maximumSizeInBytes:bytes}),
    storage.signedUrl(output,'get'),
  ]);
  const ticket=standalone
    ? {owner:user.id,id,bytes,expires}
    : {source:await storage.signedUrl(input,'get'),
       dest:await storage.signedUrl(output,'put',{allowedContentTypes:[uploadType],maximumSizeInBytes:maxConvertedBytes}),expires};
  const payload=Buffer.from(JSON.stringify(ticket)).toString('base64url');
  return {id,upload,read,payload,signature:signPptxPayload(payload)};
}

export async function releasePptx(user,id) {
  await (await objectStorage()).del([pptxPath(user.id,id,'input'),pptxPath(user.id,id,'output')]);
  return {released:true};
}
