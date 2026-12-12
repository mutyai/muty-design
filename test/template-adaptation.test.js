import {prepareFixtureTemplate, savePreparedFixture} from './prepared-template-fixture.js';
import test,{after} from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
process.env.CONTENT_STUDIO_HOME=await fs.mkdtemp(path.join(os.tmpdir(),'studio-adaptation-'));
const{enableCanvasSlide}=await import('../server/canvas-templates.js');
const {exportTemplate}=await import('../server/template-library.js');
const {action}=await import('../server/service.js');const{loadProject}=await import('../server/store.js');const{canvasObjects}=await import('../server/canvas-document.js');
after(()=>fs.rm(process.env.CONTENT_STUDIO_HOME,{recursive:true,force:true}));
test('Adaptation repairs mislabeled body slots and replaces character-split cover titles without losing copy',{timeout:60000},async()=>{
 const chars=['\u60c5','\u4e0e','\u7eea','\u6e29','\u67d4','\u76f8','\u62e5'];
 const glyphs=chars.map((text,i)=>({type:'Textbox',id:'glyph-'+i,text,left:560+(i%2)*180,top:100+Math.floor(i/2)*140,width:180,height:140,fontSize:100,fontFamily:'PingFang SC',fill:'#fff'}));
 glyphs.push({type:'Group',id:'nested-heading',left:800,top:100,width:250,height:300,objects:[{type:'Textbox',id:'nested-theme',left:-125,top:-150,width:200,height:140,text:'\u65e7\u4e3b\u9898',fontSize:90,fontFamily:'PingFang SC',fill:'#f2b1cb'},{type:'Circle',id:'nested-art',name:'Retained nested decoration',left:-125,top:100,width:20,height:20,radius:10,fill:'#ffdd88'}]});
 const footer={type:'Textbox',id:'footer',text:'\u63a5\u7eb3\u6240\u6709\u60c5\u7eea，\u4fbf\u662f\u81ea\u6108\u7684\u5f00\u59cb',left:240,top:1360,width:600,height:32,fontSize:23,fontFamily:'PingFang SC',fill:'#fff'};
 const prose={type:'Textbox',id:'prose',text:'\u8fd9\u662f\u4e00\u6bb5\u539f\u672c\u5e94\u8be5\u662f\u6b63\u6587\u7684\u591a\u884c\u5185\u5bb9\u3002'.repeat(8),left:80,top:260,width:740,height:430,fontSize:28,fontFamily:'PingFang SC',fill:'#fff'};
 const base={version:1,width:1080,height:1440,background:'#493526'};
 const entry=await action('template_import',{package:{format:'content-studio-template',version:1,assets:{},template:{name:'Mislabeled template',variants:[
 {id:'cover',name:'\u5c01\u9762',kind:'cover',canvas:{...base,objects:[...glyphs,{...prose,id:'cover-body',text:'\u539f\u5c01\u9762\u6b63\u6587',top:950,width:520,height:100,angle:-75},footer]},slots:[{objectId:'glyph-0',field:'title',height:140},{objectId:'cover-body',field:'body',height:100}]},
 {id:'inside',name:'\u5185\u9875',kind:'content',canvas:{...base,objects:[prose,footer]},slots:[{objectId:'prose',field:'title',height:430},{objectId:'footer',field:'body',height:32}]},
 ]}}});
 let p=await action('canvas_new',{title:'\u8fd9\u662f\u7528\u6237\u81ea\u5df1\u7684\u4e3b\u9898\u6807\u9898'}),draft=structuredClone(p.draft);draft.slides=[{...draft.slides[0],title:'\u8fd9\u662f\u7528\u6237\u81ea\u5df1\u7684\u4e3b\u9898\u6807\u9898',body:'\u5c01\u9762\u4ecb\u7ecd\u5fc5\u987b\u4fdd\u7559\u3002',note:'',canvas:undefined},{...draft.slides[0],kind:'content',title:'\u6b63\u6587\u9875\u7684\u6807\u9898',body:'\u5b8c\u6574\u7684\u6b63\u6587\u8981\u8fdb\u5165\u5927\u6bb5\u6587\u5b57\u533a\u57df，\u800c\u4e0d\u662f\u585e\u8fdb\u9875\u811a\u3002'.repeat(12),note:'',canvas:undefined}].map(s=>enableCanvasSlide(s));p=await action('edit',{id:p.id,revision:p.revision,draft});
 const before=await exportTemplate(entry.id),r=await prepareFixtureTemplate(p.id,{templateId:entry.id,scope:'deck',fitMode:'full'});
 assert.deepEqual(r.warnings,[]);assert.equal(r.draft.slides.map(s=>s.body).join(''),p.draft.slides.map(s=>s.body).join(''));
 assert.ok(!canvasObjects(r.pages[0].canvas).some(o=>chars.includes(o.text)));
 assert.ok(!canvasObjects(r.pages[0].canvas).some(o=>o.text?.includes('\u65e7\u4e3b\u9898')));
 assert.ok(canvasObjects(r.pages[0].canvas).some(o=>o.name==='Retained nested decoration'));
 assert.ok(canvasObjects(r.pages[0].canvas).filter(o=>o.binding==='body').every(o=>Math.abs(o.angle||0)<.01),'Body text must be horizontal after replacing an angled slogan');
 for(const page of r.pages.slice(1)){const body=canvasObjects(page.canvas).filter(o=>o.binding==='body');assert.ok(body.some(o=>o.top<1000&&o.width>500));assert.ok(body.every(o=>o.fontSize*o.scaleY>=30));}
 assert.deepEqual(await exportTemplate(entry.id),before);assert.deepEqual((await loadProject(p.id)).draft,p.draft);
});
async function setup(accent='#67c9ed',font='PingFang SC'){
 const canvas={version:1,width:1080,height:1440,background:'#efefef',objects:[{type:'Rect',id:'accent',left:50,top:100,width:700,height:100,fill:accent},{type:'Textbox',id:'title',left:80,top:110,width:700,height:80,text:'\u539f\u6a21\u677f\u6807\u9898',fontFamily:font,fontSize:58,fill:'#222222',binding:'title'},{type:'Textbox',id:'body',left:120,top:460,width:650,height:80,text:'\u539f\u6a21\u677f\u6b63\u6587',fontFamily:font,fontSize:34,fill:'#222222',binding:'body'}]};
 const template=await action('template_import',{package:{format:'content-studio-template',version:1,template:{name:'Arbitrary name '+accent,variants:['cover','content'].map((kind,i)=>({id:'v'+i,name:kind,kind,canvas,slots:[{objectId:'title',field:'title',height:80},{objectId:'body',field:'body',height:80}]}))},assets:{}}});
 let p=await action('canvas_new',{title:'Template style adaptation'});const draft=structuredClone(p.draft);draft.slides=[{...draft.slides[0],canvas:undefined,title:'AI\u8ba9\u4e2a\u4eba\u53d8\u5feb，\u56e2\u961f\u4e3a\u4f55\u8fd8\u6162？',body:'\u628a\u5de5\u5177\u63d0\u6548\u53d8\u6210\u4e00\u6b21\u5b8c\u6574\u4ea4\u4ed8\u3002',note:'\u6765\u6e90\u8bf4\u660e',sourceIds:[]},{...draft.slides[0],canvas:undefined,kind:'content',title:'\u8ba9\u4e0b\u4e00\u4f4d\u63a5\u5f97\u4f4f：\u5148\u8bf4\u6e05\u56db\u4ef6\u4e8b',body:Array.from({length:24},(_,i)=>`${i+1}. \u660e\u786e\u8f93\u5165\u4e0e\u9a8c\u6536\u6761\u4ef6\u3002`).join('\n'),note:'\u4fdd\u7559\u8fd9\u6761\u539f\u59cb\u9644\u6ce8',sourceIds:[]}];draft.slides=draft.slides.map(s=>enableCanvasSlide(s));p=await action('edit',{id:p.id,revision:p.revision,draft});return {p,template};
}
test('Adaptation expands capacity and preserves original copy, template and draft through undo', {timeout:60000},async()=>{
 const {p,template}=await setup(),before=structuredClone(p.draft),root=path.join(process.env.CONTENT_STUDIO_HOME,'template-library/entries',template.id+'.json'),source=await fs.readFile(root,'utf8');
 const preview=await prepareFixtureTemplate(p.id,{templateId:template.id,scope:'deck'});
 assert.equal(preview.adaptation.mode,'dynamic-style');assert.ok(preview.pages.length>2);assert.equal(preview.warnings.length,0);assert.equal(preview.pages.filter(x=>x.sourceSlideIndex===1).map(x=>x.body).join(''),p.draft.slides[1].body);
 const continuation=preview.pages.filter(x=>x.sourceSlideIndex===1);if(continuation.length===2)assert.ok(continuation[1].body.length>=continuation[0].body.length*.45,'The continuation should contain a meaningful share of copy');
 for(const page of preview.pages){assert.ok(page.canvas.objects.some(o=>o.fill==='#67c9ed'));for(const o of canvasObjects(page.canvas).filter(o=>o.binding==='body'))assert.ok(o.fontSize>=32);assert.ok(!page.canvas.objects.some(o=>o.text?.includes('\u539f\u6a21\u677f')));}
 assert.deepEqual((await loadProject(p.id)).draft,before);assert.equal(await fs.readFile(root,'utf8'),source);
 const applied=await savePreparedFixture(p.id,await prepareFixtureTemplate(p.id,{templateId:template.id,scope:'deck'}));assert.equal(applied.draft.slides.map(s=>s.body).join(''),before.slides.map(s=>s.body).join(''));assert.equal(applied.draft.slides.length,preview.draft.slides.length);
 assert.deepEqual((await action('undo_edit',{id:p.id,revision:applied.revision})).draft,before);
});
test('Font and color changes affect adaptation, and single-page overflow preserves adjacent pages', {timeout:60000},async()=>{
 const {p,template}=await setup('#ad537a','Songti SC');const r=await prepareFixtureTemplate(p.id,{templateId:template.id,slideIndex:1,scope:'page'});
 const strip=s=>({...s,canvas:{...s.canvas,objects:s.canvas.objects.filter(o=>o.binding!=='pageNumber')}});assert.deepEqual(strip(r.draft.slides[0]),strip(p.draft.slides[0]));assert.ok(r.pages.length>1);assert.ok(r.pages.every(x=>x.canvas.objects.some(o=>o.fill==='#ad537a')));assert.ok(r.pages[0].canvas.objects.find(o=>o.binding==='title').fontFamily==='Songti SC');
 assert.equal(r.draft.slides.slice(1).map(s=>s.body).join(''),p.draft.slides[1].body);
});

test('Adaptation retains nested artwork and clears unmatched sample titles', {timeout:60000},async()=>{
 const {p,template}=await setup();const pkg=await exportTemplate(template.id);
 const sharp=(await import('sharp')).default,{createHash}=await import('node:crypto');const png=await sharp({create:{width:32,height:48,channels:4,background:'#60b9dc'}}).png().toBuffer(),id=createHash('sha256').update(png).digest('hex');pkg.assets[id]=png.toString('base64');
 for(const v of pkg.template.variants){v.canvas.objects.push({type:'Group',id:'illustration-group',left:900,top:220,width:100,height:180,angle:-7,opacity:.8,objects:[{type:'Image',id:'original-illustration',name:'\u539f\u6a21\u677f\u63d2\u753b',left:-50,top:-90,width:32,height:48,scaleX:3,scaleY:3,assetRef:{kind:'design',id}}]},{type:'Textbox',id:'fixed-heading',text:'\u9605\u8bfb\u7b14\u8bb0',left:80,top:300,width:650,height:100,fontSize:70,fontFamily:'PingFang SC',fill:'#252525'});}
 const imported=await action('template_import',{package:pkg}),preview=await prepareFixtureTemplate(p.id,{templateId:imported.id,scope:'deck'});assert.equal(preview.warnings.length,0);
 for(const page of preview.pages){const nodes=canvasObjects(page.canvas),art=nodes.filter(o=>o.type==='Image');assert.equal(art.length,1);assert.equal(art[0].assetRef.id,id);assert.ok(Math.abs(art[0].angle+7)<.01);assert.equal(art[0].opacity,.8);assert.ok(!nodes.some(o=>o.text==='\u9605\u8bfb\u7b14\u8bb0'));assert.ok(!nodes.some(o=>o.text==='\u4e3b\u9898\u7b14\u8bb0'));}
});

test('The editor saves continuations and preserves them after editing the first page', {timeout:60000},async()=>{
 const {p,template}=await setup(),before=structuredClone(p.draft),preview=await prepareFixtureTemplate(p.id,{templateId:template.id,slideIndex:1,scope:'page'});assert.ok(preview.pages.length>1);
 assert.deepEqual((await loadProject(p.id)).draft,before);
 const first=structuredClone(preview.pages[0].canvas);canvasObjects(first).find(o=>o.binding==='body').text+='（\u5df2\u7f16\u8f91）';const expected=canvasObjects(first).filter(o=>o.binding==='body').map(o=>o.text).join('')+preview.pages.slice(1).map(p=>p.body).join('');
 preview.draft.slides[1].canvas=first;
 const applied=await savePreparedFixture(p.id,preview);assert.equal(applied.draft.slides.slice(1).map(s=>s.body).join(''),expected);assert.deepEqual((await action('undo_edit',{id:p.id,revision:applied.revision})).draft,before);
});
