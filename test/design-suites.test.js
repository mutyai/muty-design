import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
process.env.CONTENT_STUDIO_HOME=await fs.mkdtemp(path.join(os.tmpdir(),'studio-suites-'));
const {canvasDraft,paginateSuiteSlides,syncCanvasContent,rewriteCanvasSlide}=await import('../server/canvas-draft.js');
const {designSuites}=await import('../server/design-suites.js');
const {canvasObjects}=await import('../server/canvas-document.js');
const {action}=await import('../server/service.js');
after(()=>fs.rm(process.env.CONTENT_STUDIO_HOME,{recursive:true,force:true}));
const bodies=['用一次完整交付，理解团队如何协作。','这是完整的背景解释，保留段落与上下文。'.repeat(8),'明确目标与验收条件。\n识别依赖与责任人。\n建立持续反馈。','旧方式：按个人任务优化，等待其他环节。\n新方式：围绕完整交付协作，及时反馈。','1. 明确交付目标。\n2. 连接协作环节。\n3. 持续检查结果。','长文阅读中的原始解释应完整保留。'.repeat(19),'从目标、协作与反馈三个方面开始行动。'];
const titles=['研发协作实践','为什么需要改变','三个关键点','两种方式对比','实施步骤','详细解释','总结与行动'];
const draft=()=>({title:'研发协作实践',body:'围绕完整交付组织团队。',tags:['研发'],alternatives:[],slides:bodies.map((body,i)=>({kind:i===0?'cover':i===6?'summary':'content',title:titles[i],body,note:'保留来源说明',sourceIds:[],imageSourceId:null}))});

test('停用旧自动套装，新生成使用保留模板，历史画布完整保留',async()=>{
 const original=draft(),next=await canvasDraft({name:'研发协作实践'},original,{automatic:true});assert.equal(next.slides.length,7);assert.ok(next.slides.every(s=>s.canvas.templateId==='magazine'));assert.deepEqual(next.slides.map(s=>s.body),original.slides.map(s=>s.body));
 const {suiteDocument}=await import('../server/design-suites.js');const old=draft();old.slides=old.slides.map((slide,index)=>({...slide,canvas:suiteDocument('suite-notes',{...slide,index,count:7})}));old.slides[1].canvas.objects[0].left=99;assert.deepEqual(await canvasDraft({name:'旧作品',draft:old},old,{automatic:true}),old);
});

test('异常密集的换行自动分页且保留每个字符，超过画布容量不覆盖原稿',()=>{
 const body='一行文字\n'.repeat(25),slide={kind:'content',title:'长列表',body,sourceIds:['source-a'],note:'注',imageSourceId:null};
 const pages=paginateSuiteSlides([slide]);assert.equal(pages.length,2);assert.equal(pages.map(p=>p.body).join(''),body);assert.ok(pages.every(p=>p.sourceIds[0]==='source-a'));
 assert.throws(()=>paginateSuiteSlides(Array.from({length:30},()=>slide)),/画布/);assert.equal(slide.body,body);
});

test('下架的三套不再提供选择或套用，其他模板保留',async()=>{
 const catalog=await action('template_list');assert.equal(catalog.templates.filter(t=>t.origin==='builtin').length,24);assert.ok(catalog.templates.every(t=>!designSuites.some(s=>s.id===t.id)));
 let p=await action('canvas_new',{title:'现有模板'});for(const suite of designSuites)await assert.rejects(action('template_restyle_start',{id:p.id,revision:p.revision,templateId:suite.id}),/不存在/);
});
