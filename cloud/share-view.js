import {createCanvasRuntime} from './canvas-runtime.js';

const {pages,token}=JSON.parse(document.querySelector('#snapshot').textContent);
const runtime=createCanvasRuntime(window.fabric);
const assets=new Map();
function asset(index){
  if(!assets.has(index)){
    const job=(async()=>{
      const response=await fetch('/design/api/remote?share='+encodeURIComponent(token)+'&image='+index);
      if(!response.ok)throw Error('Image unavailable');
      const blob=await response.blob();
      return new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve({dataUrl:reader.result});
        reader.onerror=reject;
        reader.readAsDataURL(blob);
      });
    })();
    assets.set(index,job);
    if(assets.size>24)assets.delete(assets.keys().next().value);
    job.catch(()=>assets.delete(index));
  }
  return assets.get(index);
}
async function preview(i){
  const key='muty-preview-v1:'+token+':'+i;
  try{
    const cached=sessionStorage.getItem(key);
    if(cached?.startsWith('data:image/webp;base64,'))return cached;
  }catch{}
  const page=pages[i],zoom=Math.min(1,900/Math.max(page.width,page.height));
  const canvas=new fabric.StaticCanvas(document.createElement('canvas'),{
    width:Math.round(page.width*zoom),height:Math.round(page.height*zoom),enableRetinaScaling:false
  });
  try{
    await runtime.load(canvas,page,asset,{autoplay:false,decodeMotion:false});
    canvas.setZoom(zoom);
    canvas.renderAll();
    const url=canvas.toDataURL({format:'webp',quality:.83});
    try{sessionStorage.setItem(key,url);}catch{}
    return url;
  }finally{await canvas.dispose();}
}
const queue=new Set();
let running=0;
function pump(){
  while(running<2&&queue.size){
    const frame=queue.values().next().value;
    queue.delete(frame);
    observer.unobserve(frame);
    running++;
    const retry=frame.querySelector('button');
    frame.removeAttribute('data-error');
    frame.querySelector('small').textContent=window.mutyShareText?.loading||'Loading…';
    retry.hidden=true;
    preview(Number(frame.dataset.page)).then(async url=>{
      const next=new Image();
      next.src=url;
      await next.decode();
      frame.querySelector('img').src=url;
      frame.querySelector('span').remove();
    }).catch(()=>{
      frame.dataset.error='true';
      try{sessionStorage.removeItem('muty-preview-v1:'+token+':'+frame.dataset.page);}catch{}
      frame.querySelector('small').textContent=window.mutyShareText?.preview_unavailable||'Preview unavailable';
      retry.hidden=false;
      retry.onclick=()=>{queue.add(frame);pump();};
    }).finally(()=>{running--;pump();});
  }
}
const observer=new IntersectionObserver(entries=>{
  for(const entry of entries){
    if(entry.isIntersecting)queue.add(entry.target);
    else queue.delete(entry.target);
  }
  pump();
},{rootMargin:'240px'});
document.querySelectorAll('[data-page]').forEach(frame=>observer.observe(frame));
