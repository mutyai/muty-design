import fs from 'node:fs/promises';import path from 'node:path';import {randomUUID,createHash} from 'node:crypto';import {execFile,spawn} from 'node:child_process';import {promisify} from 'node:util';import {dataRoot,pluginRoot} from './paths.js';
const execute=promisify(execFile),root=path.join(dataRoot,'voice-input');let building,starting=false;const active=new Map();
const escapePlist=value=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
export async function prepareVoiceHelper(){
 if(process.platform!=='darwin')throw Error('dictation_uses_on_device_speech_recognition_on_macos');
 if(building)return building;
 const shipped=path.join(pluginRoot,'native',process.platform+'-'+process.arch,'Muty Design Voice.app');try{await fs.access(path.join(shipped,'Contents/MacOS/VoiceInput'));return {bundle:shipped,binary:path.join(shipped,'Contents/MacOS/VoiceInput')};}catch{}
 building=(async()=>{
 const source=await fs.readFile(path.join(pluginRoot,'native/VoiceInput.swift'));
 const descriptions=await Promise.all(['en','zh-CN'].map(async locale=>{
  const dictionary=JSON.parse(await fs.readFile(path.join(pluginRoot,'web','locales',locale+'.json'),'utf8'));
  return [locale, {
   NSMicrophoneUsageDescription:dictionary.native_microphone_usage,
   NSSpeechRecognitionUsageDescription:dictionary.native_speech_recognition_usage,
  }];
 }));
 const hash=createHash('sha256').update(source).update(JSON.stringify(descriptions)).digest('hex').slice(0,12);
 const bundle=path.join(root,'helper-'+hash,'Muty Design Voice.app'),contents=path.join(bundle,'Contents'),binary=path.join(contents,'MacOS','VoiceInput');
 try{await fs.access(binary);return {bundle,binary};}catch{}
 await fs.mkdir(path.dirname(binary),{recursive:true,mode:0o700});
 await fs.writeFile(path.join(contents,'Info.plist'),`<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>com.lexcreator.voiceinput</string><key>CFBundleName</key><string>Muty Design Voice</string><key>CFBundleDevelopmentRegion</key><string>en</string><key>CFBundleExecutable</key><string>VoiceInput</string><key>CFBundlePackageType</key><string>APPL</string><key>LSUIElement</key><true/><key>NSMicrophoneUsageDescription</key><string>${escapePlist(descriptions[0][1].NSMicrophoneUsageDescription)}</string><key>NSSpeechRecognitionUsageDescription</key><string>${escapePlist(descriptions[0][1].NSSpeechRecognitionUsageDescription)}</string></dict></plist>`);
 for(const [locale,strings] of descriptions){
  const folder=path.join(contents,'Resources',locale+'.lproj');
  await fs.mkdir(folder,{recursive:true});
  await fs.writeFile(path.join(folder,'InfoPlist.strings'),Object.entries(strings).map(([key,value])=>`${key} = ${JSON.stringify(value)};`).join('\n')+'\n');
 }
 await execute('/usr/bin/xcrun',['swiftc',path.join(pluginRoot,'native/VoiceInput.swift'),'-o',binary,'-framework','AppKit','-framework','Speech','-framework','AVFoundation'],{timeout:120000,maxBuffer:1024*1024});await execute('/usr/bin/codesign',['--force','--sign','-',bundle],{timeout:20000});return {bundle,binary};})();
 try{return await building;}catch(error){building=null;throw Error('voice_helper_setup_failed',{cause:error});}
}
function dir(id){if(typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id))throw Error('invalid_voice_session');return path.join(root,'sessions',id);}
export async function voiceAction(action,args={}){
 if(action==='voice_start'){
  if(starting||active.size)throw Error('finish_the_current_dictation_session_first');starting=true;try{
  const {bundle}=await prepareVoiceHelper(),id=randomUUID(),folder=dir(id);await fs.mkdir(folder,{recursive:true,mode:0o700});await fs.writeFile(path.join(folder,'status.json'),JSON.stringify({status:'authorizing',text:'',message:'preparing_local_dictation'}));
  const child=spawn('/usr/bin/open',['-W','-n','-a',bundle,'--args',folder],{stdio:'ignore'});active.set(id,child);
  const ended=()=>active.delete(id);child.once('error',async()=>{ended();await fs.writeFile(path.join(folder,'status.json'),JSON.stringify({status:'failed',text:'',message:'voice_helper_start_failed'}));});child.once('close',async()=>{ended();try{const current=JSON.parse(await fs.readFile(path.join(folder,'status.json'),'utf8'));if(!['completed','cancelled','failed'].includes(current.status))await fs.writeFile(path.join(folder,'status.json'),JSON.stringify({status:'failed',text:'',message:'dictation_ended_try_again'}));}catch{}});return {id,status:'authorizing'};}finally{starting=false;}
 }
 const folder=dir(args.voiceId);if(action==='voice_stop'||action==='voice_cancel')await fs.writeFile(path.join(folder,action==='voice_stop'?'stop':'cancel'),'');
 try{return {id:args.voiceId,...JSON.parse(await fs.readFile(path.join(folder,'status.json'),'utf8'))};}catch{throw Error('the_dictation_session_ended_start_again');}
}
export async function stopVoiceInput(){for(const id of active.keys())await fs.writeFile(path.join(dir(id),'cancel'),'').catch(()=>{});}
