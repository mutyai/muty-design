import test from 'node:test';
import assert from 'node:assert/strict';
import {draftForRatio,ratioReflowSource,saveRatioLayout} from '../server/canvas-ratio-layouts.js';
import {canvasDimensions,canvasRatio,canReuseCanvasRatio,reflowCanvasLayout} from '../web/canvas-limits.js';

test('Cover artwork keeps its aspect ratio, expands on a square page and shares columns in landscape', () => {
  const original={...canvasDimensions(),objects:[
    {id:'art',type:'Image',left:0,top:0,width:1080,height:1440,scaleX:1,scaleY:1,assetRef:{kind:'design',id:'art'}},
    {id:'title',type:'Textbox',left:65,top:1100,width:940,height:140,fontSize:90,text:'Walk'},
    {id:'texture',type:'Image',left:0,top:0,width:1080,height:1440,opacity:.5,scaleX:1,scaleY:1},
  ]};
  const square=reflowCanvasLayout(original,canvasDimensions('1:1'));
  assert.equal(square.height,1080);
  assert(square.objects[0].width*square.objects[0].scaleX>790);
  assert.equal(square.objects[0].scaleX,square.objects[0].scaleY);
  assert.equal(square.objects[1].left,65);
  const wide=reflowCanvasLayout(original,canvasDimensions('4:3'));
  assert.equal(wide.height,810);
  assert(wide.objects[0].left+wide.objects[0].width*wide.objects[0].scaleX<wide.objects[1].left);
  assert.equal(wide.objects[1].text,original.objects[1].text);
  assert.equal(wide.objects[1].fontSize,original.objects[1].fontSize);
  assert.equal(original.objects[0].height,1440);
});

test('Switching ratios restores the original layout and preserves later text edits', () => {
  const original={...canvasDimensions(),background:'#f7f4eb',objects:[
    {id:'photo',type:'Image',left:0,top:100,width:1080,height:600,scaleX:1,scaleY:1},
    {id:'words',type:'Textbox',left:72,top:50,width:940,height:80,fontSize:68,text:'Engineer'},
  ]};
  const draft=canvas=>({slides:[{canvas}]});
  const wide=reflowCanvasLayout(original,canvasDimensions('4:3'));
  const degraded=reflowCanvasLayout(wide,canvasDimensions('3:4'));
  let project={draft:draft(degraded),draftHistory:{undo:[original,wide].map(canvas=>({label:'\u7f16\u8f91\u81ea\u7531\u753b\u5e03',draft:draft(canvas)}))}};
  assert.deepEqual(draftForRatio(project,'3:4').draft.slides[0].canvas,original);
  const oldReflow={...wide,background:'#1aa8b0'};
  const reflowed={draft:draft(oldReflow),draftHistory:{undo:[
    {label:'\u7f16\u8f91\u81ea\u7531\u753b\u5e03',draft:draft(original)}, {label:'\u6309\u65b0\u6bd4\u4f8b\u91cd\u65b0\u6392\u7248',draft:draft(wide)},
  ]}};
  assert.deepEqual(ratioReflowSource(reflowed).slides[0].canvas,original);
  for(const ratio of ['4:3','1:1','3:4']){
    const {draft:next}=draftForRatio(project,ratio);
    saveRatioLayout(project,next);
    project=JSON.parse(JSON.stringify({...project,draft:next}));
  }
  assert.deepEqual(project.draft.slides[0].canvas,original);
  project.draft.slides[0].canvas.objects[1].text='Updated body text';
  assert.equal(draftForRatio(project,'4:3').draft.slides[0].canvas.objects[1].text,'Updated body text');
});

test('New ratios use native dimensions and major changes require reflow',()=>{
  const expected={'9:16':[1080,1920],'16:9':[1920,1080],'2:3':[1080,1620]};
  for(const [ratio,[width,height]] of Object.entries(expected)){
    assert.deepEqual(canvasDimensions(ratio),{width,height});
    assert.equal(canvasRatio({width,height}),ratio);
  }
  const original=canvasDimensions();
  assert.equal(canReuseCanvasRatio(original,canvasDimensions('2:3')),true);
  assert.equal(canReuseCanvasRatio(original,canvasDimensions('9:16')),false);
  assert.equal(canReuseCanvasRatio(canvasDimensions('4:3'),canvasDimensions('16:9')),false);
});
