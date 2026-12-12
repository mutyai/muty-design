import {MAX_CANVAS_EDGE} from '../web/canvas-limits.js';
import sharp from 'sharp';
import {encodeAnimation} from './animated-image.js';
import {launchRenderBrowser} from './runtime-dependencies.js';
import fs from 'node:fs/promises';
import path from 'node:path';

import { pluginRoot } from './paths.js';
import { canvasAsset, canvasObjects, normalizeCanvasDocument } from './canvas-document.js';
let scripts;
export async function canvasScripts() {
  return scripts ||= Promise.all([fs.readFile(path.join(pluginRoot, 'node_modules/fabric/dist/index.min.js'), 'utf8'), fs.readFile(path.join(pluginRoot, 'web/canvas-runtime.js'), 'utf8')]);
}
// A browser per render batch is closed in finally, including failed and cancelled exports.
export async function renderCanvasPages(project, slides, outputs, {width:requestedWidth,resolveAsset=ref=>canvasAsset(project,ref),animationOutputs=[]}={}) {
  if(requestedWidth!==undefined&&(!Number.isInteger(requestedWidth)||requestedWidth<160||requestedWidth>MAX_CANVAS_EDGE))throw Error('invalid_render_width');
  const browser = await launchRenderBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 1080, height: 1440 }, deviceScaleFactor: 1 });
    if (animationOutputs.some(Boolean)) {
      // ImageDecoder needs a secure context. Serve the blank page entirely inside Playwright.
      const address = 'http://127.0.0.1/render-canvas';
      await page.route(address, route => route.fulfill({contentType:'text/html', body:'<!doctype html><body></body>'}));
      await page.goto(address);
    }
    const [fabric, runtime] = await canvasScripts();
    await page.addScriptTag({ content: fabric });
    await page.addScriptTag({ content: runtime.replace(/^export /gm, '') + '\nwindow.canvasRuntime = createCanvasRuntime(window.fabric);' });
    // Keep only a bounded set of assets from the preceding page in this export.
    const reusable = new Map();
    const maxReusableChars = 8 * 1024 * 1024;
    for (let i = 0; i < slides.length; i++) {
      const doc = normalizeCanvasDocument(slides[i].canvas), assets = {};
      const width = requestedWidth ?? doc.width;
      for (const object of canvasObjects(doc)) {
        if (object.type !== 'Image') continue;
        const key = JSON.stringify(object.assetRef);
        assets[key] ??= reusable.get(key) ?? await resolveAsset(object.assetRef);
      }
      reusable.clear();
      let size = 0;
      for (const [key, asset] of Object.entries(assets)) {
        if (size + asset.dataUrl.length > maxReusableChars) continue;
        reusable.set(key, asset);
        size += asset.dataUrl.length;
      }
      const data = await page.evaluate(async ({ doc, assets, width, animated }) => {
        // Fabric's cached drawing surfaces can lose unchanged decorations after
        // successive load/export cycles. Reuse the browser, isolate each canvas.
        if(window.exportCanvas){canvasRuntime.stopMotion(window.exportCanvas);await window.exportCanvas.dispose();}
        const element=document.createElement('canvas');element.id='canvas';document.body.replaceChildren(element);
        window.exportCanvas=new fabric.StaticCanvas(element,{width:doc.width,height:doc.height,enableRetinaScaling:false});
        exportCanvas.setDimensions({width,height:Math.round(width*doc.height/doc.width)});
        exportCanvas.setViewportTransform([width/doc.width,0,0,width/doc.width,0,0]);
        await canvasRuntime.load(exportCanvas, doc, (ref) => {
          const asset=assets[JSON.stringify(ref)];
          return Promise.resolve(animated?asset:{dataUrl:asset.dataUrl});
        },{autoplay:false,decodeMotion:animated});
        exportCanvas.renderAll();
        return exportCanvas.toDataURL({ format: 'png', multiplier: 1, enableRetinaScaling: false });
      }, { doc, assets, width, animated:!!animationOutputs[i] });
      await fs.mkdir(path.dirname(outputs[i]||animationOutputs[i]),{recursive:true});
      if(outputs[i])await fs.writeFile(outputs[i],Buffer.from(data.split(',')[1],'base64'));
      if(animationOutputs[i]){
        const duration=await page.evaluate(()=>canvasRuntime.motionDuration(exportCanvas));
        if(!duration)throw Error('animation_has_no_playable_frames');
        const motionWidth=Math.min(width,720),height=Math.round(motionWidth*doc.height/doc.width);
        const cycle=Math.min(duration,10000),frameCount=Math.max(2,Math.ceil(cycle*12/1000));
        const delay=Math.round(cycle/frameCount),frames=[];
        await page.evaluate(({motionWidth,height,scale})=>{
          exportCanvas.setDimensions({width:motionWidth,height});
          exportCanvas.setViewportTransform([scale,0,0,scale,0,0]);
        },{motionWidth,height,scale:motionWidth/doc.width});
        for(let frame=0;frame<frameCount;frame++){
          const image=await page.evaluate(async time=>{
            await canvasRuntime.drawMotion(exportCanvas,time,{timed:true});
            exportCanvas.renderAll();
            return exportCanvas.toDataURL({format:'png'});
          },frame*delay);
          frames.push(await sharp(Buffer.from(image.split(',')[1],'base64')).ensureAlpha().raw().toBuffer());
        }
        await fs.writeFile(animationOutputs[i],await encodeAnimation(frames,motionWidth,height,Array(frameCount).fill(delay)));
      }
    }
  } finally { await browser.close(); }
}

// Measure with the same browser fonts and Fabric line-breaking rules used by editor/export.
export async function fitTemplateDocuments(pages) {
  const browser=await launchRenderBrowser();
  try {
    const page=await browser.newPage();
    const [fabric,runtime]=await canvasScripts();await page.addScriptTag({content:fabric});
    await page.addScriptTag({content:runtime.replace(/^export /gm,'')+'\nwindow.canvasRuntime = createCanvasRuntime(window.fabric);'});
    return await page.evaluate(async pages=>{
      await canvasRuntime.loadTextFonts(pages.flatMap(page=>page.canvas.objects));
      const walk=nodes=>nodes.flatMap(o=>[o,...(o.objects?walk(o.objects):[])]);
      for(const page of pages){page.warnings=[];const nodes=walk(page.canvas.objects);
        for(const slot of page.slots.filter(s=>s.field!=='image')){
          const o=nodes.find(o=>o.id===slot.objectId);if(!o||!o.text)continue;
          const {type,styles,...options}=o;
          const text=new fabric.Textbox(o.text,{...options,styles:fabric.util.stylesFromArray(styles||[],o.text),objectCaching:false}),maxHeight=slot.height||o.height,min=slot.minFontSize||(slot.field==='source'?8:slot.field==='title'?36:slot.field==='body'?24:16);
          const orphan=()=>text.textLines.some((line,i)=>text._styleMap?.[i]?.offset>0&&(/^[\uff0c\u3002\uff01\uff1f\u3001\uff1b\uff1a\uff09\u300b\u3011\u3009\u300d\u300f…,.!?;:)\]}]+$/.test(line.trim())||slot.minLastLine&&line.trim().length<slot.minLastLine));
          while((text.height>maxHeight+1||orphan())&&text.fontSize>min){const next=Math.max(min,text.fontSize-1),ratio=next/text.fontSize;for(const row of Object.values(text.styles))for(const style of Object.values(row))if(style.fontSize)style.fontSize*=ratio;text.set('fontSize',next);text.initDimensions();}
          o.fontSize=text.fontSize;o.height=text.height;o.styles=fabric.util.stylesToArray(text.styles,text.text);
          if(text.height>maxHeight+2)page.warnings.push({objectId:o.id,field:slot.field,severity:'error',message:slot.field==='title'?'template_title_overflow':slot.field==='body'?'template_body_overflow':'template_text_overflow'});
          text.dispose();
        }
      }return pages;
    },structuredClone(pages));
  } finally {await browser.close();}
}
