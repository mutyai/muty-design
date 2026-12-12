import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import sharp from 'sharp';
process.env.CONTENT_STUDIO_HOME=await fs.mkdtemp(path.join(os.tmpdir(),'expanded-templates-'));
const {action}=await import('../server/service.js');
const {loadProject}=await import('../server/store.js');
const {canvasTemplates}=await import('../server/canvas-templates.js');
const {prepareTemplate}=await import('../server/template-library.js');
const {fitTemplateDocuments,renderCanvasPages}=await import('../server/render-canvas.js');
const output=path.resolve('test-results/expanded-templates');await fs.mkdir(output,{recursive:true});
try{
  const p=await action('canvas_new',{title:'Explain your experience\nshare your ideas'}),project=await loadProject(p.id);
  project.draft.slides[0].body='Start with an observation and capture what you learned.\n\nConnect questions and methods with a clear structure and give each page a reading rhythm.\n\nPreserve useful details and leave room for new ideas.';project.draft.slides[0].note='Text, shapes and decorations are independently editable.';
  const pages=[],files=[];
  for(const variantId of ['cover','content','closing'])for(const item of canvasTemplates){const preview=await prepareTemplate(project,{templateId:item.id,variantId,measure:false});pages.push(preview.pages[0]);files.push(path.join(output,item.id+'-'+variantId+'.png'));}
  const fitted=await fitTemplateDocuments(pages);await fs.writeFile(path.join(output,'validation.json'),JSON.stringify(fitted.map((p,i)=>({file:files[i],warnings:p.warnings})),null,2));
  await renderCanvasPages(project,fitted,files);
  for(const [vi,v] of ['cover','content','closing'].entries()){
    const tiles=[];for(let i=0;i<canvasTemplates.length;i++){const x=(i%6)*290+10,y=Math.floor(i/6)*420;tiles.push({input:await sharp(files[vi*24+i]).resize(270,360).png().toBuffer(),left:x,top:y+35});tiles.push({input:Buffer.from(`<svg width="270" height="28"><text x="0" y="21" font-family="PingFang SC,Arial" font-size="15" fill="#30373f">${canvasTemplates[i].name}</text></svg>`),left:x,top:y});}
    await sharp({create:{width:1740,height:1680,channels:3,background:'#e7e7ed'}}).composite(tiles).png().toFile(path.join(output,'contact-'+v+'.png'));
  }
  console.log(JSON.stringify({pages:fitted.length,warnings:fitted.flatMap(p=>p.warnings),output}));
}finally{await fs.rm(process.env.CONTENT_STUDIO_HOME,{recursive:true,force:true});}
