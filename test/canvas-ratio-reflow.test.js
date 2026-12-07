import test from 'node:test';
import assert from 'node:assert/strict';
import {draftForRatio,ratioReflowSource,saveRatioLayout} from '../server/canvas-ratio-layouts.js';
import {canvasDimensions,canvasRatio,canReuseCanvasRatio,reflowCanvasLayout} from '../web/canvas-limits.js';

test('封面插图保持比例，方版扩大画面，横版改为图文分栏', () => {
  const original={...canvasDimensions(),objects:[
    {id:'art',type:'Image',left:0,top:0,width:1080,height:1440,scaleX:1,scaleY:1,assetRef:{kind:'design',id:'art'}},
    {id:'title',type:'Textbox',left:65,top:1100,width:940,height:140,fontSize:90,text:'北京漫游'},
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

test('历史作品跨比例来回切换后精确找回原版式，保留后续文字编辑', () => {
  const original={...canvasDimensions(),background:'#f7f4eb',objects:[
    {id:'photo',type:'Image',left:0,top:100,width:1080,height:600,scaleX:1,scaleY:1},
    {id:'words',type:'Textbox',left:72,top:50,width:940,height:80,fontSize:68,text:'工程师'},
  ]};
  const draft=canvas=>({slides:[{canvas}]});
  const wide=reflowCanvasLayout(original,canvasDimensions('4:3'));
  const degraded=reflowCanvasLayout(wide,canvasDimensions('3:4'));
  let project={draft:draft(degraded),draftHistory:{undo:[original,wide].map(canvas=>({label:'编辑自由画布',draft:draft(canvas)}))}};
  assert.deepEqual(draftForRatio(project,'3:4').draft.slides[0].canvas,original);
  const oldReflow={...wide,background:'#1aa8b0'};
  const reflowed={draft:draft(oldReflow),draftHistory:{undo:[
    {label:'编辑自由画布',draft:draft(original)}, {label:'按新比例重新排版',draft:draft(wide)},
  ]}};
  assert.deepEqual(ratioReflowSource(reflowed).slides[0].canvas,original);
  for(const ratio of ['4:3','1:1','3:4']){
    const {draft:next}=draftForRatio(project,ratio);
    saveRatioLayout(project,next);
    project=JSON.parse(JSON.stringify({...project,draft:next}));
  }
  assert.deepEqual(project.draft.slides[0].canvas,original);
  project.draft.slides[0].canvas.objects[1].text='更新后的正文';
  assert.equal(draftForRatio(project,'4:3').draft.slides[0].canvas.objects[1].text,'更新后的正文');
});

test('新增比例使用原生尺寸，跨度大时需要主动重排',()=>{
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
