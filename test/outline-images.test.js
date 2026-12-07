import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import sharp from 'sharp';
process.env.CONTENT_STUDIO_HOME=await fs.mkdtemp(path.join(os.tmpdir(),'muty-panels-'));
const {addOutlineImages}=await import('../server/outline-images.js');
test('nine photo panels become nine distinct unlocked editable image assets',async()=>{
 try{
 const composite=[];for(let i=0;i<9;i++)composite.push({input:await sharp({create:{width:512,height:512,channels:3,background:{r:i*28,g:100,b:150}}}).png().toBuffer(),left:i%3*512,top:Math.floor(i/3)*512});
 const bytes=await sharp({create:{width:1536,height:1536,channels:3,background:'#ffffff'}}).composite(composite).png().toBuffer();
 const page={scene:{images:Array.from({length:9},(_,i)=>({brief:`bird ${i}`,box:{left:i%3*330,top:400+Math.floor(i/3)*330,width:320,height:320}}))},canvas:{objects:[{type:'Textbox',text:'editable title'}]},assets:{}};
 const snapshot={sources:[],draft:{slides:[{title:'Title',body:'Body'}]}};
 await addOutlineImages(page,snapshot,0,'cream',undefined,{runDir:'/tmp/panels',imageGenerator:async(p,a,s,o)=>{assert.equal(o.imageAspect,'3:3');assert.equal(p.draft.slides[0].title,'');return {image:{data:bytes.toString('base64')}};}});
 const images=page.canvas.objects.filter(o=>o.type==='Image');assert.equal(images.length,9);assert.equal(new Set(images.map(o=>o.assetRef.id)).size,9);assert.ok(images.every(o=>!o.locked&&o.role!=='background'));assert.equal(Object.keys(page.assets).length,9);assert.equal(page.canvas.objects.at(-1).text,'editable title');
 }finally{await fs.rm(process.env.CONTENT_STUDIO_HOME,{recursive:true,force:true});}
});
