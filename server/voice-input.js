import fs from 'node:fs/promises';import path from 'node:path';import {randomUUID,createHash} from 'node:crypto';import {execFile,spawn} from 'node:child_process';import {promisify} from 'node:util';import {dataRoot,pluginRoot} from './paths.js';
const execute=promisify(execFile),root=path.join(dataRoot,'voice-input');let building,starting=false;const active=new Map();
export async function prepareVoiceHelper(){
 if(process.platform!=='darwin')throw Error('当前语音输入使用macOS本机识别，仅支持Mac');
 if(building)return building;
 const shipped=path.join(pluginRoot,'native',process.platform+'-'+process.arch,'Muty Design Voice.app');try{await fs.access(path.join(shipped,'Contents/MacOS/VoiceInput'));return {bundle:shipped,binary:path.join(shipped,'Contents/MacOS/VoiceInput')};}catch{}
 building=(async()=>{const source=await fs.readFile(path.join(pluginRoot,'native/VoiceInput.swift'));const hash=createHash('sha256').update(source).digest('hex').slice(0,12);const bundle=path.join(root,'helper-'+hash,'Muty Design语音输入.app'),contents=path.join(bundle,'Contents'),binary=path.join(contents,'MacOS','VoiceInput');
 try{await fs.access(binary);return {bundle,binary};}catch{}
 await fs.mkdir(path.dirname(binary),{recursive:true,mode:0o700});
 await fs.writeFile(path.join(contents,'Info.plist'),`<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>com.lexcreator.voiceinput</string><key>CFBundleName</key><string>Muty Design语音输入</string><key>CFBundleExecutable</key><string>VoiceInput</string><key>CFBundlePackageType</key><string>APPL</string><key>LSUIElement</key><true/><key>NSMicrophoneUsageDescription</key><string>由你点击麦克风后，将语音转为创作文字。语音仅在本机识别。</string><key>NSSpeechRecognitionUsageDescription</key><string>使用本机中文语音识别，将听写内容插入创作框，不自动生成或发布。</string></dict></plist>`);
 await execute('/usr/bin/xcrun',['swiftc',path.join(pluginRoot,'native/VoiceInput.swift'),'-o',binary,'-framework','AppKit','-framework','Speech','-framework','AVFoundation'],{timeout:120000,maxBuffer:1024*1024});await execute('/usr/bin/codesign',['--force','--sign','-',bundle],{timeout:20000});return {bundle,binary};})();
 try{return await building;}catch(error){building=null;throw Error('本机语音组件未能准备完成：'+error.message);}
}
function dir(id){if(typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id))throw Error('语音会话无效');return path.join(root,'sessions',id);}
export async function voiceAction(action,args={}){
 if(action==='voice_start'){
  if(starting||active.size)throw Error('已有语音输入正在进行，请先结束');starting=true;try{
  const {bundle}=await prepareVoiceHelper(),id=randomUUID(),folder=dir(id);await fs.mkdir(folder,{recursive:true,mode:0o700});await fs.writeFile(path.join(folder,'status.json'),JSON.stringify({status:'authorizing',text:'',message:'正在准备本机语音输入…'}));
  const child=spawn('/usr/bin/open',['-W','-n','-a',bundle,'--args',folder],{stdio:'ignore'});active.set(id,child);
  const ended=()=>active.delete(id);child.once('error',async()=>{ended();await fs.writeFile(path.join(folder,'status.json'),JSON.stringify({status:'failed',text:'',message:'无法启动本机语音组件'}));});child.once('close',async()=>{ended();try{const current=JSON.parse(await fs.readFile(path.join(folder,'status.json'),'utf8'));if(!['completed','cancelled','failed'].includes(current.status))await fs.writeFile(path.join(folder,'status.json'),JSON.stringify({status:'failed',text:'',message:'语音输入已结束，请重新点击麦克风'}));}catch{}});return {id,status:'authorizing'};}finally{starting=false;}
 }
 const folder=dir(args.voiceId);if(action==='voice_stop'||action==='voice_cancel')await fs.writeFile(path.join(folder,action==='voice_stop'?'stop':'cancel'),'');
 try{return {id:args.voiceId,...JSON.parse(await fs.readFile(path.join(folder,'status.json'),'utf8'))};}catch{throw Error('语音会话已不可用，请重新开始');}
}
export async function stopVoiceInput(){for(const id of active.keys())await fs.writeFile(path.join(dir(id),'cancel'),'').catch(()=>{});}
