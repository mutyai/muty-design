import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const source=await readFile('cloud/embed.js','utf8');
const bridge=source.slice(source.indexOf('async function remote('),source.indexOf('function element('));
test('embedded bridge preserves error status and propagates cancellation with a generation-length timeout',async()=>{
  let options;
  const app={async callServerTool(_request,requestOptions){options=requestOptions;return {isError:true,content:[{type:'text',text:'Missing work'}],_meta:{status:404}};}};
  const remote=vm.runInNewContext(bridge+';remote',{app,t:key=>key,connection:{}});
  await assert.rejects(remote('studio',{action:'get'}),error=>error.status===404&&error.message==='Missing work');
  assert.equal(options.timeout,180000);
  app.callServerTool=(_request,requestOptions)=>new Promise((_resolve,reject)=>{
    options=requestOptions;
    requestOptions.signal.addEventListener('abort',()=>reject(requestOptions.signal.reason),{once:true});
  });
  const cancelled=new AbortController();
  const pending=remote('platform_generate',{prompt:'test'},cancelled.signal);
  const rejected=assert.rejects(pending,error=>error.name==='AbortError');
  cancelled.abort();await rejected;
  assert.equal(options.signal,cancelled.signal);
});

test('website workspace forwards cancellation through signed-in and guest transports', async () => {
  const source = await readFile('cloud/guest.js', 'utf8');
  const guestWorkspace = vm.runInNewContext(source.replace(/^import .*\n/, '').replace('export function', 'function') + ';guestWorkspace');
  for (const signedIn of [true, false]) {
    const controller = new AbortController();
    const started = Promise.withResolvers();
    const workspace = guestWorkspace(async (_action, _payload, publicOnly, signal) => {
      started.resolve();
      assert.equal(publicOnly, !signedIn);
      assert.equal(signal, controller.signal);
      return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    }, {user: () => signedIn, require: async () => true});
    const pending = workspace.request(signedIn ? 'workflow_read' : 'assets', {}, controller.signal);
    await started.promise;
    controller.abort();
    await assert.rejects(pending, error => error.name === 'AbortError');
  }
});
