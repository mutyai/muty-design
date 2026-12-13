import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { widgetAssets } from '../server/widget.js';
import { localizationScript } from '../server/localization.js';
import { loadStudioConfiguration } from '../cloud/studio.js';
const studioConfiguration = {...await loadStudioConfiguration(),features:{stripeBilling:true,hostedAI:true}};
import { outlineFor } from '../cloud/backend.js';

test('web workbench configures a browser model and saves an editable result', {timeout:60000}, async t=>{
  const {module,css}=await widgetAssets({externalLocalization:true});
  const localization=await localizationScript();
  const files={
    'studio.js':module,'studio.css':css,
    'locale-runtime.js':localization+'\nexport {studioText,studioHtml,studioLanguage,setStudioLanguage,studioLanguageButton,simplifiedChineseLanguageName,bindStudioLanguagePicker,studioProgressText};',
  };
  const id='2e4f28ea-4cba-44d2-840b-7430bb162bf7';
  const jobId='20387c26-2182-4fcf-854e-3a673d27cb68';
  const dimensions={width:1080,height:1440};
  const savedCopy={title:'Weekend walk',body:'A quiet route',tags:[],slides:[{kind:'cover',title:'Start here',body:'Walk toward the park',note:''},{kind:'content',title:'The route',body:'Follow the river',note:''}]};
  const photoId='a'.repeat(64);
  const photo={id:photoId,title:'River at sunrise',images:[0],content:''};
  const pixels=await sharp({create:{width:550,height:310,channels:3,background:'#53858b'}}).png().toBuffer();
  const outline={...outlineFor(savedCopy),pages:[
    {expression:'list',visual:'Use the sunrise photograph in the cover.'},
    {expression:'flow',visual:'Use a real photo of the bridge next to the walking route.'},
  ]};
  outline.draft.slides[1].imageSourceId=photoId; // Older outlines can carry a manual selection.
  const project={id,name:'Weekend walk',revision:1,mode:'creative',sources:[],selectedSourceIds:[],draft:null};
  const reflowSize={width:1080,height:1350};
  const reflowJob={id:'2ed13e97-67a4-4de4-bc2d-e41322f7d341',type:'canvas_reflow_start'};
  const reflowSecondPage=Promise.withResolvers();
  t.after(()=>reflowSecondPage.resolve());
  let reflowFinished;
  const calls=[];
  const cachedCover={id,version:'r1',thumbnail:'data:image/webp;base64,'+
    (await sharp(pixels).resize(120).webp().toBuffer()).toString('base64')};
  const server=createServer(async(req,res)=>{
    if(req.url==='/river.png')return res.writeHead(200,{'Content-Type':'image/png'}).end(pixels);
    if(req.url==='/'||req.url.startsWith('/?')){
      res.setHeader('Content-Type','text/html');
      const config=req.url.includes('recent-test')
        ? `<script id="studio-configuration" type="application/json">${JSON.stringify(studioConfiguration)}</script>`:'';
      return res.end(`<!doctype html><html lang="en">${config}<div id="app"></div><script type="module">
        import {startStudio} from '/studio-browser.js';
        const user={email:'test@example.test',user_metadata:{display_name:'Example'}};
        const account={user:()=>user,updateDisplayName:async name=>{user.user_metadata.display_name=name;},require:async()=>true,workspace:{has:()=>false}};
        const api=async(action,payload)=>(await fetch('/workspace',{method:'POST',body:JSON.stringify({action,payload})})).json();
        await startStudio(api,null,undefined,undefined,undefined,account);
      </script>`);
    }
    if(req.url==='/workspace'){
      const chunks=[];
      for await(const chunk of req)chunks.push(chunk);
      const {action,payload}=JSON.parse(Buffer.concat(chunks).toString());
      calls.push({action,payload});
      const studio=payload?.action;
      let result;
      if(studio==='recent_works')result=[{id,name:'Saved cover',updatedAt:'2026-11-30T12:00:00Z',hasDraft:true,pageCount:2,coverVersion:cachedCover.version}];
      else if(studio==='work_covers')result=[cachedCover];
      else if(studio==='work_cover_pages')result=[{id,version:cachedCover.version,canvas:{version:1,...dimensions,background:'#fff',objects:[]}}];
      else if(studio==='work_cover_put'){
        cachedCover.thumbnail=payload.args.thumbnail;
        result={saved:true};
      }
      else if(studio==='canvas_reflow_start')result={jobId:reflowJob.id,total:5};
      else if(studio==='template_restyle_status'&&payload.args.jobId===reflowJob.id){
        result={state:reflowFinished?'ready':'running',total:reflowFinished?.length??5,completed:reflowFinished?.length??0};
      }else if(action==='workflow_read'&&payload.jobId===reflowJob.id){
        const slide={title:'Reflow page',body:'Reflow copy'};
        result={job:reflowJob,revision:project.revision,dimensions:reflowSize,request:{scope:'deck'},
          draft:{slides:Array.from({length:5},()=>({...slide,canvas:reflowSize}))}};
      }else if(action==='workflow_finish'&&payload.jobId===reflowJob.id){
        reflowFinished=payload.canvases;
        result={status:payload.error?'failed':'completed'};
      }else if(action==='workflow_read')result={workId:id,job:project.job,revision:project.revision,creation:project.creation,outline:project.outline,dimensions,files:[]};
      else if(action==='workflow_import_photo')result=payload.page===0?{
        title:photo.title,author:'Fixture Photographer',license:'CC BY 4.0',
        source:'https://photos.example/river',assetRef:{kind:'source',sourceId:photoId,imageIndex:0},
      }:null;
      else if(action==='assets')result={ [photoId]:'/river.png' };
      else if(action==='workflow_save_page'){
        assert.equal(payload.revision,project.revision);
        result={revision:++project.revision};
      }
      else if(action==='workflow_finish'){
        project.job.status=payload.error?'failed':'completed';
        if(payload.error)project.job.error=payload.error;
        else if(payload.outline)project.outline=outline;
        else {
          project.job.missingPhotoPages=[2]; // A saved job from before the banner was removed.
          project.draft={...savedCopy,slides:savedCopy.slides.map((s,i)=>({...s,canvas:payload.canvases[i]}))};
        }
        result={status:'completed'};
      }else if(studio==='init'||studio==='list'){
        const projects=project.draft?[{id,name:project.name,updatedAt:'2026-11-30T12:00:00Z',hasDraft:true,pageCount:1}]:[];
        result=studio==='init'?{...studioConfiguration,projects}:projects;
      }
      else if(studio==='studio_open')result={view:'new',step:'idea'};
      else if(studio==='template_list')result={templates:[]};
      else if(studio==='creation_save'){
        project.creation=payload.args;
        result=project;
      }else if(studio==='outline_save'){
        project.outline=payload.args.outline;
        result=project;
      }else if(['outline_generate','outline_render'].includes(studio)){
        project.job={id:jobId,type:studio==='outline_generate'?'outline':'outline-render',status:'running',execution:payload.args.execution,
          startedAt:new Date().toISOString(),pageCountInstruction:'Return exactly 2 pages.'};
        project.revision++;
        result=project;
      }else result=project;
      return res.end(JSON.stringify(result));
    }
    const file=req.url.slice(1);
    const paths={'fabric.js':'node_modules/fabric/dist/index.min.js','canvas-runtime.js':'web/canvas-runtime.js',
      'canvas-limits.js':'web/canvas-limits.js','canvas-fonts.js':'web/canvas-fonts.js'};
    try{
      const content=files[file]??await readFile(new URL('../'+(paths[file]||'cloud/'+file),import.meta.url));
      res.writeHead(200,{'Content-Type':file.endsWith('.svg')?'image/svg+xml':file.endsWith('.css')?'text/css':'text/javascript'}).end(content);
    }catch{res.writeHead(404).end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
  const browser=await chromium.launch({channel:'chrome',headless:true});
  t.after(()=>browser.close());
  const page=await browser.newPage();
  page.setDefaultTimeout(8000);
  const modelCalls=[];
  const catalogCalls=[];
  const firstDesign=Promise.withResolvers();
  const secondDesign=Promise.withResolvers();
  t.after(()=>{firstDesign.resolve();secondDesign.resolve();});
  await page.route('https://api.openai.com/v1/models',async route=>{
    catalogCalls.push(route.request().headers().authorization);
    await route.fulfill({json:{data:[{id:'mock-model',context_length:128000,supported_parameters:['tools'],architecture:{input_modalities:['text','image']}},{id:'other-model'}]},headers:{'access-control-allow-origin':'*'}});
  });
  await page.route('https://provider.example/v2/models',route=>route.fulfill({status:404,headers:{'access-control-allow-origin':'*'}}));
  await page.route('https://provider.example/v2/chat/completions',route=>route.fulfill({
    json:{choices:[{message:{content:'OK'}}]},headers:{'access-control-allow-origin':'*'},
  }));
  await page.route('https://api.openai.com/v1/{chat/completions,responses}',async route=>{
    const request=route.request();
    const raw=request.postDataJSON();
    const responses=request.url().endsWith('/responses');
    const body=responses?{...raw,messages:raw.input.map(message=>({...message,content:message.content.length===1?message.content[0].text:message.content.map(p=>p.type==='input_image'?{type:'image_url',image_url:{url:p.image_url}}:{type:'text',text:p.text})}))}:raw;
    modelCalls.push({body,auth:request.headers().authorization});
    const fulfill=content=>route.fulfill({json:responses?{output:[{content:[{type:'output_text',text:content}]}]}:{choices:[{message:{content}}]},headers:{'access-control-allow-origin':'*'}});

    const contentInput=modelCalls.at(-1).body.messages.at(-1).content;
    const prompt=typeof contentInput==='string'?contentInput:contentInput[0].text;
    if(prompt.startsWith('Design just page 2 of 5.'))await reflowSecondPage.promise;
    if(prompt.startsWith('Design just page 1'))await firstDesign.promise;
    if(prompt.startsWith('Design just page 2'))await secondDesign.promise;
    const canvas={version:1,...(/Design just page \d of 5\./.test(prompt)?reflowSize:dimensions),background:'#ffffff',objects:[{
      id:'title',type:'Textbox',left:50,top:50,width:800,height:100,fontSize:55,text:'Start here',binding:'title',
    }]};
    if(prompt.startsWith('Design just page')&&!/of 5\./.test(prompt)){
      canvas.objects.push({binding:'body',left:50,top:830,width:800,fontSize:36,fill:'#222222'});
    }
    if(prompt.startsWith('Plan artwork')){
      const searchRequest=prompt.includes('Find a bridge photograph online')?'Find a bridge photograph online':'Find existing photos for both pages';
      await fulfill(JSON.stringify({pages:[
        {artwork:{mode:'search',query:'river sunrise',fallback:'river',searchRequest}}, {artwork:{mode:'search',query:'river bridge',fallback:'bridge',searchRequest}},
      ]}));
      return;
    }
    if(prompt.startsWith('Use live web search')){
      await fulfill(JSON.stringify({pages:[{page:0,candidates:[{url:'https://photos.example/river.jpg',source:'https://photos.example/river',author:'Fixture Photographer',title:'River at sunrise',license:'CC BY 4.0'}]},{page:1,candidates:[]}]}));
      return;
    }
    const content=prompt.startsWith('Reply')?'OK':JSON.stringify(prompt.startsWith('Write')?
      {title:savedCopy.title,caption:savedCopy.body,tags:[],pages:savedCopy.slides.map((slide,index)=>({...slide,...outline.pages[index]}))}:{canvases:[canvas],artworkBox:{left:70,top:220,width:940,height:560}});
    await fulfill(content);
  });
  const home='http://127.0.0.1:'+server.address().port;
  await page.addInitScript(()=>{
    window.SpeechRecognition=class {
      processLocally=true;
      start(){
        if(this.processLocally)throw new Error('Expected browser-managed speech recognition');
        this.onstart();
        this.onresult({results:[[{transcript:'Test dictation'}]]});
      }
      stop(){
        this.onend();
      }
    };
  });
  await page.goto(home);
  assert.match(await page.locator('#creation-idea').getAttribute('placeholder'),/weekend trip.*photos and a route/);
  const microphone=page.locator('#creation-voice');
  const composer=page.locator('.idea-composer');
  await microphone.waitFor();
  const before=await composer.boundingBox();
  await microphone.click();
  const stopIcon=microphone.locator('.voice-wave > .voice-stop-icon');
  await stopIcon.waitFor();
  assert.equal(await stopIcon.evaluate(icon=>getComputedStyle(icon).backgroundColor),'rgb(237, 48, 83)');
  assert.equal((await composer.boundingBox()).height,before.height);
  assert.equal(await microphone.innerText(),'');
  await stopIcon.click();
  await page.waitForFunction(()=>document.querySelector('#creation-idea').value==='Test dictation');
  await page.evaluate(()=>{document.documentElement.dataset.workspaceResolvedTheme='dark';});
  await page.locator('#creation-template').click();
  const templateDialog=page.locator('.reference-dialog[open]');
  await templateDialog.waitFor();
  assert.deepEqual(await templateDialog.evaluate(dialog=>[
    getComputedStyle(dialog).backgroundColor,getComputedStyle(dialog.querySelector('h2')).color,
  ]),['rgb(35, 31, 39)','rgb(240, 233, 241)']);
  await templateDialog.evaluate(dialog=>dialog.close());
  await page.evaluate(()=>{document.documentElement.dataset.workspaceResolvedTheme='light';});
  const originalFocus=await page.locator('#creation-idea').focus().then(()=>composer.evaluate(node=>getComputedStyle(node).borderColor));
  await page.evaluate(()=>{document.documentElement.dataset.workspaceAccent='teal';});
  assert.notEqual(await composer.evaluate(async node=>{
    getComputedStyle(node).borderColor;
    await Promise.allSettled(node.getAnimations().map(animation=>animation.finished));
    return getComputedStyle(node).borderColor;
  }),originalFocus);
  const accountButton=page.locator('.sidebar [data-remote-account]');
  assert.equal(await accountButton.locator('span').evaluate(node=>getComputedStyle(node).color),'rgb(8, 121, 109)');
  await page.locator('[data-home-format=social]').click();
  const formatDialog=page.locator('.home-format-dialog[open]');
  const channel=formatDialog.locator('button[data-format-group][aria-pressed=true]');
  const settledColor=node=>node.evaluate(async element=>{
    getComputedStyle(element).color;
    await Promise.allSettled(element.getAnimations().map(animation=>animation.finished));
    return getComputedStyle(element).color;
  });
  assert.equal(await settledColor(channel),'rgb(8, 121, 109)');
  const option=formatDialog.locator('.home-format-items button').first();
  await option.hover();
  assert.equal(await settledColor(option),'rgb(8, 121, 109)');
  await formatDialog.locator('[data-format-close]').click();
  for(const id of ['creation-pages','creation-ratio']){
    await page.locator('#'+id).click();
    const menu=page.locator('#'+id+'-options');
    const selected=menu.locator('[data-picker-option][aria-pressed=true]');
    const other=menu.locator('[data-picker-option][aria-pressed=false]:visible').first();
    assert.equal(await settledColor(selected),'rgb(8, 121, 109)');
    await other.hover();
    assert.equal(await settledColor(other),'rgb(8, 121, 109)');
    const guide=menu.locator('.ratio-channel-guide');
    assert.equal(await settledColor(guide),'rgb(8, 121, 109)');
    await page.evaluate(()=>{document.documentElement.dataset.workspaceResolvedTheme='dark';});
    assert.notEqual(await settledColor(selected),'rgb(240, 233, 241)');
    assert.equal(await settledColor(selected),await settledColor(guide));
    await page.evaluate(()=>{document.documentElement.dataset.workspaceResolvedTheme='light';});
    await menu.evaluate(node=>node.hidePopover());
  }

  await page.evaluate(()=>{document.documentElement.dataset.workspaceAccent='rose';});
  const firstIdea='One page about a weekend walk. Find existing photos for both pages.';
  await page.getByRole('button',{name:'Connect AI',exact:true}).click();
  const chooser=page.getByRole('dialog',{name:'Connect AI'});
  await chooser.getByRole('button',{name:/Connect local AI/}).waitFor();
  await page.keyboard.press('Escape');
  await chooser.waitFor({state:'hidden'});
  await page.locator('#creation-mode-toggle').click();
  await page.getByRole('button',{name:'Blank canvas',exact:true}).waitFor();
  await page.getByRole('button',{name:'Start with a template',exact:true}).waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#creation-idea').fill(firstIdea);
  await page.locator('#creation-generate').click();
  const settings=page.locator('.workspace-settings-page');
  const providers=page.getByRole('region',{name:'Model providers'});
  await chooser.getByRole('button',{name:/Use your own API key/}).click();
  assert.equal(await page.locator('#creation-idea').inputValue(),firstIdea);
  await providers.locator('[data-brand] img').evaluate(img=>img.decode());
  const fields=await providers.locator('.provider-field:visible').first().evaluate(row=>{
    const [caption,control]=[...row.children].map(child=>child.getBoundingClientRect());
    return control.left>=caption.right;
  });
  assert.ok(fields);
  await providers.getByLabel('API Key',{exact:true}).fill('browser-test-key');
  await providers.getByRole('button',{name:'Fetch models'}).click();
  await providers.getByText('Fetched 2 models.').waitFor();
  const modelRow=providers.locator('.provider-model-row').filter({hasText:'mock-model'});
  for(const label of ['Vision','Tool calling','Context 128,000 tokens']){
    await modelRow.getByText(label,{exact:true}).waitFor();
  }
  assert.equal(await modelRow.getByRole('checkbox').count(),1);
  await page.evaluate(()=>{document.documentElement.dataset.workspaceResolvedTheme='dark';});
  const toggle=modelRow.getByRole('checkbox');
  assert.equal(await toggle.evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(117, 106, 121)');
  await toggle.check();
  assert.equal(await toggle.evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(219, 43, 92)');
  await toggle.uncheck();
  const logo=providers.locator('[data-brand] img');
  assert.equal(await logo.evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(243, 237, 244)');
  await page.evaluate(()=>{document.documentElement.dataset.workspaceResolvedTheme='light';});

  assert.equal(await providers.getByLabel('Default model').count(),0);
  assert.deepEqual(catalogCalls,['Bearer browser-test-key']);
  await providers.getByLabel('Connection check').selectOption('mock-model');
  await providers.getByRole('button',{name:'Test connection'}).click();
  await providers.getByText('Connection successful.').waitFor();
  assert.equal(await providers.getByRole('checkbox',{name:'Enable model · mock-model'}).isChecked(),false);
  await providers.getByRole('checkbox',{name:'Enable model · mock-model'}).check();
  assert.equal(await providers.getByRole('checkbox',{name:'Enable model · other-model'}).isChecked(),false);
  await providers.getByRole('button',{name:'Save settings'}).click();
  await page.locator('#outline-next').waitFor({state:'visible'});
  await page.evaluate(()=>{document.documentElement.dataset.workspaceResolvedTheme='dark';});
  const outlineContrast=await page.locator('.outline-workspace').evaluate(workspace=>{
    const styles=selector=>getComputedStyle(workspace.querySelector(selector));
    return [styles('.outline-heading h2').color,styles('.outline-markdown-preview h2').color,
      styles('[data-field=visual]').backgroundColor,styles('[data-field=visual]').color];
  });
  assert.deepEqual(outlineContrast.slice(0,2),['rgb(240, 233, 241)','rgb(240, 233, 241)']);
  assert.notEqual(outlineContrast[2],'rgb(255, 255, 255)');
  assert.equal(outlineContrast[3],'rgb(240, 233, 241)');
  await page.evaluate(()=>{document.documentElement.dataset.workspaceResolvedTheme='light';});
  assert.equal(await page.locator('.outline-page [data-field=visual]').count(),2);
  assert.equal(await page.locator('.outline-page select').count(),0);
  const outlineOption=page.locator('.outline-heading .outline-title-row');
  assert.equal(await outlineOption.getByRole('checkbox',{name:'Skip outline review and go straight to canvas for new designs'}).count(),1);
  assert.ok(await outlineOption.evaluate(row=>{
    const h=row.querySelector('h2').getBoundingClientRect();
    const label=row.querySelector('label').getBoundingClientRect();
    return label.left>h.right&&label.top<h.bottom;
  }));
  const viewport=page.viewportSize();
  await page.setViewportSize({width:540,height:viewport.height});
  assert.ok(await outlineOption.evaluate(row=>{
    const label=row.querySelector('label').getBoundingClientRect();
    return label.right<=row.getBoundingClientRect().right+1;
  }));
  await page.setViewportSize(viewport);
  assert.equal(await page.locator('#outline-auto').isChecked(),false);
  await page.locator('#outline-auto').check();
  const connectorSearches=[];
  const candidate={url:'https://photos.example/river.jpg',source:'https://photos.example/river',
    author:'Fixture Photographer',title:'River at sunrise',license:'CC BY 4.0'};
  await page.route('http://127.0.0.1:49321/search',route=>{
    const headers={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,content-type'};
    if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
    connectorSearches.push(route.request().postDataJSON().prompt);
    return route.fulfill({headers,json:{text:JSON.stringify({pages:[{page:0,candidates:[candidate]},{page:1,candidates:[]}]})}});
  });
  await page.evaluate(async()=>{
    const {storeProvider,providerProfile}=await import('/browser-models.js');
    storeProvider(providerProfile('localcodex'),'fixture-connector-key');
  });
  await page.locator('#outline-next').click();
  const progress=page.locator('.job-banner progress');
  await progress.waitFor();
  assert.equal(await page.locator('#resume-codex-job').count(),0);
  assert.equal(await page.locator('#cancel-job').isVisible(),true);
  assert.equal(await progress.getAttribute('value'),null);
  const pageStates=page.locator('.job-banner .generation-page-states');
  await pageStates.getByText('P1 · Designing',{exact:true}).waitFor();
  assert.deepEqual(await pageStates.locator('span').allTextContents(),['P1 · Designing','P2 · Waiting']);
  firstDesign.resolve();
  await page.locator('.job-banner progress[value="1"]').waitFor();
  await pageStates.getByText('P2 · Designing',{exact:true}).waitFor();
  assert.deepEqual(await pageStates.locator('span').allTextContents(),['P1 · Done','P2 · Designing']);
  secondDesign.resolve();
  await page.locator('canvas.upper-canvas').waitFor({state:'visible'});
  assert.deepEqual(modelCalls.map(call=>call.auth),Array(6).fill('Bearer browser-test-key'));
  assert.ok(modelCalls.every(call=>call.body.model==='mock-model'));
  assert.ok(calls.every(call=>!JSON.stringify(call).includes('browser-test-key')));
  const outlineResult=calls.find(call=>call.action==='workflow_finish'&&call.payload.outline?.pages.length===2);
  assert.ok(outlineResult);
  const timing=outlineResult.payload.timing;
  assert.ok(Number.isInteger(timing.readMs)&&Number.isInteger(timing.modelMs));
  assert.ok(timing.browserBeforeSaveMs>=timing.modelMs);
  assert.equal(calls.findLast(call=>call.action==='workflow_finish').payload.timing,undefined);
  assert.equal(project.draft.slides[0].canvas.objects[0].text,'Start here');
  assert.deepEqual(project.draft.slides[0].canvas.objects.find(o=>o.type==='Image').assetRef,{kind:'source',sourceId:photoId,imageIndex:0});
  assert.equal(project.draft.slides[1].canvas.objects.some(object=>object.type==='Image'),false);
  assert.match(modelCalls[4].body.messages.at(-1).content[1].image_url.url,/^data:image\/jpeg;base64,/);
  assert.match(modelCalls[5].body.messages.at(-1).content,/The requested real photo is unavailable/);
  assert.equal(project.draft.slides[0].canvas.objects.length,3);
  assert.equal(project.draft.slides[0].canvas.objects.find(o=>o.binding==='body').text,'Walk toward the park');
  assert.equal(project.draft.slides[1].canvas.objects.find(o=>o.binding==='title').text,'The route');
  assert.equal(calls.findLast(c=>c.action==='workflow_finish').payload.artworkAssets[0].author,'Fixture Photographer');
  assert.equal(connectorSearches.length,0);
  assert.ok(modelCalls.some(c=>c.body.tools?.[0]?.type==='web_search'&&JSON.stringify(c.body).includes('river bridge')));
  assert.deepEqual(calls.filter(call=>call.action==='workflow_import_photo').map(({payload})=>[payload.page,payload.candidates]),[[0,[candidate]]]);
  assert.ok(calls.every(call=>!JSON.stringify(call).includes('fixture-connector-key')));
  await page.evaluate(async()=>{(await import('/browser-models.js')).removeProvider('localcodex');});
  assert.equal(await page.getByText('No suitable real photos were found',{exact:false}).count(),0);
  assert.equal(calls.findLast(c=>c.action==='workflow_finish').payload.missingPhotoPages,undefined);
  assert.equal(await page.locator('[data-handoff]').count(),0);

  // Opening a new creation with this preference should reach the canvas without pressing Next.
  project.draft=null;
  project.outline=null;
  await page.goto(home);
  await page.locator('#creation-idea').fill('A second weekend route. Find existing photos for both pages.');
  const beforeAuto=calls.length;
  await page.locator('#creation-generate').click();
  await page.locator('canvas.upper-canvas').waitFor({state:'visible',timeout:20000});
  assert.equal(calls.slice(beforeAuto).filter(c=>c.payload?.action==='outline_render').length,1);
  assert.equal(calls.slice(beforeAuto).filter(c=>c.payload?.outline&&c.action==='workflow_finish').length,1);

  // A saved semantic plan renders original artwork in one batch, including during a rebuild.
  let generationRequests=0;
  await page.route('https://api.openai.com/v1/images/generations',async route=>{
    generationRequests++;
    assert.match(route.request().postDataJSON().prompt,/2 columns by 1 rows/);
    await route.fulfill({json:{data:[{b64_json:pixels.toString('base64')}]},headers:{'access-control-allow-origin':'*'}});
  });
  const previousCalls=modelCalls.length;
  const rebuilt=await page.evaluate(async()=>{
    const {browserWorkflow}=await import('/browser-workflow.js');
    const {artworkKey}=await import('/artwork-plan.js');
    const {generateArt}=await import('/studio-browser.js');
    const settings={id:'openai',base:'https://api.openai.com/v1',protocol:'openai',key:'browser-test-key',model:'mock-model'};
    const creation={prompt:'Use an original paper cutout owl and eel, then end with a checklist.'};
    const provided={id:'a'.repeat(64),title:'Uploaded photo',image:true,url:'/river.png'};
    const names=['Owl','Eel','Notes','Uploaded photo'];
    const outline={method:'ai',style:creation.prompt,draft:{slides:names.map(title=>({title,body:'Text'}))},
      pages:names.map((name,i)=>({visual:name,expression:'editorial',artwork:i<2?{mode:'generate',prompt:name+' in paper cutout'}:i===3?{mode:'reuse',sourceId:provided.id}:{mode:'none'}}))};
    outline.artworkKey=await artworkKey(outline,creation,[provided.id]);
    const input={job:{type:'outline-render'},outline,creation,dimensions:{width:1080,height:1440},sources:[],files:[provided]};
    const signal=new AbortController().signal;
    let uploads=0;
    const options={photoUrl:async()=>'/river.png',generateArt:(prompts)=>generateArt(settings,prompts,signal,async blob=>{
      if(blob.type!=='image/jpeg'||!blob.size)throw Error('Empty artwork');
      return (++uploads).toString().repeat(64);
    })};
    const first=await browserWorkflow(input,settings,signal,options);
    input.sources=first.artworkAssets.map(a=>({id:a.sourceId,title:a.title}));
    outline.pages.forEach((p,i)=>{p.artworkSourceId=first.artworkSourceIds[i];});
    const second=await browserWorkflow(input,settings,signal,options);
    outline.pages[2].visual='Switch to an archival image';
    return {uploads,reused:first.canvases[3].objects.find(o=>o.type==='Image')?.assetRef.sourceId,first:first.artworkSourceIds,second:second.artworkSourceIds,invalidated:await artworkKey(outline,creation,[provided.id])!==outline.artworkKey};
  });
  assert.equal(generationRequests,1);
  assert.equal(rebuilt.uploads,2);
  assert.equal(rebuilt.reused,photoId);
  assert.deepEqual(rebuilt.first,['1'.repeat(64),'2'.repeat(64),null,null]);
  assert.deepEqual(rebuilt.first,rebuilt.second);
  assert.equal(rebuilt.invalidated,true);
  assert.equal(modelCalls.length-previousCalls,8); // Four layouts twice, zero extra planning calls.

  // The legacy suggestion on page one is model-written. Only page two has an author's search request.
  const mixed=await page.evaluate(async()=>{
    const {browserWorkflow}=await import('/browser-workflow.js');
    const settings={id:'openai',base:'https://api.openai.com/v1',key:'browser-test-key',model:'mock-model',vision:false};
    const authorVisual='Find a bridge photograph online';
    const pages=[{visual:authorVisual,expression:'photo'},{visual:authorVisual,authorVisual,expression:'photo'}];
    const input={job:{type:'outline-render'},creation:{prompt:'Illustrate a river walk in a photographic style.'},
      outline:{draft:{slides:[{title:'Sunrise',body:'Morning'},{title:'Bridge',body:'Crossing'}]},pages},
      dimensions:{width:1080,height:1440}};
    const searches=[],batches=[];
    const result=await browserWorkflow(input,settings,new AbortController().signal,{
      searchPhotos:async entries=>{searches.push(...entries.map(entry=>entry.page));return [];},
      generateArt:async prompts=>{
        batches.push(prompts.length);
        return [{width:200,height:100,assetRef:{kind:'source',sourceId:'b'.repeat(64),imageIndex:0}}];
      },
    });
    return {searches,batches,modes:result.artwork.map(plan=>plan.mode)};
  });
  assert.deepEqual(mixed,{searches:[1],batches:[1],modes:['generate','search']});

  // The web action exposes in-flight page progress for the ratio preview.
  const reflow=await page.evaluate(id=>window.mutyRemote.action('canvas_reflow_start',{id,scope:'deck',slideIndex:0}),id);
  const reflowStatus=()=>page.evaluate(({id,jobId})=>window.mutyRemote.action('template_restyle_status',{id,jobId}),{id,jobId:reflow.jobId});
  const waitForReflow=async expected=>{
    for(let attempt=0;attempt<100;attempt++){
      const result=await reflowStatus();
      if(expected(result))return result;
      await delay(75);
    }
    assert.fail('The ratio preview did not reach the expected progress');
  };
  await waitForReflow(result=>result.page===2&&result.completed===1&&result.total===5);
  reflowSecondPage.resolve();
  const ready=await waitForReflow(result=>result.state==='ready');
  assert.equal(ready.completed,5);
  assert.ok(reflowFinished.every(canvas=>canvas.width===1080&&canvas.height===1350));

  await page.getByRole('button',{name:'Settings',exact:true}).filter({visible:true}).click();
  assert.deepEqual(await settings.locator('nav button').allTextContents(),['General','Model providers','Creation preferences']);
  assert.ok(await settings.evaluate(node=>{
    const local=node.querySelector('aside');
    const sidebar=document.querySelector('#app .sidebar');
    const selected=local.querySelector('button.active');
    const createButton=sidebar.querySelector('.workspace-nav button');
    createButton.classList.add('active');
    const matches=getComputedStyle(local).backgroundColor===getComputedStyle(sidebar).backgroundColor
      &&getComputedStyle(selected).backgroundColor===getComputedStyle(createButton).backgroundColor
      &&getComputedStyle(selected).color===getComputedStyle(createButton).color;
    createButton.classList.remove('active');
    return matches;
  }));
  await settings.getByRole('button',{name:'Creation preferences',exact:true}).click();
  const autoOutline=settings.getByRole('checkbox');
  assert.ok(await autoOutline.isChecked());
  await autoOutline.uncheck();
  assert.equal(await page.evaluate(()=>window.mutyRemote.outlinePreference.enabled()),false);
  await settings.getByRole('button',{name:'General',exact:true}).click();
  assert.equal(await settings.locator('.settings-swatches button').count(),14);
  const preview=settings.locator('.settings-accent-preview b');
  const initialColor=await preview.evaluate(node=>getComputedStyle(node).backgroundColor);
  await settings.getByRole('button',{name:'Ocean',exact:true}).click();
  assert.notEqual(await preview.evaluate(node=>getComputedStyle(node).backgroundColor),initialColor);
  for(const [label,expected] of [
    ['Slate','rgb(73, 89, 107)'],['Navy','rgb(40, 61, 88)'],
    ['Pine','rgb(40, 86, 67)'],['Burgundy','rgb(120, 56, 74)'],
  ]){
    await settings.getByRole('button',{name:label,exact:true}).click();
    assert.equal(await preview.evaluate(node=>getComputedStyle(node).backgroundColor),expected);
  }
  await settings.getByRole('button',{name:'Graphite',exact:true}).click();
  assert.equal(await preview.evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(35, 36, 39)');
  await settings.getByRole('button',{name:'Rose',exact:true}).click();
  await settings.getByRole('button',{name:'General',exact:true}).click();
  const language=settings.getByRole('button',{name:'Interface language'});
  const centers=await language.evaluate(button=>[...button.children].map(child=>{
    const box=child.getBoundingClientRect();
    return (box.top+box.bottom)/2;
  }));
  assert.ok(Math.abs(centers[0]-centers[1])<=1);
  await settings.getByRole('button',{name:'Model providers'}).click();
  assert.equal(await providers.getByLabel('API Key',{exact:true}).inputValue(),'browser-test-key');
  await providers.getByRole('button',{name:/Add provider/}).click();
  await providers.getByLabel('Provider name').fill('Private models');
  await providers.getByLabel('API base URL').fill('https://provider.example/v2/chat/completions');
  await providers.getByLabel('API Key',{exact:true}).fill('custom-test-key');
  await providers.getByRole('button',{name:'Fetch models'}).click();
  await providers.getByText(/Provider error/).waitFor();
  await providers.locator('[data-manual-toggle]').click();
  await providers.getByLabel('Enter model ID').fill('custom/model');
  await providers.locator('[data-add-model]').click();
  await providers.getByRole('button',{name:'Test connection'}).click();
  await providers.getByText('Connection successful.').waitFor();
  await providers.getByRole('button',{name:'Save settings'}).click();
  await providers.getByText('Model settings saved.').waitFor();
  await page.setViewportSize({width:390,height:740});
  const compact=await providers.evaluate(node=>({width:node.getBoundingClientRect().width,viewport:innerWidth}));
  assert.ok(compact.width<=compact.viewport-12);
  await providers.getByRole('combobox',{name:'Choose a provider'}).selectOption('openai');
  assert.equal(await providers.getByLabel('API Key',{exact:true}).inputValue(),'browser-test-key');
  await providers.getByLabel('API base URL').fill('https://new-provider.example/v1');
  assert.equal(await providers.getByLabel('API Key',{exact:true}).inputValue(),'');
  assert.equal(await page.evaluate(()=>localStorage.getItem('muty-design.provider-settings').includes('test-key')),false);
  await settings.getByRole('button',{name:/Back to workspace/}).click();

  await page.goto(home);
  const globalModel=page.getByRole('combobox',{name:'Default model'});
  await globalModel.waitFor();
  assert.deepEqual(await globalModel.locator('optgroup').evaluateAll(groups=>groups.map(group=>group.label)),
    ['OpenAI','Private models']);
  assert.equal(await globalModel.locator('optgroup option').count(),2);
  const modelBeforeConnect=await globalModel.inputValue();
  await globalModel.selectOption({label:'Connect another AI'});
  await chooser.waitFor();
  await page.keyboard.press('Escape');
  await chooser.waitFor({state:'hidden'});
  assert.equal(await globalModel.inputValue(),modelBeforeConnect);
  const toolbar=await page.locator('.composer-footer').evaluate(footer=>[...footer.querySelectorAll(
    '#creation-add,#creation-template,#creation-ratio,#creation-pages,#creation-model select,#creation-voice,#creation-generate'
  )].map(node=>[node.id||node.parentElement.id,node.getBoundingClientRect().height]));
  assert.deepEqual(toolbar.map(([id])=>id),['creation-add','creation-template','creation-ratio','creation-pages','creation-model','creation-voice','creation-generate']);
  assert.ok(toolbar.every(([,height])=>height===42));
  assert.equal((await globalModel.boundingBox()).width,108);
  const plusOffset=await page.locator('.composer-footer').evaluate(footer=>{
    const icon=footer.querySelector('#creation-add svg');
    const path=icon.querySelector('path');
    const strokeStart=path.getBBox().x-Number(path.getAttribute('stroke-width')||icon.getAttribute('stroke-width'))/2;
    return icon.getBoundingClientRect().left+strokeStart-footer.getBoundingClientRect().left;
  });
  assert.ok(Math.abs(plusOffset)<0.5, `Plus offset: ${plusOffset}px`);
  const toolbarLayout=()=>page.locator('.composer-footer').evaluate(footer=>{
    const bounds=footer.getBoundingClientRect();
    return [...footer.querySelectorAll('.ratio-trigger')].every(button=>{
      const item=button.getBoundingClientRect();
      const centers=[...button.children].map(child=>{
        const box=child.getBoundingClientRect();
        return (box.top+box.bottom)/2;
      });
      return Math.max(...centers)-Math.min(...centers)<=3&&item.left>=bounds.left&&item.right<=bounds.right;
    });
  });
  assert.ok(await toolbarLayout());
  await page.setViewportSize({width:1100,height:760});
  assert.ok(await toolbarLayout());
  assert.ok(await page.locator('.composer-footer').evaluate(footer=>{
    const left=footer.querySelector('#creation-ratio').getBoundingClientRect();
    const right=footer.querySelector('#creation-generate').getBoundingClientRect();
    return Math.abs(left.top-right.top)<=1;
  }));

  await globalModel.selectOption({label:'custom/model'});
  await page.goto(home);
  await globalModel.waitFor();
  assert.equal(await globalModel.locator('option:checked').textContent(),'custom/model');

  await page.getByRole('button',{name:'Settings',exact:true}).filter({visible:true}).click();
  const providerRequests=[];
  await page.route('https://protocols.example/**',async route=>{
    const req=route.request();
    const url=new URL(req.url());
    providerRequests.push({path:url.pathname+url.search,headers:req.headers(),body:req.postDataJSON()});
    let json;
    if(url.pathname==='/anthropic/models')json=url.searchParams.has('after_id')
      ? {data:[{id:'second'}]} : {data:[null,{id:'first'}],has_more:true,last_id:'first'};
    if(url.pathname==='/anthropic/messages')json={content:[{type:'text',text:'{"ok":true}'}]};
    if(url.pathname==='/gemini/models')json=url.searchParams.has('pageToken')?{models:[
      {name:'models/embedding',supportedGenerationMethods:['embedContent']},
    ]}:{nextPageToken:'next',models:[{name:'models/flash',supportedGenerationMethods:['generateContent'],outputTokenLimit:2048}]};
    if(url.pathname.endsWith(':generateContent'))json={candidates:[{content:{parts:[{thought:true,text:'hidden'},{text:'{"ok":true}'}]}}]};
    if(url.pathname==='/mistral/models')json=[{id:'vision',max_context_length:32768,capabilities:{completion_chat:true,vision:true,function_calling:true}},
      {id:'embedding',capabilities:{completion_chat:false}},{id:'archived',archived:true}];
    const invalidKey=req.headers()['x-goog-api-key']==='bad';
    await route.fulfill({status:invalidKey?400:200,headers:{'access-control-allow-origin':'*'},
      json:invalidKey?{error:{details:[{reason:'API_KEY_INVALID'}]}}:json});
  });
  const native=await page.evaluate(async()=>{
    const {listProviderModels,requestModel}=await import('/browser-models.js');
    const config=(protocol,base)=>({protocol,base:'https://protocols.example/'+base,key:'fixture',model:'flash'});
    const anthropic=config('anthropic','anthropic/messages');
    const gemini=config('gemini','gemini/models/flash:generateContent');
    const claude=await listProviderModels(anthropic);
    const google=await listProviderModels(gemini);
    const mistral=await listProviderModels(config('openai','mistral/models'));
    const image='data:image/jpeg;base64,eA==';
    const answers=await Promise.all([
      requestModel({...anthropic,model:'first'},'JSON',{images:[image]}),
      requestModel({...gemini,outputTokenLimit:google[0].outputTokenLimit},'JSON',{images:[image]}),
    ]);
    const badKey=await listProviderModels({...gemini,key:'bad'}).catch(error=>error.message);
    return {claude:claude.map(model=>model.id),google:google.map(model=>model.id),mistral,answers,badKey};
  });
  assert.deepEqual(native.claude,['first','second']);
  assert.deepEqual(native.google,['flash']);
  assert.deepEqual(native.answers,[{ok:true},{ok:true}]);
  assert.match(native.badKey,/API Key/i);
  assert.deepEqual(native.mistral.map(({id,imageInput,contextLength,toolCalling})=>({id,imageInput,contextLength,toolCalling})),
    [{id:'vision',imageInput:true,contextLength:32768,toolCalling:true}]);
  const claudeCall=providerRequests.find(req=>req.path==='/anthropic/messages');
  const geminiCall=providerRequests.find(req=>req.path.endsWith(':generateContent'));
  assert.equal(claudeCall.headers['x-api-key'],'fixture');
  assert.equal(claudeCall.body.messages[0].content[0].source.data,'eA==');
  assert.equal(geminiCall.headers['x-goog-api-key'],'fixture');
  assert.equal(geminiCall.body.generationConfig.maxOutputTokens,2048);
  assert.equal(geminiCall.body.contents[0].parts[1].inlineData.data,'eA==');

  const toolCalls=[];
  await page.route('https://tools.example/**',async route=>{
    const body=route.request().postDataJSON(),path=new URL(route.request().url()).pathname;
    toolCalls.push({path,body});
    const content=JSON.stringify({ok:true,researchSources:[{title:'Source',url:'https://example.com/source'}]});
    let result;
    if(path.endsWith('/responses'))result={output:[{content:[{type:'output_text',text:content}]}]};
    else if(path.includes('image'))result={candidates:[{content:{parts:[{inlineData:{mimeType:'image/jpeg',data:pixels.toString('base64')}}]}}]};
    else if(path.endsWith('/messages'))result=body.messages.length===1
      ?{stop_reason:'pause_turn',content:[{type:'text',text:'Searching'}]}
      :{stop_reason:'end_turn',content:[{type:'text',text:content}]};
    else result={candidates:[{content:{parts:[{text:content}]}}]};
    await route.fulfill({json:result,headers:{'access-control-allow-origin':'*'}});
  });
  const grounded=await page.evaluate(async()=>{
    const {requestModel,generateArtworkImage}=await import('/browser-models.js');
    const config=(protocol,id)=>({protocol,id,base:'https://tools.example/'+protocol,key:'fixture',model:'example'});
    const results=await Promise.all([
      requestModel(config('openai','openai'),'Return JSON for a current factual guide',{web:true}),
      requestModel(config('gemini','gemini'),'Return JSON for a current factual guide',{web:true}),
      requestModel(config('anthropic','anthropic'),'Return JSON for a current factual guide',{web:true}),
    ]);
    const image=await generateArtworkImage(config('gemini','gemini'),'Original watercolor',new AbortController().signal);
    return {results,image:image.startsWith('data:image/jpeg;base64,')};
  });
  assert.ok(grounded.results.every(r=>r.ok&&r.researchSources[0].url==='https://example.com/source'));
  assert.equal(grounded.image,true);
  assert.equal(toolCalls.filter(c=>c.path.endsWith('/messages')).length,2);
  assert.equal(toolCalls.find(c=>c.path.endsWith('/responses')).body.tools[0].type,'web_search');
  assert.deepEqual(toolCalls.find(c=>c.path.includes(':generateContent')&&!c.path.includes('image')).body.tools,[{google_search:{}}]);

  await settings.getByRole('button',{name:'General',exact:true}).click();
  await settings.getByRole('button',{name:'Dark',exact:true}).click();
  await settings.getByRole('button',{name:'Indigo',exact:true}).click();
  assert.equal(await settings.evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(25, 23, 29)');
  await page.emulateMedia({colorScheme:'dark'});
  await settings.locator('[data-mode="auto"]').click();
  assert.equal(await page.locator('html').getAttribute('data-workspace-resolved-theme'),'dark');
  await page.emulateMedia({colorScheme:'light'});
  await page.waitForFunction(()=>document.documentElement.dataset.workspaceResolvedTheme==='light');
  await settings.getByRole('button',{name:'General',exact:true}).click();
  await settings.getByText('test@example.test').waitFor();
  await settings.getByLabel('Display name').fill('Updated example');
  await settings.getByRole('button',{name:'Save Details'}).click();
  await settings.getByText('Updated example',{exact:true}).waitFor();
  await language.click();
  await page.getByRole('button',{name:'Deutsch'}).click();
  await settings.getByRole('button',{name:'Modellanbieter',exact:true}).click();
  assert.equal(await page.getByLabel('API Key',{exact:true}).inputValue(),'custom-test-key');
  await page.getByRole('button',{name:'Einstellungen löschen'}).click();
  await page.getByText('Modelleinstellungen gelöscht.').waitFor();
  await page.goto(home);
  assert.equal(await page.locator('html').getAttribute('data-workspace-theme'),'auto');
  assert.equal(await page.locator('html').getAttribute('data-workspace-accent'),'indigo');
  assert.match(await page.locator('#creation-idea').getAttribute('placeholder'),/Wochenendtrip.*Fotos und Route/);
  await page.evaluate(()=>{document.documentElement.dataset.workspaceResolvedTheme='dark';});
  await page.locator('.workspace-nav [data-workspace=works]').click();
  const manage=page.locator('#works-manage');
  assert.deepEqual(await manage.evaluate(button=>[getComputedStyle(button).color,getComputedStyle(button).backgroundColor]),
    ['rgb(240, 233, 241)','rgb(35, 31, 39)']);
  await page.mouse.move(0,0);
  await manage.click();
  const manager=page.locator('.project-manager[open]');
  assert.equal(await manager.evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(35, 31, 39)');
  const close=manager.locator('[data-close]');
  await close.hover();
  assert.notEqual(await settledColor(close),'rgb(240, 233, 241)');
  await close.click();
  await page.evaluate(()=>{
    document.documentElement.dataset.workspaceResolvedTheme='light';
    document.documentElement.dataset.workspaceAccent='teal';
  });
  assert.equal(await page.locator('.work-card small').first().evaluate(node=>getComputedStyle(node).color),'rgb(8, 121, 109)');
  const workSearch=page.locator('#works-query');
  await workSearch.focus();
  assert.match(await workSearch.evaluate(async node=>{
    getComputedStyle(node).borderColor;
    await Promise.allSettled(node.getAnimations().map(animation=>animation.finished));
    return getComputedStyle(node).borderColor;
  }),/^color\(srgb/);


  await page.locator('[data-workspace-settings]').filter({visible:true}).click();
  const routeSettings=page.locator('.workspace-settings-page');
  await routeSettings.getByRole('button',{name:'Modellanbieter',exact:true}).click();
  await page.waitForURL(url=>url.searchParams.get('view')==='settings'&&url.searchParams.get('tab')==='providers');
  await page.reload();
  await routeSettings.getByRole('button',{name:'Modellanbieter',exact:true}).and(routeSettings.locator('[aria-current]')).waitFor();
  await routeSettings.locator('[data-settings-back]').click();
  await page.waitForURL(url=>url.searchParams.get('view')==='works');

  await page.locator('.workspace-nav [data-workspace=templates]').click();
  await page.locator('[data-gallery-tab=favorites]').click();
  await page.waitForURL(url=>url.searchParams.get('view')==='templates'&&url.searchParams.get('tab')==='favorites');
  await page.reload();
  await page.locator('[data-gallery-tab=favorites].active').waitFor();
  await page.goBack();
  await page.locator('[data-gallery-tab=recommended].active').waitFor();
  await page.goForward();
  await page.locator('[data-gallery-tab=favorites].active').waitFor();

  const cold=await browser.newPage();
  try{
    const start=calls.length;
    await cold.goto(home+'/?recent-test');
    await cold.locator('.creation-recent-card').filter({hasText:'Saved cover'}).locator('img').waitFor();
    const actions=calls.slice(start).map(call=>call.payload?.action);
    assert.deepEqual(actions.filter(action=>['recent_works','work_covers','work_cover_pages','get','list'].includes(action)),['recent_works','work_covers']);
    cachedCover.thumbnail=null;
    const [coverUpload]=await Promise.all([
      cold.waitForRequest(request=>request.url().endsWith('/workspace')&&request.postDataJSON().payload?.action==='work_cover_put'),
      cold.goto(home+"/?recent-test"),
    ]);
    assert.match(coverUpload.postDataJSON().payload.args.thumbnail,/^data:image\/webp;base64,/);
    await cold.locator('.creation-recent-card').filter({hasText:'Saved cover'}).locator('img').waitFor();
  }finally{await cold.close();}

});


test('browser layout retries the failed page and reuses prepared artwork', {timeout:15000}, async t=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  t.after(()=>browser.close());
  const page=await browser.newPage();
  const png=await sharp({create:{width:200,height:100,channels:3,background:'#53858b'}}).png().toBuffer();
  await page.route('https://workbench.test/**',async route=>{
    const file=new URL(route.request().url()).pathname.slice(1);
    if(!file)return route.fulfill({contentType:'text/html',body:'<!doctype html>'});
    if(file==='river.png')return route.fulfill({contentType:'image/png',body:png});
    if(file==='locale-runtime.js')return route.fulfill({contentType:'text/javascript',
      body:'export const studioText=value=>value,studioLanguage=()=>"en",setStudioLanguage=()=>{};'});
    if(['photo-fit.js','restyle-guide.js','page-queue.js','outline-layout.js','browser-workflow.js','browser-models.js','browser-i18n.js','artwork-plan.js','creation-direction.js'].includes(file)){
      return route.fulfill({contentType:'text/javascript',body:await readFile(new URL('../cloud/'+file,import.meta.url),'utf8')});
    }
    return route.fulfill({status:404});
  });
  await page.goto('https://workbench.test/');
  const resumed=await page.evaluate(async()=>{
    const {browserWorkflow}=await import('/browser-workflow.js');
    const {artworkKey}=await import('/artwork-plan.js');
    const creation={prompt:'Draw three original illustrations for a trip.'};
    const outline={method:'ai',draft:{slides:['One','Two','Three'].map(title=>({title,body:'Text'}))},
      pages:['Owl','Eel','Fox'].map(prompt=>({artwork:{mode:'generate',prompt},expression:'illustration'}))};
    outline.artworkKey=await artworkKey(outline,creation,[]);
    const input={job:{type:'outline-render'},creation,outline,dimensions:{width:1080,height:1440},files:[]};
    const settings={id:'openai',vision:false},signal=new AbortController().signal;
    const calls=[],saved=[],photos=[];
    let batches=0,fail=true,checkpoint;
    const options={
      modelRequest:async(_,prompt)=>{
        const number=Number(prompt.match(/Design just page (\d+)/)?.[1]);
        calls.push(number);
        if(number===2&&fail)throw Error('Terminal timed out');
        return {canvases:[{objects:[{id:'page'+number,type:'Textbox',text:'Page '+number}]}],
          artworkBox:{left:0,top:250,width:200,height:150}};
      },
      generateArt:async prompts=>{
        batches++;
        return prompts.map((_,i)=>({width:200,height:100,assetRef:{kind:'source',sourceId:String(i+1).repeat(64),imageIndex:0}}));
      },
      photoUrl:async ref=>{photos.push(ref.sourceId[0]);return '/river.png';},
      savePage:async ({page,canvas,preparation,useEditorialLayout})=>{
        saved.push(page);
        if(preparation)checkpoint={...preparation,canvases:[]};
        checkpoint.canvases.push(canvas);
        checkpoint.useEditorialLayout=useEditorialLayout;
      },
    };
    let error;
    try{await browserWorkflow(input,settings,signal,options);}catch(failure){error=failure.message;}
    const first=checkpoint.canvases[0].objects.find(o=>o.type==='Image').id;
    fail=false;
    const result=await browserWorkflow({...input,canvasCheckpoint:structuredClone(checkpoint)},settings,signal,options);
    return {error,calls,saved,batches,photos:photos.sort(),reusedFirst:result.canvases[0].objects.find(o=>o.type==='Image').id===first,
      sourceIds:result.artworkSourceIds.map(id=>id[0])};
  });
  assert.deepEqual(resumed,{error:'Terminal timed out',calls:[1,2,2,3],saved:[0,1,2],batches:1,photos:['2','3'],
    reusedFirst:true,sourceIds:['1','2','3']});
});
