import { createClient } from '@supabase/supabase-js';
import {serviceOrigin} from '../config/service-origin.js';
import { objectStorage } from './storage/index.js';
import { createHash, randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { normalizeCanvasDocument, canvasObjects } from '../server/canvas-document.js';
import { createCloudLibrary } from '../server/template-cloud.js';
import { cloudDesignPlan, composeCloudPlan, DesignLayoutError } from './design-layout.js';
import { canvasRatio } from '../web/canvas-limits.js';
import catalog from '../config/public-template-library.json' with { type: 'json' };

export const library = createCloudLibrary({
  root: path.join(tmpdir(), 'muty-public-templates'),
  config: async () => catalog,
});
export const catalogBase = new URL('./', catalog.catalogUrl);
const workTable = 'muty_remote_works';
const maxImageBytes = 20 * 1024 * 1024;
export const workId = z.string().uuid();
export const assetId = z.string().regex(/^[a-f0-9]{64}$/);
export const templateId = z.string().regex(/^cloud-tpl-[a-f0-9-]{36}$/);
export const templateSearch = z.object({ query: z.string().max(100).default(''), ratio: z.string().max(8).default(''), offset: z.number().int().min(0).max(5000).default(0) });
export const uploadInput = z.object({ type: z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/octet-stream']), bytes: z.number().int().min(1).max(100 * 1024 * 1024) }).refine(file => file.type==='application/octet-stream' || file.bytes<=maxImageBytes, {message:'Images must be at most 20 MB.'});
const refs = z.object({
  slot: z.number().int().min(0).max(59),
  id: assetId,
  width: z.number().int().min(1).max(10000),
  height: z.number().int().min(1).max(10000),
});
export const planInput = z.object({
  designPlan: cloudDesignPlan,
  prompt: z.string().max(3000).optional().describe("When available, copy the user’s original creative request for this design in their own words, up to 3000 characters."),
  artwork: z.array(refs).max(60).default([]).describe("Zero-based slots, in page order. For composed pages count page imageBrief first, then each nonempty block imageBrief in block order, regardless of visual position."),
});
export const saveInput = z.object({ id: workId, revision: z.number().int().min(0), title: z.string().trim().min(1).max(150), document: z.unknown() });

export class CloudError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function adminProjectUrl() {
  const url = process.env.MUTY_SUPABASE_URL;
  if (!url) throw new CloudError(503, 'Supabase project URL has not been configured.');
  return serviceOrigin(url,{allowLoopback:true});
}

export function publicConfig() {
  const key = process.env.MUTY_SUPABASE_PUBLISHABLE_KEY;
  // The browser configuration must never expose a Supabase administrative key.
  let publishable = key?.startsWith('sb_publishable_');
  if (key && !publishable) {
    try { publishable = JSON.parse(Buffer.from(key.split('.')[1], 'base64url')).role === 'anon'; } catch {}
  }
  return {
    url: process.env.MUTY_SUPABASE_URL ? adminProjectUrl() : undefined,
    key: publishable && process.env.MUTY_SUPABASE_URL ? key : undefined,
  };
}

export async function cloudUser(request) {
  const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) throw new CloudError(401, 'Sign in to access your workspace.');
  const { url, key } = publicConfig();
  if (!key) throw new CloudError(503, 'Supabase login has not been configured.');
  const client = createClient(url, key, {
    global: { headers: { Authorization: 'Bearer ' + token } },
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) throw new CloudError(401, 'Sign in again to continue.');
  const identity = value => ({id:value.id,email:value.email,user_metadata:{
    display_name:value.user_metadata?.display_name,full_name:value.user_metadata?.full_name,
  }});
  return {client,id:workId.parse(data.user.id),email:data.user.email,profile:identity(data.user),
    async updateDisplayName(name){
      const response=await fetch(url+'/auth/v1/user',{method:'PUT',headers:{apikey:key,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({data:{display_name:name}})});
      if(!response.ok)throw new CloudError(response.status,'The account request could not be completed. Try again.');
      return identity(await response.json());
    }};
}

export function unwrap(result) {
  if (result.error) {
    if(/^Free plan allows (20|100) saved designs$/.test(result.error.message))throw new CloudError(409,result.error.message);
    console.error('Muty database operation failed', result.error.code);
    throw new CloudError(503, 'Work storage is unavailable. Please try again.');
  }
  return result.data;
}

export async function searchTemplates(input) {
  const { query, ratio, offset } = templateSearch.parse(input);
  const { templates, offline } = await library.metadata();
  if (!templates.length) throw new CloudError(503, 'The public template library is unavailable.');
  const term = query.trim().toLocaleLowerCase();
  const ratioOf = entry => entry.ratio || canvasRatio(entry.canvasSize);
  const matches = templates.filter(entry => (!ratio || ratioOf(entry) === ratio) &&
    [entry.name, ...(entry.tags || [])].some(value => value.toLocaleLowerCase().includes(term)));
  matches.sort((a, b) => Number(ratioOf(b) === '3:4') - Number(ratioOf(a) === '3:4') ||
    String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
  return { total: matches.length, offset, offline, templates: matches.slice(offset, offset + 24).map(t => ({
    id: t.id, name: t.name, ratio: ratioOf(t), pageCount: t.variants.length,
    thumbnail: new URL(t.variants[0].thumbnail.path, catalogBase).href,
  })) };
}

export async function listWorks({ client }) {
  return unwrap(await client.from(workTable).select('id,title,revision,updated_at').order('updated_at', { ascending: false }).limit(50));
}

export async function getWork({ client }, id) {
  const work = unwrap(await client.from(workTable).select('id,title,document,revision,updated_at').eq('id', workId.parse(id)).maybeSingle());
  if (!work) throw new CloudError(404, 'This work is unavailable.');
  const {coverKey,coverThumbnail,...document}=work.document;
  work.document = workDocument.parse(document);
  work.document.pages = work.document.pages.map(normalizeCanvasDocument);
  return work;
}

async function insertWork({ client }, title, document, studio) {
  return unwrap(await client.from(workTable).insert({ title, document, studio }).select('id,title,document,revision,updated_at').single());
}

export async function newWork(user, source = {}) {
  if (!source.templateId) return insertWork(user, 'Untitled design', { pages: [
    normalizeCanvasDocument({ version: 1, width: 1080, height: 1440, background: '#fff8f2', objects: [] }),
  ] });
  const entry = await library.entry(templateId.parse(source.templateId));
  return insertWork(user, entry.name, { pages: entry.variants.map(page => page.canvas) });
}

function blobPath(user, id) {
  return 'users/' + user.id + '/' + assetId.parse(id);
}

export async function signedBlob(user, id, operation, restrictions = {}) {
  const pathname = blobPath(user, id);
  try {
    return await (await objectStorage()).signedUrl(pathname,operation,restrictions);
  } catch {
    throw new CloudError(503, 'Private file storage is unavailable in this deployment.');
  }
}

export async function storeWorkflowPhoto(user,bytes,contentType='image/jpeg'){
  const id=createHash('sha256').update(bytes).digest('hex');
  const {reserveBlob}=await import('./entitlements.js');
  // The user can insert only. A conflict target would also require SELECT on owner_id.
  const registration=await user.client.from('muty_image_edit_assets').insert({asset_id:id,image_edit:false});
  // The only unique constraint is the owner's content hash.
  if(registration.error?.code!=='23505')unwrap(registration);
  await reserveBlob(user.id,id,bytes.length);
  await (await objectStorage()).put(blobPath(user,id),bytes,{contentType});
  return {kind:'source',sourceId:id,imageIndex:0};
}

export async function requestUpload(user, input) {
  const { type, bytes } = uploadInput.parse(input);
  const id = randomBytes(32).toString('hex');
  const imageEdit=input.purpose==='image-edit';
  if(imageEdit&&type!=='image/png')throw new CloudError(400,'Image edits must upload a PNG.');
  const url=await signedBlob(user,id,'put',{allowedContentTypes:[type],maximumSizeInBytes:bytes});
  const {reserveBlob}=await import('./entitlements.js');
  unwrap(await user.client.from('muty_image_edit_assets').insert({asset_id:id,image_edit:imageEdit}));
  await reserveBlob(user.id,id,bytes);
  return {id,url};
}

export async function resolveAssets(user, rawRefs) {
  const refs = z.array(z.union([
    z.object({kind: z.literal('design'), id: assetId}),
    z.object({kind: z.literal('source'), sourceId: assetId, imageIndex: z.literal(0)}),
  ])).max(120).parse(rawRefs);
  if(!user&&refs.some(ref=>ref.kind==='source'))throw new CloudError(401,'Sign in to access private files.');
  let publicAssets;
  if (refs.some(ref => ref.kind === 'design')) {
    const data = await library.catalog();
    publicAssets = new Map(data.assets?.map(info => [info.id, info.path]));
  }
  const entries = await Promise.all(refs.map(async ref => {
    if (ref.kind === 'source') return [ref.sourceId, await signedBlob(user, ref.sourceId, 'get')];
    const pathname = publicAssets.get(ref.id);
    if (!pathname) {
      const {publicAssetLinks}=await import('../server/personal-assets.js');
      const item=await publicAssetLinks(ref.id);
      return [ref.id,item];
    }
    return [ref.id, new URL(pathname, catalogBase).href];
  }));
  return Object.fromEntries(entries);
}

export function outlineFor(draft,creation={}) {
  return {stage:'editing',method:creation.templateId?'template':'ai',templateId:creation.templateId||'magazine',style:creation.prompt||'',
    draft:{...draft,slides:draft.slides.map(({canvas,...s})=>s)},pages:draft.slides.map(()=>({expression:'editorial',visual:''}))};
}

export async function createFromPlan(user, input) {
  const { designPlan, artwork, prompt = '' } = planInput.parse(input);
  const { draft, art } = await composeCloudPlan(designPlan, artwork);
  const assigned = new Set();
  for (const {slot} of artwork) {
    const target = art[slot];
    if (!target || assigned.has(slot)) throw new CloudError(400, 'An illustration slot is invalid or duplicated.');
    assigned.add(slot);
  }
  // Bound concurrent storage calls. Preserve layer order regardless of latency.
  for(let i=0;i<artwork.length;i+=4){
    await Promise.all(artwork.slice(i,i+4).map(async({id})=>{
      const url = await signedBlob(user, id, 'head');
      const asset = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(10000) });
      if (!asset.ok || !asset.headers.get('content-type')?.startsWith('image/')) {
        throw new CloudError(400, 'Upload every assigned illustration before creating the work.');
      }
    }));
  }
  for (const {slot,id,width,height} of artwork){
    const { box, page } = art[slot];
    const scale = Math.min(box.width / width, box.height / height);
    draft.slides[page].canvas.objects.push({
      type: 'Image', id: randomBytes(16).toString('hex'), assetRef: { kind: 'source', sourceId: id, imageIndex: 0 },
      originX: 'left', originY: 'top', width, height, scaleX: scale, scaleY: scale,
      left: box.left + (box.width - width * scale) / 2, top: box.top + (box.height - height * scale) / 2,
    });
  }
  const creation = { prompt, pageCount: draft.slides.length, ratio: canvasRatio(draft.slides[0].canvas), templateId: '', attachments: [] };
  const outline = outlineFor(draft, creation);
  outline.stage = 'done';
  outline.style = [designPlan.style.direction, designPlan.style.artwork].filter(Boolean).join('\n');
  outline.pages = designPlan.pages.map(({ layout, composition, kicker, footer, imageBrief, blocks }) => {
    const visual = [imageBrief, ...blocks.map(block => block.imageBrief)].filter(Boolean).join('\n').slice(0, 1200);
    return { expression: visual ? 'illustration' : 'editorial', visual, layout, ...(composition ? {composition} : {}), kicker, footer };
  });
  const work = await insertWork(user, draft.title, {
    pages: draft.slides.map(slide => normalizeCanvasDocument(slide.canvas)),
    caption: draft.body, tags: draft.tags,
  }, {
    creation, creationNamed: true, topic: prompt.slice(0, 200),
    outline, draft: outline.draft, hasDraft: true, pageCount: creation.pageCount,
  });
  return { work, unfilledIllustrations: art.flatMap((item, slot) => assigned.has(slot) ? [] : [{ slot, page: item.page + 1, brief: item.brief }]) };
}

const workDocument = z.object({
  pages: z.array(z.unknown()).min(1).max(30),
  caption: z.string().max(1500).optional(),
  tags: z.array(z.string().max(24)).max(10).optional(),
}).strict();

export async function saveWork({ client }, input) {
  const { id, revision, title, document } = saveInput.parse(input);
  const data = workDocument.parse(document);
  try {
    data.pages = data.pages.map(normalizeCanvasDocument);
  } catch (error) {
    throw new CloudError(400, error.message);
  }
  for (const page of data.pages) {
    for (const object of canvasObjects(page)) {
      if (object.type === 'Image' && object.assetRef.kind === 'source') assetId.parse(object.assetRef.sourceId);
    }
  }
  if (Buffer.byteLength(JSON.stringify(data)) > 3_000_000) throw new CloudError(400, 'This design is too large to save.');
  const work = unwrap(await client.from(workTable).update({
    title, document: data, revision: revision + 1, updated_at: new Date().toISOString(),
  }).eq('id', id).eq('revision', revision).select('id,title,revision,updated_at').maybeSingle());
  if (!work) throw new CloudError(409, 'This design has changed or is unavailable. Reload it before saving.');
  return work;
}

export function errorResponse(error) {
  if (error instanceof DesignLayoutError) return Response.json({ error: error.message }, { status: 400 });
  if (error instanceof CloudError) return Response.json({ error: error.message }, { status: error.status });
  if (error instanceof z.ZodError || error instanceof SyntaxError) return Response.json({ error: 'The request contains invalid fields.' }, { status: 400 });
  console.error('Muty cloud operation failed', error.name);
  return Response.json({ error: 'The request could not be completed.' }, { status: 500 });
}
