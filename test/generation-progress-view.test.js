import { chineseUI } from './ui-localization-fixture.js';
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import vm from 'node:vm';import {parseHTML} from 'linkedom';const src=await fs.readFile('web/app.js','utf8');
test('Progress reflects actual pages, phase and elapsed time, and stays indeterminate when progress is unknown',()=>{const state={project:{job:{startedAt:new Date(Date.now()-65000).toISOString(),progress:{message:'image_generation',completedPages:1,totalPages:3,cachedPages:1,pageStates:[{phase:'completed'},{phase:'images'},{phase:'queued'}]}}}};const banner=vm.runInNewContext(src.slice(src.indexOf('function jobBanner()'),src.indexOf('function outlineLoadingScreen()'))+';jobBanner',{...chineseUI,state,window:{},escape:String,running:()=>true,Date});const {document}=parseHTML('<body></body>');document.body.innerHTML=banner();assert.equal(document.querySelector('progress').getAttribute('value'),'1');assert.equal(document.querySelector('progress').getAttribute('max'),'3');assert.match(document.body.textContent,/\u5df2\u7528\u65f6 1\u5206/);assert.match(document.body.textContent,/P2 · \u751f\u6210\u914d\u56fe/);assert.match(document.body.textContent,/\u590d\u7528 1 \u9875/);state.project.job.progress.completedPages=0;
document.body.innerHTML=banner();
assert.equal(document.querySelector('progress').hasAttribute('value'),false);
assert.match(document.body.textContent,/\u5df2\u5b8c\u6210 0\/3 \u9875/);
assert.match(document.body.textContent,/P2 · \u751f\u6210\u914d\u56fe/);
state.project.job.progress.completedPages=2;
document.body.innerHTML=banner();
assert.equal(document.querySelector('progress').getAttribute('value'),'2');
assert.equal(document.querySelector('progress').getAttribute('max'),'3');
state.project.job.progress={phase:'writing'};document.body.innerHTML=banner();assert.equal(document.querySelector('progress').hasAttribute('value'),false);assert.match(document.body.textContent,/\u7ec4\u7ec7\u6587\u6848/);
state.project.job.progress={phase:'designing',message:'outline_design_page_progress',messageValues:{done:1,total:3,page:2,detail:'creating_editable_page_layout'}};
document.body.innerHTML=banner();
assert.match(document.querySelector('header strong').textContent,/\u5df2\u5b8c\u6210 1\/3 \u9875 · \u7b2c 2 \u9875：\u6b63\u5728\u751f\u6210\u672c\u9875\u53ef\u7f16\u8f91\u5e03\u5c40/);
});


test('The resume action follows the job execution channel',()=>{
  for(const browserMode of [false,true]){
    const state={project:{job:{id:'job',execution:'browser',startedAt:new Date().toISOString(),progress:{phase:'planning'}}}};
    const remote={browserMode,isJobActive:()=>false};
    const banner=vm.runInNewContext(src.slice(src.indexOf('function jobBanner()'),src.indexOf('function outlineLoadingScreen()'))+';jobBanner',{...chineseUI,state,window:{mutyRemote:remote},escape:String,running:()=>true,Date});
    assert.match(banner(),/\u7ee7\u7eed\u751f\u6210/);
    assert.doesNotMatch(banner(),/\u5728 Codex \u4e2d\u7ee7\u7eed/);
    remote.isJobActive=()=>true;
    assert.doesNotMatch(banner(),/id="resume-codex-job"/);
    state.project.job.execution=undefined;state.project.job.progress.phase='waiting';
    const waiting=banner();
    assert.doesNotMatch(waiting,/\u7b49\u5f85 Codex \u8fd4\u56de\u7ed3\u679c/);
    assert.doesNotMatch(waiting,/id="resume-codex-job"/);
    assert.doesNotMatch(waiting,/\u590d\u5236\u8bf7\u6c42\u5e76\u53d1\u5230\u5bf9\u8bdd/);
    assert.match(waiting,/id="cancel-job"/);
    assert.match(waiting,/<progress aria-label=/);
  }
});
