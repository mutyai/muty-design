import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
const root=await fs.mkdtemp(path.join(os.tmpdir(),'muty-runner-'));
const {runCodexJson}=await import('../server/codex-runner.js');
after(()=>fs.rm(root,{recursive:true,force:true}));
test('completed turn plus valid output skips CLI shutdown wait, and saves timing evidence',async()=>{
 const executable=path.join(root,'fake-codex');await fs.writeFile(executable,`#!/usr/bin/env node
const fs=require('node:fs');const p=process.argv[process.argv.indexOf('--output-last-message')+1];fs.writeFileSync(p,JSON.stringify({ok:true}));console.log(JSON.stringify({type:'turn.completed',usage:{output_tokens:3}}));setTimeout(()=>{},30000);
`);await fs.chmod(executable,0o755);const old=process.env.CODEX_BIN;process.env.CODEX_BIN=executable;
 try{const started=Date.now(),runDir=path.join(root,'run');await fs.mkdir(runDir);await fs.writeFile(path.join(runDir,'result.json'),'stale');assert.deepEqual(await runCodexJson({prompt:'output',schema:{type:'object'},runDir,reasoningEffort:'low'}),{ok:true});assert.ok(Date.now()-started<3000);const metrics=JSON.parse(await fs.readFile(path.join(runDir,'metrics.json')));assert.equal(metrics.status,'completed');assert.equal(metrics.completedOutput,true);assert.equal(metrics.reasoningEffort,'low');assert.equal(metrics.events[0].type,'turn.completed');}finally{if(old===undefined)delete process.env.CODEX_BIN;else process.env.CODEX_BIN=old;}
});
test('valid final structured event is usable before the CLI writes its output file',async()=>{
 const executable=path.join(root,'event-codex');await fs.writeFile(executable,`#!/usr/bin/env node
console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'{"ok":"event"}'}}));console.log(JSON.stringify({type:'turn.completed'}));setTimeout(()=>{},30000);
`);await fs.chmod(executable,0o755);const old=process.env.CODEX_BIN;process.env.CODEX_BIN=executable;
 try{const started=Date.now(),runDir=path.join(root,'event-run');assert.deepEqual(await runCodexJson({prompt:'output',schema:{type:'object'},runDir}),{ok:'event'});assert.ok(Date.now()-started<3000);assert.deepEqual(JSON.parse(await fs.readFile(path.join(runDir,'result.json'))),{ok:'event'});}finally{if(old===undefined)delete process.env.CODEX_BIN;else process.env.CODEX_BIN=old;}
});
test('generic tasks preserve configured reasoning; fast stages explicitly opt into low effort',async()=>{
 const executable=path.join(root,'args-codex');await fs.writeFile(executable,`#!/usr/bin/env node
const fs=require('node:fs');const p=process.argv[process.argv.indexOf('--output-last-message')+1];fs.writeFileSync(p,JSON.stringify({args:process.argv.slice(2)}));
`);await fs.chmod(executable,0o755);const old=process.env.CODEX_BIN;process.env.CODEX_BIN=executable;
 try{
  const inherited=await runCodexJson({prompt:'output',schema:{type:'object'},runDir:path.join(root,'inherited')});assert.ok(!inherited.args.some(a=>a.startsWith('model_reasoning_effort=')));
  const fast=await runCodexJson({prompt:'output',schema:{type:'object'},runDir:path.join(root,'explicit-fast'),reasoningEffort:'low'});assert.ok(fast.args.includes('model_reasoning_effort="low"'));
 }finally{if(old===undefined)delete process.env.CODEX_BIN;else process.env.CODEX_BIN=old;}
});

test('ChatGPT model rejection retries once with only a model override and keeps task options',async()=>{
 const executable=path.join(root,'model-codex');
 await fs.writeFile(executable,`#!/usr/bin/env node
const fs=require('node:fs');
const args=process.argv.slice(2),out=args[args.indexOf('--output-last-message')+1];
fs.appendFileSync('attempts',JSON.stringify(args)+'\\n');
if(args.includes('--model')&&!out.includes('twice')){
 fs.writeFileSync(out,'{"ok":true}');
}else{
 const message=out.includes('auth')?'Authentication failed':JSON.stringify({error:{code:'model_not_found',message:"The 'test' model is not supported when using Codex with a ChatGPT account."}});
 console.log(JSON.stringify({type:'error',message}));
 console.log(JSON.stringify({type:'turn.failed',error:{message}}));
 process.exitCode=1;
}
`,{mode:0o755});
 const old=process.env.CODEX_BIN;
 process.env.CODEX_BIN=executable;
 try{
  for(const name of ['recover','twice','auth']){
   const runDir=path.join(root,name);
   const result=runCodexJson({prompt:'design',schema:{type:'object'},runDir,reasoningEffort:'low'});
   if(name==='recover')assert.deepEqual(await result,{ok:true});
   else await assert.rejects(result,name==='auth'?/Authentication failed/:/^Error: codex_model_unavailable$/);
   const attempts=(await fs.readFile(path.join(runDir,'attempts'),'utf8')).trim().split('\n').map(JSON.parse);
   assert.equal(attempts.length,name==='auth'?1:2);
   if(attempts.length===2)assert.deepEqual(attempts[1],['exec','--model',process.env.MUTY_CODEX_FALLBACK_MODEL?.trim()||'gpt-6.1-terra',...attempts[0].slice(1)]);
  }
 }finally{if(old===undefined)delete process.env.CODEX_BIN;else process.env.CODEX_BIN=old;}
});

test('reuse a compatible model across pages only within one task', async () => {
 const {withCodexModelFallback}=await import('../server/codex-runner.js');
 const seen=[];
 const args=['exec','--sandbox','read-only','-'];
 const call=signal=>withCodexModelFallback(args,signal,1000,async command=>{
  seen.push(command);
  if(!command.includes('--model'))throw Object.assign(Error('unsupported'),{modelRejected:true});
  return 'ok';
 });
 const first=new AbortController();
 assert.equal(await call(first.signal),'ok');
 assert.equal(await call(first.signal),'ok');
 assert.equal(await call(new AbortController().signal),'ok');
 assert.deepEqual(seen,[args,seen[1],seen[1],args,seen[1]]);
 assert.equal(seen[1][1],'--model');
 assert.deepEqual(seen[1].slice(3),args.slice(1));
 first.abort();
 await assert.rejects(call(first.signal),{name:'AbortError'});
 assert.equal(seen.length,5);
});
