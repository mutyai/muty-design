import test from 'node:test';
import assert from 'node:assert/strict';
import {trialTemplate} from '../server/template-fit.js';
import {canvasObjects} from '../server/canvas-document.js';

test('Both entry points reuse readable layouts and pass only pages with unbound elements to reflow',async()=>{
 const slides=['Before departure','Day two'].map((title,i)=>({title,body:'Route and meeting time.',kind:i?'content':'cover',note:'',sourceIds:[],imageSourceId:null}));
 const project={name:'Travel',sources:[],draft:{slides}};
 const home=await trialTemplate(project,'knowledge',[0,1]);
 assert.equal(home.pages.size,2);
 for(const [i,slide] of slides.entries()){
   slide.canvas=structuredClone(home.pages.get(i).canvas);
 }
 canvasObjects(slides[0].canvas).find(o=>o.binding==='title').text='Departure today';
 slides[1].canvas.objects.push({id:'annotation',type:'Textbox',text:'Added annotation'});
 const before=structuredClone(slides);
 const editor=await trialTemplate(project,'knowledge',[0,1],{canvas:true});
 assert.equal(editor.pages.size,1);
 assert.equal(editor.pages.get(0).referencePage,home.pages.get(0).referencePage);
 assert.equal(canvasObjects(editor.pages.get(0).canvas).find(o=>o.binding==='title').text,'Departure today');
 assert.deepEqual(slides,before);
});

test('Both entry points retain the matching background and header when text cannot fit',async()=>{
 const colors=['#F6F0E2','#F3B61F','#FF7AB8'];
 const kinds=['cover','content','summary'];
 const variants=kinds.map((kind,i)=>({id:kind,kind,slots:[],canvas:{version:1,width:1080,height:1440,background:colors[i],
   objects:[{id:'band',type:'Rect',left:0,top:416,width:1080,height:186,fill:'#2F54EB'}]}}));
 const entry={id:'color-suite',version:1,origin:'personal',variants};
 const slides=kinds.map(kind=>({kind,title:'Beijing guide',body:'Trip preparation',note:'',canvas:{objects:[{type:'Textbox',text:'Extra note'}]}}));
 for(const canvas of [false,true]){
   const trial=await trialTemplate({draft:{slides}},entry.id,[0,1,2],{entry,canvas});
   assert.equal(trial.pages.size,0);
   assert.deepEqual([...trial.guides.values()].map(g=>g.background),colors);
   assert.match(trial.guides.get(0).instructions,/#2F54EB/);
   assert.match(trial.guides.get(0).instructions,/0,416,1080,186/);
 }
});

test('Exact sizes are preferred, close ratios are fitted, and larger changes are reflowed',async()=>{
 const {canvasDimensions,resizeCanvasLayout}=await import('../web/canvas-limits.js');
 const draft={slides:[{kind:'cover',title:'Weekend trip',body:'Record the route.',note:'',sourceIds:[],imageSourceId:null}]};
 const project={name:'Weekend trip',sources:[],draft};
 const near=await trialTemplate(project,'knowledge',[0],{size:canvasDimensions('4:5')});
 assert.equal(near.pages.get(0)?.canvas.height,1350);
 const landscape=canvasDimensions('4:3');
 const far=await trialTemplate(project,'knowledge',[0],{size:landscape});
 assert.equal(far.pages.size,0);
 assert.match(far.guides.get(0).instructions,/recompose for the target canvas/);
 draft.slides[0].canvas=resizeCanvasLayout(near.pages.get(0).canvas,landscape);
 const editor=await trialTemplate(project,'knowledge',[0],{canvas:true});
 assert.equal(editor.pages.size,0);
 assert.match(editor.guides.get(0).instructions,/recompose for the target canvas/);
});
