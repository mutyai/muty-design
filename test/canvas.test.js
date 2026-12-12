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
  const work=await action('canvas_new',{title:'Canvas editing test'});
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

test('Canvas validation rejects external links, duplicates and out-of-bounds data and permits editable groups', () => {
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

test('Storage, preview and export preserve the canvas, and layer metadata does not affect publication', async () => {
  let p=await action('canvas_new',{title:'My hometown',templateId:'magazine'});
  assert.equal(p.sources.length,0);assert.equal(p.draft.slides.length,1);
  const initial=publicationContentHash(p), draft=structuredClone(p.draft);
  draft.slides[0].canvas.objects[1].name='New layer name';draft.slides[0].canvas.objects[1].locked=true;
  p=await edit(p,draft);assert.equal(publicationContentHash(p),initial);
  const next=structuredClone(p.draft);next.slides[0].canvas.objects.find((o)=>o.role==='title').text='Back home';
  p=await edit(p,next);assert.notEqual(publicationContentHash(p),initial);
  const changed=await png(p);assert.deepEqual((await sharp(changed).metadata()).width,1080);
  p=await action('undo_edit',{id:p.id,revision:p.revision});assert.equal(publicationContentHash(p),initial);
  p=await action('redo_edit',{id:p.id,revision:p.revision});
  p=await action('save',{id:p.id,revision:p.revision});
  assert.equal(Buffer.compare(await fs.readFile(path.join(p.exportPath,'01.png')),changed),0);
  const saved=JSON.parse(await fs.readFile(path.join(p.exportPath,'draft.json')));
  assert.equal(saved.slides[0].canvas.objects.find((o)=>o.role==='title').text,'Back home');
  const bad=structuredClone(p.draft);bad.slides[0].canvas.objects.push({type:'Image',id:'missing',width:100,height:100,assetRef:{kind:'design',id:'a'.repeat(64)}});
  await assert.rejects(edit(p,bad),{message:"the_canvas_image_is_unavailable"});assert.deepEqual((await action('get',{id:p.id})).draft,p.draft);
});

test('AI background replacement preserves foreground elements, and failed or cancelled jobs leave the original intact', async () => {
  let p=await action('canvas_new',{title:'My hometown',templateId:'magazine'});
  const old=structuredClone(p.draft), slide=old.slides[0];
  const plan={title:'Mountain memories',body:'A stream under a bridge',kicker:'HOME',backgroundPrompt:'misty village, no text',imagePath:'',error:'',backgroundColor:'#23382c',titleColor:'#ffffff',bodyColor:'#ffe58b',titleX:100,titleY:300,titleWidth:850,titleSize:130,titleAngle:-5};
  const result=await generateCanvas(p,{prompt:'My hometown',templateId:'magazine',backgroundOnly:false,generateImage:false,slideIndex:0},undefined,{runDir:'/unused',runner:async(args)=>{assert.equal(args.allowImageGeneration,false);return plan;}});
  const designed=applyCanvasGeneration(slide,result,null);assert.equal(designed.canvas.objects.find((o)=>o.role==='title').text,'Mountain memories');
  const changed=applyCanvasGeneration(slide,{...result,backgroundOnly:true},{assetRef:{kind:'design',id:'a'.repeat(64)},width:1024,height:1536});
  assert.deepEqual(changed.canvas.objects.slice(1),slide.canvas.objects);
  await assert.rejects(generateCanvas(p,{prompt:'test',templateId:'magazine',generateImage:true,slideIndex:0},undefined,{runDir:'/unused',runner:async()=>({...plan,imagePath:'/etc/passwd'})}),{message:"generated_image_outside_trusted_directory"});
  const executable=path.join(process.env.CONTENT_STUDIO_HOME,'fake-codex.cjs');
  await fs.writeFile(executable,`#!/usr/bin/env node\nconst fs=require('fs'); const args=process.argv; setTimeout(()=>{fs.writeFileSync(args[args.indexOf('--output-last-message')+1],JSON.stringify(${JSON.stringify({...plan,error:'Image service unavailable'})}));}, process.env.CANVAS_TEST_DELAY==='yes'?10000:0);`);await fs.chmod(executable,0o700);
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

test('Canvas errors can be dismissed and later failures remain visible', async () => {
  const work = await action('canvas_new', { title: 'Dismiss canvas notice' });
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
  page.setDefaultTimeout(8000);
  let attempts=0;
  try {
    await page.route('**/api', async route => {
      if (route.request().postDataJSON().action !== 'edit') return route.continue();
      attempts++;
      await route.fulfill({ status: 400, json: { error: 'Test save failed' } });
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
      await notice.getByText('Test save failed').waitFor();
      assert.deepEqual(await workspace.boundingBox(),workspaceBefore);
      assert.equal(attempts,(attempt+1)*3);
      await notice.getByRole('button', { name: '\u5173\u95ed\u63d0\u793a' }).click();
      assert.equal(await notice.isVisible(), false);
    }
  } finally {
    await page.close();
  }
});

test('Autosave retries in the background and includes concurrent edits', {timeout:30000}, async()=>{
  const work=await action('canvas_new',{title:'Concurrent autosave'});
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
      await route.fulfill({status:503,json:{error:'Temporarily unavailable'}});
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

test('Fabric preserves Chinese edits across autosave, reopening and export', {timeout:60000}, async () => {
  const page=await browser.newPage({viewport:{width:1500,height:1000}});page.setDefaultTimeout(8000);page.setDefaultNavigationTimeout(10000);const errors=[];page.on('pageerror',(e)=>errors.push(e.message));
  await openNewCanvas(page);
  await page.locator('.canvas-inline').waitFor().catch(async(e)=>{console.error(await page.locator('body').innerText());console.error(errors);throw e;});await page.locator('[data-cs=add-text]').click();
  await page.locator('[data-cs=zoom]').selectOption('0.35');
  await page.locator('canvas.upper-canvas').dblclick({position:{x:250*.35,y:430*.35}});
  await page.keyboard.press('ControlOrMeta+A');await page.keyboard.insertText('\u6eaa\u8fb9\u8001\u6811\u4f34\u7ae5\u5e74');await page.keyboard.press('Escape');
  await page.locator('[data-command=position]').click();await page.locator('[data-property=angle]').fill('12');await page.locator('[data-property=angle]').press('Tab');
  const id=(await action('list'))[0].id;
  await waitForSave(page);
  let saved=await loadProject(id);assert.equal(saved.draft.slides[0].canvas.objects.at(-1).text,'\u6eaa\u8fb9\u8001\u6811\u4f34\u7ae5\u5e74');assert.equal(saved.draft.slides[0].canvas.objects.at(-1).angle,12);
  await page.locator('[data-cs=close]').click();await page.locator('.canvas-inline').waitFor({state:'detached'});
  await page.locator('[data-step="2"]').click();await page.locator('.canvas-inline').waitFor();await page.locator('[data-cs=tab-layers]').click();
  await page.getByRole('button',{name:/\u6eaa\u8fb9\u8001\u6811\u4f34\u7ae5\u5e74/}).click();
  assert.equal(await page.locator('[data-property=text]').count(),0);
  assert.ok((await loadProject(id)).draft.slides[0].canvas.objects.some(o=>o.text==='\u6eaa\u8fb9\u8001\u6811\u4f34\u7ae5\u5e74'));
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

test('Pointer resizing, grouping, ungrouping and save preserve layout', {timeout:60000}, async () => {
  const page=await browser.newPage({viewport:{width:1600,height:1100}});page.setDefaultTimeout(10000);
  await openNewCanvas(page);await page.locator('.canvas-inline').waitFor();await page.locator('[data-panel=assets]').click();await page.locator('[data-cs=add-rect]').click();
  await page.locator('[data-cs=zoom]').selectOption('0.5');
  const canvas=page.locator('canvas.upper-canvas'), box=await canvas.boundingBox();
  const drag=async(x,y,dx,dy)=>{await page.mouse.move(box.x+x*.5,box.y+y*.5);await page.mouse.down();await page.mouse.move(box.x+x*.5+dx,box.y+y*.5+dy,{steps:8});await page.mouse.up();};
  await drag(480,650,45,25);
  await page.locator('[data-command=position]').click();
  assert.ok(Math.abs(Number(await page.locator('[data-property=left]').inputValue())-270)<12, 'X after dragging='+await page.locator('[data-property=left]').inputValue());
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
  await page.locator('[data-step="2"]').click();await page.locator('.canvas-inline').waitFor();await page.locator('[data-cs=tab-layers]').click();await page.getByRole('button',{name:'▦ \u7f16\u7ec4',exact:true}).click();
  await page.locator('[data-command=position]').click();assert.equal(await page.locator('[data-property=angle]').inputValue(),'18');
  await page.locator('[data-cs=ungroup]:visible').first().click();await waitForSave(page);
  p=await loadProject(id);assert.equal(p.draft.slides[0].canvas.objects.filter((o)=>o.type==='Group').length,0);
  const after=await png(p), a=await sharp(before).raw().toBuffer(),b=await sharp(after).raw().toBuffer();
  let total=0;for(let i=0;i<a.length;i++)total+=Math.abs(a[i]-b[i]);assert.ok(total/a.length<.02,'Ungrouping preserves world coordinates and dimensions');
  await page.locator('[data-cs=close]').click();await page.close();
});

async function generationFixture() {
  const filename=path.join(process.env.CONTENT_STUDIO_HOME,'generation-codex.cjs');
  await fs.writeFile(filename,`#!/usr/bin/env node
const fs=require('fs');if(process.argv.includes('login')){console.log('Logged in');process.exit(0);}
let prompt='';process.stdin.on('data',c=>prompt+=c);process.stdin.on('end',()=>{
 const arg=k=>process.argv[process.argv.indexOf(k)+1];const schema=JSON.parse(fs.readFileSync(arg('--output-schema'),'utf8'));
 const material=JSON.parse((/<source_material>\\s*([\\s\\S]*?)\\s*<\\/source_material>/.exec(prompt)||[])[1]||'[]');const ids=material.map(x=>x.id);
 const slide=i=>({kind:i?'content':'cover',title:schema.properties.kind?'Rewritten title':'Why does faster coding leave delivery slow?',body:'Individual tasks finish faster.\\nThe project still waits on decisions and review.',note:'Trace one task through delivery.',sourceIds:ids,imageSourceId:null});
 const result=schema.properties.pages?{pages:[0,1,2].map(()=>({expression:'editorial',visual:'Place the title above the steps.'}))}:schema.properties.mode?{mode:'comprehensive',queries:[],targetCount:24}:schema.properties.kind?slide(0):{title:'Engineering delivery',alternatives:[],body:'Organize collaboration around delivery.',tags:['Engineering management'],slides:[0,1,2].map(slide)};
 fs.writeFileSync(arg('--output-last-message'),JSON.stringify(result));
});`,{mode:0o700});return filename;
}
async function sourceProject(name) {
  const {createProject}=await import('../server/store.js');
  let p=await createProject({mode:'local',packages:[],warnings:[],inputPaths:[],sources:[{id:'source-a',title:'Engineering source',content:'Individual tasks finish faster.，\u9879\u76ee\u4ecd\u5728\u7b49\u6f84\u6e05\u3001\u5bf9\u9f50\u548c\u9a8c\u6536\u3002\u5e94\u4ece\u4e00\u6b21\u52a8\u4f5c\u770b\u5230\u5b8c\u6574\u4ea4\u4ed8\u3002',images:[],category:'Original source',origin:{path:'/materials/source.md'}}]},name);
  return action('configure',{id:p.id,revision:p.revision,topic:'From individual productivity to delivery'});
}
async function finished(id) {
  for(let i=0;i<150;i++){const p=await action('get',{id});if(p.job.status!=='running'){assert.equal(p.job.status,'completed',p.job.error);return p;}await new Promise(r=>setTimeout(r,50));}
  throw Error('Generation did not complete');
}

test('Generation saves editable layers, and rewriting preserves layout and sources', {timeout:30000}, async()=>{
  const previous=process.env.CODEX_BIN;process.env.CODEX_BIN=await generationFixture();
  try{
    let p=await sourceProject('Generation to canvas');await action('outline_generate',{id:p.id,revision:p.revision});p=await finished(p.id);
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
    const draft=structuredClone(p.draft),title=draft.slides[0].canvas.objects.find(o=>o.binding==='title');title.left=131;title.angle=7;title.text='Manually edited title';
    draft.slides[0].canvas.objects.push({type:'Circle',id:'personal-mark',name:'My mark',left:800,top:1000,width:50,height:50,radius:25,fill:'#b85234'});
    p=await edit(p,draft);assert.equal(p.draft.slides[0].title,'Manually edited title');
    const old=p.draft.slides[0].canvas, second=structuredClone(p.draft.slides[1]);await action('regenerate_slide',{id:p.id,revision:p.revision,slideIndex:0});p=await finished(p.id);
    const rewritten=p.draft.slides[0].canvas.objects.find(o=>o.binding==='title');assert.equal(rewritten.text,'Rewritten title');assert.equal(rewritten.id,title.id);assert.equal(rewritten.left,131);assert.equal(rewritten.angle,7);
    assert.deepEqual(p.draft.slides[0].canvas.objects.find(o=>o.id==='personal-mark'),old.objects.find(o=>o.id==='personal-mark'));
    assert.deepEqual(p.draft.slides[1],second);
    assert.deepEqual(p.draft.slides[0].sourceIds,['source-a']);
  }finally{if(previous===undefined)delete process.env.CODEX_BIN;else process.env.CODEX_BIN=previous;}
});

test('Legacy drafts open in the canvas, and navigation waits for pending saves', {timeout:45000}, async()=>{
  let p=await sourceProject('Legacy inline canvas');
  const draft={title:'Engineering delivery',body:'Organize collaboration around delivery.',tags:['Engineering management'],alternatives:[],design:{theme:'magazine',palette:'original'},slides:[0,1,2].map(i=>({kind:i?'content':'cover',title:'Why does faster coding leave delivery slow?',body:'Individual tasks finish faster.\nThe project still waits on decisions and review.',note:'Trace one task through delivery.',sourceIds:['source-a'],imageSourceId:null}))};
  p=await edit(p,draft);assert.equal((await action('get',{id:p.id})).draft.slides[0].canvas,undefined);
  const page=await browser.newPage({viewport:{width:1500,height:1000}});page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin);await page.locator(`[data-open="${p.id}"]`).click();await page.locator('.canvas-inline').waitFor();
  assert.equal(await page.locator('dialog.canvas-studio,#launch-canvas,#open-canvas-editor,#slide-title,#slide-body,#apply-edit,[data-property=text]').count(),0);
  await page.locator('[data-cs=tab-design]').click();
  await page.locator('[data-tpl-open="magazine"]').first().waitFor();assert.ok(await page.locator('.tpl-card').count()>0);
  let saved=await loadProject(p.id);assert.ok(saved.draft.slides.every(s=>s.canvas.templateId==='magazine'));assert.deepEqual(saved.draft.slides[0].sourceIds,['source-a']);
  const migrationRevision=saved.revision;const before=await action('canvas_enable',{id:p.id,revision:saved.revision});assert.equal(before.revision,migrationRevision,'Reopening preserves the canvas and revision');
  await page.locator('[data-cs=zoom]').selectOption('0.35');await page.locator('[data-cs=tab-layers]').click();
  await page.locator('[data-select="'+saved.draft.slides[0].canvas.objects.find(o=>o.binding==='title').id+'"]').click();await page.locator('[data-command=position]').click();await page.locator('[data-property=angle]').fill('6');
  await page.locator('[data-step="3"]').click();await page.locator('#save-pdf').waitFor();
  saved=await loadProject(p.id);assert.equal(saved.draft.slides[0].canvas.objects.find(o=>o.binding==='title').angle,6,'Navigation waits for pending changes');
  await page.locator('[data-step="2"]').click();await page.locator('canvas.upper-canvas').waitFor();
  await page.evaluate(()=>{window.savedCanvasElement=document.querySelector('canvas.upper-canvas');});
  const beforeCollapse=await page.locator('.cs-stage').boundingBox();
  await page.getByRole('button',{name:'\u6536\u8d77\u9879\u76ee\u680f',exact:true}).click();
  const afterCollapse=await page.locator('.cs-stage').boundingBox();
  assert.ok(afterCollapse.width>beforeCollapse.width+90,'Collapsing the sidebar gives the canvas more space');
  assert.equal(await page.evaluate(()=>window.savedCanvasElement===document.querySelector('canvas.upper-canvas')),true,'Collapsing the sidebar preserves the existing canvas and editing session');
  assert.equal(await page.locator('#supplement-sources').count(),0,'The canvas step hides the add-sources control');
  await page.locator('.project-rename summary').click();await page.locator('#rename-name').fill('Canvas test · Renamed');await page.locator('#rename-name').press('Enter');
  await page.getByRole('heading',{name:'Canvas test · Renamed',exact:true}).waitFor();
  assert.equal((await loadProject(p.id)).name,'Canvas test · Renamed');
  const titleBox=await page.locator('.project-title-line h1').boundingBox(),renameBox=await page.locator('.project-rename summary').boundingBox();
  assert.ok(renameBox.x-titleBox.x-titleBox.width<20,'The rename control appears beside the title');
  assert.equal(await page.evaluate(()=>window.savedCanvasElement===document.querySelector('canvas.upper-canvas')),true,'Renaming preserves the open canvas');
  await page.locator('[data-cs=tab-layers]').click();await page.locator('[data-select="'+saved.draft.slides[0].canvas.objects.find(o=>o.binding==='title').id+'"]').click();await page.locator('[data-command=position]').click();assert.equal(await page.locator('[data-property=angle]').inputValue(),'6');
  await page.locator('[data-property=left]').fill('135');await waitForSave(page);
  assert.equal(await page.evaluate(()=>window.savedCanvasElement===document.querySelector('canvas.upper-canvas')),true,'Save and status updates preserve the open canvas');
  await page.getByRole('button',{name:'\u7f16\u8f91\u7b2c 2 \u9875',exact:true}).click();assert.match(await page.locator('[data-cs=page-label]').innerText(),/\u7b2c 2/);
  await page.locator('[data-step="0"]').click();await page.locator('.idea-composer textarea').waitFor();assert.equal(await page.locator('.canvas-inline').count(),0);
  await page.reload();await page.getByRole('button',{name:'\u5c55\u5f00\u9879\u76ee\u680f',exact:true}).waitFor();await page.getByRole('button',{name:'\u5c55\u5f00\u9879\u76ee\u680f',exact:true}).click();
  assert.deepEqual(errors,[]);await page.close();
});

test('Inline text styles, gradients and supported filters persist', async()=>{
  const doc=templateDocument('magazine'),text=doc.objects.find(o=>o.binding==='title');
  text.text='\u81ea\u7531\u8bbe\u8ba1\n\u7b2c\u4e00\u7248';text.styles=[{start:0,end:2,style:{fill:'#b85234',underline:true,fontSize:85}}];
  doc.objects.push({type:'Rect',id:'gradient',left:80,top:800,width:800,height:200,fill:{type:'linear',gradientUnits:'percentage',coords:{x1:0,y1:0,x2:1,y2:0},colorStops:[{offset:0,color:'#f5dc81'},{offset:1,color:'#ea967d'}]},stroke:'#263d31',strokeWidth:3,strokeDashArray:[12,8]});
  const checked=normalizeCanvasDocument(doc);assert.deepEqual(checked.objects.find(o=>o.id===text.id).styles,text.styles);assert.deepEqual(checked.objects.at(-1).fill,doc.objects.at(-1).fill);
  for(const mutate of [d=>d.objects.find(o=>o.id===text.id).styles[0].style.fontFamily='url(https://example.org/font)',d=>d.objects.find(o=>o.id===text.id).styles[0].end=100,d=>d.objects.at(-1).fill.colorStops[0].color='url(https://example.org)']){const bad=structuredClone(doc);mutate(bad);assert.throws(()=>normalizeCanvasDocument(bad));}
  const {canvasTextProposal}=await import('../server/canvas-selection.js');
  const p=await action('canvas_new',{title:'Selection test'}),old=structuredClone(p.draft);
  const node=p.draft.slides[0].canvas.objects.find(o=>o.binding==='title');
  const proposal=await canvasTextProposal(p,{slideIndex:0,objectId:node.id,prompt:'Condense this selection'},{runner:async args=>{assert.equal(args.allowImageGeneration,false);assert.match(args.prompt,/selected_text/);return {text:'\u81ea\u7531\u8bbe\u8ba1'};}});
  assert.equal(proposal.text,'\u81ea\u7531\u8bbe\u8ba1');assert.deepEqual(p.draft,old,'\u5efa\u8bae\u9636\u6bb5\u4e0d\u80fd\u6539\u5199Original source\u6863');
});

test('The toolbar retains text selection and inline styles match export after reload', {timeout:60000}, async()=>{
  const page=await browser.newPage({viewport:{width:1600,height:1100}});page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await openNewCanvas(page);await page.locator('canvas.upper-canvas').waitFor();await page.locator('[data-cs=add-text]').click();await page.locator('[data-cs=zoom]').selectOption('0.5');
  await page.locator('canvas.upper-canvas').dblclick({position:{x:250*.5,y:430*.5}});await page.keyboard.press('ControlOrMeta+A');await page.keyboard.insertText('\u81ea\u7531\u8bbe\u8ba1\n\u4fdd\u6301\u7f16\u8f91');await page.keyboard.press('ControlOrMeta+A');await page.keyboard.press('ArrowLeft');await page.keyboard.press('Shift+ArrowRight');await page.keyboard.press('Shift+ArrowRight');
  await page.locator('[data-format=underline]').click();await page.locator('[data-property=fontSize]').fill('78');await page.keyboard.press('Tab');await waitForSave(page);
  const id=(await action('list'))[0].id,p=await loadProject(id),node=p.draft.slides[0].canvas.objects.find(o=>o.text==='\u81ea\u7531\u8bbe\u8ba1\n\u4fdd\u6301\u7f16\u8f91');
  assert.ok(node);assert.equal(node.fontSize,64);assert.deepEqual(node.styles,[{start:0,end:2,style:{underline:true,fontSize:78}}]);
  await page.locator('[data-cs=close]').click();await page.locator('[data-step="2"]').click();await page.locator('canvas.upper-canvas').waitFor();await page.locator('[data-cs=zoom]').selectOption('0.5');
  await page.locator('canvas.upper-canvas').click({position:{x:10,y:150}});await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const data=await page.locator('canvas.lower-canvas').evaluate(el=>el.toDataURL()),ui=await sharp(Buffer.from(data.split(',')[1],'base64')).raw().toBuffer(),exported=await sharp(await png(p)).raw().toBuffer();assert.equal(Buffer.compare(ui,exported),0);
  assert.deepEqual(errors,[]);await page.close();
});

async function imageProject() {
  let p=await action('canvas_new',{title:'Image effects check'});
  const data=await sharp({create:{width:640,height:480,channels:4,background:'#f5dc81'}}).composite([{input:Buffer.from('<svg width="640" height="480"><rect x="320" width="320" height="480" fill="#305946"/><circle cx="200" cy="180" r="100" fill="#b85234"/></svg>')}]).png().toBuffer();
  const upload=await action('background_upload',{id:p.id,revision:p.revision,name:'Crop fixture',data:data.toString('base64')});p=upload.project;
  const draft=structuredClone(p.draft);draft.slides[0].canvas.objects.push({type:'Image',id:'test-image',name:'Image test',assetRef:{kind:'design',id:upload.asset.id},left:200,top:520,width:640,height:480,scaleX:1,scaleY:1,angle:8,cornerRadius:20,filters:[{type:'Brightness',brightness:.12}]});
  return edit(p,draft);
}

test('Image cropping supports apply and cancel, effects persist, and replacing artwork preserves the frame', {timeout:60000}, async()=>{
  let p=await imageProject();const page=await browser.newPage({viewport:{width:1700,height:1150}});page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin);await page.locator(`[data-open="${p.id}"]`).click();await page.locator('canvas.upper-canvas').waitFor();await page.locator('[data-cs=tab-layers]').click();await page.getByRole('button',{name:'▧ Image test',exact:true}).click();await page.locator('[data-cs=zoom]').selectOption('0.5');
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
  const afterCancel=await loadProject(p.id);assert.deepEqual(afterCancel.draft,p.draft,'Cancelling leaves the image and other elements intact');
  await page.getByRole('button',{name:'▧ Image test',exact:true}).click();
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
  const slide=p.draft.slides[0],old=slide.canvas.objects.find(o=>o.id==='test-image');const next=applyCanvasGeneration(slide,{targetImageId:old.id,prompt:'Landscape',plan:{}},{assetRef:{kind:'design',id:'b'.repeat(64)},width:1200,height:1600});const replacement=next.canvas.objects.find(o=>o.id===old.id);
  assert.equal(replacement.left,old.left);assert.equal(replacement.angle,old.angle);assert.equal(replacement.width*replacement.scaleX,old.width*old.scaleX);assert.deepEqual(next.canvas.objects.filter(o=>o.id!==old.id),slide.canvas.objects.filter(o=>o.id!==old.id));assert.deepEqual(next.sourceIds,slide.sourceIds);
  assert.deepEqual(errors,[]);await page.close();
});

test('Alignment, spacing, grouped edits and page reordering persist in one document', {timeout:60000}, async()=>{
  let p=await action('canvas_new',{title:'Layer layout check'}),draft=structuredClone(p.draft);
  for(const [i,left] of [100,370,800].entries())draft.slides[0].canvas.objects.push({type:'Rect',id:'block-'+i,name:'Color block'+i,left,top:600+i*70,width:100,height:100,fill:'#ea967d'});
  p=await edit(p,draft);const page=await browser.newPage({viewport:{width:1800,height:1150}});page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin);await page.locator(`[data-open="${p.id}"]`).click();await page.waitForFunction(()=>window.testEditor && !window.testEditor.closed && !window.testEditor.loading);await page.locator('[data-cs=tab-layers]').click();
  await page.locator('[data-select="block-0"]').click();await page.locator('[data-select="block-1"]').click({modifiers:['Shift']});await page.locator('[data-select="block-2"]').click({modifiers:['Shift']});
  await page.locator('[data-command=position]').click();await page.locator('[data-command=align-top]').click();await page.locator('[data-command=distribute-x]').click();await waitForSave(page);
  p=await loadProject(p.id);const blocks=p.draft.slides[0].canvas.objects.filter(o=>o.id.startsWith('block-'));assert.deepEqual(blocks.map(o=>Math.round(o.left)),[100,450,800]);assert.deepEqual(blocks.map(o=>Math.round(o.top)),[600,600,600]);
  await page.locator('[data-panel=assets]').click();await page.locator('[data-command=add-label]').click();await waitForSave(page);p=await loadProject(p.id);const group=p.draft.slides[0].canvas.objects.find(o=>o.type==='Group');assert.ok(group);
  await page.locator('[data-cs=tab-layers]').click();await page.locator(`[data-expand="${group.id}"]`).click();await page.getByRole('button',{name:'T \u53cc\u51fb\u4fee\u6539\u6807\u7b7e',exact:true}).click();await page.locator('[data-property=fontSize]').fill('62');await waitForSave(page);p=await loadProject(p.id);assert.equal(p.draft.slides[0].canvas.objects.find(o=>o.id===group.id).objects.find(o=>o.name==='\u6807\u7b7e\u6587\u5b57').fontSize,62);
  await page.locator('[data-cs=group-crumb] [data-command=exit-group]').click();await page.locator('[data-cs=duplicate-page]').click();await waitForSave(page);p=await loadProject(p.id);assert.equal(p.draft.slides.length,2);assert.notEqual(p.draft.slides[0].canvas.objects[0].id,p.draft.slides[1].canvas.objects[0].id);
  await page.waitForFunction(()=>[...document.querySelectorAll('[data-cs=page-strip] img')].every(i=>i.complete&&i.naturalWidth>0));
  const firstId=p.draft.slides[0].canvas.objects[0].id;await page.locator('[data-cs=page-strip] [data-page-index="0"]').dragTo(page.locator('[data-cs=page-strip] [data-page-index="1"]'));await waitForSave(page);p=await loadProject(p.id);assert.equal(p.draft.slides[1].canvas.objects[0].id,firstId);
  await page.locator('[data-command=overview]:visible').first().click();assert.equal(await page.locator('[data-cs=overview] [data-page-index]').count(),2);
  assert.deepEqual(errors,[]);await page.close();
});

test('AI text suggestions become edits only after acceptance and preserve position and bindings', {timeout:30000}, async()=>{
  let p=await action('canvas_new',{title:'AI selection test'});const title=p.draft.slides[0].canvas.objects.find(o=>o.binding==='title');
  const page=await browser.newPage({viewport:{width:1600,height:1000}});page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api',async route=>{
    const body=route.request().postDataJSON();if(body.action!=='canvas_text_proposal')return route.continue();
    assert.equal(body.args.objectId,title.id);await route.fulfill({json:{data:{text:'From idea to design'}}});
  });
  await page.goto(origin);await page.locator(`[data-open="${p.id}"]`).click();await page.locator('canvas.upper-canvas').waitFor();await page.locator('[data-cs=tab-layers]').click();await page.locator('[data-select="'+p.draft.slides[0].canvas.objects.find(o=>o.binding==='title').id+'"]').click();await page.locator('[data-panel=ai]').click();await page.locator('[data-cs=selection-prompt]').fill('\u6539\u6210\u66f4\u6e05\u695a\u7684\u6807\u9898');await page.locator('[data-command=ai-selection]').click();await page.locator('[data-cs=ai-proposal]').waitFor({state:'visible'});
  assert.equal((await loadProject(p.id)).draft.slides[0].title,'AI selection test');await page.locator('[data-command=ai-reject]').click();assert.equal((await loadProject(p.id)).draft.slides[0].title,'AI selection test');
  await page.locator('[data-command=ai-selection]').click();await page.locator('[data-command=ai-accept]').click();await waitForSave(page);p=await loadProject(p.id);const rewritten=p.draft.slides[0].canvas.objects.find(o=>o.id===title.id);assert.equal(rewritten.text,'From idea to design');assert.equal(rewritten.binding,'title');assert.equal(rewritten.left,title.left);assert.equal(rewritten.angle,title.angle);
  await page.locator('[data-cs=undo]').click();await waitForSave(page);assert.equal((await loadProject(p.id)).draft.slides[0].title,'AI selection test');assert.deepEqual(errors,[]);await page.close();
});

test('Low zoom renders at device density and density changes preserve canvas and text', {timeout:90000}, async()=>{
  const context=await browser.newContext({viewport:{width:1500,height:1000},deviceScaleFactor:2}),page=await context.newPage();page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  let p=await action('canvas_new',{title:'Sharp at low zoom'}),draft=structuredClone(p.draft);
  draft.slides[0].canvas.objects.push({type:'Group',id:'density-group',name:'Grouped text layers',left:100,top:850,width:800,height:200,objects:[{type:'Textbox',id:'density-text',name:'Text in group',left:-380,top:-80,width:750,height:100,text:'\u4e2d\u6587 Aa 123 · \u4fdd\u6301\u6e05\u6670',fontFamily:'PingFang SC',fontSize:48,fill:'#263d31',styles:[{start:0,end:2,style:{fontWeight:'bold',underline:true}}]}]});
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
      const screen=Buffer.from(images.screen.split(',')[1],'base64'),reference=Buffer.from(images.reference.split(',')[1],'base64');assert.equal(Buffer.compare(await sharp(screen).raw().toBuffer(),await sharp(reference).raw().toBuffer()),0,`DPR 2 / ${zoom} \u5e94\u4e0e\u539f\u751f\u50cf\u7d20\u76f4\u63a5\u7ed8\u5236\u4e00\u81f4`);
      if(zoom==='fit'||zoom==='0.5')await fs.writeFile(`test-results/canvas-crisp-${zoom}.png`,screen);
    }
    const exported=await sharp(await png(p)).metadata();assert.equal(exported.width,1080);assert.equal(exported.height,1440);
    await page.locator('[data-cs=zoom]').selectOption('0.5');await page.evaluate(()=>{window.densityCanvasRef=document.querySelector('canvas.lower-canvas');});
    const session=await context.newCDPSession(page);
    for(const density of [1.25,1]) {
      await session.send('Emulation.setDeviceMetricsOverride',{width:1500,height:1000,deviceScaleFactor:density,mobile:false});await page.waitForFunction(d=>{const c=document.querySelector('canvas.lower-canvas');return window.devicePixelRatio===d&&c.width===540*Math.max(2,d)&&c.height===720*Math.max(2,d);},density).catch(async error=>{console.error('density diagnostics',await page.evaluate(()=>{const c=document.querySelector('canvas.lower-canvas');return {dpr:Math.max(2,window.devicePixelRatio),width:c.width,height:c.height,css:c.getBoundingClientRect().toJSON(),selected:document.querySelector('[data-cs=zoom]').value};}));throw error;});
      assert.equal(await page.evaluate(()=>window.densityCanvasRef===document.querySelector('canvas.lower-canvas')),true);
    }
    await page.locator('[data-cs=add-text]').click();await page.locator('canvas.upper-canvas').dblclick({position:{x:250*.5,y:430*.5}});await page.keyboard.press('ControlOrMeta+A');await page.keyboard.insertText('\u7f29\u653e\u540e');
    await session.send('Emulation.setDeviceMetricsOverride',{width:1500,height:1000,deviceScaleFactor:2,mobile:false});await page.waitForFunction(()=>document.querySelector('canvas.lower-canvas').width===1080);await page.keyboard.insertText('\u4ecd\u80fd\u7f16\u8f91');await page.keyboard.press('Escape');
    await waitForSave(page);p=await loadProject(p.id);assert.equal(p.draft.slides[0].canvas.objects.at(-1).text,'\u7f29\u653e\u540e\u4ecd\u80fd\u7f16\u8f91');assert.deepEqual(errors,[]);
  } finally {await context.close();}
});

test('Compact handles, outside deselection and popovers preserve selection and text input', {timeout:60000}, async()=>{
  const context=await browser.newContext({viewport:{width:1700,height:1150},deviceScaleFactor:2}),page=await context.newPage();page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  let p=await action('canvas_new',{title:'Fine interaction check'});
  try {
    await page.goto(origin);await page.locator(`[data-open="${p.id}"]`).click();await page.locator('canvas.upper-canvas').waitFor();
    await page.waitForFunction(()=>window.testEditor && !window.testEditor.closed);
    await page.setViewportSize({width:1064,height:780});await page.locator('[data-cs=tab-layers]').click();await page.locator('[data-select="'+p.draft.slides[0].canvas.objects.find(o=>o.binding==='title').id+'"]').click();await page.locator('[data-command=opacity]').click();
    const smallCanvas=await page.locator('canvas.upper-canvas').boundingBox(),popover=await page.locator('[data-cs=popover]').boundingBox(),title=p.draft.slides[0].canvas.objects.find(o=>o.binding==='title'),scale=smallCanvas.width/1080,titleHeight=Number(await page.locator('[data-property=displayHeight]').inputValue());
    const selected={left:smallCanvas.x+title.left*scale,right:smallCanvas.x+(title.left+title.width)*scale,top:smallCanvas.y+title.top*scale,bottom:smallCanvas.y+(title.top+titleHeight)*scale};
    assert.ok(!(popover.x<selected.right&&popover.x+popover.width>selected.left&&popover.y<selected.bottom&&popover.y+popover.height>selected.top),'The popover stays clear of the selected title in a narrow view');
    await page.keyboard.press('Escape');await page.setViewportSize({width:1700,height:1150});
    await page.locator('[data-panel=assets]').click();await page.locator('[data-cs=add-rect]').click();await page.locator('[data-cs=zoom]').selectOption('0.5');
    await waitForSave(page);p=await loadProject(p.id);const rect=p.draft.slides[0].canvas.objects.at(-1),revision=p.revision;
    const stage=await page.locator('.cs-stage').boundingBox(),dock=await page.locator('[data-cs=context-dock]').boundingBox(),quick=await page.locator('[data-cs=floating]').boundingBox(),canvas=await page.locator('canvas.upper-canvas').boundingBox();
    assert.equal(await page.locator('.cs-workspace > .cs-toolbar').count(),0);assert.ok(dock.y>=stage.y+8&&dock.x>=stage.x&&dock.x+dock.width<=stage.x+stage.width);assert.ok(quick.y+quick.height<canvas.y+rect.top*.5||quick.y>canvas.y+(rect.top+rect.height)*.5,'\u5feb\u6377\u6761\u4e0d\u5e94\u906e\u6321\u9009\u4e2d\u7684\u5143\u7d20');
    // Measure the outside half of the pink 11 CSS-pixel handle at DPR 2, including its antialiased border.
    const corner=await page.locator('canvas.lower-canvas').evaluate((el,{x,y})=>{const dpr=window.devicePixelRatio,c=el.getContext('2d'),pixels=c.getImageData(Math.round(x*dpr)-30,Math.round(y*dpr)-30,30,30).data;let count=0,extent=0;for(let py=0;py<30;py++)for(let px=0;px<30;px++){const i=(py*30+px)*4;if(pixels[i]>220&&pixels[i+1]<125&&pixels[i+2]<160){count++;extent=Math.max(extent,(30-px)/dpr,(30-py)/dpr);}}return {count,extent};},{x:rect.left*.5,y:rect.top*.5});
    assert.ok(corner.count>0);assert.ok(corner.extent<=7,`Control handle radius ${corner.extent}px`);
    const clickGray=async()=>{const wrap=await page.locator('[data-cs=canvas-wrap]').boundingBox();await page.mouse.click(wrap.x+8,wrap.y+wrap.height/2);};
    await clickGray();await page.locator('[data-cs=context-dock]').waitFor({state:'hidden'});assert.equal(await page.locator('[data-cs=floating]').isVisible(),false);assert.equal((await loadProject(p.id)).revision,revision,'Deselecting does not edit the draft');
    await page.locator('[data-cs=tab-layers]').click();await page.getByRole('button',{name:'◯ \u88c5\u9970\u5143\u7d20',exact:true}).click();await page.locator('[data-command=opacity]').click();await page.locator('[data-cs=popover] [data-property=opacity]').fill('0.65');assert.equal(await page.locator('[data-cs=opacity-slider]').inputValue(),'65');
    await page.keyboard.press('Escape');assert.equal(await page.locator('[data-cs=popover]').isVisible(),false);assert.equal(await page.locator('[data-cs=context-dock]').isVisible(),true);await waitForSave(page);assert.equal((await loadProject(p.id)).draft.slides[0].canvas.objects.find(o=>o.id===rect.id).opacity,.65);
    await page.locator('[data-cs=add-text]').click();await page.locator('canvas.upper-canvas').dblclick({position:{x:250*.5,y:430*.5}});await page.keyboard.press('ControlOrMeta+A');await page.keyboard.insertText('\u6d6e\u5c42\u7f16\u8f91\u6587\u5b57');await page.keyboard.press('ControlOrMeta+A');await page.keyboard.press('ArrowLeft');await page.keyboard.press('Shift+ArrowRight');await page.keyboard.press('Shift+ArrowRight');await page.locator('[data-format=underline]').click();
    await page.locator('[data-command=spacing]').click();await page.locator('[data-cs=popover] [data-property=lineHeight]').fill('1.7');await clickGray();assert.equal(await page.locator('[data-cs=context-dock]').isVisible(),false);assert.equal(await page.locator('[data-cs=popover]').isVisible(),false);
    await waitForSave(page);p=await loadProject(p.id);const text=p.draft.slides[0].canvas.objects.at(-1);assert.equal(text.text,'\u6d6e\u5c42\u7f16\u8f91\u6587\u5b57');assert.equal(text.lineHeight,1.7);assert.deepEqual(text.styles,[{start:0,end:2,style:{underline:true}}]);
    await page.locator('[data-command=page-settings]').click();await page.locator('[data-cs=popover]').waitFor({state:'visible'});const color=page.getByLabel('\u753b\u5e03\u5e95\u8272',{exact:true});
    assert.equal(await color.inputValue(),p.draft.slides[0].canvas.background);
    await color.fill('#386050');await waitForSave(page);
    assert.equal((await loadProject(p.id)).draft.slides[0].canvas.background,'#386050');assert.deepEqual(errors,[]);
  } finally {await context.close();}
});

test('Canvas shortcuts support deletion, history, copying, grouping, ordering and nudging', {timeout:90000}, async()=>{
  const page=await browser.newPage({viewport:{width:1700,height:1150}});page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  let p=await action('canvas_new',{title:'Shortcut interactions'});const base=p.draft.slides[0].canvas.objects.length;
  const saved=async()=>{await page.keyboard.press('ControlOrMeta+s');await waitForSave(page);p=await loadProject(p.id);return p.draft.slides[0].canvas.objects;};
  try {
    await page.goto(origin);await page.locator(`[data-open="${p.id}"]`).click();await page.locator('canvas.upper-canvas').waitFor();
    await page.locator('[data-panel=assets]').click();await page.locator('[data-cs=add-rect]').click();await page.locator('[data-cs=zoom]').selectOption('0.5');let objects=await saved(),rect=objects.at(-1);const start={left:rect.left,top:rect.top};assert.equal(objects.length,base+1);
    await page.locator('canvas.upper-canvas').click({position:{x:(rect.left+80)*.5,y:(rect.top+80)*.5}});assert.equal(await page.evaluate(()=>document.activeElement.dataset.cs),'canvas-wrap');
    // Reproduce the original focus-on-body case, independently of our new focusable stage.
    await page.evaluate(()=>document.activeElement.blur());await page.keyboard.press('Backspace');assert.equal((await saved()).length,base);
    await page.keyboard.press('ControlOrMeta+z');assert.equal((await saved()).length,base+1);
    await page.keyboard.press('ControlOrMeta+Shift+z');assert.equal((await saved()).length,base);
    await page.keyboard.press('ControlOrMeta+z');await saved();await page.locator('[data-cs=tab-layers]').click();await page.getByRole('button',{name:'◯ \u88c5\u9970\u5143\u7d20',exact:true}).click();
    await page.keyboard.press('Delete');assert.equal((await saved()).length,base);
    await page.keyboard.press('ControlOrMeta+z');await saved();await page.getByRole('button',{name:'◯ \u88c5\u9970\u5143\u7d20',exact:true}).click();
    await page.keyboard.down('ArrowRight');await page.keyboard.down('ArrowRight');await page.keyboard.down('ArrowRight');await page.keyboard.up('ArrowRight');await page.keyboard.press('Shift+ArrowDown');objects=await saved();rect=objects.find(o=>o.id===rect.id);assert.equal(Math.round(rect.left),start.left+3);assert.equal(Math.round(rect.top),start.top+10);
    await page.keyboard.press('ControlOrMeta+z');objects=await saved();assert.equal(Math.round(objects.find(o=>o.id===rect.id).top),start.top);
    await page.keyboard.press('ControlOrMeta+z');objects=await saved();assert.equal(Math.round(objects.find(o=>o.id===rect.id).left),start.left,'Continuous nudging is one undo step');
    await page.getByRole('button',{name:'◯ \u88c5\u9970\u5143\u7d20',exact:true}).click();await page.keyboard.press('ControlOrMeta+d');objects=await saved();assert.equal(objects.length,base+2);assert.notEqual(objects.at(-1).id,rect.id);assert.equal(objects.at(-1).binding,undefined);
    const copyId=objects.at(-1).id;await page.keyboard.press('ControlOrMeta+[');objects=await saved();assert.ok(objects.findIndex(o=>o.id===copyId)<objects.findIndex(o=>o.id===rect.id));
    await page.keyboard.press('ControlOrMeta+Shift+]');objects=await saved();assert.equal(objects.at(-1).id,copyId);
    await page.keyboard.press('ControlOrMeta+a');await page.keyboard.press('ControlOrMeta+g');objects=await saved();assert.ok(objects.some(o=>o.type==='Group'));
    await page.keyboard.press('ControlOrMeta+Shift+g');objects=await saved();assert.equal(objects.length,base+2);assert.ok(!objects.some(o=>o.type==='Group'));
    await page.keyboard.press('Escape');assert.equal(await page.locator('[data-cs=floating]').isVisible(),false);
    await page.getByRole('button',{name:'\u753b\u5e03\u5feb\u6377\u952e',exact:true}).click();assert.equal(await page.getByRole('dialog',{name:'\u753b\u5e03\u5feb\u6377\u952e'}).isVisible(),true);await page.keyboard.press('Delete');await page.keyboard.press('Escape');assert.equal(await page.getByRole('dialog',{name:'\u753b\u5e03\u5feb\u6377\u952e'}).isVisible(),false);
    assert.deepEqual(errors,[]);
  } finally {await page.close();}
});

test('Deleting text or artwork immediately clears its hover outline without pointer movement', {timeout:30000}, async()=>{
  const page=await browser.newPage({viewport:{width:1700,height:1150}});
  try{
    let project=await action('canvas_new',{title:'Clear hover outline'});
    const pixels=await sharp({create:{width:200,height:120,channels:3,background:'#759377'}}).png().toBuffer();
    const upload=await action('background_upload',{id:project.id,revision:project.revision,name:'Test image',data:pixels.toString('base64')});
    project=upload.project;
    const draft=structuredClone(project.draft);
    draft.slides[0].canvas.objects=[
      {type:'Textbox',id:'hover-text',left:100,top:100,width:320,text:'Delete this text',fontSize:36},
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

test('Text and IME input remain isolated, and clipboard copies preserve layers without duplicate bindings', {timeout:90000}, async()=>{
  const context=await browser.newContext({viewport:{width:1700,height:1150},permissions:['clipboard-read','clipboard-write']}),page=await context.newPage();page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  let p=await action('canvas_new',{title:'Input and clipboard'});
  const saved=async()=>{await waitForSave(page);p=await loadProject(p.id);return p.draft.slides[0].canvas.objects;};
  try {
    await page.goto(origin);await page.locator(`[data-open="${p.id}"]`).click();await page.locator('canvas.upper-canvas').waitFor();await page.locator('[data-cs=zoom]').selectOption('0.5');
    await page.waitForFunction(()=>window.testEditor && !window.testEditor.closed && !window.testEditor.loading);
    await page.locator('[data-cs=add-text]').click();
    await page.waitForFunction(()=>window.testEditor.canvas.getActiveObject()?.text==='\u53cc\u51fb\u4fee\u6539\u6587\u5b57');
    await page.locator('[data-cs=canvas-wrap]').press('Enter');await page.waitForFunction(()=>window.testEditor.canvas.getActiveObject()?.isEditing && document.activeElement===window.testEditor.canvas.getActiveObject().hiddenTextarea);await page.keyboard.press('ControlOrMeta+a');await page.keyboard.insertText('\u4e2d\u6587\u7f16\u8f91ABC');await page.keyboard.press('Backspace');await page.keyboard.press('ControlOrMeta+a');await page.keyboard.press('ControlOrMeta+b');await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Escape');let objects=await saved(),text=objects.at(-1);assert.equal(text.text,'\u4e2d\u6587\u7f16\u8f91AB');assert.equal(text.styles[0].style.fontWeight,'bold');
    await page.locator('[data-cs=canvas-wrap]').focus();await page.keyboard.press('Enter');await page.keyboard.insertText('Original source');await page.keyboard.insertText('\u4fee\u6539');await page.keyboard.press('ControlOrMeta+z');await page.keyboard.press('Escape');objects=await saved();assert.ok(objects.at(-1).text!=='Original source\u4fee\u6539','\u6587\u5b57\u7f16\u8f91\u4e2d\u4fdd\u7559\u6d4f\u89c8\u5668\u64a4\u9500');
    await page.locator('[data-cs=tab-layers]').click();await page.locator('[data-select="'+p.draft.slides[0].canvas.objects.find(o=>o.binding==='title').id+'"]').click();const initial=objects.length;
    await page.locator('[data-cs=canvas-wrap]').evaluate(el=>{el.focus();el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));el.dispatchEvent(new KeyboardEvent('keydown',{key:'Backspace',bubbles:true,cancelable:true}));el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));});assert.equal((await saved()).length,initial);
    // A focused project header outside the canvas must not delete its retained selection.
    await page.locator('.cs-header').evaluate(el=>{const outside=document.createElement('button');outside.id='outside-shortcut-test';outside.textContent='External control';document.body.append(outside);outside.focus();});await page.keyboard.press('Delete');assert.equal((await saved()).length,initial);
    await page.locator('[data-select="'+p.draft.slides[0].canvas.objects.find(o=>o.binding==='title').id+'"]').click();
    // Native copy/cut/paste events use the system clipboard; text input remains native.
    await page.evaluate(()=>{window.clipboardEvents=[];for(const name of ['copy','cut','paste'])document.addEventListener(name,e=>window.clipboardEvents.push({name,target:e.target.outerHTML?.slice(0,120),types:[...e.clipboardData.types],plain:e.clipboardData.getData('text/plain'),token:e.clipboardData.getData('application/x-content-studio-selection'),prevented:e.defaultPrevented}));});
    await page.keyboard.press('ControlOrMeta+c');await page.keyboard.press('ControlOrMeta+v');await page.waitForFunction(n=>document.querySelectorAll('[data-cs=layers] [data-layer-id]').length===n,initial+1).catch(async error=>{console.error('clipboard diagnostics',await page.evaluate(()=>({events:window.clipboardEvents,rows:document.querySelectorAll('[data-cs=layers] [data-layer-id]').length,error:document.querySelector('[data-cs=error]').textContent})));throw error;});objects=await saved();assert.equal(objects.length,initial+1);assert.equal(objects.at(-1).text,'Input and clipboard');assert.equal(objects.at(-1).binding,undefined);
    const pasted=objects.at(-1).id;await page.keyboard.press('ControlOrMeta+x');assert.equal((await saved()).length,initial);await page.keyboard.press('ControlOrMeta+v');await page.waitForFunction(n=>document.querySelectorAll('[data-cs=layers] [data-layer-id]').length===n,initial+1);objects=await saved();assert.equal(objects.length,initial+1);assert.ok(!objects.some(o=>o.id===pasted));
    await page.keyboard.press('ControlOrMeta+z');assert.equal((await saved()).length,initial);await page.keyboard.press('ControlOrMeta+z');assert.equal((await saved()).length,initial+1);
    await page.locator('[data-panel=assets]').click();const search=page.locator('[data-cs=asset-search]');await search.fill('\u6b63\u5e38\u8f93\u5165\u6846');await search.press('Backspace');assert.equal(await search.inputValue(),'\u6b63\u5e38\u8f93\u5165');await page.keyboard.press('ControlOrMeta+s');await waitForSave(page);assert.equal((await loadProject(p.id)).draft.title,p.draft.title);assert.equal((await loadProject(p.id)).draft.slides[0].canvas.objects.length,initial+1);
    assert.deepEqual(errors,[]);
  } finally {await context.close();}
});

test('Pasting across pages retains images and rotated groups and isolates locks and deletions', {timeout:90000}, async()=>{
  const context=await browser.newContext({viewport:{width:1700,height:1150},permissions:['clipboard-read','clipboard-write']}),page=await context.newPage();page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  let p=await action('canvas_new',{title:'Cross-page clipboard'});const image=await sharp({create:{width:80,height:60,channels:3,background:'#c67d61'}}).png().toBuffer();const upload=await action('background_upload',{id:p.id,revision:p.revision,name:'Clipboard artwork',data:image.toString('base64')});p=upload.project;
  const draft=structuredClone(p.draft);draft.slides[0].canvas.objects=[{type:'Rect',id:'keyboard-locked',name:'\u9501\u5b9aColor block',left:0,top:0,width:1080,height:1440,fill:'#faf5ec',locked:true},{type:'Group',id:'keyboard-group',name:'Copyable group',left:150,top:300,width:600,height:200,angle:15,scaleX:1.2,scaleY:1.2,opacity:.8,objects:[{type:'Textbox',id:'keyboard-child',name:'\u7ec4\u5185\u6807\u9898',left:-260,top:-70,width:380,text:'Keep layers',fontSize:48,fontFamily:'PingFang SC',fill:'#302d29',binding:'title'},{type:'Image',id:'keyboard-image',name:'\u7ec4\u5185\u56fe\u7247',left:160,top:-30,width:80,height:60,assetRef:{kind:'design',id:upload.asset.id}}]}];p=await edit(p,draft);
  const saved=async()=>{await waitForSave(page);p=await loadProject(p.id);return p;};
  try {
    await page.goto(origin);await page.locator(`[data-open="${p.id}"]`).click();await page.locator('canvas.upper-canvas').waitFor();await page.locator('[data-cs=tab-layers]').click();await page.getByRole('button',{name:'◯ \u9501\u5b9aColor block',exact:true}).click();await page.keyboard.press('Backspace');p=await loadProject(p.id);assert.equal(p.draft.slides[0].canvas.objects.length,2);
    await page.keyboard.press('ControlOrMeta+a');await page.keyboard.press('ControlOrMeta+c');await page.locator('[data-cs=add-page]').click();await page.keyboard.press('ControlOrMeta+v');await page.waitForFunction(()=>document.querySelectorAll('[data-cs=layers] [data-layer-id]').length===1);await saved();
    assert.equal(p.draft.slides.length,2);const group=p.draft.slides[1].canvas.objects[0];assert.equal(group.type,'Group');assert.equal(group.angle,15);assert.equal(group.scaleX,1.2);assert.equal(group.opacity,.8);assert.equal(group.objects.length,2);assert.deepEqual(group.objects.find(o=>o.type==='Image').assetRef,{kind:'design',id:upload.asset.id});assert.equal(group.objects.find(o=>o.type==='Textbox').binding,undefined);assert.ok(![group.id,...group.objects.map(o=>o.id)].some(id=>id.startsWith('keyboard-')));
    await page.locator(`[data-expand="${group.id}"]`).click();await page.getByRole('button',{name:'T Keep layers',exact:true}).click();await page.keyboard.press('Delete');await saved();assert.equal(p.draft.slides[1].canvas.objects[0].objects.length,1);await page.getByRole('button',{name:'▧ \u7ec4\u5185\u56fe\u7247',exact:true}).click();await page.keyboard.press('Backspace');await saved();assert.equal(p.draft.slides[1].canvas.objects.length,0);assert.equal(await page.locator('[data-cs=group-crumb]').isVisible(),false);
    // Unmount the editor, then ensure stale global listeners cannot delete a new instance's selection twice.
    await page.locator('[data-step="3"]').click();await page.locator('[data-step="2"]').click();await page.locator('canvas.upper-canvas').waitFor();await page.getByRole('button',{name:'\u7f16\u8f91\u7b2c 2 \u9875',exact:true}).click();await page.locator('[data-cs=add-text]').click();await page.keyboard.press('ControlOrMeta+d');await page.waitForFunction(()=>document.querySelectorAll('[data-cs=layers] [data-layer-id]').length===2);await saved();assert.equal(p.draft.slides[1].canvas.objects.length,2);await page.keyboard.press('Delete');await saved();assert.equal(p.draft.slides[1].canvas.objects.length,1);await page.keyboard.press('ControlOrMeta+z');await saved();assert.equal(p.draft.slides[1].canvas.objects.length,2);assert.equal(p.draft.slides[0].canvas.objects.length,2);assert.deepEqual(errors,[]);
  } finally {await context.close();}
});

test('Any project can insert library assets with source and licensing information', {timeout:60000}, async()=>{
  const id='a'.repeat(64),root=path.join(process.env.CONTENT_STUDIO_HOME,'personal-assets');
  await fs.mkdir(root,{recursive:true});
  const item={id,name:'Landscape preview',category:'\u56fe\u7247',tags:'Open country',author:'Asset author',source:'https://example.com/photo',license:'CC0',licenseUrl:'https://creativecommons.org/publicdomain/zero/1.0/'};
  const png=await sharp({create:{width:80,height:60,channels:4,background:'#559966'}}).png().toBuffer();
  await Promise.all([fs.writeFile(path.join(root,'catalog.json'),JSON.stringify([item,...Array.from({length:26},(_,i)=>({...item,name:'Landscape sample '+i}))])),fs.writeFile(path.join(root,id+'.png'),png),fs.writeFile(path.join(root,id+'.thumb.png'),png)]);
  const work=await action('canvas_new',{title:'Shared asset check'});
  const page=await browser.newPage({viewport:{width:1600,height:1000}});
  try{
    await page.goto(origin+'/?work='+work.id+'&step=canvas');
    await page.locator('[data-panel=assets]').click();
    await page.locator('[data-category=photos]').click();
    await page.locator('[data-cs=asset-search]').fill('Open country');
    const cards=page.locator('[data-cs=asset-list] > div > button');
    await cards.nth(23).waitFor();
    assert.equal(await cards.count(),24);
    await page.locator('.cs-left').evaluate(drawer=>{drawer.scrollTop=drawer.scrollHeight;});
    await cards.nth(26).waitFor();
    assert.equal(await page.getByText('\u4e0b\u4e00\u9875',{exact:true}).count(),0);
    assert.equal(await page.locator('[data-cs=asset-list]').getByText('\u6765\u6e90\u4e0e\u6388\u6743',{exact:true}).count(),0);
    assert.deepEqual(await page.locator('[data-cs=asset-category] button').allTextContents(),['\u9879\u76ee','\u63d2\u753b','\u7167\u7247','\u52a8\u6548','\u5f62\u72b6']);
    const alignment=await page.locator('.cs-asset-search').evaluate(label=>{
      const icon=label.querySelector('svg').getBoundingClientRect();
      const input=label.querySelector('input').getBoundingClientRect();
      return icon.right<=input.left&&Math.abs(icon.y+icon.height/2-input.y-input.height/2)<1;
    });
    assert.equal(alignment,true);
    const card=cards.filter({hasText:'Landscape preview'});
    await card.click();
    await page.waitForFunction(name=>window.testEditor.canvas.getObjects().some(o=>o.name===name && o.assetRef?.kind==='design'),item.name);
    await waitForSave(page);
    const saved=await loadProject(work.id),asset=saved.designAssets.find(a=>a.name===item.name);
    assert.equal(asset.attribution.source,item.source);
    assert.equal(asset.attribution.license,item.license);
    assert.ok(saved.draft.slides[0].canvas.objects.some(o=>o.assetRef?.id===asset.id));
  }finally{await page.close();}
});

test('Animated library assets play and preserve frames in preview and export', {timeout:90000}, async()=>{
  const {encodeAnimation}=await import('../server/animated-image.js');
  const id='b'.repeat(64),root=path.join(process.env.CONTENT_STUDIO_HOME,'personal-assets');
  const raw=async background=>sharp({create:{width:120,height:120,channels:4,background}}).raw().toBuffer();
  const red=await raw('#ff0000'),blue=await raw('#0000ff');
  const webp=await encodeAnimation([red,blue],120,120,[300,300]);
  const png=await sharp(red,{raw:{width:120,height:120,channels:4}}).png().toBuffer();
  await fs.mkdir(root,{recursive:true});
  await fs.writeFile(path.join(root,'catalog.json'),JSON.stringify([{id,category:'\u52a8\u6548',name:'Red and blue motion',previewFormat:'webp',author:'fixture',source:'https://example.com/motion',license:'CC0'}]));
  await fs.writeFile(path.join(root,id+'.png'),png);
  await fs.writeFile(path.join(root,id+'.webp'),webp);
  const p=await action('canvas_new',{title:'Animation check'});
  const page=await browser.newPage({viewport:{width:1600,height:1000}});
  try{
    await page.goto(origin+'/?work='+p.id+'&step=canvas');
    await page.locator('[data-panel=assets]').click();
    await page.locator('[data-category=motion]').click();
    let releaseMotion;
    const motionGate=new Promise(resolve=>{releaseMotion=resolve;});
    await page.route('**/api',async route=>{
      const request=route.request().postDataJSON();
      if(request?.action==='canvas_asset')await motionGate;
      await route.continue();
    });
    await page.getByRole('button',{name:'Red and blue motion',exact:true}).click();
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

test('Reflow opens a preview and local autosave survives reload', {timeout:30000}, async () => {
  const work=await action('canvas_new',{title:'Canvas save check'});
  const page=await browser.newPage({viewport:{width:1200,height:850}});
  try {
    await page.goto(origin+'/?work='+work.id+'&step=canvas');
    const reflow=page.locator('[data-cs=reflow]');
    await reflow.click();
    const dialog=page.getByRole('dialog',{name:'\u6309\u65b0\u6bd4\u4f8b\u91cd\u65b0\u6392\u7248'});
    await dialog.waitFor();
    const help=dialog.getByText('\u4fdd\u7559\u539f\u6709\u98ce\u683c\u3001\u6587\u5b57\u548c\u56fe\u7247，\u6309\u5f53\u524d\u6bd4\u4f8b\u91cd\u65b0\u5e03\u5c40\u3002',{exact:true});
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

test('Blank canvas accepts pasted text and images and updates its background immediately', async () => {
  let work = await action('canvas_new', {title:'Blank creation'});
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
      data.setData('text/plain','Text on the clipboard');
      document.activeElement.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
    });
    await page.waitForFunction(()=>window.testEditor.canvas.getObjects().some(o=>o.text==='Text on the clipboard'));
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
    await page.getByLabel('\u753b\u5e03\u5e95\u8272',{exact:true}).fill('#386050');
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
