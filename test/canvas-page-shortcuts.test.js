import { chineseUI } from './ui-localization-fixture.js';
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import vm from 'node:vm';
const context=vm.createContext({...chineseUI,MAX_CANVAS_PAGES:30,structuredClone,crypto,setTimeout:()=>0,clearTimeout(){},document:{body:{},activeElement:null}});
const Studio=vm.runInContext(await fs.readFile('web/canvas-editor.js','utf8')+'\nCanvasStudio',context),Shortcuts=vm.runInContext(await fs.readFile('web/canvas-shortcuts.js','utf8')+'\nCanvasShortcuts',context);
function setup(){
 const e=Object.create(Studio.prototype),target={closest:()=>null},canvasTarget={closest:()=>null},strip={contains:t=>t===target,querySelector:()=>({focus(){},scrollIntoView(){}})},input={closest:()=>({})};let scene,selected=false;
 Object.assign(e,{runtime:{serialize:(_canvas,doc)=>structuredClone(doc)},project:{draft:{slides:['A','B','C'].map(title=>({title,body:'',note:'',canvas:{objects:[]}}))}},index:2,history:[],future:[],generation:0,closed:false,loading:false,el:key=>key==='page-strip'?strip:{},dialog:{querySelector:()=>null},error(error){throw error;},lockedJob:()=>false,historyButtons(){},layers(){},inspector(){},pageStrip(){},capture(){},loadPage:async()=>{scene=e.project.draft.slides[e.index].title;},savedHistory:async()=>{}});e.history=[e.snapshot()];
 const shortcuts=Object.create(Shortcuts.prototype);Object.assign(shortcuts,{e,canvas:{getActiveObject:()=>selected?{}:null},tools:{remove(){throw Error('不应删除画布元素')}},pending:Promise.resolve(),scoped:()=>true,input:t=>t===input,busy:()=>false,finishNudge(){}});
 const press=async(key,options={})=>{const event={key,target,...options,preventDefault(){this.prevented=true},stopPropagation(){}};shortcuts.key(event);await shortcuts.pending;return event;};
 return {e,shortcuts,press,target,canvasTarget,input,setSelected:()=>{selected=true;}};
}
test('底部删除末页，Command/Ctrl Z 恢复原页面并选中，重做再次删除',async()=>{
 for(const modifier of ['metaKey','ctrlKey']){const {e,press,setSelected}=setup();setSelected();await press('Backspace');assert.deepEqual(Array.from(e.project.draft.slides,s=>s.title),['A','B']);await press('z',{[modifier]:true});assert.deepEqual(Array.from(e.project.draft.slides,s=>s.title),['A','B','C']);assert.equal(e.index,2);await press('z',{[modifier]:true,shiftKey:true});assert.deepEqual(Array.from(e.project.draft.slides,s=>s.title),['A','B']);}
});
test('重复 Delete 不连删，最后一页不可删除，输入框不删页，悬停不删页',async()=>{
 const {e,press,shortcuts,canvasTarget,input}=setup();await press('Delete',{repeat:true});assert.equal(e.project.draft.slides.length,3);await press('Delete',{target:input});assert.equal(e.project.draft.slides.length,3);shortcuts.pageStripHovered=true;await press('Delete',{target:canvasTarget});assert.equal(e.project.draft.slides.length,3);await press('Delete');await press('Delete');await press('Delete');assert.equal(e.project.draft.slides.length,1);
});
test('页面复制、新建、首末页跳转和页面顺序快捷键均可撤销',async()=>{
 const {e,press}=setup();await press('d',{ctrlKey:true});assert.equal(e.project.draft.slides.length,4);await press('z',{ctrlKey:true});assert.equal(e.project.draft.slides.length,3);await press('Enter',{metaKey:true});assert.equal(e.project.draft.slides.length,4);assert.equal(e.project.draft.slides[3].title,'新的一页');await press('z',{metaKey:true});await press('Home');assert.equal(e.index,0);await press('End');assert.equal(e.index,2);await press('ArrowLeft',{altKey:true,shiftKey:true});assert.deepEqual(Array.from(e.project.draft.slides,s=>s.title),['A','C','B']);await press('z',{ctrlKey:true});assert.deepEqual(Array.from(e.project.draft.slides,s=>s.title),['A','B','C']);
});
test('Cmd/Ctrl C 与复制当前页相同；系统复制菜单也复制整页',async()=>{
 for(const modifier of ['metaKey','ctrlKey']){const {e,press}=setup();await press('c',{[modifier]:true});assert.equal(e.project.draft.slides.length,4);assert.equal(e.project.draft.slides[3].title,'C');await press('z',{[modifier]:true});assert.equal(e.project.draft.slides.length,3);}
 const {e,shortcuts,target}=setup();const event={type:'copy',target,preventDefault(){this.prevented=true;},stopPropagation(){}};shortcuts.clipboard(event);await shortcuts.pending;assert.equal(event.prevented,true);assert.equal(e.project.draft.slides.length,4);
});
