import { chineseUI } from './ui-localization-fixture.js';
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import vm from 'node:vm';import {parseHTML} from 'linkedom';const src=await fs.readFile('web/app.js','utf8');
test('进度显示真实完成页数、阶段和耗时；无可量化页数时不伪造百分比',()=>{const state={project:{job:{startedAt:new Date(Date.now()-65000).toISOString(),progress:{message:'生成配图',completedPages:1,totalPages:3,cachedPages:1,pageStates:[{phase:'completed'},{phase:'images'},{phase:'queued'}]}}}};const banner=vm.runInNewContext(src.slice(src.indexOf('function jobBanner()'),src.indexOf('function outlineLoadingScreen()'))+';jobBanner',{...chineseUI,state,window:{},escape:String,running:()=>true,Date});const {document}=parseHTML('<body></body>');document.body.innerHTML=banner();assert.equal(document.querySelector('progress').getAttribute('value'),'1');assert.equal(document.querySelector('progress').getAttribute('max'),'3');assert.match(document.body.textContent,/已用时 1分/);assert.match(document.body.textContent,/P2 · 生成配图/);assert.match(document.body.textContent,/复用 1 页/);state.project.job.progress.completedPages=0;
document.body.innerHTML=banner();
assert.equal(document.querySelector('progress').hasAttribute('value'),false);
assert.match(document.body.textContent,/已完成 0\/3 页/);
assert.match(document.body.textContent,/P2 · 生成配图/);
state.project.job.progress.completedPages=2;
document.body.innerHTML=banner();
assert.equal(document.querySelector('progress').getAttribute('value'),'2');
assert.equal(document.querySelector('progress').getAttribute('max'),'3');
state.project.job.progress={phase:'writing'};document.body.innerHTML=banner();assert.equal(document.querySelector('progress').hasAttribute('value'),false);assert.match(document.body.textContent,/组织文案/);});


test('继续入口跟随任务执行渠道，而不是当前打开的是网页还是插件',()=>{
  for(const browserMode of [false,true]){
    const state={project:{job:{id:'job',execution:'browser',startedAt:new Date().toISOString(),progress:{phase:'planning'}}}};
    const remote={browserMode,isJobActive:()=>false};
    const banner=vm.runInNewContext(src.slice(src.indexOf('function jobBanner()'),src.indexOf('function outlineLoadingScreen()'))+';jobBanner',{...chineseUI,state,window:{mutyRemote:remote},escape:String,running:()=>true,Date});
    assert.match(banner(),/继续生成/);
    assert.doesNotMatch(banner(),/在 Codex 中继续/);
    remote.isJobActive=()=>true;
    assert.doesNotMatch(banner(),/id="resume-codex-job"/);
    state.project.job.execution=undefined;state.project.job.progress.phase='waiting';
    const waiting=banner();
    assert.doesNotMatch(waiting,/等待 Codex 返回结果/);
    assert.doesNotMatch(waiting,/id="resume-codex-job"/);
    assert.doesNotMatch(waiting,/复制请求并发到对话/);
    assert.match(waiting,/id="cancel-job"/);
    assert.match(waiting,/<progress aria-label=/);
  }
});
