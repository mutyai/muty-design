import {prepareFixtureTemplate, savePreparedFixture} from './prepared-template-fixture.js';
import test,{after} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
process.env.CONTENT_STUDIO_HOME=await fs.mkdtemp(path.join(os.tmpdir(),'studio-smart-'));
const {action}=await import('../server/service.js');const {loadProject}=await import('../server/store.js');const{canvasObjects}=await import('../server/canvas-document.js');
after(()=>fs.rm(process.env.CONTENT_STUDIO_HOME,{recursive:true,force:true}));
test('Smart fit retains the original copy, restores full text, and avoids duplicate continuations',{timeout:60000},async()=>{
 let p=await action('canvas_new',{title:'Smart fit test'});const original=['\u5173\u952e\u7684\u89c2\u5bdf\u3002','\u80cc\u666f\u8bf4\u660e\u6bd4\u8f83\u5197\u957f\u3002'.repeat(25),'\u5982\u679c\u9a8c\u8bc1\u5931\u8d25\uff0c\u4e0d\u5f97\u901a\u8fc7\u3002\u6700\u591a9\u9875\u3002'].join('\n');p.draft.slides[0].body=original;delete p.draft.slides[0].canvas;p.draft.slides[0]=(await import('../server/canvas-templates.js')).enableCanvasSlide(p.draft.slides[0]);p=await action('edit',{id:p.id,revision:p.revision,draft:p.draft});
 const canvas={version:1,width:1080,height:1440,background:'#f5eedf',objects:[{type:'Textbox',id:'title',text:'Template heading',left:80,top:90,width:850,height:200,fontSize:70,fontFamily:'PingFang SC',binding:'title'},{type:'Textbox',id:'body',text:'\u6a21\u677f\u65e7\u6b63\u6587',left:90,top:510,width:840,height:100,fontSize:36,fontFamily:'PingFang SC',binding:'body'}]};
 const template=await action('template_import',{package:{format:'content-studio-template',version:1,assets:{},template:{name:'Template without a name-based variant',variants:[{id:'one',name:'One page',kind:'cover',canvas,slots:[{objectId:'title',field:'title',height:200},{objectId:'body',field:'body',height:100}]}]}}});
 const args={id:p.id,revision:p.revision,templateId:template.id,scope:'deck',fitMode:'smart'},preview=await prepareFixtureTemplate(p.id,args);
 assert.equal(preview.adaptation.fitMode,'smart');assert.ok(preview.adaptation.condensedPages>0);assert.ok(preview.draft.slides[0].body.length<original.length);assert.equal(preview.draft.slides[0].templateContent.original.body,original);
 const applied=await savePreparedFixture(p.id,preview);assert.equal((await loadProject(p.id)).draft.slides[0].templateContent.original.body,original);
 const full=await prepareFixtureTemplate(p.id,{...args,fitMode:'full'});assert.equal(full.draft.slides.map(s=>s.body).join(''),original);
 for(const page of full.pages){const nodes=canvasObjects(page.canvas),heading=nodes.filter(o=>o.binding==='title');assert.equal(heading.length,1);assert.equal(heading[0].text,p.draft.slides[0].title);assert.ok(heading[0].top<450);assert.ok(!nodes.some(o=>o.text?.includes('\u6a21\u677f\u65e7\u6b63\u6587')));}
 const fullApplied=await savePreparedFixture(p.id,full);const again=await prepareFixtureTemplate(p.id,{...args,fitMode:'full'});assert.equal(again.pages.length,full.pages.length);assert.equal(again.draft.slides.map(s=>s.body).join(''),original);
 const undo=await action('undo_edit',{id:p.id,revision:fullApplied.revision});assert.deepEqual(undo.draft,applied.draft);
});
