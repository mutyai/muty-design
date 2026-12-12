import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
process.env.CONTENT_STUDIO_HOME=await fs.mkdtemp(path.join(os.tmpdir(),'studio-template-pptx-'));
const {localPython}=await import('../server/local-extractor.js');
const {previewPptxTemplate,commitPptxTemplate}=await import('../server/template-pptx.js');
const {action}=await import('../server/service.js');
const {readTemplate,listTemplates,prepareTemplate}=await import('../server/template-library.js');
const {canvasObjects}=await import('../server/canvas-document.js');
const execute=promisify(execFile);const fixture=path.resolve('test-results/pptx-template-fixtures');
before(async()=>{await execute(await localPython(),[path.resolve('test/template-pptx-fixtures.py'),fixture],{timeout:30000});});
after(()=>fs.rm(process.env.CONTENT_STUDIO_HOME,{recursive:true,force:true}));
const preview=async name=>previewPptxTemplate({name,data:(await fs.readFile(path.join(fixture,name))).toString('base64')});

test('PPTX preview retains editable text, crops and groups without saving a template', {timeout:60000},async()=>{
  const result=await preview('original-template-samples.pptx');assert.equal(result.report.pages,3);assert.equal(result.report.images,1);assert.equal(result.report.groups,1);assert.equal(result.report.skipped,0);assert.ok(result.report.texts>=8);assert.ok(result.warnings.every(w=>w.message==='pptx_advanced_effects_approximated'));assert.ok(result.warnings.some(w=>w.message==='pptx_advanced_effects_approximated'));assert.equal((await listTemplates({tab:'mine'})).templates.length,0);
  const image=canvasObjects(result.pages[1].canvas).find(o=>o.type==='Image');assert.ok(image.cropX>0&&image.cropY>0);const group=result.pages[2].canvas.objects.find(o=>o.type==='Group');assert.equal(group.angle,5);assert.ok(group.objects.some(o=>o.type==='Textbox'));
  const entry=await commitPptxTemplate({importId:result.importId,name:'Imported design deck'});const stored=await readTemplate(entry.id);assert.equal(stored.variants.length,3);assert.ok(stored.variants[0].canvas.objects.some(o=>o.type==='Textbox'));
  const target=await action('canvas_new',{title:'New title'});
  const prepared=await prepareTemplate(target,{templateId:entry.id,variantId:'pptx-0',measure:false});
  assert.equal(prepared.draft.slides[0].title,'New title');
  assert.ok(canvasObjects(prepared.pages[0].canvas).some(o=>o.text==='New title'));
});

test('Landscape retains 16:9, warns about unsupported tables and rejects invalid files', {timeout:60000},async()=>{
  const wide=await preview('wide-template.pptx');assert.deepEqual([wide.pages[0].canvas.width,wide.pages[0].canvas.height],[1920,1080]);assert.ok(!wide.warnings.some(w=>w.message==='pptx_original_ratio_preserved'));const nodes=canvasObjects(wide.pages[0].canvas);assert.ok(nodes.every(o=>o.left>=0&&o.top>=0));
  const unsupported=await preview('unsupported-template.pptx');assert.ok(unsupported.report.skipped>0);assert.ok(unsupported.warnings.some(w=>w.message==='pptx_unsupported_elements_skipped'));
  const count=(await listTemplates()).templates.length;await assert.rejects(previewPptxTemplate({data:Buffer.from('not-a-pptx').toString('base64')}),{message:"choose_a_valid_pptx"});await assert.rejects(previewPptxTemplate({data:'A'.repeat(17*1024*1024)}),{message:"invalid_pptx_data_or_size"});assert.equal((await listTemplates()).templates.length,count);
});

test('A 4:3 PPTX preserves its ratio and sorts first for that target ratio', {timeout:60000}, async()=>{
  const source=await preview('landscape-4-3.pptx');
  assert.deepEqual([source.pages[0].canvas.width,source.pages[0].canvas.height],[1080,810]);
  assert.ok(!source.warnings.some(w=>w.message==='pptx_original_ratio_preserved'));
  const saved=await commitPptxTemplate({importId:source.importId,name:'Landscape import'});
  assert.equal((await listTemplates({ratio:'4:3'})).templates[0].id,saved.id);
  assert.notEqual((await listTemplates({ratio:'3:4'})).templates[0].id,saved.id);
});

test('DrawingML curves and fills retain transparency, and substitute fonts fit the original bounds', {timeout:60000},async()=>{
  const p=await preview('drawingml-template.pptx'),nodes=canvasObjects(p.pages[0].canvas);
  assert.equal(p.report.skipped,0);assert.equal(p.report.images,1);assert.ok(p.report.fontSubstitutions['Original Test Display Font']);
  const curve=nodes.find(o=>o.type==='Path');assert.ok(curve.path.some(c=>c[0]==='C'));assert.equal(curve.strokeDashArray,undefined);
  assert.equal(nodes.find(o=>o.type==='Image').opacity,.5);
  const title=nodes.find(o=>o.binding==='title');assert.ok(title.fontSize<100);assert.ok(title.height<=173);assert.ok(!p.warnings.some(w=>w.message==='pptx_replacement_font_overflow'));
});

test('Downscaling large images updates pixel crop coordinates while preserving the frame', {timeout:60000},async()=>{
  const p=await preview('large-picture-template.pptx'),o=canvasObjects(p.pages[0].canvas).find(o=>o.type==='Image'),asset=p.pages[0].assets[JSON.stringify(o.assetRef)];
  assert.equal(asset.width,1600);assert.ok(Math.abs(o.cropX-160)<1);assert.ok(o.cropX+o.width<=asset.width);assert.ok(Math.abs(o.width*o.scaleX-864)<1);assert.equal(p.report.skipped,0);
});

test('Negative margins crop the sprite and positive margins preserve rotated inset frames', {timeout:60000},async()=>{
  const p=await preview('sprite-fill-template.pptx'),nodes=canvasObjects(p.pages[0].canvas);
  assert.equal(p.report.skipped,0);
  const sprite=nodes.find(o=>o.name==='Sprite fill');
  assert.ok(Math.abs(sprite.cropX-220)<.01);assert.ok(Math.abs(sprite.cropY-400/3)<.01);
  assert.ok(Math.abs(sprite.width-160)<.01);assert.ok(Math.abs(sprite.height-400/3)<.01);
  assert.ok(Math.abs(sprite.width*sprite.scaleX-432)<.01);assert.ok(Math.abs(sprite.height*sprite.scaleY-288)<.01);
  const inset=nodes.find(o=>o.name==='Inset fill');
  assert.equal(inset.angle,90);assert.equal(inset.cropX,60);assert.equal(inset.cropY,0);
  assert.ok(Math.abs(inset.width*inset.scaleX-345.6)<.01);assert.ok(Math.abs(inset.height*inset.scaleY-230.4)<.01);
  assert.ok(Math.abs(inset.left-475.2)<.01);assert.ok(Math.abs(inset.top-835.2)<.01);
});
