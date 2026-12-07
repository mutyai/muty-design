import { chineseUI } from './ui-localization-fixture.js';
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import vm from 'node:vm';import {parseHTML} from 'linkedom';
const src=await fs.readFile('web/app.js','utf8');
const pickers=(await fs.readFile('web/canvas-limits.js','utf8')).replace(/^export /gm,'');
test('加号菜单、15页与生成按钮；添加附件只暂存，处理队列不自动运行',async()=>{
 const {document}=parseHTML('<html><body></body></html>');document.documentElement.lang='zh-CN';const calls=[];const state={project:null,imports:[],stagingPromise:Promise.resolve(),idea:'测试想法'};
 const ctx=vm.createContext({...chineseUI,ideaCanvasRatio:()=>'3:4',creationShortcuts:()=>'',CanvasTools:{icon:()=>''},state,document,studioObjectId:()=>crypto.randomUUID(),window:{addEventListener(){}},escape:String,sidebarIcon:()=>'',materialGroups:()=>[],disabled:()=>'',collecting:()=>false,running:()=>false,xhsRunning:()=>false,on(){},refreshCollection(){},refreshCreationAttachments(){},processMaterialQueue(){throw Error('不能自动解析');},api:async(action,args)=>{calls.push(action);return {attachments:[{id:'file-id',label:'参考.pdf',path:'/staged/file.pdf',thumbnail:''}]};}});
 const code=pickers+';'+src.slice(src.indexOf('function creationPageSelection('),src.indexOf('function worksScreen()'))+src.slice(src.indexOf('function enqueueMaterials('),src.indexOf('let processingMaterials'));
 const view=vm.runInContext(code+';({creationScreen,enqueueMaterials})',ctx);document.body.innerHTML=view.creationScreen();assert.ok(document.querySelector('#attachment-menu[hidden]'));assert.equal(document.querySelectorAll('#creation-pages-options [data-picker-option]:not([hidden])').length,11);assert.equal(document.querySelector('#creation-pages').getAttribute('value'),'auto');assert.equal(document.querySelector('#creation-pages [data-picker-label]').textContent,'自动');assert.ok(document.querySelector('#creation-pages-options [data-picker-custom-pages]'));assert.equal(document.querySelector('#creation-generate').textContent.trim(),'生成 ➤');assert.equal(document.querySelector('.composer-link'),null);
 view.enqueueMaterials([{label:'参考.pdf',args:{paths:['/original/reference.pdf']}}]);await state.stagingPromise;assert.deepEqual(calls,['attachment_stage']);assert.equal(state.imports[0].status,'attached');assert.match(document.querySelector('#creation-attachments').textContent,/参考.pdf/);assert.doesNotMatch(document.body.textContent,/资料读取说明/);
});

test('web composer stages browser files directly and keeps the returned private attachment',async()=>{
 const calls=[];
 const state={imports:[],stagingPromise:Promise.resolve()};
 const file={name:'brief.txt'};
 const ctx=vm.createContext({state,studioObjectId:()=>crypto.randomUUID(),refreshCreationAttachments(){},
   window:{mutyRemote:{stageFiles:async files=>{
     calls.push(files[0].file);return {attachments:[{id:'remote-brief',path:'remote-brief',label:'brief.txt'}]};
   }}},api(){throw Error('Unexpected desktop file operation');}});
 const stage=vm.runInContext(src.slice(src.indexOf('async function stageCreationItems('),src.indexOf('function refreshCreationAttachments()'))+';stageCreationItems',ctx);
 await stage([{files:[{file,path:'brief.txt'}]}]);
 assert.deepEqual(calls,[file]);assert.equal(state.imports[0].stageId,'remote-brief');assert.equal(state.imports[0].status,'attached');
});
