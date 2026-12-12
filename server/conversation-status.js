import fs from 'node:fs/promises';
import path from 'node:path';
import {dataRoot} from './paths.js';
import {loadProject,projectDir} from './store.js';
import {openStudioEntry,studioProgress} from './studio-entry.js';
import {renderDraft,slideHasMotion} from './render.js';

const previewsInFlight=new Map();
const previewFailures=new Map();

async function completedPreviews(project,{retry=false}={}){
  const key=project.id+':'+project.revision;
  const directory=path.join(projectDir(project.id),'previews','conversation',String(project.revision));
  const files=project.draft.slides.map((slide,i)=>path.join(directory,String(i+1).padStart(2,'0')+(slideHasMotion(project,slide)?'.webp':'.png')));
  if (previewsInFlight.has(key)) return {previewPending:true};
  if (retry) previewFailures.delete(project.id);
  if (previewFailures.get(project.id)===key) return {previewError:'preview_unavailable_refresh_or_open_the_studio'};
  if (await Promise.all(files.map(file=>fs.stat(file).then(()=>true,()=>false))).then(found=>found.every(Boolean))) {
    const pages=await Promise.all(files.map(async(file,index)=>({index,dataUrl:'data:image/'+path.extname(file).slice(1)+';base64,'+(await fs.readFile(file)).toString('base64')})));
    return {pages};
  }
  if (!previewsInFlight.has(key)) {
    const rendering=fs.mkdir(directory,{recursive:true})
      .then(()=>renderDraft(project,directory,{width:540,motion:true}))
      .catch(()=>{previewFailures.set(project.id,key);})
      .finally(()=>{previewsInFlight.delete(key);});
    previewsInFlight.set(key,rendering);
  }
  return {previewPending:true};
}

// A deliberately small, read-only projection. Outline text and editor state stay in the workbench.
export async function conversationStatus(args={}){
  if(args.newWork)return {status:'idle',stage:0,title:'Muty Design',message:'open_the_studio_to_start_creating',pages:[]};
  let {workId,taskId}=args;
  if(!workId&&!taskId){const entry=await openStudioEntry(args);workId=entry.workId;taskId=entry.taskId;}
  let task;
  if(taskId){
    if(!/^[a-f0-9-]{36}$/.test(taskId))throw Error('invalid_creation_task_id');
    task=JSON.parse(await fs.readFile(path.join(dataRoot,'creation-tasks',taskId+'.json'),'utf8'));
    if(workId&&task.projectId&&workId!==task.projectId)throw Error('creation_task_work_mismatch');
    workId||=task.projectId;
  }
  if(!workId)return {taskId,status:task?.status||'idle',stage:0,title:'Muty Design',message:task?.status==='running'?'preparing_your_project':'waiting_to_start',error:task?.error,pages:[]};
  const p=await loadProject(workId),job=p.job,progress=job?.progress||{};
  // A manually resumed generation supersedes an earlier failed automatic workflow.
  if(task?.status!=='running'&&job?.startedAt>(task?.updatedAt||task?.createdAt||''))task=null;
  const active=job?.status==='running'||task?.status==='running';
  const failure=[job,task].find(j=>['failed','cancelled','interrupted'].includes(j?.status));
  const savedCanvas=!!p.draft?.slides?.length && p.draft.slides.every(s=>s.canvas);
  const ready=savedCanvas&&!active;
  const designing=job?.type==='outline-render'||job?.type==='quick-design'||task?.phase==='design'||task?.phase==='designing';
  const pageCount=(ready?p.draft.slides.length:0)||progress.totalPages||p.outline?.pages?.length||p.draft?.slides?.length||p.creation?.pageCount||task?.request?.pageCount||0;
  const direct=job?.type==='quick-design';
  const stage=direct?(ready?2:['layout','measuring','images','awaiting-assets','validating','completed'].includes(progress.phase)?1:0):ready?3:designing?2:p.outline||job?.type?.startsWith('outline')||task?.phase==='outline'?1:0;
  const status=active?'running':failure?.status||(ready?'completed':'idle');
  const creationStage=ready&&!failure?'complete':(designing&&(!direct||stage===1))?'design':'organize';
  const message=active?(progress.message||({preparing:'preparing_your_project',reading:'organizing_sources',outline:'creating_the_outline',designing:'designing_pages',exporting:'preparing_the_finished_design'})[task?.phase]||'generating_pages_2'):
    ready&&failure?'your_saved_design_is_available_the_last_generation':failure?({failed:'generation_didn_t_complete',cancelled:'generation_stopped',interrupted:'generation_interrupted'})[failure.status]:ready?'design_ready_browse_the_pages_below':p.outline?'outline_ready_waiting_to_generate_the_design':'project_brief_saved';
  let preview={};
  try{
    if(ready)preview=await completedPreviews(p,{retry:args.retryPreview});
    else if(designing)preview={pages:(await studioProgress(workId)).pages};
  }catch{preview={previewError:'preview_unavailable_refresh_or_open_the_studio'};}
  return {workId,editorReady:ready,outlineReady:!!p.outline,...(taskId?{taskId}:{}),title:p.name,
    revision:p.revision,status,stage,creationStage,message,messageValues:active?progress.messageValues:undefined,phase:progress.phase||task?.phase,pageCount,
    completedPages:ready?pageCount:progress.completedPages,progressPageCount:progress.totalPages,
    pageStates:designing?progress.pageStates?.map(({phase})=>({phase})):[],pages:[],...preview,error:failure?.error};
}
