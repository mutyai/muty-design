import test from 'node:test';
import assert from 'node:assert/strict';
import {startRestyle,restyleTask,discardRestyle,composeRestyle,composeRatioReflow} from '../server/template-restyle.js';
const words={id:'words',type:'Textbox',binding:'body',text:'Recently edited body'};
const image={id:'photo',type:'Image',width:300,height:200,assetRef:{kind:'source',sourceId:'chosen',imageIndex:0}};
const doc={version:1,width:1080,height:1440,objects:[words,image]};
const options={x:70,y:90,w:600,h:200,ink:'#284568',size:40,bold:false,align:'left',font:'Songti SC'};
const plan={background:'#eeffff',panels:[],placements:[{...options,id:'photo'},{...options,id:'words',y:460}]};
test('Restyling preserves edited text and artwork and rejects missing layers',()=>{
  const {canvas}=composeRestyle(doc,plan,'journal');
  assert.equal(canvas.objects[1].text,words.text);
  assert.deepEqual(canvas.objects[0].assetRef,image.assetRef);
  assert.throws(()=>composeRestyle(doc,{...plan,placements:plan.placements.slice(1)},'journal'),{message:"restyled_page_missing_original_elements"});
});
test('Aspect ratio reflow locks the original background, fonts, colors, artwork and template',()=>{
  const photo={...image,id:'photo',left:200,top:240,cropX:31,flipX:true};
  const text={...words,fontFamily:'Songti SC',fontSize:48,fontWeight:'bold',textAlign:'center',fill:'#183151',
    styles:[{start:0,end:1,style:{fill:'#c64026',fontSize:52}}]};
  const original={...doc,templateId:'journal',layoutId:'cover',background:'#f7f4eb',objects:[photo,text]};
  const {canvas}=composeRatioReflow(original,{width:1080,height:810},{
    layer0:{...options,x:25,ink:'#ff0000'},layer1:{...options,x:650,font:'Arial',ink:'#00ff00'},
  });
  assert.equal(canvas.background,original.background);
  assert.equal(canvas.layoutId,original.layoutId);
  assert.equal(canvas.templateId,original.templateId);
  assert.deepEqual(canvas.objects.map(o=>o.id),['photo','words']);
  assert.deepEqual(canvas.objects[0].assetRef,photo.assetRef);
  assert.equal(canvas.objects[0].cropX,photo.cropX);
  assert.equal(canvas.objects[0].flipX,true);
  const newText=canvas.objects[1];
  for(const key of ['text','fontFamily','fontWeight','textAlign','fill'])assert.equal(newText[key],text[key]);
  assert.equal(newText.styles[0].style.fill,text.styles[0].style.fill);
  assert.equal(newText.left,650);
});
test('Restyling reports completed pages and cancellation preserves the original',async()=>{
  const project={id:'verify',revision:3,draft:{slides:[{canvas:doc},{canvas:doc}]}};
  const before=structuredClone(project);
  const second=Promise.withResolvers();
  let calls=0;
  const {jobId}=startRestyle(project,{templateId:'journal',scope:'deck',references:['data:image/png;base64,AA==']},async({signal})=>{
    if(++calls===2){second.resolve();await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));}
    return plan;
  });
  await second.promise;
  const task=restyleTask(project.id,jobId);
  assert.equal(task.total,2);assert.equal(task.completed,1);assert.equal(task.page,2);
  discardRestyle(task);
  assert.throws(()=>restyleTask(project.id,jobId));
  assert.deepEqual(project,before);
});
test('A rate-limited second page retries while resume reuses the completed first page',async()=>{
  const project={id:'limited',revision:1,draft:{slides:[{canvas:doc},{canvas:doc}]}};
  const args={templateId:'journal',scope:'deck',references:['data:image/png;base64,AA==']};
  let calls=0,waits=0;
  const runner=async()=>{calls++;if(calls===2||calls===3)throw Error('429 Too Many Requests');return plan;};
  const wait=async()=>{waits++};
  const {jobId}=startRestyle(project,args,runner,wait);
  const task=restyleTask(project.id,jobId);
  try{
    while(task.state==='running')await new Promise(r=>setTimeout(r,5));
    assert.equal(task.state,'paused');assert.equal(task.completed,1);assert.equal(waits,1);
    assert.equal(startRestyle(project,args,runner,wait).jobId,jobId);
    while(task.state==='running')await new Promise(r=>setTimeout(r,5));
    assert.equal(task.state,'ready');assert.equal(task.completed,2);assert.equal(calls,4);
    assert.deepEqual(task.pages.map(p=>p.slideIndex),[0,1]);
  }finally{discardRestyle(task);}
});
test('A five-page set uses one plan and assigns matching or free layouts to the three content pages',async()=>{
  const {default:sharp}=await import('sharp');
  const refs=[];
  for(let i=0;i<5;i++){
    const image=await sharp({create:{width:24,height:32,channels:3,background:{r:i*50,g:120,b:170}}}).png().toBuffer();
    refs.push('data:image/png;base64,'+image.toString('base64'));
  }
  const project={id:'suite',revision:1,draft:{slides:['Cover','Travel route','Booking checklist'].map(text=>({canvas:{...doc,objects:[{...words,text},image]}}))}};
  const calls=[];
  const runner=async input=>{
    calls.push(input);
    if(calls.length===1)return {style:'cream paper and indigo typography',matches:[4,2,0]};
    return plan;
  };
  const {jobId}=startRestyle(project,{templateId:'guide',scope:'deck',references:refs},runner);
  const task=restyleTask(project.id,jobId);
  try{
    while(task.state==='running')await new Promise(r=>setTimeout(r,5));
    assert.equal(task.state,'ready',task.error);
    assert.match(calls[0].prompt,/Travel route/);
    assert.equal((await sharp(calls[0].images[0]).metadata()).height,872);
    assert.deepEqual(calls.slice(1).map(c=>c.images.map(i=>i.toString('base64'))),[[refs[3].split(',')[1]],[refs[1].split(',')[1]],[]]);
    for(const call of calls.slice(1))assert.match(call.prompt,/indigo typography/);
    assert.deepEqual(task.pages.map(p=>p.canvas.objects.find(o=>o.id==='words').text),['Cover','Travel route','Booking checklist']);
  }finally{discardRestyle(task);}
});

test('desktop preview retains out-of-order successes and retries the missing page only',async()=>{
  const project={id:'retry',revision:5,draft:{slides:Array(3).fill({canvas:doc})}};
  const args={templateId:'journal',scope:'deck',references:['data:image/png;base64,AA==']};
  const calls=[];
  const runner=async({runDir,prompt})=>{
    const index=Number(runDir.split('/').at(-1));
    if(index)assert.match(prompt,/lead page typography/);
    calls.push(index);
    if(index===1&&calls.length===2)throw Error('temporary');
    return plan;
  };
  const task=restyleTask(project.id,startRestyle(project,args,runner).jobId);
  try{
    while(task.state==='running')await new Promise(r=>setTimeout(r,5));
    assert.equal(task.state,'failed');
    assert.deepEqual(task.pages.map(p=>p.slideIndex),[0,2]);
    assert.equal(startRestyle(project,args,runner).jobId,task.id);
    while(task.state==='running')await new Promise(r=>setTimeout(r,5));
    assert.equal(task.state,'ready');
    assert.deepEqual(task.pages.map(p=>p.slideIndex),[0,1,2]);
    assert.deepEqual(calls,[0,1,2,1]);
    assert.equal(task.timing.attempts,2);
  }finally{discardRestyle(task);}
});
