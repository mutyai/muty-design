import { randomUUID } from 'node:crypto';
import { z } from 'zod';


const color=z.string().regex(/^#[a-fA-F0-9]{6}$/);
export const quickPlanSchema=z.object({
 title:z.string().min(1).max(40),caption:z.string().min(1).max(1500),tags:z.array(z.string().max(24)).min(1).max(10),
 style:z.object({motif:z.enum(['notebook','minimal','bold']),background:color,ink:color,accent:color,secondary:color,muted:color,titleFont:z.enum(['STKaiti','PingFang SC','Songti SC','Georgia']),artwork:z.string().max(600),nativeIcons:z.boolean().optional()}).strict(),
 pages:z.array(z.object({
  layout:z.enum(['rows','cards','sidebar']).optional(),kind:z.enum(['cover','content','summary']),title:z.string().min(1).max(60),kicker:z.string().max(45),
  blocks:z.array(z.object({heading:z.string().max(24),body:z.string().max(100),imageBrief:z.string().max(350)}).strict()).max(3),
  imageBrief:z.string().max(500),footer:z.string().max(65),sourceIds:z.array(z.string()).max(20),
 }).strict()).min(1).max(15),
}).strict();

export function pagePlanBody(page){
 return page.blocks.map(block=>[block.heading,block.body].filter(Boolean).join('\n')).filter(Boolean).join('\n');
}

export function pageIllustrationSlots(page){
 const main=page.imageBrief?[{key:'image',brief:page.imageBrief}]:[];
 const blocks=page.blocks.flatMap((block,index)=>block.imageBrief?[{key:'art'+(index+1),brief:block.imageBrief}]:[]);
 if(page.composition)return [...main,...blocks];
 return page.kind==='cover'?[...main,...blocks].slice(0,1):blocks.length?blocks:main;
}

const node=(type,values)=>({type,id:randomUUID(),originX:'left',originY:'top',...values});
const rect=(x,y,w,h,fill,extra={})=>node('Rect',{left:x,top:y,width:w,height:h,fill,...extra});
export function frame(style){
 const {background,muted,secondary,motif}=style,objects=[];
 if(motif==='notebook'){
  objects.push(node('Path',{name:'hand_drawn_notebook_border',left:30,top:45,width:1020,height:1350,fill:'transparent',stroke:muted,strokeWidth:3,path:[['M',72,4],['Q',460,-3,953,4],['Q',1015,7,1018,70],['L',1014,1280],['Q',1010,1347,948,1348],['Q',490,1342,70,1350],['Q',3,1347,3,1280],['L',0,75],['Q',1,6,72,4]]}));
  for(const x of [130,225,320])objects.push(node('Circle',{name:'binder_ring',left:x,top:25,width:30,height:30,radius:15,fill:background,stroke:muted,strokeWidth:9}));
  objects.push(rect(860,27,145,43,secondary,{name:'translucent_tape',opacity:.7,angle:9,rx:2,ry:2}));
 }else if(motif==='bold')objects.push(rect(0,0,1080,28,style.accent));
 return objects;
}
export function doodle(style,index,x,y){
 const {ink,accent,secondary}=style,stroke={stroke:ink,strokeWidth:3,rx:7,ry:7};
 if(index%3===0)return [rect(x+8,y,210,125,secondary,{...stroke,opacity:.8,angle:-3}),rect(x+22,y+13,180,94,style.background,{...stroke,strokeWidth:2,angle:-3}),rect(x,y+130,235,15,accent,{...stroke,rx:2,ry:2}),rect(x+92,y+136,50,3,ink)];
 if(index%3===1)return [rect(x+40,y-8,155,190,style.background,{...stroke,angle:4}),...Array.from({length:4},(_,i)=>rect(x+66,y+28+i*34,100,2,ink)),...Array.from({length:4},(_,i)=>rect(x+50,y+21+i*34,12,12,i%2?accent:secondary,{stroke:ink,strokeWidth:1}))];
 return [rect(x+15,y,205,150,style.background,{...stroke,angle:-3}),rect(x+42,y+30,62,45,secondary,{rx:12,ry:12,angle:-7}),rect(x+112,y+64,68,46,accent,{rx:14,ry:14,angle:8}),rect(x+205,y-18,9,180,ink,{angle:24}),rect(x+194,y-23,10,30,secondary,{angle:24})];
}
