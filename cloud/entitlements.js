import {createClient} from '@supabase/supabase-js';
import {CloudError,adminProjectUrl,unwrap} from './backend.js';

export function usageDB(){
  const key=process.env.MUTY_SUPABASE_SERVICE_ROLE_KEY;
  if(!key)throw new CloudError(503,'Workspace usage storage is not configured.');
  return createClient(adminProjectUrl(),key,{auth:{persistSession:false,autoRefreshToken:false}});
}
export async function reserveBlob(owner,id,bytes){
  const result=await usageDB().rpc('muty_reserve_blob',{uid:owner,aid:id,size_bytes:bytes});
  if(result.error?.message==='Cloud storage limit reached')throw new CloudError(409,result.error.message);
  unwrap(result);
}
export async function membershipSummary(user){
  const summary=unwrap(await usageDB().rpc('muty_membership_summary',{uid:user.id}).single());
  const credits=Math.round(summary.credits*10/7);
  const used=Math.round((summary.credits-summary.remaining)*10/7);
  return {...summary,credits,remaining:credits-used};
}
