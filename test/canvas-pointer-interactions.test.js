import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import {chromium} from 'playwright';import sharp from 'sharp';
test('Pointer input supports clicking, double-click editing, dragging and box selection',{timeout:30000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{const page=await browser.newPage({viewport:{width:900,height:800}});await page.setContent('<div id="wrap" style="padding:40px;width:600px;height:600px"><canvas id="c"></canvas></div>');await page.addScriptTag({path:'node_modules/fabric/dist/index.min.js'});await page.addScriptTag({content:(await fs.readFile('web/canvas-tools.js','utf8'))+';window.Tools=CanvasTools;'});
 await page.evaluate(()=>{const c=window.c=new fabric.Canvas('c',{width:600,height:600});const t=window.t=new fabric.Textbox('Editable text',{originX:'left',originY:'top',left:70,top:80,width:240,fontSize:28});const r=window.r=new fabric.Rect({originX:'left',originY:'top',left:360,top:300,width:80,height:80,fill:'blue'});const bg=new fabric.Rect({originX:'left',originY:'top',left:0,top:0,width:600,height:600,fill:"#fafafa",role:"background"});bg.role="background";c.add(bg,t,r);const tools=Object.create(Tools.prototype);Object.assign(tools,{e:{canvas:c,loading:false,lockedJob:()=>false},el:()=>document.querySelector('#wrap'),inspector(){},clearSelection(){c.discardActiveObject();c.requestRenderAll();}});tools.bindMarquee();c.requestRenderAll();});
 await page.addStyleTag({path:'web/canvas.css'});
 const box=await page.locator('.upper-canvas').boundingBox();const x=box.x,y=box.y;
 await page.mouse.click(x+120,y+96);assert.equal(await page.evaluate(()=>c.getActiveObject()===t),true,'A click selects text');
 await page.waitForTimeout(550);await page.mouse.dblclick(x+120,y+96,{delay:80});assert.equal(await page.evaluate(()=>t.isEditing),true,'A double-click starts editing');await page.evaluate(()=>{t.exitEditing();c.discardActiveObject();});
 await page.mouse.move(x+110,y+95);await page.mouse.down();await page.mouse.move(x+140,y+125,{steps:8});await page.mouse.up();assert.ok(await page.evaluate(()=>t.left>80),'Dragging still works');await page.evaluate(()=>c.discardActiveObject());
 await page.mouse.move(x-20,y-20);await page.mouse.down();await page.mouse.move(x+470,y+430,{steps:10});
 assert.deepEqual(await page.locator('.cs-marquee').evaluate(el=>{
   const style=getComputedStyle(el);
   return [style.backgroundColor,style.borderTopStyle,style.borderTopWidth];
 }),['rgba(0, 0, 0, 0)','dashed','1px']);
 await page.mouse.up();assert.equal(await page.evaluate(()=>c.getActiveObjects().length),2,'Dragging over the margin selects two elements');
 await page.mouse.click(x+540,y+540);assert.equal(await page.evaluate(()=>c.getActiveObject()?.role),'background','Click the background to select it');await page.evaluate(()=>c.discardActiveObject());await page.mouse.move(x+50,y+60);await page.mouse.down();await page.mouse.move(x+470,y+430,{steps:10});await page.mouse.up();assert.equal(await page.evaluate(()=>c.getActiveObjects().length),2,'Drag across a blank canvas area to select elements');
 }finally{await browser.close();}
});

test('Pointer input can click through transparent pixels, cycle overlapping layers and crop images',{timeout:30000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage();
  await page.setContent('<div id="wrap" tabindex="0"><canvas id="c"></canvas></div><svg id="selection-outline"></svg>');
  await page.addScriptTag({path:'node_modules/fabric/dist/index.min.js'});
  const runtime=(await fs.readFile('web/canvas-runtime.js','utf8')).replace('export function','function');
  await page.addScriptTag({content:runtime+'\n'+await fs.readFile('web/canvas-tools.js','utf8')+'\nwindow.Tools=CanvasTools;window.runtime=createCanvasRuntime(fabric);'});
  await page.evaluate(()=>{
   window.c=new fabric.Canvas('c',{width:550,height:450,preserveObjectStacking:true,targetFindTolerance:3});
   const rect=(id,fill)=>new fabric.Rect({id,left:120,top:100,width:240,height:200,fill,originX:'left',originY:'top'});
   window.bottom=rect('bottom','#007650');window.middle=rect('middle','#2842d4');
   const source=Object.assign(document.createElement('canvas'),{width:240,height:200});
   const ctx=source.getContext('2d');ctx.fillStyle='#e60023';ctx.fillRect(95,10,145,185);
   window.photo=new fabric.FabricImage(source,{id:'photo',left:120,top:100,originX:'left',originY:'top',width:420,height:340,cornerRadius:6});
   for(const object of [bottom,middle,photo]){runtime.configure(object);c.add(object);}
   window.tools=Object.create(Tools.prototype);
   Object.assign(tools,{e:{canvas:c,runtime,loading:false,lockedJob:()=>false,index:0,project:{name:'Probe',draft:{slides:[{canvas:{width:550,height:450}}]}}},
    el:id=>document.getElementById(id==='canvas-wrap'?'wrap':id),inspector(){},clearSelection(){c.discardActiveObject();c.requestRenderAll();}});
   tools.bindMarquee();c.renderAll();
  });
  const box=await page.locator('.upper-canvas').boundingBox();
  const click=(x,y,options)=>page.mouse.click(box.x+x,box.y+y,options);
  const active=()=>page.evaluate(()=>c.getActiveObject()?.id);
  await click(155,158);assert.equal(await active(),'middle','Transparent pixels pass clicks to the rectangle below');
  await click(280,158);assert.equal(await active(),'photo');
  assert.deepEqual(await page.evaluate(()=>[photo.left,photo.top,photo.width,photo.height]),[120,100,240,200]);
  await page.keyboard.down('Meta');
  await click(280,158);assert.equal(await active(),'middle');
  await click(280,158);assert.equal(await active(),'bottom');
  await page.keyboard.up('Meta');
  await page.evaluate(()=>{middle.locked=true;runtime.configure(middle);c.discardActiveObject();});
  await click(155,158);assert.equal(await active(),'bottom');
  await click(280,158);assert.equal(await active(),'photo');
  const rotateAndCrop=async key=>{
   const p=await page.evaluate(key=>{
    const o=photo;
    o.setCoords();
    const p=o.oCoords[key];
    const sign=key==='ml'?1:-1;
    const angle=o.angle*Math.PI/180;
    return {x:p.x,y:p.y,dx:44*sign*Math.cos(angle),dy:44*sign*Math.sin(angle)};
   },key);
   await page.mouse.move(box.x+p.x,box.y+p.y);
   await page.mouse.down();
   await page.mouse.move(box.x+p.x+p.dx,box.y+p.y+p.dy,{steps:6});
   await page.mouse.up();
  };
  await rotateAndCrop('ml');
  assert.deepEqual(await page.evaluate(()=>[photo.width,photo.cropX,photo.scaleX,photo.scaleY,photo.left]),[196,44,1,1,164]);
  const before=await page.evaluate(()=>{
    photo.set({angle:25,flipX:true});photo.setCoords();c.renderAll();
    const p=photo.getPositionByOrigin('left','center');return [p.x,p.y];
  });
  await rotateAndCrop('mr');
  const after=await page.evaluate(()=>{
    const p=photo.getPositionByOrigin('left','center');
    return {width:photo.width,offset:photo.cropX,x:p.x,y:p.y,scale:photo.scaleX};
  });
  assert.ok(Math.abs(after.width-152)<1.5 && Math.abs(after.offset-88)<1.5,JSON.stringify(after));
  assert.ok(Math.hypot(after.x-before[0],after.y-before[1])<.1 && after.scale===1);
  const download=page.waitForEvent('download');
  await page.evaluate(()=>{window.studioText=s=>s;return tools.downloadSelection()});
  const exported=await download;
  assert.match(exported.suggestedFilename(),/\.png$/);
  const {data,info}=await sharp(await exported.path()).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  assert.ok(info.width<300&&info.height<300);
  assert.equal(data[3],0,'Transparent padding excludes the page background');
  assert.ok(data.some((value,index)=>index%4===0&&value>200&&data[index+3]===255),'The selected photo remains visible');
 }finally{await browser.close();}
});
