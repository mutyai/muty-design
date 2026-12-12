import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
process.env.CONTENT_STUDIO_HOME=await fs.mkdtemp(path.join(os.tmpdir(),'studio-project-management-'));
const store=await import('../server/store.js');
test('Trashing hides the design, restoration preserves artwork, and active tasks or invalid paths are rejected',async()=>{
 try{const p=await store.createProject({sources:[],packages:[]},'Trash and restore');await fs.writeFile(path.join(store.projectDir(p.id),'kept-image.png'),'asset');
 await assert.rejects(store.trashProject(p.id,999),{message:"project_revision_changed"});await store.trashProject(p.id,p.revision);assert.equal((await store.listProjects()).length,0);assert.equal((await store.listProjectTrash())[0].name,'Trash and restore');await assert.rejects(store.loadProject(p.id),{message:"project_not_found"});await store.restoreProject(p.id);assert.equal((await store.listProjects()).length,1);assert.deepEqual(await store.loadProject(p.id),p);assert.equal(await fs.readFile(path.join(store.projectDir(p.id),'kept-image.png'),'utf8'),'asset');await assert.rejects(store.restoreProject(p.id),{message:"project_already_restored"});await assert.rejects(store.restoreProject('../x'),{message:"invalid_project_id"});
 const disposable=await store.createProject({sources:[],packages:[]},'Permanent deletion');await store.trashProject(disposable.id,disposable.revision,{permanent:true});await assert.rejects(store.loadProject(disposable.id),{message:"project_not_found"});assert.equal((await store.listProjectTrash()).length,0);
 p.job={status:'running'};await store.writeProject(p);await assert.rejects(store.trashProject(p.id),{message:"stop_work_before_deleting_project"});
 }finally{await fs.rm(process.env.CONTENT_STUDIO_HOME,{recursive:true,force:true});}
});
