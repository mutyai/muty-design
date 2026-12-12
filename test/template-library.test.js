import {prepareFixtureTemplate, savePreparedFixture} from './prepared-template-fixture.js';
import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import sharp from 'sharp';
process.env.CONTENT_STUDIO_HOME=await fs.mkdtemp(path.join(os.tmpdir(),'studio-templates-'));
const {action}=await import('../server/service.js');
const {canvasObjects}=await import('../server/canvas-document.js');
const {listTemplates,prepareTemplate,saveTemplate,readTemplate,exportTemplate,importTemplatePackage,templateRoot}=await import('../server/template-library.js');
const {templateDocument}=await import('../server/canvas-templates.js');
const {loadProject}=await import('../server/store.js');
after(()=>fs.rm(process.env.CONTENT_STUDIO_HOME,{recursive:true,force:true}));

test('Removing template artwork can be undone after saving, and redo works with persisted assets',{timeout:60000},async()=>{
 const {createHash}=await import('node:crypto'),png=await sharp({create:{width:80,height:80,channels:3,background:'#ce9161'}}).png().toBuffer(),id=createHash('sha256').update(png).digest('hex');
 const canvas=templateDocument('magazine',{title:'Template heading',body:'Template body'});canvas.objects.push({type:'Image',id:'undo-image',name:'Illustration to delete',left:820,top:1000,width:80,height:80,assetRef:{kind:'design',id}});
 const entry=await action('template_import',{package:{format:'content-studio-template',version:1,assets:{[id]:png.toString('base64')},template:{name:'Artwork removal undo',variants:[{id:'v',name:'\u5c01\u9762',kind:'cover',canvas,slots:canvasObjects(canvas).filter(o=>o.binding).map(o=>({objectId:o.id,field:o.binding,height:o.height}))}]}}});
 try{
  const p=await action('canvas_new',{title:'My project'}),preview=await prepareFixtureTemplate(p.id,{templateId:entry.id}),pristine=preview.pages[0].canvas,image=canvasObjects(pristine).find(o=>o.type==='Image');
  const applied=await savePreparedFixture(p.id,preview);
  const saved=await action('edit',{id:p.id,revision:applied.revision,draft:{...applied.draft,slides:applied.draft.slides.map(slide=>({...slide,canvas:{...slide.canvas,objects:slide.canvas.objects.filter(o=>o.id!==image.id)}}))}});
  assert.ok(preview.templateAssetRefs[JSON.stringify(image.assetRef)]);assert.ok((await loadProject(p.id)).designAssets.length>0);assert.ok(!canvasObjects(saved.draft.slides[0].canvas).some(o=>o.type==='Image'));
  const restored=await action('undo_edit',{id:p.id,revision:saved.revision}),picture=canvasObjects(restored.draft.slides[0].canvas).find(o=>o.type==='Image');assert.ok(picture);assert.ok((await action('canvas_asset',{id:p.id,assetRef:picture.assetRef})).dataUrl);
  const redone=await action('redo_edit',{id:p.id,revision:restored.revision});assert.ok(!canvasObjects(redone.draft.slides[0].canvas).some(o=>o.type==='Image'));
  const again=await action('undo_edit',{id:p.id,revision:redone.revision}),original=await action('undo_edit',{id:p.id,revision:again.revision});assert.deepEqual(original.draft,p.draft);
 }finally{await action('template_update',{templateId:entry.id,archived:true});}
});

test('Adaptation maps body copy, clears nested sample contacts and preserves the original thumbnail',async()=>{
  const source=await action('canvas_new',{title:'Sample hiring heading'}),p=await loadProject(source.id),canvas=p.draft.slides[0].canvas;
  canvas.objects.push({type:'Textbox',id:'extra-prose',text:'\u5c97\u4f4d\u804c\u8d23\u793a\u4f8b：\u8fd9\u662f\u6ca1\u6709\u6620\u5c04\u7684\u65e7\u6b63\u6587\u3002'.repeat(5),left:90,top:700,width:800,height:180,fontSize:30,fontFamily:'PingFang SC',fill:'#222'},
    {type:'Group',id:'sample-contact',left:90,top:1050,width:800,height:180,objects:[{type:'Textbox',id:'contact',text:'\u8054\u7cfb\u7535\u8bdd：001-12345678',left:-400,top:-90,width:600,height:50,fontSize:28,fontFamily:'PingFang SC',fill:'#222'},{type:'Textbox',id:'label',text:'\u626b\u7801\u6295\u9012\u7b80\u5386',left:-400,top:-30,width:600,height:50,fontSize:28,fontFamily:'PingFang SC',fill:'#222'}]});
  const entry=await saveTemplate(p,{name:'Replace sample copy',slotMappings:{'extra-prose':''}});
  try{
    const original=await exportTemplate(entry.id),target=await action('canvas_new',{title:'Actual user topic'}),project=await loadProject(target.id);project.draft.slides[0].body='First user paragraph.\n\nSecond user paragraph.';
    for(const scope of ['page','deck']){
      const preview=await prepareTemplate(project,{templateId:entry.id,scope,measure:false}),nodes=canvasObjects(preview.pages[0].canvas);
      assert.equal(nodes.filter(o=>o.binding==='body').map(o=>o.text).join(''),project.draft.slides[0].body);
      assert.equal(nodes.filter(o=>o.binding==='body').length,2);
      assert.ok(nodes.filter(o=>typeof o.text==='string'&&o.text).every(o=>o.binding));
      assert.ok(!nodes.some(o=>o.text?.includes('001-12345678')));assert.ok(!nodes.some(o=>o.text?.includes('\u5c97\u4f4d\u804c\u8d23\u793a\u4f8b')||o.text==='\u626b\u7801\u6295\u9012\u7b80\u5386'));
    }
    const thumbnail=await action('template_thumbnail',{templateId:entry.id});assert.ok(canvasObjects(thumbnail.page.canvas).some(o=>o.text==='\u8054\u7cfb\u7535\u8bdd：001-12345678'));
    assert.deepEqual(await exportTemplate(entry.id),original);
  }finally{await action('template_update',{templateId:entry.id,archived:true});}
});

test('Applying templates preserves project artwork and background without filling old image slots',async()=>{
  let source=await action('canvas_new',{title:'Illustration sample'});
  const red=await sharp({create:{width:80,height:60,channels:3,background:'#d34242'}}).png().toBuffer();
  const uploaded=await action('background_upload',{id:source.id,revision:source.revision,data:red.toString('base64')});source=uploaded.project;
  const draft=structuredClone(source.draft);draft.slides[0].canvas.objects.push(...[0,1].map(i=>({type:'Image',id:'art-'+i,name:'\u63d2\u753b'+i,role:'decoration',left:700+i*100,top:1180,width:80,height:60,assetRef:{kind:'design',id:uploaded.asset.id}})));
  source=await action('edit',{id:source.id,revision:source.revision,draft});
  const entry=await saveTemplate(await loadProject(source.id),{name:'Artwork preservation'});
  try{
    let target=await action('canvas_new',{title:'Current project title'});
    const blue=await sharp({create:{width:90,height:120,channels:3,background:'#359ae0'}}).png().toBuffer();
    target=(await action('background_upload',{id:target.id,revision:target.revision,data:blue.toString('base64')})).project;
    const original=await readTemplate(entry.id),expected=canvasObjects(original.variants[0].canvas).filter(o=>o.type==='Image');
    assert.ok(original.variants[0].slots.filter(s=>s.field==='image').length>=2);
    for(const scope of ['page','deck']){
      const preview=await prepareTemplate(await loadProject(target.id),{templateId:entry.id,scope,measure:false});
      const images=canvasObjects(preview.pages[0].canvas).filter(o=>o.type==='Image');
      assert.deepEqual(images.map(o=>[o.name,o.assetRef,o.width,o.height]),expected.map(o=>[o.name,o.assetRef,o.width,o.height]));
      for(const o of images)assert.ok(preview.pages[0].assets[JSON.stringify(o.assetRef)].dataUrl);
    }
    const built=await prepareTemplate(await loadProject(target.id),{templateId:'magazine',measure:false});
    assert.equal(canvasObjects(built.pages[0].canvas).filter(o=>o.type==='Image').length,0);
  }finally{await action('template_update',{templateId:entry.id,archived:true});}
});

test('Thumbnails retain template copy while a preview binds the selected page',async()=>{
  let source=await action('canvas_new',{title:'Original template heading'});
  const original=await loadProject(source.id),entry=await saveTemplate(original,{name:'Fixed sample'});
  try{
  let target=await action('canvas_new',{title:'Actual user title'});
  const draft=structuredClone(target.draft);draft.slides.push({...structuredClone(draft.slides[0]),title:'Second page title',body:'Second page body'});
  draft.slides[1].canvas=templateDocument('magazine',{title:'Second page title',body:'Second page body',kind:'content'});
  target=await action('edit',{id:target.id,revision:target.revision,draft});
  const first=await action('template_thumbnail',{id:target.id,templateId:entry.id,slideIndex:0});
  const second=await action('template_thumbnail',{id:target.id,templateId:entry.id,slideIndex:1});
  assert.deepEqual(first,second);
  assert.deepEqual(first.page.canvas,(await readTemplate(entry.id)).variants[0].canvas);
  assert.ok(canvasObjects(first.page.canvas).some(o=>o.text==='Original template heading'));
  const preview=await prepareFixtureTemplate(target.id,{templateId:entry.id,slideIndex:1});
  assert.ok(canvasObjects(preview.pages[0].canvas).some(o=>o.text==='Second page title'));
  const builtin=await action('template_thumbnail',{templateId:'magazine',variantId:'content'});
  assert.ok(!JSON.stringify(builtin).includes('Actual user title'));
  assert.equal(builtin.page.variantId,'content');
  await assert.rejects(action('template_thumbnail',{templateId:entry.id,variantId:'missing'}),{message:"template_page_not_found"});
  assert.equal((await loadProject(target.id)).revision,target.revision);
  }finally{await action('template_update',{templateId:entry.id,archived:true});}
});

test('Twenty-four original templates have distinct page types and support search, favorites and recents',async()=>{
  const listed=await listTemplates();const result={templates:listed.templates.filter(t=>t.origin==='builtin'&&!t.suite)};assert.equal(result.templates.length,24);assert.ok(result.templates.every(t=>t.variants.length===3));
  assert.equal((await listTemplates({query:'\u79d1\u6280'})).templates[0].id,'tech');assert.equal((await listTemplates({tab:'mine'})).templates.length,0);
  await action('template_preference',{templateId:'tech',favorite:true});assert.deepEqual((await listTemplates({tab:'favorites'})).templates.map(t=>t.id),['tech']);
  await action('template_preference',{templateId:'photostory',recent:true});assert.equal((await listTemplates({tab:'recent'})).templates[0].id,'photostory');
  const fingerprints=new Set();for(const item of result.templates)for(const variant of item.variants){const d=templateDocument(item.id,{title:'A fresh point of view',body:'Keep the full copy.\nEach element can be edited.',kind:variant.kind,variant:variant.id});fingerprints.add(JSON.stringify(d.objects.map(o=>[o.type,o.left,o.top,o.width,o.height,o.fontSize])));}
  assert.equal(fingerprints.size,72,'All 72 compositions differ beyond colors');
  for(const [category,count] of [['\u77e5\u8bc6\u5e72\u8d27',8],['\u7f16\u8f91\u6587\u827a',5],['\u751f\u6d3b\u8bb0\u5f55',7],['\u9192\u76ee\u6d77\u62a5',4]])assert.equal((await listTemplates({category})).templates.filter(t=>t.origin==='builtin'&&!t.suite).length,count);
});

test('Every added layout fits full copy and multi-frame bindings preserve inline font sizes', {timeout:60000},async()=>{
  const {canvasTemplates}=await import('../server/canvas-templates.js'),{fitTemplateDocuments}=await import('../server/render-canvas.js');
  const result=await action('canvas_new',{title:'\u628a\u7ecf\u9a8c\u5199\u6e05\u695a\n\u8ba9\u60f3\u6cd5\u88ab\u770b\u89c1'}),p=await loadProject(result.id);
  p.draft.slides[0].body='\u4ece\u4e00\u6b21\u89c2\u5bdf\u5f00\u59cb，\u6574\u7406\u81ea\u5df1\u7684\u7ecf\u9a8c\u3002\n\n\u7528\u6e05\u695a\u7684\u7ed3\u6784\u8fde\u63a5\u95ee\u9898\u4e0e\u65b9\u6cd5，\u8ba9\u6bcf\u4e00\u9875\u90fd\u6709\u81ea\u5df1\u7684\u9605\u8bfb\u8282\u594f\u3002\n\n\u4fdd\u7559\u771f\u5b9e\u7684\u7ec6\u8282，\u4e5f\u7ed9\u65b0\u7684\u60f3\u6cd5\u7559\u4e00\u70b9\u7a7a\u95f4\u3002';
  const pages=[];for(const item of canvasTemplates)for(const variantId of (item.suite?item.variants.map(v=>v.id):['cover','content','closing'])){const preview=await prepareTemplate(p,{templateId:item.id,variantId,measure:false});const page=preview.pages[0];assert.equal(canvasObjects(page.canvas).filter(o=>o.binding==='body').map(o=>o.text).join(''),p.draft.slides[0].body,item.id+' '+variantId);pages.push(page);}
  const fitted=await fitTemplateDocuments(pages);assert.deepEqual(fitted.flatMap(p=>p.warnings),[]);
  const styled=structuredClone(pages.find(p=>p.canvas.templateId==='browser')),title=canvasObjects(styled.canvas).find(o=>o.binding==='title');title.text='\u5e26\u6709\u5c40\u90e8\u5b57\u53f7\u7684\u957f\u6807\u9898\u4e5f\u5e94\u8be5\u5728\u539f\u6846\u4e2d\u5b8c\u6210\u6392\u7248\u5e76\u4e14\u4fdd\u6301\u6837\u5f0f\u6bd4\u4f8b';title.styles=[{start:0,end:6,style:{fontSize:title.fontSize*1.3,fill:'#cd5454'}}];
  const [fit]=await fitTemplateDocuments([styled]),after=canvasObjects(fit.canvas).find(o=>o.binding==='title');assert.ok(after.fontSize<title.fontSize);assert.ok(Math.abs(after.styles[0].style.fontSize/after.fontSize-1.3)<.01);assert.deepEqual(fit.warnings,[]);
});

test('A measured deck preview preserves the draft, applies text and sources, and undoes in one step', {timeout:60000},async()=>{
  let p=await action('canvas_new',{title:'From observation to expression'});let draft=structuredClone(p.draft);draft.slides.push({...structuredClone(draft.slides[0]),kind:'content',title:'\u628a\u7ecf\u9a8c\u5199\u6e05\u695a',body:'\u8fd9\u662f\u6b63\u6587\u3002'.repeat(32)});draft.slides.push({...structuredClone(draft.slides[0]),kind:'summary',title:'\u7559\u4e00\u4e2a\u60f3\u6cd5',body:'\u4e0b\u4e00\u6b21\u4ece\u8fd9\u91cc\u5f00\u59cb\u3002'});p=await action('edit',{id:p.id,revision:p.revision,draft});const old=structuredClone(p.draft),revision=p.revision;
  const preview=await prepareFixtureTemplate(p.id,{templateId:'tech',scope:'deck'});assert.equal((await loadProject(p.id)).revision,revision);assert.deepEqual(preview.pages.map(p=>p.variantId),['cover','content','closing']);assert.deepEqual(preview.warnings,[]);
  p=await savePreparedFixture(p.id,await prepareFixtureTemplate(p.id,{templateId:'tech',scope:'deck'}));assert.deepEqual(p.draft.slides.map(s=>[s.title,s.body,s.note,s.sourceIds]),old.slides.map(s=>[s.title,s.body,s.note,s.sourceIds]));assert.ok(p.draft.slides.every(s=>s.canvas.templateId==='tech'));assert.equal(new Set(p.draft.slides.flatMap(s=>canvasObjects(s.canvas).map(o=>o.id))).size,p.draft.slides.flatMap(s=>canvasObjects(s.canvas)).length);
  p=await action('undo_edit',{id:p.id,revision:p.revision});assert.deepEqual(p.draft,old);p=await action('redo_edit',{id:p.id,revision:p.revision});assert.ok(p.draft.slides.every(s=>s.canvas.templateId==='tech'));
  await assert.rejects(action('edit',{id:p.id,revision,draft:preview.draft}),{message:"project_revision_changed"});
});

test('Personal templates own their artwork and can be reused, exported and restored without changing prior work', {timeout:60000},async()=>{
  let p=await action('canvas_new',{title:'Template with artwork'});const data=await sharp({create:{width:100,height:80,channels:3,background:'#ad704e'}}).png().toBuffer();const uploaded=await action('background_upload',{id:p.id,revision:p.revision,data:data.toString('base64')});p=uploaded.project;
  const d=structuredClone(p.draft);d.slides[0].canvas.objects.push({type:'Image',id:'template-picture',name:'\u914d\u56fe',left:200,top:900,width:100,height:80,assetRef:{kind:'design',id:uploaded.asset.id}});p=await action('edit',{id:p.id,revision:p.revision,draft:d});
  const entry=await action('template_save',{id:p.id,revision:p.revision,name:'My photo template',tags:['\u5bb6\u4e61','\u6444\u5f71']});assert.equal(entry.origin,'personal');assert.equal((await listTemplates({tab:'mine'})).templates.length,1);
  const bundle=await exportTemplate(entry.id);assert.ok(Object.keys(bundle.assets).length===1);await fs.rm(path.join(process.env.CONTENT_STUDIO_HOME,'projects',p.id),{recursive:true,force:true});
  let target=await action('canvas_new',{title:'Another project'});const preview=await prepareTemplate(await loadProject(target.id),{templateId:entry.id});assert.ok(preview.pages[0].assets);assert.deepEqual(preview.warnings,[]);
  target=await savePreparedFixture(target.id,await prepareFixtureTemplate(target.id,{templateId:entry.id}));const before=structuredClone(target.draft);assert.equal(target.draft.slides[0].title,'Another project');assert.ok(target.designAssets.length===1);assert.notEqual(target.draft.slides[0].canvas.objects[0].id,bundle.template.variants[0].canvas.objects[0].id);
  await action('template_update',{templateId:entry.id,name:'New name',tags:['renamed']});assert.deepEqual((await loadProject(target.id)).draft,before);
  const imported=await importTemplatePackage(bundle);assert.notEqual(imported.id,entry.id);assert.equal(imported.origin,'imported');assert.ok((await readTemplate(imported.id)).variants[0].canvas.objects.some(o=>o.type==='Image'));
  const bad=structuredClone(bundle);bad.template.variants[0].canvas.objects.find(o=>o.type==='Image').src='https://untrusted.example/pic.png';const count=(await listTemplates()).templates.length;await assert.rejects(importTemplatePackage(bad),{message:"canvas_external_image_or_effect_unsupported"});assert.equal((await listTemplates()).templates.length,count);
});

test('Repeated body slots preserve copy exactly, and invalid assets or slots are rejected', {timeout:60000},async()=>{
  let p=await action('canvas_new',{title:'Multiple text frames'}),draft=structuredClone(p.draft);const body=draft.slides[0].canvas.objects.find(o=>o.binding==='body');body.height=300;body.top=500;body.width=420;body.text='\u524d\u534a';draft.slides[0].canvas.objects.push({...body,id:'second-body',left:560,text:'\u540e\u534a'});p=await action('edit',{id:p.id,revision:p.revision,draft});
  const saved=await action('template_save',{id:p.id,revision:p.revision,name:'Two columns'});let next=await action('canvas_new',{title:'New copy'});const d=structuredClone(next.draft);d.slides[0].body='\u7b2c\u4e00\u6bb5\u6709\u5b8c\u6574\u6587\u5b57\u3002\n\u7b2c\u4e8c\u6bb5\u4ecd\u7136\u4fdd\u7559\u3002';d.slides[0].canvas.objects.find(o=>o.binding==='body').text=d.slides[0].body;next=await action('edit',{id:next.id,revision:next.revision,draft:d});next=await savePreparedFixture(next.id,await prepareFixtureTemplate(next.id,{templateId:saved.id}));assert.equal(next.draft.slides[0].body,d.slides[0].body);assert.equal(canvasObjects(next.draft.slides[0].canvas).filter(o=>o.binding==='body').map(o=>o.text).join(''),d.slides[0].body);
  const bad=await exportTemplate(saved.id);bad.template.variants[0].slots[0].objectId='missing-object';await assert.rejects(importTemplatePackage(bad),{message:"invalid_template_slot"});const invalidId=await exportTemplate(saved.id);invalidId.template.variants[0].id='\"><img src=x onerror=alert(1)>';await assert.rejects(importTemplatePackage(invalidId),{message:"invalid_template_variant_id"});
});

test('Applying canvas edits and template assets is atomic and rejects stale previews or foreign artwork', {timeout:60000},async()=>{
  let source=await action('canvas_new',{title:'Artwork template'});
  const data=await sharp({create:{width:40,height:30,channels:3,background:'#b7b0e7'}}).png().toBuffer();
  const upload=await action('background_upload',{id:source.id,revision:source.revision,data:data.toString('base64')});source=upload.project;
  const sd=structuredClone(source.draft);sd.slides[0].canvas.objects.push({type:'Image',id:'trial-private-image',name:'Fixed illustration',left:750,top:1100,width:40,height:30,assetRef:{kind:'design',id:upload.asset.id}});
  source=await action('edit',{id:source.id,revision:source.revision,draft:sd});const entry=await action('template_save',{id:source.id,revision:source.revision,name:'Template illustration preview'});
  let p=await action('canvas_new',{title:'Manually laid out draft'});const d=structuredClone(p.draft);d.slides[0].canvas.objects.find(o=>o.binding==='title').angle=7;
  const second=structuredClone(d.slides[0]);second.canvas.objects.forEach(o=>o.id+='-second');d.slides.push(second);p=await action('edit',{id:p.id,revision:p.revision,draft:d});
  const before=await loadProject(p.id),preview=await prepareFixtureTemplate(p.id,{templateId:entry.id}),canvas=structuredClone(preview.pages[0].canvas);
  canvasObjects(canvas).find(o=>o.binding==='title').text='Keep the first edit';canvas.objects.at(-1).angle=12;
  const bad=structuredClone(canvas);canvasObjects(bad).find(o=>o.type==='Image').assetRef={kind:'design',id:'f'.repeat(64)};
  await assert.rejects(action('edit',{id:p.id,revision:p.revision,draft:{...preview.draft,slides:[{...preview.draft.slides[0],canvas:bad},...preview.draft.slides.slice(1)]}}),{message:"the_canvas_image_is_unavailable"});
  assert.deepEqual((await loadProject(p.id)).draft,before.draft);
  preview.draft.title='Keep the post title';preview.draft.slides[0].canvas=canvas;
  p=await savePreparedFixture(p.id,preview);
  assert.equal(p.draft.slides[0].title,'Keep the first edit');assert.equal(p.draft.title,'Keep the post title');assert.deepEqual(p.draft.slides[1],before.draft.slides[1]);
  assert.deepEqual(canvasObjects(p.draft.slides[0].canvas).map(o=>o.id),canvasObjects(canvas).map(o=>o.id));assert.equal(p.draft.slides[0].canvas.objects.at(-1).angle,12);assert.equal(p.designAssets.length,1);
  assert.equal((await loadProject(p.id)).draftHistory.undo.length,before.draftHistory.undo.length+1);
  await assert.rejects(action('edit',{id:p.id,revision:before.revision,draft:preview.draft}),{message:"project_revision_changed"});
  p=await action('undo_edit',{id:p.id,revision:p.revision});assert.deepEqual(p.draft,before.draft);
  p=await action('redo_edit',{id:p.id,revision:p.revision});assert.equal(p.draft.slides[0].title,'Keep the first edit');assert.ok((await action('canvas_asset',{id:p.id,assetRef:canvasObjects(p.draft.slides[0].canvas).find(o=>o.type==='Image').assetRef})).dataUrl);
});

test('Exact template page count filters combine with search and accept custom counts',async()=>{
 const all=(await listTemplates()).templates;
 for(const count of [1,2,3,4,5,7,12]){const result=(await listTemplates({pageCount:count})).templates;assert.deepEqual(result.map(x=>x.id),all.filter(x=>x.variants.length===count).map(x=>x.id));}
 const match=(await listTemplates({pageCount:'3',category:'\u77e5\u8bc6\u5e72\u8d27'})).templates;assert.ok(match.length);assert.ok(match.every(t=>t.variants.length===3&&t.category==='educational'));
 for(const value of [0,-1,1.2,'abc','2.5',Number.MAX_SAFE_INTEGER+1])await assert.rejects(listTemplates({pageCount:value}),{message:"enter_a_positive_whole_number_for_page_count"});
});
