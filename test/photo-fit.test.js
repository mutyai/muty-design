import test from 'node:test';
import assert from 'node:assert/strict';
import {fitGeneratedPhotos,fitPhoto} from '../cloud/photo-fit.js';

const frame={left:12,top:12,width:968,height:645};
const photo={type:'Image',width:627,height:627,left:12,top:12,assetRef:{kind:'source',sourceId:'lake'}};
function page(image={},extra=[]){
  return {width:1080,height:1440,objects:[
    {type:'Rect',left:0,top:0,width:992,height:669,fill:'gold',shadow:{blur:4}},
    {...photo,...image},...extra
  ]};
}
test('fill a single framed photo once while retaining the asset and frame',()=>{
  const source=page({cornerRadius:12}),copy=structuredClone(source);
  const result=fitGeneratedPhotos(copy,source);
  const image=result.objects[1];
  assert.equal(image.scaleX,image.scaleY);
  assert.equal(image.width*image.scaleX,968);
  assert.equal(image.height*image.scaleY,645);
  assert.equal(image.cropY*2+image.height,627);
  assert.equal(image.cropX,0);
  assert.equal(image.cornerRadius*image.scaleX,12);
  assert.deepEqual(image.assetRef,photo.assetRef);
  assert.deepEqual(result.objects[0],source.objects[0]);
  assert.deepEqual(source,page({cornerRadius:12}));
  const once=structuredClone(result);
  assert.deepEqual(fitGeneratedPhotos(result,source),once);
});
test('center landscape crops and preserve the target position',()=>{
  const fit=fitPhoto({...photo,width:1254},{...frame,width:600,height:600});
  assert.equal(fit.cropX,313.5);
  assert.equal(fit.cropY,0);
  assert.equal(fit.left,12);
  assert.equal(fit.top,12);
});
test('keep protected artwork and extreme ratios fully visible',()=>{
  for(const props of [{name:'Logo'},{title:'Screenshot'},{hasAlpha:true},{height:2000}]){
    const source={...photo,...props},fit=fitPhoto(source,frame);
    assert.equal(fit.height,source.height);
    assert.equal(fit.width,source.width);
    assert.equal(fit.scaleX,fit.scaleY);
  }
});
test('avoid overwriting user crops, locked objects, text columns and collages',()=>{
  for(const input of [page({cropX:4}),page({locked:true}),page({angle:10}),page({role:'icon'}),
    page({},[{left:700,top:50,width:200,height:60,text:'Caption'}]),
    page({},[{...photo,left:700,width:200}])]){
    const copy=structuredClone(input);
    assert.deepEqual(fitGeneratedPhotos(copy,input),input);
  }
});
test('convert oversized layer dimensions into a proportional crop without a panel',()=>{
  const target=page(frame);
  target.objects.shift();
  const image=fitGeneratedPhotos(target,page()).objects[0];
  assert.equal(image.width,627);
  assert.equal(image.width*image.scaleX,968);
  assert.equal(image.height*image.scaleY,645);
});
test('use the foreground frame instead of its offset shadow for a clipped photo',()=>{
  const canvas=page({left:105,top:358,height:580});
  Object.assign(canvas.objects[0],{left:93,top:346,width:894,height:604});
  canvas.objects.unshift({type:'Rect',left:98,top:356,width:896,height:606,fill:'black'});
  const image=fitGeneratedPhotos(canvas,page()).objects[2];
  assert.equal(image.left,105);
  assert.equal(image.top,358);
  assert.equal(image.width*image.scaleX,870);
  assert.equal(image.height*image.scaleY,580);
  assert.equal(image.cropY,104.5);
});
