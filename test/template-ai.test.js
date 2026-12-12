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

test('AI creates one editable template and applying its preview keeps the latest copy', {timeout:60000},async()=>{
  let p=await action('canvas_new',{title:'Stories from home'});const initial=structuredClone(p.draft),revision=p.revision;let calls=0;
  const job=await startTemplateAI(await loadProject(p.id),{prompt:'Black and white magazine style. Keep the copy.',slideIndex:0},{runner:async args=>{assert.equal(args.allowImageGeneration,false);assert.match(args.prompt,/one coherent editable template suite/);calls++;return fakeTemplateAIPlan();}});
  const ready=await finished(job.id);assert.equal(ready.status,'completed');assert.equal(calls,1);assert.equal(ready.candidates.length,1);assert.deepEqual((await loadProject(p.id)).draft,initial);assert.equal((await loadProject(p.id)).revision,revision);assert.equal(ready.candidates[0].variants.length,3);assert.ok(ready.candidates[0].variants.every(v=>canvasObjects(v.canvas).some(o=>o.type==='Textbox'&&o.binding==='title')));
  assert.equal(ready.savedTemplates.length,1);assert.ok((await action('template_list',{tab:'mine'})).templates.some(t=>t.id===ready.savedTemplates[0]));
  const personal=await action('template_ai_save',{id:p.id,jobId:job.id});assert.equal(personal.origin,'personal');assert.equal((await action('template_ai_save',{id:p.id,jobId:job.id})).id,personal.id);assert.ok((await action('template_list',{tab:'mine'})).templates.some(t=>t.id===personal.id));
  const next=structuredClone(p.draft);next.slides[0].body='Copy edited while the template was generating.';next.slides[0].canvas.objects.find(o=>o.binding==='body').text=next.slides[0].body;p=await action('edit',{id:p.id,revision:p.revision,draft:next});
  const entry=await aiTemplateEntry('ai-'+job.id+'-0',p.id);
  const preview=await prepareFixtureTemplate(p.id,{templateId:entry.id,slideIndex:0},entry);assert.equal(preview.draft.slides[0].body,next.slides[0].body);assert.deepEqual((await loadProject(p.id)).draft,next);
  p=await savePreparedFixture(p.id,preview);assert.equal(p.draft.slides[0].body,next.slides[0].body);assert.match(p.draft.slides[0].canvas.templateId,/^ai-/);assert.equal(p.draft.slides[0].canvas.designPrompt,'Black and white magazine style. Keep the copy.');
  const saved=await action('template_save',{id:p.id,revision:p.revision,name:'Hometown AI template'});assert.equal(saved.origin,'personal');
  const other=await action('canvas_new',{title:'Different design'});await assert.rejects(aiTemplateEntry('ai-'+job.id+'-0',other.id),{message:"template_candidate_wrong_project"});
});

test('An overlapping layout is repaired once and failure or cancellation preserves the draft', {timeout:60000},async()=>{
  const p=await action('canvas_new',{title:'Keep the original'}),project=await loadProject(p.id);let count=0;
  const generated=await generateTemplateCandidates(project,'Original design',undefined,{runner:async()=>{const plan=fakeTemplateAIPlan();count++;if(count===1)plan.candidates[0].variants[0].objects.find(o=>o.binding==='body').top=300;return plan;}});assert.equal(generated.length,1);assert.equal(count,2);
  const failed=await startTemplateAI(project,{prompt:'Invalid model output'},{runner:async()=>{throw Error('The model service is unavailable');}});assert.equal((await finished(failed.id)).status,'failed');assert.deepEqual((await loadProject(p.id)).draft,p.draft);
  const cancel=await startTemplateAI(project,{prompt:'Wait for cancellation'},{runner:async({signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('cancelled')),{once:true}))});await cancelTemplateAI(cancel.id);assert.equal((await readTemplateAI(cancel.id)).status,'cancelled');assert.deepEqual((await loadProject(p.id)).draft,p.draft);
});

test('A hometown visual brief preserves SQL copy and produces reusable, undoable artwork', {timeout:60000},async()=>{
  let p=await action('canvas_new',{title:'SQL runs, but is the answer right?'});const draft=structuredClone(p.draft);
  draft.slides[0].body='Check the metric definition before reviewing the query.';draft.slides[0].canvas.objects.find(o=>o.binding==='body').text=draft.slides[0].body;
  draft.slides=[draft.slides[0],{...structuredClone(draft.slides[0]),kind:'content',title:'Check semantic boundaries'},{...structuredClone(draft.slides[0]),kind:'summary',title:'Document metric definitions'}];
  p=await action('edit',{id:p.id,revision:p.revision,draft});const original=structuredClone(p.draft);let imageCalls=0;
  const bytes=await sharp({create:{width:108,height:144,channels:3,background:'#aaccbb'}}).png().toBuffer();
  const job=await startTemplateAI(await loadProject(p.id),{prompt:'My hometown'},{runner:async args=>{assert.match(args.prompt,/preserve the post[’]s topic and copy/);return fakeTemplateAIPlan({imageMode:'scene'});},imageGenerator:async(project,args)=>{imageCalls++;assert.match(args.prompt,/My hometown/);assert.match(args.prompt,/rural landscape with a path/);assert.equal(args.backgroundOnly,true);assert.equal(args.generateImage,true);assert.deepEqual(project.sources,[]);assert.equal(project.draft.slides[0].title,'');assert.equal(project.draft.slides[0].canvas,undefined);return {image:{data:bytes.toString('base64'),provenance:{provider:'test-fixture'}}};}});
  const ready=await finished(job.id);assert.equal(ready.status,'completed',ready.message);assert.equal(ready.candidates.length,1);assert.equal(imageCalls,1);
  assert.ok(ready.candidates[0].variants.every(v=>v.canvas.objects[0].type==='Image'));
  const aiEntry=await aiTemplateEntry('ai-'+job.id+'-0',p.id);
  const preview=await prepareFixtureTemplate(p.id,{templateId:aiEntry.id,scope:'deck'},aiEntry);assert.equal(preview.warnings.filter(w=>w.severity==='error').length,0);assert.deepEqual(preview.draft.slides.map(s=>[s.title,s.body,s.sourceIds]),original.slides.map(s=>[s.title,s.body,s.sourceIds]));assert.deepEqual(preview.pages.map(p=>p.variantId),['cover','content','summary']);assert.ok(Object.keys(preview.pages[0].assets).length);assert.deepEqual((await loadProject(p.id)).draft,original);
  p=await savePreparedFixture(p.id,preview);assert.deepEqual(p.draft.slides.map(s=>[s.title,s.body,s.sourceIds]),original.slides.map(s=>[s.title,s.body,s.sourceIds]));assert.equal(p.designAssets.length,1);for(const field of ['title','body','tags'])assert.deepEqual(p.draft[field],original[field]);
  const saved=await action('template_save',{id:p.id,revision:p.revision,name:'Hometown visual template',scope:'deck'});const {readTemplate}=await import('../server/template-library.js');const entry=await readTemplate(saved.id);assert.ok(entry.variants.every(v=>!v.slots.some(s=>s.field==='image')),'The background is a permanent design asset and survives reuse');
  p=await action('undo_edit',{id:p.id,revision:p.revision});assert.deepEqual(p.draft,original);
  const failed=await startTemplateAI(await loadProject(p.id),{prompt:'Rural background'},{runner:async()=>fakeTemplateAIPlan({imageMode:'scene'}),imageGenerator:async()=>{throw Error('Background generation failed');}});assert.equal((await finished(failed.id)).status,'failed');assert.deepEqual((await loadProject(p.id)).draft,original);
});

test('Reference images reach layout and background generation and invalid images are rejected',{timeout:60000},async()=>{
 const p=await action('canvas_new',{title:'Keep copy with an image reference'}),project=await loadProject(p.id);const bytes=await sharp({create:{width:64,height:80,channels:3,background:'#aabbcc'}}).png().toBuffer();let layout=false,background=false;
 await assert.rejects(startTemplateAI(project,{prompt:'Use a reference',referenceImages:[{data:Buffer.from('fake').toString('base64')}]}));
 const job=await startTemplateAI(project,{prompt:'Use the reference image style',referenceImages:[{data:bytes.toString('base64')}]},{runner:async args=>{layout=true;assert.equal(args.images.length,1);assert.ok(Buffer.isBuffer(args.images[0]));return fakeTemplateAIPlan();},imageGenerator:async(_p,_a,_s,options)=>{background=true;assert.equal(options.referenceImages.length,1);return {image:{data:bytes.toString('base64')}};}});
 const result=await finished(job.id);assert.equal(result.status,'completed',result.message);assert.ok(layout&&background);assert.deepEqual((await loadProject(p.id)).draft,project.draft);
});
test('Reference text informs the template and invalid reference files are rejected',{timeout:60000},async()=>{
 const p=await action('canvas_new',{title:'Keep the original post'}),project=await loadProject(p.id);let seen=false;
 const job=await startTemplateAI(project,{prompt:'Follow the attached design brief',referenceFiles:[{name:'design.md',data:Buffer.from('Warm yellow tones, hand-drawn details, and room for the body.').toString('base64')}]},{runner:async args=>{seen=true;assert.match(args.prompt,/Warm yellow tones/);return fakeTemplateAIPlan();}});const ready=await finished(job.id);assert.equal(ready.status,'completed',ready.message);assert.ok(seen);assert.deepEqual((await loadProject(p.id)).draft,project.draft);
 await assert.rejects(startTemplateAI(project,{prompt:'test',referenceFiles:[{name:'test.exe',data:'YQ=='}]}),{message:"unsupported_template_reference_file"});
 await assert.rejects(startTemplateAI(project,{prompt:'test',referenceFiles:[{name:'test.txt',data:'a'.repeat(28*1024*1024+1)}]}),{message:"template_reference_file_size_limit"});
});
