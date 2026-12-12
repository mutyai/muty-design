import test,{after} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';
process.env.CONTENT_STUDIO_HOME=await fs.mkdtemp(path.join(os.tmpdir(),'creation-workflow-'));
const {action}=await import('../server/service.js');const {createIdeaDraft,planOutline}=await import('../server/outline-design.js');const {generate}=await import('../server/generation.js');
after(()=>fs.rm(process.env.CONTENT_STUDIO_HOME,{recursive:true,force:true}));
const draft=n=>({title:'整理一个想法',alternatives:[],body:'从主题开始，再整理表达。',tags:['图文创作'],slides:Array.from({length:n},(_,i)=>({kind:i?'content':'cover',title:'想法'+i,body:'保留一个重点。',note:'',sourceIds:[],imageSourceId:null}))});
test('自由创作无需资料，保存想法与页数，拒绝无效设置，不覆盖原作品',async()=>{
 const p=await action('creation_new');assert.equal(p.draft,null);assert.equal(p.sources.length,0);
 const saved=await action('creation_save',{id:p.id,revision:p.revision,prompt:'整理想法',pageCount:2});assert.equal(saved.creation.pageCount,2);assert.equal(saved.topic,'整理想法');assert.equal(saved.draft,null);
 await assert.rejects(action('creation_save',{id:p.id,revision:saved.revision,prompt:'',pageCount:2}),/请输入/);await assert.rejects(action('creation_save',{id:p.id,revision:saved.revision,prompt:'想法',pageCount:20}),/1至15/);
 let schema;const result=await createIdeaDraft(saved,undefined,{runner:async args=>{if(args.stage==='material-intent')return {mode:'comprehensive',queries:[],targetCount:24};schema=args.schema;return draft(2);}});assert.equal(schema.properties.slides.minItems,2);assert.equal(result.slides.length,2);
 const o=await planOutline(saved,result,undefined,{runner:async()=>({pages:[0,1].map(()=>({expression:'flow',visual:'三步结构'}))})});assert.equal(o.method,'ai');assert.equal(o.style,'整理想法');
});
test('附带资料创作保持来源约束，并按请求的两页生成',async()=>{
 let schema;const p={id:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',topic:'资料主题',brief:'',creation:{pageCount:2},sources:[{id:'s1',title:'来源',content:'只使用这份原文。',images:[],origin:{},kind:'text'}],selectedSourceIds:['s1']};
 const result=await generate(p,'draft',undefined,{runner:async args=>{if(args.stage==='material-intent')return {mode:'comprehensive',queries:[],targetCount:24};schema=args.schema;const d=draft(2);d.slides[1].sourceIds=['s1'];return d;}});assert.equal(schema.properties.slides.minItems,2);assert.equal(result.slides.length,2);assert.deepEqual(result.slides[1].sourceIds,['s1']);
});
test('15页在自由创作和资料创作两条路径都受支持，16页被拒绝',async()=>{
 const p=await action('creation_new');const saved=await action('creation_save',{id:p.id,revision:p.revision,prompt:'十五页逐页讲解',pageCount:15});
 assert.equal((await createIdeaDraft(saved,undefined,{runner:async()=>draft(15)})).slides.length,15);
 await assert.rejects(action('creation_save',{id:p.id,revision:saved.revision,prompt:'越界',pageCount:16}),/1至15/);
 const sourced={...saved,sources:[{id:'s1',title:'原文',content:'只使用原文。',images:[],origin:{},kind:'text'}],selectedSourceIds:['s1']};
 assert.equal((await generate(sourced,'draft',undefined,{runner:async r=>r.stage==='material-intent'?{mode:'comprehensive',queries:[],targetCount:24}:draft(15)})).slides.length,15);
});
test('添加附件仅保存原文件，不提取PDF页面，保存后可恢复且不写入sources',async()=>{
 const pdf=path.join(process.env.CONTENT_STUDIO_HOME,'参考资料.pdf');await fs.writeFile(pdf,'not a valid pdf; staging must not parse this');
 const staged=await action('attachment_stage',{paths:[pdf]});assert.equal(staged.attachments.length,1);assert.equal(staged.attachments[0].label,'参考资料.pdf');assert.equal(await fs.readFile(staged.attachments[0].path,'utf8'),'not a valid pdf; staging must not parse this');
 const p=await action('creation_new');const saved=await action('creation_save',{id:p.id,revision:p.revision,prompt:'',attachments:[staged.attachments[0].id],pageCount:3});assert.equal(saved.sources.length,0);assert.equal(saved.warnings.length,0);assert.equal(saved.creation.attachments.length,1);
 await assert.rejects(action('creation_save',{id:p.id,revision:saved.revision,prompt:'测试',attachments:['../secret']}),/标识/);
});
test('纯想法的大纲与配图建议合并为一次模型调用',async()=>{const {createIdeaOutline}=await import('../server/outline-design.js');const p=await action('creation_new');p.creation={prompt:'两页简洁图文',pageCount:2};let calls=0;const outline=await createIdeaOutline(p,undefined,{runner:async()=>{calls++;return {draft:draft(2),pages:[{expression:'editorial',visual:'大标题'},{expression:'list',visual:'清单'}]};}});assert.equal(calls,1);assert.equal(outline.pages.length,2);assert.equal(outline.method,'ai');});
test('少量参考资料的大纲一次完成文案和配图规划，来源仍严格校验',async()=>{
 const {createReferencedOutline}=await import('../server/outline-design.js');const p=await action('creation_new');p.creation={prompt:'参考这份原文做两页',pageCount:2};p.sources=[{id:'s1',title:'原文',content:'只使用这份原文。',images:[]}];p.selectedSourceIds=['s1'];let calls=0;
 const o=await createReferencedOutline(p,undefined,{runner:async args=>{calls++;assert.equal(args.reasoningEffort,'low');assert.match(args.prompt,/只使用这份原文/);const d=draft(2);d.slides[1].sourceIds=['s1'];return {draft:d,pages:[0,1].map(()=>({expression:'list',visual:'清单'}))};}});assert.equal(calls,1);assert.deepEqual(o.draft.slides[1].sourceIds,['s1']);
});
test('首页选模板后添加资料，保存的大纲和最终画布沿用同一模板',async()=>{
 const {createReferencedOutline,renderOutline}=await import('../server/outline-design.js');
 const {canReadSourcesDirectly,canQuickDesign}=await import('../server/quick-design.js');
 const project=await action('creation_new');
 const settings={id:project.id,prompt:'根据资料整理两页笔记',pageCount:2};
 const chosen=await action('creation_save',{...settings,templateId:'knowledge',revision:project.revision});
 const file=path.join(process.env.CONTENT_STUDIO_HOME,'笔记.txt');
 await fs.writeFile(file,'先读题，再标出关键词。');
 const attached=await action('add_sources',{id:project.id,revision:chosen.revision,paths:[file]});
 const saved=await action('creation_save',{...settings,revision:attached.revision});
 assert.equal(saved.creation.templateId,'knowledge');
 assert.ok(saved.selectedSourceIds.length);
 assert.ok(canReadSourcesDirectly(saved));
 assert.equal(canQuickDesign(saved),false);
 const content=draft(2);
 content.slides[1].sourceIds=[saved.selectedSourceIds[0]];
 const pages=[0,1].map(()=>({expression:'list',visual:'笔记清单'}));
 const outline=await createReferencedOutline(saved,undefined,{runner:async()=>({draft:content,pages})});
 const planned=await planOutline(saved,content,undefined,{runner:async()=>({pages})});
 for(const result of [outline,planned]){
  assert.equal(result.method,'template');
  assert.equal(result.templateId,'knowledge');
  assert.deepEqual(result.draft.slides[1].sourceIds,content.slides[1].sourceIds);
 }
 const edited=await action('outline_save',{id:saved.id,revision:saved.revision,outline});
 const design=await renderOutline(edited);
 assert.deepEqual(design.pages.map(page=>page.canvas.templateId),['knowledge','knowledge']);
 const cleared=await action('creation_save',{...settings,revision:edited.revision,templateId:''});
 assert.equal(cleared.creation.templateId,'');
});

test('首页正文指定页数优先，自动大纲按内容决定页数',async()=>{
 const {createIdeaOutline}=await import('../server/outline-design.js');
 const p=await action('creation_new');
 const fixed=await action('creation_save',{id:p.id,revision:p.revision,prompt:'做五页上海攻略，第 1 页是封面',pageCountPreference:3});
 assert.equal(fixed.creation.pageCountPreference,3);
 assert.equal(fixed.creation.pageCount,5);
 const automatic=await action('creation_save',{id:p.id,revision:fixed.revision,prompt:'上海五天怎么玩？',pageCountPreference:null});
 assert.equal(automatic.creation.pageCount,null);
 const pages=[0,1].map(()=>({expression:'list',visual:'行程清单'}));
 const result=await createIdeaOutline(automatic,undefined,{runner:async({prompt,schema})=>{
  assert.match(prompt,/based on the topic, amount of material, and reading flow/);
  assert.equal(schema.properties.pages.minItems,1);
  assert.equal(schema.properties.pages.maxItems,15);
  return {draft:draft(2),pages};
 }});
 assert.equal(result.pages.length,2);
});

test('云端 Codex 大纲接受自动页数并检查指定页数',async()=>{
 const {studioAction,readWorkflow,finishWorkflow}=await import('../cloud/studio.js');
 const id='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
 let row={id,title:'创作',document:{pages:[]},revision:0,studio:{hasDraft:false}};
 const user={client:{from(){
  let updates;
  const query={
   eq(){return query;},select(){return query;},update(value){updates=value;return query;},
   async maybeSingle(){if(updates)row={...row,...updates};return {data:structuredClone(row)};}
  };
  return query;
 }}};
 const submit=async(prompt,pageCountPreference,execution)=>{
  const saved=await studioAction(user,'creation_save',{id,revision:row.revision,prompt,pageCountPreference});
  const pending=await studioAction(user,'outline_generate',{id,revision:saved.revision,execution});
  return readWorkflow(user,id,pending.job.id);
 };
 const finish=(work,count,timing)=>finishWorkflow(user,{workId:id,jobId:work.job.id,revision:work.revision,timing,
  outline:{title:'旅行攻略',caption:'出发',tags:[],pages:Array.from({length:count},()=>({title:'行程',body:'路线介绍',expression:'list',visual:'路线清单'}))}});
 const automatic=await submit('上海五天攻略',null,'browser');
 assert.equal(automatic.creation.pageCount,null);
 assert.match(automatic.job.pageCountInstruction,/Choose the number of pages/);
 const timing={readMs:12,modelMs:425,browserBeforeSaveMs:453,codex:{processMs:411,timeoutRetries:0,completedSearches:0}};
 await finish(automatic,4,timing);
 assert.equal(row.studio.lastOutlineTiming.jobId,automatic.job.id);
 assert.deepEqual(row.studio.lastOutlineTiming.codex,timing.codex);
 assert.equal(row.studio.outline.pages.length,4);
 const fixed=await submit('Make a five-page travel guide',3);
 assert.equal(row.studio.lastOutlineTiming.jobId,automatic.job.id);
 assert.equal(fixed.creation.pageCount,5);
 assert.match(fixed.job.pageCountInstruction,/exactly 5 pages/);
 await assert.rejects(finish(fixed,3),/requested number of pages/);
 await finish(fixed,5);
 assert.equal(row.studio.outline.pages.length,5);
});

test('browser outline render saves completed pages and resumes the same outline after failure',async()=>{
 const {workspaceAction:request}=await import('../cloud/workspace-actions.js');
 const {outlineFor}=await import('../cloud/backend.js');
 const {canvasDimensions}=await import('../web/canvas-limits.js');
 const {studioDestination}=await import('../web/studio-entry.js');
 const id='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',dimensions=canvasDimensions('3:4');
 const creation={prompt:'Three pages',ratio:'3:4'};
 const canvas=number=>({version:1,...dimensions,background:'#ffffff',
  objects:[{id:'title',type:'Textbox',text:'Page '+number,binding:'title'}]});
 const outline=outlineFor(draft(3),creation);
 let row={id,title:'Example',document:{pages:[canvas('old')]},revision:0,studio:{outline,creation}};
 const user={client:{from(){
  let updates;
  const matches=[];
  const query={
   eq(key,value){matches.push([key,value]);return query;},select(){return query;},update(value){updates=value;return query;},
   async maybeSingle(){
    if(matches.some(([key,value])=>row[key]!==value))return {data:null};
    if(updates)row={...row,...structuredClone(updates)};
    return {data:structuredClone(row)};
   },
  };
  return query;
 }}};
 const studio=(action,args={})=>request(user,'studio',{action,args:{id,revision:row.revision,...args}});
 const start=()=>studio('outline_render',{execution:'browser',rebuild:true});
 const read=jobId=>request(user,'workflow_read',{workId:id,jobId});
 const finish=(jobId,result)=>request(user,'workflow_finish',{workId:id,jobId,revision:row.revision,...result});
 const preparation={artwork:Array.from({length:3},()=>({mode:'none'})),assets:[],sourceIds:[null,null,null],includeArtwork:false};
 const save=(jobId,page,options={})=>request(user,'workflow_save_page',{
  workId:id,jobId,revision:row.revision,page,canvas:canvas(page+1),useEditorialLayout:false,...options,
 });

 const initial=await start();
 await assert.rejects(save(initial.job.id,1,{preparation}),/outline order/);
 const saved=await save(initial.job.id,0,{preparation});
 await assert.rejects(save(initial.job.id,0,{revision:saved.revision-1,preparation}),/latest version/);
 assert.equal((await read(initial.job.id)).canvasCheckpoint.canvases.length,1);
 assert.equal(row.document.pages[0].objects[0].text,'Page old');
 await finish(initial.job.id,{error:'Terminal timed out'});
 const failed=await studio('get');
 assert.equal(failed.job.progress.completedPages,1);
 assert.equal(failed.canvasCheckpoint,undefined);
 assert.equal(studioDestination(failed).step,'outline');
 const retry=await start();
 assert.equal(retry.job.progress.cachedPages,1);
 const input=await read(retry.job.id);
 assert.equal(input.canvasCheckpoint.canvases[0].objects[0].text,'Page 1');
 await save(retry.job.id,1);
 await save(retry.job.id,2);
 const complete=await read(retry.job.id);
 await finish(retry.job.id,{canvases:complete.canvasCheckpoint.canvases});
 assert.deepEqual(row.document.pages.map(page=>page.objects[0].text),['Page 1','Page 2','Page 3']);
 assert.equal(row.studio.canvasCheckpoint,undefined);

 const rebuild=await start();
 await save(rebuild.job.id,0,{preparation});
 await studio('cancel',{jobId:rebuild.job.id});
 const edited=structuredClone(outline);
 edited.draft.slides[0].title='Changed';
 await studio('outline_save',{outline:edited});
 assert.equal((await start()).job.progress.completedPages,0);
});
