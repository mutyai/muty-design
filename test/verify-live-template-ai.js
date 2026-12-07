// Manual smoke check using the real Codex login and ImageGen. Not part of npm test.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
process.env.CONTENT_STUDIO_HOME=await fs.mkdtemp(path.join(os.tmpdir(),'template-live-'));
const {action}=await import('../server/service.js');
const {generateTemplateCandidates}=await import('../server/template-ai.js');
const {loadProject}=await import('../server/store.js');
const {prepareTemplate,materializeTemplate}=await import('../server/template-library.js');
const {renderCanvasPages}=await import('../server/render-canvas.js');
try{
 const p=await action('canvas_new',{title:'SQL 能跑，答案却错了？'}),project=await loadProject(p.id);
 const cover=project.draft.slides[0];cover.body='查询执行成功，不代表业务口径正确。\n先确认指标定义，再检查筛选与关联条件。';
 project.draft.slides=[cover,{...structuredClone(cover),kind:'content',title:'先确认业务口径',body:'同一个指标，不同团队可能有不同定义。\n\n确认统计对象、时间范围和去重规则。\n检查关联关系，避免重复计数。\n用已知样本核对结果。'},{...structuredClone(cover),kind:'summary',title:'让答案可以被核对',body:'记录口径、边界与验证方式。\n让下一位使用者知道结果如何得来。'}];
 const directory=path.resolve('test-results/template-visual-live-ai');await fs.mkdir(directory,{recursive:true});
 const original=project.draft.slides.map(({title,body,note,sourceIds})=>({title,body,note,sourceIds}));
 const candidates=await generateTemplateCandidates(project,'我的家乡，温暖的乡村山水摄影背景，暖黄色调，保留原帖文字。',undefined,{runDir:directory,onPhase:async message=>console.log(message)});
 assert.equal(candidates.length,1);assert.equal(candidates[0].variants.length,3);assert.equal(candidates[0].imageMode,'scene');assert.ok(candidates[0].variants.every(v=>v.canvas.objects.some(o=>o.type==='Image')));
 await fs.writeFile(path.join(directory,'verified-candidates.json'),JSON.stringify(candidates,null,2));
 const entry={id:'ai-live-verification',version:1,origin:'ai',name:candidates[0].name,variants:candidates[0].variants};
 const preview=await prepareTemplate(project,{scope:'deck'},entry);assert.equal(preview.warnings.filter(w=>w.severity==='error').length,0);assert.deepEqual(preview.draft.slides.map(({title,body,note,sourceIds})=>({title,body,note,sourceIds})),original);
 const draft=await materializeTemplate(project,preview);await renderCanvasPages(project,draft.slides,draft.slides.map((_,i)=>path.join(directory,`page-${i+1}.png`)));
 await fs.writeFile(path.join(directory,'verification.json'),JSON.stringify({designs:candidates.length,variants:candidates[0].variants.map(v=>v.kind),actualBackground:true,copyPreserved:true,warnings:preview.warnings},null,2));
 console.log('Real template creation passed: '+candidates[0].name);
}finally{await fs.rm(process.env.CONTENT_STUDIO_HOME,{recursive:true,force:true});}
