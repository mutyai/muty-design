import fs from 'node:fs/promises';
import path from 'node:path';
process.env.CONTENT_STUDIO_HOME=path.resolve('test-results/canva-adapted-review');
const {action}=await import('../server/service.js');
const {loadProject}=await import('../server/store.js');
const {importTemplatePackage,prepareTemplate,materializeTemplate}=await import('../server/template-library.js');
const {renderCanvasPages}=await import('../server/render-canvas.js');
const {canvasObjects}=await import('../server/canvas-document.js');
const output=path.resolve('test-results/canva-reference');
const report=[];
for(const id of ['ui-learning','pink-sale','memory']){
  const pkg=JSON.parse(await fs.readFile(path.join(output,id+'.studio-template.json'),'utf8')),entry=await importTemplatePackage(pkg);
  const saved=await action('canvas_new',{title:'Explain your experience\nshare your ideas'}),project=await loadProject(saved.id);
  project.draft.slides[0].body='Start with an observation and capture what you learned.\n\nConnect questions and methods with a clear structure and give each page a reading rhythm.\n\nPreserve useful details and leave room for new ideas.';project.draft.slides[0].note='Each element remains editable.';
  const preview=await prepareTemplate(project,{templateId:entry.id});
  if(preview.warnings.some(w=>w.severity==='error'))throw Error(id+': '+JSON.stringify(preview.warnings));
  const next=await materializeTemplate(project,preview);
  if(canvasObjects(next.slides[0].canvas).filter(o=>o.binding==='body').map(o=>o.text).join('')!==project.draft.slides[0].body)throw Error('Body text is missing');
  await renderCanvasPages(project,next.slides,[path.join(output,id+'-adapted.png')]);
  report.push({id,templateId:entry.id,name:entry.name,warnings:preview.warnings,source:entry.provenance});
}
await fs.writeFile(path.join(output,'adapted-validation.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report.map(({id,name,warnings})=>({id,name,warnings}))));
