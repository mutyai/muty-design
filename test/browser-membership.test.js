import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {uiLocalizationScript} from './ui-localization-fixture.js';

test('member selects platform AI, sees monthly credits, and own providers never use it as an image fallback',async t=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  t.after(()=>browser.close());
  const page=await browser.newPage();
  const origin='https://membership.example';
  await page.route(origin+'/**',async route=>{
    const file=new URL(route.request().url()).pathname.slice(1);
    if(file==='muty-logo.png')return route.fulfill({path:'web/muty-logo.png'});
    if(!file)return route.fulfill({contentType:'text/html',body:'<html lang="zh-CN"><main></main></html>'});
    if(file==='locale-runtime.js')return route.fulfill({contentType:'text/javascript',
      body:uiLocalizationScript+'\nexport {studioText,studioLanguage,setStudioLanguage};'});
    if(!['provider-settings.js','browser-models.js','browser-i18n.js','membership-page.js'].includes(file))return route.fulfill({status:404});
    return route.fulfill({contentType:'text/javascript',body:await readFile('cloud/'+file,'utf8')});
  });
  await page.goto(origin+'/?view=membership');
  await page.evaluate(async()=>{
    const member={plan:'creator',remaining:9857};
    window.mutyMembership={signedIn:()=>true,accountId:()=>'user1',url:'/?view=membership',
      hostedAIEnabled:true,billingEnabled:true,priceLabel:()=>undefined,
      current:()=>member,summary:async()=>member};
    const {browserModelOptions,modelSettings}=await import('./browser-models.js');
    if(browserModelOptions().options[0]?.model.name!=='Muty AI'||modelSettings())throw Error('Paid model must be selectable and opt-in.');
    const {mountProviderSettings}=await import('./provider-settings.js');
    mountProviderSettings(document.querySelector('main'));
  });
  await page.locator('[data-provider-list] button').filter({hasText:'Muty AI'}).click();
  assert.equal(await page.locator('.membership-card').count(),0);
  await page.getByRole('button',{name:'\u4f7f\u7528 Muty AI'}).click();
  const result=await page.evaluate(async()=>{
    const models=await import('./browser-models.js');
    return [models.modelSettings().model,models.artworkCapabilities({id:'custom'}).generate];
  });
  assert.deepEqual(result,['muty-ai',false]);
  await page.getByText('AI \u914d\u56fe',{exact:true}).waitFor();
  const locked=await page.evaluate(async()=>{
    window.mutyMembership.current=()=>({plan:'free'});
    const models=await import('./browser-models.js');
    return !models.modelSettings()&&!models.browserModelOptions().options.some(item=>item.profile.id==='muty');
  });
  assert.ok(locked);
  await page.evaluate(async()=>{
    const {mountMembership}=await import('./membership-page.js');
    const service={...window.mutyMembership,summary:async()=>({plan:'creator',remaining:9857,credits:10000,used_bytes:1000000})};
    mountMembership(document.body,service,{home:'/'});
  });
  await page.getByRole('button',{name:'\u5f53\u524d\u65b9\u6848',exact:true}).waitFor();
  assert.equal(await page.locator('.membership-card').count(),3);
  assert.deepEqual(await page.locator('.membership-card h2').allTextContents(),['Free','Plus','Pro']);
  assert.match(await page.locator('[data-plan=free]').textContent(),/\u6700\u591a\u4fdd\u5b58 100 \u4e2a\u4f5c\u54c1/);
  assert.match(await page.locator('[data-plan=free]').textContent(),/PowerPoint/);
  assert.match(await page.locator('[data-plan=creator]').textContent(),/\u91cd\u65b0\u6392\u7248/);
  assert.match(await page.locator('[data-plan=ai]').textContent(),/\u591a\u6e20\u9053\u7248\u672c/);
  assert.match(await page.locator('[data-plan=ai]').textContent(),/50,000/);
  assert.match(await page.locator('[data-plan=creator]').textContent(),/10,000/);
  assert.equal(await page.getByText('\u6b21\u6807\u51c6\u8bf7\u6c42',{exact:false}).count(),0);
  assert.equal(await page.locator('.membership-overview').count(),0);
  assert.ok(await page.getByRole('button',{name:'\u5f53\u524d\u65b9\u6848',exact:true}).isDisabled());
  let selectedRequests=0,unselectedRequests=0;
  await page.route('https://selected.example/**',route=>{
    selectedRequests++;
    return route.fulfill({json:{choices:[{message:{content:JSON.stringify({ok:true})}}]},headers:{'access-control-allow-origin':'*'}});
  });
  await page.route('https://unused.example/**',route=>{
    unselectedRequests++;
    return route.fulfill({json:{error:'Unselected provider must not be called'},headers:{'access-control-allow-origin':'*'}});
  });
  const channels=await page.evaluate(async()=>{
    const models=await import('./browser-models.js');
    const profile={...models.providerProfile('openai'),base:'https://unused.example/v1',models:[{id:'other-model',enabled:true}]};
    models.storeProvider(profile,'unused-test-key');
    const results=[];
    for(const host of [false,true]){
      window.mutyRemote=host?{sendToHost:async()=>true}:{};
      const settings={id:'custom',protocol:'openai',base:'https://selected.example/v1',key:'selected-test-key',model:'text'};
      const capabilities=models.artworkCapabilities(settings);
      const photos=await models.searchArtwork(settings,[{page:0,query:'test image'}]);
      let imageRejected=false;try{await models.generateArtworkImage(settings,'test image');}catch{imageRejected=true;}
      const result=await models.requestModel(settings,'Reply with JSON',{web:true});
      results.push({capabilities,photos,imageRejected,result});
    }
    models.removeProvider('openai');delete window.mutyRemote;
    return results;
  });
  assert.deepEqual(channels[0],channels[1]);
  assert.deepEqual(channels[0],{capabilities:{search:false,generate:false},photos:[],imageRejected:true,result:{ok:true}});
  assert.equal(selectedRequests,2);
  assert.equal(unselectedRequests,0);
  if(process.env.MUTY_MEMBERSHIP_SCREENSHOT){
    await page.addStyleTag({content:await readFile('web/style.css','utf8')});
    await page.screenshot({path:'/tmp/muty-membership-desktop.png',fullPage:true});
    await page.setViewportSize({width:390,height:840});
    await page.screenshot({path:'/tmp/muty-membership-mobile.png',fullPage:true});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
});
