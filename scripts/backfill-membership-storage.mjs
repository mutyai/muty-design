// After applying the membership migration, record pre-existing private blobs.
// Re-running is safe. Records for uploads already reserved by the app win.
import {objectStorage} from '../cloud/storage/index.js';
import {usageDB} from '../cloud/entitlements.js';
import {unwrap} from '../cloud/backend.js';
const db=usageDB();
const storage=await objectStorage();
let cursor,count=0;
do{
  const page=await storage.list({prefix:'users/',cursor,limit:500});
  const rows=page.blobs.flatMap(blob=>{
    const match=/^users\/([0-9a-f-]{36})\/([0-9a-f]{64})$/.exec(blob.pathname);
    return match&&blob.size>0?[{owner_id:match[1],asset_id:match[2],bytes:blob.size}]:[];
  });
  if(rows.length)unwrap(await db.from('muty_blob_usage').upsert(rows,{onConflict:'owner_id,asset_id',ignoreDuplicates:true}));
  count+=rows.length;
  cursor=page.hasMore?page.cursor:undefined;
}while(cursor);
console.log('Checked',count,'stored assets.');
