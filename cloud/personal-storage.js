import { gunzipSync } from 'node:zlib';
import {objectStorage} from './storage/index.js';
import { CloudError, unwrap } from './backend.js';

const works = 'muty_remote_works';
const library = 'muty_studio_library';
const assetPattern = /^[a-f0-9]{64}$/;

export function assetIds(value, ids) {
  if (typeof value === 'string') {
    if (assetPattern.test(value)) ids.add(value);
  } else if (value && typeof value === 'object') {
    for (const field of Object.values(value)) assetIds(field, ids);
  }
}

export function workAssets(row, ids, {includeEditRegistrations=true}={}) {
  assetIds(row.document, ids);
  const { archive, sources, ...studio } = row.studio || {};
  assetIds(studio, ids);
  assetIds(includeEditRegistrations?sources:sources?.filter(source=>source.imageEdit!==true), ids);
  if (archive) {
    assetIds(JSON.parse(gunzipSync(Buffer.from(archive, 'base64'), {
      maxOutputLength: 64 * 1024 * 1024,
    })), ids);
  }
}

export async function scan(query, key, visit) {
  const size = 20;
  let after;
  while (true) {
    let page = query().order(key).limit(size);
    if (after) page = page.gt(key, after);
    const rows = unwrap(await page);
    for (const row of rows) visit(row);
    if (rows.length < size) return;
    after = rows.at(-1)[key];
  }
}

export async function deletePersonalStorage(user, kind, id) {
  const { client } = user;
  const work = kind === 'work';
  const owned = table => client.from(table);
  const target = query => query.eq('owner_id', user.id).eq(work ? 'id' : 'key', id);
  const table = work ? works : library;
  const cleanupKey = 'cleanup:' + id;
  const cleanup = query => query.eq('owner_id', user.id).eq('key', cleanupKey);
  const row = unwrap(await target(owned(table).select(work ? 'document,studio,revision' : 'value')).maybeSingle());
  const pending = unwrap(await cleanup(owned(library).select('value')).maybeSingle());
  const candidates = new Set((pending?.value || []).filter(asset => assetPattern.test(asset)));
  if (row) {
    if (work) workAssets(row, candidates);
    else assetIds(row.value, candidates);
    if (candidates.size) {
      unwrap(await owned(library).upsert({
        owner_id: user.id, key: cleanupKey, value: [...candidates],
      }, { onConflict: 'owner_id,key' }));
    }
    let deletion = target(owned(table).delete());
    if (work) deletion = deletion.eq('revision', row.revision);
    const deleted = unwrap(await deletion.select(work ? 'id' : 'key').maybeSingle());
    if (!deleted) throw new CloudError(409, 'This item changed. Try deleting it again.');
  }

  if(!work&&/^tpl-[a-f0-9-]{36}$/.test(id)){
    unwrap(await owned(library).delete().eq('owner_id',user.id).like('key','thumb:'+id+':%'));
  }
  if (!candidates.size) return { deleted: true, id, releasedFiles: 0 };

  // Include archived rows and history because they can still contain live references.
  const referenced = new Set();
  await scan(() => owned(works).select('id,document,studio').eq('owner_id', user.id), 'id',
    row => workAssets(row, referenced));
  await scan(() => owned(library).select('key,value').eq('owner_id', user.id).like('key', 'tpl-%'), 'key',
    row => assetIds(row.value, referenced));
  await scan(() => owned(library).select('key,value').eq('owner_id', user.id).like('key','image-history:%'), 'key',
    row=>{if(Date.parse(row.value?.expiresAt)>Date.now())assetIds(row.value.assetIds,referenced);});
  await scan(() => owned(library).select('key,value').eq('owner_id', user.id).like('key','share:%'), 'key',
    row => assetIds(row.value, referenced));
  const paths = [...candidates].filter(asset => !referenced.has(asset)).map(asset => 'users/' + user.id + '/' + asset);
  for (let index = 0; index < paths.length; index += 100) {
    const batch=paths.slice(index,index+100);
    await (await objectStorage()).del(batch);
    const {usageDB}=await import('./entitlements.js');
    unwrap(await usageDB().from('muty_blob_usage').delete().eq('owner_id',user.id).in('asset_id',batch.map(path=>path.split('/').pop())));
  }
  unwrap(await cleanup(owned(library).delete()));
  return { deleted: true, id, releasedFiles: paths.length };
}
