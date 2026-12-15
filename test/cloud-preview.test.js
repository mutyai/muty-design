import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import JSZip from 'jszip';
import { normalizeCanvasDocument } from '../server/canvas-document.js';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { chromium } from 'playwright';
import { loadStudioConfiguration } from '../cloud/studio.js';
const studioConfiguration = {...await loadStudioConfiguration(),features:{stripeBilling:true,hostedAI:true}};
import { loadingMarkup, loadingStyles } from '../cloud/loading.js';
import { composeQuickPlan } from '../server/quick-design.js';
import { widgetAssets } from '../server/widget.js';
import { localizationScript } from '../server/localization.js';
import { quickDesignFixture } from './quick-design-fixture.js';

test('cloud result previews finished pages and opens a connected editor only after expansion', {timeout:60000}, async t => {
  const id='29a9c44b-2ae6-4435-8577-2aa2f8aaab64';
  const {draft}=composeQuickPlan(quickDesignFixture);
  const legacyTitle=draft.slides[0].canvas.objects.find(o=>o.binding==='title');
  legacyTitle.fontFamily='Songti SC';
  legacyTitle.styles=[{start:0,end:1,style:{fontFamily:'PingFang SC'}}];
  draft.slides.push(...structuredClone(draft.slides.slice(0,2)));
  const title='Saved cloud preview';
  const asset={id,title,revision:1,document:{pages:draft.slides.map(s=>s.canvas)}};
  const project={id,name:title,revision:1,mode:'creative',sources:[],draft};
  const markup=`<!doctype html><html lang="en"><link id="card-styles" rel="stylesheet" href="/conversation.css">${loadingStyles}<body><main id="card"></main><section id="workbench" hidden><div id="app">${loadingMarkup('/muty-logo.png')}</div></section><script type="module" src="/embed.js"></script></body></html>`;
  const coverSaved=Promise.withResolvers();
  const firstPreview=Promise.withResolvers();
  const connectedUser={id:'b0e7d155-f025-4448-9ead-9e7b60030bce',email:'plugin@example.test',user_metadata:{display_name:'Plugin user'}};
  const testState={workflows:new Map(),modelCalls:[],calls:[],hostMessages:[],externalLinks:[],expansionRequests:0,denyExpansion:true,fontDownloads:0};
  const {module,css}=await widgetAssets({externalLocalization:true});
  const localization=await localizationScript();
  const generated={
    'studio.js':module.replace('await editor.start(); return editor;','await editor.start(); window.testEditor=editor; return editor;'),'studio.css':css,
    // Make the loading interval visible to the host's resize observer.
    'studio-browser.js':(await readFile(new URL('../cloud/studio-browser.js',import.meta.url),'utf8'))
      .replace('    await ensureCanvas();\n    return runtime', '    await new Promise(resolve=>setTimeout(resolve,180));\n    await ensureCanvas();\n    return runtime'),
    'canvas-fonts.js':(await readFile(new URL('../web/canvas-fonts.js',import.meta.url),'utf8'))
      .replace('const priorityFonts = [', "const priorityFonts = [['Muty Missing Family', 'english', 'ArialMT'],"),
    'locale-runtime.js':localization+'\nexport {studioText,studioHtml,studioLanguage,setStudioLanguage,studioLanguageButton,simplifiedChineseLanguageName,bindStudioLanguagePicker,studioProgressText,studioCreationProgressMarkup,applyStudioHostLocale,studioLanguageEvent};',
  };
  const paths={
    'mcp-app.js':'node_modules/@modelcontextprotocol/ext-apps/dist/src/app-with-deps.js',
    'fabric.js':'node_modules/fabric/dist/index.min.js',
    'zip.js':'node_modules/jszip/dist/jszip.min.js',
    'conversation.css':'web/conversation.css','muty-logo.png':'web/muty-logo.png',
    'canvas-fonts.js':'web/canvas-fonts.js','canvas-runtime.js':'web/canvas-runtime.js','canvas-limits.js':'web/canvas-limits.js',
  };
  const originalImage=await sharp({create:{width:120,height:120,channels:4,background:'#403030'}}).png().toBuffer();
  const server=createServer(async (request,response)=>{
    if(request.url==='/'){response.setHeader('content-type','text/html');return response.end('<!doctype html><iframe title="App" src="/app" width="1050" height="820"></iframe>');}
    if(request.url==='/app'){
      response.setHeader('Content-Security-Policy',"connect-src 'self' https://provider.example; img-src 'self' data:");
      response.setHeader('content-type','text/html');return response.end(markup);
    }
    if(request.url==='/upload-result' && request.method==='PUT'){
      const chunks=[];for await(const chunk of request)chunks.push(chunk);
      testState.uploaded=Buffer.concat(chunks);
      response.writeHead(200);return response.end();
    }
    if (request.url==='/original.png'||request.url==='/erased.png') {
      return response.writeHead(200,{'content-type':'image/png'}).end(request.url==='/original.png'?originalImage:testState.uploaded);
    }
    if(request.url==='/canvas-fonts.css'||request.url.startsWith('/canvas-fonts/')){
      testState.fontDownloads++;
      return response.writeHead(404).end();
    }
    const file=request.url.split('/').at(-1);
    try {
      const bytes=generated[file]??await readFile(new URL('../'+(paths[file]||'cloud/'+file),import.meta.url));
      response.setHeader('content-type', file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'image/png');
      response.end(bytes);
    } catch {response.writeHead(404).end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
  const browser=await chromium.launch({channel:'chrome',headless:true});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1200,height:900}});
  page.setDefaultTimeout(8000);
  await page.addInitScript(()=>{
    let release;
    const ready=new Promise(resolve=>{release=resolve;});
    window.releaseFontProbes=release;
    const load=FontFace.prototype.load;
    FontFace.prototype.load=function() {
      if(this.family!=='MutyFontCheck')return load.call(this);
      return ready.then(()=>load.call(this));
    };
  });
  await page.exposeFunction('appRequest',async ({method,params})=>{
    switch(method){
      case 'ui/initialize': return {protocolVersion:params.protocolVersion,hostInfo:{name:'Test host',version:'1'},
        hostCapabilities:{sampling:{},serverTools:{},message:{text:{}},openLinks:{},downloadFile:{}},hostContext:{displayMode:'inline',availableDisplayModes:['inline','fullscreen']}};
      case 'ui/request-display-mode': testState.expansionRequests++; return {mode:testState.denyExpansion?'inline':params.mode};
      case 'ui/open-link': testState.externalLinks.push(params.url);return {};
      case 'sampling/createMessage':
        assert.match(params.messages[0].content.text,/Tokyo fixture/);
        return {model:'host-model',role:'assistant',content:{type:'text',text:JSON.stringify({title:'Tokyo outline',pages:[{title:'Asakusa',artwork:{mode:'none'}}]})}};
      case 'ui/message': testState.hostMessages.push(params.content[0].text);return {};
      case 'ui/download-file': testState.download=params.contents[0].resource;return {};
      case 'tools/call':{
        const {action,payload}=params.arguments;
        testState.calls.push(action==='studio'?payload.action:action);
        if(payload?.action==='init')assert.equal(payload.args.deferProjects,true);
        if(payload?.action==='studio_open'&&payload.args.workId)assert.equal(payload.args.includeProject,true);
        if(action==='membership')return {content:[],_meta:{data:{plan:'pro',credits:100,remaining:80,used_bytes:1000,storage_limit:1000000}}};
        if(action==='account_profile'){
          connectedUser.user_metadata.display_name=payload.name;
          return {content:[],_meta:{data:connectedUser}};
        }
        if(action==='studio'&&payload.action==='outline_generate')return {content:[],_meta:{data:{id,job:{id:'sampling-outline',status:'running'}}}};
        if(action==='workflow_read'&&payload.jobId==='sampling-outline')return {content:[],_meta:{data:{workId:id,revision:4,job:{type:'outline',pageCountInstruction:'Return one page.'},creation:{prompt:'Tokyo fixture'}}}};
        if(action==='workflow_read')return {content:[],_meta:{data:{workId:id,job:{id:payload.jobId,type:'canvas_text_proposal',...(payload.jobId==='host-resume'?{}:{execution:'browser',executionModel:{provider:'custom-test',model:'text-model'}})},revision:1,dimensions:{width:1080,height:1440},draft,request:{prompt:'Rewrite the title'}}}};
        if(action==='workflow_finish'){
          testState.workflows.set(payload.jobId,payload);
          return {content:[],_meta:{data:{hasCover:true}}};
        }
        if(action==='platform_generate'){
          testState.modelCalls.push(payload);
          return {content:[],_meta:{data:{result:{text:'Muty replacement'}}}};
        }
        if(action==='studio'&&payload.action==='canvas_text_proposal'){
          testState.lastExecution=payload.args;
          return {content:[],_meta:{data:{jobId:'text-'+testState.workflows.size}}};
        }
        if(action==='studio'&&payload.action==='text_proposal_status'){
          const result=testState.workflows.get(payload.args.jobId);
          return {content:[],_meta:{data:{status:result?.error?'failed':result?'completed':'running',...result}}};
        }
        if(action==='studio'&&payload.action==='work_covers')return {content:[],_meta:{data:[{id,version:'r1'}]}};
        if(action==='studio'&&payload.action==='work_cover_pages')return {content:[],_meta:{data:[{id,version:'r1',canvas:draft.slides[0].canvas}]}};
        if(action==='studio'&&payload.action==='work_cover_put'){coverSaved.resolve(payload.args);return {content:[],_meta:{data:{saved:true}}};}
        if(action==='upload')return {content:[],_meta:{data:{id:'cutout-result',url:'/upload-result'}}};
        if(action==='assets')return {content:[],_meta:{data:Object.fromEntries(payload.refs.map(ref=>[ref.sourceId,ref.sourceId==='original'?'/original.png':'/erased.png']))}};
        if(action==='studio' && payload.action==='register_image'){
          const asset=payload.args.asset;
          if(asset.name==='cutout.png')return {content:[],_meta:{data:asset}};
          return {content:[],_meta:{data:{asset:{...asset,ref:{kind:'source',sourceId:asset.id,imageIndex:0}},project:{revision:2,sources:[]}}}};
        }
        if(payload.action==='template_restyle_check' && testState.templateUnavailable){
          return {isError:true,content:[{type:'text',text:'the_editable_file_for_this_template_is_unavailable'}]};
        }
        if(payload.action==='template_thumbnail')return {content:[],_meta:{data:{previewImage:'data:image/webp;base64,AAAA'}}};
        if(action==='work_preview')await firstPreview.promise;
        const data=action==='work_preview'?asset:
          ({list:[],recent_works:[],studio_remember:{remembered:true},creation_restore:null,init:{...studioConfiguration,projects:[]},studio_open:{workId:id,step:'canvas',view:'project',...(payload.args?.includeProject?{project}:{})},get:project,
            template_restyle_check:{available:true},template_restyle_start:{jobId:'job-fixture'},edit:{...project,revision:2,draft:payload.args.draft}})[payload.action];
        if(data===undefined)throw Error('Unexpected studio action '+payload.action);
        return {content:[],_meta:{data,...(payload.action==='init'?{connectedEmail:connectedUser.email,connectedUser}:{})}};
      }
    }
    return {};
  });
  await page.addInitScript(result=>{
    if (window!==window.top) return;
    window.previewHeights=[];
    window.addEventListener('message',async event=>{
      const {jsonrpc,id,method,params}=event.data||{};
      if (jsonrpc!=='2.0') return;
      if (method==='ui/notifications/size-changed') {
        window.previewHeights.push(params.height);
        document.querySelector('iframe').style.height=params.height+'px';
      }
      if (method==='ui/notifications/initialized') {
        window.previewResult=result;
        event.source.postMessage({jsonrpc:'2.0',method:'ui/notifications/tool-input-partial',
          params:{arguments:{prompt:'Weekend guide'}}},'*');
      }
      if (id===undefined) return;
      try {
        const result=await window.appRequest({method,params});
        event.source.postMessage({jsonrpc:'2.0',id,result},'*');
      } catch(error) {event.source.postMessage({jsonrpc:'2.0',id,error:{code:-32603,message:error.message}},'*');}
    });
  },{structuredContent:{workId:id,title,creation:true},_meta:{browserUrl:'https://design.example.invalid/design?work='+id+'&step=canvas'}});
  await page.goto('http://127.0.0.1:'+server.address().port);
  const frame=page.frameLocator('iframe');
  const progressStage=frame.locator('.stages [aria-current="step"]');
  await progressStage.filter({hasText:'Organize Content'}).waitFor();
  await page.evaluate(()=>document.querySelector('iframe').contentWindow.postMessage({
    jsonrpc:'2.0',method:'ui/notifications/tool-input',params:{arguments:{prompt:'Weekend guide',designPlan:{title:'Weekend guide'}}},
  },'*'));
  await progressStage.filter({hasText:'Design Pages'}).waitFor();
  await frame.locator('progress:not([value])').waitFor();
  await page.evaluate(()=>document.querySelector('iframe').contentWindow.postMessage({
    jsonrpc:'2.0',method:'ui/notifications/tool-result',params:window.previewResult,
  },'*'));
  const image=frame.locator('.preview img[src^="data:image/png"]');
  await progressStage.filter({hasText:'Complete'}).waitFor();
  await frame.getByText('Preparing the preview…',{exact:true}).waitFor();
  assert.equal(await image.count(),0);
  firstPreview.resolve();
  await image.waitFor();
  assert.equal(await progressStage.textContent(),'Complete');
  assert.equal(await frame.locator('progress').count(),0);
  const cover=await image.getAttribute('src');
  assert.equal(await frame.locator('#workbench').isVisible(),false);
  assert.deepEqual(testState.calls,['work_preview']);
  await page.waitForTimeout(100);
  const initialHeight=await frame.locator('#card').evaluate(node=>node.getBoundingClientRect().height);
  await page.evaluate(()=>{window.previewHeights=[];});
  await frame.getByRole('button',{name:'Next Page'}).click();
  await image.waitFor();
  assert.notEqual(await image.getAttribute('src'),cover);
  await page.waitForTimeout(100);
  const heights=await page.evaluate(()=>window.previewHeights);
  assert.ok(heights.every(height=>height>=initialHeight),`Preview collapsed while paging: ${JSON.stringify(heights)}`);
  // Visit every page, wrap around, and revisit cached previews.
  for(let index=0;index<draft.slides.length;index++){
    await page.evaluate(()=>{window.previewHeights=[];});
    await frame.getByRole('button',{name:'Next Page'}).click();
    await image.waitFor();
    await page.waitForTimeout(80);
    const heights=await page.evaluate(()=>window.previewHeights);
    assert.ok(heights.every(height=>height>=initialHeight),`Page ${index}: ${heights}`);
    assert.equal(await frame.locator('#card').evaluate(node=>node.getBoundingClientRect().height),initialHeight);
    assert.equal(await frame.locator('.preview-stage').evaluate(node=>node.clientHeight),430);
  }
  await page.locator('iframe').evaluate(node=>{node.style.width='360px';});
  await page.waitForTimeout(100);
  const mobileHeight=await frame.locator('#card').evaluate(node=>node.getBoundingClientRect().height);
  assert.equal(await frame.locator('.preview-stage').evaluate(node=>node.clientHeight),360);
  await page.evaluate(()=>{window.previewHeights=[];});
  await frame.getByRole('button',{name:'Previous Page'}).click();
  await image.waitFor();
  await page.waitForTimeout(100);
  assert.ok((await page.evaluate(()=>window.previewHeights)).every(height=>height>=mobileHeight));
  // Resize the same decoded image in both directions, as when dragging the Codex splitter.
  for (const width of [280, 510, 1050, 360, 1050]) {
    await page.locator('iframe').evaluate((node, size)=>{node.style.width=size+'px';},width);
    await image.evaluate(async node=>{await node.decode();});
    const layout=await image.evaluate(node=>{
      const stage=node.closest('.preview-stage').getBoundingClientRect();
      const box=node.getBoundingClientRect();
      const css=getComputedStyle(node);
      return {
        contained: box.left>=stage.left && box.top>=stage.top &&
          box.right<=stage.right && box.bottom<=stage.bottom,
        fits: css.objectFit==='contain' && css.objectPosition==='50% 50%',
        sourceRatio: node.naturalWidth/node.naturalHeight,
      };
    });
    assert.ok(layout.contained && layout.fits, `Preview extends outside the stage at iframe width ${width}`);
    assert.equal(layout.sourceRatio,3/4);
  }

  const previewButton=frame.getByRole('button',{name:/^Edit ·/});
  await previewButton.focus();
  const previousPage=await frame.locator('.carousel-nav span').textContent();
  await previewButton.press('ArrowRight');
  assert.notEqual(await frame.locator('.carousel-nav span').textContent(),previousPage);
  assert.equal(testState.expansionRequests,0);
  const edit=frame.getByRole('button',{name:'Edit',exact:true});
  await edit.click();
  const fallback=frame.getByRole('link',{name:'Open in browser'});
  await fallback.waitFor();
  assert.equal(await fallback.getAttribute('href'),'https://design.example.invalid/design?work='+id+'&step=canvas');
  assert.deepEqual(testState.externalLinks,[]);
  assert.equal(await frame.locator('#workbench').isVisible(),false);

  testState.denyExpansion=false;
  await previewButton.click();
  await frame.locator('canvas.upper-canvas').waitFor();
  assert.equal(await frame.locator('#card').isVisible(),false);
  assert.deepEqual(testState.externalLinks,[]);
  // Existing browser keys never replace the embedded session's default.
  await frame.locator('#workbench').evaluate(()=>sessionStorage.setItem('muty-design.browser-model',
    JSON.stringify({provider:'openai',model:'test-model',key:'browser-test-key'})));
  const modelState=()=>frame.locator('#workbench').evaluate(async()=>{
    const state=await window.mutyRemote.browserModels();
    return {selected:state.selected?.profile.id,providers:state.options.map(o=>o.profile.id)};
  });
  assert.equal((await modelState()).selected,'codex-session');
  await frame.locator('[data-remote-account]').filter({visible:true}).hover();
  const accountPopup=frame.locator('#workspace-account-popup');
  await accountPopup.getByText('Plugin user',{exact:true}).waitFor();
  await accountPopup.getByText('plugin@example.test',{exact:true}).waitFor();
  await accountPopup.getByText('Pro',{exact:true}).waitFor();
  await accountPopup.getByRole('button',{name:'Manage plugin connection'}).waitFor();
  await accountPopup.getByRole('button',{name:'Settings',exact:true}).click();
  const settings=frame.locator('.workspace-settings-page');
  await settings.getByRole('button',{name:'Model providers'}).click();
  await settings.getByLabel('API Key',{exact:true}).waitFor();
  assert.equal(await settings.locator('[data-provider-select] option[value="localcodex"]').count(),0);
  assert.equal(await settings.locator('[data-provider-select] option[value="muty"]').count(),1);
  await settings.getByRole('button',{name:'General',exact:true}).click();
  await settings.getByLabel('Display name',{exact:true}).fill('Updated plugin user');
  await settings.getByRole('button',{name:'Save Details',exact:true}).click();
  await settings.getByText('Profile saved.',{exact:true}).waitFor();
  assert.equal(connectedUser.user_metadata.display_name,'Updated plugin user');
  await settings.getByRole('button',{name:/Back to workspace/}).click();
  const homeRail=frame.locator('.cs-rail');
  await homeRail.locator('[data-panel=layers]').click();
  assert.equal(await frame.locator('.cs-layer-label').first().evaluate(e=>getComputedStyle(e).fontSize),'12px');
  await homeRail.locator('[data-panel=design]').click();
  const searchButton=frame.locator('.tpl-composer[data-mode=search] button[data-tpl=search]');
  assert.equal(await searchButton.evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(255, 255, 255)');
  const selectionColors=await frame.locator('canvas.upper-canvas').evaluate(()=>{
    const {canvas}=window.testEditor;
    const object=canvas.getObjects().find(item=>!item.locked);
    canvas.setActiveObject(object);
    const previous=object.borderColor;
    document.documentElement.dataset.workspaceAccent='teal';
    window.testEditor.syncSelectionAppearance();
    const selected=object.borderColor;
    document.documentElement.dataset.workspaceAccent='rose';
    canvas.discardActiveObject();
    return {previous,selected};
  });
  assert.notEqual(selectionColors.previous,selectionColors.selected);
  assert.equal(selectionColors.selected,'#08796d');
  await homeRail.locator('[data-panel=design]').click();
  await homeRail.locator('[data-panel=design]').click();
  await frame.locator('[data-tpl=mode-create]').click();
  const generateTemplate=frame.locator('.tpl-ai-button[data-tpl=ai]');
  await generateTemplate.waitFor();
  await generateTemplate.evaluate(()=>{document.documentElement.dataset.workspaceAccent='ocean';});
  assert.equal(await generateTemplate.evaluate(async node=>{
    getComputedStyle(node).backgroundColor;
    await Promise.allSettled(node.getAnimations().map(animation=>animation.finished));
    return getComputedStyle(node).backgroundColor;
  }),'rgb(34, 99, 187)');
  await homeRail.locator('[data-panel=assets]').click();
  const shape=frame.locator('.cs-asset-shapes [data-cs=add-rect]');
  await shape.hover();
  assert.equal(await shape.evaluate(async node=>{
    getComputedStyle(node).color;
    await Promise.allSettled(node.getAnimations().map(animation=>animation.finished));
    return getComputedStyle(node).color;
  }),'rgb(34, 99, 187)');
  await shape.evaluate(()=>{document.documentElement.dataset.workspaceAccent='rose';});
  await homeRail.locator('[data-panel=assets]').click();
  const openRestyle=()=>frame.locator('#workbench').evaluate(()=>{
    const library=window.testEditor.templateLibrary;
    library.findItem=()=>({name:'Widescreen fixture',origin:'cloud',ratio:'16:9',variants:[{id:'page-1'}]});
    void library.preview('wide-fixture');
  });
  await openRestyle();
  const restyle=frame.locator('.tpl-restyle');
  await restyle.getByText('Preview unavailable',{exact:true}).waitFor();
  await restyle.locator('[data-generate]:enabled').click();
  for(let retry=0;retry<25&&!testState.hostMessages.length;retry++)await new Promise(resolve=>setTimeout(resolve,40));
  assert.equal(await frame.locator('[data-handoff]').count(),0);
  assert.match(testState.hostMessages[0],new RegExp('read_workflow.*'+id+'.*job-fixture'));
  await restyle.locator('[data-tpl-close]').click();
  testState.templateUnavailable=true;
  await openRestyle();
  await restyle.getByRole('alert').filter({hasText:'The editable file for this template is unavailable.'}).waitFor();
  await restyle.locator('[data-tpl-close]').click();
  assert.equal(testState.hostMessages.length,1);

  // Both alternative channels reuse the workflow loop, without host messages or fallback.
  let failProvider=false,providerRequests=0;
  await page.route('https://provider.example/v1/chat/completions',async route=>{
    providerRequests++;
    await route.fulfill({status:failProvider?401:200,json:failProvider?{error:{message:'Invalid key'}}:{choices:[{message:{content:JSON.stringify({text:'API replacement'})}}]},headers:{'access-control-allow-origin':'*'}});
  });
  const selectChannel=provider=>frame.locator('#workbench').evaluate(async(node,provider)=>{
    const models=await import('/browser-models.js');
    models.storeProvider({id:'custom-test',name:'Test API',base:'https://provider.example/v1',protocol:'openai',models:[{id:'text-model',name:'Text model',enabled:true}]},'test-key');
    models.storeProvider({id:'localcodex',base:'http://127.0.0.1:49321',protocol:'openai',models:[{id:'codex',enabled:true}]},'local-test-key');
    const choice=models.browserModelOptions().options.find(o=>o.profile.id===provider);
    models.selectBrowserModel(choice.value);
  },provider);
  const rewrite=()=>frame.locator('#workbench').evaluate((node,id)=>window.mutyRemote.action('canvas_text_proposal',{id,revision:1,slideIndex:0,prompt:'Rewrite'}),id);
  await selectChannel('custom-test');
  assert.ok(!(await modelState()).providers.includes('localcodex'));
  assert.equal((await rewrite()).text,'API replacement');
  assert.equal(testState.lastExecution.execution,'browser');
  assert.deepEqual(testState.lastExecution.executionModel,{provider:'custom-test',model:'text-model'});
  assert.equal(providerRequests,1);
  await selectChannel('muty');
  assert.equal((await rewrite()).text,'Muty replacement');
  assert.equal(testState.modelCalls.length,1);
  failProvider=true;
  await selectChannel('custom-test');
  await assert.rejects(rewrite());
  assert.equal(testState.modelCalls.length,1,'API failure must not consume Muty credits');
  assert.equal(testState.hostMessages.length,1,'alternative channels must not hand off to Codex');
  await selectChannel('codex-session');
  assert.equal((await modelState()).selected,'codex-session');
  const hostCount=testState.hostMessages.length;
  await frame.locator('#workbench').evaluate((node,id)=>window.mutyRemote.action('outline_generate',{id,revision:4}),id);
  await page.waitForFunction(()=>!document.querySelector('iframe').contentWindow.mutyRemote.isJobActive('sampling-outline'));
  assert.equal(testState.workflows.get('sampling-outline').outline.title,'Tokyo outline');
  assert.equal(testState.workflows.get('sampling-outline').revision,4);
  assert.equal(testState.hostMessages.length,hostCount);
  await frame.locator('#workbench').evaluate(async(node,id)=>window.mutyRemote.handoff(id,'host-resume'),id);
  assert.equal(await frame.locator('dialog[data-handoff]').count(),0);
  assert.equal(testState.hostMessages.length,hostCount);
  failProvider=false;
  await frame.locator('#workbench').evaluate(async(node,id)=>window.mutyRemote.handoff(id,'browser-resume'),id);
  await page.waitForFunction(()=>!document.querySelector('iframe').contentWindow.mutyRemote.isJobActive('browser-resume'));
  assert.equal(testState.workflows.get('browser-resume').text,'API replacement');
  assert.equal(testState.hostMessages.length,hostCount,'resuming a saved API task must not switch to the selected Codex channel');
  const covers=await frame.locator('#workbench').evaluate(async(node,id)=>{
    const thumbnails=[];
    await window.mutyRemote.loadWorkCovers([{id,version:'r1'}],(_,src)=>thumbnails.push(src));
    return thumbnails;
  },id);
  assert.equal(covers.length,1);
  assert.ok(covers[0].startsWith('data:image/webp;base64,'));
  const savedCover=await coverSaved.promise;
  assert.equal(savedCover.id,id);
  assert.equal(savedCover.version,'r1');



  await page.locator('iframe').evaluate(el=>{el.style.width='740px';});
  const stage=frame.locator('[data-cs=canvas-wrap]');
  const zoom=frame.locator('[data-cs=zoom]');
  assert.equal(await zoom.locator('option:checked').textContent(),'Fit');
  assert.equal(await zoom.getAttribute('title'),'Fit to Window');
  assert.ok((await zoom.boundingBox()).width<75,'short zoom options should use a compact control');
  await zoom.selectOption('0.5');
  assert.equal(await zoom.locator('option:checked').textContent(),'50%');
  await zoom.selectOption('fit');
  await frame.locator('.canvas-studio:not([inert])').waitFor();
  const footerTools=frame.locator('.cs-pages .row').last();
  assert.deepEqual(await footerTools.evaluate(row=>Array.from(row.children,control=>control.dataset.cs||control.dataset.command)),
    ['save-template','page-settings','motion-preview','overview','zoom','shortcuts-help']);
  const previewMotion=footerTools.locator('[data-cs="motion-preview"]');
  assert.ok(await previewMotion.isVisible());
  assert.equal(await previewMotion.getAttribute('aria-disabled'),'true');
  assert.equal(await previewMotion.locator('svg').count(),1);
  const editor=frame.locator('.canvas-studio');
  assert.equal(await editor.getAttribute('data-font-scan-ms'),null);
  await editor.evaluate(()=>window.releaseFontProbes());
  await frame.locator('.canvas-studio[data-font-scan-ms]').waitFor();
  assert.ok(Number(await editor.getAttribute('data-font-scan-ms'))>=Number(await editor.getAttribute('data-font-priority-ms')));
  // Saving a local PNG must work even when the embedded host forbids fetching data: URLs.
  const uploaded=await stage.evaluate(async()=>{
    const canvas=document.createElement('canvas');
    canvas.width=3;canvas.height=2;
    const data=canvas.toDataURL('image/png').split(',')[1];
    const asset=await window.mutyRemote.action('background_upload',{id:window.testEditor.project.id,revision:1,name:'cutout.png',data});
    return {data,asset};
  });
  assert.deepEqual(testState.uploaded,Buffer.from(uploaded.data,'base64'));
  assert.deepEqual(uploaded.asset,{id:'cutout-result',name:'cutout.png',width:3,height:2});
  await stage.focus();
  await stage.press('Tab');
  const first=await stage.evaluate(()=>window.testEditor.canvas.getActiveObject()?.id);
  assert.ok(first,'Tab selects a canvas element');
  await stage.press('Tab');
  assert.notEqual(await stage.evaluate(()=>window.testEditor.canvas.getActiveObject()?.id),first);
  await stage.press('Shift+Tab');
  assert.equal(await stage.evaluate(()=>window.testEditor.canvas.getActiveObject()?.id),first);
  const resolvedTitle=await stage.evaluate(()=>{
    const editor=window.testEditor;
    const objects=editor.runtime.serialize(editor.canvas,editor.project.draft.slides[0].canvas).objects;
    return objects.find(object=>object.binding==='title');
  });
  assert.equal(resolvedTitle.fontFamily,'Songti SC');
  assert.equal(resolvedTitle.styles[0].style.fontFamily,'PingFang SC');
  assert.equal(draft.slides[0].canvas.objects.find(o=>o.binding==='title').fontFamily,'Songti SC');
  const initial=await stage.evaluate(()=>{
    const editor=window.testEditor;
    const title=editor.canvas.getObjects().find(o=>o.binding==='title');
    editor.tools.selectCanvasObject(title);
    return {id:title.id,left:title.left,top:title.top,width:title.width,fontSize:title.fontSize};
  });
  await frame.locator('.cs-rail [data-panel=position]').click();
  await frame.locator('[data-cs=inspector] [data-command=lock-layout]').click();
  await frame.getByRole('button',{name:'Unlock layout',exact:true}).waitFor();
  await stage.focus();
  await stage.press('ArrowRight');
  await stage.press('Enter');
  await page.keyboard.insertText('\u822a\u5929\u5458 Editable locked title');
  await page.keyboard.press('Escape');
  const doc=await stage.evaluate(()=>{
    const editor=window.testEditor;
    const title=editor.canvas.getActiveObject();
    return editor.runtime.serialize(editor.canvas,editor.project.draft.slides[editor.index].canvas);
  });
  const savedTitle=normalizeCanvasDocument(doc).objects.find(o=>o.id===initial.id);
  assert.ok(savedTitle.layoutLocked);
  assert.equal(savedTitle.text,'\u822a\u5929\u5458 Editable locked title');
  for(const key of ['left','top','width','fontSize'])assert.equal(savedTitle[key],initial[key]);

  await frame.getByRole('button',{name:'Unlock layout',exact:true}).click();
  const fontPicker=frame.getByRole('toolbar').getByRole('combobox',{name:'Fonts',exact:true});
  await fontPicker.locator('option[value="Arial"]').waitFor({state:'attached'});
  assert.equal(await fontPicker.locator('optgroup').first().getAttribute('label'),'Latin fonts');
  assert.equal(await fontPicker.locator('option[value="system-ui"]').textContent(),'System default');
  assert.equal(await fontPicker.locator('option[value="Tinos"],option[value="Zhuque Fangsong"],option[value="LXGW WenKai"]').count(),0);
  assert.equal(await fontPicker.locator('option[value="Muty Missing Family"]').count(),0);
  await frame.getByRole('toolbar').locator('[data-command="fonts"]').click();
  const search=frame.locator('[data-cs="font-search"]');
  for(const language of ['Français','Deutsch','Español']){
    await search.fill(language);
    assert.equal(await frame.locator('[data-font="Arial"]').count(),1);
    assert.equal(await frame.locator('[data-font="PingFang SC"]').count(),0);
  }
  await search.fill('\u65e5\u672c\u8a9e');
  assert.equal(await frame.locator('[data-font="Arial"]').count(),0);
  await frame.locator('[data-cs="drawer-close"]').click();
  assert.equal(await fontPicker.inputValue(),'Songti SC');
  await fontPicker.selectOption('system-ui');
  assert.equal(await stage.evaluate(()=>window.testEditor.canvas.getActiveObject().fontFamily),'system-ui');
  await fontPicker.selectOption('Arial');
  assert.equal(await stage.evaluate(()=>window.testEditor.canvas.getActiveObject().fontFamily),'Arial');
  const italic=frame.getByRole('toolbar').getByRole('button',{name:'Italic',exact:true});
  const strike=frame.getByRole('toolbar').getByRole('button',{name:'Strikethrough',exact:true});
  const raster=()=>stage.evaluate(()=>{
    const editor=window.testEditor;
    const object=editor.canvas.getActiveObject();
    if(object.shadow)throw Error('Text should render without a shadow');
    editor.canvas.renderAll();
    return editor.canvas.lowerCanvasEl.toDataURL();
  });
  const upright=await raster();
  await italic.click();
  assert.equal(await italic.getAttribute('aria-pressed'),'true');
  assert.ok((await raster())!==upright,'Toggling italic must repaint before any shadow or effect is applied');
  await strike.click();
  assert.equal(await strike.getAttribute('aria-pressed'),'true');
  const fontResult=await stage.evaluate(async()=>{
    const {canvas,runtime,project,index}=window.testEditor;
    const saved=runtime.serialize(canvas,project.draft.slides[index].canvas);
    const render=async doc=>{
      const preview=new fabric.StaticCanvas(document.createElement('canvas'),{width:doc.width,height:doc.height,enableRetinaScaling:false});
      try{
        await runtime.load(preview,doc,ref=>window.testEditor.resolve(ref));
        preview.renderAll();
        return preview.toDataURL({format:'png'});
      }finally{await preview.dispose();}
    };
    const expected=await render(saved);
    const restored=await render(structuredClone(saved));
    const target=saved.objects.find(o=>o.binding==='title');
    const fallback=await render({...saved,objects:saved.objects.map(object=>object===target?{...object,fontFamily:'monospace'}:object)});
    return {saved,matchingExport:expected===restored&&expected!==fallback};
  });
  const styledTitle=normalizeCanvasDocument(fontResult.saved).objects.find(o=>o.id===initial.id);
  assert.equal(styledTitle.fontFamily,'Arial');
  assert.equal(styledTitle.fontStyle,'italic');
  assert.equal(styledTitle.linethrough,true);
  assert.ok(fontResult.matchingExport);
  // Exercise the browser export as well as the preview renderer.
  const originalSlides=project.draft.slides;
  project.draft.slides=[{...originalSlides[0],canvas:fontResult.saved}];
  try{
    await stage.evaluate(()=>window.mutyRemote.action('save',{id:window.testEditor.project.id}));
    assert.equal(testState.download.mimeType,'application/zip');
    const zip=await JSZip.loadAsync(Buffer.from(testState.download.blob,'base64'));
    const image=await zip.file('01.png').async('nodebuffer');
    const metadata=await sharp(image).metadata();
    assert.equal(metadata.width,fontResult.saved.width);
    assert.equal(metadata.height,fontResult.saved.height);
  }finally{project.draft.slides=originalSlides;}
  assert.equal(testState.fontDownloads,0);
  await frame.getByRole('toolbar').getByRole('button',{name:'Element timing'}).click();
  await frame.locator('[data-cs=motion-start]').fill('0.1');
  await frame.locator('[data-cs=motion-end]').fill('0.5');
  await frame.locator('[data-command=motion-apply]').click();
  assert.equal(await previewMotion.getAttribute('aria-disabled'),'false');
  await previewMotion.click();
  const animation=frame.locator('dialog.cs-media-preview img');
  await animation.waitFor();
  assert.ok(await animation.evaluate(async img=>{await img.decode();return img.naturalWidth>100;}));
  await frame.locator('dialog.cs-media-preview button').click();
  const timed=await stage.evaluate(async()=>{
    const editor=window.testEditor;
    await editor.flush();
    const object=editor.project.draft.slides[editor.index].canvas.objects.find(o=>o.binding==='title');
    return [object.motionStartMs,object.motionEndMs];
  });
  assert.deepEqual(timed,[100,500]);

  await stage.evaluate(async()=>{
    const ref={kind:'source',sourceId:'original',imageIndex:0};
    const {dataUrl}=await window.testEditor.resolve(ref);
    const image=await fabric.FabricImage.fromURL(dataUrl,{}, {left:100,top:100,assetRef:ref});
    window.testEditor.add(image);
  });
  const toolbar=frame.getByRole('toolbar');
  const flip=toolbar.getByRole('button',{name:'Flip',exact:true});
  assert.ok(await toolbar.getByRole('button',{name:'AI Background Removal'}).isVisible());
  assert.ok(await toolbar.getByRole('button',{name:'Element timing'}).isVisible());
  const flipMenu=frame.getByRole('group',{name:'Flip',exact:true});
  await flip.press('Enter');
  const horizontal=flipMenu.getByRole('button',{name:'Flip Horizontal'});
  assert.ok(await horizontal.evaluate(button=>button===document.activeElement));
  await horizontal.press('Escape');
  assert.equal(await flip.getAttribute('aria-expanded'),'false');
  await flip.click();
  await horizontal.click();
  await flip.click();
  await flipMenu.getByRole('button',{name:'Flip Vertical'}).click();
  assert.deepEqual(await stage.evaluate(()=>{
    const image=window.testEditor.canvas.getActiveObject();
    return [image.flipX,image.flipY];
  }),[true,true]);

  const cutout=toolbar.getByRole('button',{name:'AI Background Removal',exact:true});
  await page.mouse.move(0,0);
  const background=button=>button.evaluate(el=>getComputedStyle(el).backgroundColor);
  assert.equal(await background(cutout),await background(toolbar.getByRole('button',{name:'Eraser',exact:true})));
  await cutout.click();
  const cutoutDialog=frame.getByRole('dialog').filter({has:frame.getByRole('heading',{name:'AI Background Removal'})});
  await cutoutDialog.locator('.cs-cutout-image').waitFor({state:'visible'});
  await cutoutDialog.getByRole('button',{name:'Cancel',exact:true}).click();
  await toolbar.getByRole('button',{name:'Eraser',exact:true}).click();
  const eraser=frame.getByRole('dialog');
  const surface=eraser.locator('canvas');
  const bounds=await surface.boundingBox();
  await page.mouse.move(bounds.x+25,bounds.y+25);
  await page.mouse.down();
  await page.mouse.move(bounds.x+85,bounds.y+25,{steps:4});
  await page.mouse.up();
  const alpha=x=>surface.evaluate((canvas,x)=>canvas.getContext('2d').getImageData(x,25,1,1).data[3],x);
  assert.deepEqual([await alpha(25),await alpha(55),await alpha(85)],[0,0,0]);
  await eraser.getByRole('button',{name:'Undo stroke'}).click();
  assert.deepEqual([await alpha(25),await alpha(55),await alpha(85)],[255,255,255]);
  await surface.click({position:{x:25,y:25}});
  await eraser.getByRole('button',{name:'Apply',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('iframe').contentWindow.testEditor.canvas.getActiveObject()?.assetRef?.sourceId==='cutout-result');
  const pixel=await sharp(testState.uploaded).extract({left:25,top:25,width:1,height:1}).raw().toBuffer();
  assert.equal(pixel[3],0);
  await frame.locator('[data-cs=undo]').click();
  await page.waitForFunction(()=>document.querySelector('iframe').contentWindow.testEditor.canvas.getObjects().some(object=>object.assetRef?.sourceId==='original'));

  await frame.getByRole('button',{name:'Muty Design Home',exact:true}).click();
  assert.equal(await frame.locator('#creation-voice').count(),0,'Codex must not show an unsupported voice input');
  await assert.rejects(frame.locator('#workbench').evaluate(()=>window.mutyRemote.action('voice_start')));
  const picker=frame.locator('#creation-model select');
  await picker.waitFor();
  assert.equal(await picker.inputValue(),JSON.stringify(['codex-session','current']));
  assert.equal(await picker.locator('optgroup[label="Codex"] option').count(),1);
  assert.equal(await picker.locator('option').filter({hasText:'Muty AI'}).count(),1);
  assert.equal(await picker.locator('optgroup[label="Test API"] option').count(),1);
  assert.equal(await picker.locator('optgroup').filter({hasText:'Local AI'}).count(),0);
  await picker.selectOption(JSON.stringify(['muty','muty-ai']));
  assert.equal(await picker.inputValue(),JSON.stringify(['muty','muty-ai']));
  assert.equal(await frame.locator('.creation-model-note').count(),0);
  await picker.selectOption('connect-ai');
  const setup=frame.locator('.ai-setup-dialog');
  assert.equal(await setup.locator('[data-choice=localcodex]').count(),0);
  await setup.locator('[data-choice="codex-session"]').click();
  await picker.locator('option:checked').filter({hasText:'Codex'}).waitFor({state:'attached'});
  assert.equal(await picker.inputValue(),JSON.stringify(['codex-session','current']));
  assert.equal(await frame.locator('.creation-model-note').count(),0);
  await frame.locator('[data-remote-account]').filter({visible:true}).hover();
  await accountPopup.getByText('Updated plugin user',{exact:true}).waitFor();
  await page.screenshot({path:'test-results/codex-cloud-account-models.png'});

  await page.locator('iframe').evaluate(iframe=>iframe.contentWindow.postMessage({
    jsonrpc:'2.0',method:'ui/notifications/host-context-changed',params:{displayMode:'inline'},
  },'*'));
  await image.waitFor();
  assert.equal(await frame.locator('#workbench').isVisible(),false);
  await page.evaluate(()=>{
    const result=window.previewResult;
    document.querySelector('iframe').contentWindow.postMessage({jsonrpc:'2.0',method:'ui/notifications/tool-result',
      params:{...result,structuredContent:{...result.structuredContent,unfilledIllustrations:[{page:2},{page:2},{page:3}]}},
    },'*');
  });
  await frame.getByText('Design saved. Pages 2 and 3 still need artwork.').waitFor();
  await progressStage.filter({hasText:'Design Pages'}).waitFor();
  assert.equal(await frame.locator('progress').count(),0);

});
