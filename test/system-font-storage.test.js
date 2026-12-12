import test,{after} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
process.env.CONTENT_STUDIO_HOME=await fs.mkdtemp(path.join(os.tmpdir(),'studio-system-font-'));
// Test actual rendering with a known cached family, regardless of discovery timing.
await fs.writeFile(path.join(process.env.CONTENT_STUDIO_HOME,'system-fonts.json'),
 JSON.stringify({version:1,families:['Times New Roman']}));
const {action}=await import('../server/service.js');const {canvasObjects}=await import('../server/canvas-document.js');
after(()=>fs.rm(process.env.CONTENT_STUDIO_HOME,{recursive:true,force:true}));
test('Installed fonts survive saving, reopening, and PNG export',{timeout:60000},async()=>{
 const {fonts,warning}=await action('canvas_fonts');assert.equal(warning,'');const font=fonts.find(f=>f.family==='\u534e\u6587\u4eff\u5b8b')||fonts.find(f=>f.family==='Times New Roman');assert.ok(font);
 let p=await action('canvas_new',{title:'Font sample Aa 123'});const image=async()=>Buffer.from((await action('preview',{id:p.id})).images[0].dataUrl.split(',')[1],'base64');const before=await image();
 const draft=structuredClone(p.draft),title=canvasObjects(draft.slides[0].canvas).find(o=>o.binding==='title');title.fontFamily=font.family;title.styles=[{start:0,end:2,style:{fontFamily:font.family}}];
 p=await action('edit',{id:p.id,revision:p.revision,draft});const reopened=await action('get',{id:p.id});assert.equal(canvasObjects(reopened.draft.slides[0].canvas).find(o=>o.id===title.id).fontFamily,font.family);const changed=await image();assert.notEqual(Buffer.compare(before,changed),0);
 p=await action('save',{id:p.id,revision:p.revision});const saved=JSON.parse(await fs.readFile(path.join(p.exportPath,'\u7a3f\u4ef6.json')));assert.equal(canvasObjects(saved.slides[0].canvas).find(o=>o.id===title.id).fontFamily,font.family);assert.equal(Buffer.compare(await fs.readFile(path.join(p.exportPath,'01.png')),changed),0);
});
