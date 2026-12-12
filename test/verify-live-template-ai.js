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
 const p=await action('canvas_new',{title:'The SQL runs. Is the answer right?'}),project=await loadProject(p.id);
 const cover=project.draft.slides[0];cover.body='A successful query can still use the wrong metric definition.\nVerify the metric definition before checking filters and joins.';
 project.draft.slides=[cover,{...structuredClone(cover),kind:'content',title:'Verify the business definition',body:'Teams may define the same metric differently.\n\nConfirm the population, time period and deduplication rules.\nCheck joins for double counting.\nVerify results against known samples.'},{...structuredClone(cover),kind:'summary',title:'Make the result verifiable',body:'Document definitions, boundaries and validation steps.\nShow how the result was obtained.'}];
 const directory=path.resolve('test-results/template-visual-live-ai');await fs.mkdir(directory,{recursive:true});
 const original=project.draft.slides.map(({title,body,note,sourceIds})=>({title,body,note,sourceIds}));
 const candidates=await generateTemplateCandidates(project,'Keep the original copy and add warm yellow photography of a rural landscape.',undefined,{runDir:directory,onPhase:async message=>console.log(message)});
 assert.equal(candidates.length,1);assert.equal(candidates[0].variants.length,3);assert.equal(candidates[0].imageMode,'scene');assert.ok(candidates[0].variants.every(v=>v.canvas.objects.some(o=>o.type==='Image')));
 await fs.writeFile(path.join(directory,'verified-candidates.json'),JSON.stringify(candidates,null,2));
 const entry={id:'ai-live-verification',version:1,origin:'ai',name:candidates[0].name,variants:candidates[0].variants};
 const preview=await prepareTemplate(project,{scope:'deck'},entry);assert.equal(preview.warnings.filter(w=>w.severity==='error').length,0);assert.deepEqual(preview.draft.slides.map(({title,body,note,sourceIds})=>({title,body,note,sourceIds})),original);
 const draft=await materializeTemplate(project,preview);await renderCanvasPages(project,draft.slides,draft.slides.map((_,i)=>path.join(directory,`page-${i+1}.png`)));
 await fs.writeFile(path.join(directory,'verification.json'),JSON.stringify({designs:candidates.length,variants:candidates[0].variants.map(v=>v.kind),actualBackground:true,copyPreserved:true,warnings:preview.warnings},null,2));
 console.log('Real template creation passed: '+candidates[0].name);
}finally{await fs.rm(process.env.CONTENT_STUDIO_HOME,{recursive:true,force:true});}
