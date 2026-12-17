import { chineseUI } from './ui-localization-fixture.js';
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import vm from 'node:vm';import {parseHTML} from 'linkedom';
const src=await fs.readFile('web/app.js','utf8');
const pickers=(await fs.readFile('web/canvas-limits.js','utf8')).replace(/^export /gm,'');
test('The composer supports 15 pages and stages attachments without starting processing',async()=>{
 const {document}=parseHTML('<html><body></body></html>');document.documentElement.lang='zh-CN';const calls=[];const state={project:null,imports:[],stagingPromise:Promise.resolve(),idea:'Sample idea'};
 const ctx=vm.createContext({...chineseUI,ideaCanvasRatio:()=>'3:4',creationShortcuts:()=>'',CanvasTools:{icon:()=>''},state,document,studioObjectId:()=>crypto.randomUUID(),window:{addEventListener(){}},escape:String,sidebarIcon:()=>'',materialGroups:()=>[],disabled:()=>'',collecting:()=>false,running:()=>false,xhsRunning:()=>false,on(){},refreshCollection(){},refreshCreationAttachments(){},processMaterialQueue(){throw Error('\u4e0d\u80fd\u81ea\u52a8\u89e3\u6790');},api:async(action,args)=>{calls.push(action);return {attachments:[{id:'file-id',label:'reference.pdf',path:'/staged/file.pdf',thumbnail:''}]};}});
 const code=pickers+';'+src.slice(src.indexOf('function creationPageSelection('),src.indexOf('function worksScreen()'))+src.slice(src.indexOf('function enqueueMaterials('),src.indexOf('let processingMaterials'));
 const view=vm.runInContext(code+';({creationScreen,enqueueMaterials})',ctx);document.body.innerHTML=view.creationScreen();assert.ok(document.querySelector('#attachment-menu[hidden]'));assert.equal(document.querySelectorAll('#creation-pages-options [data-picker-option]:not([hidden])').length,11);assert.equal(document.querySelector('#creation-pages').getAttribute('value'),'auto');assert.equal(document.querySelector('#creation-pages [data-picker-label]').textContent,'\u81ea\u52a8');assert.ok(document.querySelector('#creation-pages-options [data-picker-custom-pages]'));assert.equal(document.querySelector('#creation-generate').textContent.trim(),'\u751f\u6210 ➤');assert.equal(document.querySelector('.composer-link'),null);
 view.enqueueMaterials([{label:'reference.pdf',args:{paths:['/original/reference.pdf']}}]);await state.stagingPromise;assert.deepEqual(calls,['attachment_stage']);assert.equal(state.imports[0].status,'attached');assert.match(document.querySelector('#creation-attachments').textContent,/reference.pdf/);assert.doesNotMatch(document.body.textContent,/\u8d44\u6599\u8bfb\u53d6\u8bf4\u660e/);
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

test('Legacy idea inputs group by bytes and keep artwork, canvas and unverified files separate',async()=>{
 const sources=['a','b','c','d','e','f'].map(id=>({id,title:'same.png',images:[0]}));
 sources[4].sourceRole='artwork';
 const project={sources,selectedSourceIds:['a','b','c','d','e']};
 const original=structuredClone(project);
 const ctx=vm.createContext({state:{project},window:{mutyRemote:{attachmentHash:async id=>{
   if(id==='d')throw Error('Offline');
   return id==='c'?'different':'same';
 }}},refreshCreationAttachments(){}});
 const view=vm.runInContext(src.slice(src.indexOf('function activeSources()'),src.indexOf('function currentAnalysisPlan()'))+';({materialGroups,checkLegacyAttachments})',ctx);
 await view.checkLegacyAttachments();
 assert.equal(JSON.stringify(view.materialGroups().map(g=>g.sources.map(s=>s.id))),JSON.stringify([['a','b'],['c'],['d']]));
 assert.deepEqual(project,original);
 ctx.window.mutyRemote=null;
 sources[5].archived=true;
 sources[0].contentHash=sources[1].contentHash='image';
 assert.equal(view.materialGroups().length,3);
});

test('Repeated staged files merge by content while different files sharing a name survive',async()=>{
 const state={imports:[],stagingPromise:Promise.resolve()};
 const ctx=vm.createContext({state,studioObjectId:()=>crypto.randomUUID(),refreshCreationAttachments(){},window:{},
   api:async()=>({attachments:['one','one','two'].map((contentHash,id)=>({id,contentHash,label:'same.png'}))})});
 const stage=vm.runInContext(src.slice(src.indexOf('async function stageCreationItems('),src.indexOf('function refreshCreationAttachments()'))+';stageCreationItems',ctx);
 await stage([{},{}]);
 assert.deepEqual(state.imports.map(x=>x.contentHash),['one','two']);
});

test('Slow legacy checks show one non-removable chip from first paint until verified',async()=>{
 const sources=['a','b','c'].map(id=>({id,title:'logo.png',images:[0]}));
 const project={sources,selectedSourceIds:sources.map(s=>s.id)};
 const pending=new Map();
 const ctx=vm.createContext({...chineseUI,state:{project,imports:[]},escape:String,refreshCreationAttachments(){},
   window:{mutyRemote:{attachmentHash:id=>new Promise(resolve=>pending.set(id,resolve))}}});
 const view=vm.runInContext(src.slice(src.indexOf('function activeSources()'),src.indexOf('function currentAnalysisPlan()'))+
   src.slice(src.indexOf('function creationAttachments()'),src.indexOf('async function previewSelectedReference'))+
   ';({creationAttachments,checkLegacyAttachments})',ctx);
 const render=()=>parseHTML('<html><body>'+view.creationAttachments()+'</body></html>').document;
 const loading=()=>{
   const doc=render();
   assert.equal(doc.querySelectorAll('.attachment-chip').length,1);
   assert.ok(doc.querySelector('[aria-busy=true]'));
   assert.equal(doc.querySelector('[data-idea-remove]'),null);
 };
 loading();
 const task=view.checkLegacyAttachments();
 for(const id of ['c','a']){pending.get(id)('same');await Promise.resolve();loading();}
 pending.get('b')('same');await task;
 const doc=render();
 assert.equal(doc.querySelectorAll('.attachment-chip').length,1);
 assert.ok(doc.querySelector('[data-idea-remove]'));
 assert.equal(doc.querySelector('[aria-busy]'),null);
});
