import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const source=(await readFile('cloud/dictation.js','utf8')).replace(/^import .*\n/,'').replace('export function dictation','function dictation');
function setup({availability='available',policy=true,legacy=false,service=false,probeError=false}={}){
  const calls=[];let recognizer;
  class Recognition{
    constructor(){if(!legacy)this.processLocally=false;recognizer=this;}
    start(){calls.push('start');this.onstart();}
    stop(){calls.push('stop');this.onend();}
    abort(){calls.push('abort');this.onerror({error:'aborted'});this.onend();}
    static async available(options){calls.push(options);if(probeError)throw Error('blocked');return availability;}
  }
  const context=vm.createContext({t:key=>key,crypto,window:{SpeechRecognition:Recognition,addEventListener(){}},document:{documentElement:{lang:'zh'},featurePolicy:{allowsFeature:()=>policy}}});
  const action=vm.runInContext(source+';dictation',context)({browserService:service});
  return {action,calls,recognizer:()=>recognizer};
}
test('connected dictation checks local packs, normalizes Chinese and never opts into remote recognition',async()=>{
  const {action,calls,recognizer}=setup();const {id}=await action('voice_start');
  assert.deepEqual(JSON.parse(JSON.stringify(calls)),[{langs:['zh-CN'],processLocally:true},'start']);
  assert.equal(recognizer().processLocally,true);
  recognizer().onresult({results:[[{transcript:'Voice test'}]]});
  await action('voice_stop',id);
  assert.equal((await action('voice_status',id)).text,'Voice test');
  assert.equal((await action('voice_status',id)).status,'completed');
});
test('missing local packs or policy never produce a fake listening session',async()=>{
  for(const availability of ['downloadable','downloading','unavailable']){
    const {action,calls}=setup({availability});
    await assert.rejects(action('voice_start'),error=>error.code==='local-speech-'+availability);
    assert.ok(!calls.includes('start'));
  }
  const blocked=setup({policy:false});
  await assert.rejects(blocked.action('voice_start'),error=>error.code==='microphone-policy-blocked');
  assert.deepEqual(blocked.calls,[]);
  const forbidden=setup({probeError:true});
  await assert.rejects(forbidden.action('voice_start'),error=>error.code==='local-service-unavailable');
  assert.ok(!forbidden.calls.includes('start'));
});
test('embedded errors retain a useful cause and do not overwrite cancellation',async()=>{
  for(const code of ['service-not-allowed','language-not-supported','not-allowed','audio-capture']){
    const {action,recognizer}=setup();const {id}=await action('voice_start');
    recognizer().onerror({error:code});recognizer().onend();
    const state=await action('voice_status',id);
    assert.equal(state.status,'failed');assert.equal(state.code,code);assert.notEqual(state.message,'Dictation did not complete');
  }
  const {action}=setup();const {id}=await action('voice_start');
  assert.equal((await action('voice_cancel',id)).status,'cancelled');
});
test('browser service remains available without requiring a local-only API',async()=>{
  const {action,calls,recognizer}=setup({legacy:true,service:true});
  await action('voice_start');assert.deepEqual(calls,['start']);assert.equal('processLocally' in recognizer(),false);
  const local=setup({legacy:true});await assert.rejects(local.action('voice_start'),error=>error.code==='speech-api-unavailable');
});
