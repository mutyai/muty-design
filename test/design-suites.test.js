import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
process.env.CONTENT_STUDIO_HOME=await fs.mkdtemp(path.join(os.tmpdir(),'studio-suites-'));
const {canvasDraft,paginateSuiteSlides,syncCanvasContent,rewriteCanvasSlide}=await import('../server/canvas-draft.js');
const {designSuites}=await import('../server/design-suites.js');
const {canvasObjects}=await import('../server/canvas-document.js');
const {action}=await import('../server/service.js');
after(()=>fs.rm(process.env.CONTENT_STUDIO_HOME,{recursive:true,force:true}));
const bodies=['Learn how a team works through a complete delivery.','Include context.'.repeat(8),'Define goals and acceptance criteria.\nIdentify dependencies and owners.\nSet up continuous feedback.','Before: optimize individual tasks and wait for other teams.\nAfter: collaborate around deliveries and share feedback early.','1. Set delivery goals.\n2. Connect the stages.\n3. Check results continuously.','Keep full details.'.repeat(19),'Start with goals, collaboration and feedback.'];
const titles=['Engineering collaboration','Why change','Three key points','Comparison','Implementation','Detailed explanation','Summary and actions'];
const draft=()=>({title:'Engineering collaboration',body:'Organize the team around delivery.',tags:['engineering'],alternatives:[],slides:bodies.map((body,i)=>({kind:i===0?'cover':i===6?'summary':'content',title:titles[i],body,note:'Keep the source note',sourceIds:[],imageSourceId:null}))});

test('New generation uses supported templates and preserves existing suite canvases',async()=>{
 const original=draft(),next=await canvasDraft({name:'Engineering collaboration'},original,{automatic:true});assert.equal(next.slides.length,7);assert.ok(next.slides.every(s=>s.canvas.templateId==='magazine'));assert.deepEqual(next.slides.map(s=>s.body),original.slides.map(s=>s.body));
 const {suiteDocument}=await import('../server/design-suites.js');const old=draft();old.slides=old.slides.map((slide,index)=>({...slide,canvas:suiteDocument('suite-notes',{...slide,index,count:7})}));old.slides[1].canvas.objects[0].left=99;assert.deepEqual(await canvasDraft({name:'Existing work',draft:old},old,{automatic:true}),old);
});

test('Dense line breaks paginate without dropping characters or overwriting an oversized draft',()=>{
 const body='One line\n'.repeat(25),slide={kind:'content',title:'Long list',body,sourceIds:['source-a'],note:'Note',imageSourceId:null};
 const pages=paginateSuiteSlides([slide]);assert.equal(pages.length,2);assert.equal(pages.map(p=>p.body).join(''),body);assert.ok(pages.every(p=>p.sourceIds[0]==='source-a'));
 assert.throws(()=>paginateSuiteSlides(Array.from({length:30},()=>slide)),{message:"canvas_content_too_long"});assert.equal(slide.body,body);
});

test('Retired suites cannot be selected or applied, while other templates remain available',async()=>{
 const catalog=await action('template_list');assert.equal(catalog.templates.filter(t=>t.origin==='builtin').length,24);assert.ok(catalog.templates.every(t=>!designSuites.some(s=>s.id===t.id)));
 let p=await action('canvas_new',{title:'Existing template'});for(const suite of designSuites)await assert.rejects(action('template_restyle_start',{id:p.id,revision:p.revision,templateId:suite.id}),{message:"template_not_found"});
});
