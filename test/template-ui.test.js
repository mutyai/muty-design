import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {chromium} from 'playwright';
import {MAX_CANVAS_PAGES} from '../web/canvas-limits.js';
process.env.CONTENT_STUDIO_HOME=await fs.mkdtemp(path.join(os.tmpdir(),'studio-template-ui-'));
const {action}=await import('../server/service.js');
const {widgetHtml}=await import('../server/widget.js');
const {loadProject}=await import('../server/store.js');
const {exportTemplate}=await import('../server/template-library.js');
const {stopTemplateAIJobs}=await import('../server/template-ai.js');
// Use a deterministic offline catalog with the local renderer for UI interactions.
const {cloudLibrary}=await import('../server/template-cloud.js');
const {canvasTemplates}=await import('../server/canvas-templates.js');
const {builtin}=await import('../server/template-library.js');
cloudLibrary.metadata=async()=>({enabled:true,templates:canvasTemplates.map(t=>({...builtin(t),origin:'cloud',sourceId:t.id}))});
let server,browser,origin;
async function newPage(options,{chinese=true}={}){
  const page=await browser.newPage(options);
  if(chinese)await page.addInitScript(()=>{if(!localStorage.getItem('muty-design.language'))localStorage.setItem('muty-design.language','zh-CN');});
  return page;
}
before(async()=>{const html=await widgetHtml();server=http.createServer(async(req,res)=>{if(req.url==='/api'){try{let raw='';for await(const c of req)raw+=c;const b=JSON.parse(raw),data=await action(b.action,b.args);res.setHeader('Content-Type','application/json');res.end(JSON.stringify({data}));}catch(e){res.writeHead(400,{'Content-Type':'application/json'});res.end(JSON.stringify({error:e.message}));}}else{res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);}});await new Promise(r=>server.listen(0,'127.0.0.1',r));origin='http://127.0.0.1:'+server.address().port;browser=await chromium.launch({channel:'chrome',headless:true});});
after(async()=>{stopTemplateAIJobs();await browser?.close();await new Promise(r=>server?.close(r));await fs.rm(process.env.CONTENT_STUDIO_HOME,{recursive:true,force:true});});

test('The canvas toolbar saves a deck at the page limit and My Templates can remove it', {timeout:60000}, async()=>{
  const created=await action('canvas_new',{title:'Template management'});
  const draft=structuredClone(created.draft);
  const original=draft.slides[0];
  draft.slides=Array.from({length:MAX_CANVAS_PAGES},(_,index)=>{
    const slide=structuredClone(original);
    for(const object of slide.canvas.objects)object.id+='-'+index;
    return slide;
  });
  const work=await action('edit',{id:created.id,revision:created.revision,draft});
  const page=await newPage({viewport:{width:1280,height:850}});
  page.setDefaultTimeout(12000);
  try{
    let catalogueRequests=0;
    page.on('request',request=>{
      if(request.method()==='POST'&&request.url().endsWith('/api')&&request.postDataJSON()?.action==='template_list')catalogueRequests++;
    });
    await page.addInitScript(()=>localStorage.setItem('studio-sidebar-collapsed','true'));
    await page.goto(origin+'/?work='+work.id+'&step=canvas');
    await page.locator('canvas.upper-canvas').waitFor();
    const templateTab=page.locator('[data-cs=tab-design]');
    const drawer=page.locator('[data-cs=drawer]');
    assert.equal(await drawer.isVisible(),false);
    assert.equal(await templateTab.getAttribute('aria-expanded'),'false');
    assert.equal(catalogueRequests,0);
    await templateTab.click();
    await drawer.waitFor({state:'visible'});
    await page.locator('[data-tpl=results] .tpl-card').first().waitFor();
    assert.equal(await templateTab.getAttribute('aria-expanded'),'true');
    await templateTab.click();
    await drawer.waitFor({state:'hidden'});
    const sidebarGeometry=()=>page.locator('.shell > .sidebar').evaluate(sidebar=>{
      const center=element=>{const rect=element.getBoundingClientRect();return rect.left+rect.width/2;};
      const buttons=[...sidebar.querySelectorAll('.workspace-nav button')];
      return {
        width:sidebar.getBoundingClientRect().width,
        offsets:buttons.map(button=>[center(button)-center(sidebar),center(button.querySelector('svg'))-center(sidebar)])
      };
    });
    const canvasSidebar=await sidebarGeometry();
    assert.equal(canvasSidebar.width,56);
    assert.ok(canvasSidebar.offsets.every(pair=>pair.every(offset=>Math.abs(offset)<=1)));
    await page.setViewportSize({width:700,height:850});
    assert.deepEqual(await sidebarGeometry(),canvasSidebar);
    assert.ok(await page.locator('.main').evaluate(main=>main.getBoundingClientRect().left>=document.querySelector('.sidebar').getBoundingClientRect().right));
    await page.setViewportSize({width:1280,height:850});
    const saveTemplate=page.getByRole('button',{name:'\u4fdd\u5b58\u4e3a\u6a21\u677f',exact:true});
    assert.equal(await saveTemplate.innerText(),'');
    assert.equal(await saveTemplate.locator('svg').count(),1);
    await saveTemplate.click();
    const save=page.getByRole('dialog',{name:'\u4fdd\u5b58\u4e3a\u6a21\u677f',exact:true});
    assert.equal(await save.getByLabel('\u4fdd\u5b58\u8303\u56f4').inputValue(),'deck');
    const firstDerivative=page.waitForResponse(r=>r.url().endsWith('/api')&&r.request().postDataJSON()?.action==='template_preview_put');
    await save.getByLabel('\u6a21\u677f\u540d\u79f0').fill('Reusable deck');
    await save.getByRole('button',{name:'\u4fdd\u5b58\u5230\u6211\u7684\u6a21\u677f'}).click();
    await page.getByText('\u5df2\u4fdd\u5b58\u5230\u6211\u7684\u6a21\u677f：Reusable deck',{exact:true}).waitFor();
    const [entry]=(await action('template_list',{tab:'mine',query:'Reusable deck'})).templates;
    assert.equal(entry.variantCount,MAX_CANVAS_PAGES);
    const derivative=await firstDerivative;
    assert.equal((await derivative.json()).data.saved,true);
    const {variantId,templateId}=derivative.request().postDataJSON().args;
    assert.equal(templateId,entry.id);
    const cached=await action('template_thumbnail',{templateId,variantId,preferPreview:true});
    assert.ok(cached.previewImage.startsWith('data:image/webp;base64,'));
    const bundle=await exportTemplate(entry.id);
    const imported=await action('template_import',{package:bundle});
    assert.equal(imported.variantCount,MAX_CANVAS_PAGES);
    await action('template_update',{templateId:imported.id,archived:true});
    await page.getByRole('button',{name:'\u5220\u9664\u6a21\u677f Reusable deck'}).waitFor();

    await page.getByRole('button',{name:'\u4fdd\u5b58\u4e3a\u6a21\u677f',exact:true}).click();
    await save.getByLabel('\u4fdd\u5b58\u8303\u56f4').selectOption('page');
    await save.getByLabel('\u6a21\u677f\u540d\u79f0').fill('Standalone cover');
    await save.getByRole('button',{name:'\u4fdd\u5b58\u5230\u6211\u7684\u6a21\u677f'}).click();
    await page.getByText('\u5df2\u4fdd\u5b58\u5230\u6211\u7684\u6a21\u677f：Standalone cover',{exact:true}).waitFor();
    const deleteSingle=page.getByRole('button',{name:'\u5220\u9664\u6a21\u677f Standalone cover'});
    await deleteSingle.click();
    const confirm=page.getByRole('dialog',{name:'\u5220\u9664\u6a21\u677f'});
    await confirm.getByRole('button',{name:'\u5220\u9664\u6a21\u677f'}).click();
    await deleteSingle.waitFor({state:'detached'});
    assert.equal((await action('template_list',{tab:'mine',query:'Standalone cover'})).templates.length,0);

    const saved=await loadProject(work.id);
    await page.getByRole('button',{name:'\u6a21\u677f\u4e2d\u5fc3',exact:true}).click();
    assert.deepEqual(await sidebarGeometry(),canvasSidebar);
    await page.getByRole('button',{name:'\u6211\u7684\u6a21\u677f',exact:true}).click();
    await page.locator('#gallery-pages').selectOption('custom');
    const count=page.getByRole('dialog',{name:'\u81ea\u5b9a\u4e49\u9875\u6570'}).getByRole('spinbutton');
    await count.fill(String(MAX_CANVAS_PAGES));await count.press('Enter');
    const card=page.locator(`[data-reference-id="${entry.id}"]`);
    await card.hover();
    await card.getByRole('button',{name:'\u5220\u9664\u6a21\u677f Reusable deck'}).click();
    await confirm.getByRole('button',{name:'\u53d6\u6d88'}).click();
    assert.equal(await card.count(),1);
    await card.hover();
    await card.getByRole('button',{name:'\u5220\u9664\u6a21\u677f Reusable deck'}).click();
    await confirm.getByRole('button',{name:'\u5220\u9664\u6a21\u677f'}).click();
    await page.getByText('\u5df2\u5220\u9664\u6a21\u677f',{exact:true}).waitFor();
    await card.waitFor({state:'detached'});
    await assert.rejects(action('template_thumbnail',{templateId:entry.id}),{message:"this_template_was_removed"});
    assert.deepEqual((await loadProject(work.id)).draft,saved.draft);
  }finally{await page.close();}
});

test('The gallery filters by page count and loads thumbnails on scroll', {timeout:60000},async()=>{
  const p=await action('canvas_new',{title:'Choose a different layout'}),page=await newPage({viewport:{width:1700,height:1150}}),requested=new Set();
  page.on('request',request=>{try{const data=JSON.parse(request.postData()||'{}');if(data.action==='template_thumbnail')requested.add(data.args.templateId);}catch{}});
  try{
    await page.goto(origin);await page.locator(`[data-open="${p.id}"]`).click();await page.locator('[data-cs=tab-design]').click();await page.locator('[data-tpl=results] .tpl-thumb img').first().waitFor();assert.ok(requested.size<15,'\u6253\u5f00\u9762\u677f\u4e0d\u5e94\u7acb\u5373\u6e32\u67d3\u6574\u4e2a\u6a21\u677f\u5e93');
    const all=(await action('template_list',{tab:'recommended'})).templates;
    assert.equal(await page.getByLabel('\u6a21\u677f\u98ce\u683c',{exact:true}).count(),0);
    const pageCount=all[0].variants.length;
    const filtered=all.filter(item=>item.variants.length===pageCount);
    if(pageCount>10){await page.locator('[data-tpl=page-count]').selectOption('custom');const input=page.getByRole('textbox',{name:'\u81ea\u5b9a\u4e49\u9875\u6570',exact:true});await input.fill(String(pageCount));await input.press('Enter');}
    else await page.locator('[data-tpl=page-count]').selectOption(String(pageCount));
    await page.waitForFunction(count=>document.querySelectorAll('[data-tpl=results] .tpl-card').length===count,filtered.length);
    await page.getByLabel('\u6a21\u677f\u9875\u6570',{exact:true}).selectOption('all');
    await page.waitForFunction(count=>document.querySelectorAll('[data-tpl=results] .tpl-card').length===count,all.length);
    const last=all.at(-1);
    await page.waitForFunction(id=>{
      const thumbnail=document.querySelector(`[data-tpl=results] [data-tpl-thumb="${id}"]`);
      if(thumbnail?.querySelector('img'))return true;
      thumbnail?.scrollIntoView({block:'nearest'});
      return false;
    },last.id);
    assert.ok(requested.has(last.id));
  }finally{await page.close();}
});

test('The template panel supports search, favorites, preview cancellation and saving', {timeout:120000},async()=>{
  let p=await action('canvas_new',{title:'A new perspective'});const original=structuredClone(p.draft);const page=await newPage({viewport:{width:1700,height:1150},deviceScaleFactor:2});page.setDefaultTimeout(30000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  try{
    await page.goto(origin);await page.locator(`[data-open="${p.id}"]`).click();await page.locator('[data-cs=tab-design]').click();await page.locator('[data-tpl-open="tech"]').first().scrollIntoViewIfNeeded();await page.locator('[data-tpl-open="tech"] img').first().waitFor();assert.equal(await page.locator('[data-tpl=results] .tpl-card').count(),(await action('template_list',{tab:'recommended'})).templates.length);const originalPixels=await page.locator('canvas.lower-canvas').evaluate(el=>el.toDataURL());await page.locator('[data-tpl="query"]').fill('\u6211\u7684\u5bb6\u4e61');await page.locator('[data-tpl="search"]').click();await page.waitForFunction(()=>document.querySelectorAll('.tpl-card').length===1);await page.locator('[data-tpl-open="photostory"] img').first().waitFor();assert.equal(await page.locator('.tpl-card').count(),1);
    await page.getByRole('button',{name:'\u6536\u85cf \u6444\u5f71\u53d9\u4e8b',exact:true}).click();await page.getByRole('tab',{name:'\u6536\u85cf',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('.tpl-card').length===1);assert.equal(await page.locator('.tpl-card').count(),1);await page.locator('[data-tpl-tab=recommended]').click();await page.locator('[data-tpl="query"]').fill('');await page.locator('[data-tpl="search"]').click();
    await page.locator('.tpl-card-preview[data-tpl-open="tech"]').click();
    const restyle=page.locator('.tpl-restyle');
    await restyle.locator('figure img').first().waitFor();
    assert.deepEqual((await loadProject(p.id)).draft,original);
    await restyle.locator('[data-tpl-close]').click();
    await restyle.waitFor({state:'detached'});
    assert.equal(await page.locator('canvas.lower-canvas').evaluate(el=>el.toDataURL()),originalPixels);
    await page.locator('[data-cs="save-template"]').click();await page.getByRole('dialog',{name:'\u4fdd\u5b58\u4e3a\u6a21\u677f'}).waitFor();await page.locator('[data-tpl-name]').fill('My editable cover');await page.locator('[data-tpl-tags]').fill('\u5bb6\u4e61 \u6444\u5f71');await page.locator('[data-tpl-save]').click();await page.getByRole('dialog',{name:'\u4fdd\u5b58\u4e3a\u6a21\u677f'}).waitFor({state:'detached',timeout:45000});await page.locator('[data-tpl=results] .tpl-card').filter({hasText:'My editable cover'}).waitFor();assert.equal(await page.getByRole('tab',{name:'\u6211\u7684\u6a21\u677f',exact:true}).getAttribute('aria-selected'),'true');
    await page.locator('[data-tpl="import"]').click();
    assert.deepEqual(await page.locator('.tpl-add-template input[type=file]').evaluateAll(inputs=>inputs.map(i=>i.accept)),['.pptx','image/png,image/jpeg']);
    await page.locator('.tpl-add-template [data-tpl-close]').click();
    await page.locator('[data-tpl-tab=recommended]').click();await page.locator('[data-tpl-open="bold"]').first().scrollIntoViewIfNeeded();await page.locator('[data-tpl-open="bold"] img').first().waitFor();await fs.mkdir('test-results',{recursive:true});await page.screenshot({path:'test-results/template-library-editor.png'});assert.deepEqual(errors,[]);
  }catch(error){await page.screenshot({path:'test-results/template-library-ui-failure.png'}).catch(()=>{});console.error('Template UI diagnostic',await page.locator('[data-cs=error]').textContent(),errors);throw error;}finally{await page.close();}
});

test('AI-created templates can be previewed and reused while preserving project copy', {timeout:90000},async()=>{
  const {fakeTemplateAIPlan}=await import('./template-ai-fixtures.js');const executable=path.join(process.env.CONTENT_STUDIO_HOME,'template-ui-codex.cjs');await fs.writeFile(executable,`#!/usr/bin/env node\nconst fs=require('fs'),a=process.argv,k=a.indexOf('--output-last-message');if(k<0){console.log('Logged in for fixture');process.exit(0);}fs.writeFileSync(a[k+1],JSON.stringify(${JSON.stringify(fakeTemplateAIPlan())}));`);await fs.chmod(executable,0o700);const previous=process.env.CODEX_BIN;process.env.CODEX_BIN=executable;
  const p=await action('canvas_new',{title:'Does the working query give the right answer?'}),original=structuredClone(p.draft),page=await newPage({viewport:{width:1700,height:1150}});page.setDefaultTimeout(30000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  try{
    await page.goto(origin+'/?work='+p.id+'&step=canvas');
    await page.locator('[data-cs=tab-design]').click();
    await page.locator('[data-tpl="mode-create"]').click();
    await page.locator('[data-tpl="query"]').fill('My hometown in black and white with warm yellow accents');
    await page.locator('[data-tpl="ai"]').click();
    await page.locator('[data-tpl-tab=mine][aria-selected=true]').waitFor();
    const candidate=page.locator('[data-tpl=results] .tpl-card-preview').first();
    await candidate.locator('img').waitFor();
    const dialog=page.locator('.tpl-restyle');
    await dialog.locator('figure img').first().waitFor();
    await dialog.locator('[data-tpl-close]').click();
    await dialog.waitFor({state:'detached'});
    assert.deepEqual((await loadProject(p.id)).draft,original);
    const savedId=await candidate.getAttribute('data-tpl-open');
    assert.ok((await action('template_list',{tab:'mine'})).templates.some(t=>t.id===savedId));
    await page.locator('[data-tpl-tab=recommended]').click();
    await page.locator('[data-tpl-open=magazine]').first().waitFor();
    assert.equal(await page.locator(`[data-tpl-open="${savedId}"]`).count(),0);
    assert.deepEqual(errors,[]);
  }catch(error){await page.screenshot({path:'test-results/template-ai-ui-failure.png'});console.error('AI UI diagnostic',await page.locator('[data-cs=error]').textContent(),errors);throw error;}finally{if(previous===undefined)delete process.env.CODEX_BIN;else process.env.CODEX_BIN=previous;await page.close();}
});

test('PowerPoint import previews the design and confirms slots before saving', {timeout:90000},async()=>{
  const {localPython}=await import('../server/local-extractor.js'),{execFile}=await import('node:child_process'),{promisify}=await import('node:util');const fixture=path.resolve('test-results/pptx-ui-fixtures');await promisify(execFile)(await localPython(),[path.resolve('test/template-pptx-fixtures.py'),fixture]);
  const p=await action('canvas_new',{title:'PowerPoint import preserves draft'}),before=structuredClone(p.draft),page=await newPage({viewport:{width:1700,height:1150}});page.setDefaultTimeout(30000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  try{
    await page.goto(origin);await page.locator(`[data-open="${p.id}"]`).click();await page.locator('[data-cs=tab-design]').click();await page.locator('[data-tpl="import"]').click();await page.locator('.tpl-add-template [data-pptx]').setInputFiles(path.join(fixture,'original-template-samples.pptx'));const dialog=page.getByRole('dialog',{name:'\u5bfc\u5165 PPTX \u6a21\u677f'});await dialog.getByRole('button',{name:'\u6309\u9884\u89c8\u5bfc\u5165\u6a21\u677f\u5e93',exact:true}).waitFor();assert.equal(await dialog.locator('[data-tpl-pages] figure').count(),3);assert.ok(await dialog.locator('[data-tpl-slot]').count()>8);assert.deepEqual((await loadProject(p.id)).draft,before);await dialog.locator('[data-tpl-name]').fill('\u6211\u7684 PPTX \u5957\u88c5');await page.screenshot({path:'test-results/template-pptx-import-preview.png'});await dialog.getByRole('button',{name:'\u6309\u9884\u89c8\u5bfc\u5165\u6a21\u677f\u5e93',exact:true}).click();await dialog.waitFor({state:'detached',timeout:45000});await page.locator('.tpl-card').filter({hasText:'\u6211\u7684 PPTX \u5957\u88c5'}).locator('img').waitFor();assert.deepEqual((await loadProject(p.id)).draft,before);assert.deepEqual(errors,[]);
  }catch(error){await page.screenshot({path:'test-results/template-pptx-ui-failure.png'});console.error('PPTX UI diagnostic',await page.locator('[data-cs=error]').textContent(),errors);throw error;}finally{await page.close();}
});

test('Hovering cycles thumbnail pages and leaving stops it without editing the work', {timeout:60000},async()=>{
  const p=await action('canvas_new',{title:'Browsing preserves my work'}),original=structuredClone(p.draft),page=await newPage({viewport:{width:1700,height:1150}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  try{
    await page.goto(origin);await page.locator(`[data-open="${p.id}"]`).click();await page.locator('[data-cs=tab-design]').click();
    const card=page.locator('.tpl-card-preview[data-tpl-open="magazine"]'),host=card.locator('.tpl-thumb'),badge=card.locator('.tpl-badge');
    await card.scrollIntoViewIfNeeded();await host.locator('img').waitFor();
    assert.equal(await page.locator('[data-tpl=results] .tpl-card small').count(),0);
    assert.equal(await badge.textContent(),'\u7b2c 1/3 \u9875');assert.equal(await badge.evaluate(el=>getComputedStyle(el).opacity),'0');
    let bounds=await card.boundingBox();await page.mouse.move(bounds.x+bounds.width*.8,bounds.y+bounds.height*.6);
    await page.waitForFunction(()=>document.querySelector('[data-tpl-thumb="magazine"]').dataset.previewIndex==='1');assert.equal(await badge.textContent(),'\u7b2c 2/3 \u9875');
    await page.waitForFunction(()=>document.querySelector('[data-tpl-thumb="magazine"]').dataset.previewIndex==='2');
    await page.mouse.move(bounds.x+bounds.width*.2,bounds.y+bounds.height*.6);
    await page.waitForFunction(()=>document.querySelector('[data-tpl-thumb="magazine"]').dataset.previewIndex==='1');
    await page.waitForFunction(()=>document.querySelector('[data-tpl-thumb="magazine"]').dataset.previewIndex==='0');
    await page.waitForFunction(()=>document.querySelector('[data-tpl-thumb="magazine"]').dataset.previewIndex==='2');assert.equal(await badge.textContent(),'\u7b2c 3/3 \u9875');
    await fs.mkdir('test-results',{recursive:true});await page.screenshot({path:'test-results/template-hover-carousel.png'});
    await page.mouse.move(1500,100);const index=await host.getAttribute('data-preview-index');await page.waitForTimeout(1400);assert.equal(await host.getAttribute('data-preview-index'),index);assert.equal(await badge.evaluate(el=>getComputedStyle(el).opacity),'0');
    assert.deepEqual((await loadProject(p.id)).draft,original);assert.deepEqual(errors,[]);
  }finally{await page.close();}
});


test('Fixed and custom page count filters recover from invalid values and empty results', {timeout:60000},async()=>{
 const p=await action('canvas_new',{title:'Page count filter'}),original=structuredClone(p.draft),page=await newPage({viewport:{width:1700,height:1150}});
 const catalog=(await action('template_list',{tab:'recommended'})).templates,allCount=catalog.length,threeCount=catalog.filter(t=>t.variants.length===3).length,sevenCount=catalog.filter(t=>t.variants.length===7).length;const waitCount=n=>page.waitForFunction(count=>document.querySelectorAll('[data-tpl=results] .tpl-card').length===count,n);
 try{
  await page.goto(origin);await page.locator(`[data-open="${p.id}"]`).click();await page.locator('[data-cs=tab-design]').click();await page.locator('[data-tpl=results] .tpl-thumb img').first().waitFor();
  const select=page.getByRole('combobox',{name:'\u6a21\u677f\u9875\u6570',exact:true}),input=page.getByRole('textbox',{name:'\u81ea\u5b9a\u4e49\u9875\u6570',exact:true}),form=page.locator('[data-tpl=custom-pages]');
  assert.deepEqual(await select.locator('option').allTextContents(),['\u5168\u90e8\u9875\u6570',...Array.from({length:10},(_,i)=>`${i+1} \u9875`),'\u81ea\u5b9a\u4e49…']);assert.equal(await page.locator('[data-tpl=kind]').count(),0);
  await select.selectOption('3');await waitCount(threeCount);
  await select.selectOption('custom');await input.fill('0');await input.press('Enter');await page.locator('[data-tpl=page-error]:visible').waitFor();assert.equal(await page.locator('[data-tpl=results] .tpl-card').count(),threeCount);
  await input.fill('2.5');await input.press('Enter');assert.equal(await input.getAttribute('aria-invalid'),'true');await input.press('Escape');assert.equal(await select.inputValue(),'3');
  await select.selectOption('custom');await input.fill('7');await input.press('Enter');await waitCount(sevenCount);assert.equal(await select.locator('option:checked').textContent(),'7 \u9875');assert.equal(await form.isVisible(),false);
  await page.getByRole('tab',{name:'\u6211\u7684\u6a21\u677f',exact:true}).click();await page.locator('.tpl-empty').waitFor();assert.match(await page.locator('.tpl-empty').textContent(),/\u6682\u65e0 7 \u9875\u6a21\u677f/);await page.locator('[data-tpl-tab=recommended]').click();await waitCount(sevenCount);
  const emptyPageCount=catalog.reduce((max,template)=>Math.max(max,template.variants.length),10)+1;
  await select.selectOption('custom');await input.fill(String(emptyPageCount));await input.press('Enter');
  await page.getByText(`\u6682\u65e0 ${emptyPageCount} \u9875\u6a21\u677f\u3002`,{exact:false}).waitFor();
await page.getByRole('button',{name:'\u67e5\u770b\u5168\u90e8\u9875\u6570',exact:true}).click();await waitCount(allCount);assert.equal(await select.inputValue(),'all');
  assert.equal(await page.getByRole('button',{name:'\u6a21\u677f\u9875\u6570\u8bf4\u660e',exact:true}).count(),0);
  await fs.mkdir('test-results',{recursive:true});await page.screenshot({path:'test-results/template-page-count-filter.png'});assert.deepEqual((await loadProject(p.id)).draft,original);
 }finally{await page.close();}
});

test('The outline opens in the canvas and bulk previews are generated on export', async t => {
  const work = await action('canvas_new', {title:'Canvas and export'});
  await action('outline_save', {id:work.id, revision:work.revision, outline:{
    draft:work.draft, pages:[{expression:'editorial', visual:'Typeset copy'}], method:'ai',
  }});
  const page = await newPage({viewport:{width:1280,height:850}});
  t.after(() => page.close());
  page.setDefaultTimeout(15000);
  const calls = [];
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith('/api')) calls.push(request.postDataJSON().action);
  });
  await page.goto(origin+'/?work='+work.id+'&step=outline');
  await page.locator('.outline-workspace').waitFor();
  await page.locator('[data-step="2"]').click();
  await page.locator('.cs-stage canvas.upper-canvas').waitFor();
  assert.ok(!calls.includes('preview'));
  await page.locator('[data-step="3"]').click();
  await page.locator('.delivery-export-options').waitFor();
  assert.equal(calls.filter(call => call === 'preview').length, 1);
});

test('Step navigation becomes available while the canvas loads from My Works', async t => {
  const {writeProject} = await import('../server/store.js');
  const created = await action('canvas_new', {title:'Work step navigation'});
  const project = await loadProject(created.id);
  delete project.draft.slides[0].canvas;
  project.outline = {draft:structuredClone(project.draft), pages:[{expression:'editorial', visual:''}], method:'ai', stage:'done'};
  await writeProject(project);

  const page = await newPage({viewport:{width:1280,height:850}});
  t.after(() => page.close());
  const {promise:canMount, resolve:releaseMount} = Promise.withResolvers();
  const {promise:mountRequested, resolve:markMountRequested} = Promise.withResolvers();
  await page.route('**/api', async route => {
    if (route.request().postDataJSON().action === 'canvas_enable') {
      markMountRequested();
      await canMount;
    }
    await route.continue();
  });

  try {
    await page.goto(origin+'/?new=1');
    await page.locator('.workspace-nav [data-workspace="works"]').click();
    await page.locator(`.works-workspace [data-open="${project.id}"]`).click();
    await mountRequested;
    await page.waitForFunction(() => !document.querySelector('[data-step="1"]')?.disabled, null, {timeout:5000});
    assert.ok(await page.locator('[data-step="0"]').isEnabled());
    assert.ok(await page.locator('[data-step="3"]').isEnabled());
  } finally { releaseMount(); }

  await page.locator('.cs-stage canvas.upper-canvas').waitFor();
  await page.locator('[data-step="1"]').click();
  await page.locator('.outline-workspace').waitFor();
});

test('Work cards expose rename and delete actions in the gallery', async t => {
  const current = await action('canvas_new', {title:'Current canvas'});
  const work = await action('canvas_new', {title:'Work to manage'});
  const page = await newPage({viewport:{width:1280,height:850}});
  t.after(() => page.close());
  page.setDefaultTimeout(10000);

  await page.goto(origin+'/?work='+current.id+'&step=canvas');
  await page.locator('.cs-stage canvas.upper-canvas').waitFor();
  await page.locator('.workspace-nav [data-workspace="works"]').click();
  const card = page.locator('.work-card').filter({has:page.locator(`[data-open="${work.id}"]`)});
  const menu = card.getByLabel('\u7ba1\u7406\u4f5c\u54c1 Work to manage');
  await card.hover();
  await page.waitForFunction(id => {
    const summary = document.querySelector(`.work-card:has([data-open="${id}"]) summary`);
    return summary && getComputedStyle(summary).opacity === '1';
  }, work.id);
  await menu.click();
  await card.getByRole('button', {name:'\u91cd\u547d\u540d',exact:true}).click();
  const rename = page.getByRole('dialog', {name:'\u91cd\u547d\u540d\u4f5c\u54c1'});
  await rename.getByRole('textbox', {name:'\u4f5c\u54c1\u540d\u79f0'}).fill('Renamed work');
  await rename.getByRole('button', {name:'\u4fdd\u5b58',exact:true}).click();
  await card.getByText('Renamed work', {exact:true}).waitFor();

  const renamedMenu = card.getByLabel('\u7ba1\u7406\u4f5c\u54c1 Renamed work');
  await renamedMenu.focus();
  await renamedMenu.press('Enter');
  await card.getByRole('button', {name:'\u6c38\u4e45\u5220\u9664',exact:true}).click();
  const confirm = page.getByRole('dialog', {name:'\u6c38\u4e45\u5220\u9664\u4f5c\u54c1'});
  await confirm.getByRole('button', {name:'\u53d6\u6d88'}).click();
  assert.equal((await loadProject(work.id)).name, 'Renamed work');
  await card.hover();
  await renamedMenu.click();
  await card.getByRole('button', {name:'\u6c38\u4e45\u5220\u9664',exact:true}).click();
  await confirm.getByRole('button', {name:'\u6c38\u4e45\u5220\u9664',exact:true}).click();
  await card.waitFor({state:'detached'});
  await assert.rejects(loadProject(work.id));
  assert.equal((await loadProject(current.id)).name,'Current canvas');
});

test('Switching the workbench to English persists the language and preserves user copy', async t => {
  const work = await action('canvas_new', {title:'\u4fdd\u7559\u539f\u540d <\u590f\u5929>'});
  await action('outline_save', {id:work.id, revision:work.revision, outline:{
    draft:work.draft, pages:[{expression:'editorial',visual:'\u624b\u7ed8\u5730\u56fe'}], method:'ai',
  }});
  const template = await action('template_save', {id:work.id, name:'\u77e5\u8bc6\u5e72\u8d27'});
  const page = await newPage({viewport:{width:1100,height:850}},{chinese:false});
  t.after(() => page.close());
  const errors=[];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(origin+'/?new=1');
  await page.locator('#creation-idea').fill('\u8bf7\u5236\u4f5c\u65c5\u884c\u624b\u8d26');
  const footerLanguage = page.locator('.sidebar-footer .studio-language');
  assert.equal(await page.locator('html').getAttribute('lang'),'en');
  const languageMenu=page.locator('.sidebar-footer .studio-language-menu');
  assert.equal(await languageMenu.locator('[data-language]').count(),6);
  const selectLanguage=async language=>{await footerLanguage.click();await languageMenu.locator(`[data-language="${language}"]`).click();};
  assert.ok(await footerLanguage.evaluate(button => button.getBoundingClientRect().bottom > innerHeight - 65));
  await page.locator('#toggle-sidebar').click();
  assert.equal(await page.locator('html').getAttribute('lang'),'en');
  await selectLanguage('zh-CN');
  await page.getByRole('button',{name:'\u6211\u7684\u4f5c\u54c1',exact:true}).waitFor();
  await selectLanguage('en');
  await page.getByRole('button',{name:'My Projects',exact:true}).waitFor();
  await page.locator('#toggle-sidebar').click();
  assert.equal(await page.locator('html').getAttribute('lang'),'en');
  assert.equal(await page.locator('#creation-idea').inputValue(),'\u8bf7\u5236\u4f5c\u65c5\u884c\u624b\u8d26');
  assert.equal(await page.locator('html').getAttribute('lang'),'en');
  await page.setViewportSize({width:600,height:850});
  assert.ok(await page.locator('.mobile-language .studio-language').isVisible());
  await page.setViewportSize({width:1100,height:850});

  await page.goto(origin+'/?work='+work.id+'&step=outline');
  await page.getByRole('heading',{name:'Edit Outline',exact:true}).waitFor();
  assert.equal(await page.locator('[data-field="visual"]').inputValue(),'\u624b\u7ed8\u5730\u56fe');
  await page.locator('[data-step="2"]').click();
  await page.getByRole('navigation',{name:'Design Tools'}).waitFor();
  assert.equal(await page.locator('.project-title-line h1').innerText(),work.name);
  await page.getByRole('button',{name:'Templates',exact:true}).click();
  await page.getByText('Apply Template',{exact:true}).waitFor();
  assert.equal(await page.getByLabel('Template Style',{exact:true}).count(),0);
  await page.getByRole('tab',{name:'My Templates',exact:true}).click();
  const personalTemplate = page.locator(`[data-tpl-open="${template.id}"].tpl-card-name`);
  await personalTemplate.waitFor();
  assert.equal(await personalTemplate.innerText(),'\u77e5\u8bc6\u5e72\u8d27');
  await page.getByRole('button',{name:'Canvas Shortcuts',exact:true}).click();
  const help=page.getByRole('dialog',{name:'Canvas Shortcuts'});
  await help.waitFor();
  await help.getByRole('button',{name:'Close Shortcuts'}).click();
  await page.setViewportSize({width:760,height:850});
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.ok(await page.locator('.sidebar-heading').evaluate(heading =>
    heading.querySelector('.brand').getBoundingClientRect().right <=
    heading.getBoundingClientRect().right
  ));
  await selectLanguage('zh-CN');
  await page.getByRole('navigation',{name:'\u8bbe\u8ba1\u5de5\u5177'}).waitFor();
  assert.equal(await page.locator('.project-title-line h1').innerText(),work.name);
  await selectLanguage('en');
  await page.getByRole('navigation',{name:'Design Tools'}).waitFor();
  await page.locator('[data-step="3"]').click();
  await page.getByRole('heading',{name:'Project Summary',exact:true}).waitFor();
  assert.deepEqual(errors,[]);
});

test('Restyling shows the whole template and saves the result only after confirmation', async t => {
  const work=await action('canvas_new',{title:'Progress check'});
  const source=await action('canvas_new',{title:'First template page'});
  const draft=structuredClone(source.draft);
  for(const background of ['#eeeecc','#cceeff']){
    const slide=structuredClone(draft.slides[0]);
    slide.canvas.background=background;
    draft.slides.push(slide);
  }
  const saved=await action('edit',{id:source.id,revision:source.revision,draft});
  const template=await action('template_save',{id:saved.id,name:'Style reference',scope:'deck'});
  const page=await newPage({viewport:{width:1100,height:850}});
  t.after(()=>page.close());
  let ready=false,partial=false,references;
  const canvas=structuredClone(work.draft.slides[0].canvas);
  canvas.background='#f0fffb';
  await page.route('**/api',async route=>{
    const {action:name,args}=route.request().postDataJSON();
    if(name==='template_restyle_start'){
      references=args.references;
      return route.fulfill({json:{data:{jobId:'fixture',total:1}}});
    }
    if(name==='template_restyle_status')return route.fulfill({json:{data:ready
      ?{state:'ready',total:1,completed:1,pages:[{slideIndex:0,canvas,heights:{}}]}
      :partial?{state:'running',page:2,total:2,completed:1,pages:[{slideIndex:0,canvas,heights:{}}]}
      :{state:'running',page:1,total:1,completed:0}}});
    if(name==='template_restyle_discard')return route.fulfill({json:{data:{discarded:true}}});
    await route.continue();
  });
  await page.goto(origin+'/?work='+work.id+'&step=canvas');
  await page.locator('[data-cs=tab-design]').click();
  await page.getByRole('tab',{name:'\u6211\u7684\u6a21\u677f',exact:true}).click();
  await page.locator('[data-tpl-open="'+template.id+'"]').first().click();
  const dialog=page.locator('.tpl-restyle');
  assert.equal(await dialog.getByRole('button',{name:'\u5bfc\u51fa\u6a21\u677f\u5305'}).count(),0);
  const previewPages=dialog.locator('[data-tpl-pages] figure');
  const start=dialog.getByRole('button',{name:'\u6309\u6b64\u98ce\u683c\u91cd\u65b0\u8bbe\u8ba1'});
  await page.waitForFunction(()=>document.querySelectorAll('.tpl-restyle [data-tpl-pages] figure').length===3);
  assert.deepEqual(await previewPages.locator('figcaption').allTextContents(),['\u53c2\u8003\u6a21\u677f\u7b2c 1 \u9875','\u53c2\u8003\u6a21\u677f\u7b2c 2 \u9875','\u53c2\u8003\u6a21\u677f\u7b2c 3 \u9875']);
  await start.click();
  await dialog.getByText(/\u6b63\u5728\u8bbe\u8ba1\u7b2c 1 \u9875/).waitFor();
  assert.equal(await previewPages.count(),3);
  assert.equal(new Set(references).size,3);
  partial=true;
  await page.waitForFunction(()=>document.querySelectorAll('.tpl-restyle [data-tpl-pages] figure').length===1);
  assert.equal(await start.isDisabled(),true);
  assert.equal((await loadProject(work.id)).revision,work.revision);
  ready=true;
  const confirm=dialog.getByRole('button',{name:'\u4f7f\u7528\u65b0\u8bbe\u8ba1'});
  await confirm.waitFor();
  assert.equal(await previewPages.count(),1);
  assert.equal((await loadProject(work.id)).revision,work.revision);
  await confirm.click();
  await dialog.waitFor({state:'detached'});
  assert.equal((await loadProject(work.id)).draft.slides[0].canvas.background,'#f0fffb');
});

test('template and asset categories stay on one line and reveal the selected tab in all languages', {timeout:90000}, async()=>{
  const work=await action('canvas_new',{title:'Category overflow'});
  const page=await newPage({viewport:{width:1000,height:800}},{chinese:false});
  try{
    await page.addInitScript(()=>localStorage.setItem('muty-design.language',new URL(location.href).searchParams.get('testLanguage')));
    for(const [lang,firstTemplate,lastAsset] of [
      ['en','For You','Shape'],['de','Für dich','Form'],['fr','Pour vous','Forme'],
      ['es','Para ti','Forma'],['ja','おすすめ','シェイプ'],['zh-CN','\u4e3a\u4f60\u63a8\u8350','\u5f62\u72b6']
    ]){
      await page.goto(origin+'/?work='+work.id+'&step=canvas&testLanguage='+lang);
      await page.locator('canvas.upper-canvas').waitFor();
      await page.addStyleTag({content:'.tpl-tabs,.cs-asset-categories{max-width:145px}'});
      await page.locator('[data-cs=tab-design]').click();
      const templateRow=page.locator('.tpl-tabs');
      assert.equal(await templateRow.getByRole('tab').first().innerText(),firstTemplate);
      const checkRow=async(row,button,selected)=>{
        const fits=()=>button.evaluate(element=>{
          const row=element.parentElement;
          const {left,right}=element.getBoundingClientRect();
          const start=row.getBoundingClientRect().left+row.clientLeft;
          return left>=start-1&&right<=start+row.clientWidth+1;
        });
        assert.ok(await row.evaluate(element=>element.scrollWidth>element.clientWidth),lang);
        assert.deepEqual(await row.locator('button').evaluateAll(buttons=>[...new Set(buttons.map(b=>getComputedStyle(b).whiteSpace))]),['nowrap'],lang);
        assert.equal(await fits(),false,lang);
        assert.equal(await row.evaluate(element=>getComputedStyle(element).scrollbarWidth),'none',lang);
        await button.evaluate(element=>element.click());
        assert.equal(await button.getAttribute(selected),'true',lang);
        assert.equal(await fits(),true,lang);
      };
      await checkRow(templateRow,templateRow.getByRole('tab').last(),'aria-selected');
      await page.locator('[data-panel=assets]').click();
      const assetRow=page.locator('.cs-asset-categories');
      const asset=assetRow.getByRole('button').last();
      assert.equal(await asset.innerText(),lastAsset);
      await checkRow(assetRow,asset,'aria-pressed');
    }
  }finally{await page.close();}
});

test('idea-only work stays out of My Projects and Enter retries from the composer', {timeout:45000}, async t => {
  const {createProject,writeProject}=await import('../server/store.js');
  const canvas=(await action('canvas_new',{title:'Saved canvas fixture'}));
  const idea=await createProject({sources:[],packages:[]},'Stopped idea fixture');
  idea.creation={prompt:'Retry this idea',pageCount:1,ratio:'3:4',attachments:[]};
  idea.job={type:'outline',status:'cancelled'};
  await writeProject(idea);
  const outline=await createProject({sources:[],packages:[]},'Saved outline fixture');
  outline.outline={draft:canvas.draft,pages:[{visual:'',expression:'editorial'}],stage:'editing'};
  await writeProject(outline);

  const page=await newPage({viewport:{width:1200,height:820}});
  t.after(()=>page.close());
  await page.goto(origin+'/?work='+idea.id);
  const input=page.locator('#creation-idea');
  assert.equal(await input.inputValue(),'Retry this idea');
  await input.focus();
  await input.evaluate(element=>element.setSelectionRange(element.value.length,element.value.length));
  await input.press('Shift+Enter');
  assert.equal(await input.inputValue(),'Retry this idea\n');
  await input.pressSequentially('More detail');

  let attempts=0;
  await page.route('**/api',async route=>{
    const request=route.request().postDataJSON();
    if(request?.action!=='outline_generate')return route.continue();
    assert.equal(request.args.id,idea.id);
    attempts++;
    const project=await loadProject(idea.id);
    const job={id:'outline-retry',type:'outline',status:attempts===1?'failed':'running'};
    await route.fulfill({json:{data:{...project,job}}});
  });
  await input.dispatchEvent('keydown',{key:'Enter',isComposing:true,bubbles:true});
  assert.equal(attempts,0);
  await input.press('Enter');
  await page.waitForFunction(()=>document.querySelector('#creation-generate')?.disabled===false);
  assert.equal(attempts,1);
  assert.equal(await input.inputValue(),'Retry this idea\nMore detail');
  await page.locator('[data-workspace="works"]').first().click();
  const cards=page.locator('.works-grid');
  assert.equal(await cards.locator('[data-open='+JSON.stringify(idea.id)+']').count(),0);
  await cards.getByText('Saved canvas fixture',{exact:true}).waitFor();
  const draft=cards.locator('article').filter({hasText:'Saved outline fixture'});
  await draft.getByText('\u5927\u7eb2\u8349\u7a3f',{exact:false}).waitFor();
});

test('opening a work keeps existing covers mounted until the destination arrives', {timeout:45000}, async t=>{
  const first=await action('canvas_new',{title:'First work'});
  const second=await action('canvas_new',{title:'Second work'});
  const page=await newPage({viewport:{width:1200,height:820}});
  t.after(()=>page.close());
  for(const source of ['recent','works']){
    await page.goto(origin+'/?new=1');
    if(source==='works')await page.locator('[data-workspace=works]').first().click();
    const container=source==='works'?'.works-grid':'.creation-recent-grid';
    const cover=page.locator(container+' [data-work-preview='+JSON.stringify(second.id)+'] img');
    await cover.waitFor();
    const original=await cover.elementHandle();
    let resume;
    const paused=new Promise(resolve=>{resume=resolve;});
    const intercept=async route=>{
      const request=route.request().postDataJSON();
      if(request?.action==='studio_open'&&request.args.workId===first.id)await paused;
      await route.continue();
    };
    await page.route('**/api',intercept);
    try{
      const request=page.waitForRequest(req=>req.method()==='POST'&&req.postDataJSON()?.action==='studio_open');
      await page.locator(container+' [data-open='+JSON.stringify(first.id)+']').click();
      await request;
      assert.ok(await original.evaluate(img=>img.isConnected&&img.complete&&img.naturalWidth>0),source);
    }finally{
      resume();
      await page.unrouteAll({behavior:'wait'});
    }
    await page.locator('canvas.upper-canvas').waitFor();
  }
});

test('The reference picker supports personal templates and favorites independently of the gallery', {timeout:45000},async t=>{
  const {registerTemplate}=await import('../server/template-library.js');
  const personal=await registerTemplate({
    name:'Personal reference layout',origin:'personal',ratio:'3:4',
    variants:[{id:'cover',name:'\u5c01\u9762',kind:'cover',slots:[],
      canvas:{version:1,width:1080,height:1440,background:'#efdde6',objects:[]}}],
  });
  const page=await newPage({viewport:{width:1200,height:820}});
  t.after(()=>page.close());
  await page.goto(origin+'/?new=1');
  await page.getByRole('button',{name:'\u6a21\u677f\u4e2d\u5fc3',exact:true}).click();
  await page.locator('#standalone-gallery [data-reference-id=magazine]').waitFor();
  assert.equal(await page.locator(`[data-reference-id="${personal.id}"]`).count(),0);
  await page.locator('[data-gallery-tab=mine]').click();
  await page.locator('#standalone-gallery').locator(`[data-reference-id="${personal.id}"]`).waitFor();
  await page.getByRole('button',{name:'AI \u521b\u4f5c',exact:true}).click();
  await page.locator('#creation-template').click();
  const picker=page.getByRole('dialog',{name:'\u9009\u62e9\u53c2\u8003\u6a21\u677f'});
  const source=picker.getByRole('group',{name:'\u6a21\u677f\u6765\u6e90'});
  assert.deepEqual(await source.getByRole('button').allTextContents(),['\u63a8\u8350','\u6211\u7684\u6a21\u677f','\u6536\u85cf']);
  await picker.locator('[data-reference-id=magazine]').waitFor();
  assert.equal(await picker.locator(`[data-reference-id="${personal.id}"]`).count(),0);
  await source.getByRole('button',{name:'\u6211\u7684\u6a21\u677f',exact:true}).click();
  const card=picker.locator(`[data-reference-id="${personal.id}"]`);
  await card.waitFor();
  await picker.locator('#reference-pages').selectOption('1');
  await picker.locator('#reference-ratio').selectOption('3:4');
  await picker.getByRole('searchbox',{name:'\u641c\u7d22\u6a21\u677f'}).fill('Personal reference layout');
  await picker.getByRole('button',{name:'\u641c\u7d22',exact:true}).click();
  await card.hover();
  await card.locator('.gallery-favorite').click();
  await card.locator('.gallery-favorite[title="\u53d6\u6d88\u6536\u85cf"]').waitFor();
  await card.locator('.gallery-use-reference').click();
  await picker.waitFor({state:'detached'});
  assert.match(await page.locator('#preview-idea-template').textContent(),/Personal reference layout/);
  await page.locator('#preview-idea-template').click();
  await page.locator('.gallery-preview-dialog img').first().waitFor();
  await page.locator('.gallery-preview-dialog header button').click();
  await page.locator('#creation-template').click();
  await source.getByRole('button',{name:'\u6536\u85cf',exact:true}).click();
  assert.equal(await source.getByRole('button',{name:'\u6536\u85cf',exact:true}).getAttribute('aria-pressed'),'true');
  await card.hover();
  await card.locator('.gallery-use-reference').click();
  await picker.waitFor({state:'detached'});
  assert.match(await page.locator('#preview-idea-template').textContent(),/Personal reference layout/);
  await page.locator('#creation-template').click();
  await card.hover();
  await card.locator('.gallery-favorite').click();
  await card.waitFor({state:'detached'});
  await picker.getByText('\u6ca1\u6709\u5339\u914d\u7684\u6a21\u677f').waitFor();
  await picker.getByRole('button',{name:'\u5173\u95ed',exact:true}).click();
  await page.getByRole('button',{name:'\u6a21\u677f\u4e2d\u5fc3',exact:true}).click();
  assert.equal(await page.locator('[data-gallery-tab=mine]').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('#gallery-query').inputValue(),'');
});

test('template gallery offers reference and direct editing, while the reference picker only selects a reference', {timeout:45000},async t=>{
  const page=await newPage({viewport:{width:1200,height:820}});
  t.after(()=>page.close());
  await page.goto(origin+'/?new=1');
  await page.locator('#creation-template').click();
  const referenceCard=page.locator('[data-reference-list] [data-reference-id="magazine"]');
  await referenceCard.click();
  const preview=page.locator('.gallery-preview-dialog[open]');
  await preview.locator('[data-use-reference]').waitFor();
  assert.equal(await preview.locator('[data-edit-template]').count(),0);
  await preview.locator('header button').click();
  await page.locator('[data-close-reference]').click();
  await page.locator('[data-workspace=templates]').first().click();
  await page.locator('#standalone-gallery [data-reference-id="magazine"]').click();
  await preview.locator('[data-use-reference]').waitFor();
  await preview.locator('[data-edit-template]').click();
  await page.locator('canvas.upper-canvas').waitFor();
  assert.equal(await page.locator('[data-page-index]').count()>0,true);
  const created=(await action('list')).find(item=>item.id&&item.hasDraft&&item.pageCount===3);
  assert.ok(created);
});

test('The reference picker reuses template creation and can select a newly saved multipage template', {timeout:45000}, async t=>{
  const sharp=(await import('sharp')).default;
  const png=await sharp({create:{width:480,height:270,channels:3,background:'#132342'}}).png().toBuffer();
  const portrait=await sharp({create:{width:270,height:480,channels:3,background:'#432312'}}).png().toBuffer();
  const executable=path.join(process.env.CONTENT_STUDIO_HOME,'image-template-fixture.cjs');
  const plan={background:'#132342',elements:[{type:'Textbox',left:120,top:180,width:1000,height:180,fill:'#ffffff',opacity:1,text:'Editable title',binding:'title',fontSize:96,bold:true,crop:null}]};
  await fs.writeFile(executable,`#!/usr/bin/env node
const fs=require('fs'),a=process.argv,i=a.indexOf('--output-last-message');
if(i<0){console.log('Logged in');process.exit(0);}
const plan=${JSON.stringify(plan)};plan.elements[0].text+=' '+require('path').basename(process.cwd());
fs.writeFileSync(a[i+1],JSON.stringify(plan));`,{mode:0o700});
  const previous=process.env.CODEX_BIN;process.env.CODEX_BIN=executable;
  t.after(()=>{if(previous===undefined)delete process.env.CODEX_BIN;else process.env.CODEX_BIN=previous;});
  const page=await newPage({viewport:{width:1360,height:900}});t.after(()=>page.close());
  await page.goto(origin);
  await page.locator('[data-workspace=templates]').first().click();
  await page.locator('#gallery-add-template').click();
  const add=page.getByRole('dialog',{name:'\u6dfb\u52a0\u6a21\u677f',exact:true});
  const options=()=>add.locator('.tpl-add-option strong').allTextContents();
  const galleryOptions=await options();
  assert.deepEqual(galleryOptions,['\u5bfc\u5165 PPTX \u6a21\u677f','\u4ece\u56fe\u7247\u751f\u6210\u6a21\u677f']);
  await add.getByRole('button',{name:'\u5173\u95ed\u6dfb\u52a0\u6a21\u677f',exact:true}).click();
  await page.getByRole('button',{name:'AI \u521b\u4f5c',exact:true}).click();
  await page.locator('#creation-idea').fill('Keep the current brief');
  await page.locator('#creation-template').click();
  const picker=page.getByRole('dialog',{name:'\u9009\u62e9\u53c2\u8003\u6a21\u677f',exact:true});
  const layout=await picker.evaluate(dialog=>{
    const box=selector=>dialog.querySelector(selector).getBoundingClientRect();
    const center=rect=>rect.top+rect.height/2;
    const title=box('h2'),add=box('#reference-add-template'),close=box('[data-close-reference]');
    const tabs=box('.reference-library-tabs'),filters=box('.reference-library-controls');
    return Math.abs(center(title)-center(add))<2&&Math.abs(center(add)-center(close))<2&&
      title.right<add.left&&add.right<close.left&&center(tabs)>center(title)&&
      Math.abs(center(tabs)-center(filters))<2&&tabs.right<filters.left;
  });
  assert.equal(layout,true);
  await picker.getByRole('button',{name:'\u6536\u85cf',exact:true}).click();
  await picker.locator('#reference-pages').selectOption('1');
  await picker.locator('#reference-ratio').selectOption('1:1');
  await picker.getByRole('searchbox').fill('No results expected');
  await picker.getByRole('button',{name:'\u641c\u7d22',exact:true}).click();
  await picker.getByRole('button',{name:'\u6dfb\u52a0\u6a21\u677f',exact:true}).click();
  assert.deepEqual(await options(),galleryOptions);
  assert.deepEqual(await add.locator('input[type=file]').evaluateAll(inputs=>inputs.map(input=>input.accept)),['.pptx','image/png,image/jpeg']);
  await add.locator('[data-image]').setInputFiles([{name:'Mixed references.png',mimeType:'image/png',buffer:png},{name:'portrait.png',mimeType:'image/png',buffer:portrait}]);
  const dialog=page.getByRole('dialog',{name:'\u4ece\u56fe\u7247\u751f\u6210\u6a21\u677f',exact:true});
  assert.equal(await dialog.locator('[data-image-ratio]').inputValue(),'16:9');
  await dialog.getByRole('button',{name:'\u751f\u6210\u9884\u89c8',exact:true}).click();
  const save=dialog.getByRole('button',{name:'\u4fdd\u5b58\u5230\u6211\u7684\u6a21\u677f',exact:true});
  await save.or(dialog.getByRole('alert')).waitFor({timeout:12000});
  assert.equal(await dialog.getByRole('alert').count(),0,await dialog.innerText());
  assert.equal(await dialog.locator('[data-tpl-pages] img').count(),2);
  assert.equal((await action('template_list',{tab:'mine',query:'Mixed references'})).templates.length,0);
  await save.click();
  const card=picker.locator('[data-reference-name="Mixed references"]');
  await card.waitFor();
  assert.equal(await picker.getByRole('button',{name:'\u6211\u7684\u6a21\u677f',exact:true}).getAttribute('aria-pressed'),'true');
  assert.equal(await picker.locator('#reference-pages').inputValue(),'all');
  assert.equal(await picker.locator('#reference-ratio').inputValue(),'all');
  assert.equal(await picker.getByRole('searchbox').inputValue(),'');
  await card.click();
  await page.locator('.gallery-preview-dialog [data-use-reference]').click();
  await picker.waitFor({state:'detached'});
  assert.match(await page.locator('#preview-idea-template').textContent(),/Mixed references/);
  assert.equal(await page.locator('#creation-idea').inputValue(),'Keep the current brief');
  const {templates:[template]}=await action('template_list',{tab:'mine',query:'Mixed references'});
  assert.equal(template.ratio,'16:9');
  assert.equal(template.variants.length,2);
  for(const [i,variant] of template.variants.entries()){
    const {page:result}=await action('template_thumbnail',{templateId:template.id,variantId:variant.id});
    assert.equal(result.canvas.objects[0].text,'Editable title '+(i+1));
    assert.deepEqual([result.canvas.width,result.canvas.height],[1920,1080]);
  }
});

test('Personal templates sort mixed aspect ratios by date and align cards', {timeout:45000}, async t=>{
  const {registerTemplate}=await import('../server/template-library.js');
  const layouts=[['Older portrait',1080,1440],['Newer square',1080,1080]];
  t.mock.timers.enable({apis:['Date'],now:Date.now()+1000});
  try {
    for(const [name,width,height] of layouts){
      await registerTemplate({name,origin:'personal',variants:[{id:'cover',name:'\u5c01\u9762',kind:'cover',slots:[],
        canvas:{version:1,width,height,background:'#efdde6',objects:[]}}]});
      t.mock.timers.tick(1000);
    }
  } finally { t.mock.timers.reset(); }
  const page=await newPage({viewport:{width:1350,height:900}});t.after(()=>page.close());
  await page.goto(origin);
  await page.locator('[data-workspace=templates]').first().click();
  await page.locator('[data-gallery-tab=mine]').click();
  const grid=page.locator('#standalone-gallery');
  const cards=grid.locator('[data-reference-name]');
  await cards.nth(1).waitFor();
  assert.deepEqual((await cards.evaluateAll(els=>els.map(el=>el.dataset.referenceName))).slice(0,2),['Newer square','Older portrait']);
  const sizes=await cards.evaluateAll(els=>els.slice(0,2).map(el=>[el.offsetHeight,el.querySelector('[data-reference-thumb]').offsetHeight]));
  assert.deepEqual(sizes[0],sizes[1]);
  const trigger=page.locator('#gallery-add-template');
  assert.equal(await trigger.locator('svg').count(),1);
  await trigger.click();
  const dialog=page.getByRole('dialog',{name:'\u6dfb\u52a0\u6a21\u677f',exact:true});
  assert.equal(await dialog.locator('.tpl-add-option').count(),2);
  await page.screenshot({path:'/private/tmp/muty-template-gallery-add.png'});
});
