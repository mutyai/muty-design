import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {studioDestination} from '../web/studio-entry.js';
const app=await fs.readFile(new URL('../web/app.js',import.meta.url),'utf8');const {studioEntryFromTool,studioToolData}=await import('data:text/javascript,'+encodeURIComponent('const studioText=s=>s;'+app.slice(0,app.indexOf('const studioSessionMemory=')).replace(/^function /gm,'export function ')));
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'studio-entry-'));process.env.CONTENT_STUDIO_HOME=dir;
const {openStudioEntry,rememberStudioEntry}=await import('../server/studio-entry.js');const {createProject,writeProject}=await import('../server/store.js');
test('entry respects complete, generating, explicit outline and handoff states',()=>{
 const p={draft:{slides:[{}]},outline:{},job:{status:'completed'}};
 assert.deepEqual(studioDestination(p),{view:'project',step:'canvas'});
 p.job.status='running';assert.equal(studioDestination(p).view,'progress');assert.equal(studioDestination(p,{step:'canvas'}).view,'progress');assert.deepEqual(studioDestination(p,{step:'outline'}),{view:'project',step:'outline'});
 p.job.status='completed';assert.equal(studioDestination(p,{task:{status:'running'}}).view,'progress');
 assert.equal(studioDestination({creation:{prompt:'saved'}}).view,'progress');
});
test('host tool notifications carry the same route as local links, including older URL results',()=>{
 assert.equal(studioEntryFromTool({structuredContent:{entry:{workId:'work',step:'outline'}}}).workId,'work');
 assert.equal(studioEntryFromTool({arguments:{workId:'work'}}).step,'auto');
 assert.equal(studioEntryFromTool({structuredContent:{url:'http://127.0.0.1:43187/?work=bird&step=canvas'}}).workId,'bird');
 assert.equal(studioEntryFromTool({arguments:{newWork:true}}).newWork,true);
 assert.deepEqual(studioToolData({content:[{type:'text',text:'{"name":"bird"}'}]}),{name:'bird'});
 assert.throws(()=>studioToolData({content:[]}),/the_project_data_is_incomplete_reopen_the_project/);
});
test('default opens remembered or recent work; only explicit newWork opens an empty composer',async()=>{
 try{
 assert.equal((await openStudioEntry()).view,'works');assert.equal((await openStudioEntry({newWork:true})).view,'new');
 const p=await createProject({sources:[],packages:[]},'Saved birds');p.draft={slides:[{}]};await writeProject(p);
 assert.equal((await openStudioEntry()).workId,p.id);assert.equal((await openStudioEntry()).step,'canvas');
 const q=await createProject({sources:[],packages:[]},'Other work');await rememberStudioEntry({workId:p.id});assert.equal((await openStudioEntry()).workId,p.id);
 assert.equal((await openStudioEntry({workId:q.id})).view,'progress');await assert.rejects(openStudioEntry({workId:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'}),{message:"project_not_found"});
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});
