import {prepareFixtureTemplate, savePreparedFixture} from './prepared-template-fixture.js';
import test,{after} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import sharp from 'sharp';
process.env.CONTENT_STUDIO_HOME=await fs.mkdtemp(path.join(os.tmpdir(),'studio-cloud-'));
const {createCloudLibrary,validateCatalog,digest,cloudConfig}=await import('../server/template-cloud.js');
const {buildLibrary}=await import('../scripts/build-template-library.mjs');const {uploadLibrary}=await import('../scripts/upload-template-library.mjs');
const {action}=await import('../server/service.js');
const home=process.env.CONTENT_STUDIO_HOME;after(()=>fs.rm(home,{recursive:true,force:true}));
const id='tpl-12345678-1234-1234-1234-123456789abc',url='https://example.com/templates/catalog.json',key='test-publishing-secret';
async function fixture(){
 const asset=await sharp({create:{width:16,height:16,channels:4,background:'#5399ab'}}).png().toBuffer(),hash=digest(asset),thumb=await sharp(asset).webp().toBuffer();
 const entry={id,version:1,name:'Public sample template',tags:['Sample'],category:'\u77e5\u8bc6\u5e72\u8d27',origin:'imported',provenance:{provider:'canva',sourceDesignId:'design-test'},variants:[{id:'cover',name:'Cover',kind:'cover',canvas:{version:1,width:1080,height:1440,background:'#ffffff',objects:[{id:'text',type:'Textbox',text:'Template example',fontSize:60,fontFamily:'PingFang SC',left:80,top:100,width:800,height:100,binding:'title'},{id:'image',type:'Image',assetRef:{kind:'design',id:hash},left:50,top:500,width:16,height:16}]},slots:[{objectId:'text',field:'title',height:200}]}]};
 const doc=Buffer.from(JSON.stringify(entry)),descriptor=(p,b)=>({path:p,bytes:b.length,sha256:digest(b)}),assetInfo={id:hash,...descriptor('assets/'+hash+'.png',asset)};
 const catalog={format:'content-studio-catalog',version:1,templates:[{id,version:1,name:entry.name,tags:entry.tags,category:entry.category,document:descriptor('templates/'+id+'/v1.json',doc),assetIds:[hash],variants:[{id:'cover',name:'Cover',kind:'cover',thumbnail:descriptor('thumbnails/'+id+'/cover.webp',thumb)}]}],assets:[assetInfo]},files=new Map([['catalog.json',Buffer.from(JSON.stringify(catalog))],[catalog.templates[0].document.path,doc],[assetInfo.path,asset],[catalog.templates[0].variants[0].thumbnail.path,thumb]]);
 return {entry,asset,hash,catalog,files};
}
test('Catalog and thumbnails load separately and template files are cached and verified',async()=>{
 const f=await fixture(),root=path.join(home,'cache-test'),calls=[];let offline=false,corrupt=false;
 const fetcher=async input=>{calls.push(input);if(offline)throw Error('offline');const p=new URL(input).pathname.replace('/templates/',''),bytes=f.files.get(p);if(!bytes)throw Error('not found');return {buffer:corrupt&&p.endsWith('v1.json')?Buffer.from('broken'):bytes};};
 const make=()=>createCloudLibrary({root,config:async()=>({enabled:true,catalogUrl:url}),fetcher,ttl:0});let cloud=make();
 const meta=await cloud.metadata();assert.equal(meta.templates[0].id,'cloud-'+id);assert.equal(calls.length,1);const preview=await cloud.thumbnail('cloud-'+id);assert.match(preview.previewImage,/^data:image\/webp;base64,/);assert.ok(!calls.some(c=>c.endsWith('v1.json')));
 const entry=await cloud.entry('cloud-'+id);assert.equal(entry.origin,'cloud');assert.equal(entry.variants[0].canvas.objects[0].text,'Template example');assert.deepEqual(await cloud.asset(f.hash),f.asset);
 offline=true;cloud=make();assert.equal((await cloud.metadata()).offline,true);assert.equal((await cloud.entry('cloud-'+id)).name,f.entry.name);assert.deepEqual(await cloud.asset(f.hash),f.asset);assert.match((await cloud.thumbnail('cloud-'+id)).previewImage,/^data:/);
 offline=false;const dest=path.join(root,digest(url),'objects',f.catalog.templates[0].document.sha256);await fs.writeFile(dest,'partial');corrupt=true;await assert.rejects(cloud.entry('cloud-'+id),{message:"public_template_file_integrity_check_failed"});corrupt=false;assert.equal((await cloud.entry('cloud-'+id)).name,f.entry.name);
 const disabled=createCloudLibrary({root,config:async()=>({enabled:false,catalogUrl:url}),fetcher});assert.deepEqual((await disabled.metadata()).templates,[]);
});
test('The index rejects invalid paths, duplicate IDs, unknown assets, and unsupported types',async()=>{
 const f=await fixture();for(const mutate of [c=>c.templates[0].document.path='../../secret.json',c=>c.templates.push(c.templates[0]),c=>c.templates[0].assetIds=['bad'],c=>c.templates[0].tags={},c=>c.assets[0].sha256='no']){const c=structuredClone(f.catalog);mutate(c);assert.throws(()=>validateCatalog(c));}
 await assert.rejects(cloudConfig({enabled:true,catalogUrl:'http://127.0.0.1/catalog.json'}),{message:"public_catalog_requires_safe_https"});
});
test('Publishing stages only selected templates, validates assets, and uploads the index last',async()=>{
 const f=await fixture(),source=path.join(home,'source'),output=path.join(home,'release');await fs.mkdir(source+'/entries',{recursive:true});await fs.mkdir(source+'/assets');await fs.writeFile(source+'/entries/'+id+'.json',JSON.stringify(f.entry));await fs.writeFile(source+'/entries/tpl-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.json',JSON.stringify({...f.entry,id:'tpl-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',name:'Private template',origin:'personal',provenance:undefined}));await fs.writeFile(source+'/assets/'+f.hash+'.png',f.asset);await fs.writeFile(source+'/preferences.json','PRIVATE FAVORITES');
 const report=await buildLibrary({source,output,onProgress(){},render:async(project,slides,paths)=>{for(const p of paths){await fs.mkdir(path.dirname(p),{recursive:true});await fs.writeFile(p,f.asset);}}});assert.equal(report.templates,1);assert.equal(report.pages,1);assert.equal(report.assets,1);const catalog=validateCatalog(JSON.parse(await fs.readFile(output+'/catalog.json')));assert.equal(catalog.templates[0].name,f.entry.name);assert.ok(!(await fs.readdir(output)).includes('preferences.json'));assert.ok(!(await fs.readFile(output+'/catalog.json','utf8')).includes(home));
 assert.ok(Number.isFinite(Date.parse(catalog.templates[0].publishedAt)));
 await buildLibrary({source,output,onProgress(){},render:async(project,slides,paths)=>{for(const p of paths){await fs.mkdir(path.dirname(p),{recursive:true});await fs.writeFile(p,f.asset);}}});
 assert.equal(JSON.parse(await fs.readFile(output+'/catalog.json')).templates[0].publishedAt,catalog.templates[0].publishedAt);
 const requests=[],remote=new Map();const fetcher=async(input,options={})=>{const u=new URL(input),p=u.pathname.split('/lex-template/')[1];requests.push({p,method:options.method||'GET',headers:options.headers});if(options.method==='POST'){remote.set(p,options.body);return new Response('{}');}if(options.method==='HEAD')return new Response(null,{status:remote.has(p)?200:404,headers:{'content-length':String(remote.get(p)?.length||0)}});return new Response(remote.get(p));};
 const opts={directory:output,projectUrl:'https://templates.example.test',key,fetcher,onProgress(){}};await assert.rejects(uploadLibrary({...opts,projectUrl:'',upload:true}),/MUTY_SUPABASE_URL/);assert.equal(requests.length,0);const dry=await uploadLibrary(opts);assert.equal(dry.dryRun,true);assert.equal(requests.length,0);const first=await uploadLibrary({...opts,upload:true});assert.equal(first.uploaded,4);assert.equal(requests.filter(r=>r.method==='POST').at(-1).p,'catalog.json');assert.ok(requests.filter(r=>r.method!=='POST').every(r=>!r.headers));assert.ok(!(await fs.readFile(output+'.upload-state.json','utf8')).includes(key));
 const second=await uploadLibrary({...opts,upload:true});assert.equal(second.skipped,3);assert.equal(second.uploaded,1);
 await fs.writeFile(output+'/'+catalog.assets[0].path,'corrupt');const count=requests.length;await assert.rejects(uploadLibrary({...opts,upload:true}),/Release file changed or is incomplete/);assert.equal(requests.length,count);
});
test('Public templates support previews, favorites, and offline use while the master stays read-only', {timeout:60000},async()=>{
 const f=await fixture(),{cloudLibrary}=await import('../server/template-cloud.js'),original={...cloudLibrary};let offline=false;
 const c=createCloudLibrary({root:path.join(home,'integration-cache'),config:async()=>({enabled:true,catalogUrl:url}),fetcher:async input=>{if(offline)throw Error('offline');const p=new URL(input).pathname.replace('/templates/','');return {buffer:f.files.get(p)};},ttl:0});Object.assign(cloudLibrary,c);
 try{
  const list=await action('template_list'),item=list.templates.find(t=>t.id==='cloud-'+id);assert.ok(item);assert.equal(item.origin,'cloud');assert.ok(!(await action('template_list',{tab:'mine'})).templates.some(t=>t.id===item.id));
  const thumb=await action('template_thumbnail',{templateId:item.id});assert.match(thumb.previewImage,/^data:image\/webp/);
  await action('template_preference',{templateId:item.id,favorite:true});assert.ok((await action('template_list',{tab:'favorites'})).templates.some(t=>t.id===item.id));
  await assert.rejects(action('template_update',{templateId:item.id,name:'Attempt to update the public master'}),{message:"save_a_copy_to_my_templates_before_editing"});
  let p=await action('canvas_new',{title:'Own title for a cloud template'});const before=structuredClone(p.draft),preview=await prepareFixtureTemplate(p.id,{templateId:item.id,scope:'deck'});assert.equal(preview.warnings.length,0);
  p=await savePreparedFixture(p.id,await prepareFixtureTemplate(p.id,{templateId:item.id,scope:'deck'}));assert.equal(p.draft.slides[0].title,'Own title for a cloud template');const ref=p.draft.slides[0].canvas.objects.find(o=>o.type==='Image').assetRef;assert.ok(p.designAssets.some(a=>a.id===ref.id));
  offline=true;Object.assign(cloudLibrary,{...c,catalog:async()=>({enabled:false,templates:[],assets:[]}),asset:async()=>{throw Error('Should not fetch the public library again');}});const rendered=await action('preview',{id:p.id});assert.ok(rendered.images[0].dataUrl.startsWith('data:image/png'));
  const undo=await action('undo_edit',{id:p.id,revision:p.revision});assert.deepEqual(undo.draft,before);
 }finally{Object.assign(cloudLibrary,original);}
});
test('Explicit template refresh fetches the catalog even within the cache lifetime and coalesces requests',async()=>{
 const f=await fixture();
 const requests=[];
 let payload=f.catalog,offline=false,unblock;
 const cloud=createCloudLibrary({
  root:path.join(home,'refresh-test'),
  config:async()=>({enabled:true,catalogUrl:'https://fixture.supabase.co/storage/v1/object/public/lex-template/catalog.json'}),
  fetcher:async input=>{
   requests.push(new URL(input));
   if(offline)throw Error('offline');
   if(unblock)await unblock.promise;
   return {buffer:Buffer.from(JSON.stringify(payload))};
  }
 });
 const {cloudLibrary}=await import('../server/template-cloud.js'),original={...cloudLibrary};
 Object.assign(cloudLibrary,cloud);
 try{
  const query={query:'Aurora refresh 9Q7',tab:'recommended'};
  assert.equal((await action('template_list',query)).templates.length,0);
  payload={...f.catalog,templates:[...f.catalog.templates,{...f.catalog.templates[0],id:'tpl-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',name:'Aurora refresh 9Q7'}]};
  assert.equal((await action('template_list',query)).templates.length,0);
  let release;
  unblock={promise:new Promise(resolve=>{release=resolve;})};
  const refreshed=action('template_list',{...query,refreshCloud:true});
  while(requests.length<2)await new Promise(resolve=>setImmediate(resolve));
  const filtered=action('template_list',{...query,pageCount:1});
  release();
  for(const pending of [refreshed,filtered])assert.equal((await pending).templates[0].name,'Aurora refresh 9Q7');
  assert.equal(requests.length,2);
  assert.ok(requests[1].searchParams.has('refresh'));
  offline=true;
  const fallback=await action('template_list',{...query,refreshCloud:true});
  assert.equal(fallback.templates.length,1);
  assert.equal(fallback.cloud.offline,true);
 }finally{Object.assign(cloudLibrary,original);}
});

test('Public 16:9 suites publish all 19 pages and still read legacy nine-page indexes',async()=>{
 const {entry,asset,hash}=await fixture();
 const source=path.join(home,'wide-source'),output=path.join(home,'wide-output');
 await fs.mkdir(source+'/entries',{recursive:true});await fs.mkdir(source+'/assets',{recursive:true});
 const variants=Array.from({length:19},(_,i)=>({...entry.variants[0],id:'p'+i,canvas:{...entry.variants[0].canvas,width:1920,height:1080}}));
 await fs.writeFile(source+'/entries/'+id+'.json',JSON.stringify({...entry,variants}));
 await fs.writeFile(source+'/assets/'+hash+'.png',asset);
 await buildLibrary({source,output,ids:[id],onProgress(){},render:async(_,slides,paths)=>{
   assert.equal(slides.length,19);
   await fs.mkdir(path.dirname(paths[0]),{recursive:true});
   for(const [i,file] of paths.entries()){
     await sharp({create:{width:16,height:16,channels:3,background:{r:i*14,g:150,b:180}}}).png().toFile(file);
   }
 }});
 const catalog=validateCatalog(JSON.parse(await fs.readFile(output+'/catalog.json')));
 assert.equal(catalog.templates[0].ratio,'16:9');
 const template=catalog.templates[0];
 assert.equal(template.variants.length,19);
 assert.equal(template.full,undefined);
 const release=await uploadLibrary({directory:output,onProgress(){}});
 assert.equal(release.files,22); // 19 thumbnails, one design, one asset, one catalog
 const reader=createCloudLibrary({root:path.join(home,'wide-cloud'),config:async()=>({enabled:true,catalogUrl:url}),
   fetcher:async address=>({buffer:await fs.readFile(path.join(output,new URL(address).pathname.replace('/templates/','')))})});
 const listing=await reader.metadata();assert.equal(listing.templates[0].variantCount,19);
 const loaded=await reader.entry('cloud-'+id);assert.equal(loaded.variants.length,19);
 assert.equal(loaded.variants[18].canvas.width,1920);
 assert.match((await reader.thumbnail('cloud-'+id,'p18')).previewImage,/^data:image\/webp/);

 const legacy=structuredClone(catalog);
 const legacyTemplate=legacy.templates[0];
 legacyTemplate.full={document:template.document,variants:template.variants};
 legacyTemplate.variants=template.variants.slice(0,9);
 const legacyDoc=Buffer.from(JSON.stringify({...loaded,id,variants:loaded.variants.slice(0,9)}));
 legacyTemplate.document={path:`templates/${id}/legacy.json`,bytes:legacyDoc.length,sha256:digest(legacyDoc)};
 const legacyReader=createCloudLibrary({root:path.join(home,'wide-legacy-cloud'),config:async()=>({enabled:true,catalogUrl:url}),
   fetcher:async address=>{
     const file=new URL(address).pathname.replace('/templates/','');
     return {buffer:file==='catalog.json'?Buffer.from(JSON.stringify(legacy)):await fs.readFile(path.join(output,file))};
   }});
 assert.equal((await legacyReader.entry('cloud-'+id)).variants.length,19);
 assert.match((await legacyReader.thumbnail('cloud-'+id,'p18')).previewImage,/^data:image\/webp/);
});
