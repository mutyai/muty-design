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

test('套用后删除图片可在保存后撤销恢复，资源落地且重做仍有效',{timeout:60000},async()=>{
 const {createHash}=await import('node:crypto'),png=await sharp({create:{width:80,height:80,channels:3,background:'#ce9161'}}).png().toBuffer(),id=createHash('sha256').update(png).digest('hex');
 const canvas=templateDocument('magazine',{title:'模板标题',body:'模板正文'});canvas.objects.push({type:'Image',id:'undo-image',name:'待删除插画',left:820,top:1000,width:80,height:80,assetRef:{kind:'design',id}});
 const entry=await action('template_import',{package:{format:'content-studio-template',version:1,assets:{[id]:png.toString('base64')},template:{name:'图片删除撤销回归',variants:[{id:'v',name:'封面',kind:'cover',canvas,slots:canvasObjects(canvas).filter(o=>o.binding).map(o=>({objectId:o.id,field:o.binding,height:o.height}))}]}}});
 try{
  const p=await action('canvas_new',{title:'我的作品'}),preview=await prepareFixtureTemplate(p.id,{templateId:entry.id}),pristine=preview.pages[0].canvas,image=canvasObjects(pristine).find(o=>o.type==='Image');
  const applied=await savePreparedFixture(p.id,preview);
  const saved=await action('edit',{id:p.id,revision:applied.revision,draft:{...applied.draft,slides:applied.draft.slides.map(slide=>({...slide,canvas:{...slide.canvas,objects:slide.canvas.objects.filter(o=>o.id!==image.id)}}))}});
  assert.ok(preview.templateAssetRefs[JSON.stringify(image.assetRef)]);assert.ok((await loadProject(p.id)).designAssets.length>0);assert.ok(!canvasObjects(saved.draft.slides[0].canvas).some(o=>o.type==='Image'));
  const restored=await action('undo_edit',{id:p.id,revision:saved.revision}),picture=canvasObjects(restored.draft.slides[0].canvas).find(o=>o.type==='Image');assert.ok(picture);assert.ok((await action('canvas_asset',{id:p.id,assetRef:picture.assetRef})).dataUrl);
  const redone=await action('redo_edit',{id:p.id,revision:restored.revision});assert.ok(!canvasObjects(redone.draft.slides[0].canvas).some(o=>o.type==='Image'));
  const again=await action('undo_edit',{id:p.id,revision:redone.revision}),original=await action('undo_edit',{id:p.id,revision:again.revision});assert.deepEqual(original.draft,p.draft);
 }finally{await action('template_update',{templateId:entry.id,archived:true});}
});

test('全部可编辑示例文字参与处理：多段正文映射，嵌套标签联系方式清空，缩略图母版不变',async()=>{
  const source=await action('canvas_new',{title:'招聘示例标题'}),p=await loadProject(source.id),canvas=p.draft.slides[0].canvas;
  canvas.objects.push({type:'Textbox',id:'extra-prose',text:'岗位职责示例：这是没有映射的旧正文。'.repeat(5),left:90,top:700,width:800,height:180,fontSize:30,fontFamily:'PingFang SC',fill:'#222'},
    {type:'Group',id:'sample-contact',left:90,top:1050,width:800,height:180,objects:[{type:'Textbox',id:'contact',text:'联系电话：001-12345678',left:-400,top:-90,width:600,height:50,fontSize:28,fontFamily:'PingFang SC',fill:'#222'},{type:'Textbox',id:'label',text:'扫码投递简历',left:-400,top:-30,width:600,height:50,fontSize:28,fontFamily:'PingFang SC',fill:'#222'}]});
  const entry=await saveTemplate(p,{name:'所有文字覆盖回归',slotMappings:{'extra-prose':''}});
  try{
    const original=await exportTemplate(entry.id),target=await action('canvas_new',{title:'用户的实际主题'}),project=await loadProject(target.id);project.draft.slides[0].body='用户的第一段正文。\n\n用户的第二段正文。';
    for(const scope of ['page','deck']){
      const preview=await prepareTemplate(project,{templateId:entry.id,scope,measure:false}),nodes=canvasObjects(preview.pages[0].canvas);
      assert.equal(nodes.filter(o=>o.binding==='body').map(o=>o.text).join(''),project.draft.slides[0].body);
      assert.equal(nodes.filter(o=>o.binding==='body').length,2);
      assert.ok(nodes.filter(o=>typeof o.text==='string'&&o.text).every(o=>o.binding));
      assert.ok(!nodes.some(o=>o.text?.includes('001-12345678')));assert.ok(!nodes.some(o=>o.text?.includes('岗位职责示例')||o.text==='扫码投递简历'));
    }
    const thumbnail=await action('template_thumbnail',{templateId:entry.id});assert.ok(canvasObjects(thumbnail.page.canvas).some(o=>o.text==='联系电话：001-12345678'));
    assert.deepEqual(await exportTemplate(entry.id),original);
  }finally{await action('template_update',{templateId:entry.id,archived:true});}
});

test('套用模板保留自己的插画和背景，不用旧页图片填满历史图片槽位',async()=>{
  let source=await action('canvas_new',{title:'插画示例'});
  const red=await sharp({create:{width:80,height:60,channels:3,background:'#d34242'}}).png().toBuffer();
  const uploaded=await action('background_upload',{id:source.id,revision:source.revision,data:red.toString('base64')});source=uploaded.project;
  const draft=structuredClone(source.draft);draft.slides[0].canvas.objects.push(...[0,1].map(i=>({type:'Image',id:'art-'+i,name:'插画'+i,role:'decoration',left:700+i*100,top:1180,width:80,height:60,assetRef:{kind:'design',id:uploaded.asset.id}})));
  source=await action('edit',{id:source.id,revision:source.revision,draft});
  const entry=await saveTemplate(await loadProject(source.id),{name:'图片保留回归'});
  try{
    let target=await action('canvas_new',{title:'当前作品标题'});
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

test('模板缩略图保留母版示例，不随作品文案和当前页变化；试用仍绑定作品',async()=>{
  let source=await action('canvas_new',{title:'模板自己的示例标题'});
  const original=await loadProject(source.id),entry=await saveTemplate(original,{name:'固定示例'});
  try{
  let target=await action('canvas_new',{title:'用户的实际标题'});
  const draft=structuredClone(target.draft);draft.slides.push({...structuredClone(draft.slides[0]),title:'第二页的标题',body:'第二页正文'});
  draft.slides[1].canvas=templateDocument('magazine',{title:'第二页的标题',body:'第二页正文',kind:'content'});
  target=await action('edit',{id:target.id,revision:target.revision,draft});
  const first=await action('template_thumbnail',{id:target.id,templateId:entry.id,slideIndex:0});
  const second=await action('template_thumbnail',{id:target.id,templateId:entry.id,slideIndex:1});
  assert.deepEqual(first,second);
  assert.deepEqual(first.page.canvas,(await readTemplate(entry.id)).variants[0].canvas);
  assert.ok(canvasObjects(first.page.canvas).some(o=>o.text==='模板自己的示例标题'));
  const preview=await prepareFixtureTemplate(target.id,{templateId:entry.id,slideIndex:1});
  assert.ok(canvasObjects(preview.pages[0].canvas).some(o=>o.text==='第二页的标题'));
  const builtin=await action('template_thumbnail',{templateId:'magazine',variantId:'content'});
  assert.ok(!JSON.stringify(builtin).includes('用户的实际标题'));
  assert.equal(builtin.page.variantId,'content');
  await assert.rejects(action('template_thumbnail',{templateId:entry.id,variantId:'missing'}),/模板页面不存在/);
  assert.equal((await loadProject(target.id)).revision,target.revision);
  }finally{await action('template_update',{templateId:entry.id,archived:true});}
});

test('二十四套原创系列提供真实三种页型；搜索、收藏与最近使用持久化',async()=>{
  const listed=await listTemplates();const result={templates:listed.templates.filter(t=>t.origin==='builtin'&&!t.suite)};assert.equal(result.templates.length,24);assert.ok(result.templates.every(t=>t.variants.length===3));
  assert.equal((await listTemplates({query:'科技'})).templates[0].id,'tech');assert.equal((await listTemplates({tab:'mine'})).templates.length,0);
  await action('template_preference',{templateId:'tech',favorite:true});assert.deepEqual((await listTemplates({tab:'favorites'})).templates.map(t=>t.id),['tech']);
  await action('template_preference',{templateId:'photostory',recent:true});assert.equal((await listTemplates({tab:'recent'})).templates[0].id,'photostory');
  const fingerprints=new Set();for(const item of result.templates)for(const variant of item.variants){const d=templateDocument(item.id,{title:'新的视角，新的表达',body:'保留完整文案。\n每个元素都可以编辑。',kind:variant.kind,variant:variant.id});fingerprints.add(JSON.stringify(d.objects.map(o=>[o.type,o.left,o.top,o.width,o.height,o.fontSize])));}
  assert.equal(fingerprints.size,72,'七十二种构图不能只是换颜色');
  for(const [category,count] of [['知识干货',8],['编辑文艺',5],['生活记录',7],['醒目海报',4]])assert.equal((await listTemplates({category})).templates.filter(t=>t.origin==='builtin'&&!t.suite).length,count);
});

test('新增套装全页型可容纳完整正文，多框绑定保留连续文案及局部字号比例', {timeout:60000},async()=>{
  const {canvasTemplates}=await import('../server/canvas-templates.js'),{fitTemplateDocuments}=await import('../server/render-canvas.js');
  const result=await action('canvas_new',{title:'把经验写清楚\n让想法被看见'}),p=await loadProject(result.id);
  p.draft.slides[0].body='从一次观察开始，整理自己的经验。\n\n用清楚的结构连接问题与方法，让每一页都有自己的阅读节奏。\n\n保留真实的细节，也给新的想法留一点空间。';
  const pages=[];for(const item of canvasTemplates)for(const variantId of (item.suite?item.variants.map(v=>v.id):['cover','content','closing'])){const preview=await prepareTemplate(p,{templateId:item.id,variantId,measure:false});const page=preview.pages[0];assert.equal(canvasObjects(page.canvas).filter(o=>o.binding==='body').map(o=>o.text).join(''),p.draft.slides[0].body,item.id+' '+variantId);pages.push(page);}
  const fitted=await fitTemplateDocuments(pages);assert.deepEqual(fitted.flatMap(p=>p.warnings),[]);
  const styled=structuredClone(pages.find(p=>p.canvas.templateId==='browser')),title=canvasObjects(styled.canvas).find(o=>o.binding==='title');title.text='带有局部字号的长标题也应该在原框中完成排版并且保持样式比例';title.styles=[{start:0,end:6,style:{fontSize:title.fontSize*1.3,fill:'#cd5454'}}];
  const [fit]=await fitTemplateDocuments([styled]),after=canvasObjects(fit.canvas).find(o=>o.binding==='title');assert.ok(after.fontSize<title.fontSize);assert.ok(Math.abs(after.styles[0].style.fontSize/after.fontSize-1.3)<.01);assert.deepEqual(fit.warnings,[]);
});

test('真实字体测量、整篇映射与一次撤销；预览不改稿，套用保留文案和来源', {timeout:60000},async()=>{
  let p=await action('canvas_new',{title:'从观察到表达'});let draft=structuredClone(p.draft);draft.slides.push({...structuredClone(draft.slides[0]),kind:'content',title:'把经验写清楚',body:'这是正文。'.repeat(32)});draft.slides.push({...structuredClone(draft.slides[0]),kind:'summary',title:'留一个想法',body:'下一次从这里开始。'});p=await action('edit',{id:p.id,revision:p.revision,draft});const old=structuredClone(p.draft),revision=p.revision;
  const preview=await prepareFixtureTemplate(p.id,{templateId:'tech',scope:'deck'});assert.equal((await loadProject(p.id)).revision,revision);assert.deepEqual(preview.pages.map(p=>p.variantId),['cover','content','closing']);assert.deepEqual(preview.warnings,[]);
  p=await savePreparedFixture(p.id,await prepareFixtureTemplate(p.id,{templateId:'tech',scope:'deck'}));assert.deepEqual(p.draft.slides.map(s=>[s.title,s.body,s.note,s.sourceIds]),old.slides.map(s=>[s.title,s.body,s.note,s.sourceIds]));assert.ok(p.draft.slides.every(s=>s.canvas.templateId==='tech'));assert.equal(new Set(p.draft.slides.flatMap(s=>canvasObjects(s.canvas).map(o=>o.id))).size,p.draft.slides.flatMap(s=>canvasObjects(s.canvas)).length);
  p=await action('undo_edit',{id:p.id,revision:p.revision});assert.deepEqual(p.draft,old);p=await action('redo_edit',{id:p.id,revision:p.revision});assert.ok(p.draft.slides.every(s=>s.canvas.templateId==='tech'));
  await assert.rejects(action('edit',{id:p.id,revision,draft:preview.draft}),/已更新/);
});

test('个人模板复制独立图片，可跨项目复用、打包恢复，母版更新不影响已套用稿件', {timeout:60000},async()=>{
  let p=await action('canvas_new',{title:'带图片的母版'});const data=await sharp({create:{width:100,height:80,channels:3,background:'#ad704e'}}).png().toBuffer();const uploaded=await action('background_upload',{id:p.id,revision:p.revision,data:data.toString('base64')});p=uploaded.project;
  const d=structuredClone(p.draft);d.slides[0].canvas.objects.push({type:'Image',id:'template-picture',name:'配图',left:200,top:900,width:100,height:80,assetRef:{kind:'design',id:uploaded.asset.id}});p=await action('edit',{id:p.id,revision:p.revision,draft:d});
  const entry=await action('template_save',{id:p.id,revision:p.revision,name:'我的影像模板',tags:['家乡','摄影']});assert.equal(entry.origin,'personal');assert.equal((await listTemplates({tab:'mine'})).templates.length,1);
  const bundle=await exportTemplate(entry.id);assert.ok(Object.keys(bundle.assets).length===1);await fs.rm(path.join(process.env.CONTENT_STUDIO_HOME,'projects',p.id),{recursive:true,force:true});
  let target=await action('canvas_new',{title:'另一个项目'});const preview=await prepareTemplate(await loadProject(target.id),{templateId:entry.id});assert.ok(preview.pages[0].assets);assert.deepEqual(preview.warnings,[]);
  target=await savePreparedFixture(target.id,await prepareFixtureTemplate(target.id,{templateId:entry.id}));const before=structuredClone(target.draft);assert.equal(target.draft.slides[0].title,'另一个项目');assert.ok(target.designAssets.length===1);assert.notEqual(target.draft.slides[0].canvas.objects[0].id,bundle.template.variants[0].canvas.objects[0].id);
  await action('template_update',{templateId:entry.id,name:'新名称',tags:['改名']});assert.deepEqual((await loadProject(target.id)).draft,before);
  const imported=await importTemplatePackage(bundle);assert.notEqual(imported.id,entry.id);assert.equal(imported.origin,'imported');assert.ok((await readTemplate(imported.id)).variants[0].canvas.objects.some(o=>o.type==='Image'));
  const bad=structuredClone(bundle);bad.template.variants[0].canvas.objects.find(o=>o.type==='Image').src='https://untrusted.example/pic.png';const count=(await listTemplates()).templates.length;await assert.rejects(importTemplatePackage(bad),/外部|效果/);assert.equal((await listTemplates()).templates.length,count);
});

test('重复正文槽位不复制或丢失内容；包内资源与槽位缺失会明确拒绝', {timeout:60000},async()=>{
  let p=await action('canvas_new',{title:'多框模板'}),draft=structuredClone(p.draft);const body=draft.slides[0].canvas.objects.find(o=>o.binding==='body');body.height=300;body.top=500;body.width=420;body.text='前半';draft.slides[0].canvas.objects.push({...body,id:'second-body',left:560,text:'后半'});p=await action('edit',{id:p.id,revision:p.revision,draft});
  const saved=await action('template_save',{id:p.id,revision:p.revision,name:'双栏'});let next=await action('canvas_new',{title:'新文案'});const d=structuredClone(next.draft);d.slides[0].body='第一段有完整文字。\n第二段仍然保留。';d.slides[0].canvas.objects.find(o=>o.binding==='body').text=d.slides[0].body;next=await action('edit',{id:next.id,revision:next.revision,draft:d});next=await savePreparedFixture(next.id,await prepareFixtureTemplate(next.id,{templateId:saved.id}));assert.equal(next.draft.slides[0].body,d.slides[0].body);assert.equal(canvasObjects(next.draft.slides[0].canvas).filter(o=>o.binding==='body').map(o=>o.text).join(''),d.slides[0].body);
  const bad=await exportTemplate(saved.id);bad.template.variants[0].slots[0].objectId='missing-object';await assert.rejects(importTemplatePackage(bad),/槽位无效/);const invalidId=await exportTemplate(saved.id);invalidId.template.variants[0].id='\"><img src=x onerror=alert(1)>';await assert.rejects(importTemplatePackage(invalidId),/标识无效/);
});

test('画布应用可一起提交编辑和模板图片，一次撤销恢复完整原稿；拒绝过期与外来配图', {timeout:60000},async()=>{
  let source=await action('canvas_new',{title:'带图模板'});
  const data=await sharp({create:{width:40,height:30,channels:3,background:'#b7b0e7'}}).png().toBuffer();
  const upload=await action('background_upload',{id:source.id,revision:source.revision,data:data.toString('base64')});source=upload.project;
  const sd=structuredClone(source.draft);sd.slides[0].canvas.objects.push({type:'Image',id:'trial-private-image',name:'固定配图',left:750,top:1100,width:40,height:30,assetRef:{kind:'design',id:upload.asset.id}});
  source=await action('edit',{id:source.id,revision:source.revision,draft:sd});const entry=await action('template_save',{id:source.id,revision:source.revision,name:'试用配图模板'});
  let p=await action('canvas_new',{title:'原稿手工排版'});const d=structuredClone(p.draft);d.slides[0].canvas.objects.find(o=>o.binding==='title').angle=7;
  const second=structuredClone(d.slides[0]);second.canvas.objects.forEach(o=>o.id+='-second');d.slides.push(second);p=await action('edit',{id:p.id,revision:p.revision,draft:d});
  const before=await loadProject(p.id),preview=await prepareFixtureTemplate(p.id,{templateId:entry.id}),canvas=structuredClone(preview.pages[0].canvas);
  canvasObjects(canvas).find(o=>o.binding==='title').text='第一次修改保留下来';canvas.objects.at(-1).angle=12;
  const bad=structuredClone(canvas);canvasObjects(bad).find(o=>o.type==='Image').assetRef={kind:'design',id:'f'.repeat(64)};
  await assert.rejects(action('edit',{id:p.id,revision:p.revision,draft:{...preview.draft,slides:[{...preview.draft.slides[0],canvas:bad},...preview.draft.slides.slice(1)]}}),/图片|配图/);
  assert.deepEqual((await loadProject(p.id)).draft,before.draft);
  preview.draft.title='帖子标题也保留';preview.draft.slides[0].canvas=canvas;
  p=await savePreparedFixture(p.id,preview);
  assert.equal(p.draft.slides[0].title,'第一次修改保留下来');assert.equal(p.draft.title,'帖子标题也保留');assert.deepEqual(p.draft.slides[1],before.draft.slides[1]);
  assert.deepEqual(canvasObjects(p.draft.slides[0].canvas).map(o=>o.id),canvasObjects(canvas).map(o=>o.id));assert.equal(p.draft.slides[0].canvas.objects.at(-1).angle,12);assert.equal(p.designAssets.length,1);
  assert.equal((await loadProject(p.id)).draftHistory.undo.length,before.draftHistory.undo.length+1);
  await assert.rejects(action('edit',{id:p.id,revision:before.revision,draft:preview.draft}),/已更新/);
  p=await action('undo_edit',{id:p.id,revision:p.revision});assert.deepEqual(p.draft,before.draft);
  p=await action('redo_edit',{id:p.id,revision:p.revision});assert.equal(p.draft.slides[0].title,'第一次修改保留下来');assert.ok((await action('canvas_asset',{id:p.id,assetRef:canvasObjects(p.draft.slides[0].canvas).find(o=>o.type==='Image').assetRef})).dataUrl);
});

test('模板页数精确匹配，叠加检索且自定义页数不限定现有选项',async()=>{
 const all=(await listTemplates()).templates;
 for(const count of [1,2,3,4,5,7,12]){const result=(await listTemplates({pageCount:count})).templates;assert.deepEqual(result.map(x=>x.id),all.filter(x=>x.variants.length===count).map(x=>x.id));}
 const match=(await listTemplates({pageCount:'3',category:'知识干货'})).templates;assert.ok(match.length);assert.ok(match.every(t=>t.variants.length===3&&t.category==='知识干货'));
 for(const value of [0,-1,1.2,'abc','2.5',Number.MAX_SAFE_INTEGER+1])await assert.rejects(listTemplates({pageCount:value}),/正整数/);
});
