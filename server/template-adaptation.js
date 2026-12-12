import {launchRenderBrowser} from './runtime-dependencies.js';
import {MAX_CANVAS_PAGES} from '../web/canvas-limits.js';

import fs from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {canvasScripts} from './render-canvas.js';
import {canvasObjects,normalizeCanvasDocument} from './canvas-document.js';

// Reflow the original scene. Artwork is retained, including nested illustrations,
// rather than reducing a template to a palette and drawing a replacement design.
export async function adaptTemplatePages(pages,slides,{maxPages=MAX_CANVAS_PAGES}={}){
 const [fabric,runtime]=await canvasScripts();
 const browser=await launchRenderBrowser();
 try{
  const tab=await browser.newPage();await tab.route('**/*',r=>r.abort());await tab.setContent('<!doctype html><body><canvas id="scene"></canvas>');await tab.addScriptTag({content:fabric});
  await tab.addScriptTag({content:runtime.replace(/^export /gm,'')+'\nwindow.flowRuntime=createCanvasRuntime(fabric);'});
  const output=await tab.evaluate(async({pages,slides,maxPages})=>{
   const result=[];let sequence=0;
   const fresh=()=>`flow-${sequence++}`;
   const dimensions=(o,value)=>{const{type,styles,...options}=o;const t=new fabric.Textbox(o.binding==='body'?value.trim():value,{...options,splitByGrapheme:true,styles:{},objectCaching:false});const last=t.textLines.length-1,orphan=t.textLines.some((line,i)=>t._styleMap?.[i]?.offset>0&&(/^[\uff0c\u3002\uff01\uff1f\u3001\uff1b\uff1a\uff09\u300b\u3011\u3009\u300d\u300f]/.test(line.trim())||(i===last||t._styleMap?.[i+1]?.line!==t._styleMap?.[i]?.line)&&[...line.trim()].length<3));const r={height:t.height,orphan};t.dispose();return r;};
   const metrics=(o,value)=>dimensions(o,value).height;
   const rect=o=>({x:o.left,y:o.top,w:o.width*o.scaleX,h:o.height*o.scaleY});
   const overlapX=(a,b)=>a.x<b.x+b.w-4&&a.x+a.w>b.x+4;
   const clone=structuredClone;
   for(let pageIndex=0;pageIndex<pages.length;pageIndex++){
    const source=pages[pageIndex],slide=slides[pageIndex],canvas=new fabric.StaticCanvas('scene',{width:1080,height:1440});
    await flowRuntime.load(canvas,source.canvas,ref=>Promise.resolve(source.assets[JSON.stringify(ref)]));
    const raw=new Map();const rawWalk=objects=>objects.forEach(o=>{raw.set(o.id,o);if(o.objects)rawWalk(o.objects);});rawWalk(source.canvas.objects);
    const slotMap=new Map(source.slots.map(s=>[s.objectId,s])),objects=[];
    // Flatten transforms without rasterising: all original leaves stay editable.
    const flatten=items=>{for(const object of items){if(object.getObjects){flatten(object.getObjects());continue;}
     const o=object.toObject(flowRuntime.props),m=object.calcTransformMatrix(),q=fabric.util.qrDecompose(m),point=new fabric.Point(-object.width/2,-object.height/2).transform(m);
     o.originX='left';o.originY='top';o.left=point.x;o.top=point.y;o.angle=q.angle;o.scaleX=Math.abs(q.scaleX);o.scaleY=Math.abs(q.scaleY);o.flipX=false;o.flipY=q.scaleY<0;o.skewX=q.skewX;o.skewY=0;
     let parent=object.group;while(parent){o.opacity*=parent.opacity;o.visible=o.visible&&parent.visible;o.locked=o.locked||parent.locked;parent=parent.group;}
     delete o.src;delete o.crossOrigin;delete o.clipPath;delete o.resizeFilter;
     if(typeof o.text==='string'){o.splitByGrapheme=true;o.styles=fabric.util.stylesToArray(object.styles,o.text);const s=slotMap.get(o.id);if(s)o.height=s.height||raw.get(o.id).height;}
     objects.push(o);
    }};flatten(canvas.getObjects());await canvas.dispose();
    if(source.semantic){
     // A topic is one semantic heading, even when the master splits it into glyphs.
     const titles=objects.filter(o=>slotMap.get(o.id)?.field==='title').sort((a,b)=>a.top-b.top),bodies=objects.filter(o=>slotMap.get(o.id)?.field==='body');
     const candidates=objects.filter(o=>typeof o.text==='string'&&!bodies.includes(o)&&o.top>60&&o.top<650&&o.fontSize*o.scaleY>=34&&o.width*o.scaleX>200).sort((a,b)=>a.top-b.top);
     const heading=candidates[0]||titles[0]||bodies[0]||objects.find(o=>typeof o.text==='string');
     if(heading){
      const r=rect(heading),title={...clone(heading),id:fresh(),type:'Textbox',left:Math.max(70,Math.min(120,r.x)),top:Math.max(70,Math.min(400,r.y)),width:900,height:220,scaleX:1,scaleY:1,angle:0,skewX:0,skewY:0,flipX:false,flipY:false,fontSize:Math.max(58,Math.min(86,heading.fontSize*heading.scaleY)),lineHeight:1.15,text:slide.title,styles:[],textAlign:'left',binding:'title',role:'title'};
      for(const o of titles){objects.splice(objects.indexOf(o),1);slotMap.delete(o.id);}
      delete title.clipPath;objects.push(title);slotMap.set(title.id,{field:'title',height:220});
      // Retain multiple body regions and their reading order instead of pouring
      // all content into a single box across decorative section dividers.
      const bottom=title.top+Math.min(220,metrics(title,slide.title))+30;
      for(const o of bodies)if(o.top<bottom){const shift=bottom-o.top;o.top=bottom;o.height=Math.max(80,o.height-shift);}
      // Adjacent paragraph slots in the same visual section share one reading
      // region. Large vertical gaps retain separate sections and their artwork.
      const clusters=[];
      for(const o of bodies.slice().sort((a,b)=>a.top-b.top)){
       const group=clusters.at(-1),last=group?.at(-1);
       if(last&&o.top-last.top<230&&Math.abs(o.left-last.left)<150&&Math.abs(o.width*o.scaleX-last.width*last.scaleX)<180)group.push(o);else clusters.push([o]);
      }
      for(const group of clusters)if(group.length>1){const first=group[0],last=group.at(-1);first.height=(last.top+last.height*last.scaleY-first.top)/first.scaleY;first.fontSize=Math.max(34/first.scaleY,first.fontSize);for(const o of group.slice(1)){objects.splice(objects.indexOf(o),1);slotMap.delete(o.id);}slotMap.set(first.id,{field:'body',height:first.height});}
      if(!bodies.length)source.textRegionsRepaired=true;
      for(let i=objects.length-1;i>=0;i--){const o=objects[i],r=rect(o);if(['Circle','Ellipse','Image'].includes(o.type)&&r.w<36&&r.h<36&&bodies.some(b=>Math.abs(b.top-o.top)<160&&Math.abs(b.left-o.left)<100))objects.splice(i,1);}
     }
    }
    const existingBodies=objects.filter(o=>slotMap.get(o.id)?.field==='body'),bodyStart=Math.min(...existingBodies.map(o=>o.top));
    if(!source.semantic&&source.sourceKind!=='cover'&&existingBodies.length>=2&&bodyStart>600&&((slide.body||'').length>120||(slide.body||'').split('\n').length>8)){
     const rows=existingBodies.slice().sort((a,b)=>a.top-b.top),oldTops=rows.map(o=>o.top),start=540,step=(1210-start)/rows.length;
     for(const o of objects){
      const index=rows.indexOf(o);
      if(index>=0){o.top=start+index*step;o.height=(step-28)/o.scaleY;continue;}
      if(o.top>=1200)continue;
      const area=o.width*o.scaleX*o.height*o.scaleY;
      if(o.type==='Image'&&area>400000&&o.top>bodyStart*.5){const bottom=o.top+o.height*o.scaleY;o.top*=.68;o.scaleY=(bottom-o.top)/o.height;}
      else if(o.top<bodyStart){o.top*=.68;if(typeof o.text==='string'){o.fontSize*=.78;o.height*=.78;for(const range of o.styles||[])if(range.style.fontSize)range.style.fontSize*=.78;}else if(o.type==='Image'&&area<400000){o.scaleX*=.8;o.scaleY*=.8;}}
      else if(o.type==='Image'&&area<1200){let near=0;for(let j=1;j<oldTops.length;j++)if(Math.abs(o.top-oldTops[j])<Math.abs(o.top-oldTops[near]))near=j;o.top=start+near*step+(o.top-oldTops[near]);}
     }
    }
    const art=objects.filter(o=>typeof o.text!=='string'),frames=objects.filter(o=>slotMap.has(o.id)&&typeof o.text==='string');
    for(const o of frames){o.binding=slotMap.get(o.id).field;o.styles=[];}
    // Cover templates often have editable label blocks but no declared body slots.
    // Reuse those blocks before finding an empty region, keeping bullets and portraits.
    if(slide.body&&!frames.some(o=>o.binding==='body')){
     const candidates=objects.filter(o=>typeof o.text==='string'&&!frames.includes(o)&&o.top>620&&o.top<1210&&o.fontSize*o.scaleY>=25&&o.width*o.scaleX>130&&o.height*o.scaleY>45).sort((a,b)=>a.top-b.top);
     for(const o of candidates){o.binding='body';o.role='body';o.styles=[];frames.push(o);const r=rect(o);const stop=art.map(rect).filter(a=>a.x>r.x+100&&a.x<1020&&a.y<r.y+r.h&&a.y+a.h>r.y&&a.w*a.h>20000&&a.w*a.h<500000).sort((a,b)=>a.x-b.x)[0];o.width=Math.max(o.width,((stop?.x||980)-r.x-30)/o.scaleX);}
    }
    const blocked=()=>objects.filter(o=>!frames.includes(o)&&o.visible!==false&&(typeof o.text==='string'&&o.text.trim()||o.type==='Image'&&o.width*o.scaleX*o.height*o.scaleY>1200&&o.width*o.scaleX*o.height*o.scaleY<400000)).map(rect);
    // A repaired heading group no longer fences prose into the original narrow side column.
    // Expand within the artwork's free band; retain every illustration and its position.
    if(source.textRegionsRepaired&&frames.filter(o=>o.binding==='body').length===1){
     const body=frames.find(o=>o.binding==='body'),r=rect(body);let left=80,right=1000;
     // A rotated slogan is not a usable paragraph frame. Preserve its visual font,
     // but place prose upright in page coordinates after leaving its original group.
     const physicalSize=body.fontSize*body.scaleY;
     Object.assign(body,{left:r.x,top:r.y,width:r.w,height:r.h,scaleX:1,scaleY:1,angle:0,skewX:0,skewY:0,flipX:false,flipY:false,fontSize:Math.max(34,Math.min(48,physicalSize)),lineHeight:Math.min(body.lineHeight||1.3,1.3),textAlign:source.sourceKind==='cover'?'center':'left'});
     for(const a of blocked())if(a.y<r.y+120&&a.y+a.h>r.y&&a.w*a.h>1200){
      if(a.x+a.w<=r.x+8)left=Math.max(left,a.x+a.w+24);
      else if(a.x>=r.x+r.w-8)right=Math.min(right,a.x-24);
     }
     if(right-left>r.w){body.left=left;body.width=(right-left)/body.scaleX;}
     body.fontSize=Math.max(body.fontSize,34/body.scaleY);
     const headings=frames.filter(o=>o.binding==='title'),start=Math.max(300,...headings.map(o=>o.top+metrics(o,o.text)*o.scaleY+38));
     const readingEnd=Math.min(1230,start+metrics({...body,width:920/body.scaleX},slide.body||'')*body.scaleY+24);
     for(const image of art.filter(o=>o.type==='Image'&&o.visible!==false)){
      const a=rect(image);
      // Compact lower-page illustrations as a unit, preserving aspect ratio and every asset.
      if(a.y>480&&a.w>500&&a.w<1200&&a.h>350&&a.h<1100&&a.y<readingEnd){
       const factor=Math.max(.45,Math.min(.75,(Math.min(1440,a.y+a.h)-readingEnd-24)/a.h));
       image.scaleX*=factor;image.scaleY*=factor;image.left+=(a.w-a.w*factor)/2;image.top=a.y+a.h-a.h*factor;
      }else if(a.y>480&&a.w>150&&a.h>200&&a.w*a.h<400000&&a.y<readingEnd){
       const factor=Math.min(.7,160/a.w);image.scaleX*=factor;image.scaleY*=factor;image.left=1000-a.w*factor;image.top=1400-a.h*factor;
      }else if(a.w<400&&a.h<400&&a.w*a.h<80000&&a.y<readingEnd&&a.y+a.h>start){
       // Small stickers remain visible at the margins instead of fencing prose into columns.
       const factor=Math.min(1,48/a.w);image.scaleX*=factor;image.scaleY*=factor;image.left=a.x+a.w/2<540?14:1018;
      }
     }
     const obstacles=blocked();let best;
     for(let y=start;y<1150;y+=40)for(const x of [80,280,400])for(const w of [920,720,600]){
      if(x+w>1000)continue;let bottom=1310;
      for(const a of obstacles){if(a.x>=x+w||a.x+a.w<=x)continue;if(a.y<=y&&a.y+a.h>y){bottom=y;break;}if(a.y>y)bottom=Math.min(bottom,a.y-24);}
      const h=bottom-y,score=w*h/(1+(y-start)/180);if(h>=180&&(!best||score>best.score))best={x,y,w,h,score};
     }
     if(best){body.left=best.x;body.top=best.y;body.width=best.w/body.scaleX;body.height=best.h/body.scaleY;}
    }
    if(slide.body&&!frames.some(o=>o.binding==='body')){
     const obstacles=[...blocked(),...frames.filter(o=>o.text).map(rect)];let best;
     for(let y=300;y<1200;y+=40)for(let x=80;x<=680;x+=40)for(const w of [880,640,440,280]){
      if(x+w>1000)continue;let bottom=1310;for(const a of obstacles){if(a.x>=x+w||a.x+a.w<=x)continue;if(a.y<=y&&a.y+a.h>y){bottom=y;break;}if(a.y>y)bottom=Math.min(bottom,a.y-24);}
      const h=bottom-y;if(h>=100&&(!best||w*h>best.w*best.h))best={x,y,w,h};
     }
     if(!best)return {error:'template_art_fills_page'};
     const sample=frames.find(o=>o.binding==='title')||objects.find(o=>typeof o.text==='string');const o={type:'Textbox',id:fresh(),originX:'left',originY:'top',left:best.x,top:best.y,width:best.w,height:best.h,scaleX:1,scaleY:1,angle:0,fill:sample?.fill||'#222222',fontFamily:sample?.fontFamily||'PingFang SC',fontSize:38,lineHeight:1.35,text:'',styles:[],binding:'body',role:'body'};objects.push(o);frames.push(o);
    }
    const ordered=field=>frames.filter(o=>o.binding===field).sort((a,b)=>a.top-b.top||a.left-b.left);
    const obstacles=blocked();
    const bounds=new Map(frames.map(o=>[o.id,rect(o)]));
    const capacity=new Map();
    for(const o of frames){const r=bounds.get(o.id),others=[...obstacles,...frames.filter(n=>n!==o).map(n=>bounds.get(n.id))];let bottom=1318;
     for(const a of others)if(overlapX(r,a)&&a.y>r.y+8)bottom=Math.min(bottom,a.y-22);
     const max=Math.max(r.h,Math.min(1318-r.y,bottom-r.y));capacity.set(o.id,Math.max(24,max/o.scaleY));
    }
    // Before splitting, expand a lone prose frame into an unobstructed reading band.
    // Large background photographs are not obstacles; independent artwork still is.
    const prose=ordered('body');
    if(prose.length===1&&slide.body){
     const body=prose[0],min=32/body.scaleY;
     if(metrics({...body,fontSize:min},slide.body)>capacity.get(body.id)){
      const headingBottom=Math.max(80,...ordered('title').map(o=>o.top+metrics(o,slide.title||'')*o.scaleY+32));
      const start=Math.max(headingBottom,Math.min(body.top,500));
      const fixed=[...obstacles,...frames.filter(o=>o!==body&&o.binding!=='title'&&o.text.trim()).map(rect)];let best;
      for(const x of [...new Set([Math.max(70,body.left),80,280,400])])for(const w of [Math.min(920,1000-x),720,600,440]){
       if(w<200||x+w>1000)continue;let bottom=1318;
       for(const a of fixed){if(a.x>=x+w||a.x+a.w<=x)continue;if(a.y<=start&&a.y+a.h>start){bottom=start;break;}if(a.y>start)bottom=Math.min(bottom,a.y-24);}
       const h=bottom-start,probe={...body,width:w/body.scaleX,fontSize:Math.max(34/body.scaleY,Math.min(body.fontSize,48/body.scaleY))};
       const required=metrics(probe,slide.body)*body.scaleY,score=required<=h?1e7+w: w*h;
       if(h>=140&&(!best||score>best.score))best={x,w,h,score};
      }
      if(best){body.left=best.x;body.top=start;body.width=best.w/body.scaleX;body.height=best.h/body.scaleY;capacity.set(body.id,body.height);}
     }
    }
    // Add a small source note only when the original template has no note field.
    if(slide.note&&!ordered('note').length){const o={type:'Textbox',id:fresh(),originX:'left',originY:'top',left:70,top:1385,width:820,height:48,scaleX:1,scaleY:1,angle:0,fontSize:18,fontFamily:'PingFang SC',fill:ordered('body')[0]?.fill||ordered('title')[0]?.fill||'#444444',lineHeight:1.15,text:'',styles:[],binding:'note'};objects.push(o);frames.push(o);capacity.set(o.id,48);}
    const fit=(o,value,min)=>{const next=clone(o);next.text=value;next.styles=[];next.fontSize=Math.max(min,Math.min(next.fontSize, o.binding==='title'?112:48));while((metrics(next,value)>capacity.get(o.id)||dimensions(next,value).orphan)&&next.fontSize>min)next.fontSize=Math.max(min,next.fontSize-1);next.height=metrics(next,value);return next;};
    const prefix=(o,value,min)=>{const probe=fit(o,value,min);if(probe.height<=capacity.get(o.id)+1)return [...value].length;const units=[...value];probe.fontSize=min;let lo=0,hi=units.length;while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(metrics(probe,units.slice(0,mid).join(''))<=capacity.get(o.id))lo=mid;else hi=mid-1;}return lo;};
    const fill=(base,field,value)=>{let rest=value;const targets=ordered(field);for(let i=0;i<targets.length;i++){
      const o=targets[i],min=(field==='title'?40:field==='body'?32:16)/o.scaleY,limit=prefix(o,rest,min),units=[...rest];let end=limit;
      if(i<targets.length-1){
       const share=Math.ceil(units.length/(targets.length-i));end=Math.min(limit,share);let distance=Infinity;
       const choices=field==='title'?[/[\uff1a:]/,/[\uff0c\u3001]/]:[/\n/,/[\u3002\uff01\uff1f\uff1b]/,/[\uff0c\u3001]/];
       for(const separator of choices){for(let n=1;n<=limit;n++)if(separator.test(units[n-1])&&units.slice(0,n).join('').trim()&&Math.abs(n-share)<distance){end=n;distance=Math.abs(n-share);}if(distance<Infinity)break;}

      }else if(limit<units.length){
       // Avoid a nearly full page followed by a tiny tail. Prefer whole paragraphs,
       // then complete sentences; only split inside a sentence when unavoidable.
       const balance=field==='body'&&targets.length===1&&units.length-limit<Math.max(40,limit*.28);
       const desired=balance?Math.ceil(units.length/2):limit;
       end=Math.min(limit,desired);
       for(const separator of [/\n/,/[\u3002\uff01\uff1f\uff1b]/,/[\uff0c\u3001]/]){
        const choices=[];for(let n=Math.max(1,Math.floor(desired*.55));n<=limit;n++)if(separator.test(units[n-1]))choices.push(n);
        if(choices.length){end=choices.sort((a,b)=>Math.abs(a-desired)-Math.abs(b-desired))[0];break;}
       }
      }
      const part=units.slice(0,end).join(''),next=fit(o,part,min);next.binding=field;next.bindingJoin='concat';next.role=field==='title'||field==='body'?field:'decoration';base[base.findIndex(n=>n.id===o.id)]=next;rest=units.slice(end).join('');
     }return rest;};
    let remaining=slide.body||'',continuation=0;
    do{
     const scene=clone(objects),titleLeft=fill(scene,'title',slide.title||''),noteLeft=fill(scene,'note',slide.note||'');
     if(titleLeft||noteLeft)return {error:'template_title_or_note_does_not_fit'};
     const previous=remaining;remaining=fill(scene,'body',remaining);const taken=previous.slice(0,previous.length-remaining.length);
     if(previous&&!taken)return {error:'template_original_body_area_too_small'};
     if(!scene.some(o=>o.binding==='pageNumber'))scene.push({type:'Textbox',id:fresh(),text:'',binding:'pageNumber',left:70,top:1420,width:130,height:18,fontSize:12,fontFamily:'PingFang SC',fill:'#555555',textAlign:'right'});
     result.push({...source,canvas:{...source.canvas,objects:[...scene.filter(o=>typeof o.text!=='string'),...scene.filter(o=>typeof o.text==='string').sort((a,b)=>a.top-b.top||a.left-b.left)],layoutId:'dynamic-original'},sourceSlideIndex:source.slideIndex,continuation,body:taken,warnings:[],variantName:continuation?'Original layout · continuation':'Original layout · fitted'});continuation++;
     if(result.length>maxPages)return {error:'template_adaptation_page_limit',messageValues:{max:maxPages}};
    }while(remaining);
   }
   return {pages:result};
  },{pages,slides,maxPages});
  if(output.error)return output;
  for(const page of output.pages){for(const o of page.canvas.objects)o.id=randomUUID();page.canvas=normalizeCanvasDocument(page.canvas);page.slots=canvasObjects(page.canvas).filter(o=>o.binding).map(o=>({objectId:o.id,field:o.binding,width:o.width,height:o.height}));}
  return output;
 }finally{await browser.close();}
}
