import test from 'node:test';
import assert from 'node:assert/strict';
import {finishWorkflow,readWorkflow,reportCanvasProgress,studioAction} from '../cloud/studio.js';
import {workflowResultInput,workspaceAction} from '../cloud/workspace-actions.js';
import {artworkInstruction} from '../cloud/artwork-plan.js';

function fixture(execution){
  const id=crypto.randomUUID(),jobId=crypto.randomUUID();
  const blank={version:1,width:1080,height:1440,background:'#ffffff',objects:[]};
  let row={id,title:'Draft',revision:1,document:{pages:[blank]},studio:{hasDraft:false,
    creation:{prompt:'One text card using the supplied artwork.',pageCount:1,ratio:'3:4'},
    job:{id:jobId,type:'outline',status:'running',...(execution?{execution}:{})}}};
  const user={id:'author',client:{from(){let patch;return {
    select(){return this;},eq(){return this;},update(value){patch=value;return this;},
    then(resolve,reject){return this.maybeSingle().then(resolve,reject);},
    async maybeSingle(){if(patch)row={...row,...structuredClone(patch)};return {data:structuredClone(row)};},
  };}}};
  return {id,jobId,blank,user,row:()=>row};
}

test('host and browser preserve the same outline, image metadata and editable page',async()=>{
  const results=[];
  for(const execution of [undefined,'browser']){
    const f=fixture(execution);
    const input=await readWorkflow(f.user,f.id,f.jobId);
    assert.equal(input.job.artworkInstruction,artworkInstruction);
    assert.match(input.job.pageCountInstruction,/exactly 1/);
    assert.deepEqual(input.dimensions,{width:1080,height:1440});
    const address={workId:f.id,jobId:f.jobId,revision:1};
    const plan={mode:'generate',prompt:'A quiet observatory'};
    const outline={title:'Observatory',caption:'An editable card',tags:['space'],pages:[{title:'Look up',body:'Read the night sky.',visual:'A quiet observatory',expression:'illustration',artwork:plan}]};
    const complete=payload=>execution==='browser'?workspaceAction(f.user,'workflow_finish',payload):finishWorkflow(f.user,workflowResultInput.parse(payload));
    await complete({...address,outline});
    assert.ok(f.row().studio.outline.artworkKey);
    f.row().studio.job={...f.row().studio.job,type:'outline-render',status:'running'};
    const sourceId='a'.repeat(64);
    const canvas={...f.blank,objects:[{id:'title',type:'Textbox',binding:'title',text:'Look up',left:80,top:80,width:800,height:120},
      {id:'art',type:'Image',left:80,top:300,width:500,height:500,assetRef:{kind:'source',sourceId,imageIndex:0}}]};
    await complete({...address,revision:2,canvases:[canvas],artwork:[plan],artworkSourceIds:[sourceId],artworkAssets:[{sourceId,title:'Observatory artwork',author:'Fixture author',license:'CC0',source:'https://example.com/artwork'}]});
    const opened=await studioAction(f.user,'get',{id:f.id});
    assert.equal(opened.outline.pages[0].artworkSourceId,sourceId);
    assert.equal(opened.sources[0].attribution,'Fixture author · CC0 · https://example.com/artwork');
    assert.equal(opened.draft.slides[0].canvas.objects[0].text,'Look up');
    assert.equal(opened.job.status,'completed');
    await assert.rejects(complete({...address,revision:2,canvases:[canvas]}),error=>error.status===409);
    results.push({document:f.row().document,outline:opened.outline,sources:opened.sources});
  }
  assert.deepEqual(results[0],results[1]);
});

test('both execution channels reject late results after cancellation',async()=>{
  for(const execution of [undefined,'browser']){
    const f=fixture(execution);
    await studioAction(f.user,'cancel',{id:f.id,jobId:f.jobId,revision:1});
    const before=structuredClone(f.row());
    await assert.rejects(finishWorkflow(f.user,{workId:f.id,jobId:f.jobId,revision:1,error:'Late failure'}),error=>error.status===409);
    assert.deepEqual(f.row(),before);
    assert.equal(f.row().studio.job.status,'cancelled');
  }
});


test('both outline channels apply the same author-directed artwork rules',async()=>{
  for(const execution of [undefined,'browser']){
    const f=fixture(execution);
    const outline={title:'Card',caption:'',tags:[],pages:[{title:'One',body:'Text',visual:'Model suggestion',expression:'illustration',artwork:{mode:'search',query:'observatory'}}]};
    await finishWorkflow(f.user,{workId:f.id,jobId:f.jobId,revision:1,outline});
    assert.deepEqual(f.row().studio.outline.pages[0].artwork,{mode:'generate',prompt:'observatory'});
    assert.equal(f.row().studio.outline.pages[0].visual,'observatory');
  }
});

test('Codex canvas progress follows completed pages without changing the finish revision',async()=>{
  const f=fixture();
  const studio=f.row().studio;
  studio.outline={pages:[{},{},{}]};
  Object.assign(studio.job,{type:'outline-render',progress:{completedPages:0}});
  await reportCanvasProgress(f.user,f.id,f.jobId,1);
  assert.deepEqual(f.row().studio.job.progress.pageStates.map(page=>page.phase),['completed','layout','queued']);
  await reportCanvasProgress(f.user,f.id,f.jobId,2);
  await reportCanvasProgress(f.user,f.id,f.jobId,1);
  assert.equal(f.row().studio.job.progress.completedPages,2);
  assert.equal(f.row().revision,1);
  f.row().studio.job.status='cancelled';
  await assert.rejects(reportCanvasProgress(f.user,f.id,f.jobId,3));
});
