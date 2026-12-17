import { randomUUID } from 'node:crypto';
import {objectStorage} from './storage/index.js';
import { createClient } from '@supabase/supabase-js';
import { adminProjectUrl, unwrap } from './backend.js';
import { assetIds, scan, workAssets } from './personal-storage.js';

const grace = 48 * 60 * 60 * 1000;
const uploads = 'muty_image_edit_assets';
const leases = 'muty_image_cleanup_leases';
const library = 'muty_studio_library';

function owned(client, table, owner) {
  return client.from(table).select().eq('owner_id', owner);
}

export async function ownerReferences(client, owner, now) {
  const referenced = new Set();
  await scan(() => client.from('muty_remote_works').select('id,document,studio').eq('owner_id', owner), 'id',
    row => workAssets(row, referenced, {includeEditRegistrations:false}));
  await scan(() => client.from(library).select('key,value').eq('owner_id', owner).like('key', 'tpl-%'), 'key',
    row => assetIds(row.value, referenced));
  await scan(() => client.from(library).select('key,value').eq('owner_id', owner).like('key', 'image-history:%'), 'key',
    row => {
      if(Date.parse(row.value?.expiresAt)>now)assetIds(row.value.assetIds,referenced);
    });
  // A public snapshot can outlive every edit and even the original work.
  await scan(() => client.from(library).select('key,value').eq('owner_id', owner).like('key', 'share:%'), 'key',
    row => assetIds(row.value, referenced));
  return referenced;
}

export function classifyImageEdits(rows, referenced, now) {
  const adoptedUploads = [], referencedAgain = [], newlyUnused = [], expired = [];
  for(const row of rows) {
    if(referenced.has(row.asset_id)) {
      if(row.image_edit===false)adoptedUploads.push(row.asset_id);
      else if(row.unreferenced_since!==null)referencedAgain.push(row.asset_id);
    }else if(row.unreferenced_since===null) {
      newlyUnused.push(row.asset_id);
    }else if(Date.parse(row.unreferenced_since)<=now-grace) {
      expired.push(row.asset_id);
    }
  }
  return {adoptedUploads,referencedAgain,newlyUnused,expired};
}

async function updateRows(client, owner, ids, data) {
  for(let start=0;start<ids.length;start+=100){
    unwrap(await client.from(uploads).update(data).eq('owner_id',owner).in('asset_id',ids.slice(start,start+100)));
  }
}

async function removeExpired(client, owner, ids, now, deadline) {
  const storage=await objectStorage();
  let removed=0;
  for(let start=0;start<ids.length && Date.now()<deadline;start+=12){
    const batch=ids.slice(start,start+12);
    const found=await Promise.all(batch.map(async id=>{
      const pathname=`users/${owner}/${id}`;
      const entry=await storage.head(pathname,{abortSignal:AbortSignal.timeout(5000)});
      return entry ? {id,pathname,oldEnough:new Date(entry.uploadedAt).getTime()<=now-grace} : {id,missing:true};
    }));
    const deletions=found.filter(item=>item.oldEnough);
    if(deletions.length){
      await storage.del(deletions.map(item=>item.pathname),{abortSignal:AbortSignal.timeout(5000)});
      removed+=deletions.length;
    }
    const finished=found.filter(item=>item.oldEnough||item.missing).map(item=>item.id);
    if(finished.length)unwrap(await client.from('muty_blob_usage').delete().eq('owner_id',owner).in('asset_id',finished));
    if(finished.length)unwrap(await client.from(uploads).delete().eq('owner_id',owner).in('asset_id',finished));
  }
  return removed;
}

async function cleanupOwner(client, owner, deadline) {
  const token=randomUUID();
  if(!unwrap(await client.rpc('muty_claim_image_cleanup',{target_owner:owner,claim_token:token})))return 0;
  let removed;
  const now=Date.now(), timestamp=new Date(now).toISOString();
  try{
    const references=await ownerReferences(client,owner,now);
    const rows=[];
    await scan(() => owned(client,uploads,owner), 'asset_id', row=>rows.push(row));
    const {adoptedUploads,referencedAgain,newlyUnused,expired}=classifyImageEdits(rows,references,now);
    for(let start=0;start<adoptedUploads.length;start+=100){
      unwrap(await client.from(uploads).delete().eq('owner_id',owner).in('asset_id',adoptedUploads.slice(start,start+100)));
    }
    await updateRows(client,owner,referencedAgain,{unreferenced_since:null});
    await updateRows(client,owner,newlyUnused,{unreferenced_since:timestamp});
    removed=await removeExpired(client,owner,expired,now,deadline);
    unwrap(await client.from(uploads).update({checked_at:timestamp}).eq('owner_id',owner));
  }finally{
    unwrap(await client.from(leases).delete().eq('owner_id',owner).eq('token',token));
  }
  unwrap(await client.from(library).delete().eq('owner_id',owner).like('key','image-history:%')
    .lt('value->>expiresAt',timestamp));
  return removed;
}

export async function cleanupImageEdits({budgetMs=20000}={}) {
  const key=process.env.MUTY_IMAGE_CLEANUP_SUPABASE_KEY;
  if(!key)return {removed:0,owners:0,configured:false};
  const client=createClient(adminProjectUrl(),key,{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
    global:{fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.timeout(8000)})},
  });
  const deadline=Date.now()+budgetMs;
  const result={removed:0,owners:0,failedOwners:0,configured:true};
  // The oldest observations go first, including tickets for uploads that
  // never completed. A bounded run leaves the rest queued for the next cron.
  const rows=unwrap(await client.from(uploads).select('owner_id').order('checked_at').limit(100));
  for(const owner of new Set(rows.map(row=>row.owner_id))){
    if(Date.now()>=deadline)break;
    try{
      result.removed+=await cleanupOwner(client,owner,deadline);
      result.owners++;
    }catch(error){
      console.error('Image edit cleanup skipped an account',error.name);
      result.failedOwners++;
    }
  }
  return result;
}
