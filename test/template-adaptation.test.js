import {prepareFixtureTemplate, savePreparedFixture} from './prepared-template-fixture.js';
import test,{after} from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
process.env.CONTENT_STUDIO_HOME=await fs.mkdtemp(path.join(os.tmpdir(),'studio-adaptation-'));
const{enableCanvasSlide}=await import('../server/canvas-templates.js');
const {exportTemplate}=await import('../server/template-library.js');
const {action}=await import('../server/service.js');const{loadProject}=await import('../server/store.js');const{canvasObjects}=await import('../server/canvas-document.js');
after(()=>fs.rm(process.env.CONTENT_STUDIO_HOME,{recursive:true,force:true}));
test('长段标题与页脚误标时重新识别正文，拆字封面整体替换，保留完整原文',{timeout:60000},async()=>{
 const chars=['情','与','绪','温','柔','相','拥'];
 const glyphs=chars.map((text,i)=>({type:'Textbox',id:'glyph-'+i,text,left:560+(i%2)*180,top:100+Math.floor(i/2)*140,width:180,height:140,fontSize:100,fontFamily:'PingFang SC',fill:'#fff'}));
 glyphs.push({type:'Group',id:'nested-heading',left:800,top:100,width:250,height:300,objects:[{type:'Textbox',id:'nested-theme',left:-125,top:-150,width:200,height:140,text:'旧主题',fontSize:90,fontFamily:'PingFang SC',fill:'#f2b1cb'},{type:'Circle',id:'nested-art',name:'嵌套保留装饰',left:-125,top:100,width:20,height:20,radius:10,fill:'#ffdd88'}]});
 const footer={type:'Textbox',id:'footer',text:'接纳所有情绪，便是自愈的开始',left:240,top:1360,width:600,height:32,fontSize:23,fontFamily:'PingFang SC',fill:'#fff'};
 const prose={type:'Textbox',id:'prose',text:'这是一段原本应该是正文的多行内容。'.repeat(8),left:80,top:260,width:740,height:430,fontSize:28,fontFamily:'PingFang SC',fill:'#fff'};
 const base={version:1,width:1080,height:1440,background:'#493526'};
 const entry=await action('template_import',{package:{format:'content-studio-template',version:1,assets:{},template:{name:'不依赖名称的误标模板',variants:[
 {id:'cover',name:'封面',kind:'cover',canvas:{...base,objects:[...glyphs,{...prose,id:'cover-body',text:'原封面正文',top:950,width:520,height:100,angle:-75},footer]},slots:[{objectId:'glyph-0',field:'title',height:140},{objectId:'cover-body',field:'body',height:100}]},
 {id:'inside',name:'内页',kind:'content',canvas:{...base,objects:[prose,footer]},slots:[{objectId:'prose',field:'title',height:430},{objectId:'footer',field:'body',height:32}]},
 ]}}});
 let p=await action('canvas_new',{title:'这是用户自己的主题标题'}),draft=structuredClone(p.draft);draft.slides=[{...draft.slides[0],title:'这是用户自己的主题标题',body:'封面介绍必须保留。',note:'',canvas:undefined},{...draft.slides[0],kind:'content',title:'正文页的标题',body:'完整的正文要进入大段文字区域，而不是塞进页脚。'.repeat(12),note:'',canvas:undefined}].map(s=>enableCanvasSlide(s));p=await action('edit',{id:p.id,revision:p.revision,draft});
 const before=await exportTemplate(entry.id),r=await prepareFixtureTemplate(p.id,{templateId:entry.id,scope:'deck',fitMode:'full'});
 assert.deepEqual(r.warnings,[]);assert.equal(r.draft.slides.map(s=>s.body).join(''),p.draft.slides.map(s=>s.body).join(''));
 assert.ok(!canvasObjects(r.pages[0].canvas).some(o=>chars.includes(o.text)));
 assert.ok(!canvasObjects(r.pages[0].canvas).some(o=>o.text?.includes('旧主题')));
 assert.ok(canvasObjects(r.pages[0].canvas).some(o=>o.name==='嵌套保留装饰'));
 assert.ok(canvasObjects(r.pages[0].canvas).filter(o=>o.binding==='body').every(o=>Math.abs(o.angle||0)<.01),'倾斜标语改为正文后应使用水平阅读方向');
 for(const page of r.pages.slice(1)){const body=canvasObjects(page.canvas).filter(o=>o.binding==='body');assert.ok(body.some(o=>o.top<1000&&o.width>500));assert.ok(body.every(o=>o.fontSize*o.scaleY>=30));}
 assert.deepEqual(await exportTemplate(entry.id),before);assert.deepEqual((await loadProject(p.id)).draft,p.draft);
});
async function setup(accent='#67c9ed',font='PingFang SC'){
 const canvas={version:1,width:1080,height:1440,background:'#efefef',objects:[{type:'Rect',id:'accent',left:50,top:100,width:700,height:100,fill:accent},{type:'Textbox',id:'title',left:80,top:110,width:700,height:80,text:'原模板标题',fontFamily:font,fontSize:58,fill:'#222222',binding:'title'},{type:'Textbox',id:'body',left:120,top:460,width:650,height:80,text:'原模板正文',fontFamily:font,fontSize:34,fill:'#222222',binding:'body'}]};
 const template=await action('template_import',{package:{format:'content-studio-template',version:1,template:{name:'任意名称 '+accent,variants:['cover','content'].map((kind,i)=>({id:'v'+i,name:kind,kind,canvas,slots:[{objectId:'title',field:'title',height:80},{objectId:'body',field:'body',height:80}]}))},assets:{}}});
 let p=await action('canvas_new',{title:'模板风格适配实验'});const draft=structuredClone(p.draft);draft.slides=[{...draft.slides[0],canvas:undefined,title:'AI让个人变快，团队为何还慢？',body:'把工具提效变成一次完整交付。',note:'来源说明',sourceIds:[]},{...draft.slides[0],canvas:undefined,kind:'content',title:'让下一位接得住：先说清四件事',body:Array.from({length:24},(_,i)=>`${i+1}. 明确输入与验收条件。`).join('\n'),note:'保留这条原始附注',sourceIds:[]}];draft.slides=draft.slides.map(s=>enableCanvasSlide(s));p=await action('edit',{id:p.id,revision:p.revision,draft});return {p,template};
}
test('任意模板动态扩容拆页，完整保留文案、原模板和原稿，确认后可一次撤销', {timeout:60000},async()=>{
 const {p,template}=await setup(),before=structuredClone(p.draft),root=path.join(process.env.CONTENT_STUDIO_HOME,'template-library/entries',template.id+'.json'),source=await fs.readFile(root,'utf8');
 const preview=await prepareFixtureTemplate(p.id,{templateId:template.id,scope:'deck'});
 assert.equal(preview.adaptation.mode,'dynamic-style');assert.ok(preview.pages.length>2);assert.equal(preview.warnings.length,0);assert.equal(preview.pages.filter(x=>x.sourceSlideIndex===1).map(x=>x.body).join(''),p.draft.slides[1].body);
 const continuation=preview.pages.filter(x=>x.sourceSlideIndex===1);if(continuation.length===2)assert.ok(continuation[1].body.length>=continuation[0].body.length*.45,'不应产生只有少量文字的尾页');
 for(const page of preview.pages){assert.ok(page.canvas.objects.some(o=>o.fill==='#67c9ed'));for(const o of canvasObjects(page.canvas).filter(o=>o.binding==='body'))assert.ok(o.fontSize>=32);assert.ok(!page.canvas.objects.some(o=>o.text?.includes('原模板')));}
 assert.deepEqual((await loadProject(p.id)).draft,before);assert.equal(await fs.readFile(root,'utf8'),source);
 const applied=await savePreparedFixture(p.id,await prepareFixtureTemplate(p.id,{templateId:template.id,scope:'deck'}));assert.equal(applied.draft.slides.map(s=>s.body).join(''),before.slides.map(s=>s.body).join(''));assert.equal(applied.draft.slides.length,preview.draft.slides.length);
 assert.deepEqual((await action('undo_edit',{id:p.id,revision:applied.revision})).draft,before);
});
test('更换未知模板的字体与配色会改变适配结果；单页拆页保留前后页面', {timeout:60000},async()=>{
 const {p,template}=await setup('#ad537a','Songti SC');const r=await prepareFixtureTemplate(p.id,{templateId:template.id,slideIndex:1,scope:'page'});
 const strip=s=>({...s,canvas:{...s.canvas,objects:s.canvas.objects.filter(o=>o.binding!=='pageNumber')}});assert.deepEqual(strip(r.draft.slides[0]),strip(p.draft.slides[0]));assert.ok(r.pages.length>1);assert.ok(r.pages.every(x=>x.canvas.objects.some(o=>o.fill==='#ad537a')));assert.ok(r.pages[0].canvas.objects.find(o=>o.binding==='title').fontFamily==='Songti SC');
 assert.equal(r.draft.slides.slice(1).map(s=>s.body).join(''),p.draft.slides[1].body);
});

test('适配保留嵌套插画与装饰，清空没有对应内容的模板示例标题', {timeout:60000},async()=>{
 const {p,template}=await setup();const pkg=await exportTemplate(template.id);
 const sharp=(await import('sharp')).default,{createHash}=await import('node:crypto');const png=await sharp({create:{width:32,height:48,channels:4,background:'#60b9dc'}}).png().toBuffer(),id=createHash('sha256').update(png).digest('hex');pkg.assets[id]=png.toString('base64');
 for(const v of pkg.template.variants){v.canvas.objects.push({type:'Group',id:'illustration-group',left:900,top:220,width:100,height:180,angle:-7,opacity:.8,objects:[{type:'Image',id:'original-illustration',name:'原模板插画',left:-50,top:-90,width:32,height:48,scaleX:3,scaleY:3,assetRef:{kind:'design',id}}]},{type:'Textbox',id:'fixed-heading',text:'阅读笔记',left:80,top:300,width:650,height:100,fontSize:70,fontFamily:'PingFang SC',fill:'#252525'});}
 const imported=await action('template_import',{package:pkg}),preview=await prepareFixtureTemplate(p.id,{templateId:imported.id,scope:'deck'});assert.equal(preview.warnings.length,0);
 for(const page of preview.pages){const nodes=canvasObjects(page.canvas),art=nodes.filter(o=>o.type==='Image');assert.equal(art.length,1);assert.equal(art[0].assetRef.id,id);assert.ok(Math.abs(art[0].angle+7)<.01);assert.equal(art[0].opacity,.8);assert.ok(!nodes.some(o=>o.text==='阅读笔记'));assert.ok(!nodes.some(o=>o.text==='主题笔记'));}
});

test('主画布提交完整续页，允许编辑首页且不丢失后续文字', {timeout:60000},async()=>{
 const {p,template}=await setup(),before=structuredClone(p.draft),preview=await prepareFixtureTemplate(p.id,{templateId:template.id,slideIndex:1,scope:'page'});assert.ok(preview.pages.length>1);
 assert.deepEqual((await loadProject(p.id)).draft,before);
 const first=structuredClone(preview.pages[0].canvas);canvasObjects(first).find(o=>o.binding==='body').text+='（已编辑）';const expected=canvasObjects(first).filter(o=>o.binding==='body').map(o=>o.text).join('')+preview.pages.slice(1).map(p=>p.body).join('');
 preview.draft.slides[1].canvas=first;
 const applied=await savePreparedFixture(p.id,preview);assert.equal(applied.draft.slides.slice(1).map(s=>s.body).join(''),expected);assert.deepEqual((await action('undo_edit',{id:p.id,revision:applied.revision})).draft,before);
});
