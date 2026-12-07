import { chineseUI } from './ui-localization-fixture.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
const context=vm.createContext({...chineseUI,document:{addEventListener(){}},structuredClone,setTimeout:()=>0,clearTimeout:()=>{},crypto});
const Studio=vm.runInContext(await fs.readFile('web/canvas-editor.js','utf8')+'\nCanvasStudio',context);
const Library=vm.runInContext(await fs.readFile('web/template-library.js','utf8')+'\nCanvasTemplateLibrary',context);
const Shortcuts=vm.runInContext(await fs.readFile('web/canvas-shortcuts.js','utf8')+'\nCanvasShortcuts',context);
async function editor(trial=false){
 const e=Object.create(Studio.prototype),original={objects:[{id:'original',text:'原设计'}]},pristine={objects:[{id:'heading',text:'模板标题'},{id:'picture',type:'Image'}]};let scene=structuredClone(original),selected=[];
 Object.assign(e,{project:{draft:{slides:[{canvas:structuredClone(original)}]}},index:0,pastedImages:new Map(),history:[],future:[],generation:0,dirty:false,closed:false,loading:false,tools:{walk:()=>scene.objects},runtime:{layoutProtected:o=>!!o.locked,serialize:()=>structuredClone(scene)},canvas:{getActiveObjects:()=>selected,discardActiveObject(){},remove(...objects){scene.objects=scene.objects.filter(o=>!objects.includes(o));},requestRenderAll(){}},el:()=>({}),lockedJob:()=>false,historyButtons(){},layers(){},pageStrip(){},inspector(){},savedHistory:async()=>{},loadPage:async()=>{await Promise.resolve();scene=structuredClone(e.project.draft.slides[e.index].canvas);}});
 e.history=[e.snapshot()];
 if(trial){const l=Object.create(Library.prototype);l.e=e;await l.adopt({...e.project,draft:{slides:[{canvas:pristine}]}});e.templateLibrary=l;}
 return {e,scene:()=>scene,ids:()=>scene.objects.map(o=>o.id),select:id=>{selected=scene.objects.filter(o=>o.id===id);}};
}
test('套用模板后的首次删除可撤销到完整模板；按钮撤销恢复元素，重做再删除',async()=>{
 const {e,ids,select}=await editor(true);select('picture');e.remove();assert.deepEqual(ids(),['heading']);await e.undo();assert.deepEqual(ids(),['heading','picture']);await e.redo();assert.deepEqual(ids(),['heading']);await e.undo();await e.undo();assert.deepEqual(ids(),['original']);
});
test('连续撤销串行执行，删除前后均有快照，保存检查点不吞掉删除历史',async()=>{
 const {e,ids,select}=await editor(true);select('picture');e.remove();await Promise.resolve();e.checkpoint();select('heading');e.remove();await Promise.all([e.undo(),e.undo()]);assert.deepEqual(ids(),['heading','picture']);await Promise.all([e.redo(),e.redo()]);assert.deepEqual(ids(),[]);
});
test('Command Z 和 Ctrl Z 使用同一编辑器撤销路径',async()=>{
 for(const modifier of ['metaKey','ctrlKey']){
  const {e,ids,select}=await editor(true);select('picture');e.remove();e.dialog={querySelector:()=>null};e.el=()=>({contains:()=>false});
  const shortcuts=Object.create(Shortcuts.prototype);Object.assign(shortcuts,{e,canvas:{getActiveObject:()=>null},pending:Promise.resolve(),scoped:()=>true,input:()=>false,busy:()=>false,finishNudge(){}});
  const event={key:'z',[modifier]:true,target:{closest:()=>null},preventDefault(){this.prevented=true},stopPropagation(){}};
  shortcuts.key(event);await shortcuts.pending;assert.equal(event.prevented,true);assert.deepEqual(ids(),['heading','picture']);
 }
});
test('渲染恢复引入规范化字段时，不生成吞掉下一次撤销的空步骤',async()=>{
 const {e,ids,select}=await editor(true),load=e.loadPage;e.loadPage=async()=>{await load();for(const o of e.project.draft.slides[0].canvas.objects)o.normalized=true;await load();};
 select('picture');e.remove();await e.undo();assert.deepEqual(ids(),['heading','picture']);await e.undo();assert.deepEqual(ids(),['original']);
});
test('撤销正在恢复画布时，下一次键盘撤销仍会排队执行',async()=>{
 const {e,ids,select}=await editor(true),load=e.loadPage;let release,begin,once=true;const gate=new Promise(r=>{release=r}),started=new Promise(r=>{begin=r});
 e.loadPage=async()=>{if(once){once=false;e.loading=true;begin();await gate;e.loading=false;}await load();};
 select('picture');e.remove();const first=e.undo();await started;e.dialog={querySelector:()=>null};e.el=()=>({contains:()=>false});
 const shortcuts=Object.create(Shortcuts.prototype);Object.assign(shortcuts,{e,canvas:{getActiveObject:()=>null},pending:Promise.resolve(),scoped:()=>true,input:()=>false,busy:()=>e.loading,finishNudge(){}});
 const event={key:'z',ctrlKey:true,target:{closest:()=>null},preventDefault(){this.prevented=true},stopPropagation(){}};shortcuts.key(event);assert.equal(event.prevented,true);release();await first;await shortcuts.pending;assert.deepEqual(ids(),['original']);
});
test('删掉编组内最后一个元素后，撤销恢复完整编组与子元素',async()=>{
 context.fabric={ActiveSelection:class{}};const Tools=vm.runInContext(await fs.readFile('web/canvas-tools.js','utf8')+'\nCanvasTools',context),{e,scene,ids}=await editor();
 e.project.draft.slides[0].canvas.objects=[{id:'group',type:'Group',objects:[{id:'child',text:'组内文字'}]}];await e.loadPage();e.history=[e.snapshot()];
 const group=scene().objects[0],child=group.objects[0];Object.defineProperties(group,{remove:{value:o=>{group.objects=group.objects.filter(x=>x!==o)}},size:{value:()=>group.objects.length}});Object.defineProperty(child,'group',{value:group});
 const tools=Object.create(Tools.prototype);Object.defineProperties(tools,{objects:{get:()=>[child]},active:{get:()=>child}});Object.assign(tools,{e,entered:group,leaveGroup(){this.entered=null;}});e.tools=tools;
 tools.remove();assert.deepEqual(ids(),[]);await e.undo();assert.deepEqual(ids(),['group']);assert.equal(scene().objects[0].objects[0].text,'组内文字');
});
test('切到第二页修改元素，撤销和重做都停留第二页',async()=>{
 const {e,scene}=await editor();e.project.draft.slides.push({canvas:{objects:[{id:'second',text:'第二页原文'}]}});e.history=[e.snapshot()];await e.page(1);scene().objects[0].text='第二页修改';e.changed();await e.undo();assert.equal(e.index,1);assert.equal(scene().objects[0].text,'第二页原文');await e.redo();assert.equal(e.index,1);assert.equal(scene().objects[0].text,'第二页修改');
});
