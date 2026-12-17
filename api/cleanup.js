import { timingSafeEqual } from 'node:crypto';
import {objectStorage} from '../cloud/storage/index.js';
import {sweepHistory} from '../cloud/history-retention.js';
import { cleanupImageEdits } from '../cloud/image-edit-cleanup.js';

export default {
  async fetch(request) {
    const secret=process.env.CRON_SECRET;
    const supplied=Buffer.from(request.headers.get('authorization')||'');
    const expected=Buffer.from('Bearer '+secret);
    if(request.method!=='GET'||!secret||supplied.length!==expected.length||!timingSafeEqual(supplied,expected)){
      return new Response(null,{status:401});
    }
    const storage=await objectStorage();
    const cutoff=Date.now()-24*60*60*1000;
    let cursor,removed=0;
    do{
      const result=await storage.list({prefix:'imports/',cursor,limit:250});
      const expired=result.blobs.filter(blob=>/^imports\/[a-f0-9-]{36}\/[a-f0-9-]{36}\/(input|output)$/.test(blob.pathname)&&new Date(blob.uploadedAt).getTime()<cutoff);
      if(expired.length){await storage.del(expired.map(blob=>blob.pathname));removed+=expired.length;}
      cursor=result.hasMore?result.cursor:undefined;
    }while(cursor);
    let history;
    try{history=await sweepHistory();}
    catch(error){history={failed:true};console.error('History maintenance failed',error.code||error.name);}
    const imageEdits=await cleanupImageEdits();
    return Response.json({removed,imageEdits,history},{headers:{'Cache-Control':'no-store'}});
  }
};
