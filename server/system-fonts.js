import fs from 'node:fs/promises';
import path from 'node:path';
import {isFontFamilyName} from '../web/canvas-fonts.js';
import {dataRoot} from './paths.js';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const exec=promisify(execFile);
export const defaultCanvasFonts=['PingFang SC','Songti SC','STKaiti','Arial','Georgia'];
const labels={'PingFang SC':'pingfang','Songti SC':'songti',STKaiti:'kaiti'};
export function parseMacFonts(report){
 return (report.SPFontsDataType||[]).filter(file=>file.enabled!=='no'&&file.valid!=='no').flatMap(file=>(file.typefaces||[]).filter(face=>face.enabled!=='no'&&face.valid!=='no').map(face=>face.family));
}
export function normalizeFontNames(names){return [...new Set(names.filter(n=>typeof n==='string'&&n.trim()&&n.length<=160&&!n.startsWith('.')&&!/[\x00-\x1f\x7f]/.test(n)).map(n=>n.trim()))].sort((a,b)=>a.localeCompare(b,'zh-CN'));}
const cacheFile=path.join(dataRoot,'system-fonts.json');
let localFamilies=[];
let catalog=[],allowed=new Set(),warning='',pending;
try{const cached=JSON.parse(await fs.readFile(cacheFile,'utf8'));if(cached.version===1){const names=normalizeFontNames(cached.families||[]);if(names.length){localFamilies=names;allowed=new Set(names);catalog=[...new Set([...defaultCanvasFonts,...names])].map(family=>({family,label:labels[family]||family})).sort((a,b)=>a.label.localeCompare(b.label,'zh-CN'));}}}catch{}
export async function systemFonts({refresh=false}={}){
 if(pending)return pending;if(catalog.length&&!refresh)return {fonts:catalog,warning};
 pending=(async()=>{
  try{
   let names;
   if(process.platform==='darwin'){const {stdout}=await exec('/usr/sbin/system_profiler',['SPFontsDataType','-json'],{timeout:15000,maxBuffer:32*1024*1024});names=parseMacFonts(JSON.parse(stdout));}
   else{const {stdout}=await exec('fc-list',['--format','%{family}\n'],{timeout:10000,maxBuffer:8*1024*1024});names=stdout.split('\n').flatMap(row=>row.split(','));}
   const families=normalizeFontNames(names);if(!families.length)throw Error('empty font catalog');
   localFamilies=families;allowed=new Set(families);warning='';
   await fs.mkdir(dataRoot,{recursive:true});const temporary=cacheFile+'.tmp-'+process.pid;await fs.writeFile(temporary,JSON.stringify({version:1,families}),{mode:0o600});await fs.rename(temporary,cacheFile);
  }catch{warning='system_font_catalog_retained';}
  catalog=[...new Set([...defaultCanvasFonts,...localFamilies])].map(family=>({family,label:labels[family]||family})).sort((a,b)=>a.label.localeCompare(b.label,'zh-CN'));
  return {fonts:catalog,warning};
 })().finally(()=>{pending=null;});return pending;
}
await systemFonts();
export function isCanvasFont(name){return isFontFamilyName(name)||allowed.has(name);}
