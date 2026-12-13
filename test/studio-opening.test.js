import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'muty-opening-'));process.env.CONTENT_STUDIO_HOME=dir;
const {action}=await import('../server/service.js');
const {loadProject,writeProject,projectDir}=await import('../server/store.js');
const {launchRenderBrowser}=await import('../server/runtime-dependencies.js');
const client=new Client({name:'opening-tests',version:'1'});let browser,html,runtime;
const call=async(name,args={})=>{const r=await client.callTool({name,arguments:args});assert.ok(!r.isError,JSON.stringify(r.content));return r.structuredContent;};
before(async()=>{
 await client.connect(new StdioClientTransport({command:process.execPath,args:['server/mcp.js'],cwd:process.cwd(),env:{...process.env,CONTENT_STUDIO_HOME:dir,CONTENT_STUDIO_PORT:'0'},stderr:'pipe'}));
 await call('open_studio',{newWork:true});runtime=JSON.parse(await fs.readFile(path.join(dir,'runtime.json'),'utf8'));
 html=(await client.readResource({uri:'ui://content-studio/progress-v3.html'})).contents[0].text;
 browser=await launchRenderBrowser();
});
after(async()=>{await browser?.close();await client.close();try{process.kill(runtime.pid,'SIGTERM');}catch{}await new Promise(r=>setTimeout(r,300));await fs.rm(dir,{recursive:true,force:true});});
async function fixture(name){
 const first=await action('canvas_new',{title:name});const p=await loadProject(first.id);
 p.draft.slides=[0,1,2].map((_,i)=>({...structuredClone(p.draft.slides[0]),kind:i?'content':'cover',title:name+' '+(i+1)}));
 p.outline={draft:structuredClone(p.draft),pages:p.draft.slides.map(()=>({expression:'editorial',visual:'Native shapes'})),stage:'done',method:'ai'};
 p.creation={prompt:'Saved creative brief',pageCount:3,attachments:[]};return writeProject(p);
}
async function embedded(result,{delayed=false,textOnly=false,fullscreen=true,chinese=true}={}){
 const page=await browser.newPage({viewport:{width:520,height:900}}),errors=[],links=[],actions=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.exposeFunction('serverTool',async params=>{actions.push(params);const r=await client.callTool(params);if(textOnly)delete r.structuredContent;return r;});
 await page.exposeFunction('recordLink',url=>links.push(url));
 const host='http://studio-opening.test/';
 await page.route(host,route=>route.fulfill({contentType:'text/html',body:'<iframe id="plugin" style="width:100%;height:850px;border:0"></iframe>'}));
 await page.goto(host);
 await page.evaluate(({html,result,delayed,fullscreen,chinese})=>{
  window.addEventListener('message',async event=>{
   const m=event.data;if(m?.jsonrpc!=='2.0')return;
   if(m.method==='ui/notifications/initialized'){const send=()=>event.source.postMessage({jsonrpc:'2.0',method:'ui/notifications/tool-result',params:result},'*');if(delayed)setTimeout(send,300);else send();return;}
   if(m.id===undefined)return;let r;
   if(m.method==='ui/initialize')r={protocolVersion:'2026-01-26',hostInfo:{name:'test-host',version:'1'},hostCapabilities:{},hostContext:{availableDisplayModes:fullscreen?['inline','fullscreen']:['inline']}};
   else if(m.method==='tools/call')r=await window.serverTool(m.params);
   else if(m.method==='ui/request-display-mode'){await window.recordLink(m.params.mode);window.testDisplayMode=m.params.mode;r={mode:m.params.mode};}
   else return;
   event.source.postMessage({jsonrpc:'2.0',id:m.id,result:r},'*');
  });
  if(chinese)localStorage.setItem('muty-design.language','zh-CN');
  document.querySelector('iframe').srcdoc=html;
 },{html,result,delayed,fullscreen,chinese});
 return {page,frame:page.frameLocator('#plugin'),errors,links,actions};
}
async function lightweight(v){
 assert.equal(await v.frame.locator('.outline-workspace,.cs-editor,canvas,#creation-idea,.delivery-screen').count(),0);
 assert.deepEqual(v.errors,[]);
 assert.ok(v.actions.every(p=>p.name==='studio_action'&&p.arguments.action==='studio_status'||p.name==='open_studio'));
}
test('completed work is a carousel; editor opens only on explicit click, to the same work',{timeout:60000},async()=>{
 const p=await fixture('Finished bird design');
 const saved=await action('studio_status',{workId:p.id});
 assert.equal(saved.creationStage,'complete');
 assert.equal(saved.editorReady,true);
 assert.equal(saved.previewPending,true);
 assert.deepEqual(saved.pages,[]);
 const open=await call('open_studio',{workId:p.id}),v=await embedded({structuredContent:open},{delayed:true,textOnly:true});
 try{
  await v.frame.locator('.preview img').waitFor({timeout:30000});assert.match(await v.frame.locator('h1').innerText(),/Finished bird design/);
  assert.equal(await v.frame.locator('[data-page]').count(),3);assert.match(await v.frame.locator('.carousel-nav').innerText(),/1 \/ 3/);
  await v.frame.locator('[data-next]').click();assert.match(await v.frame.locator('.preview img').getAttribute('alt'),/\u7b2c2\u9875/);
  await v.frame.locator('.preview').focus();await v.page.keyboard.press('ArrowRight');assert.match(await v.frame.locator('.preview img').getAttribute('alt'),/\u7b2c3\u9875/);
  await v.frame.locator('[data-next]').click();assert.match(await v.frame.locator('.preview img').getAttribute('alt'),/\u7b2c1\u9875/);
  assert.equal(v.links.length,0);await lightweight(v);
  const edit=v.frame.locator('.preview [data-edit]'),pic=await v.frame.locator('.preview img').boundingBox();
  const button=await edit.boundingBox();assert.ok(button.x>pic.x+pic.width/2&&button.y<pic.y+20);
  await edit.click();
  await v.frame.locator('.cs-page-strip button').nth(2).waitFor();assert.deepEqual(v.links,['fullscreen']);
  await v.frame.locator('[data-cs="add-text"]').click();
  for(let i=0;i<50&&(await loadProject(p.id)).revision===p.revision;i++)await new Promise(r=>setTimeout(r,100));
  const saved=await loadProject(p.id);assert.ok(saved.revision>p.revision);
  assert.ok(saved.draft.slides[0].canvas.objects.length>p.draft.slides[0].canvas.objects.length);
  await v.frame.locator('.back-preview').click();await edit.waitFor();
  await v.page.waitForFunction(()=>window.testDisplayMode==='inline');
  assert.deepEqual(v.links,['fullscreen','inline']);
 }finally{await v.page.close();}
});
test('legacy URL result and explicit outline/export destinations remain lightweight inline',{timeout:60000},async()=>{
 const p=await fixture('Check outline');
 for(const step of ['outline','export']){
  const open=await call('open_studio',{workId:p.id,step}),v=await embedded({content:[{type:'text',text:'Workbench URL: '+open.url}]});
  try{await v.frame.locator('.preview img').waitFor({timeout:30000});await lightweight(v);assert.equal(v.links.length,0);await v.frame.locator('[data-edit]').click();await v.frame.locator('#app').waitFor();await v.page.waitForFunction(step=>document.querySelector('iframe').contentWindow.mutyStudioHost?.entry.step===step,step);assert.equal(v.links[0],'fullscreen');}finally{await v.page.close();}
 }
});
test('outline stage shows status only; completion becomes a carousel without opening editor',{timeout:60000},async()=>{
 const p=await fixture('Design in progress'),key='a'.repeat(64);
 p.draft=null;p.job={id:randomUUID(),type:'outline',status:'running',startedAt:new Date().toISOString(),progress:{phase:'writing',message:'\u6b63\u5728\u751f\u6210\u56fe\u6587\u5927\u7eb2'}};await writeProject(p);
 const open=await call('open_studio',{workId:p.id}),v=await embedded({structuredContent:open});
 try{
  await v.frame.locator('.status').filter({hasText:'\u6b63\u5728\u751f\u6210\u56fe\u6587\u5927\u7eb2'}).waitFor();assert.equal(await v.frame.locator('.preview img').count(),0);assert.equal(await v.frame.locator('[data-edit]').count(),0);await lightweight(v);
  const completed=await fixture('Almost complete');p.draft=completed.draft;p.job={...p.job,type:'outline-render',progress:{phase:'designing',message:'Generating artwork for page 2',completedPages:1,totalPages:3,pageStates:[{phase:'completed',previewKey:key},{phase:'images'},{phase:'queued'}]}};
  const cache=path.join(projectDir(p.id),'design-cache');await fs.mkdir(cache,{recursive:true});await fs.writeFile(path.join(cache,key+'.json'),JSON.stringify({draft:{slides:[p.draft.slides[0]]},pages:[{canvas:p.draft.slides[0].canvas,assets:{}}]}));await writeProject(p);
  await v.frame.locator('.preview img').waitFor({timeout:20000});assert.equal(await v.frame.locator('[data-edit]').count(),0);assert.match(await v.frame.locator('.page-states').innerText(),/\u7b2c2\u9875 · \u751f\u6210\u914d\u56fe/);assert.equal(await v.frame.locator('progress').getAttribute('value'),'1');assert.equal(await v.frame.locator('progress').getAttribute('max'),'3');assert.equal(v.links.length,0);
  p.job.status='completed';await writeProject(p);await v.frame.locator('[data-page]').nth(2).waitFor({timeout:20000});assert.match(await v.frame.locator('.status').innerText(),/\u5df2\u751f\u6210/);assert.equal(v.links.length,0);await lightweight(v);
  const before=await v.frame.locator('.preview img').getAttribute('src');p.draft.slides[0].canvas.background='#123456';await writeProject(p);
  await v.page.waitForFunction(before=>document.querySelector('iframe').contentDocument.querySelector('.preview img')?.src!==before,before,{timeout:20000});await lightweight(v);
 }finally{await v.page.close();}
});
test('error and new work do not expose inline forms; inline-only hosts can edit without a local link',{timeout:60000},async()=>{
 const missingId=randomUUID(),result=await client.callTool({name:'open_studio',arguments:{workId:missingId}}),v=await embedded(result);
 try{await v.frame.locator('[role="alert"]').waitFor();await lightweight(v);}finally{await v.page.close();}
 const n=await embedded({structuredContent:await call('open_studio',{newWork:true})});try{await n.frame.locator('[data-workbench]').waitFor();assert.equal(await n.frame.locator('[data-edit]').count(),0);await lightweight(n);assert.equal(n.links.length,0);}finally{await n.page.close();}
 const p=await fixture('Retry link'),w=await embedded({structuredContent:await call('open_studio',{workId:p.id})},{fullscreen:false});try{await w.frame.locator('[data-edit]').waitFor();await w.frame.locator('[data-edit]').click();await w.frame.locator('.cs-page-strip button').nth(2).waitFor();assert.equal(w.links.length,0);}finally{await w.page.close();}
});
test('local browser still opens the full editor and explicit creation form',{timeout:60000},async()=>{
 const p=await fixture('Open directly in browser'),open=await call('open_studio',{workId:p.id}),page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 try{await page.goto(open.url);await page.locator('.cs-page-strip button').nth(2).waitFor({timeout:30000});assert.equal(await page.locator('#card').count(),0);await page.goto((await call('open_studio',{newWork:true})).url);await page.locator('#creation-idea').waitFor();assert.deepEqual(errors,[]);}finally{await page.close();}
});
test('generation tools advertise the lightweight resource without editor bundles',async()=>{
 const {tools}=await client.listTools();for(const name of ['create_design','generate_outline','generate_design','retry_creation_task'])assert.equal(tools.find(t=>t.name===name)._meta.ui.resourceUri,'ui://content-studio/progress-v3.html');
 assert.ok(!html.includes('Fabric'));assert.ok(!html.includes('class CanvasEditor'));assert.ok(html.length<45000);
});
test('direct card has no outline step and shows all editable result pages without opening editor',{timeout:60000},async()=>{
 const p=await fixture('Direct creation card');p.job={id:randomUUID(),type:'quick-design',status:'running',startedAt:new Date().toISOString(),progress:{phase:'images',message:'\u6b63\u5728\u7edf\u4e00\u751f\u6210\u72ec\u7acb\u7d20\u6750',totalPages:3}};await writeProject(p);
 const v=await embedded({structuredContent:await call('open_studio',{workId:p.id})});
 try{await v.frame.locator('.status').filter({hasText:'\u7edf\u4e00\u751f\u6210'}).waitFor();assert.doesNotMatch(await v.frame.locator('.stages').innerText(),/\u5927\u7eb2/);assert.equal(await v.frame.locator('.stages li').count(),3);assert.equal(v.links.length,0);p.job.status='completed';await writeProject(p);await v.frame.locator('[data-page]').nth(2).waitFor({timeout:20000});await lightweight(v);assert.equal(v.links.length,0);}finally{await v.page.close();}
});

test('conversation card switches language and keeps the project title', {timeout:60000}, async () => {
  const work = await fixture('Keep the conversation title');
  const open = await call('open_studio', {workId:work.id});
  const v = await embedded({structuredContent:open}, {fullscreen:false,chinese:false});
  try {
    const language=v.frame.locator('.studio-language');
    assert.equal(await v.frame.locator('html').getAttribute('lang'),'en');
    const pick=async value=>{await language.click();await v.frame.locator(`.studio-language-menu:popover-open [data-language="${value}"]`).click();};
    await pick('zh-CN');
    await v.frame.getByRole('img', {name:'\u7b2c1\u9875\u56fe\u6587\u9884\u89c8'}).waitFor();
    await pick('en');
    await v.frame.getByRole('img', {name:'Preview of page 1',exact:true}).waitFor();
    await v.frame.getByText('Design ready. Browse the pages below.', {exact:true}).waitFor();
    assert.equal(await v.frame.getByRole('heading', {level:1}).textContent(), work.name);
    await v.frame.getByRole('button', {name:'Edit',exact:true}).click();
    await v.frame.getByRole('navigation', {name:'Design Tools'}).waitFor();
    await v.frame.locator('.sidebar-footer .studio-language').click();
    await v.frame.locator('.sidebar-footer .studio-language-menu [data-language=zh-CN]').click();
    await v.frame.getByRole('navigation', {name:'\u8bbe\u8ba1\u5de5\u5177'}).waitFor();
    await v.frame.getByRole('button', {name:'\u8fd4\u56de\u9884\u89c8'}).click();
    await v.frame.getByRole('img', {name:'\u7b2c1\u9875\u56fe\u6587\u9884\u89c8'}).waitFor();
    assert.deepEqual(v.errors, []);
  } finally { await v.page.close(); }
});

test('returning to the preview and clicking Edit reopens the canvas from Idea', {timeout:60000}, async () => {
  const work = await fixture('Restore the canvas entry');
  const open = await call('open_studio', {workId:work.id});
  const v = await embedded({structuredContent:open}, {fullscreen:false});
  try {
    const edit = v.frame.locator('[data-edit]');
    const canvas = v.frame.locator('.cs-stage canvas.upper-canvas');
    await edit.click();
    await canvas.waitFor();
    await v.frame.locator('[data-step="0"]').click();
    await v.frame.locator('#creation-idea').waitFor();

    await v.frame.locator('.back-preview').click();
    await edit.click();
    await canvas.waitFor();
    assert.equal(await v.frame.locator('.project-title-line h1').innerText(),work.name);
    assert.ok(!v.actions.some(a => a.arguments?.action === 'configure'));
    assert.ok(!v.actions.some(a => a.arguments?.action === 'creation_save'));
    assert.deepEqual(v.errors, []);
  } finally { await v.page.close(); }
});

test('embedded Works and Template Library scroll inside the viewport', {timeout:60000}, async()=>{
 const work=await fixture('Scroll check');
 for(let i=0;i<12;i++)await action('template_save',{id:work.id,revision:work.revision,name:'Scroll card '+i,scope:'page'});
 for(let i=0;i<10;i++)await fixture('Scrollable project '+i);
 const v=await embedded({structuredContent:await call('open_studio',{workId:work.id})},{fullscreen:false});
 try {
  await v.page.setViewportSize({width:1200,height:760});
  await v.page.locator('#plugin').evaluate(e=>e.style.height='700px');
  await v.frame.locator('[data-edit]').click();
  await v.frame.locator('.cs-stage canvas.upper-canvas').waitFor();
  for(const target of ['works','templates']){
   await v.frame.locator(`[data-workspace="${target}"]`).click();
   const main=v.frame.locator('.shell>.main');
   if(target==='templates'){
    await v.frame.locator('[data-gallery-tab=mine]').click();
    await v.frame.locator('[data-reference-id]').first().waitFor();
   }
   const dims=await main.evaluate(e=>({height:e.clientHeight,scroll:e.scrollHeight,overflow:getComputedStyle(e).overflowY}));
   assert.ok(dims.scroll>dims.height,JSON.stringify(dims));assert.equal(dims.overflow,'auto');
   await main.hover();await v.page.mouse.wheel(0,600);
   await v.page.waitForTimeout(250);
   assert.ok(await main.evaluate(e=>e.scrollTop)>0);
  }
  const toggle=v.frame.locator('#toggle-sidebar');
  if(await toggle.getAttribute('aria-expanded')==='true')await toggle.click();
  const works=v.frame.locator('.workspace-nav [data-workspace="works"]');
  await works.hover();
  const tooltip=await works.evaluate(button=>{
    const style=document.createElement('style');
    style.textContent='.sidebar-collapsed .workspace-nav button::after { pointer-events: auto !important }';
    document.head.append(style);
    try {
      const {right,top,height}=button.getBoundingClientRect();
      const hit=document.elementFromPoint(right+24,top+height/2);
      const pseudo=getComputedStyle(button,'::after');
      return {overlaps:hit===button, hit:hit?.className, display:pseudo.display, hovered:button.matches(':hover'), content:pseudo.content,
        shell:document.querySelector('.shell').className, buttonTop:top};
    } finally { style.remove(); }
  });
  assert.ok(tooltip.overlaps,JSON.stringify(tooltip));

 } finally {await v.page.close();}
});
