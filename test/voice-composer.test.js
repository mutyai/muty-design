import { chineseUI } from './ui-localization-fixture.js';
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import vm from 'node:vm';import {parseHTML} from 'linkedom';
const source=await fs.readFile('web/app.js','utf8');
test('听写显示波形和停止图标，结束后完整文字插入光标后，保留原文字',async()=>{
 const {document}=parseHTML('<html><body><textarea id="creation-idea"></textarea><button id="creation-voice"></button></body></html>');const input=document.querySelector('textarea'),host=document.querySelector('#creation-voice');input.value='前后';input.selectionStart=1;input.selectionEnd=1;input.focus=()=>{};input.setRangeText=(text,a,b)=>{input.value=input.value.slice(0,a)+text+input.value.slice(b)};
 const pending=[];let status=0;const state={};const ctx=vm.createContext({...chineseUI,state,document,escape:String,running:()=>false,toast(){},setTimeout:f=>{pending.push(f);return 1},clearTimeout(){},api:async action=>action==='voice_start'?{id:'id'}:status++===0?{status:'listening',text:'前一段',level:.5}:{status:'completed',text:'前一段\n后一段'}});
 await vm.runInContext(source.slice(source.indexOf('async function startCreationVoice('),source.indexOf("window.addEventListener('pagehide'"))+';startCreationVoice()',ctx);await new Promise(r=>setImmediate(r));assert.ok(host.querySelector('.voice-wave > .voice-stop-icon'));assert.doesNotMatch(host.textContent,/前一段/);assert.equal(input.value,'前后');await pending.shift()();assert.equal(input.value,'前前一段\n后一段后');assert.equal(state.voiceActive,false);
});
