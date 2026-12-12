import fs from 'node:fs/promises';
import path from 'node:path';
import {dataRoot} from './paths.js';
import {atomicJson,loadProject,listProjects,projectDir} from './store.js';
import {studioDestination} from '../web/studio-entry.js';
import {renderCanvasPages} from './render-canvas.js';
import {canvasAsset} from './canvas-document.js';

const contextFile=path.join(dataRoot,'studio-entry.json');
const validId=value=>typeof value==='string'&&/^[a-f0-9-]{36}$/.test(value);
export async function rememberStudioEntry({workId,taskId}={}) {
  if(!validId(workId)&&!validId(taskId)) return;
  await atomicJson(contextFile,{...(validId(workId)?{workId}:{}),...(validId(taskId)?{taskId}:{}),updatedAt:new Date().toISOString()});
}
async function readTask(id) {
  if(!validId(id)) throw Error('invalid_creation_task_id');
  return JSON.parse(await fs.readFile(path.join(dataRoot,'creation-tasks',id+'.json'),'utf8'));
}
export async function openStudioEntry(args={}) {
  if(args.newWork) return {view:'new',step:'idea',newWork:true};
  let {workId,taskId}=args;
  if(workId&&!validId(workId)) throw Error('invalid_work_id');
  if(!workId&&!taskId) {
    const previous=await fs.readFile(contextFile,'utf8').then(JSON.parse).catch(()=>null);
    if(previous) ({workId,taskId}=previous);
    // Stale remembered projects may be removed. Explicit targets never silently switch.
    if(workId&&!await loadProject(workId).then(()=>true,()=>false)) {workId=undefined;taskId=undefined;}
    if(!workId&&!taskId) workId=(await listProjects())[0]?.id;
  }
  if(!taskId&&workId) {
    const files=await fs.readdir(path.join(dataRoot,'creation-tasks')).catch(()=>[]);
    const tasks=await Promise.all(files.filter(f=>/^[a-f0-9-]{36}\.json$/.test(f)).map(f=>readTask(f.slice(0,-5)).catch(()=>null)));
    taskId=tasks.filter(t=>t?.projectId===workId&&t.status==='running').sort((a,b)=>b.createdAt.localeCompare(a.createdAt))[0]?.id;
  }
  const task=taskId?await readTask(taskId):null;
  if(workId&&task?.projectId&&workId!==task.projectId)throw Error('creation_task_work_mismatch');
  workId ||= task?.projectId;
  if(!workId) return task?{view:'progress',step:'outline',taskId,task:publicTask(task)}:{view:'works',step:'auto'};
  const project=await loadProject(workId);
  const entry={requestedStep:args.step||'auto',...studioDestination(project,{step:args.step,task}),workId,...(taskId?{taskId,task:publicTask(task)}:{})};
  await rememberStudioEntry({workId,taskId});
  return entry;
}
function publicTask(t) {return {id:t.id,status:t.status,phase:t.phase,error:t.error,pageCount:t.request?.pageCount};}

// Only expose the pages completed by this exact generation job, not older drafts.
export async function studioProgress(id) {
  const p=await loadProject(id),states=p.job?.progress?.pageStates||[];
  const pages=[];
  for(const [index,state] of states.entries()) {
    if(state.phase!=='completed'||!/^[a-f0-9]{64}$/.test(state.previewKey||'')) continue;
    try {
      const cached=JSON.parse(await fs.readFile(path.join(projectDir(id),'design-cache',state.previewKey+'.json'),'utf8'));
      const output=path.join(projectDir(id),'previews','progress',state.previewKey+'.png');
      if(!await fs.stat(output).then(()=>true,()=>false)) await renderCanvasPages(p,[cached.draft.slides[0]],[output],{width:270,resolveAsset:ref=>cached.pages[0].assets[JSON.stringify(ref)]||canvasAsset(p,ref)});
      pages.push({index,dataUrl:'data:image/png;base64,'+(await fs.readFile(output)).toString('base64')});
    }catch(error){ console.warn('Progress preview is unavailable',id,index,error.message); }
  }
  return {projectId:id,pages};
}
