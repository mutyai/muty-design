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
async function fixture(){const p=await action('creation_new');p.creation={prompt:'参考家居图，三页水彩手绘MacBook宣传图',pageCount:3};return p;}
async function sheet(){return sharp({create:{width:1200,height:900,channels:3,background:'#db5031'}}).png().toBuffer();}
test('三页共享一次内容规划和一次素材生成，引用图片传至生图，缓存重试不再调用模型',{timeout:60000},async()=>{
 const p=await fixture(),reference=path.join(process.env.CONTENT_STUDIO_HOME,'ref.png');await fs.writeFile(reference,await sheet());p.sources=[{id:'ref',images:[reference],content:'',title:'风格参考'}];p.selectedSourceIds=['ref'];
 let plans=0,images=0;
 const options={runner:async a=>{plans++;assert.equal(a.reasoningEffort,'low');assert.deepEqual(a.images,[reference]);return structuredClone(plan);},imageGenerator:async(p,a,s,o)=>{images++;assert.equal(o.assetOnly,true);assert.deepEqual(o.referenceImages,[reference]);assert.match(a.prompt,/银色MacBook/);assert.doesNotMatch(a.prompt,/一只鸟/);return {image:{data:(await sheet()).toString('base64')}};}};
 const result=await renderQuickDesign(p,undefined,options);assert.equal(plans,1);assert.equal(images,1);assert.equal(result.metrics.artworkCount,7);assert.equal(result.pages.length,3);
 assert.deepEqual(result.pages.map(p=>p.canvas.objects.filter(o=>o.type==='Image').length),[1,3,3]);
 await renderQuickDesign(p,undefined,options);assert.equal(plans,1);assert.equal(images,1);
 const adjusted=structuredClone(plan);adjusted.pages[1].layout='cards';adjusted.pages[0].kicker='另一套排版';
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
 for(const request of ['Create an editable travel guide for Xishuangbanna.', '请做一篇小红书旅行图文，标题和正文使用英文。']){
  const project=await fixture();
  project.creation.prompt=request;
  const inspected=new Error('Model request inspected');
  await assert.rejects(renderQuickDesign(project,undefined,{runner:async ({prompt})=>{
   const [instructions,input]=prompt.split('\n');
   assert.match(instructions,/platform-neutral editable post/);
   assert.match(instructions,/only when the user explicitly names a publishing platform/);
   assert.match(instructions,/language the user explicitly requests.*Otherwise use the main language of the creative brief/);
   assert.doesNotMatch(instructions,/小红书|Xiaohongshu/i);
   assert.equal(JSON.parse(input).request,request);
   throw inspected;
  }}),error=>error===inspected);
 }
});
test('Agent Loop 可直接提供内容计划，内部不再启动文案模型；页数与来源仍严格校验',{timeout:60000},async()=>{
 const p=await fixture();let images=0;const result=await renderQuickDesign(p,undefined,{designPlan:plan,runner:async()=>{throw Error('不应调用文案模型');},imageGenerator:async()=>{images++;return {image:{data:(await sheet()).toString('base64')}};}});assert.equal(result.metrics.planCalls,0);assert.equal(images,1);
 const invalid=structuredClone(plan);invalid.pages[0].sourceIds=['unknown'];await assert.rejects(renderQuickDesign(p,undefined,{designPlan:invalid}),/不存在/);
 p.creation.pageCount=2;await assert.rejects(renderQuickDesign(p,undefined,{designPlan:plan}),/页数/);
});
test('大量资料及明确模板仍走完整工作流，旧生成器图层修复覆盖不透明背景',async()=>{
 const p=await fixture();assert.equal(canQuickDesign(p),true);p.creation.templateId='magazine';assert.equal(canQuickDesign(p),false);delete p.creation.templateId;p.sources=[{id:'s',content:'x'.repeat(60001),images:[]}];p.selectedSourceIds=['s'];assert.equal(canQuickDesign(p),false);
 const canvas={objects:[{type:'Image',id:'art'},{type:'Rect',id:'paper'},{type:'Textbox',id:'copy'}]};orderGeneratedLayers(canvas);assert.deepEqual(canvas.objects.map(o=>o.id),['paper','art','copy']);
});
test('正式服务可从空资料直接生成并导出可编辑稿件，不需要独立大纲任务',{timeout:60000},async()=>{
 let p=await action('creation_new');p=await action('creation_save',{id:p.id,revision:p.revision,prompt:'三页纯文字可编辑图文，不生图',pageCount:3});
 const native=structuredClone(plan);for(const page of native.pages){page.imageBrief='';for(const b of page.blocks)b.imageBrief='';}
 p=await action('quick_design',{id:p.id,revision:p.revision,designPlan:native});
 for(let i=0;p.job.status==='running'&&i<100;i++){await new Promise(r=>setTimeout(r,50));p=await action('get',{id:p.id});}
 assert.equal(p.job.status,'completed',p.job.error);assert.equal(p.job.timing.planCalls,0);assert.equal(p.job.timing.artworkBatches,0);assert.equal(p.outline.stage,'done');assert.equal(p.draft.slides.length,3);assert.ok(p.draft.slides.every(s=>s.canvas));
 p=await action('save',{id:p.id,revision:p.revision});assert.ok((await fs.stat(path.join(p.exportPath,'01.png'))).size>1000);
});
test('模型生成的三行封面文案自适应，先测量而非重新调用模型修复',{timeout:60000},async()=>{
 const p=await fixture(),copy=structuredClone(plan);for(const page of copy.pages){page.imageBrief='';for(const b of page.blocks)b.imageBrief='';}
 copy.pages[0].blocks=[{heading:'给灵感一个开始',body:'把想学的、想做的、想表达的，\n一点点变成眼前的作品。',imageBrief:''}];
 const result=await renderQuickDesign(p,undefined,{designPlan:copy,runner:async()=>{throw Error('不能通过模型重试排版');}});assert.equal(result.draft.slides.length,3);assert.equal(result.metrics.planCalls,0);assert.equal(result.metrics.artworkCalls,0);
});
test('主插画与原生手绘图解组合保留三页完整文案，图解元素独立编辑',{timeout:60000},async()=>{
 const p=await fixture();let count=0;const result=await renderQuickDesign(p,undefined,{designPlan:efficientDesignFixture,imageGenerator:async()=>{count++;return {image:{data:(await sheet()).toString('base64')}};}});
 assert.equal(count,1);assert.equal(result.metrics.artworkCount,1);assert.equal(result.draft.slides.length,3);assert.deepEqual(result.draft.slides.map(s=>s.body),plan.pages.map(p=>p.blocks.map(b=>[b.heading,b.body].filter(Boolean).join('\n')).join('\n')));assert.ok(result.pages.slice(1).every(p=>p.canvas.objects.filter(o=>o.type==='Rect').length>15));
});
test('高分辨率高纹理主插画自动适配素材预算，图片尺寸与实际文件一致',{timeout:60000},async()=>{
 const p=await fixture(),bytes=await sharp(randomBytes(1600*1200*3),{raw:{width:1600,height:1200,channels:3}}).png().toBuffer();assert.ok(bytes.length>3*1024*1024);
 const result=await renderQuickDesign(p,undefined,{designPlan:efficientDesignFixture,imageGenerator:async()=>({image:{data:bytes.toString('base64')}})});
 const image=result.pages[0].canvas.objects.find(o=>o.type==='Image'),asset=result.pages[0].assets[JSON.stringify(image.assetRef)],actual=Buffer.from(asset.dataUrl.split(',')[1],'base64'),meta=await sharp(actual).metadata();assert.ok(actual.length<=3*1024*1024);assert.equal(image.width,meta.width);assert.equal(image.height,meta.height);
 p.draft=await materializeTemplate(p,result);const folder=path.join(process.env.CONTENT_STUDIO_HOME,'mixed-pages');await renderDraft(p,folder);
 for(const name of ['01.png','02.png','03.png']){const ring=await sharp(path.join(folder,name)).extract({left:125,top:20,width:60,height:60}).removeAlpha().raw().toBuffer();let blue=0;for(let i=0;i<ring.length;i+=3)if(ring[i]<200&&ring[i+2]>ring[i]+15)blue++;assert.ok(blue>100,'pages without images must retain the common frame too');}
});
