import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
const root=await fs.mkdtemp(path.join(os.tmpdir(),'muty-host-art-'));process.env.CONTENT_STUDIO_HOME=path.join(root,'data');process.env.CODEX_HOME=path.join(root,'codex');
const {action,stopGenerationJobs}=await import('../server/service.js');
const {agentTools}=await import('../server/agent-tools.js');
const {quickDesignFixture}=await import('./quick-design-fixture.js');
const call=(name,args)=>agentTools.find(t=>t.name===name).run(args,action);
after(async()=>{stopGenerationJobs();await new Promise(r=>setTimeout(r,200));await fs.rm(root,{recursive:true,force:true});});
async function waiting(task){let t;for(let i=0;i<100;i++){t=await call('get_creation_task',{taskId:task.id,waitSeconds:0});if(t.progress?.phase==='awaiting-assets')return t;if(t.status!=='running')throw Error(t.error);await new Promise(r=>setTimeout(r,100));}throw Error('asset request timeout');}
async function artwork(){const file=path.join(process.env.CODEX_HOME,'generated_images',Date.now()+'.png');await fs.mkdir(path.dirname(file),{recursive:true});await sharp({create:{width:1200,height:900,channels:3,background:'#8cbf96'}}).png().toFile(file);return file;}
test('native host artwork resumes the same official task, with zero nested model calls',{timeout:60000},async()=>{
 const task=await call('create_design',{prompt:'Three illustrated MacBook pages',pageCount:3,designPlan:quickDesignFixture,artworkMode:'agent'}),t=await waiting(task),request=t.progress.assetRequest;
 assert.match(request.prompt,/Silver MacBook/);const started=Date.now();await call('get_creation_task',{taskId:task.id,waitSeconds:30});assert.ok(Date.now()-started<2000,'long polling must wake immediately for host artwork');
 const outside=path.join(root,'outside.png');await fs.writeFile(outside,await fs.readFile(await artwork()));await assert.rejects(call('provide_design_artwork',{workId:t.projectId,requestId:request.requestId,imagePath:outside}),{message:"artwork_outside_trusted_directory"});
 const supplied=await artwork();await fs.utimes(supplied,new Date(0),new Date(0));assert.equal((await call('provide_design_artwork',{workId:t.projectId,requestId:request.requestId,imagePath:supplied})).accepted,true);
 let done;for(let i=0;i<100;i++){done=await call('get_creation_task',{taskId:task.id,waitSeconds:0});if(done.status!=='running')break;await new Promise(r=>setTimeout(r,100));}
 assert.equal(done.status,'completed',done.error);const p=await action('get',{id:t.projectId});assert.equal(p.job.timing.planCalls,0);assert.equal(p.job.timing.artworkMode,'agent');assert.equal(p.job.timing.artworkCalls,1);assert.equal(p.job.progress.assetRequest,null);assert.deepEqual(p.draft.slides.map(s=>s.canvas.objects.filter(o=>o.type==='Image').length),[1,3,3]);assert.equal((await call('provide_design_artwork',{workId:t.projectId,requestId:request.requestId,imagePath:supplied})).accepted,true);
});
test('cancelling a waiting task preserves the original and rejects late artwork',{timeout:60000},async()=>{
 const task=await call('create_design',{prompt:'Cancellation test',pageCount:3,designPlan:quickDesignFixture,artworkMode:'agent'}),t=await waiting(task),request=t.progress.assetRequest;
 await call('cancel_creation_task',{taskId:task.id});await assert.rejects(call('provide_design_artwork',{workId:t.projectId,requestId:request.requestId,imagePath:await artwork()}),{message:"artwork_request_ended_or_mismatched"});const p=await action('get',{id:t.projectId});assert.equal(p.draft,null);assert.equal(p.job.status,'cancelled');
});
