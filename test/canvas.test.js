import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { chromium } from 'playwright';
import sharp from 'sharp';
process.env.CONTENT_STUDIO_PERSONAL_ASSETS_LOCAL='1';
process.env.CONTENT_STUDIO_HOME = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-canvas-'));
const { action, stopGenerationJobs } = await import('../server/service.js');
const { normalizeCanvasDocument, canvasObjects } = await import('../server/canvas-document.js');
const { templateDocument } = await import('../server/canvas-templates.js');
const { publicationContentHash } = await import('../server/publication-version.js');
const { generateCanvas, applyCanvasGeneration } = await import('../server/canvas-generation.js');
const { widgetHtml } = await import('../server/widget.js');
const { loadProject } = await import('../server/store.js');
let server, origin, browser;
before(async () => {
  const html = (await widgetHtml())
    .replace('<html lang="en">','<html lang="zh-CN">')
    .replace('await editor.start(); return editor;', 'await editor.start(); window.testEditor=editor; return editor;');
  server = http.createServer(async (req, res) => {
    if (req.url === '/api') {
      try {
        let raw = ''; for await (const chunk of req) raw += chunk;
        const { action: name, args } = JSON.parse(raw), data = await action(name, args);
        res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ data }));
      } catch (error) { res.writeHead(400, { 'Content-Type':'application/json' }); res.end(JSON.stringify({ error:error.message })); }
    } else { res.setHeader('Content-Type','text/html; charset=utf-8'); res.end(html); }
  });
  await new Promise((resolve) => server.listen(0,'127.0.0.1',resolve)); origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ channel:'chrome',headless:true });
});
after(async () => { stopGenerationJobs(); await browser?.close(); await new Promise((r) => server?.close(r)); await fs.rm(process.env.CONTENT_STUDIO_HOME, {recursive:true,force:true}); });
const edit = (p, draft) => action('edit', {id:p.id,revision:p.revision,draft});
async function png(project) { return Buffer.from((await action('preview',{id:project.id})).images[0].dataUrl.split(',')[1],'base64'); }

async function openNewCanvas(page) {
  const work=await action('canvas_new',{title:'画布编辑测试'});
  await page.goto(origin+'/?work='+work.id+'&step=canvas');
  await page.locator('canvas.upper-canvas').waitFor();
  return work.id;
}

async function waitForSave(page) {
  // Let in-progress keyboard actions and in-place property edits commit,
  // then wait for the normal autosave loop and its persisted revision.
  await page.evaluate(async()=>{
    if(document.activeElement?.matches('input[type=number]'))document.activeElement.blur();
    await window.testEditor.shortcuts.pending;
  });
  await page.waitForFunction(()=>{const e=window.testEditor;return !e.dirty&&!e.saving&&!e.loading&&!e.historyBusy;});
}

test('画布拒绝外部地址、重复元素和越界数据；允许嵌套可编辑组', () => {
  const original = templateDocument('photo');
  assert.deepEqual(normalizeCanvasDocument(original),original);
  for (const mutation of [
    (d)=>{ d.objects[0].src='file:///etc/passwd'; }, (d)=>{d.objects[0].scaleX=Infinity;},
    (d)=>{d.objects[0].id=d.objects[1].id;},(d)=>{d.objects[0].type='Unknown';},
    (d)=>{d.objects[0]={...d.objects[0],type:'Image',assetRef:{kind:'design',id:'../../etc/passwd'}};},
  ]) { const d=structuredClone(original);mutation(d);assert.throws(()=>normalizeCanvasDocument(d)); }
  const grouped={...original,objects:[{type:'Group',id:'group',width:900,height:900,objects:original.objects.slice(1,3)}]};
  assert.equal(canvasObjects(normalizeCanvasDocument(grouped)).length,3);
});

test('真实存储、预览和导出保留画布；图层元数据不误报发布变化', async () => {
  let p=await action('canvas_new',{title:'我的家乡',templateId:'magazine'});
  assert.equal(p.sources.length,0);assert.equal(p.draft.slides.length,1);
  const initial=publicationContentHash(p), draft=structuredClone(p.draft);
  draft.slides[0].canvas.objects[1].name='新的图层名称';draft.slides[0].canvas.objects[1].locked=true;
  p=await edit(p,draft);assert.equal(publicationContentHash(p),initial);
  const next=structuredClone(p.draft);next.slides[0].canvas.objects.find((o)=>o.role==='title').text='回到故乡';
  p=await edit(p,next);assert.notEqual(publicationContentHash(p),initial);
  const changed=await png(p);assert.deepEqual((await sharp(changed).metadata()).width,1080);
  p=await action('undo_edit',{id:p.id,revision:p.revision});assert.equal(publicationContentHash(p),initial);
  p=await action('redo_edit',{id:p.id,revision:p.revision});
  p=await action('save',{id:p.id,revision:p.revision});
  assert.equal(Buffer.compare(await fs.readFile(path.join(p.exportPath,'01.png')),changed),0);
  const saved=JSON.parse(await fs.readFile(path.join(p.exportPath,'稿件.json')));
  assert.equal(saved.slides[0].canvas.objects.find((o)=>o.role==='title').text,'回到故乡');
  const bad=structuredClone(p.draft);bad.slides[0].canvas.objects.push({type:'Image',id:'missing',width:100,height:100,assetRef:{kind:'design',id:'a'.repeat(64)}});
  await assert.rejects(edit(p,bad),/素材不存在/);assert.deepEqual((await action('get',{id:p.id})).draft,p.draft);
});

test('AI 只换背景保留每个前景元素；失败和取消不会覆盖旧稿', async () => {
  let p=await action('canvas_new',{title:'我的家乡',templateId:'magazine'});
  const old=structuredClone(p.draft), slide=old.slides[0];
  const plan={title:'山水乡愁',body:'溪水流过石桥',kicker:'HOME',backgroundPrompt:'misty village, no text',imagePath:'',error:'',backgroundColor:'#23382c',titleColor:'#ffffff',bodyColor:'#ffe58b',titleX:100,titleY:300,titleWidth:850,titleSize:130,titleAngle:-5};
  const result=await generateCanvas(p,{prompt:'我的家乡',templateId:'magazine',backgroundOnly:false,generateImage:false,slideIndex:0},undefined,{runDir:'/unused',runner:async(args)=>{assert.equal(args.allowImageGeneration,false);return plan;}});
  const designed=applyCanvasGeneration(slide,result,null);assert.equal(designed.canvas.objects.find((o)=>o.role==='title').text,'山水乡愁');
  const changed=applyCanvasGeneration(slide,{...result,backgroundOnly:true},{assetRef:{kind:'design',id:'a'.repeat(64)},width:1024,height:1536});
  assert.deepEqual(changed.canvas.objects.slice(1),slide.canvas.objects);
  await assert.rejects(generateCanvas(p,{prompt:'test',templateId:'magazine',generateImage:true,slideIndex:0},undefined,{runDir:'/unused',runner:async()=>({...plan,imagePath:'/etc/passwd'})}),/目录|ENOENT/);
  const executable=path.join(process.env.CONTENT_STUDIO_HOME,'fake-codex.cjs');
  await fs.writeFile(executable,`#!/usr/bin/env node\nconst fs=require('fs'); const args=process.argv; setTimeout(()=>{fs.writeFileSync(args[args.indexOf('--output-last-message')+1],JSON.stringify(${JSON.stringify({...plan,error:'图像服务不可用'})}));}, process.env.CANVAS_TEST_DELAY==='yes'?10000:0);`);await fs.chmod(executable,0o700);
  const previous=process.env.CODEX_BIN;process.env.CODEX_BIN=executable;
  try {
    p=await action('canvas_generate',{id:p.id,revision:p.revision,prompt:'test'});
    for(let i=0;i<80 && p.job.status==='running';i++){await new Promise(r=>setTimeout(r,40));p=await action('get',{id:p.id});}
    assert.equal(p.job.status,'failed');assert.deepEqual(p.draft,old);
    process.env.CANVAS_TEST_DELAY='yes';p=await action('canvas_generate',{id:p.id,revision:p.revision,prompt:'test'});
    await action('cancel',{id:p.id,jobId:p.job.id});
    await new Promise(r=>setTimeout(r,100));p=await action('get',{id:p.id});assert.equal(p.job.status,'cancelled');assert.deepEqual(p.draft,old);
  }finally{delete process.env.CANVAS_TEST_DELAY;if(previous===undefined)delete process.env.CODEX_BIN;else process.env.CODEX_BIN=previous;}
});

test('画布错误提示可关闭，下一次失败仍能显示', async () => {
  const work = await action('canvas_new', { title: '关闭画布提示' });
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
  page.setDefaultTimeout(8000);
  let attempts=0;
  try {
    await page.route('**/api', async route => {
      if (route.request().postDataJSON().action !== 'edit') return route.continue();
      attempts++;
      await route.fulfill({ status: 400, json: { error: '测试保存失败' } });
    });
    await page.goto(origin + '/?work=' + work.id + '&step=canvas');
    await page.locator('canvas.upper-canvas').waitFor();
    const notice = page.locator('.cs-notice-row');
    assert.equal(await notice.isVisible(), false);
    const workspace = page.locator('.cs-workspace');
    const workspaceBefore = await workspace.boundingBox();
    await page.locator('[data-cs=add-text]').click();
    for (let attempt = 0; attempt < 2; attempt++) {
      if(attempt)await page.locator('[data-cs=canvas-wrap]').press('ControlOrMeta+s');
      await notice.getByText('测试保存失败').waitFor();
      assert.deepEqual(await workspace.boundingBox(),workspaceBefore);
      assert.equal(attempts,(attempt+1)*3);
      await notice.getByRole('button', { name: '关闭提示' }).click();
      assert.equal(await notice.isVisible(), false);
    }
  } finally {
    await page.close();
  }
});

test('自动保存静默重试，并保存请求期间的新改动', {timeout:30000}, async()=>{
  const work=await action('canvas_new',{title:'自动保存并发验证'});
  const page=await browser.newPage({viewport:{width:1500,height:1000}});
  let attempts=0;
  let firstStarted,releaseFirst,secondStarted,releaseSecond;
  const started=new Promise(resolve=>{firstStarted=resolve;});
  const gate=new Promise(resolve=>{releaseFirst=resolve;});
  const startedSecond=new Promise(resolve=>{secondStarted=resolve;});
  const gateSecond=new Promise(resolve=>{releaseSecond=resolve;});
  try{
    await page.route('**/api',async route=>{
      if(route.request().postDataJSON().action!=='edit')return route.continue();
      if(++attempts===2){secondStarted();await gateSecond;}
      if(attempts!==1)return route.continue();
      firstStarted();
      await gate;
      await route.fulfill({status:503,json:{error:'暂时不可用'}});
    });
    await page.goto(origin+'/?work='+work.id+'&step=canvas');
    await page.locator('[data-cs=add-text]').click();
    await started;
    await page.locator('[data-cs=add-text]').click();
    releaseFirst();
    await startedSecond;
    await page.locator('[data-cs=add-text]').click();
    releaseSecond();
    await waitForSave(page);
    assert.equal(attempts,3);
    assert.equal(await page.locator('.cs-notice-row').isVisible(),false);
    const saved=await loadProject(work.id);
    assert.equal(saved.draft.slides[0].canvas.objects.length,work.draft.slides[0].canvas.objects.length+3);
  } finally {releaseFirst();releaseSecond();await page.close();}
});

test('实际 Fabric UI 中文编辑、自动保存、重新打开与导出一致', {timeout:60000}, async () => {
  const page=await browser.newPage({viewport:{width:1500,height:1000}});page.setDefaultTimeout(8000);page.setDefaultNavigationTimeout(10000);const errors=[];page.on('pageerror',(e)=>errors.push(e.message));
  await openNewCanvas(page);
  await page.locator('.canvas-inline').waitFor().catch(async(e)=>{console.error(await page.locator('body').innerText());console.error(errors);throw e;});await page.locator('[data-cs=add-text]').click();
  await page.locator('[data-cs=zoom]').selectOption('0.35');
  await page.locator('canvas.upper-canvas').dblclick({position:{x:250*.35,y:430*.35}});
  await page.keyboard.press('ControlOrMeta+A');await page.keyboard.insertText('溪边老树伴童年');await page.keyboard.press('Escape');
  await page.locator('[data-command=position]').click();await page.locator('[data-property=angle]').fill('12');await page.locator('[data-property=angle]').press('Tab');
  const id=(await action('list'))[0].id;
  await waitForSave(page);
  let saved=await loadProject(id);assert.equal(saved.draft.slides[0].canvas.objects.at(-1).text,'溪边老树伴童年');assert.equal(saved.draft.slides[0].canvas.objects.at(-1).angle,12);
  await page.locator('[data-cs=close]').click();await page.locator('.canvas-inline').waitFor({state:'detached'});
  await page.locator('[data-step="2"]').click();await page.locator('.canvas-inline').waitFor();await page.locator('[data-cs=tab-layers]').click();
  await page.getByRole('button',{name:/溪边老树伴童年/}).click();
  assert.equal(await page.locator('[data-property=text]').count(),0);
  assert.ok((await loadProject(id)).draft.slides[0].canvas.objects.some(o=>o.text==='溪边老树伴童年'));
  // Use the actual canvas pixels with an identity viewport for comparison with headless export.
  await page.locator('[data-cs=zoom]').selectOption('0.5');
  await page.locator('canvas.upper-canvas').click({position:{x:10,y:150}});
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const canvas=await page.locator('canvas.lower-canvas').evaluate((el)=>el.toDataURL());
  const preview=await png(saved), ui=Buffer.from(canvas.split(',')[1],'base64');
  const raw=await sharp(preview).raw().toBuffer(), uiRaw=await sharp(ui).raw().toBuffer();
  if (Buffer.compare(raw,uiRaw)) { await fs.mkdir('test-results',{recursive:true});await fs.writeFile('test-results/canvas-export.png',preview);await fs.writeFile('test-results/canvas-ui.png',ui); }
  assert.equal(Buffer.compare(raw,uiRaw),0);
  await page.locator('[data-cs=close]').click();assert.deepEqual(errors,[]);await page.close();
});

test('真实鼠标拖拽缩放、编组解组与保存恢复保持布局', {timeout:60000}, async () => {
  const page=await browser.newPage({viewport:{width:1600,height:1100}});page.setDefaultTimeout(10000);
  await openNewCanvas(page);await page.locator('.canvas-inline').waitFor();await page.locator('[data-panel=assets]').click();await page.locator('[data-cs=add-rect]').click();
  await page.locator('[data-cs=zoom]').selectOption('0.5');
  const canvas=page.locator('canvas.upper-canvas'), box=await canvas.boundingBox();
  const drag=async(x,y,dx,dy)=>{await page.mouse.move(box.x+x*.5,box.y+y*.5);await page.mouse.down();await page.mouse.move(box.x+x*.5+dx,box.y+y*.5+dy,{steps:8});await page.mouse.up();};
  await drag(480,650,45,25);
  await page.locator('[data-command=position]').click();
  assert.ok(Math.abs(Number(await page.locator('[data-property=left]').inputValue())-270)<12, '拖动后的 X='+await page.locator('[data-property=left]').inputValue());
  const width=Number(await page.locator('[data-property=displayWidth]').inputValue());
  const left=Number(await page.locator('[data-property=left]').inputValue()),top=Number(await page.locator('[data-property=top]').inputValue()),height=Number(await page.locator('[data-property=displayHeight]').inputValue());
  await drag(left+width,top+height,45,25);
  assert.ok(Number(await page.locator('[data-property=displayWidth]').inputValue())>width+40);
  await page.locator('[data-panel=assets]').click();await page.locator('[data-cs=add-circle]').click();
  await canvas.click({position:{x:850*.5,y:690*.5},modifiers:['Shift']});
  await page.locator('[data-cs=group]:visible').click();await page.locator('[data-command=position]').click();await page.locator('[data-property=angle]').fill('18');
  await waitForSave(page);
  const id=(await action('list'))[0].id;let p=await loadProject(id),group=p.draft.slides[0].canvas.objects.find((o)=>o.type==='Group');
  assert.equal(group.objects.length,2);assert.equal(group.angle,18);
  const before=await png(p);
  await page.locator('[data-cs=close]').click();await page.locator('.canvas-inline').waitFor({state:'detached'});
  await page.locator('[data-step="2"]').click();await page.locator('.canvas-inline').waitFor();await page.locator('[data-cs=tab-layers]').click();await page.getByRole('button',{name:'▦ 编组',exact:true}).click();
  await page.locator('[data-command=position]').click();assert.equal(await page.locator('[data-property=angle]').inputValue(),'18');
  await page.locator('[data-cs=ungroup]:visible').first().click();await waitForSave(page);
  p=await loadProject(id);assert.equal(p.draft.slides[0].canvas.objects.filter((o)=>o.type==='Group').length,0);
  const after=await png(p), a=await sharp(before).raw().toBuffer(),b=await sharp(after).raw().toBuffer();
  let total=0;for(let i=0;i<a.length;i++)total+=Math.abs(a[i]-b[i]);assert.ok(total/a.length<.02,'解组不能改变元素的全局位置和尺寸');
  await page.locator('[data-cs=close]').click();await page.close();
});

async function generationFixture() {
  const filename=path.join(process.env.CONTENT_STUDIO_HOME,'generation-codex.cjs');
  await fs.writeFile(filename,`#!/usr/bin/env node
const fs=require('fs');if(process.argv.includes('login')){console.log('Logged in');process.exit(0);}
let prompt='';process.stdin.on('data',c=>prompt+=c);process.stdin.on('end',()=>{
 const arg=k=>process.argv[process.argv.indexOf(k)+1];const schema=JSON.parse(fs.readFileSync(arg('--output-schema'),'utf8'));
 const material=JSON.parse((/<source_material>\\s*([\\s\\S]*?)\\s*<\\/source_material>/.exec(prompt)||[])[1]||'[]');const ids=material.map(x=>x.id);
 const slide=i=>({kind:i?'content':'cover',title:schema.properties.kind?'重写后的标题':'AI 编码更快，交付为何还慢？',body:'个人任务完成得更快。\\n项目却仍在等澄清、等对齐、等验收。',note:'从一次动作，看到一次完整交付。',sourceIds:ids,imageSourceId:null});
 const result=schema.properties.pages?{pages:[0,1,2].map(()=>({expression:'editorial',visual:'标题上置，分段列出步骤。'}))}:schema.properties.mode?{mode:'comprehensive',queries:[],targetCount:24}:schema.properties.kind?slide(0):{title:'研发交付实践',alternatives:[],body:'围绕完整交付建立协作。',tags:['研发管理'],slides:[0,1,2].map(slide)};
 fs.writeFileSync(arg('--output-last-message'),JSON.stringify(result));
});`,{mode:0o700});return filename;
}
async function sourceProject(name) {
  const {createProject}=await import('../server/store.js');
  let p=await createProject({mode:'local',packages:[],warnings:[],inputPaths:[],sources:[{id:'source-a',title:'研发管理原文',content:'个人任务完成得更快，项目仍在等澄清、对齐和验收。应从一次动作看到完整交付。',images:[],category:'原文',origin:{path:'/materials/source.md'}}]},name);
  return action('configure',{id:p.id,revision:p.revision,topic:'从个人提效到组织交付'});
}
async function finished(id) {
  for(let i=0;i<150;i++){const p=await action('get',{id});if(p.job.status!=='running'){assert.equal(p.job.status,'completed',p.job.error);return p;}await new Promise(r=>setTimeout(r,50));}
  throw Error('生成任务未完成');
}

test('素材生成自动保存套装分层画布，改写文字保留手工设计和来源', {timeout:30000}, async()=>{
  const previous=process.env.CODEX_BIN;process.env.CODEX_BIN=await generationFixture();
  try{
    let p=await sourceProject('生成到画布验证');await action('outline_generate',{id:p.id,revision:p.revision});p=await finished(p.id);
    p=await action('outline_save',{id:p.id,revision:p.revision,outline:{...p.outline,method:'template',templateId:'magazine'}});
    await action('outline_render',{id:p.id,revision:p.revision});p=await finished(p.id);
    const catalog=(await action('init')).canvasSupport.templates;assert.equal(catalog.length,24);assert.deepEqual(catalog.slice(0,6).map(t=>t.id),['magazine','photostory','journal','knowledge','tech','bold']);
    assert.equal(p.draft.slides.length,3);
    for(const [index,slide] of p.draft.slides.entries()){
      assert.equal(slide.canvas.templateId,'magazine');assert.ok(slide.canvas.objects.some(o=>o.type==='Rect'));
      assert.equal(slide.canvas.objects.find(o=>o.binding==='title').text,slide.title);
      assert.equal(slide.canvas.objects.find(o=>o.binding==='note').text,slide.note);
      assert.equal(slide.canvas.objects.find(o=>o.binding==='pageNumber').text,`0${index+1} / 03`);
      assert.deepEqual(slide.sourceIds,['source-a']);
    }
    const draft=structuredClone(p.draft),title=draft.slides[0].canvas.objects.find(o=>o.binding==='title');title.left=131;title.angle=7;title.text='手工编辑后的标题';
    draft.slides[0].canvas.objects.push({type:'Circle',id:'personal-mark',name:'我的标记',left:800,top:1000,width:50,height:50,radius:25,fill:'#b85234'});
    p=await edit(p,draft);assert.equal(p.draft.slides[0].title,'手工编辑后的标题');
    const old=p.draft.slides[0].canvas, second=structuredClone(p.draft.slides[1]);await action('regenerate_slide',{id:p.id,revision:p.revision,slideIndex:0});p=await finished(p.id);
    const rewritten=p.draft.slides[0].canvas.objects.find(o=>o.binding==='title');assert.equal(rewritten.text,'重写后的标题');assert.equal(rewritten.id,title.id);assert.equal(rewritten.left,131);assert.equal(rewritten.angle,7);
    assert.deepEqual(p.draft.slides[0].canvas.objects.find(o=>o.id==='personal-mark'),old.objects.find(o=>o.id==='personal-mark'));
    assert.deepEqual(p.draft.slides[1],second);
    assert.deepEqual(p.draft.slides[0].sourceIds,['source-a']);
  }finally{if(previous===undefined)delete process.env.CODEX_BIN;else process.env.CODEX_BIN=previous;}
});

test('旧稿进入第三步自动成为同一画布；导航等待保存，返回后直接编辑', {timeout:45000}, async()=>{
  let p=await sourceProject('旧稿内嵌画布验证');
  const draft={title:'研发交付实践',body:'围绕完整交付建立协作。',tags:['研发管理'],alternatives:[],design:{theme:'magazine',palette:'original'},slides:[0,1,2].map(i=>({kind:i?'content':'cover',title:'AI 编码更快，交付为何还慢？',body:'个人任务完成得更快\n项目却仍在等澄清、等对齐、等验收',note:'从一次动作，看到一次完整交付。',sourceIds:['source-a'],imageSourceId:null}))};
  p=await edit(p,draft);assert.equal((await action('get',{id:p.id})).draft.slides[0].canvas,undefined);
  const page=await browser.newPage({viewport:{width:1500,height:1000}});page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin);await page.locator(`[data-open="${p.id}"]`).click();await page.locator('.canvas-inline').waitFor();
  assert.equal(await page.locator('dialog.canvas-studio,#launch-canvas,#open-canvas-editor,#slide-title,#slide-body,#apply-edit,[data-property=text]').count(),0);
  await page.locator('[data-cs=tab-design]').click();
  await page.locator('[data-tpl-open="magazine"]').first().waitFor();assert.ok(await page.locator('.tpl-card').count()>0);
  let saved=await loadProject(p.id);assert.ok(saved.draft.slides.every(s=>s.canvas.templateId==='magazine'));assert.deepEqual(saved.draft.slides[0].sourceIds,['source-a']);
  const migrationRevision=saved.revision;const before=await action('canvas_enable',{id:p.id,revision:saved.revision});assert.equal(before.revision,migrationRevision,'再次进入不能覆盖已有画布或制造无效保存');
  await page.locator('[data-cs=zoom]').selectOption('0.35');await page.locator('[data-cs=tab-layers]').click();
  await page.locator('[data-select="'+saved.draft.slides[0].canvas.objects.find(o=>o.binding==='title').id+'"]').click();await page.locator('[data-command=position]').click();await page.locator('[data-property=angle]').fill('6');
  await page.locator('[data-step="3"]').click();await page.locator('#save-pdf').waitFor();
  saved=await loadProject(p.id);assert.equal(saved.draft.slides[0].canvas.objects.find(o=>o.binding==='title').angle,6,'导航必须等待尚未自动保存的改动');
  await page.locator('[data-step="2"]').click();await page.locator('canvas.upper-canvas').waitFor();
  await page.evaluate(()=>{window.savedCanvasElement=document.querySelector('canvas.upper-canvas');});
  const beforeCollapse=await page.locator('.cs-stage').boundingBox();
  await page.getByRole('button',{name:'收起项目栏',exact:true}).click();
  const afterCollapse=await page.locator('.cs-stage').boundingBox();
  assert.ok(afterCollapse.width>beforeCollapse.width+90,'收起项目栏应把宽度交给画布');
  assert.equal(await page.evaluate(()=>window.savedCanvasElement===document.querySelector('canvas.upper-canvas')),true,'收起项目栏不能重建画布或中断文字编辑');
  assert.equal(await page.locator('#supplement-sources').count(),0,'第三步不显示右上角补充素材操作');
  await page.locator('.project-rename summary').click();await page.locator('#rename-name').fill('画布试用 · 已重命名');await page.locator('#rename-name').press('Enter');
  await page.getByRole('heading',{name:'画布试用 · 已重命名',exact:true}).waitFor();
  assert.equal((await loadProject(p.id)).name,'画布试用 · 已重命名');
  const titleBox=await page.locator('.project-title-line h1').boundingBox(),renameBox=await page.locator('.project-rename summary').boundingBox();
  assert.ok(renameBox.x-titleBox.x-titleBox.width<20,'重命名入口应紧邻标题');
  assert.equal(await page.evaluate(()=>window.savedCanvasElement===document.querySelector('canvas.upper-canvas')),true,'重命名不能重建正在编辑的画布');
  await page.locator('[data-cs=tab-layers]').click();await page.locator('[data-select="'+saved.draft.slides[0].canvas.objects.find(o=>o.binding==='title').id+'"]').click();await page.locator('[data-command=position]').click();assert.equal(await page.locator('[data-property=angle]').inputValue(),'6');
  await page.locator('[data-property=left]').fill('135');await waitForSave(page);
  assert.equal(await page.evaluate(()=>window.savedCanvasElement===document.querySelector('canvas.upper-canvas')),true,'保存与状态刷新不得重建正在编辑的画布');
  await page.getByRole('button',{name:'编辑第 2 页',exact:true}).click();assert.match(await page.locator('[data-cs=page-label]').innerText(),/第 2/);
  await page.locator('[data-step="0"]').click();await page.locator('.idea-composer textarea').waitFor();assert.equal(await page.locator('.canvas-inline').count(),0);
  await page.reload();await page.getByRole('button',{name:'展开项目栏',exact:true}).waitFor();await page.getByRole('button',{name:'展开项目栏',exact:true}).click();
  assert.deepEqual(errors,[]);await page.close();
});

test('局部文字、渐变与受限滤镜可保存；拒绝未支持的样式和效果', async()=>{
  const doc=templateDocument('magazine'),text=doc.objects.find(o=>o.binding==='title');
  text.text='自由设计\n第一版';text.styles=[{start:0,end:2,style:{fill:'#b85234',underline:true,fontSize:85}}];
  doc.objects.push({type:'Rect',id:'gradient',left:80,top:800,width:800,height:200,fill:{type:'linear',gradientUnits:'percentage',coords:{x1:0,y1:0,x2:1,y2:0},colorStops:[{offset:0,color:'#f5dc81'},{offset:1,color:'#ea967d'}]},stroke:'#263d31',strokeWidth:3,strokeDashArray:[12,8]});
  const checked=normalizeCanvasDocument(doc);assert.deepEqual(checked.objects.find(o=>o.id===text.id).styles,text.styles);assert.deepEqual(checked.objects.at(-1).fill,doc.objects.at(-1).fill);
  for(const mutate of [d=>d.objects.find(o=>o.id===text.id).styles[0].style.fontFamily='url(https://example.org/font)',d=>d.objects.find(o=>o.id===text.id).styles[0].end=100,d=>d.objects.at(-1).fill.colorStops[0].color='url(https://example.org)']){const bad=structuredClone(doc);mutate(bad);assert.throws(()=>normalizeCanvasDocument(bad));}
  const {canvasTextProposal}=await import('../server/canvas-selection.js');
  const p=await action('canvas_new',{title:'选区验证'}),old=structuredClone(p.draft);
  const node=p.draft.slides[0].canvas.objects.find(o=>o.binding==='title');
  const proposal=await canvasTextProposal(p,{slideIndex:0,objectId:node.id,prompt:'压缩到四个字'},{runner:async args=>{assert.equal(args.allowImageGeneration,false);assert.match(args.prompt,/selected_text/);return {text:'自由设计'};}});
  assert.equal(proposal.text,'自由设计');assert.deepEqual(p.draft,old,'建议阶段不能改写原文档');
});

test('实际工具栏保留文字选区，局部样式跨保存重载并与导出一致', {timeout:60000}, async()=>{
  const page=await browser.newPage({viewport:{width:1600,height:1100}});page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await openNewCanvas(page);await page.locator('canvas.upper-canvas').waitFor();await page.locator('[data-cs=add-text]').click();await page.locator('[data-cs=zoom]').selectOption('0.5');
  await page.locator('canvas.upper-canvas').dblclick({position:{x:250*.5,y:430*.5}});await page.keyboard.press('ControlOrMeta+A');await page.keyboard.insertText('自由设计\n保持编辑');await page.keyboard.press('ControlOrMeta+A');await page.keyboard.press('ArrowLeft');await page.keyboard.press('Shift+ArrowRight');await page.keyboard.press('Shift+ArrowRight');
  await page.locator('[data-format=underline]').click();await page.locator('[data-property=fontSize]').fill('78');await page.keyboard.press('Tab');await waitForSave(page);
  const id=(await action('list'))[0].id,p=await loadProject(id),node=p.draft.slides[0].canvas.objects.find(o=>o.text==='自由设计\n保持编辑');
  assert.ok(node);assert.equal(node.fontSize,64);assert.deepEqual(node.styles,[{start:0,end:2,style:{underline:true,fontSize:78}}]);
  await page.locator('[data-cs=close]').click();await page.locator('[data-step="2"]').click();await page.locator('canvas.upper-canvas').waitFor();await page.locator('[data-cs=zoom]').selectOption('0.5');
  await page.locator('canvas.upper-canvas').click({position:{x:10,y:150}});await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const data=await page.locator('canvas.lower-canvas').evaluate(el=>el.toDataURL()),ui=await sharp(Buffer.from(data.split(',')[1],'base64')).raw().toBuffer(),exported=await sharp(await png(p)).raw().toBuffer();assert.equal(Buffer.compare(ui,exported),0);
  assert.deepEqual(errors,[]);await page.close();
});

async function imageProject() {
  let p=await action('canvas_new',{title:'图片与效果验证'});
  const data=await sharp({create:{width:640,height:480,channels:4,background:'#f5dc81'}}).composite([{input:Buffer.from('<svg width="640" height="480"><rect x="320" width="320" height="480" fill="#305946"/><circle cx="200" cy="180" r="100" fill="#b85234"/></svg>')}]).png().toBuffer();
  const upload=await action('background_upload',{id:p.id,revision:p.revision,name:'裁剪测试图',data:data.toString('base64')});p=upload.project;
  const draft=structuredClone(p.draft);draft.slides[0].canvas.objects.push({type:'Image',id:'test-image',name:'图片测试',assetRef:{kind:'design',id:upload.asset.id},left:200,top:520,width:640,height:480,scaleX:1,scaleY:1,angle:8,cornerRadius:20,filters:[{type:'Brightness',brightness:.12}]});
  return edit(p,draft);
}

test('图片裁剪有完成取消，滤镜与圆角重载导出保持一致，替换保留画框', {timeout:60000}, async()=>{
  let p=await imageProject();const page=await browser.newPage({viewport:{width:1700,height:1150}});page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin);await page.locator(`[data-open="${p.id}"]`).click();await page.locator('canvas.upper-canvas').waitFor();await page.locator('[data-cs=tab-layers]').click();await page.getByRole('button',{name:'▧ 图片测试',exact:true}).click();await page.locator('[data-cs=zoom]').selectOption('0.5');
  await page.locator('[data-command=crop]').click();
  await page.locator('[data-command=crop-done]').waitFor();
  // Sample the right side of the centered preview, inside the crop box.
  await page.waitForFunction(() => {
    const canvas=document.querySelector('canvas.lower-canvas');
    const pixel=canvas.getContext('2d').getImageData(canvas.width*465/540,canvas.height*220/720,1,1).data;
    return pixel[0]<180&&pixel[1]>pixel[0]+15;
  });
  await page.locator('[data-cs=crop-ratio]').selectOption('1');await page.locator('[data-command=crop-cancel]').click();
  await page.locator('[data-cs=crop-bar]').waitFor({state:'hidden'});
  const afterCancel=await loadProject(p.id);assert.deepEqual(afterCancel.draft,p.draft,'取消不能改变图片与其他元素');
  await page.getByRole('button',{name:'▧ 图片测试',exact:true}).click();
  await page.locator('[data-command=crop]').click();
  await page.locator('[data-cs=crop-ratio]').selectOption('1');
  const cropCanvas=await page.locator('canvas.upper-canvas').boundingBox();
  const x=cropCanvas.x+220,y=cropCanvas.y+350;
  await page.mouse.move(x,y);await page.mouse.down();
  await page.mouse.move(x+40,y,{steps:5});await page.mouse.up();
  await page.locator('[data-command=crop-done]').click();await waitForSave(page);
  p=await loadProject(p.id);const image=p.draft.slides[0].canvas.objects.find(o=>o.id==='test-image');assert.equal(Math.round(image.cropX),58);assert.equal(Math.round(image.width),480);assert.equal(Math.round(image.height),480);assert.equal(image.angle,8);assert.equal(image.cornerRadius,20);assert.deepEqual(image.filters,[{type:'Brightness',brightness:.12}]);
  await page.locator('[data-command=effects]').click();await page.locator('[data-filter=Grayscale]').click();await waitForSave(page);p=await loadProject(p.id);
  await page.locator('[data-cs=close]').click();await page.locator('[data-step="2"]').click();await page.locator('canvas.upper-canvas').waitFor();await page.locator('[data-cs=zoom]').selectOption('0.5');await page.locator('canvas.upper-canvas').click({position:{x:10,y:150}});await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const ui=await page.locator('canvas.lower-canvas').evaluate(el=>el.toDataURL());const uiBytes=Buffer.from(ui.split(',')[1],'base64'),exportBytes=await png(p);if(Buffer.compare(await sharp(uiBytes).raw().toBuffer(),await sharp(exportBytes).raw().toBuffer())){await fs.mkdir('test-results',{recursive:true});await fs.writeFile('test-results/image-ui.png',uiBytes);await fs.writeFile('test-results/image-export.png',exportBytes);}assert.equal(Buffer.compare(await sharp(uiBytes).raw().toBuffer(),await sharp(exportBytes).raw().toBuffer()),0);
  // The AI image replacement changes only the target asset and crop, preserving its frame and the rest of the page.
  const slide=p.draft.slides[0],old=slide.canvas.objects.find(o=>o.id==='test-image');const next=applyCanvasGeneration(slide,{targetImageId:old.id,prompt:'山水',plan:{}},{assetRef:{kind:'design',id:'b'.repeat(64)},width:1200,height:1600});const replacement=next.canvas.objects.find(o=>o.id===old.id);
  assert.equal(replacement.left,old.left);assert.equal(replacement.angle,old.angle);assert.equal(replacement.width*replacement.scaleX,old.width*old.scaleX);assert.deepEqual(next.canvas.objects.filter(o=>o.id!==old.id),slide.canvas.objects.filter(o=>o.id!==old.id));assert.deepEqual(next.sourceIds,slide.sourceIds);
  assert.deepEqual(errors,[]);await page.close();
});

test('多选对齐与等距、组内编辑、页面缩略图拖排均保存到同一文档', {timeout:60000}, async()=>{
  let p=await action('canvas_new',{title:'图层排版验证'}),draft=structuredClone(p.draft);
  for(const [i,left] of [100,370,800].entries())draft.slides[0].canvas.objects.push({type:'Rect',id:'block-'+i,name:'色块'+i,left,top:600+i*70,width:100,height:100,fill:'#ea967d'});
  p=await edit(p,draft);const page=await browser.newPage({viewport:{width:1800,height:1150}});page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin);await page.locator(`[data-open="${p.id}"]`).click();await page.waitForFunction(()=>window.testEditor && !window.testEditor.closed && !window.testEditor.loading);await page.locator('[data-cs=tab-layers]').click();
  await page.locator('[data-select="block-0"]').click();await page.locator('[data-select="block-1"]').click({modifiers:['Shift']});await page.locator('[data-select="block-2"]').click({modifiers:['Shift']});
  await page.locator('[data-command=position]').click();await page.locator('[data-command=align-top]').click();await page.locator('[data-command=distribute-x]').click();await waitForSave(page);
  p=await loadProject(p.id);const blocks=p.draft.slides[0].canvas.objects.filter(o=>o.id.startsWith('block-'));assert.deepEqual(blocks.map(o=>Math.round(o.left)),[100,450,800]);assert.deepEqual(blocks.map(o=>Math.round(o.top)),[600,600,600]);
  await page.locator('[data-panel=assets]').click();await page.locator('[data-command=add-label]').click();await waitForSave(page);p=await loadProject(p.id);const group=p.draft.slides[0].canvas.objects.find(o=>o.type==='Group');assert.ok(group);
  await page.locator('[data-cs=tab-layers]').click();await page.locator(`[data-expand="${group.id}"]`).click();await page.getByRole('button',{name:'T 双击修改标签',exact:true}).click();await page.locator('[data-property=fontSize]').fill('62');await waitForSave(page);p=await loadProject(p.id);assert.equal(p.draft.slides[0].canvas.objects.find(o=>o.id===group.id).objects.find(o=>o.name==='标签文字').fontSize,62);
  await page.locator('[data-cs=group-crumb] [data-command=exit-group]').click();await page.locator('[data-cs=duplicate-page]').click();await waitForSave(page);p=await loadProject(p.id);assert.equal(p.draft.slides.length,2);assert.notEqual(p.draft.slides[0].canvas.objects[0].id,p.draft.slides[1].canvas.objects[0].id);
  await page.waitForFunction(()=>[...document.querySelectorAll('[data-cs=page-strip] img')].every(i=>i.complete&&i.naturalWidth>0));
  const firstId=p.draft.slides[0].canvas.objects[0].id;await page.locator('[data-cs=page-strip] [data-page-index="0"]').dragTo(page.locator('[data-cs=page-strip] [data-page-index="1"]'));await waitForSave(page);p=await loadProject(p.id);assert.equal(p.draft.slides[1].canvas.objects[0].id,firstId);
  await page.locator('[data-command=overview]:visible').first().click();assert.equal(await page.locator('[data-cs=overview] [data-page-index]').count(),2);
  assert.deepEqual(errors,[]);await page.close();
});

test('AI 文字建议先预览，接受才修改并保留位置与绑定，放弃不改稿', {timeout:30000}, async()=>{
  let p=await action('canvas_new',{title:'AI选区试用'});const title=p.draft.slides[0].canvas.objects.find(o=>o.binding==='title');
  const page=await browser.newPage({viewport:{width:1600,height:1000}});page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api',async route=>{
    const body=route.request().postDataJSON();if(body.action!=='canvas_text_proposal')return route.continue();
    assert.equal(body.args.objectId,title.id);await route.fulfill({json:{data:{text:'从灵感到设计'}}});
  });
  await page.goto(origin);await page.locator(`[data-open="${p.id}"]`).click();await page.locator('canvas.upper-canvas').waitFor();await page.locator('[data-cs=tab-layers]').click();await page.locator('[data-select="'+p.draft.slides[0].canvas.objects.find(o=>o.binding==='title').id+'"]').click();await page.locator('[data-panel=ai]').click();await page.locator('[data-cs=selection-prompt]').fill('改成更清楚的标题');await page.locator('[data-command=ai-selection]').click();await page.locator('[data-cs=ai-proposal]').waitFor({state:'visible'});
  assert.equal((await loadProject(p.id)).draft.slides[0].title,'AI选区试用');await page.locator('[data-command=ai-reject]').click();assert.equal((await loadProject(p.id)).draft.slides[0].title,'AI选区试用');
  await page.locator('[data-command=ai-selection]').click();await page.locator('[data-command=ai-accept]').click();await waitForSave(page);p=await loadProject(p.id);const rewritten=p.draft.slides[0].canvas.objects.find(o=>o.id===title.id);assert.equal(rewritten.text,'从灵感到设计');assert.equal(rewritten.binding,'title');assert.equal(rewritten.left,title.left);assert.equal(rewritten.angle,title.angle);
  await page.locator('[data-cs=undo]').click();await waitForSave(page);assert.equal((await loadProject(p.id)).draft.slides[0].title,'AI选区试用');assert.deepEqual(errors,[]);await page.close();
});

test('低缩放按高分屏密度直接绘制，切换屏幕密度不重建画布或丢失文字', {timeout:90000}, async()=>{
  const context=await browser.newContext({viewport:{width:1500,height:1000},deviceScaleFactor:2}),page=await context.newPage();page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  let p=await action('canvas_new',{title:'小比例也要清晰'}),draft=structuredClone(p.draft);
  draft.slides[0].canvas.objects.push({type:'Group',id:'density-group',name:'分层文字组',left:100,top:850,width:800,height:200,objects:[{type:'Textbox',id:'density-text',name:'组内文字',left:-380,top:-80,width:750,height:100,text:'中文 Aa 123 · 保持清晰',fontFamily:'PingFang SC',fontSize:48,fill:'#263d31',styles:[{start:0,end:2,style:{fontWeight:'bold',underline:true}}]}]});
  p=await edit(p,draft);
  try {
    await page.goto(origin);await page.locator(`[data-open="${p.id}"]`).click();await page.locator('canvas.upper-canvas').waitFor();
    const runtime=await fs.readFile(new URL('../web/canvas-runtime.js',import.meta.url),'utf8');await page.addScriptTag({content:runtime.replace(/^export /gm,'')+'\nwindow.densityReferenceRuntime=createCanvasRuntime(fabric);'});
    await fs.mkdir('test-results',{recursive:true});
    for(const height of [740,960]){
      await page.setViewportSize({width:1512,height});await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      const layout=await page.evaluate(()=>({height:innerHeight,footer:document.querySelector('.cs-pages').getBoundingClientRect().bottom,strip:document.querySelector('.cs-page-strip').getBoundingClientRect().bottom,canvas:document.querySelector('canvas.lower-canvas').getBoundingClientRect().bottom,stripTop:document.querySelector('.cs-page-strip').getBoundingClientRect().top}));
      assert.ok(layout.footer<=layout.height);assert.ok(layout.strip<=layout.height);assert.ok(layout.canvas<=layout.stripTop);
    }
    await page.setViewportSize({width:1500,height:1000});
    for(const zoom of ['fit','0.2','0.35','0.5','1']) {
      await page.locator('[data-cs=zoom]').selectOption(zoom);await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      const metrics=await page.locator('canvas.lower-canvas').evaluate(el=>{const r=el.getBoundingClientRect();return {width:el.width,height:el.height,cssWidth:r.width,cssHeight:r.height,x:r.x,y:r.y,dpr:Math.max(2,window.devicePixelRatio)};});
      assert.equal(metrics.dpr,2);assert.equal(metrics.width,metrics.cssWidth*2);assert.equal(metrics.height,metrics.cssHeight*2);assert.equal(metrics.cssWidth/metrics.cssHeight,.75);
      assert.ok(Math.abs(metrics.x*2-Math.round(metrics.x*2))<.02);assert.ok(Math.abs(metrics.y*2-Math.round(metrics.y*2))<.02);
      // Independent full-resolution vector render at the same physical size: no CSS enlargement or low-res intermediate bitmap.
      const images=await page.evaluate(async({doc,m})=>{const reference=new fabric.StaticCanvas(document.createElement('canvas'),{width:m.width,height:m.height,enableRetinaScaling:false});try{await window.densityReferenceRuntime.load(reference,doc,()=>{throw Error('No images expected');});reference.setZoom(m.cssWidth/1080*m.dpr);reference.renderAll();return {screen:document.querySelector('canvas.lower-canvas').toDataURL(),reference:reference.lowerCanvasEl.toDataURL()};}finally{await reference.dispose();}},{doc:p.draft.slides[0].canvas,m:metrics});
      const screen=Buffer.from(images.screen.split(',')[1],'base64'),reference=Buffer.from(images.reference.split(',')[1],'base64');assert.equal(Buffer.compare(await sharp(screen).raw().toBuffer(),await sharp(reference).raw().toBuffer()),0,`DPR 2 / ${zoom} 应与原生像素直接绘制一致`);
      if(zoom==='fit'||zoom==='0.5')await fs.writeFile(`test-results/canvas-crisp-${zoom}.png`,screen);
    }
    const exported=await sharp(await png(p)).metadata();assert.equal(exported.width,1080);assert.equal(exported.height,1440);
    await page.locator('[data-cs=zoom]').selectOption('0.5');await page.evaluate(()=>{window.densityCanvasRef=document.querySelector('canvas.lower-canvas');});
    const session=await context.newCDPSession(page);
    for(const density of [1.25,1]) {
      await session.send('Emulation.setDeviceMetricsOverride',{width:1500,height:1000,deviceScaleFactor:density,mobile:false});await page.waitForFunction(d=>{const c=document.querySelector('canvas.lower-canvas');return window.devicePixelRatio===d&&c.width===540*Math.max(2,d)&&c.height===720*Math.max(2,d);},density).catch(async error=>{console.error('density diagnostics',await page.evaluate(()=>{const c=document.querySelector('canvas.lower-canvas');return {dpr:Math.max(2,window.devicePixelRatio),width:c.width,height:c.height,css:c.getBoundingClientRect().toJSON(),selected:document.querySelector('[data-cs=zoom]').value};}));throw error;});
      assert.equal(await page.evaluate(()=>window.densityCanvasRef===document.querySelector('canvas.lower-canvas')),true);
    }
    await page.locator('[data-cs=add-text]').click();await page.locator('canvas.upper-canvas').dblclick({position:{x:250*.5,y:430*.5}});await page.keyboard.press('ControlOrMeta+A');await page.keyboard.insertText('缩放后');
    await session.send('Emulation.setDeviceMetricsOverride',{width:1500,height:1000,deviceScaleFactor:2,mobile:false});await page.waitForFunction(()=>document.querySelector('canvas.lower-canvas').width===1080);await page.keyboard.insertText('仍能编辑');await page.keyboard.press('Escape');
    await waitForSave(page);p=await loadProject(p.id);assert.equal(p.draft.slides[0].canvas.objects.at(-1).text,'缩放后仍能编辑');assert.deepEqual(errors,[]);
  } finally {await context.close();}
});

test('小控制点、画布外取消选择与悬浮参数编辑不破坏选区和输入', {timeout:60000}, async()=>{
  const context=await browser.newContext({viewport:{width:1700,height:1150},deviceScaleFactor:2}),page=await context.newPage();page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  let p=await action('canvas_new',{title:'精细交互验证'});
  try {
    await page.goto(origin);await page.locator(`[data-open="${p.id}"]`).click();await page.locator('canvas.upper-canvas').waitFor();
    await page.waitForFunction(()=>window.testEditor && !window.testEditor.closed);
    await page.setViewportSize({width:1064,height:780});await page.locator('[data-cs=tab-layers]').click();await page.locator('[data-select="'+p.draft.slides[0].canvas.objects.find(o=>o.binding==='title').id+'"]').click();await page.locator('[data-command=opacity]').click();
    const smallCanvas=await page.locator('canvas.upper-canvas').boundingBox(),popover=await page.locator('[data-cs=popover]').boundingBox(),title=p.draft.slides[0].canvas.objects.find(o=>o.binding==='title'),scale=smallCanvas.width/1080,titleHeight=Number(await page.locator('[data-property=displayHeight]').inputValue());
    const selected={left:smallCanvas.x+title.left*scale,right:smallCanvas.x+(title.left+title.width)*scale,top:smallCanvas.y+title.top*scale,bottom:smallCanvas.y+(title.top+titleHeight)*scale};
    assert.ok(!(popover.x<selected.right&&popover.x+popover.width>selected.left&&popover.y<selected.bottom&&popover.y+popover.height>selected.top),'窄窗口的参数浮层应避开选中的标题');
    await page.keyboard.press('Escape');await page.setViewportSize({width:1700,height:1150});
    await page.locator('[data-panel=assets]').click();await page.locator('[data-cs=add-rect]').click();await page.locator('[data-cs=zoom]').selectOption('0.5');
    await waitForSave(page);p=await loadProject(p.id);const rect=p.draft.slides[0].canvas.objects.at(-1),revision=p.revision;
    const stage=await page.locator('.cs-stage').boundingBox(),dock=await page.locator('[data-cs=context-dock]').boundingBox(),quick=await page.locator('[data-cs=floating]').boundingBox(),canvas=await page.locator('canvas.upper-canvas').boundingBox();
    assert.equal(await page.locator('.cs-workspace > .cs-toolbar').count(),0);assert.ok(dock.y>=stage.y+8&&dock.x>=stage.x&&dock.x+dock.width<=stage.x+stage.width);assert.ok(quick.y+quick.height<canvas.y+rect.top*.5||quick.y>canvas.y+(rect.top+rect.height)*.5,'快捷条不应遮挡选中的元素');
    // Measure the outside half of the pink 11 CSS-pixel handle at DPR 2, including its antialiased border.
    const corner=await page.locator('canvas.lower-canvas').evaluate((el,{x,y})=>{const dpr=window.devicePixelRatio,c=el.getContext('2d'),pixels=c.getImageData(Math.round(x*dpr)-30,Math.round(y*dpr)-30,30,30).data;let count=0,extent=0;for(let py=0;py<30;py++)for(let px=0;px<30;px++){const i=(py*30+px)*4;if(pixels[i]>220&&pixels[i+1]<125&&pixels[i+2]<160){count++;extent=Math.max(extent,(30-px)/dpr,(30-py)/dpr);}}return {count,extent};},{x:rect.left*.5,y:rect.top*.5});
    assert.ok(corner.count>0);assert.ok(corner.extent<=7,`控制点实际半径 ${corner.extent}px`);
    const clickGray=async()=>{const wrap=await page.locator('[data-cs=canvas-wrap]').boundingBox();await page.mouse.click(wrap.x+8,wrap.y+wrap.height/2);};
    await clickGray();await page.locator('[data-cs=context-dock]').waitFor({state:'hidden'});assert.equal(await page.locator('[data-cs=floating]').isVisible(),false);assert.equal((await loadProject(p.id)).revision,revision,'仅取消选择不能改稿');
    await page.locator('[data-cs=tab-layers]').click();await page.getByRole('button',{name:'◯ 装饰元素',exact:true}).click();await page.locator('[data-command=opacity]').click();await page.locator('[data-cs=popover] [data-property=opacity]').fill('0.65');assert.equal(await page.locator('[data-cs=opacity-slider]').inputValue(),'65');
    await page.keyboard.press('Escape');assert.equal(await page.locator('[data-cs=popover]').isVisible(),false);assert.equal(await page.locator('[data-cs=context-dock]').isVisible(),true);await waitForSave(page);assert.equal((await loadProject(p.id)).draft.slides[0].canvas.objects.find(o=>o.id===rect.id).opacity,.65);
    await page.locator('[data-cs=add-text]').click();await page.locator('canvas.upper-canvas').dblclick({position:{x:250*.5,y:430*.5}});await page.keyboard.press('ControlOrMeta+A');await page.keyboard.insertText('浮层编辑文字');await page.keyboard.press('ControlOrMeta+A');await page.keyboard.press('ArrowLeft');await page.keyboard.press('Shift+ArrowRight');await page.keyboard.press('Shift+ArrowRight');await page.locator('[data-format=underline]').click();
    await page.locator('[data-command=spacing]').click();await page.locator('[data-cs=popover] [data-property=lineHeight]').fill('1.7');await clickGray();assert.equal(await page.locator('[data-cs=context-dock]').isVisible(),false);assert.equal(await page.locator('[data-cs=popover]').isVisible(),false);
    await waitForSave(page);p=await loadProject(p.id);const text=p.draft.slides[0].canvas.objects.at(-1);assert.equal(text.text,'浮层编辑文字');assert.equal(text.lineHeight,1.7);assert.deepEqual(text.styles,[{start:0,end:2,style:{underline:true}}]);
    await page.locator('[data-command=page-settings]').click();await page.locator('[data-cs=popover]').waitFor({state:'visible'});const color=page.getByLabel('画布底色',{exact:true});
    assert.equal(await color.inputValue(),p.draft.slides[0].canvas.background);
    await color.fill('#386050');await waitForSave(page);
    assert.equal((await loadProject(p.id)).draft.slides[0].canvas.background,'#386050');assert.deepEqual(errors,[]);
  } finally {await context.close();}
});

test('画布键盘支持删除、撤销重做、复制、编组、排列与连续微调', {timeout:90000}, async()=>{
  const page=await browser.newPage({viewport:{width:1700,height:1150}});page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  let p=await action('canvas_new',{title:'快捷键交互回归'});const base=p.draft.slides[0].canvas.objects.length;
  const saved=async()=>{await page.keyboard.press('ControlOrMeta+s');await waitForSave(page);p=await loadProject(p.id);return p.draft.slides[0].canvas.objects;};
  try {
    await page.goto(origin);await page.locator(`[data-open="${p.id}"]`).click();await page.locator('canvas.upper-canvas').waitFor();
    await page.locator('[data-panel=assets]').click();await page.locator('[data-cs=add-rect]').click();await page.locator('[data-cs=zoom]').selectOption('0.5');let objects=await saved(),rect=objects.at(-1);const start={left:rect.left,top:rect.top};assert.equal(objects.length,base+1);
    await page.locator('canvas.upper-canvas').click({position:{x:(rect.left+80)*.5,y:(rect.top+80)*.5}});assert.equal(await page.evaluate(()=>document.activeElement.dataset.cs),'canvas-wrap');
    // Reproduce the original focus-on-body case, independently of our new focusable stage.
    await page.evaluate(()=>document.activeElement.blur());await page.keyboard.press('Backspace');assert.equal((await saved()).length,base);
    await page.keyboard.press('ControlOrMeta+z');assert.equal((await saved()).length,base+1);
    await page.keyboard.press('ControlOrMeta+Shift+z');assert.equal((await saved()).length,base);
    await page.keyboard.press('ControlOrMeta+z');await saved();await page.locator('[data-cs=tab-layers]').click();await page.getByRole('button',{name:'◯ 装饰元素',exact:true}).click();
    await page.keyboard.press('Delete');assert.equal((await saved()).length,base);
    await page.keyboard.press('ControlOrMeta+z');await saved();await page.getByRole('button',{name:'◯ 装饰元素',exact:true}).click();
    await page.keyboard.down('ArrowRight');await page.keyboard.down('ArrowRight');await page.keyboard.down('ArrowRight');await page.keyboard.up('ArrowRight');await page.keyboard.press('Shift+ArrowDown');objects=await saved();rect=objects.find(o=>o.id===rect.id);assert.equal(Math.round(rect.left),start.left+3);assert.equal(Math.round(rect.top),start.top+10);
    await page.keyboard.press('ControlOrMeta+z');objects=await saved();assert.equal(Math.round(objects.find(o=>o.id===rect.id).top),start.top);
    await page.keyboard.press('ControlOrMeta+z');objects=await saved();assert.equal(Math.round(objects.find(o=>o.id===rect.id).left),start.left,'长按微调只占一步撤销');
    await page.getByRole('button',{name:'◯ 装饰元素',exact:true}).click();await page.keyboard.press('ControlOrMeta+d');objects=await saved();assert.equal(objects.length,base+2);assert.notEqual(objects.at(-1).id,rect.id);assert.equal(objects.at(-1).binding,undefined);
    const copyId=objects.at(-1).id;await page.keyboard.press('ControlOrMeta+[');objects=await saved();assert.ok(objects.findIndex(o=>o.id===copyId)<objects.findIndex(o=>o.id===rect.id));
    await page.keyboard.press('ControlOrMeta+Shift+]');objects=await saved();assert.equal(objects.at(-1).id,copyId);
    await page.keyboard.press('ControlOrMeta+a');await page.keyboard.press('ControlOrMeta+g');objects=await saved();assert.ok(objects.some(o=>o.type==='Group'));
    await page.keyboard.press('ControlOrMeta+Shift+g');objects=await saved();assert.equal(objects.length,base+2);assert.ok(!objects.some(o=>o.type==='Group'));
    await page.keyboard.press('Escape');assert.equal(await page.locator('[data-cs=floating]').isVisible(),false);
    await page.getByRole('button',{name:'画布快捷键',exact:true}).click();assert.equal(await page.getByRole('dialog',{name:'画布快捷键'}).isVisible(),true);await page.keyboard.press('Delete');await page.keyboard.press('Escape');assert.equal(await page.getByRole('dialog',{name:'画布快捷键'}).isVisible(),false);
    assert.deepEqual(errors,[]);
  } finally {await page.close();}
});

test('鼠标留在原地时，删除文字或图片会立即清除悬停框', {timeout:30000}, async()=>{
  const page=await browser.newPage({viewport:{width:1700,height:1150}});
  try{
    let project=await action('canvas_new',{title:'删除悬停框'});
    const pixels=await sharp({create:{width:200,height:120,channels:3,background:'#759377'}}).png().toBuffer();
    const upload=await action('background_upload',{id:project.id,revision:project.revision,name:'测试图片',data:pixels.toString('base64')});
    project=upload.project;
    const draft=structuredClone(project.draft);
    draft.slides[0].canvas.objects=[
      {type:'Textbox',id:'hover-text',left:100,top:100,width:320,text:'删除这段文字',fontSize:36},
      {type:'Image',id:'hover-image',left:100,top:300,width:200,height:120,assetRef:{kind:'design',id:upload.asset.id}},
    ];
    await edit(project,draft);
    await page.goto(origin+'/?work='+project.id+'&step=canvas');
    await page.locator('canvas.upper-canvas').waitFor();
    await page.locator('[data-cs=zoom]').selectOption('0.5');
    await page.waitForFunction(()=>window.testEditor&&!window.testEditor.loading);
    const outline=page.locator('.cs-hover-outline');
    for(const [id,key] of [['hover-text','Delete'],['hover-image','Backspace']]){
      const point=await page.evaluate(id=>{
        const {canvas,tools}=window.testEditor;
        const target=tools.find(id);
        const center=target.getCenterPoint().transform(canvas.viewportTransform);
        const bounds=canvas.upperCanvasEl.getBoundingClientRect();
        return {x:bounds.left+center.x,y:bounds.top+center.y};
      },id);
      await page.mouse.move(point.x,point.y);
      await outline.waitFor({state:'attached'});
      await page.mouse.down();
      await page.mouse.up();
      await page.waitForFunction(id=>window.testEditor.canvas.getActiveObject()?.id===id,id);
      await page.keyboard.press(key);
      await page.waitForFunction(id=>!window.testEditor.tools.find(id),id);
      await outline.waitFor({state:'detached',timeout:1000});
    }
    await waitForSave(page);
    assert.deepEqual((await loadProject(project.id)).draft.slides[0].canvas.objects,[]);
  }finally{await page.close();}
});

test('文字输入、中文输入法与编辑器外焦点隔离；剪贴板复制保留分层且不复用绑定', {timeout:90000}, async()=>{
  const context=await browser.newContext({viewport:{width:1700,height:1150},permissions:['clipboard-read','clipboard-write']}),page=await context.newPage();page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  let p=await action('canvas_new',{title:'输入与剪贴板验证'});
  const saved=async()=>{await waitForSave(page);p=await loadProject(p.id);return p.draft.slides[0].canvas.objects;};
  try {
    await page.goto(origin);await page.locator(`[data-open="${p.id}"]`).click();await page.locator('canvas.upper-canvas').waitFor();await page.locator('[data-cs=zoom]').selectOption('0.5');
    await page.waitForFunction(()=>window.testEditor && !window.testEditor.closed && !window.testEditor.loading);
    await page.locator('[data-cs=add-text]').click();
    await page.waitForFunction(()=>window.testEditor.canvas.getActiveObject()?.text==='双击修改文字');
    await page.locator('[data-cs=canvas-wrap]').press('Enter');await page.waitForFunction(()=>window.testEditor.canvas.getActiveObject()?.isEditing && document.activeElement===window.testEditor.canvas.getActiveObject().hiddenTextarea);await page.keyboard.press('ControlOrMeta+a');await page.keyboard.insertText('中文编辑ABC');await page.keyboard.press('Backspace');await page.keyboard.press('ControlOrMeta+a');await page.keyboard.press('ControlOrMeta+b');await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Escape');let objects=await saved(),text=objects.at(-1);assert.equal(text.text,'中文编辑AB');assert.equal(text.styles[0].style.fontWeight,'bold');
    await page.locator('[data-cs=canvas-wrap]').focus();await page.keyboard.press('Enter');await page.keyboard.insertText('原文');await page.keyboard.insertText('修改');await page.keyboard.press('ControlOrMeta+z');await page.keyboard.press('Escape');objects=await saved();assert.ok(objects.at(-1).text!=='原文修改','文字编辑中保留浏览器撤销');
    await page.locator('[data-cs=tab-layers]').click();await page.locator('[data-select="'+p.draft.slides[0].canvas.objects.find(o=>o.binding==='title').id+'"]').click();const initial=objects.length;
    await page.locator('[data-cs=canvas-wrap]').evaluate(el=>{el.focus();el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));el.dispatchEvent(new KeyboardEvent('keydown',{key:'Backspace',bubbles:true,cancelable:true}));el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));});assert.equal((await saved()).length,initial);
    // A focused project header outside the canvas must not delete its retained selection.
    await page.locator('.cs-header').evaluate(el=>{const outside=document.createElement('button');outside.id='outside-shortcut-test';outside.textContent='外部控件';document.body.append(outside);outside.focus();});await page.keyboard.press('Delete');assert.equal((await saved()).length,initial);
    await page.locator('[data-select="'+p.draft.slides[0].canvas.objects.find(o=>o.binding==='title').id+'"]').click();
    // Native copy/cut/paste events use the system clipboard; text input remains native.
    await page.evaluate(()=>{window.clipboardEvents=[];for(const name of ['copy','cut','paste'])document.addEventListener(name,e=>window.clipboardEvents.push({name,target:e.target.outerHTML?.slice(0,120),types:[...e.clipboardData.types],plain:e.clipboardData.getData('text/plain'),token:e.clipboardData.getData('application/x-content-studio-selection'),prevented:e.defaultPrevented}));});
    await page.keyboard.press('ControlOrMeta+c');await page.keyboard.press('ControlOrMeta+v');await page.waitForFunction(n=>document.querySelectorAll('[data-cs=layers] [data-layer-id]').length===n,initial+1).catch(async error=>{console.error('clipboard diagnostics',await page.evaluate(()=>({events:window.clipboardEvents,rows:document.querySelectorAll('[data-cs=layers] [data-layer-id]').length,error:document.querySelector('[data-cs=error]').textContent})));throw error;});objects=await saved();assert.equal(objects.length,initial+1);assert.equal(objects.at(-1).text,'输入与剪贴板验证');assert.equal(objects.at(-1).binding,undefined);
    const pasted=objects.at(-1).id;await page.keyboard.press('ControlOrMeta+x');assert.equal((await saved()).length,initial);await page.keyboard.press('ControlOrMeta+v');await page.waitForFunction(n=>document.querySelectorAll('[data-cs=layers] [data-layer-id]').length===n,initial+1);objects=await saved();assert.equal(objects.length,initial+1);assert.ok(!objects.some(o=>o.id===pasted));
    await page.keyboard.press('ControlOrMeta+z');assert.equal((await saved()).length,initial);await page.keyboard.press('ControlOrMeta+z');assert.equal((await saved()).length,initial+1);
    await page.locator('[data-panel=assets]').click();const search=page.locator('[data-cs=asset-search]');await search.fill('正常输入框');await search.press('Backspace');assert.equal(await search.inputValue(),'正常输入');await page.keyboard.press('ControlOrMeta+s');await waitForSave(page);assert.equal((await loadProject(p.id)).draft.title,p.draft.title);assert.equal((await loadProject(p.id)).draft.slides[0].canvas.objects.length,initial+1);
    assert.deepEqual(errors,[]);
  } finally {await context.close();}
});

test('跨页粘贴保留图片和旋转群组；组内删除、锁定与重新挂载隔离', {timeout:90000}, async()=>{
  const context=await browser.newContext({viewport:{width:1700,height:1150},permissions:['clipboard-read','clipboard-write']}),page=await context.newPage();page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  let p=await action('canvas_new',{title:'跨页剪贴板'});const image=await sharp({create:{width:80,height:60,channels:3,background:'#c67d61'}}).png().toBuffer();const upload=await action('background_upload',{id:p.id,revision:p.revision,name:'剪贴板测试图',data:image.toString('base64')});p=upload.project;
  const draft=structuredClone(p.draft);draft.slides[0].canvas.objects=[{type:'Rect',id:'keyboard-locked',name:'锁定色块',left:0,top:0,width:1080,height:1440,fill:'#faf5ec',locked:true},{type:'Group',id:'keyboard-group',name:'可复制群组',left:150,top:300,width:600,height:200,angle:15,scaleX:1.2,scaleY:1.2,opacity:.8,objects:[{type:'Textbox',id:'keyboard-child',name:'组内标题',left:-260,top:-70,width:380,text:'保留分层',fontSize:48,fontFamily:'PingFang SC',fill:'#302d29',binding:'title'},{type:'Image',id:'keyboard-image',name:'组内图片',left:160,top:-30,width:80,height:60,assetRef:{kind:'design',id:upload.asset.id}}]}];p=await edit(p,draft);
  const saved=async()=>{await waitForSave(page);p=await loadProject(p.id);return p;};
  try {
    await page.goto(origin);await page.locator(`[data-open="${p.id}"]`).click();await page.locator('canvas.upper-canvas').waitFor();await page.locator('[data-cs=tab-layers]').click();await page.getByRole('button',{name:'◯ 锁定色块',exact:true}).click();await page.keyboard.press('Backspace');p=await loadProject(p.id);assert.equal(p.draft.slides[0].canvas.objects.length,2);
    await page.keyboard.press('ControlOrMeta+a');await page.keyboard.press('ControlOrMeta+c');await page.locator('[data-cs=add-page]').click();await page.keyboard.press('ControlOrMeta+v');await page.waitForFunction(()=>document.querySelectorAll('[data-cs=layers] [data-layer-id]').length===1);await saved();
    assert.equal(p.draft.slides.length,2);const group=p.draft.slides[1].canvas.objects[0];assert.equal(group.type,'Group');assert.equal(group.angle,15);assert.equal(group.scaleX,1.2);assert.equal(group.opacity,.8);assert.equal(group.objects.length,2);assert.deepEqual(group.objects.find(o=>o.type==='Image').assetRef,{kind:'design',id:upload.asset.id});assert.equal(group.objects.find(o=>o.type==='Textbox').binding,undefined);assert.ok(![group.id,...group.objects.map(o=>o.id)].some(id=>id.startsWith('keyboard-')));
    await page.locator(`[data-expand="${group.id}"]`).click();await page.getByRole('button',{name:'T 保留分层',exact:true}).click();await page.keyboard.press('Delete');await saved();assert.equal(p.draft.slides[1].canvas.objects[0].objects.length,1);await page.getByRole('button',{name:'▧ 组内图片',exact:true}).click();await page.keyboard.press('Backspace');await saved();assert.equal(p.draft.slides[1].canvas.objects.length,0);assert.equal(await page.locator('[data-cs=group-crumb]').isVisible(),false);
    // Unmount the editor, then ensure stale global listeners cannot delete a new instance's selection twice.
    await page.locator('[data-step="3"]').click();await page.locator('[data-step="2"]').click();await page.locator('canvas.upper-canvas').waitFor();await page.getByRole('button',{name:'编辑第 2 页',exact:true}).click();await page.locator('[data-cs=add-text]').click();await page.keyboard.press('ControlOrMeta+d');await page.waitForFunction(()=>document.querySelectorAll('[data-cs=layers] [data-layer-id]').length===2);await saved();assert.equal(p.draft.slides[1].canvas.objects.length,2);await page.keyboard.press('Delete');await saved();assert.equal(p.draft.slides[1].canvas.objects.length,1);await page.keyboard.press('ControlOrMeta+z');await saved();assert.equal(p.draft.slides[1].canvas.objects.length,2);assert.equal(p.draft.slides[0].canvas.objects.length,2);assert.deepEqual(errors,[]);
  } finally {await context.close();}
});

test('任意作品可搜索素材库并插入，保存来源和授权', {timeout:60000}, async()=>{
  const id='a'.repeat(64),root=path.join(process.env.CONTENT_STUDIO_HOME,'personal-assets');
  await fs.mkdir(root,{recursive:true});
  const item={id,name:'风景预览',category:'图片',tags:'山野',author:'素材作者',source:'https://example.com/photo',license:'CC0',licenseUrl:'https://creativecommons.org/publicdomain/zero/1.0/'};
  const png=await sharp({create:{width:80,height:60,channels:4,background:'#559966'}}).png().toBuffer();
  await Promise.all([fs.writeFile(path.join(root,'catalog.json'),JSON.stringify([item,...Array.from({length:26},(_,i)=>({...item,name:'风景样本 '+i}))])),fs.writeFile(path.join(root,id+'.png'),png),fs.writeFile(path.join(root,id+'.thumb.png'),png)]);
  const work=await action('canvas_new',{title:'跨作品素材验证'});
  const page=await browser.newPage({viewport:{width:1600,height:1000}});
  try{
    await page.goto(origin+'/?work='+work.id+'&step=canvas');
    await page.locator('[data-panel=assets]').click();
    await page.locator('[data-category=图片]').click();
    await page.locator('[data-cs=asset-search]').fill('山野');
    const cards=page.locator('[data-cs=asset-list] > div > button');
    await cards.nth(23).waitFor();
    assert.equal(await cards.count(),24);
    await page.locator('.cs-left').evaluate(drawer=>{drawer.scrollTop=drawer.scrollHeight;});
    await cards.nth(26).waitFor();
    assert.equal(await page.getByText('下一页',{exact:true}).count(),0);
    assert.equal(await page.locator('[data-cs=asset-list]').getByText('来源与授权',{exact:true}).count(),0);
    assert.deepEqual(await page.locator('[data-cs=asset-category] button').allTextContents(),['项目','插画','照片','动效','形状']);
    const alignment=await page.locator('.cs-asset-search').evaluate(label=>{
      const icon=label.querySelector('svg').getBoundingClientRect();
      const input=label.querySelector('input').getBoundingClientRect();
      return icon.right<=input.left&&Math.abs(icon.y+icon.height/2-input.y-input.height/2)<1;
    });
    assert.equal(alignment,true);
    const card=cards.filter({hasText:'风景预览'});
    await card.click();
    await page.waitForFunction(name=>window.testEditor.canvas.getObjects().some(o=>o.name===name && o.assetRef?.kind==='design'),item.name);
    await waitForSave(page);
    const saved=await loadProject(work.id),asset=saved.designAssets.find(a=>a.name===item.name);
    assert.equal(asset.attribution.source,item.source);
    assert.equal(asset.attribution.license,item.license);
    assert.ok(saved.draft.slides[0].canvas.objects.some(o=>o.assetRef?.id===asset.id));
  }finally{await page.close();}
});

test('素材库动效插入后播放，预览和导出保留多帧', {timeout:90000}, async()=>{
  const {encodeAnimation}=await import('../server/animated-image.js');
  const id='b'.repeat(64),root=path.join(process.env.CONTENT_STUDIO_HOME,'personal-assets');
  const raw=async background=>sharp({create:{width:120,height:120,channels:4,background}}).raw().toBuffer();
  const red=await raw('#ff0000'),blue=await raw('#0000ff');
  const webp=await encodeAnimation([red,blue],120,120,[300,300]);
  const png=await sharp(red,{raw:{width:120,height:120,channels:4}}).png().toBuffer();
  await fs.mkdir(root,{recursive:true});
  await fs.writeFile(path.join(root,'catalog.json'),JSON.stringify([{id,category:'动效',name:'红蓝动效',previewFormat:'webp',author:'fixture',source:'https://example.com/motion',license:'CC0'}]));
  await fs.writeFile(path.join(root,id+'.png'),png);
  await fs.writeFile(path.join(root,id+'.webp'),webp);
  const p=await action('canvas_new',{title:'动画验证'});
  const page=await browser.newPage({viewport:{width:1600,height:1000}});
  try{
    await page.goto(origin+'/?work='+p.id+'&step=canvas');
    await page.locator('[data-panel=assets]').click();
    await page.locator('[data-category=动效]').click();
    let releaseMotion;
    const motionGate=new Promise(resolve=>{releaseMotion=resolve;});
    await page.route('**/api',async route=>{
      const request=route.request().postDataJSON();
      if(request?.action==='canvas_asset')await motionGate;
      await route.continue();
    });
    await page.getByRole('button',{name:'红蓝动效',exact:true}).click();
    await page.waitForFunction(()=>{
      const canvas=document.querySelector('canvas.lower-canvas');
      const [r,,b]=canvas.getContext('2d').getImageData(Math.round(canvas.width*210/1080),Math.round(canvas.height*300/1440),1,1).data;
      return r>180&&b<70;
    });
    releaseMotion();
    const plays=()=>page.evaluate(async()=>{
      const canvas=document.querySelector('canvas.lower-canvas');
      const context=canvas.getContext('2d');
      const x=Math.round(canvas.width*210/1080),y=Math.round(canvas.height*300/1440);
      const colors=new Set();
      for(let i=0;i<25;i++){
        const [r,g,b]=context.getImageData(x,y,1,1).data;
        if(r>180&&b<70)colors.add('red');
        if(b>180&&r<70)colors.add('blue');
        if(colors.size===2)return true;
        await new Promise(resolve=>setTimeout(resolve,40));
      }
      return false;
    });

    assert.equal(await plays(),true);

    await waitForSave(page);
    await page.reload();await page.locator('canvas.upper-canvas').waitFor();
    assert.equal(await plays(),true);
    const preview=await action('preview',{id:p.id});
    assert.match(preview.images[0].dataUrl,/^data:image\/webp/);
    const current=await loadProject(p.id);
    const exported=await action('save',{id:p.id,revision:current.revision});
    const file=path.join(exported.exportPath,'01.webp');
    const animated=await sharp(file,{animated:true}).metadata();
    assert.ok(animated.pages>=2);
    await fs.access(path.join(exported.exportPath,'01.png'));
  }finally{await page.close();}
});

test('重排图标可打开预览，自动保存写入本机并在刷新后保留', {timeout:30000}, async () => {
  const work=await action('canvas_new',{title:'画布手动保存验证'});
  const page=await browser.newPage({viewport:{width:1200,height:850}});
  try {
    await page.goto(origin+'/?work='+work.id+'&step=canvas');
    const reflow=page.locator('[data-cs=reflow]');
    await reflow.click();
    const dialog=page.getByRole('dialog',{name:'按新比例重新排版'});
    await dialog.waitFor();
    const help=dialog.getByText('保留原有风格、文字和图片，按当前比例重新布局。',{exact:true});
    assert.equal(await help.evaluate(el=>getComputedStyle(el).fontWeight),'400');
    assert.equal(await reflow.locator('svg').count(),1);
    await dialog.locator('[data-tpl-close]').click();
    assert.equal(await page.locator('[data-cs=save]').count(),0);
    const [response]=await Promise.all([
      page.waitForResponse(r=>r.url().endsWith('/api')&&r.request().postDataJSON().action==='edit'),
      page.locator('[data-cs=add-text]').click(),
    ]);
    assert.ok(response.ok());
    const stored=await loadProject(work.id);
    assert.equal(stored.draft.slides[0].canvas.objects.length,work.draft.slides[0].canvas.objects.length+1);
    const [loaded]=await Promise.all([
      page.waitForResponse(r=>r.url().endsWith('/api')&&r.request().postDataJSON().action==='get'&&r.request().postDataJSON().args.id===work.id),
      page.reload(),
    ]);
    assert.deepEqual((await loaded.json()).data.draft.slides[0].canvas,stored.draft.slides[0].canvas);
    const tip=page.locator('[data-cs=reflow-tip]');
    const changeRatio=async ratio=>{
      await page.locator('[data-cs=ratio]').click();
      await page.locator(`#canvas-ratio-options [data-picker-option="${ratio}"]`).click();
      await page.locator('[data-cs=ratio]:enabled').waitFor();
    };
    assert.equal(await tip.isVisible(),false);
    const initialBackground=await reflow.evaluate(button=>getComputedStyle(button).backgroundColor);
    await changeRatio('4:5');
    await tip.waitFor({state:'visible'});
    assert.notEqual(await reflow.evaluate(button=>getComputedStyle(button).backgroundColor),initialBackground);
    const buttonBox=await reflow.boundingBox(),tipBox=await tip.boundingBox();
    assert.ok(tipBox.y>=buttonBox.y+buttonBox.height);
    await tip.locator('[data-cs=reflow-dismiss]').click();
    await tip.waitFor({state:'hidden'});
    await changeRatio('16:9');
    await tip.waitFor({state:'visible'});
    await reflow.click();
    await dialog.waitFor();
    await tip.waitFor({state:'hidden'});
    await dialog.locator('[data-tpl-close]').click();
    await changeRatio('4:5');
    await tip.locator('[data-cs=reflow-opt-out]').click();
    await page.reload();
    await changeRatio('16:9');
    assert.equal(await tip.isVisible(),false);
  }finally{await page.close();}
});

test('空白画布直接粘贴文字和图片，选择底色即时重绘', async () => {
  let work = await action('canvas_new', {title:'空白创作'});
  const draft = structuredClone(work.draft);
  draft.slides[0].canvas.objects = [];
  work = await edit(work, draft);
  const page = await browser.newPage();
  try {
    await page.goto(origin+'/?work='+work.id+'&step=canvas');
    await page.locator('canvas.upper-canvas').waitFor();
    assert.equal(await page.locator('[data-cs=empty-hint]').count(),0);
    await page.waitForFunction(()=>window.testEditor && !window.testEditor.loading);
    await page.evaluate(()=>{
      const data = new DataTransfer();
      data.setData('text/plain','剪贴板上的文字');
      document.activeElement.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
    });
    await page.waitForFunction(()=>window.testEditor.canvas.getObjects().some(o=>o.text==='剪贴板上的文字'));
    const image = await sharp({create:{width:30,height:20,channels:3,background:'#bb2233'}}).png().toBuffer();
    let uploads=0;
    page.on('request',request=>{if(request.url()===origin+'/api'&&request.postDataJSON()?.action==='background_upload')uploads++;});
    const paste=()=>page.evaluate(bytes=>{
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array(bytes)],'pasted.png',{type:'image/png'}));
      document.querySelector('[data-cs=canvas-wrap]').dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
    }, [...image]);
    await paste();
    await page.waitForFunction(()=>window.testEditor.canvas.getObjects().some(o=>o.assetRef));
    assert.equal(uploads,0);
    await page.keyboard.press('Delete');
    await waitForSave(page);
    assert.equal(uploads,0);
    await paste();await paste();
    await page.waitForFunction(()=>window.testEditor.canvas.getObjects().filter(o=>o.assetRef).length===2);
    await page.keyboard.press('ControlOrMeta+s');
    await waitForSave(page);
    assert.equal(uploads,1);
    await page.keyboard.press('r');
    await page.waitForFunction(()=>window.testEditor.canvas.getActiveObject()?.type==='rect');
    await page.keyboard.press('1');assert.equal(await page.locator('[data-cs=zoom]').inputValue(),'1');
    await page.keyboard.press('0');assert.equal(await page.locator('[data-cs=zoom]').inputValue(),'fit');
    await page.locator('[data-command=page-settings]').click();
    await page.getByLabel('画布底色',{exact:true}).fill('#386050');
    await page.waitForFunction(()=>{
      const pixel=document.querySelector('canvas.lower-canvas').getContext('2d').getImageData(2,2,1,1).data;
      return pixel[0]===56 && pixel[1]===96 && pixel[2]===80;
    });
    await waitForSave(page);
    const objects=(await loadProject(work.id)).draft.slides[0].canvas.objects;
    assert.equal(objects.length,4);
    assert.deepEqual(objects[1].assetRef,objects[2].assetRef);
    assert.ok(!JSON.stringify(objects).includes('paste-'));
    await page.reload();
    await page.waitForFunction(()=>window.testEditor?.canvas.getObjects().filter(o=>o.assetRef).length===2);
    assert.equal(uploads,1);
  } finally { await page.close(); }
});
