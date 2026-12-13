// Fabric width/height describe pixels in the bitmap, not the displayed frame.
// Keep the original asset and express the crop entirely in editable layer data.
const positive = n => Number.isFinite(n) && n > 0;
const protectedName = /logo|icon|illustration|sticker|screenshot|screen shot|qr[ _-]?code|chart|diagram|product|watermark|\u622a\u5c4f|\u622a\u56fe|\u4e8c\u7ef4\u7801|\u56fe\u6807|\u56fe\u8868|\u5546\u54c1|\u63d2\u753b/i;
function photoEligible(image) {
  return !image.cropX && !image.cropY && !image.animationUrl && !image.hasAlpha &&
    !protectedName.test([image.name,image.title,image.role].join(' '));
}

export function fitPhoto(image, frame, {background=false}={}) {
  const {width:w,height:h}=image;
  if(![w,h,frame.width,frame.height].every(positive))return null;
  const sx=frame.width/w,sy=frame.height/h;
  const cover=background || (photoEligible(image) && Math.min(sx,sy)/Math.max(sx,sy)>=.5);
  const scale=cover?Math.max(sx,sy):Math.min(sx,sy);
  if(scale>20||scale<.01)return null;
  const width=cover?Math.min(w,frame.width/scale):w;
  const height=cover?Math.min(h,frame.height/scale):h;
  return {
    width,height,scaleX:scale,scaleY:scale,
    cropX:(image.cropX||0)+(w-width)/2,cropY:(image.cropY||0)+(h-height)/2,
    left:frame.left+(frame.width-width*scale)/2,top:frame.top+(frame.height-height*scale)/2
  };
}

const bounds=o=>({left:o.left,top:o.top,width:o.width*(o.scaleX??1),height:o.height*(o.scaleY??1)});
const plain=o=>!o.angle&&!o.skewX&&!o.skewY&&(!o.originX||o.originX==='left')&&(!o.originY||o.originY==='top');
const visible=o=>o.visible!==false&&o.opacity!==0;
function intersects(a,b){
  return a.left<b.left+b.width && a.top<b.top+b.height &&
    a.left+a.width>b.left && a.top+a.height>b.top;
}

// An inferred frame must be a nearby backing panel with a single hero photo.
// Do not consume a text column, a collage, or intentional poster whitespace.
function panelFor(canvas,image){
  const box=bounds(image);
  const layers=canvas.objects;
  for(let i=layers.indexOf(image)-1;i>=0;i--){
    const panel=layers[i];
    if(panel.type!=='Rect'||!visible(panel)||!plain(panel)||panel.fill==='transparent')continue;
    const b=bounds(panel);
    const gaps=[box.left-b.left,box.top-b.top,b.left+b.width-box.left-box.width,b.top+b.height-box.top-box.height];
    if(Math.min(...gaps)<-1)continue;
    const edge=Math.min(b.width,b.height);
    if(edge<Math.min(canvas.width,canvas.height)*.18||b.width*b.height>=canvas.width*canvas.height*.94)return;
    const inset=Math.max(0,Math.min(...gaps));
    if(inset>edge*.07||Math.max(...gaps)-inset<edge*.055)return;
    const frame={left:b.left+inset,top:b.top+inset,width:b.width-2*inset,height:b.height-2*inset};
    if(box.width*box.height<frame.width*frame.height*.45)return;
    if(layers.some(o=>o!==image&&visible(o)&&(o.text||o.type==='Image'||o.type==='Group')&&intersects(bounds(o),frame)))return;
    return frame;
  }
}

// Only run during generation, never when opening or exporting a saved document.
export function fitGeneratedPhotos(canvas,source){
  for(const image of canvas.objects){
    if(image.type!=='Image'||!plain(image)||!visible(image)||image.locked||image.layoutLocked||
       image.assetRef?.kind!=='source'||!photoEligible(image))continue;
    const ref=image.assetRef;
    const original=source?.objects.find(o=>o.type==='Image'&&o.assetRef?.sourceId===ref.sourceId&&
      (o.assetRef.imageIndex??0)===(ref.imageIndex??0));
    if(original&&!photoEligible(original))continue;
    const frame=panelFor(canvas,image);
    const bitmap=original??image;
    // Models sometimes emit frame dimensions as source pixels. Correct them
    // even for a standalone image if the proposed crop exceeds the bitmap.
    if(!frame&&(!original||(image.width<=original.width&&image.height<=original.height)))continue;
    const fit=fitPhoto(bitmap,frame??bounds(image));
    if(!fit)continue;
    if(image.cornerRadius)image.cornerRadius*=(image.scaleX??1)/fit.scaleX;
    Object.assign(image,fit);
  }
  return canvas;
}
