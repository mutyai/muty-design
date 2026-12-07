function uint24(value) { return [value & 255, value >> 8 & 255, value >> 16 & 255]; }
function uint32(value) { return new Uint8Array([...uint24(value), value >>> 24]); }
function chunk(tag, payload) {
  return new Blob([tag, uint32(payload.size), payload, new Uint8Array(payload.size % 2)]);
}
function frameImage(data) {
  const view=new DataView(data.buffer),parts=[];
  for(let i=12; i+8<=data.length;) {
    const name=String.fromCharCode(...data.subarray(i,i+4));
    const length=view.getUint32(i+4,true),end=i+8+length+(length%2);
    if(end>data.length)throw Error('Incomplete WebP image.');
    if (['ALPH','VP8 ','VP8L'].includes(name)) parts.push(data.subarray(i,end));
    i=end;
  }
  if(!parts.length)throw Error('This browser cannot export WebP frames.');
  return new Blob(parts);
}
export async function animatedPage(runtime, fabric, doc, asset) {
  const width=Math.min(doc.width,720),height=Math.round(doc.height*width/doc.width);
  const canvas=new fabric.StaticCanvas(document.createElement('canvas'),{width,height,enableRetinaScaling:false});
  try {
    await runtime.load(canvas,doc,asset,{autoplay:false,decodeMotion:true});
    const cycle=Math.min(runtime.motionDuration(canvas),10000);
    if(!cycle)return;
    canvas.setZoom(width/doc.width);
    const frames=Math.max(2,Math.ceil(cycle*12/1000)),delay=Math.round(cycle/frames);
    const contents=[chunk('VP8X',new Blob([Uint8Array.from([18,0,0,0,...uint24(width-1),...uint24(height-1)])])),chunk('ANIM',new Blob([new Uint8Array(6)]))];
    for(let i=0;i<frames;i++){
      await runtime.drawMotion(canvas,i*delay,{timed:true});canvas.renderAll();
      const frame=await new Promise(done=>canvas.lowerCanvasEl.toBlob(done,'image/webp',.88));
      const dimensions=Uint8Array.from([0,0,0,0,0,0,...uint24(width-1),...uint24(height-1),...uint24(delay),2]);
      contents.push(chunk('ANMF',new Blob([dimensions,frameImage(new Uint8Array(await frame.arrayBuffer()))])));
    }
    const webp=new Blob(['WEBP',...contents]);
    return new Blob(['RIFF',uint32(webp.size),webp],{type:'image/webp'});
  }finally{runtime.stopMotion(canvas);await canvas.dispose();}
}
