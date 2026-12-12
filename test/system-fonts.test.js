import test,{after} from 'node:test';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
process.env.CONTENT_STUDIO_HOME=await fs.mkdtemp(path.join(os.tmpdir(),'studio-font-catalog-'));
after(()=>fs.rm(process.env.CONTENT_STUDIO_HOME,{recursive:true,force:true}));import assert from 'node:assert/strict';
// Use a cached family to verify normalization independently of OS discovery timing.
await fs.writeFile(path.join(process.env.CONTENT_STUDIO_HOME,'system-fonts.json'),
 JSON.stringify({version:1,families:['Times New Roman']}));
const {systemFonts,parseMacFonts,normalizeFontNames,isCanvasFont}=await import('../server/system-fonts.js');
const {normalizeCanvasDocument}=await import('../server/canvas-document.js');
test('System font discovery skips disabled, invalid, and hidden families and removes duplicates',()=>{
 const names=parseMacFonts({SPFontsDataType:[{enabled:'no',typefaces:[{family:'Disabled'}]},{typefaces:[{family:'Font A'},{family:'Font B',valid:'no'},{family:'Font C',enabled:'no'},{family:'Font A'},{family:'.Private'}]}]});assert.deepEqual(normalizeFontNames([...names,'Bad\nFont']),['Font A']);
});
test('Installed fonts survive normalization in text boxes and inline styles',async()=>{
 const result=await systemFonts();assert.ok(result.fonts.length>=5);assert.ok(result.fonts.every(f=>Object.keys(f).sort().join(',')==='family,label'));const font=result.fonts.find(f=>!['PingFang SC','Songti SC','STKaiti','Arial','Georgia'].includes(f.family));assert.ok(font,'The host must report additional fonts');assert.equal(isCanvasFont(font.family),true);
 const doc={version:1,width:1080,height:1440,background:'#fff',objects:[{id:'text',type:'Textbox',left:80,top:100,width:800,height:200,text:'Font sample Aa 123',fontFamily:font.family,fontSize:60,styles:[{start:0,end:2,style:{fontFamily:font.family}}]}]};const saved=normalizeCanvasDocument(JSON.parse(JSON.stringify(doc)));assert.equal(saved.objects[0].fontFamily,font.family);assert.equal(saved.objects[0].styles[0].style.fontFamily,font.family);assert.equal(isCanvasFont('RemoteFont'),true);assert.equal(isCanvasFont('Arial, url(https://example.com/font)'),false);
});
