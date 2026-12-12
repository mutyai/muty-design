import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {once} from 'node:events';
import {mkdtemp,readFile,readdir,copyFile,cp,mkdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

test('authorize once, discover installed terminals, route prompts and revoke persistent access', {timeout:120000}, async () => {
  const dir=await mkdtemp(path.join(tmpdir(),'muty-cli-test-'));
  const windows=process.platform==='win32';
  const suffix=windows?'.exe':'';
  const connector=path.join(dir,'muty-connector'+suffix);
  const connectorSource=path.join(dir,'native','codex');
  const compile=promisify(execFile);
  const source=fileURLToPath(new URL('../native/codex/',import.meta.url));
  const port=process.env.MUTY_CONNECTOR_TEST_PORT||49321;
  const local='http://127.0.0.1:'+port;
  let child;
  const stop=async()=>{if(child&&child.exitCode===null&&child.signalCode===null){const exited=once(child,'exit');child.kill();await exited;}};
  try{
    await mkdir(connectorSource,{recursive:true});await mkdir(path.join(dir,'bin'));await mkdir(path.join(dir,'home'));
    await cp(fileURLToPath(new URL('../web/locales/connector/',import.meta.url)),path.join(dir,'web','locales','connector'),{recursive:true});
    for(const file of await readdir(source)){
      if(!file.endsWith('.go')&&!['go.mod','go.sum','VERSION'].includes(file))continue;
      const text=(await readFile(path.join(source,file),'utf8'))
        .replace('127.0.0.1:49321','127.0.0.1:'+port)
        .replace('const terminalGenerationTimeout = 5 * time.Minute','const terminalGenerationTimeout = 2 * time.Second');
      await writeFile(path.join(connectorSource,file),text);
    }
    const fixture=path.join(dir,'fixture.go');
    await writeFile(fixture,`package main
import ("encoding/json"; "fmt"; "io"; "os"; "path/filepath"; "strings"; "time")
func emit(v any){b,_:=json.Marshal(v);fmt.Println(string(b))}
func main(){
 for _,arg:=range os.Args[1:] {if arg=="--help" {fmt.Println("Cursor --sandbox --output-format --format --core-tools --strict-mcp-config --no-tools --approval-policy");return};if arg=="--version"{fmt.Println("fixture 1.0");return}}
 data,_:=io.ReadAll(os.Stdin);name:=strings.TrimSuffix(filepath.Base(os.Args[0]),".exe");text:=string(data)
 if strings.Contains(strings.Join(os.Args," "),"--allow-all")||strings.Contains(strings.Join(os.Args," "),"--yolo"){os.Exit(8)}
 switch name {
 case "codex":for i,arg:=range os.Args {if arg=="-o" {if os.WriteFile(os.Args[i+1],data,0600)!=nil{os.Exit(1)};return}}
 case "qwen":emit([]any{map[string]any{"type":"system"},map[string]any{"type":"result","result":text,"is_error":false}})
 case "gemini":emit(map[string]any{"response":text})
 case "pi":fmt.Print(text)
 case "dsh":
  switch text {
  case "fixture: timeout":time.Sleep(10*time.Second)
  case "fixture: missing credential":fmt.Fprintln(os.Stderr,"MISSING_CREDENTIAL: fixture details");os.Exit(1)
  case "fixture: other error":fmt.Fprintln(os.Stderr,"fixture details");os.Exit(1)
  }
  fmt.Print(text)
 case "cursor-agent","claude","codebuddy":emit(map[string]any{"type":"result","result":text,"is_error":false})
 case "opencode":emit(map[string]any{"type":"text","part":map[string]any{"text":text}});emit(map[string]any{"type":"step_finish"})
 case "copilot":emit(map[string]any{"type":"assistant.message","data":map[string]any{"content":text}});emit(map[string]any{"type":"result","exitCode":0})
 case "droid":emit(map[string]any{"type":"init"});emit(map[string]any{"type":"completion","finalText":text})
 default:os.Exit(1)
 }
}
`);
    const go=process.env.MUTY_GO_BINARY||'go';
    await compile(go,['build','-o',path.join(dir,'fixture'+suffix),fixture]);
    await compile(go,['build','-o',connector,'.'],{cwd:connectorSource});
    for(const name of ['codex','claude','gemini','cursor-agent','opencode','qwen','copilot','droid','pi','dsh','codebuddy'])await copyFile(path.join(dir,'fixture'+suffix),path.join(dir,'bin',name+suffix));
    const env={...process.env,HOME:path.join(dir,'home'),USERPROFILE:path.join(dir,'home'),XDG_CONFIG_HOME:path.join(dir,'home'),APPDATA:path.join(dir,'home')};
    const pathKey=Object.keys(env).find(key=>key.toUpperCase()==='PATH')||'PATH';env[pathKey]=path.join(dir,'bin');
    if(process.platform==='darwin'){
      env.SHELL='/bin/zsh';
      env.ZDOTDIR=env.HOME;
      env.MUTY_FIXTURE_BIN=env[pathKey];
      await writeFile(path.join(env.HOME,'.zshrc'),'export PATH="$MUTY_FIXTURE_BIN"\n');
    }
    const start=async()=>{
      child=spawn(connector,['--no-browser'],{env,stdio:['ignore','pipe','inherit']});
      await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('Connector exited');})]);
    };
    await start();
    const origin='https://design.example.invalid';
    if(process.env.MUTY_CONNECTOR_BROWSER_TEST==='1'){
      const {chromium}=await import('playwright');
      const browser=await chromium.launch({channel:process.env.MUTY_CHROME_CHANNEL||'chrome',headless:true,args:['--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebRTC']});
      try{
        const context=await browser.newContext();
        await context.route(origin+'/**',async route=>{
          const name=new URL(route.request().url()).pathname.split('/').pop();
          if(!name)return route.fulfill({contentType:'text/html',body:`<html lang="zh-CN"><button id="connect">Connect</button><script type="module">import {authorizeLocalConnection} from './browser-models.js';document.querySelector('button').onclick=()=>{window.result=authorizeLocalConnection().then(profile=>{window.connected=profile;}).catch(error=>{window.failure=error.message;});};</script>`});
          if(name==='locale-runtime.js')return route.fulfill({contentType:'text/javascript',body:'export const studioText=k=>k,studioLanguage=()=>"zh-CN",setStudioLanguage=()=>{};'});
          if(['browser-models.js','browser-i18n.js'].includes(name))return route.fulfill({contentType:'text/javascript',body:(await readFile(new URL('../cloud/'+name,import.meta.url),'utf8')).replaceAll('http://127.0.0.1:49321',local)});
          return route.fulfill({status:404,body:''});
        });
        const page=await context.newPage();await page.goto(origin+'/design/');
        const popupPromise=page.waitForEvent('popup');await page.locator('#connect').click();const popup=await popupPromise;
        await popup.waitForURL(url=>url.pathname==='/authorize',{waitUntil:'domcontentloaded'});
        assert.equal(await popup.locator('html').getAttribute('lang'),'zh');
        assert.equal(await popup.locator('h1').textContent(),'\u8fde\u63a5\u672c\u673a AI');
        assert.equal(await popup.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--light-accent').trim()),'#d32b59');
        if(process.env.MUTY_CONNECTOR_SCREENSHOT_DIR)await popup.screenshot({animations:'disabled',path:path.join(process.env.MUTY_CONNECTOR_SCREENSHOT_DIR,'muty-authorization-light.png')});
        const appearance=await context.newPage();
        await appearance.goto(local+'/authorize?state='+('c'.repeat(64))+'&origin='+encodeURIComponent(origin)+'&lang=en&theme=dark&accent=teal');
        assert.equal(await appearance.locator('h1').textContent(),'Connect your local AI');
        assert.equal(await appearance.locator('html').getAttribute('data-theme'),'dark');
        assert.equal(await appearance.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()),'#8ad9cb');
        await appearance.setViewportSize({width:520,height:680});
        if(process.env.MUTY_CONNECTOR_SCREENSHOT_DIR)await appearance.screenshot({animations:'disabled',path:path.join(process.env.MUTY_CONNECTOR_SCREENSHOT_DIR,'muty-authorization-dark.png')});
        const invalid=await appearance.goto(local+'/authorize?lang=zh');assert.equal(invalid.status(),400);
        assert.equal(await appearance.locator('h1').textContent(),'\u8fde\u63a5\u5c1a\u672a\u5b8c\u6210');
        assert.equal(await appearance.locator('[data-return]').count(),1);
        if(process.env.MUTY_CONNECTOR_SCREENSHOT_DIR)await appearance.screenshot({animations:'disabled',path:path.join(process.env.MUTY_CONNECTOR_SCREENSHOT_DIR,'muty-authorization-error.png')});
        await appearance.close();
        const submitted=popup.waitForResponse(r=>r.url().includes('/authorize')&&r.request().method()==='POST');
        await popup.locator('form button[type=submit]').click();const response=await submitted;
        assert.equal(response.status(),200,'real browser consent failed; Origin='+response.request().headers().origin);
        assert.equal(response.request().headers().origin,local);
        await page.waitForFunction(()=>window.connected||window.failure,{},{timeout:20000});
        assert.equal(await page.evaluate(()=>window.failure),undefined);
        assert.equal(await page.evaluate(()=>window.connected.models.length),11);
        await page.evaluate(async()=>{(await import('./browser-models.js')).removeProvider('localcodex');});
      }finally{await browser.close();}
    }

    const request=(route,site,key,body={})=>fetch(local+'/'+route,{method:'POST',headers:{Origin:site,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body)});
    assert.equal((await request('connect',origin,'invalid')).status,403);
    const preview=await request('discover',origin,'');
    assert.equal(preview.status,200);
    const {terminals}=await preview.json();
    assert.equal(terminals.length,11,JSON.stringify(terminals));
    assert.deepEqual(Object.keys(terminals[0]),['id','name']);
    assert.equal((await request('discover','https://evil.example','')).status,403);

    const state='a'.repeat(64);
    assert.equal((await fetch(local+'/authorize?state='+state+'&origin=https://evil.example')).status,400);
    const html=await (await fetch(local+'/authorize?state='+state+'&origin='+encodeURIComponent(origin))).text();
    const csrf=html.match(/name="approval" value="([a-f0-9]{64})"/)[1];
    assert.equal((await request('connect',origin,csrf)).status,403);
    const approve=()=>fetch(local+'/authorize',{method:'POST',headers:{Origin:local,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({approval:csrf})});
    const result=await approve();assert.equal(result.status,200);
    const responseHTML=await result.text();
    const code=responseHTML.match(/token:\s*"([a-f0-9]{64})"/)[1];
    assert.match(responseHTML,/postMessage/);assert.match(responseHTML,new RegExp(state));
    assert.equal((await approve()).status,403);
    assert.equal((await request('connect','https://unrelated.example',code)).status,403);
    assert.equal((await request('connect','https://legacy-origin.invalid',code)).status,403);
    const catalogue=await(await request('connect',origin,code)).json();
    assert.equal(catalogue.version,2);assert.equal(catalogue.terminals.length,11,JSON.stringify(catalogue.terminals));
    assert.equal(catalogue.terminals.filter(t=>t.imageGeneration).length,1);
    const prompt='\u65c5\u884c\u4e2d\u6587\nQuotes " & $HOME `hello`';
    for(const terminal of catalogue.terminals){
      for(const route of (terminal.search?['generate','search']:['generate'])){
        const response=await request(route,origin,code,{terminal:terminal.id,prompt,images:[]});
        assert.equal(response.status,200,terminal.id+' '+route);
        assert.deepEqual(await response.json(),{text:prompt},terminal.id+' '+route);
      }
    }
    assert.equal((await request('generate',origin,code,{terminal:'unknown',prompt,images:[]})).status,400);
    for(const [prompt,status,error] of [
      ['fixture: timeout',504,'terminal_timeout'],
      ['fixture: missing credential',502,'terminal_credential_missing'],
      ['fixture: other error',502,'terminal_generation_failed'],
    ]){
      const response=await request('generate',origin,code,{terminal:'dsh',prompt,images:[]});
      assert.equal(response.status,status,prompt);
      const result=await response.json();
      assert.equal(result.error,error,prompt);
      assert.doesNotMatch(JSON.stringify(result),/fixture details/);
    }
    await stop();await start();
    assert.equal((await request('connect',origin,code)).status,200);
    assert.equal((await request('disconnect',origin,code)).status,200);
    assert.equal((await request('connect',origin,code)).status,403);
    await stop();await start();assert.equal((await request('connect',origin,code)).status,403);
  }finally{await stop();await rm(dir,{recursive:true,force:true});}
});
