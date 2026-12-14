import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {buildGallery} from '../cloud/public-design/gallery.mjs';
import {manageShare,sharedPage,remix} from '../cloud/sharing.js';
import sharp from 'sharp';
import {objectStorage} from '../cloud/storage/index.js';
import {imageNode,templateDocument} from '../server/canvas-templates.js';
import {createClient} from '@supabase/supabase-js';

test('Only public licensed templates produce indexable, escaped pages and editable links',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'gallery-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const item={id:'cloud-tpl-'+randomUUID(),origin:'cloud',name:'Jazz <poster>',description:'OpenTempl MIT',variants:[{thumbnail:{path:'a.webp'}}]};
 const urls=await buildGallery(dir,[item,item,{...item,name:'Private',origin:'saved'},{...item,name:'Restricted',description:''}], 'https://example.org/');
 assert.equal(urls.length,2);
 const html=await readFile(join(dir,'templates/jazz-poster.html'),'utf8');
 assert.ok(html.includes('Jazz &lt;poster&gt;')&&html.includes('?template='+item.id)&&html.includes('rel="canonical"')&&html.includes('application/ld+json'));
 assert.ok(!html.includes('Private'));
});
test('Share snapshot is isolated, copied independently, then revoked',async t=>{
 const owner=randomUUID(),id=randomUUID();
 const p={name:'<script>private title</script>',revision:1,draft:{slides:[{canvas:templateDocument('photo')}]},brief:'secret'};
 p.draft.slides[0].canvas.objects.push({type:'Textbox',id:'invisible',visible:false,text:'private notes'});
 const photoId='a'.repeat(64);
 p.draft.slides[0].canvas.objects.push(imageNode({kind:'source',sourceId:photoId,imageIndex:0},320,240));
 const photo=await sharp({create:{width:320,height:240,channels:3,background:'red'}}).png().toBuffer();
 const storage=await objectStorage(),recipient=randomUUID(),uploads=[];
 t.mock.method(storage,'signedUrl',async path=>{
   assert.equal(path,'users/'+owner+'/'+photoId);
   return 'https://example.org/photo';
 });
 t.mock.method(storage,'put',async(path,bytes,options)=>{
   assert.ok(path.startsWith('users/'+recipient+'/'));
   assert.equal(options.contentType,'image/webp');
   assert.equal((await sharp(bytes).metadata()).format,'webp');
   uploads.push(path);
 });
 const src='data:image/webp;base64,UklGRg==';
 const old={...process.env};
 Object.assign(process.env,{MUTY_SUPABASE_URL:'http://localhost:54321',MUTY_SUPABASE_SERVICE_ROLE_KEY:'test'});
 t.after(()=>{for(const k of ['MUTY_SUPABASE_URL','MUTY_SUPABASE_SERVICE_ROLE_KEY'])if(old[k])process.env[k]=old[k];else delete process.env[k];});
 let record;
 t.mock.method(globalThis,'fetch',async(url,config)=>{
   if(String(url)==='https://example.org/photo')return new Response(photo);
   const q=new URL(url).searchParams;
   if(String(url).includes('muty_image_edit_assets')){
     if(q.has('on_conflict'))return Response.json({code:'42501'},{status:403});
     return uploads.length?Response.json({code:'23505'},{status:409}):new Response(null,{status:201});
   }
   if(String(url).includes('muty_reserve_blob'))return new Response(null,{status:204});
   if(config.method==='POST'){record=JSON.parse(config.body);return new Response(null,{status:201});}
   if(q.has('owner_id'))assert.equal(q.get('owner_id'),'eq.'+owner);
   if(config.method==='DELETE'){record=null;return new Response(null,{status:204});}
   if(q.has('value->>token'))return Response.json(record&&q.get('value->>token')==='eq.'+record.value.token?[record]:[]);
   return Response.json(record?[{token:record.value.token}]:[]);
 });
 const user={id:owner,client:createClient(process.env.MUTY_SUPABASE_URL,'test')};
 const call=(name,args={})=>manageShare(user,name,{id,images:[src],revision:1,...args},async()=>p);
 await assert.rejects(call('share_publish',{revision:0}));
 const result=await call('share_publish'),token=result.url.split('/').pop();
 assert.deepEqual(await call('share_status'),result);
 assert.doesNotMatch(JSON.stringify(record),/private notes|secret/);
 const response=await sharedPage(token);
 assert.match(response.headers.get('cache-control'),/no-store/);
 const html=await response.text();
 assert.match(html,/noindex/);assert.ok(!html.includes(owner)&&!html.includes('<script>'));
 const target={...user,id:recipient};
 const copy=await remix(target,token);
 await remix(target,token);
 assert.equal(uploads.length,2);
 assert.equal(uploads[0],uploads[1]);
 assert.ok(!JSON.stringify(copy).includes(photoId));
 copy.document.pages[0].background='#000000';
 assert.notEqual(p.draft.slides[0].canvas.background,'#000000');
 await call('share_revoke');
 await assert.rejects(sharedPage(token));await assert.rejects(remix(user,token));
});
