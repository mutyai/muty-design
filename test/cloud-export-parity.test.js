import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {chromium} from 'playwright';
import JSZip from 'jszip';
import sharp from 'sharp';
import {normalizeCanvasDocument} from '../server/canvas-document.js';

test('web and embedded export the same pages and copy through their own download adapters',{timeout:60000},async t=>{
  const png=await sharp({create:{width:4,height:4,channels:3,background:'#336699'}}).png().toBuffer();
  const project={id:crypto.randomUUID(),name:'Export parity',sources:[],draft:{title:'Shared title',body:'Shared caption',tags:['shared'],slides:[1,2].map(i=>({title:'Page '+i,canvas:normalizeCanvasDocument({version:1,width:1080,height:1440,background:'#ffffff',objects:[{id:'text'+i,type:'Textbox',text:'Editable page '+i,left:80,top:80,width:800,height:120,fontSize:40,fill:'#112233'}]})}))}};
  const files={'canvas-fonts.js':'web/canvas-fonts.js','canvas-runtime.js':'web/canvas-runtime.js','canvas-limits.js':'web/canvas-limits.js',
    'zip.js':'node_modules/jszip/dist/jszip.min.js','pdf.js':'node_modules/jspdf/dist/jspdf.umd.min.js','powerpoint.js':'node_modules/pptxgenjs/dist/pptxgen.bundle.js'};
  const server=createServer(async(req,res)=>{
    const url=new URL(req.url,'http://localhost');
    if(url.pathname==='/')return res.writeHead(200,{'Content-Type':'text/html'}).end(`<div id="app"></div><script type="module">
      import {startStudio} from '/studio-browser.js';
      const project=${JSON.stringify(project)};
      const host=${url.searchParams.has('host')};window.exports=[];
      const api=async(action,payload)=>payload?.action==='init'?{projects:[]}:project;
      const account={user:()=>({id:'owner'}),workspace:{has:()=>false}};
      const renderer={asset:async()=>{throw Error('Unexpected image in text-only export');},render:async()=>${JSON.stringify('data:image/png;base64,'+png.toString('base64'))}};
      const receive=async params=>{if(window.cancelDownload)return {isError:true};window.exports.push(params.contents[0].resource);return {};};
      await startStudio(api,null,undefined,host?async()=>true:undefined,host?receive:undefined,account,undefined,renderer);
      window.ready=true;
    </script>`);
    const file=url.pathname.slice(1);
    if(file==='studio.css')return res.writeHead(200,{'Content-Type':'text/css'}).end('');
    if(file==='studio.js')return res.writeHead(200,{'Content-Type':'text/javascript'}).end('');
    if(file==='locale-runtime.js')return res.writeHead(200,{'Content-Type':'text/javascript'}).end('export const studioText=k=>k,studioLanguage=()=>"en",setStudioLanguage=()=>{};');
    if(!/^[\w.-]+$/.test(file))return res.writeHead(404).end();
    try{const content=await readFile(files[file]||'cloud/'+file);return res.writeHead(200,{'Content-Type':'text/javascript'}).end(content);}catch{return res.writeHead(404).end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
  const browser=await chromium.launch({channel:'chrome',headless:true});t.after(()=>browser.close());
  const results=[];
  for(const host of [false,true]){
    const page=await browser.newPage({acceptDownloads:true});
    await page.goto('http://127.0.0.1:'+server.address().port+(host?'/?host':''));
    await page.waitForFunction(()=>window.ready);
    const exports={};
    for(const action of ['save','save_pdf','save_pptx']){
      const download=host?null:page.waitForEvent('download');
      await page.evaluate(({action,id})=>window.mutyRemote.action(action,{id}),{action,id:project.id});
      const bytes=host?Buffer.from(await page.evaluate(()=>window.exports.at(-1).blob),'base64'):await readFile(await(await download).path());
      if(action==='save'){
        const zip=await JSZip.loadAsync(bytes);
        exports.caption=await zip.file('caption.txt').async('string');
        exports.images=await Promise.all(['01.png','02.png'].map(name=>zip.file(name).async('base64')));
      }else if(action==='save_pdf'){
        const pdf=bytes.toString('latin1');assert.ok(pdf.startsWith('%PDF-'));
        exports.pdfPages=(pdf.match(/\/Type \/Page\b/g)||[]).length;
        exports.pdfSize=/\/MediaBox \[([^\]]+)\]/.exec(pdf)?.[1];
      }else{
        const zip=await JSZip.loadAsync(bytes);
        exports.slides=await Promise.all([1,2].map(i=>zip.file('ppt/slides/slide'+i+'.xml').async('string')));
        for(const [i,slide] of exports.slides.entries())assert.ok(slide.includes('Editable page '+(i+1)),'PowerPoint must keep plain text editable');
      }
    }
    assert.equal(exports.pdfPages,2);
    assert.ok(exports.caption.includes('Shared caption'));
    results.push(exports);
    if(host){
      await page.evaluate(()=>window.cancelDownload=true);
      await assert.rejects(page.evaluate(id=>window.mutyRemote.action('save_pdf',{id}),project.id));
    }
    await page.close();
  }
  assert.deepEqual(results[0],results[1]);
});
