import {test} from 'node:test';
import assert from 'node:assert/strict';
import {composeCloudPlan,composeDesktopPlan} from '../server/design-layout.js';
import {checkDesign} from '../server/design-quality.js';
import {quickDesignFixture} from './quick-design-fixture.js';
import {runPageQueue} from '../cloud/page-queue.js';
import {studioAction,savePreviewPage,finishWorkflow} from '../cloud/studio.js';

test('both hosts select the same measured layout with the same images',async()=>{
  const plan=structuredClone(quickDesignFixture);
  const desktop=await composeDesktopPlan(plan);
  const cloud=await composeCloudPlan(plan,desktop.art.map(({slot})=>({slot,width:4,height:3})));
  assert.deepEqual(desktop.diagnostics,cloud.diagnostics);
  assert.deepEqual(desktop.art,cloud.art);
  const geometry=result=>result.draft.slides.map(s=>s.canvas.objects.map(({id,...o})=>o));
  assert.deepEqual(geometry(desktop),geometry(cloud));
  for(const page of cloud.diagnostics){
    assert.deepEqual(page.issues,[]);
    assert.ok(page.candidates>1);
  }
  const sparse=await composeCloudPlan(plan,[{slot:2,width:4,height:3}]);
  assert.deepEqual(sparse.diagnostics.map(x=>x.images),[0,1,0]);
  assert.ok(sparse.art.every(a=>Boolean(a.box)===(a.slot===2)));
  assert.equal(sparse.draft.slides[0].canvas.objects.find(o=>o.binding==='title').splitByGrapheme,false);
  assert.deepEqual(sparse.draft.slides.map(s=>s.body),cloud.draft.slides.map(s=>s.body));
});

test('contrast repair uses the visible panel and leaves readable copy alone',()=>{
  const bounds={left:10,top:20,width:200,height:50};
  const label={type:'Textbox',...bounds,text:'Title',fill:'#ffffff'};
  const panel={type:'Rect',...bounds,fill:'#ffffff',opacity:.9};
  const canvas={width:1080,height:1440,background:'#000000',objects:[panel,label]};
  assert.equal(checkDesign(canvas).repairs,1);
  assert.notEqual(label.fill,'#ffffff');
  assert.equal(checkDesign(canvas).repairs,0);
  panel.opacity=.05;
  assert.equal(checkDesign(canvas).repairs,1);
  assert.equal(label.fill,'#ffffff');
  assert.deepEqual(checkDesign(canvas,{images:[bounds],expected:['Missing']}).issues,['copy','overlap']);
});

test('a failed middle page drains siblings, retries only the hole and respects the concurrency cap',async()=>{
  const done=new Set(),calls=[];
  let active=0,peak=0;
  const opts={done,async render(index){
    calls.push(index);
    if(index)assert.ok(done.has(0));
    peak=Math.max(peak,++active);
    await new Promise(resolve=>setTimeout(resolve,index===1?1:15));
    active--;
    if(index===1&&calls.length===3)throw Error('temporary');
    return {index};
  },async save(i,page){assert.equal(i,page.index);}};
  await assert.rejects(runPageQueue([0,1,2],opts),/temporary/);
  assert.deepEqual([...done],[0,2]);
  assert.equal(peak,2);
  await runPageQueue([0,1,2],opts);
  assert.deepEqual(calls,[0,1,2,1]);
  assert.equal(done.size,3);
});

test('cloud preview checkpoints stay outside the work and survive a fresh job on the same revision',async()=>{
  const id=crypto.randomUUID(),records=new Map();
  const canvas={version:1,width:1080,height:1440,background:'#ffffff',objects:[
    {type:'Textbox',id:'title',left:40,top:40,width:800,height:100,fontSize:45,text:'Original',binding:'title'},
  ]};
  const row={id,title:'Work',revision:5,document:{pages:Array(3).fill(canvas)},studio:{}};
  const user={id:'author',client:{from(){
    let key,patch,expected;
    return {select(){return this;},eq(field,value){
      if(field==='key')key=value;
      if(field==='value->>status')expected=value;
      return this;
    },async maybeSingle(){
      if(!key)return {data:structuredClone(row)};
      if(patch&&expected===records.get(key)?.status)records.set(key,structuredClone(patch));
      return {data:records.has(key)?{key,value:structuredClone(records.get(key))}:null};
    },async upsert({key,value}){records.set(key,structuredClone(value));return {};},
    update({value}){patch=value;return this;}};
  }}};
  const args={id,revision:5,templateId:'journal',scope:'deck',slideIndex:0,execution:'browser'};
  const start=opt=>studioAction(user,'template_restyle_start',{...args,...opt});
  const job=await start();
  const address={workId:id,jobId:job.jobId,revision:5};
  const save=(jobId,page)=>{
    const guide=records.get('job:'+jobId).guides[page];
    return savePreviewPage(user,{...address,jobId,page,elapsedMs:100,
      canvas:{...canvas,background:guide.background,objects:[
        {...canvas.objects[0],fill:guide.titleInk||guide.inks[0],left:100+page},
        {type:'Rect',id:'accent',left:100,top:160,width:120,height:10,fill:guide.accents[0]||guide.inks[0]}
      ]}});
  };
  await assert.rejects(savePreviewPage(user,{...address,page:0,canvas}),/restyled_reference_mismatch/);
  await save(job.jobId,0);
  await save(job.jobId,2);
  await finishWorkflow(user,{...address,error:'Busy'});
  const resumed=await start({resumeJobId:job.jobId});
  const status=()=>studioAction(user,'template_restyle_status',{id,jobId:resumed.jobId,seen:[0]});
  const partial=await status();
  assert.equal(partial.completed,2);
  assert.deepEqual(partial.pages.map(p=>p.slideIndex),[2]);
  await save(resumed.jobId,1);
  await finishWorkflow(user,{...address,jobId:resumed.jobId});
  const ready=await status();
  assert.equal(ready.state,'ready');
  assert.deepEqual(ready.pages.map(p=>p.canvas.objects[0].left),[100,101,102]);
  assert.equal(row.document.pages[0].objects[0].left,40);
  const changed=await start({scope:'page',resumeJobId:job.jobId});
  assert.equal((await studioAction(user,'template_restyle_status',{id,jobId:changed.jobId})).completed,0);
});
