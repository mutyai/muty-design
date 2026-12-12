import fs from 'node:fs/promises';
import path from 'node:path';
import {dataRoot} from './paths.js';
import {loadProject,projectDir} from './store.js';
import {openStudioEntry,studioProgress} from './studio-entry.js';
import {renderDraft,slideHasMotion} from './render.js';

const previewsInFlight=new Map();
async function completedPreviews(project){
  const key=project.id+':'+project.revision;
  if(previewsInFlight.has(key))return previewsInFlight.get(key);
  const promise=(async()=>{
    const directory=path.join(projectDir(project.id),'previews','conversation',String(project.revision));
    const files=project.draft.slides.map((slide,i)=>path.join(directory,String(i+1).padStart(2,'0')+(slideHasMotion(project,slide)?'.webp':'.png')));
    if(!await Promise.all(files.map(f=>fs.stat(f).then(()=>true,()=>false))).then(found=>found.every(Boolean))){
      await fs.mkdir(directory,{recursive:true});
      await renderDraft(project,directory,{width:540,motion:true});
    }
    return Promise.all(files.map(async(file,index)=>({index,dataUrl:'data:image/'+path.extname(file).slice(1)+';base64,'+(await fs.readFile(file)).toString('base64')})));
  })();
  previewsInFlight.set(key,promise);
  try{return await promise;}finally{previewsInFlight.delete(key);}
}

// A deliberately small, read-only projection. Outline text and editor state stay in the workbench.
export async function conversationStatus(args={}){
  if(args.newWork)return {status:'idle',stage:0,title:'Muty Design',message:'进入工作台开始创作',pages:[]};
  let {workId,taskId}=args;
  if(!workId&&!taskId){const entry=await openStudioEntry(args);workId=entry.workId;taskId=entry.taskId;}
  let task;
  if(taskId){
    if(!/^[a-f0-9-]{36}$/.test(taskId))throw Error('任务编号无效');
    task=JSON.parse(await fs.readFile(path.join(dataRoot,'creation-tasks',taskId+'.json'),'utf8'));
    if(workId&&task.projectId&&workId!==task.projectId)throw Error('任务与作品不匹配');
    workId||=task.projectId;
  }
  if(!workId)return {taskId,status:task?.status||'idle',stage:0,title:'Muty Design',message:task?.status==='running'?'正在准备创作…':'等待开始创作',error:task?.error,pages:[]};
  const p=await loadProject(workId),job=p.job,progress=job?.progress||{};
  // A manually resumed generation supersedes an earlier failed automatic workflow.
  if(task?.status!=='running'&&job?.startedAt>(task?.updatedAt||task?.createdAt||''))task=null;
  const active=job?.status==='running'||task?.status==='running';
  const failure=[job,task].find(j=>['failed','cancelled','interrupted'].includes(j?.status));
  const savedCanvas=!!p.draft?.slides?.length && p.draft.slides.every(s=>s.canvas);
  const ready=!!p.draft?.slides?.length&&!active&&(!failure||savedCanvas);
  const designing=job?.type==='outline-render'||job?.type==='quick-design'||task?.phase==='design'||task?.phase==='designing';
  const pageCount=(ready?p.draft.slides.length:0)||progress.totalPages||p.outline?.pages?.length||p.draft?.slides?.length||p.creation?.pageCount||task?.request?.pageCount||0;
  const direct=job?.type==='quick-design';
  const stage=direct?(ready?2:['layout','measuring','images','awaiting-assets','validating','completed'].includes(progress.phase)?1:0):ready?3:designing?2:p.outline||job?.type?.startsWith('outline')||task?.phase==='outline'?1:0;
  const status=active?'running':ready&&!taskId?'completed':failure?.status||(ready?'completed':'idle');
  const message=active?(progress.message||({preparing:'正在准备创作…',reading:'正在整理参考资料…',outline:'正在生成图文大纲…',designing:'正在设计图文…',exporting:'正在准备成品…'})[task?.phase]||'正在生成图文…'):
    ready&&failure?'已保存的可编辑稿可继续使用，上次生成未完成':failure?({failed:'生成暂未完成',cancelled:'生成已停止',interrupted:'生成已中断'})[failure.status]:ready?'图文已生成，可翻页预览':p.outline?'大纲已准备好，等待生成设计':'创作要求已保存';
  let pages=[],previewError;
  try{if(ready)pages=await completedPreviews(p);else if(designing)pages=(await studioProgress(workId)).pages;}catch(error){previewError='图片预览暂不可用，可刷新或进入工作台查看。';}
  return {workId,editorReady:ready&&pages.length===pageCount,...(taskId?{taskId}:{}),title:p.name,revision:p.revision,status,stage,...(direct?{stageNames:['organize_content','design_pages','complete']}:{}),message,phase:progress.phase||task?.phase,pageCount,completedPages:ready?pageCount:progress.completedPages||0,pageStates:designing?progress.pageStates?.map(({phase})=>({phase})):[],pages,error:failure?.error,previewError};
}
