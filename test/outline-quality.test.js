import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {normalizeCanvasDocument} from '../server/canvas-document.js';
import {syncCanvasContent} from '../server/canvas-draft.js';
import {CANVAS_RATIOS} from '../web/canvas-limits.js';

async function workbench(t){
  const browser=await chromium.launch({channel:'chrome'});
  t.after(()=>browser.close());
  const page=await browser.newPage();
  await page.route('https://layout.test/**',async route=>{
    const name=new URL(route.request().url()).pathname.slice(1);
    if(!name)return route.fulfill({contentType:'text/html',body:'<!doctype html>'});
    const body=name==='locale-runtime.js'?'export const studioText=x=>x,studioLanguage=()=>"en",setStudioLanguage=()=>{}':
      await readFile(new URL('../cloud/'+name,import.meta.url));
    return route.fulfill({contentType:'text/javascript',body});
  });
  await page.goto('https://layout.test/');
  await page.addScriptTag({path:'node_modules/fabric/dist/index.min.js'});
  await page.evaluate(async()=>{
    const {artworkKey}=await import('/artwork-plan.js');
    const {browserWorkflow}=await import('/browser-workflow.js');
    window.runDeck=async(slides,dimensions,modelRequest,options={})=>{
      const creation={prompt:'A field journal in forest green'};
      const outline={draft:{slides},pages:slides.map(()=>({artwork:{mode:'none'},expression:'editorial'}))};
      outline.artworkKey=await artworkKey(outline,creation,[]);
      return browserWorkflow({job:{type:'outline-render'},creation,outline,dimensions,...options.input},
        options.settings||{id:'muty'},options.signal||new AbortController().signal,{modelRequest,savePage:options.savePage});
    };
  });
  return page;
}

for(const outage of [false,true])test('approved copy across formats, isolated outage: '+outage,async t=>{
  const page=await workbench(t);
  const slides=[
    {title:'City walks',body:'A weekend on foot',note:'Field notes'},
    {title:'\u6797\u95f4\u6f2b\u6b65',body:'\u8d70\u8fc7\u6797\u836b\u9053\uff0c\u542c\u98ce\u5439\u8fc7\u6811\u68a2\u3002'.repeat(12),note:'08:30'},
    {title:'At the river',body:'Follow the river from the first bridge to the marina. '.repeat(5).trim(),note:'Bring water.'},
    {title:'Chez Marianne',body:'Caf\u00e9 et croissants.\nPrendre le temps.',note:'10:30'},
    {title:'Return',body:'Meet outside the library.',note:'12:00'},
  ];
  let retained=0,designed=0,calls=0,clean=0;
  for(const [width,height] of Object.values(CANVAS_RATIOS)){
    const result=await page.evaluate(async({slides,width,height,outage})=>{
      let count=0;
      const {canvases}=await runDeck(slides,{width,height},async(_,prompt)=>{
        count++;
        const i=Number(prompt.match(/Design just page (\d+)/)[1])-1;
        if(outage&&i===1)throw new DOMException('Timeout','TimeoutError');
        const objects=['title','body','note'].map((binding,j)=>({
          type:'Textbox',id:'model'+j,binding,fill:'#143a2a',left:50,top:40+j*height*.28,
          width:width-100,height:height*.26,fontSize:Math.round(Math.min(width,height)*.05),
          text:i===2&&j===1?'Truncated':slides[i][binding],
        }));
        if(i===3)objects[1].top=objects[0].top;
        return {canvases:[{background:'#fcf9ee',objects}]};
      });
      return {canvases,count};
    },{slides,width,height,outage});
    calls+=result.count;
    const draft=syncCanvasContent({slides:result.canvases.map(canvas=>({canvas:normalizeCanvasDocument(canvas)}))});
    for(const [i,slide] of draft.slides.entries()){
      if(['title','body','note'].every(k=>slide[k]===slides[i][k]))retained++;
      if(slide.canvas.objects.some(o=>o.id==='model0'))designed++;
      const good=await page.evaluate(async canvas=>{
        const os=await fabric.util.enlivenObjects(canvas.objects);
        const boxes=os.filter(o=>o.type==='textbox').map(o=>o.getBoundingRect());
        return boxes.every((a,i)=>a.left>=0&&a.top>=0&&a.left+a.width<=canvas.width+.1&&a.top+a.height<=canvas.height+.1&&
          !boxes.slice(i+1).some(b=>a.left<b.left+b.width-.1&&b.left<a.left+a.width-.1&&a.top<b.top+b.height-.1&&b.top<a.top+a.height-.1));
      },slide.canvas);
      if(good)clean++;
      else t.diagnostic('Overlap or overflow: '+width+'x'+height+' page '+(i+1));
    }
  }
  t.diagnostic(JSON.stringify({retained,designed,clean,calls}));
  assert.equal(retained,40);
  assert.equal(clean,40);
  assert.ok(designed>=(outage?24:32));
  assert.equal(calls,40);
});

test('timeouts stay bounded and cancellations and account errors never become completed pages',async t=>{
  const page=await workbench(t);
  const summary=await page.evaluate(async()=>{
    const slides=Array.from({length:5},(_,i)=>({title:'Stop '+i,body:'Follow the trail'}));
    const size={width:1080,height:1440};
    const counts=[];
    for(const status of [429,503,401,402,403,'cancel']){
      let calls=0,saved=0,error;
      const controller=new AbortController();
      try{
        await runDeck(slides,size,async()=>{
          calls++;
          if(status==='cancel'){
            controller.abort();
            return {canvases:[{objects:[{}]}]};
          }
          throw Object.assign(Error('Request failed'),{status});
        },{signal:controller.signal,savePage:()=>saved++});
      }catch(e){error=e.status||e.name;}
      counts.push([calls,saved,error??null]);
    }
    return counts;
  });
  assert.deepEqual(summary,[[1,5,null],[2,5,null],[1,0,401],[1,0,402],[1,0,403],[1,0,'AbortError']]);
});

test('reuse uploaded art and cover style when repairing an impossible photo region',async t=>{
  const page=await workbench(t);
  const {canvases,requests}=await page.evaluate(async()=>{
    const slides=[{title:'Day one',body:'Follow the forest trail to the clearing.'},{title:'Day two',body:'Cross the bridge.'}];
    const id='a'.repeat(64);
    const photo=document.createElement('canvas');
    photo.width=900;photo.height=600;
    const requests=[];
    const {canvases}=await runDeck(slides,{width:1080,height:1440},async(_,prompt,{web})=>{
      requests.push({identity:prompt.includes('#112233'),web:!!web});
      return {canvases:[{background:'#112233',objects:[
        {binding:'title',left:80,top:80,width:920,fill:'#112233',fontFamily:'Georgia'},
        {binding:'body',left:80,top:400,width:920,fill:'#ffffff'},
      ]}],artworkBox:{left:10,top:100,width:1800,height:1200}};
    },{input:{files:[{id,title:'Trail',image:true,selected:false,url:photo.toDataURL()}],
      outline:{draft:{slides},pages:[{},{artwork:{mode:"reuse",sourceId:id}}]}},settings:{id:'deepseek',vision:false}});
    return {canvases,requests};
  });
  assert.deepEqual(requests,[{identity:false,web:false},{identity:true,web:false}]);
  const [cover,second]=canvases.map(normalizeCanvasDocument);
  assert.equal(cover.objects.find(o=>o.binding==='title').fill,'#ffffff');
  assert.equal(cover.objects.find(o=>o.binding==='body').splitByGrapheme,false);
  assert.equal(second.background,cover.background);
  assert.equal(second.objects.find(o=>o.binding==='title').fontFamily,'Georgia');
  const image=second.objects.find(o=>o.type==='Image');
  assert.equal(image.assetRef.sourceId,'a'.repeat(64));
  assert.ok(second.objects.filter(o=>o.type==='Textbox').every(o=>o.top>=image.top+image.height*image.scaleY));
});

test('resuming a checkpoint restores the cover without inheriting an old outage',async t=>{
  const page=await workbench(t);
  const state=await page.evaluate(async()=>{
    const dimensions={width:1080,height:1440};
    const cover={...dimensions,version:1,background:'#103040',objects:[{type:'Textbox',binding:'title',text:'Intro',id:'first'}]};
    const slides=[{title:'Intro'},{title:'Return'}];
    const canvasCheckpoint={canvases:[cover],useEditorialLayout:true,artwork:[{mode:'none'},{mode:'none'}],
      sourceIds:[null,null],assets:[],includeArtwork:true};
    const calls=[];
    const {canvases}=await runDeck(slides,dimensions,async(_,prompt)=>{
      calls.push(prompt.includes('Design just page 2')&&prompt.includes('#103040'));
      return {canvases:[{objects:[{binding:'title',id:'second',left:60,top:90,width:900}]}]};
    },{input:{canvasCheckpoint}});
    return {calls,ids:canvases.map(canvas=>canvas.objects[0].id)};
  });
  assert.deepEqual(state,{calls:[true],ids:['first','second']});
});

test('a restyle rejects an echoed source, retries once and passes only the corrected lead to page two',async t=>{
  const page=await workbench(t);
  const result=await page.evaluate(async()=>{
    const text={id:'title',type:'Textbox',text:'Mountains',fill:'#102211',left:50,top:25,width:300,height:70};
    const source={width:1080,height:1440,background:'#eefdee',objects:[text]};
    const master={...source,background:'#FFC72C',objects:[{...text,text:'Sample',left:25,fill:'#151515'}]};
    const changed={...master,objects:[{...master.objects[0],text:text.text}]};
    const prompts=[],saved=[];
    const {browserWorkflow}=await import('/browser-workflow.js');
    const input={job:{type:'template_restyle_start'},request:{scope:'deck'},reference:{variants:[{canvas:master}]},
      draft:{slides:[{canvas:source},{canvas:source}]}};
    const run=echo=>browserWorkflow(input,{id:'muty'},new AbortController().signal,{
      modelRequest:async(_,prompt)=>{
        prompts.push(prompt);
        return {canvases:[echo||prompts.length===1?source:changed]};
      },
      savePage:async({canvas})=>saved.push(canvas.background)
    });
    await run(false);
    let error;
    try{await run(true);}catch(e){error=e.message;}
    return {calls:prompts.length,saved,error,leaked:prompts.some(p=>p.includes('#eefdee')||p.includes('Sample')),
      lead:prompts[2].includes('"lead":{"background":"#FFC72C"')};
  });
  assert.deepEqual(result,{calls:5,saved:['#FFC72C','#FFC72C'],error:'restyled_reference_mismatch',leaked:false,lead:true});
});

test('home reference survives a wrong palette and a model outage without copying sample text',async t=>{
  const page=await workbench(t);
  const result=await page.evaluate(async()=>{
    const {browserWorkflow}=await import('/browser-workflow.js');
    const {artworkKey}=await import('/artwork-plan.js');
    const slides=[{title:'Farm returns',body:'Compare costs and sales',note:'Source notes'},{title:'Costs',body:'Feed and shelter'}];
    const creation={prompt:'Farm economics',templateId:'fixture'};
    const outline={method:'template',draft:{slides},pages:slides.map(()=>({artwork:{mode:'none'}}))};
    outline.artworkKey=await artworkKey(outline,creation,[]);
    const dimensions={width:1080,height:1440};
    const variants=['#123AB9','#102B86'].map(background=>({canvas:{...dimensions,background,objects:[
      {type:'Textbox',binding:'title',left:56,top:120,width:968,height:100,fontSize:82,text:'Sample only',fill:'#FFFAE9'},
      {type:'Rect',left:56,top:53,width:385,height:50,fill:'#FFCF36'}
    ]}}));
    const prompts=[];
    const {canvases}=await browserWorkflow({job:{type:'outline-render'},creation,outline,dimensions,reference:{variants}},
      {id:'muty'},new AbortController().signal,{modelRequest:async(_,prompt)=>{
        prompts.push(prompt);
        if(prompts.length===2)throw new Error('Unavailable');
        return {canvases:[{background:'#F6F2E5',objects:['title','body','note'].map((binding,i)=>({
          binding,left:50,top:100+i*300,width:950,fontSize:54,fill:'#121212'
        }))}]};
      }});
    return {pages:canvases.map(c=>[c.background,c.objects.find(o=>o.binding==='title').fill,
      c.objects.some(o=>o.fill==='#FFCF36'),c.objects.find(o=>o.binding==='body').text]),
      leaked:prompts.some(p=>p.includes('Sample only'))};
  });
  assert.deepEqual(result,{pages:[['#123AB9','#FFFAE9',true,'Compare costs and sales'],
    ['#102B86','#FFFAE9',true,'Feed and shelter']],leaked:false});
});

test('cover respects the wide master, frame marks and the body card contrast',async()=>{
  const {referencePhoto,fitOutline}=await import('../cloud/outline-layout.js');
  const guide={width:1080,titleInk:'#FFFAE9',inks:['#102B86','#FFFAE9'],layout:[{type:'Image',box:[56,363,968,645]}]};
  const canvas={width:1080,height:1440,background:'#123AB9',objects:[
    {type:'Rect',left:42,top:290,width:738,height:738,fill:'#FFCF36'},
    {type:'Rect',left:682,top:1018,width:98,height:10,fill:'#FA642C'},
    {type:'Rect',left:56,top:1058,width:961,height:230,fill:'#FFFAE9'},
    {binding:'body',left:87,top:1110,width:880,fontSize:48,fill:'#ffffff'}
  ]};
  const photo=referencePhoto({width:627,height:627},{left:56,top:304,width:710,height:710},canvas,canvas,guide);
  assert.equal(photo.width*photo.scaleX,968);
  assert.equal(canvas.objects[0].width,996);
  assert.equal(canvas.objects[1].left,940);
  const page=fitOutline(canvas,{body:'A\nB\nC'},photo,0,{},guide);
  const body=page.objects.find(o=>o.binding==='body');
  assert.ok(body.top+body.height<1288);
  assert.equal(body.fill,'#102B86');
});
