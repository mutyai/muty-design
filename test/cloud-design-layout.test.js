import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { cloudDesignPlan, composeCloudPlan, DesignLayoutError } from '../cloud/design-layout.js';
import { createFromPlan } from '../cloud/backend.js';
import { composeQuickPlan } from '../server/quick-design-plan.js';
import { quickDesignFixture } from './quick-design-fixture.js';

function example() {
  const style = {...quickDesignFixture.style,titleFont:'Georgia',direction:'A field journal with wide margins and quiet captions.'};
  delete style.motif;
  const page = {
    ...quickDesignFixture.pages[1],kicker:'\u57ce\u5e02\u89c2\u5bdf / STADTNOTIZEN',footer:'\u9605\u8bfb\u4ee5\u540e\uff0c\u5199\u4e0b\u4e00\u5904\u4f60\u8fd8\u60f3\u518d\u53bb\u7684\u5730\u65b9\u3002',
    title:'\u4e0a\u6d77\u6563\u6b65\uff1a\u4ece\u8857\u89d2\u7684\u4e00\u5e62\u5927\u697c\u8d70\u5230\u6811\u5f71\u6df1\u5904\nEin Wochenende in Shanghai',
    blocks:[
      {heading:'\u4ece\u8857\u89d2\u5f00\u59cb',body:'\u5728\u5341\u5b57\u8def\u53e3\u505c\u4e00\u4e0b\uff0c\u627e\u4e00\u627e\u5efa\u7b51\u4e0a\u4e0d\u540c\u5e74\u4ee3\u7559\u4e0b\u7684\u75d5\u8ff9\u3002'.repeat(3),imageBrief:'street'},
      {heading:'\u900f\u8fc7\u7a97\u6237\u770b\u8857\u533a',body:'Wochenendspaziergang durch die Stadt. '.repeat(2),imageBrief:''},
    ],imageBrief:'skyline',composition:{rows:[{cells:['image']},{cells:['title']},{cells:['block1','block2'],firstShare:.54},{cells:['art1']}],treatment:'edge'},
  };
  return { ...quickDesignFixture,style,pages:[page]};
}

test('cloud creation persists the original brief, page plan and only visible editable layers',async()=>{
  let inserted;
  const user={client:{from:()=>({insert:record=>{inserted=record;return {select:()=>({single:async()=>({data:record})})}}})}};
  const designPlan=example();
  const result=await createFromPlan(user,{designPlan,prompt:'Make an illustrated city notebook'});
  assert.equal(inserted.studio.creation.prompt,'Make an illustrated city notebook');
  assert.deepEqual(inserted.studio.outline.pages[0].composition,designPlan.pages[0].composition);
  assert.equal(result.unfilledIllustrations.length,2);
  assert.equal(inserted.document.pages[0].objects.filter(o=>o.type==='Image').length,0);
  const texts=inserted.document.pages[0].objects.filter(o=>o.type==='Textbox');
  assert.equal(texts.find(o=>o.binding==='title').text,designPlan.pages[0].title);
  assert.ok(texts.every(o=>o.top+o.height<=1440));
});

test('custom compositions validate coverage; old plans retain their illustration ordering',async()=>{
  const plan=example();
  plan.pages[0].composition.rows[1].cells=['block2'];
  await assert.rejects(composeCloudPlan(plan),DesignLayoutError);
  const legacy=await composeCloudPlan(cloudDesignPlan.parse(quickDesignFixture));
  assert.deepEqual(legacy.art.map(a=>a.brief),[quickDesignFixture.pages[0].imageBrief,...quickDesignFixture.pages.slice(1).flatMap(p=>p.blocks.map(b=>b.imageBrief))]);
});

test('a shared plan preserves copy, editable pages, and illustration order in both renderers',async()=>{
  const plan=structuredClone(quickDesignFixture);
  plan.pages[0].title='Weekend in Tokyo';
  plan.pages[1].blocks[0].body='Walk along the river.';
  const desktop=composeQuickPlan(plan);
  const cloud=await composeCloudPlan(cloudDesignPlan.parse(plan));
  const copy=({draft})=>draft.slides.map(({title,body,canvas})=>({
    title,body,width:canvas.width,height:canvas.height,
    text:canvas.objects.filter(o=>o.type==='Textbox'&&o.binding==='title').map(o=>o.text),
    editableBody:canvas.objects.filter(o=>o.type==='Textbox'&&o.binding==='body').map(o=>o.text).join('').replace(/\s/g,''),
  }));
  assert.deepEqual(copy(cloud),copy(desktop));
  assert.equal(cloud.draft.slides.length,plan.pages.length);
  const artwork=({art})=>art.map(({page,brief})=>({page,brief}));
  assert.deepEqual(artwork(cloud),artwork(desktop));
});

test('real Fabric wrapping fits the allocated regions, colour rules and pictures at different densities',async t=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  t.after(()=>browser.close());
  const tab=await browser.newPage();
  await tab.addScriptTag({path:'node_modules/fabric/dist/index.min.js'});
  for(const [density,treatment,withImages] of [['airy','edge',true],['compact','numbered',false],['balanced','panels',true]]) {
    const spec=example();spec.style.density=density;
    spec.pages[0].composition.treatment=treatment;
    const uploaded=withImages?[{slot:0,width:1400,height:900},{slot:1,width:400,height:800}]:[];
    const result=await composeCloudPlan(cloudDesignPlan.parse(spec),uploaded);
    const canvas=result.draft.slides[0].canvas;
    const bounds=await tab.evaluate(async doc=>{
      const objects=await window.fabric.util.enlivenObjects(doc.objects);
      return objects.map(o=>({type:o.type,box:o.getBoundingRect()}));
    },canvas);
    const overlap=(a,b)=>a.left<b.left+b.width-.1 && b.left<a.left+a.width-.1 && a.top<b.top+b.height-.1 && b.top<a.top+a.height-.1;
    const textBoxes=bounds.filter(o=>o.type==='textbox').map(o=>o.box);
    assert.ok(textBoxes.length>=6);
    const forbidden=canvas.objects.filter(o=>o.type==='Rect'&&o.opacity===1);
    forbidden.push(...result.art.filter(a=>a.box).map(a=>a.box));
    for(const [i,box] of textBoxes.entries()){
      assert.ok(box.left>=0 && box.top>=0 && box.left+box.width<=1080.1 && box.top+box.height<=1440.1);
      assert.ok(![...textBoxes.slice(i+1),...forbidden].some(other=>overlap(box,other)),density+' overlaps a text or decorative region');
    }
    if(withImages) assert.ok(result.art[0].box.top<canvas.objects.find(o=>o.binding==='title').top);
  }
});
