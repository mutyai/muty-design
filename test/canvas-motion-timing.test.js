import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import sharp from 'sharp';
import {normalizeCanvasDocument} from '../server/canvas-document.js';
import {slideHasMotion} from '../server/render.js';

test('Editable element timing changes animated WebP frames but preserves static output',async t=>{
  const box={id:'subject',type:'Rect',width:160,height:160,left:0,top:0,fill:'#e60000',
    motionStartMs:250,motionEndMs:650,originX:'left',originY:'top'};
  const hidden={...box,id:'hidden',visible:false,fill:'#0000ff',motionStartMs:0,motionEndMs:650};
  const invalid={...box,id:'invalid',left:220,motionStartMs:1000,motionEndMs:200};
  const doc=normalizeCanvasDocument({version:1,width:1080,height:1440,background:'#ffffff',objects:[hidden,box,invalid]});
  assert.equal(doc.objects[1].motionEndMs,650);
  assert.ok(!Object.hasOwn(doc.objects[2],'motionStartMs'));
  assert.ok(slideHasMotion({}, {canvas:doc}));
  assert.equal(slideHasMotion({}, {canvas:{objects:[{visible:false,objects:[box]}]}}),false);
  const browser=await chromium.launch({channel:'chrome',headless:true});
  t.after(()=>browser.close());
  const page=await browser.newPage();
  await page.addScriptTag({path:'node_modules/fabric/dist/index.min.js'});
  const runtime=(await readFile('web/canvas-runtime.js','utf8')).replace('export function','function');
  const motion=(await readFile('cloud/motion-export.js','utf8')).replace('export async function','async function');
  await page.addScriptTag({content:runtime+'\n'+motion+'\nwindow.runtime=createCanvasRuntime(fabric);window.animatedPage=animatedPage;'});
  const output=await page.evaluate(async doc=>{
    const canvas=new fabric.StaticCanvas(document.createElement('canvas'),{width:320,height:320});
    await runtime.load(canvas,doc,()=>{}, {autoplay:false});
    const render=()=>{canvas.renderAll();return Array.from(canvas.getContext().getImageData(30,30,1,1).data);};
    const pixels=[render()];
    for(const ms of [100,350,650]){await runtime.drawMotion(canvas,ms,{timed:true});pixels.push(render());}
    runtime.stopMotion(canvas);
    pixels.push(render());
    const blob=await animatedPage(runtime,fabric,doc,()=>{});
    return {pixels,bytes:Array.from(new Uint8Array(await blob.arrayBuffer()))};
  },doc);
  assert.deepEqual(output.pixels,[[230,0,0,255],[255,255,255,255],[230,0,0,255],[255,255,255,255],[230,0,0,255]]);
  const bytes=Buffer.from(output.bytes);
  const metadata=await sharp(bytes,{animated:true}).metadata();
  assert.equal(metadata.format,'webp');
  const frames=await Promise.all([0,Math.floor(metadata.pages/2),metadata.pages-1].map(page=>
    sharp(bytes,{page}).extract({left:20,top:20,width:1,height:1}).removeAlpha().raw().toBuffer()
  ));
  const white=p=>p.every(channel=>channel>245);
  assert.ok(white(frames[0])&&white(frames[2]),'Background visible before and after the event');
  assert.ok(frames[1][0]>210&&frames[1][1]<20&&frames[1][2]<20,'The object appears in the exported frames');
});
