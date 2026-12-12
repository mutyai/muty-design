import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

process.env.CONTENT_STUDIO_HOME=await fs.mkdtemp(path.join(os.tmpdir(),'muty-edits-'));
const {action}=await import('../server/service.js');
const {agentTools}=await import('../server/agent-tools.js');
const {resolveOutlineImage}=await import('../server/outline-design.js');
const {composeQuickPlan}=await import('../server/quick-design.js');
const {quickDesignFixture}=await import('./quick-design-fixture.js');
const call=(name,args)=>agentTools.find(t=>t.name===name).run(args,action);
after(()=>fs.rm(process.env.CONTENT_STUDIO_HOME,{recursive:true,force:true}));

test('layout choices control editable card backgrounds and shared illustration position',()=>{
  const plan=structuredClone(quickDesignFixture);
  for(const layout of ['rows','cards','sidebar']){
    const page=plan.pages[1]; page.layout=layout;
    if(layout==='sidebar'){page.imageBrief='Hero artwork'; for(const b of page.blocks)b.imageBrief='';}
    const {pages,art}=composeQuickPlan(plan);
    assert.equal(pages[1].canvas.objects.filter(o=>o.name==='canvas_card_background').length,layout==='rows'?0:3);
    const slots=art.filter(a=>a.page===1);
    assert.equal(slots.length,layout==='sidebar'?1:3);
    if(layout==='sidebar')assert.ok(slots[0].box.left>=700);
  }
});
test('existing source wins over generated scene panels',()=>{
 const o={draft:{slides:[{imageSourceId:'chosen'}]},pages:[{}]};
 const box={left:10,top:100,width:300,height:400};
 const scene=resolveOutlineImage(o,0,{images:[{brief:'extra',box}],imageBrief:'more'});
 assert.deepEqual(scene.images,[]);assert.deepEqual(scene.imageBox,box);
});
test('normal tools patch two distinct template canvases atomically; undo restores manual layers',async()=>{
 for(const templateId of ['magazine','journal']){
   let p=await action('canvas_new',{templateId,title:'Layer check'});
   const extra=structuredClone(p.draft);extra.slides.push(structuredClone(extra.slides[0]));
   p=await action('edit',{id:p.id,revision:p.revision,draft:extra});
   const cache=path.join(process.env.CONTENT_STUDIO_HOME,'projects',p.id,'previews','canvas-pages');
   const cacheTimes=async()=>Object.fromEntries(await Promise.all((await fs.readdir(cache)).map(async file=>[file,(await fs.stat(path.join(cache,file))).mtimeMs])));
   const initialCache=await cacheTimes();
   const args={workId:p.id,revision:p.revision};
   const before=p.draft, list=await call('list_design_layers',{...args,page:1});
   const target=list.layers.find(o=>typeof o.text==='string'&&!o.locked&&o.binding==='title');
   const set={op:'set',page:1,id:target.id,properties:{text:'User title'}};
   await assert.rejects(call('edit_design_layers',{...args,edits:[set,{...set,id:'missing'}]}),{message:"element_missing_or_locked"});
   await assert.rejects(call('generate_design',args),{message:"editable_canvas_already_exists"});
   const result=await call('edit_design_layers',{...args,edits:[set,{op:'panel',page:1,before:target.id,left:25,top:90,width:900,height:220,radius:24,fill:'#fffdfa'}]});
   p=await action('get',{id:p.id});
   assert.deepEqual(p.draft.slides[0],before.slides[0]);assert.equal(p.draft.slides[1].title,'User title');
   const editedCache=await cacheTimes();
   assert.equal(Object.keys(editedCache).length,Object.keys(initialCache).length+1);
   for(const [file,time] of Object.entries(initialCache))assert.equal(editedCache[file],time);
   assert.deepEqual(p.job,null);assert.equal(result.revision,args.revision+1);
   await assert.rejects(call('edit_design_layers',{...args,edits:[set]}),{message:"project_revision_changed"});
   p=await action('undo_edit',{id:p.id,revision:p.revision});assert.deepEqual(p.draft,before);
 }
});
