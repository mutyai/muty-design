import {prepareFixtureTemplate, savePreparedFixture} from './prepared-template-fixture.js';
import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import sharp from 'sharp';
import path from 'node:path';
import {fakeTemplateAIPlan} from './template-ai-fixtures.js';
process.env.CONTENT_STUDIO_HOME=await fs.mkdtemp(path.join(os.tmpdir(),'studio-template-ai-'));
const {action}=await import('../server/service.js');
const {generateTemplateCandidates,startTemplateAI,readTemplateAI,cancelTemplateAI,stopTemplateAIJobs,aiTemplateEntry}=await import('../server/template-ai.js');
const {loadProject}=await import('../server/store.js');
const {canvasObjects}=await import('../server/canvas-document.js');
after(async()=>{stopTemplateAIJobs();await fs.rm(process.env.CONTENT_STUDIO_HOME,{recursive:true,force:true});});
async function finished(id){for(let i=0;i<1200;i++){const j=await readTemplateAI(id);if(j.status!=='running')return j;await new Promise(r=>setTimeout(r,40));}throw Error('AI fixture did not finish');}

test('AI 输出一个可编辑设计，先预览再接受，并保留最新文案', {timeout:60000},async()=>{
  let p=await action('canvas_new',{title:'家乡有新的故事'});const initial=structuredClone(p.draft),revision=p.revision;let calls=0;
  const job=await startTemplateAI(await loadProject(p.id),{prompt:'黑白杂志风，保留内容',slideIndex:0},{runner:async args=>{assert.equal(args.allowImageGeneration,false);assert.match(args.prompt,/只生成一个/);calls++;return fakeTemplateAIPlan();}});
  const ready=await finished(job.id);assert.equal(ready.status,'completed');assert.equal(calls,1);assert.equal(ready.candidates.length,1);assert.deepEqual((await loadProject(p.id)).draft,initial);assert.equal((await loadProject(p.id)).revision,revision);assert.equal(ready.candidates[0].variants.length,3);assert.ok(ready.candidates[0].variants.every(v=>canvasObjects(v.canvas).some(o=>o.type==='Textbox'&&o.binding==='title')));
  assert.equal(ready.savedTemplates.length,1);assert.ok((await action('template_list',{tab:'mine'})).templates.some(t=>t.id===ready.savedTemplates[0]));
  const personal=await action('template_ai_save',{id:p.id,jobId:job.id});assert.equal(personal.origin,'personal');assert.equal((await action('template_ai_save',{id:p.id,jobId:job.id})).id,personal.id);assert.ok((await action('template_list',{tab:'mine'})).templates.some(t=>t.id===personal.id));
  const next=structuredClone(p.draft);next.slides[0].body='生成期间修改的最新正文。';next.slides[0].canvas.objects.find(o=>o.binding==='body').text=next.slides[0].body;p=await action('edit',{id:p.id,revision:p.revision,draft:next});
  const entry=await aiTemplateEntry('ai-'+job.id+'-0',p.id);
  const preview=await prepareFixtureTemplate(p.id,{templateId:entry.id,slideIndex:0},entry);assert.equal(preview.draft.slides[0].body,next.slides[0].body);assert.deepEqual((await loadProject(p.id)).draft,next);
  p=await savePreparedFixture(p.id,preview);assert.equal(p.draft.slides[0].body,next.slides[0].body);assert.match(p.draft.slides[0].canvas.templateId,/^ai-/);assert.equal(p.draft.slides[0].canvas.designPrompt,'黑白杂志风，保留内容');
  const saved=await action('template_save',{id:p.id,revision:p.revision,name:'家乡 AI 模板'});assert.equal(saved.origin,'personal');
  const other=await action('canvas_new',{title:'另一个项目'});await assert.rejects(aiTemplateEntry('ai-'+job.id+'-0',other.id),/不属于/);
});

test('重叠候选自动修复一次；失败和停止不修改稿件', {timeout:60000},async()=>{
  const p=await action('canvas_new',{title:'保持原稿'}),project=await loadProject(p.id);let count=0;
  const generated=await generateTemplateCandidates(project,'原创设计',undefined,{runner:async()=>{const plan=fakeTemplateAIPlan();count++;if(count===1)plan.candidates[0].variants[0].objects.find(o=>o.binding==='body').top=300;return plan;}});assert.equal(generated.length,1);assert.equal(count,2);
  const failed=await startTemplateAI(project,{prompt:'无效模型输出'},{runner:async()=>{throw Error('模型服务暂不可用');}});assert.equal((await finished(failed.id)).status,'failed');assert.deepEqual((await loadProject(p.id)).draft,p.draft);
  const cancel=await startTemplateAI(project,{prompt:'等待停止'},{runner:async({signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('cancelled')),{once:true}))});await cancelTemplateAI(cancel.id);assert.equal((await readTemplateAI(cancel.id)).status,'cancelled');assert.deepEqual((await loadProject(p.id)).draft,p.draft);
});

test('家乡提示只生成视觉背景，保留SQL文案；整篇匹配页型、资产可落地、可撤销', {timeout:60000},async()=>{
  let p=await action('canvas_new',{title:'SQL 能跑，答案却错了？'});const draft=structuredClone(p.draft);
  draft.slides[0].body='先查业务口径，再检查查询逻辑。';draft.slides[0].canvas.objects.find(o=>o.binding==='body').text=draft.slides[0].body;
  draft.slides=[draft.slides[0],{...structuredClone(draft.slides[0]),kind:'content',title:'检查语义边界'},{...structuredClone(draft.slides[0]),kind:'summary',title:'把口径写清楚'}];
  p=await action('edit',{id:p.id,revision:p.revision,draft});const original=structuredClone(p.draft);let imageCalls=0;
  const bytes=await sharp({create:{width:108,height:144,channels:3,background:'#aaccbb'}}).png().toBuffer();
  const job=await startTemplateAI(await loadProject(p.id),{prompt:'我的家乡'},{runner:async args=>{assert.match(args.prompt,/不是改写/);return fakeTemplateAIPlan({imageMode:'scene'});},imageGenerator:async(project,args)=>{imageCalls++;assert.match(args.prompt,/我的家乡/);assert.match(args.prompt,/乡间小路/);assert.equal(args.backgroundOnly,true);assert.equal(args.generateImage,true);assert.deepEqual(project.sources,[]);assert.equal(project.draft.slides[0].title,'');assert.equal(project.draft.slides[0].canvas,undefined);return {image:{data:bytes.toString('base64'),provenance:{provider:'test-fixture'}}};}});
  const ready=await finished(job.id);assert.equal(ready.status,'completed',ready.message);assert.equal(ready.candidates.length,1);assert.equal(imageCalls,1);
  assert.ok(ready.candidates[0].variants.every(v=>v.canvas.objects[0].type==='Image'));
  const aiEntry=await aiTemplateEntry('ai-'+job.id+'-0',p.id);
  const preview=await prepareFixtureTemplate(p.id,{templateId:aiEntry.id,scope:'deck'},aiEntry);assert.equal(preview.warnings.filter(w=>w.severity==='error').length,0);assert.deepEqual(preview.draft.slides.map(s=>[s.title,s.body,s.sourceIds]),original.slides.map(s=>[s.title,s.body,s.sourceIds]));assert.deepEqual(preview.pages.map(p=>p.variantId),['cover','content','summary']);assert.ok(Object.keys(preview.pages[0].assets).length);assert.deepEqual((await loadProject(p.id)).draft,original);
  p=await savePreparedFixture(p.id,preview);assert.deepEqual(p.draft.slides.map(s=>[s.title,s.body,s.sourceIds]),original.slides.map(s=>[s.title,s.body,s.sourceIds]));assert.equal(p.designAssets.length,1);for(const field of ['title','body','tags'])assert.deepEqual(p.draft[field],original[field]);
  const saved=await action('template_save',{id:p.id,revision:p.revision,name:'家乡视觉模板',scope:'deck'});const {readTemplate}=await import('../server/template-library.js');const entry=await readTemplate(saved.id);assert.ok(entry.variants.every(v=>!v.slots.some(s=>s.field==='image')),'主题背景保存为固定设计资产，复用时不被原帖配图替换');
  p=await action('undo_edit',{id:p.id,revision:p.revision});assert.deepEqual(p.draft,original);
  const failed=await startTemplateAI(await loadProject(p.id),{prompt:'乡村背景'},{runner:async()=>fakeTemplateAIPlan({imageMode:'scene'}),imageGenerator:async()=>{throw Error('背景生成失败');}});assert.equal((await finished(failed.id)).status,'failed');assert.deepEqual((await loadProject(p.id)).draft,original);
});

test('参考图片实际传入布局和背景生成，拒绝伪图片，原稿不修改',{timeout:60000},async()=>{
 const p=await action('canvas_new',{title:'参考图保持文案'}),project=await loadProject(p.id);const bytes=await sharp({create:{width:64,height:80,channels:3,background:'#aabbcc'}}).png().toBuffer();let layout=false,background=false;
 await assert.rejects(startTemplateAI(project,{prompt:'参考',referenceImages:[{data:Buffer.from('fake').toString('base64')}]}));
 const job=await startTemplateAI(project,{prompt:'参考图风格',referenceImages:[{data:bytes.toString('base64')}]},{runner:async args=>{layout=true;assert.equal(args.images.length,1);assert.ok(Buffer.isBuffer(args.images[0]));return fakeTemplateAIPlan();},imageGenerator:async(_p,_a,_s,options)=>{background=true;assert.equal(options.referenceImages.length,1);return {image:{data:bytes.toString('base64')}};}});
 const result=await finished(job.id);assert.equal(result.status,'completed',result.message);assert.ok(layout&&background);assert.deepEqual((await loadProject(p.id)).draft,project.draft);
});
test('参考文本文件参与模板要求分析，拒绝超限及不支持文件',{timeout:60000},async()=>{
 const p=await action('canvas_new',{title:'保留原帖'}),project=await loadProject(p.id);let seen=false;
 const job=await startTemplateAI(project,{prompt:'参考附件设计要求',referenceFiles:[{name:'design.md',data:Buffer.from('暖黄色调，手绘风格，正文大面积留白。').toString('base64')}]},{runner:async args=>{seen=true;assert.match(args.prompt,/暖黄色调/);return fakeTemplateAIPlan();}});const ready=await finished(job.id);assert.equal(ready.status,'completed',ready.message);assert.ok(seen);assert.deepEqual((await loadProject(p.id)).draft,project.draft);
 await assert.rejects(startTemplateAI(project,{prompt:'test',referenceFiles:[{name:'test.exe',data:'YQ=='}]}),/暂不支持/);
 await assert.rejects(startTemplateAI(project,{prompt:'test',referenceFiles:[{name:'test.txt',data:'a'.repeat(28*1024*1024+1)}]}),/20 MB/);
});
