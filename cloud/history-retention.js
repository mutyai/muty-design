import {gzipSync,gunzipSync} from 'node:zlib';
import {historyLifetime,pruneHistory} from '../server/edit-history.js';
import {assetIds} from './personal-storage.js';
import {unwrap} from './backend.js';
import {usageDB} from './entitlements.js';

const day=86400000;
const workTable='muty_remote_works';

function generated(source){
  if(source.sourceRole)return source.sourceRole==='artwork';
  // Old attachArtworkSource records had this shape. Never infer from title alone.
  return source.type==='image' && source.mime==='image/jpeg' && source.content==='' &&
    source.origin?.title===source.title && Object.keys(source.origin||{}).length===1 &&
    !source.contentHash && !source.detached && !source.imageEdit && !source.archived;
}

export function planHistoryCleanup(row,now=Date.now()){
  const {archive,sources=[],...meta}=row.studio;
  const history=archive?JSON.parse(gunzipSync(Buffer.from(archive,'base64'),{maxOutputLength:64*1024*1024})):{};
  const state={...meta,...history,updatedAt:row.updated_at};
  if(history.draftHistory)state.draftHistory={...history.draftHistory};
  pruneHistory(state,now);
  const live=new Set();
  assetIds([row.document,state],live);
  const {draftHistory,editorBaseline,ratioLayouts,updatedAt,...studio}=state;
  if(draftHistory||editorBaseline||ratioLayouts){
    studio.archive=gzipSync(JSON.stringify({draftHistory,editorBaseline,ratioLayouts})).toString('base64');
  }
  const released=[];
  let waiting=false;
  // Editing other pages should not indefinitely postpone reclamation.
  const recentlyExpired=new Set();
  for(const entry of [...(history.draftHistory?.undo||[]),...(history.draftHistory?.redo||[])]){
    if(Date.parse(entry.at)<=now-historyLifetime)assetIds(entry.draft,recentlyExpired);
  }
  if(Date.parse(meta.editorBaselineAt)<=now-historyLifetime)assetIds(history.editorBaseline,recentlyExpired);
  if(Date.parse(meta.outlineUndoAt)<=now-historyLifetime)assetIds(meta.outlineUndo,recentlyExpired);
  studio.sources=sources.map(source=>({...source})).filter(source=>{
    if(!generated(source)||!Array.isArray(meta.selectedSourceIds)||
        !/^[0-9a-f]{64}$/.test(source.id))return true;
    if(live.has(source.id)){delete source.unusedSince;return true;}
    source.unusedSince ||= row.updated_at;
    if(!recentlyExpired.has(source.id)&&!(Date.parse(source.unusedSince)<=now-historyLifetime)){
      waiting=true;
      return true;
    }
    released.push(source.id);
    return false;
  });
  const pending=draftHistory||editorBaseline||studio.outlineUndo||waiting;
  studio.historyNextCheck=pending?new Date(now+day-60000).toISOString():'never';
  return {studio,released};
}

export async function sweepHistory(client=usageDB(),now=Date.now(),budgetMs=15000){
  const deadline=Date.now()+budgetMs;
  const result={checked:0,queued:0,failed:0};
  let after;
  while(Date.now()<deadline){
    let query=client.from(workTable).select('id,owner_id,revision,updated_at,studio,document')
      .not('studio','is',null)
      .or('studio->>historyNextCheck.is.null,studio->>historyNextCheck.lte.'+new Date(now).toISOString())
      .order('id').limit(5);
    if(after)query=query.gt('id',after);
    const rows=unwrap(await query);
    for(const row of rows){
      if(Date.now()>=deadline)return result;
      after=row.id;
      if(row.studio.job?.status==='running'||row.studio.hostInput)continue;
      try{
        const {studio,released}=planHistoryCleanup(row,now);
        // Register before unlinking. On a failed compare-and-set the existing
        // work still protects every image. No blob is deleted by this pass.
        if(released.length)unwrap(await client.from('muty_image_edit_assets').upsert(
          released.map(asset_id=>({owner_id:row.owner_id,asset_id,image_edit:true,
            unreferenced_since:null,checked_at:new Date(now).toISOString()})),
          {onConflict:'owner_id,asset_id'}));
        const changed=unwrap(await client.from(workTable).update({studio})
          .eq('owner_id',row.owner_id).eq('id',row.id).eq('revision',row.revision)
          .eq('updated_at',row.updated_at).select('id').maybeSingle());
        if(changed){result.checked++;result.queued+=released.length;}
      }catch(error){result.failed++;console.error('History cleanup skipped a work',error.code||error.name);}
    }
    if(rows.length<5)break;
  }
  return result;
}
