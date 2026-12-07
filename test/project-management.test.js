import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
process.env.CONTENT_STUDIO_HOME=await fs.mkdtemp(path.join(os.tmpdir(),'studio-project-management-'));
const store=await import('../server/store.js');
test('项目移入回收站后不在列表，恢复保留全部作品与配图；拒绝运行任务及非法路径',async()=>{
 try{const p=await store.createProject({sources:[],packages:[]},'管理测试');await fs.writeFile(path.join(store.projectDir(p.id),'kept-image.png'),'asset');
 await assert.rejects(store.trashProject(p.id,999),/更新/);await store.trashProject(p.id,p.revision);assert.equal((await store.listProjects()).length,0);assert.equal((await store.listProjectTrash())[0].name,'管理测试');await assert.rejects(store.loadProject(p.id),/不存在/);await store.restoreProject(p.id);assert.equal((await store.listProjects()).length,1);assert.deepEqual(await store.loadProject(p.id),p);assert.equal(await fs.readFile(path.join(store.projectDir(p.id),'kept-image.png'),'utf8'),'asset');await assert.rejects(store.restoreProject(p.id),/已存在/);await assert.rejects(store.restoreProject('../x'),/无效/);
 const disposable=await store.createProject({sources:[],packages:[]},'永久删除验证');await store.trashProject(disposable.id,disposable.revision,{permanent:true});await assert.rejects(store.loadProject(disposable.id),/不存在/);assert.equal((await store.listProjectTrash()).length,0);
 p.job={status:'running'};await store.writeProject(p);await assert.rejects(store.trashProject(p.id),/任务/);
 }finally{await fs.rm(process.env.CONTENT_STUDIO_HOME,{recursive:true,force:true});}
});
