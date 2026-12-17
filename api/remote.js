import {workbenchOrigin} from '../cloud/public-address.js';
import {usageDB} from '../cloud/entitlements.js';
import {deploymentFeatures} from '../cloud/deployment-features.js';
import {workspaceAction} from '../cloud/workspace-actions.js';
import {guestStudio} from '../cloud/studio.js';
import {cloudUser,publicConfig,errorResponse,resolveAssets,CloudError} from '../cloud/backend.js';

export default {
  async fetch(request) {
    try {
      if (request.method === 'GET') {
        const token=new URL(request.url).searchParams.get('share');
        if(token!==null){
          try{return await (await import('../cloud/sharing.js')).sharedPage(token,new URL(request.url).searchParams.get("image"));}
          catch{
            const asset=new URL(request.url).searchParams.has('image');
            const body=asset?null:(await import('../cloud/public-design/gallery.mjs')).expiredPage();
            return new Response(body,{status:404,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex','Referrer-Policy':'no-referrer'}});
          }
        }
        const config = publicConfig();
        if (!config.key) return Response.json(
          {error:'This deployment is awaiting its Supabase configuration.',code:'AUTH_NOT_CONFIGURED',features:deploymentFeatures()},
          {status:503,headers:{'Cache-Control':'no-store'}},
        );
        return Response.json({ ...config, features:deploymentFeatures(), emailOnboarding: process.env.MUTY_EMAIL_ONBOARDING === '1' }, {
          headers: { 'Cache-Control': 'no-store' },
        });
      }
      if (request.method !== 'POST') return new Response(null, { status: 405 });
      const { action, payload } = await request.json();
      if(action==='codex_funnel'){
        if(request.headers.get('origin')!==workbenchOrigin||!deploymentFeatures().analytics||
           !['open','cloud','local'].includes(payload))return new Response(null,{status:400});
        const {error}=await usageDB().rpc('muty_record_codex_click',{choice:payload});
        return new Response(null,{status:error?503:204});
      }
      if(!request.headers.has('authorization')){
        if(action==='studio')return Response.json(await guestStudio(payload?.action,payload?.args));
        if(action==='assets')return Response.json(await resolveAssets(null,payload?.refs));
      }
      const user = await cloudUser(request);
      const data=await workspaceAction(user,action,payload,request.signal);
      return Response.json(data, { headers: { 'Cache-Control': 'no-store' } });
    } catch (error) {
      return errorResponse(error);
    }
  }
};
