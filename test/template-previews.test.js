import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import sharp from 'sharp';

const home=await fs.mkdtemp(path.join(os.tmpdir(),'muty-thumbnails-'));
process.env.CONTENT_STUDIO_HOME=home;
after(()=>fs.rm(home,{recursive:true,force:true}));
const {previewVersion}=await import('../server/template-previews.js');
const {registerTemplate,listTemplates,templateThumbnail,saveTemplatePreview,updateTemplate}=await import('../server/template-library.js');
const {guestStudio,studioAction}=await import('../cloud/studio.js');
const {templateDocument}=await import('../server/canvas-templates.js');
const previewImage='data:image/webp;base64,'+(await sharp({create:{width:320,height:240,channels:3,background:'#157abd'}}).webp().toBuffer()).toString('base64');
const template={name:'Cards',origin:'personal',variants:[{id:'page',name:'Cover',canvas:templateDocument('magazine',{title:'Test'}),slots:[]}]};

test('Desktop derivatives persist independently of editable pages and stale writes are ignored',async()=>{
  const item=await registerTemplate(template);
  const args={templateId:item.id,variantId:'page',previewVersion:item.previewVersion,previewImage,preferPreview:true};
  assert.ok((await templateThumbnail(args)).page.canvas);
  assert.equal((await saveTemplatePreview(args)).saved,true);
  assert.equal((await templateThumbnail(args)).previewImage,previewImage);
  const png=await sharp(Buffer.from(previewImage.split(',')[1],'base64')).png().toBuffer();
  assert.ok((await saveTemplatePreview({...args,previewImage:'data:image/png;base64,'+png.toString('base64')})).saved);
  assert.ok((await templateThumbnail(args)).previewImage.startsWith('data:image/webp;base64,'));
  assert.ok((await templateThumbnail({templateId:item.id})).page.canvas);
  assert.equal((await listTemplates({tab:'mine'})).templates[0].variants[0].previewReady,true);
  await registerTemplate({...template,id:item.id});
  assert.equal((await saveTemplatePreview(args)).saved,false);
  assert.ok((await templateThumbnail(args)).page.canvas);
  await updateTemplate({templateId:item.id,archived:true});
  await assert.rejects(templateThumbnail(args),/removed/);
});

test('Cloud previews use private records, match the requested master and survive JSON key ordering',async()=>{
  const id='tpl-00000000-0000-4000-a000-000000000010';
  const values=new Map([[id,{...template,id}]]);
  const user={id:'owner',client:{from(table){
    assert.equal(table,'muty_studio_library');
    return {
      select:()=>({eq:(_,key)=>({maybeSingle:async()=>({data:values.has(key)?{value:values.get(key)}:null})})}),
      upsert:async row=>{assert.equal(row.owner_id,user.id);values.set(row.key,row.value);return {data:null};},
    };
  }}};
  const args={templateId:id,variantId:'page',previewVersion:previewVersion(template),previewImage,preferPreview:true,previewIndex:0};
  await assert.rejects(guestStudio('template_thumbnail',args));
  await assert.rejects(guestStudio('template_preview_put',args));
  await assert.rejects(studioAction(user,'template_preview_put',{...args,previewImage:'data:text/plain,foo'}));
  assert.equal((await studioAction(user,'template_preview_put',args)).saved,true);
  const v=values.get(id).variants[0];
  values.get(id).variants=[{slots:v.slots,canvas:v.canvas,id:v.id,name:v.name}];
  assert.equal((await studioAction(user,'template_thumbnail',args)).previewImage,previewImage);
  values.get(id).variants[0].canvas={...v.canvas,background:'#333333'};
  assert.equal((await studioAction(user,'template_thumbnail',args)).page.canvas.background,'#333333');
  assert.equal((await studioAction(user,'template_preview_put',args)).saved,false);
});

test('Public cards bypass blocked renders, references stop at four and simultaneous requests share a result',async()=>{
  const source=await fs.readFile('web/template-library.js','utf8');
  const {scheduleCover,referencePages,templateImageSource}=vm.runInNewContext(source.slice(0,source.indexOf('function templateRatioPicker'))+'\n({scheduleCover,referencePages,templateImageSource})');
  const gate=Promise.withResolvers();
  const personal=[1,2].map(()=>scheduleCover(template,()=>gate.promise));
  await scheduleCover({...template,origin:'cloud'},()=>true);
  let started=0;
  const pending=referencePages(Array(10),()=>true,async()=>{started++;await gate.promise;});
  await Promise.resolve();
  assert.equal(started,4);
  gate.resolve();
  await Promise.all([...personal,pending]);
  assert.equal(started,10);
  const item={...template,id:'private',previewVersion:'a'};
  let calls=0;
  const get=()=>templateImageSource(item,item.variants[0],async()=>{calls++;return {previewImage};});
  assert.deepEqual(await Promise.all([get(),get()]),[previewImage,previewImage]);
  assert.equal(calls,1);
  item.previewVersion='b';
  await get();
  assert.equal(calls,2);
});
