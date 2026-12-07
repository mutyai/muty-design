import {prepareFixtureTemplate, savePreparedFixture} from './prepared-template-fixture.js';
import test,{after} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
process.env.CONTENT_STUDIO_HOME=await fs.mkdtemp(path.join(os.tmpdir(),'studio-smart-'));
const {action}=await import('../server/service.js');const {loadProject}=await import('../server/store.js');const{canvasObjects}=await import('../server/canvas-document.js');
after(()=>fs.rm(process.env.CONTENT_STUDIO_HOME,{recursive:true,force:true}));
test('默认智能适配保存原文；保留全文可恢复，标题不进入正文槽，重复套用不复制续页',{timeout:60000},async()=>{
 let p=await action('canvas_new',{title:'完整适配验证'});const original=['关键的观察。','背景说明比较冗长。'.repeat(25),'如果验证失败，不得通过。最多9页。'].join('\n');p.draft.slides[0].body=original;delete p.draft.slides[0].canvas;p.draft.slides[0]=(await import('../server/canvas-templates.js')).enableCanvasSlide(p.draft.slides[0]);p=await action('edit',{id:p.id,revision:p.revision,draft:p.draft});
 const canvas={version:1,width:1080,height:1440,background:'#f5eedf',objects:[{type:'Textbox',id:'title',text:'模板题目',left:80,top:90,width:850,height:200,fontSize:70,fontFamily:'PingFang SC',binding:'title'},{type:'Textbox',id:'body',text:'模板旧正文',left:90,top:510,width:840,height:100,fontSize:36,fontFamily:'PingFang SC',binding:'body'}]};
 const template=await action('template_import',{package:{format:'content-studio-template',version:1,assets:{},template:{name:'没有名称分支的测试模板',variants:[{id:'one',name:'单页',kind:'cover',canvas,slots:[{objectId:'title',field:'title',height:200},{objectId:'body',field:'body',height:100}]}]}}});
 const args={id:p.id,revision:p.revision,templateId:template.id,scope:'deck',fitMode:'smart'},preview=await prepareFixtureTemplate(p.id,args);
 assert.equal(preview.adaptation.fitMode,'smart');assert.ok(preview.adaptation.condensedPages>0);assert.ok(preview.draft.slides[0].body.length<original.length);assert.equal(preview.draft.slides[0].templateContent.original.body,original);
 const applied=await savePreparedFixture(p.id,preview);assert.equal((await loadProject(p.id)).draft.slides[0].templateContent.original.body,original);
 const full=await prepareFixtureTemplate(p.id,{...args,fitMode:'full'});assert.equal(full.draft.slides.map(s=>s.body).join(''),original);
 for(const page of full.pages){const nodes=canvasObjects(page.canvas),heading=nodes.filter(o=>o.binding==='title');assert.equal(heading.length,1);assert.equal(heading[0].text,p.draft.slides[0].title);assert.ok(heading[0].top<450);assert.ok(!nodes.some(o=>o.text?.includes('模板旧正文')));}
 const fullApplied=await savePreparedFixture(p.id,full);const again=await prepareFixtureTemplate(p.id,{...args,fitMode:'full'});assert.equal(again.pages.length,full.pages.length);assert.equal(again.draft.slides.map(s=>s.body).join(''),original);
 const undo=await action('undo_edit',{id:p.id,revision:fullApplied.revision});assert.deepEqual(undo.draft,applied.draft);
});
