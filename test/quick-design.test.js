import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import {randomBytes} from 'node:crypto';
process.env.CONTENT_STUDIO_HOME=await fs.mkdtemp(path.join(os.tmpdir(),'muty-quick-'));
const {action}=await import('../server/service.js');
const {renderQuickDesign,canQuickDesign}=await import('../server/quick-design.js');
const {renderCanvasPages}=await import('../server/render-canvas.js');
const {renderDraft}=await import('../server/render.js');
const {materializeTemplate}=await import('../server/template-library.js');
const {orderGeneratedLayers}=await import('../server/outline-design.js');
after(()=>fs.rm(process.env.CONTENT_STUDIO_HOME,{recursive:true,force:true}));
import {quickDesignFixture as plan} from './quick-design-fixture.js';
import {efficientDesignFixture} from './efficient-design-fixture.js';
async function fixture(){const p=await action('creation_new');p.creation={prompt:'Create a three-page watercolor MacBook promotion using the home photo',pageCount:3};return p;}
async function sheet(){return sharp({create:{width:1200,height:900,channels:3,background:'#db5031'}}).png().toBuffer();}
test('Three pages share one plan and artwork call, and retries reuse cached assets',{timeout:60000},async()=>{
 const p=await fixture(),reference=path.join(process.env.CONTENT_STUDIO_HOME,'ref.png');await fs.writeFile(reference,await sheet());p.sources=[{id:'ref',images:[reference],content:'',title:'Style reference'}];p.selectedSourceIds=['ref'];
 let plans=0,images=0;
 const options={runner:async a=>{plans++;assert.equal(a.reasoningEffort,'low');assert.deepEqual(a.images,[reference]);return structuredClone(plan);},imageGenerator:async(p,a,s,o)=>{images++;assert.equal(o.assetOnly,true);assert.deepEqual(o.referenceImages,[reference]);assert.match(a.prompt,/Silver MacBook/);assert.doesNotMatch(a.prompt,/a bird/);return {image:{data:(await sheet()).toString('base64')}};}};
 const result=await renderQuickDesign(p,undefined,options);assert.equal(plans,1);assert.equal(images,1);assert.equal(result.metrics.artworkCount,7);assert.equal(result.pages.length,3);
 assert.deepEqual(result.pages.map(p=>p.canvas.objects.filter(o=>o.type==='Image').length),[1,3,3]);
 await renderQuickDesign(p,undefined,options);assert.equal(plans,1);assert.equal(images,1);
 const adjusted=structuredClone(plan);adjusted.pages[1].layout='cards';adjusted.pages[0].kicker='Other layout';
 const reused=await renderQuickDesign(p,undefined,{...options,designPlan:adjusted});
 assert.equal(reused.metrics.artworkCalls,0);assert.equal(images,1);
 for(const page of result.pages){const objects=page.canvas.objects,firstImage=objects.findIndex(o=>o.type==='Image'),lastImage=objects.findLastIndex(o=>o.type==='Image');assert.ok(objects.slice(0,firstImage).every(o=>o.type!=='Textbox'));assert.ok(objects.slice(lastImage+1).every(o=>o.type==='Textbox'));assert.ok(objects.filter(o=>o.type==='Image').every(o=>!o.locked));assert.ok(objects.some(o=>o.binding==='title'));}
 // Pixel-level regression: actual exported artwork must be visible, not merely
 // an Image node hidden behind an opaque paper shape.
 const outputs=result.pages.map((_,i)=>path.join(process.env.CONTENT_STUDIO_HOME,`render-${i}.png`));
 await renderCanvasPages(p,result.draft.slides,outputs,{resolveAsset:ref=>Promise.resolve(result.pages.flatMap(p=>Object.entries(p.assets)).find(([key])=>key===JSON.stringify(ref))[1])});
 for(const output of outputs){const {data}=await sharp(output).removeAlpha().raw().toBuffer({resolveWithObject:true});let red=0;for(let i=0;i<data.length;i+=3)if(data[i]>180&&data[i+1]<110&&data[i+2]<100)red++;assert.ok(red>20000,'export must show actual artwork pixels');const ring=await sharp(output).extract({left:125,top:20,width:60,height:60}).removeAlpha().raw().toBuffer();let blue=0;for(let i=0;i<ring.length;i+=3)if(ring[i]<200&&ring[i+2]>ring[i]+15)blue++;assert.ok(blue>100,'each exported page must retain the shared notebook rings');}
});
test('quick planning keeps the original language and platform requirements in the model request',async()=>{
 for(const request of ['Create an editable travel guide for Xishuangbanna.', '\u8bf7\u505a\u4e00\u7bc7\u5c0f\u7ea2\u4e66\u65c5\u884c\u56fe\u6587，\u6807\u9898\u548c\u6b63\u6587\u4f7f\u7528\u82f1\u6587\u3002']){
  const project=await fixture();
  project.creation.prompt=request;
  const inspected=new Error('Model request inspected');
  await assert.rejects(renderQuickDesign(project,undefined,{runner:async ({prompt,schema})=>{
   for(const shape of [schema.properties.style,schema.properties.pages.items]){
     assert.deepEqual([...shape.required].sort(),Object.keys(shape.properties).sort());
   }
   const [instructions,input]=prompt.split('\n');
   assert.match(instructions,/platform-neutral editable post/);
   assert.match(instructions,/only when the user explicitly names a publishing platform/);
   assert.match(instructions,/language the user explicitly requests.*Otherwise use the main language of the creative brief/);
   assert.doesNotMatch(instructions,/\u5c0f\u7ea2\u4e66|Xiaohongshu/i);
   assert.equal(JSON.parse(input).request,request);
   throw inspected;
  }}),error=>error===inspected);
 }
});
test('The agent can supply the plan directly, with page count and sources still validated',{timeout:60000},async()=>{
 const p=await fixture();let images=0;const result=await renderQuickDesign(p,undefined,{designPlan:plan,runner:async()=>{throw Error('The copy model should never run');},imageGenerator:async()=>{images++;return {image:{data:(await sheet()).toString('base64')}};}});assert.equal(result.metrics.planCalls,0);assert.equal(images,1);
 const invalid=structuredClone(plan);invalid.pages[0].sourceIds=['unknown'];await assert.rejects(renderQuickDesign(p,undefined,{designPlan:invalid}),{message:"post_references_missing_source"});
 p.creation.pageCount=2;await assert.rejects(renderQuickDesign(p,undefined,{designPlan:plan}),{message:"design_page_count_mismatch"});
});
test('Large sources and explicit templates use the full workflow, and legacy repair handles opaque layers',async()=>{
 const p=await fixture();assert.equal(canQuickDesign(p),true);p.creation.templateId='magazine';assert.equal(canQuickDesign(p),false);delete p.creation.templateId;p.sources=[{id:'s',content:'x'.repeat(60001),images:[]}];p.selectedSourceIds=['s'];assert.equal(canQuickDesign(p),false);
 const canvas={objects:[{type:'Image',id:'art'},{type:'Rect',id:'paper'},{type:'Textbox',id:'copy'}]};orderGeneratedLayers(canvas);assert.deepEqual(canvas.objects.map(o=>o.id),['paper','art','copy']);
});
test('The service generates and exports an editable draft from an idea without a separate outline job',{timeout:60000},async()=>{
 let p=await action('creation_new');p=await action('creation_save',{id:p.id,revision:p.revision,prompt:'Make a three-page editable post using text only',pageCount:3});
 const native=structuredClone(plan);for(const page of native.pages){page.imageBrief='';for(const b of page.blocks)b.imageBrief='';}
 p=await action('quick_design',{id:p.id,revision:p.revision,designPlan:native});
 for(let i=0;p.job.status==='running'&&i<100;i++){await new Promise(r=>setTimeout(r,50));p=await action('get',{id:p.id});}
 assert.equal(p.job.status,'completed',p.job.error);assert.equal(p.job.timing.planCalls,0);assert.equal(p.job.timing.artworkBatches,0);assert.equal(p.outline.stage,'done');assert.equal(p.draft.slides.length,3);assert.ok(p.draft.slides.every(s=>s.canvas));
 p=await action('save',{id:p.id,revision:p.revision});assert.ok((await fs.stat(path.join(p.exportPath,'01.png'))).size>1000);
});
test('Three lines of model-generated cover copy fit through measurement without a retry call',{timeout:60000},async()=>{
 const p=await fixture(),copy=structuredClone(plan);for(const page of copy.pages){page.imageBrief='';for(const b of page.blocks)b.imageBrief='';}
 copy.pages[0].blocks=[{heading:'Start from an idea',body:'Take what you want to learn,\nand make it into something real.',imageBrief:''}];
 const result=await renderQuickDesign(p,undefined,{designPlan:copy,runner:async()=>{throw Error('Layout must not call the model again');}});assert.equal(result.draft.slides.length,3);assert.equal(result.metrics.planCalls,0);assert.equal(result.metrics.artworkCalls,0);
});
test('Illustrations and native diagrams preserve all three pages of copy and remain editable',{timeout:60000},async()=>{
 const p=await fixture();let count=0;const result=await renderQuickDesign(p,undefined,{designPlan:efficientDesignFixture,imageGenerator:async()=>{count++;return {image:{data:(await sheet()).toString('base64')}};}});
 assert.equal(count,1);assert.equal(result.metrics.artworkCount,1);assert.equal(result.draft.slides.length,3);assert.deepEqual(result.draft.slides.map(s=>s.body),plan.pages.map(p=>p.blocks.map(b=>[b.heading,b.body].filter(Boolean).join('\n')).join('\n')));assert.ok(result.pages.slice(1).every(p=>p.canvas.objects.filter(o=>o.type==='Rect').length>15));
});
test('High-resolution artwork stays within the asset budget and matches file dimensions',{timeout:60000},async()=>{
 const p=await fixture(),bytes=await sharp(randomBytes(1600*1200*3),{raw:{width:1600,height:1200,channels:3}}).png().toBuffer();assert.ok(bytes.length>3*1024*1024);
 const result=await renderQuickDesign(p,undefined,{designPlan:efficientDesignFixture,imageGenerator:async()=>({image:{data:bytes.toString('base64')}})});
 const image=result.pages[0].canvas.objects.find(o=>o.type==='Image'),asset=result.pages[0].assets[JSON.stringify(image.assetRef)],actual=Buffer.from(asset.dataUrl.split(',')[1],'base64'),meta=await sharp(actual).metadata();assert.ok(actual.length<=3*1024*1024);assert.equal(image.width,meta.width);assert.equal(image.height,meta.height);
 p.draft=await materializeTemplate(p,result);const folder=path.join(process.env.CONTENT_STUDIO_HOME,'mixed-pages');await renderDraft(p,folder);
 for(const name of ['01.png','02.png','03.png']){const ring=await sharp(path.join(folder,name)).extract({left:125,top:20,width:60,height:60}).removeAlpha().raw().toBuffer();let blue=0;for(let i=0;i<ring.length;i+=3)if(ring[i]<200&&ring[i+2]>ring[i]+15)blue++;assert.ok(blue>100,'pages without images must retain the common frame too');}
});
