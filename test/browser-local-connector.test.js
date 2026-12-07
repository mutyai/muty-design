import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';

test('browser approves without a code, selects terminals and reconnects after reload', {timeout:45000},async t=>{
 const token='b'.repeat(64),origin='https://design.example.invalid';
 const catalogue=['codex','claude','gemini','cursor','opencode','qwen','copilot','droid'].map(id=>({id,name:id,version:'1.0',search:true,imageInput:id==='codex',imageGeneration:id==='codex'}));
 let online=false, legacy=false, noTerminals=false, approved=false,connections=0,lastTerminal,offlineRequests=0;
 let codexOnly=false,codexSignedIn=false,loginRequests=0;
 const server=createServer(async(req,res)=>{
  if(!online){offlineRequests++;req.socket.destroy();return;}
  res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type');res.setHeader('Access-Control-Allow-Private-Network','true');res.setHeader('Access-Control-Allow-Methods','POST');
  if(req.method==='OPTIONS')return res.writeHead(204).end();
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/authorize'){
   res.setHeader('Content-Type','text/html');
   return res.end(`<button onclick='window.opener.postMessage({type:"muty-connector-authorized",state:${JSON.stringify(url.searchParams.get('state'))},token:${JSON.stringify(token)}},${JSON.stringify(origin)});window.close()'>Allow</button>`);
  }
  if(url.pathname==='/discover'){
   if(legacy)return res.writeHead(403).end();
   const terminals=(codexOnly?catalogue.slice(0,1):catalogue).map(({id,name})=>({id,name}));
   return res.end(JSON.stringify({codexStatus:noTerminals?'missing':'available',terminals:noTerminals?[]:terminals}));
  }
  if(req.headers.authorization!=='Bearer '+token)return res.writeHead(403).end();
  if(url.pathname==='/connect'){
   approved=true;connections++;
   const terminals=codexOnly?[{...catalogue[0],login:codexSignedIn?'ready':'required'}]:catalogue;
   return res.end(JSON.stringify({version:2,codexStatus:'available',terminals}));
  }
  if(url.pathname==='/codex-login'){loginRequests++;return res.end(JSON.stringify({started:true}));}
  if(url.pathname==='/disconnect'){approved=false;return res.end('{}');}
  const data=[];for await(const chunk of req)data.push(chunk);
  lastTerminal=JSON.parse(Buffer.concat(data)).terminal;
  return res.end(JSON.stringify({text:'{"complete":true}'}));
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
 const base='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebRTC']});t.after(()=>browser.close());
 const context=await browser.newContext();
 await context.addInitScript(()=>{
  Object.defineProperty(navigator,'userAgentData',{value:location.search.includes('no-cpu')?undefined:{
   platform:'macOS',mobile:false,getHighEntropyValues:async()=>({architecture:'arm',bitness:'64'}),
  }});
 });
 const locale={...JSON.parse(await readFile('web/locales/en.json','utf8')),...JSON.parse(await readFile('web/locales/account-en.json','utf8'))};
 await context.route(origin+'/**',async route=>{
  const file=new URL(route.request().url()).pathname.split('/').pop();
  let body,type='text/javascript';
  if(!file){type='text/html';body=`<!doctype html><html lang=en><link rel="stylesheet" href="./style.css"><main class="workspace-settings-page" style="grid-template-columns:minmax(0,1fr);width:100%"></main><script type=module>import {mountProviderSettings} from './provider-settings.js'; window.dispose=mountProviderSettings(document.querySelector('main'),{focusModel:true,onSave:ready=>{window.localSetupReady=ready}});window.loaded=true;</script>`;}
  else if(file.endsWith('.svg')){type='image/svg+xml';body=await readFile('cloud/provider-logos/'+file,'utf8');}
  else if(file==='style.css'){type='text/css';body=await readFile('web/style.css','utf8');}
  else if(file==='locale-runtime.js')body=`const d=${JSON.stringify(locale)};export const studioText=k=>d[k]||k,studioLanguage=()=>"en",setStudioLanguage=()=>{};`;
  else if(['browser-models.js','provider-settings.js','browser-i18n.js'].includes(file))body=(await readFile('cloud/'+file,'utf8')).replaceAll('http://127.0.0.1:49321',base);
  else return route.fulfill({status:404,body:''});
  return route.fulfill({contentType:type,body});
 });
 const page=await context.newPage();await page.goto(origin+'/design/');await page.waitForFunction(()=>window.loaded);
 assert.equal(await page.locator('[data-provider-select]').inputValue(),'localcodex');
 assert.ok(await page.locator('[data-local]').isVisible());
 const providers=await page.locator('[data-provider-select] option').evaluateAll(options=>options.map(option=>option.value));
 assert.equal(providers.indexOf('openrouter'),providers.indexOf('gemini')+1);
 assert.equal(await page.locator('[data-code]').count(),0);
 await assert.doesNotReject(async()=>{
  const deadline=Date.now()+5000;
  while(!offlineRequests&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,25));
  assert.ok(offlineRequests,'opening the page automatically checks for the connector');
 });
 assert.equal(await page.locator('.local-setup-modal[open]').count(),0);
 const connect=page.locator('button[type=submit]');
 assert.ok(await connect.isDisabled());
 await page.locator('[data-detect]').click();
 await page.locator('.local-setup-modal[open]').waitFor();
 if(process.env.MUTY_SETTINGS_SCREENSHOT)await page.screenshot({path:'/tmp/muty-local-offline.png',fullPage:true});
 assert.equal(context.pages().length,1);
 assert.match(await page.locator('[data-local-modal-download]').getAttribute('href'),/macOS-arm64\.pkg$/);
 await page.locator('[data-local-modal-close]').click();
 assert.ok(await page.locator('[data-install-guide]').isHidden());
 if(process.env.MUTY_SETTINGS_SCREENSHOT)await page.screenshot({path:'/tmp/muty-local-first-run.png',fullPage:true});
 online=true;legacy=true;
 await page.locator('[data-detect]').click();
 await page.getByText('Download and install the latest connector, then return here to choose a terminal.',{exact:true}).waitFor();
 assert.ok(await connect.isDisabled());
 legacy=false;noTerminals=true;
 await page.locator('[data-detect]').click();
 await page.getByText('No supported command-line tools detected yet. Choose the AI you want to use.',{exact:true}).waitFor();
 assert.match(await page.locator('[data-install-link]').getAttribute('href'),/developers\.openai\.com\/codex\/cli/);
 assert.ok(await connect.isDisabled());
 assert.equal(await page.locator('[data-install-choice] option').count(),11);
 await page.locator('[data-install-choice]').selectOption('dsh');
 assert.match(await page.locator('[data-install-link]').getAttribute('href'),/deepseek-ai\/deepseek-harness/);
 noTerminals=false;
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 const terminal=page.locator('.provider-local-terminal').filter({hasText:'claude'});
 await terminal.waitFor();
 assert.ok(await connect.isDisabled());
 assert.equal(await page.locator('.provider-local-terminal[aria-pressed="true"]').count(),0);
 await terminal.click();
 assert.ok(await connect.isEnabled());
 assert.equal(approved,false);
 assert.equal(await page.locator('.provider-local-terminal[aria-pressed="true"] strong').innerText(),'claude');
 await page.evaluate(()=>{document.documentElement.dataset.workspaceResolvedTheme='dark';document.documentElement.dataset.workspaceAccent='teal';});
 const popupFeatures=page.evaluate(()=>new Promise(resolve=>{
  const original=window.open;
  const expectedLeft=Math.round(window.screenX+(window.outerWidth-520)/2);
  const expectedTop=Math.round(window.screenY+(window.outerHeight-680)/2);
  window.open=function(url,target,features){
   window.open=original;
   resolve({features,expectedLeft,expectedTop});
   return original.call(this,url,target,features);
  };
 }));
 const popupPromise=page.waitForEvent('popup');await page.locator('button[type=submit]').click();const popup=await popupPromise;
 await popup.waitForURL(url=>url.pathname==='/authorize');
 const {features,expectedLeft,expectedTop}=await popupFeatures;
 assert.equal(features,`popup,width=520,height=680,left=${expectedLeft},top=${expectedTop}`);
 const params=new URL(popup.url()).searchParams;assert.equal(params.get('lang'),'en');assert.equal(params.get('theme'),'dark');assert.equal(params.get('accent'),'teal');
 await popup.getByText('Allow',{exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('.provider-settings.local-connected'));
 assert.equal(approved,true);
 assert.ok(await page.locator('.local-recommended').isHidden());
 assert.equal(await page.locator('.local-download-options[open]').count(),0);
 await page.locator('.local-download-options summary').click();
 assert.equal(await page.locator('.local-download-card:visible').count(),2);
 assert.equal(await page.locator('.local-download-versions a[download]').count(),4);
 if(process.env.MUTY_SETTINGS_SCREENSHOT){await page.setViewportSize({width:1280,height:1100});await page.evaluate(()=>document.querySelectorAll('.provider-local-terminal').forEach((b,i)=>{if(i>1)b.style.display='none';}));await page.screenshot({path:'/tmp/muty-local-settings.png',fullPage:true});await page.evaluate(()=>document.querySelectorAll('.provider-local-terminal').forEach(b=>b.style.display=''));}
 assert.equal(await page.locator('.provider-local-terminal[aria-pressed="true"] strong').innerText(),'claude');
 const result=await page.evaluate(async()=>{
  const m=await import('./browser-models.js');const settings=m.modelSettings();
  const value=await m.requestModel(settings,'hello',{json:true});return {terminal:settings.terminal,value};
 });
 assert.equal(result.terminal,'claude');assert.deepEqual(result.value,{complete:true});assert.equal(lastTerminal,'claude');
 const connectionCount=connections;
 online=false;
 await page.reload();await page.waitForFunction(()=>window.loaded);
 const unavailable=page.getByRole('heading',{name:'Couldn’t reach Muty Connector'});
 await unavailable.waitFor();
 assert.equal(await page.locator('.provider-local-terminal').count(),0);
 assert.ok(await connect.isDisabled());
 assert.ok(await page.locator('[data-remove]').isVisible());
 assert.equal(await page.locator('.local-setup-modal[open]').count(),0);
 await page.locator('[data-detect]').click();
 await page.locator('.local-setup-modal[open]').waitFor();
 await page.locator('[data-local-modal-close]').click();
 assert.ok(await unavailable.isVisible());
 online=true;
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await page.waitForFunction(()=>document.querySelectorAll('.provider-local-terminal').length===8);
 await page.waitForFunction(()=>document.querySelector('[data-status]').textContent.includes('Connection successful.'));
 assert.ok(connections>connectionCount);
 assert.ok(await connect.isEnabled());
 assert.equal(await page.evaluate(async()=>(await import('./browser-models.js')).modelSettings().terminal),'claude');
 await page.locator('[data-remove]').click();
 await new Promise(r=>setTimeout(r,50));assert.equal(approved,false);
 assert.equal(await page.evaluate(()=>localStorage.getItem('muty-design.local-connector')),null);
 await page.goto(origin+'/design/?no-cpu');
 await page.waitForFunction(()=>window.loaded);
 assert.equal(await page.locator('.local-recommended[hidden]').count(),1);

 await page.locator('.provider-local-terminal').filter({hasText:'claude'}).waitFor();
 assert.equal(await page.locator('.local-setup-modal[open]').count(),0);
 codexOnly=true;
 await page.reload();
 await page.waitForFunction(()=>window.loaded);
 await page.locator('.provider-local-terminal[aria-pressed="true"]').getByText('codex',{exact:true}).waitFor();
 const codexPopupPromise=page.waitForEvent('popup');
 await page.locator('button[type=submit]').click();
 const codexPopup=await codexPopupPromise;
 await codexPopup.getByText('Allow',{exact:true}).click();
 const signIn=page.getByRole('button',{name:'Sign in to Codex',exact:true});
 await signIn.waitFor();
 assert.equal(await page.evaluate(async()=>(await import('./browser-models.js')).modelSettings()),null);
 await signIn.click();
 await page.getByText('Finish signing in to Codex in your browser.',{exact:true}).waitFor();
 assert.equal(loginRequests,1);
 codexSignedIn=true;
 await page.locator('.provider-local-terminal').getByText('Signed in',{exact:true}).waitFor();
 assert.equal(await page.evaluate(async()=>(await import('./browser-models.js')).modelSettings().terminal),'codex');
 assert.equal(await page.evaluate(()=>window.localSetupReady),true);
});
