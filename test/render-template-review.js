// Render the actual original presets and a PPTX round trip for visual QA.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import sharp from 'sharp';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
process.env.CONTENT_STUDIO_HOME=await fs.mkdtemp(path.join(os.tmpdir(),'template-review-'));
const {action}=await import('../server/service.js');
const {canvasTemplates}=await import('../server/canvas-templates.js');
const {prepareTemplate,materializeTemplate}=await import('../server/template-library.js');
const {renderCanvasPages}=await import('../server/render-canvas.js');
const {localPython}=await import('../server/local-extractor.js');
const {previewPptxTemplate}=await import('../server/template-pptx.js');
const {loadProject}=await import('../server/store.js');
const output=path.resolve('test-results/template-review');await fs.mkdir(output,{recursive:true});
const execute=promisify(execFile);
try{
 const p=await action('canvas_new',{title:'把经验写清楚，让想法被看见'}),project=await loadProject(p.id),draft=project.draft;
 draft.slides[0].body='从一次观察开始，整理自己的经验。\n\n用清楚的结构连接问题与方法，让每一页都有自己的阅读节奏。\n\n保留真实的细节，也给新的想法留一点空间。';draft.slides[0].note='所有文字和装饰都可以独立编辑。';
 const pages=[],files=[];
 for(const variantId of ['cover','content','closing'])for(const preset of canvasTemplates){const preview=await prepareTemplate(project,{templateId:preset.id,variantId});if(preview.warnings.length)console.log(preset.id,variantId,preview.warnings);pages.push({canvas:preview.pages[0].canvas});files.push(path.join(output,preset.id+'-'+variantId+'.png'));}
 await renderCanvasPages(project,pages,files);
 const tiles=[];for(const [i,file] of files.entries()){const col=i%6,row=Math.floor(i/6),label=path.basename(file,'.png');tiles.push({input:await sharp(file).resize(300,400).png().toBuffer(),left:col*320+10,top:row*445+35});tiles.push({input:Buffer.from(`<svg width="300" height="30"><text x="0" y="20" font-family="Arial" font-size="15" fill="#30373f">${label}</text></svg>`),left:col*320+10,top:row*445});}
 await sharp({create:{width:1920,height:1335,channels:3,background:'#e7e7ed'}}).composite(tiles).png().toFile(path.join(output,'original-template-contact-sheet.png'));
 const fixture=path.join(output,'pptx');await fs.mkdir(fixture,{recursive:true});await execute(await localPython(),[path.resolve('test/template-pptx-fixtures.py'),fixture]);
 const input=path.join(fixture,'original-template-samples.pptx'),converted=await previewPptxTemplate({name:'原创样本.pptx',data:(await fs.readFile(input)).toString('base64')});
 const preview={draft:{...structuredClone(project.draft),slides:converted.pages.map(p=>({kind:'content',title:'预览',body:'',note:'',sourceIds:[],imageSourceId:null,canvas:p.canvas}))},pages:converted.pages};project.draft=await materializeTemplate(project,preview);
 const dests=converted.pages.map((_,i)=>path.join(fixture,`imported-${i+1}.png`));await renderCanvasPages(project,project.draft.slides,dests);
 const office='/Applications/LibreOffice.app/Contents/MacOS/soffice';await execute(office,['-env:UserInstallation=file://'+path.join(fixture,'lo-profile'),'--headless','--convert-to','pdf','--outdir',fixture,input],{timeout:90000});
 await execute('pdftoppm',['-png','-scale-to',1440,path.join(fixture,'original-template-samples.pdf'),path.join(fixture,'reference')],{timeout:45000});
 await fs.writeFile(path.join(output,'pptx-conversion-report.json'),JSON.stringify({warnings:converted.warnings,report:converted.report},null,2));
 console.log('Rendered original layouts and PPTX source/imported pairs at '+output);
}finally{await fs.rm(process.env.CONTENT_STUDIO_HOME,{recursive:true,force:true});}
