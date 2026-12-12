import {randomUUID} from 'node:crypto';
import {canvasObjects} from './canvas-document.js';

// Repair ambiguous text slots on a disposable master copy, before inserting user copy.
// Explicit, plausible slots are retained. Names and template IDs are never consulted.
export function repairTemplateTextRegions(canvas,slots){
  const text=canvasObjects(canvas).filter(o=>typeof o.text==='string'&&o.visible!==false);
  const slotFor=o=>slots.find(s=>s.objectId===o.id);
  // Resolve nested Fabric group coordinates into the same page coordinate system.
  const geometry=new Map(),multiply=(a,b)=>[a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]];
  const origin=v=>v==='center'?.5:v==='right'||v==='bottom'?1:typeof v==='number'?v:0;
  const visit=(nodes,parent=[1,0,0,1,0,0])=>{for(const o of nodes){
    const angle=(o.angle||0)*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle),sx=(o.scaleX||1)*(o.flipX?-1:1),sy=(o.scaleY||1)*(o.flipY?-1:1);
    const linear=multiply([c,s,-s,c,0,0],multiply([1,0,Math.tan((o.skewX||0)*Math.PI/180),1,0,0],[sx,0,0,sy,0,0]));
    const dx=(.5-origin(o.originX))*o.width,dy=(.5-origin(o.originY))*o.height;
    const m=multiply(parent,[...linear.slice(0,4),o.left+linear[0]*dx+linear[2]*dy,o.top+linear[1]*dx+linear[3]*dy]);
    const points=[[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]].map(([x,y])=>({x:m[0]*x*o.width+m[2]*y*o.height+m[4],y:m[1]*x*o.width+m[3]*y*o.height+m[5]}));
    const x=Math.min(...points.map(p=>p.x)),y=Math.min(...points.map(p=>p.y));geometry.set(o,{x,y,w:Math.max(...points.map(p=>p.x))-x,h:Math.max(...points.map(p=>p.y))-y,size:o.fontSize*Math.hypot(m[2],m[3])});
    if(o.objects)visit(o.objects,m);
  }};visit(canvas.objects);
  const box=o=>geometry.get(o),size=o=>box(o).size,length=o=>[...o.text.replace(/\s/g,'')].length;
  const assign=(o,field)=>{let s=slotFor(o);if(!s){s={objectId:o.id,width:o.width,height:o.height};slots.push(s);}s.field=field;o.binding=field;return s;};
  let changed=false;
  const body=text.filter(o=>slotFor(o)?.field==='body');
  const tinyFooter=o=>{const b=box(o);return b.y>1260&&b.h<130;};
  const badBody=body.length>0&&body.every(tinyFooter);
  const prose=text.filter(o=>length(o)>=45&&size(o)<55&&box(o).w>300&&box(o).h>150&&box(o).y<1200);
  if(badBody&&prose.length){
    for(const o of body)assign(o,'footer');
    for(const o of prose)assign(o,'body');
    changed=true;
  }
  // A decorative title split into separate glyphs is one replaceable title region.
  const title=text.find(o=>slotFor(o)?.field==='title');
  if(title&&length(title)<=4&&size(title)>=65){
    const cluster=[title];let grew=true;
    while(grew){grew=false;for(const o of text){if(cluster.includes(o)||slotFor(o)||length(o)>8||size(o)<Math.max(45,size(title)*.3)||box(o).y>1100)continue;
      const a=box(o);if(cluster.some(n=>{const b=box(n);return Math.max(a.x-b.x-b.w,b.x-a.x-a.w,0)<140&&Math.max(a.y-b.y-b.h,b.y-a.y-a.h,0)<140;})){cluster.push(o);grew=true;}
    }}
    if(cluster.length>=2){
      const boxes=cluster.map(box),x=Math.min(...boxes.map(b=>b.x)),y=Math.min(...boxes.map(b=>b.y)),right=Math.max(...boxes.map(b=>b.x+b.w)),bottom=Math.max(...boxes.map(b=>b.y+b.h));
      const removed=new Set(cluster);const prune=nodes=>nodes.flatMap(o=>{if(removed.has(o))return [];if(o.objects){o.objects=prune(o.objects);if(!o.objects.length)return [];}return [o];});canvas.objects=prune(canvas.objects);canvas.objects.push(title);
      Object.assign(title,{left:x,top:y,width:Math.min(1000-x,Math.max(360,right-x)),height:Math.min(300,bottom-y),originX:'left',originY:'top',scaleX:1,scaleY:1,angle:0,skewX:0,skewY:0,flipX:false,flipY:false,fontSize:Math.min(76,size(title)),styles:[],text:cluster.slice().sort((a,b)=>a.top-b.top||a.left-b.left).map(o=>o.text).join('')});
      const s=assign(title,'title');s.width=title.width;s.height=title.height;changed=true;
    }
  }
  // A prose-only page needs a real title region, rather than treating the prose as a title.
  if(changed&&!slots.some(s=>s.field==='title')){
    const o=prose[0],b=box(o),height=100,top=Math.max(70,b.y-height-30);
    const heading={type:'Textbox',id:randomUUID(),name:'page_title',originX:'left',originY:'top',left:b.x,top,width:Math.min(940,b.w),height,scaleX:1,scaleY:1,angle:0,text:'',fontSize:48,fontFamily:o.fontFamily,fill:o.fill,lineHeight:1.2,styles:[],binding:'title',role:'title'};
    canvas.objects.push(heading);assign(heading,'title');
  }
  // Imported pages often contain several prose blocks but only one declared body slot.
  // Reuse substantial paragraphs; short labels and sample contact details are not invented content.
  for(const o of canvasObjects(canvas))if(typeof o.text==='string'&&o.visible!==false&&!slotFor(o)&&geometry.has(o)){
    const b=box(o);if(length(o)>=45&&size(o)<=50&&b.w>=300&&b.h>=110&&b.y<1260){assign(o,'body');changed=true;}
  }
  return changed;
}
