import test,{after} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import sharp from 'sharp';
process.env.CONTENT_STUDIO_HOME=await fs.mkdtemp(path.join(os.tmpdir(),'muty-render-cache-'));
const {action}=await import('../server/service.js');const {renderDraft}=await import('../server/render.js');
after(()=>fs.rm(process.env.CONTENT_STUDIO_HOME,{recursive:true,force:true}));
test('validation, export and thumbnail reuse one render; visual changes invalidate the cache',async()=>{
 const p=await action('canvas_new',{title:'Render cache'});let calls=0;const render=async(p,dir)=>{calls++;await fs.mkdir(dir,{recursive:true});await sharp({create:{width:1080,height:1440,channels:3,background:p.draft.slides[0].canvas.background}}).png().toFile(path.join(dir,'01.png'));};
 const root=process.env.CONTENT_STUDIO_HOME;await Promise.all([renderDraft(p,path.join(root,'checking'),{render}),renderDraft(p,path.join(root,'export'),{render})]);await renderDraft(p,path.join(root,'card'),{render,width:540});assert.equal(calls,1);assert.equal((await sharp(path.join(root,'card','01.png')).metadata()).width,540);
 p.revision++;p.job={status:'completed'};await renderDraft(p,path.join(root,'same'),{render});assert.equal(calls,1);
 p.draft.slides[0].canvas.background='#334455';await renderDraft(p,path.join(root,'changed'),{render});assert.equal(calls,2);
 p.draft.slides[0].canvas.objects.find(o=>o.binding==='title'||o.role==='title').text='Updated title';await renderDraft(p,path.join(root,'copy-changed'),{render});assert.equal(calls,3);
});

test('Adjacent pages reuse shared artwork and each export uses the current assets',async()=>{
  const {renderCanvasPages} = await import('../server/render-canvas.js');
  const p = await action('canvas_new',{title:'Shared background'});
  const slide = p.draft.slides[0];
  slide.canvas.objects = [{id:'picture',type:'Image',width:64,height:64,assetRef:{kind:'design',id:'a'.repeat(64)}}];
  const outputs = ['a.png','b.png'].map(name=>path.join(process.env.CONTENT_STUDIO_HOME,name));
  async function render(background) {
    const png = await sharp({create:{width:64,height:64,channels:3,background}}).png().toBuffer();
    let calls = 0;
    await renderCanvasPages(p,[slide,slide],outputs,{width:270, resolveAsset:async()=>{
      calls++;
      return {width:64,height:64,dataUrl:'data:image/png;base64,'+png.toString('base64')};
    }});
    assert.equal(calls,1);
    const [first, second] = await Promise.all(outputs.map(file=>fs.readFile(file)));
    assert.deepEqual(first,second);
    return first;
  }
  assert.notDeepEqual(await render('#ff0000'),await render('#113377'));
});
