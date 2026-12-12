import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { normalizeCanvasDocument } from './canvas-document.js';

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
const text=(value,x,y,w,h,size,fill,binding,extra={})=>node('Textbox',{text:value,left:x,top:y,width:w,height:h,fontSize:size,fontFamily:'PingFang SC',lineHeight:1.25,fill,binding,role:binding==='title'?'title':binding==='body'?'body':'decoration',splitByGrapheme:true,...extra});
function highlight(x,y,w,fill){
 return node('Path',{name:'hand_drawn_highlighter',left:x,top:y,width:w,height:28,fill,opacity:.8,path:[['M',4,4],['Q',w*.3,-2,w-5,3],['Q',w+5,13,w-2,26],['Q',w*.6,30,3,27],['Q',-3,15,4,4],['Z']]});
}
function frame(style){
 const {background,muted,secondary,motif}=style,objects=[];
 if(motif==='notebook'){
  objects.push(node('Path',{name:'hand_drawn_notebook_border',left:30,top:45,width:1020,height:1350,fill:'transparent',stroke:muted,strokeWidth:3,path:[['M',72,4],['Q',460,-3,953,4],['Q',1015,7,1018,70],['L',1014,1280],['Q',1010,1347,948,1348],['Q',490,1342,70,1350],['Q',3,1347,3,1280],['L',0,75],['Q',1,6,72,4]]}));
  for(const x of [130,225,320])objects.push(node('Circle',{name:'binder_ring',left:x,top:25,width:30,height:30,radius:15,fill:background,stroke:muted,strokeWidth:9}));
  objects.push(rect(860,27,145,43,secondary,{name:'translucent_tape',opacity:.7,angle:9,rx:2,ry:2}));
 }else if(motif==='bold')objects.push(rect(0,0,1080,28,style.accent));
 return objects;
}
function doodle(style,index,x,y){
 const {ink,accent,secondary}=style,stroke={stroke:ink,strokeWidth:3,rx:7,ry:7};
 if(index%3===0)return [rect(x+8,y,210,125,secondary,{...stroke,opacity:.8,angle:-3}),rect(x+22,y+13,180,94,style.background,{...stroke,strokeWidth:2,angle:-3}),rect(x,y+130,235,15,accent,{...stroke,rx:2,ry:2}),rect(x+92,y+136,50,3,ink)];
 if(index%3===1)return [rect(x+40,y-8,155,190,style.background,{...stroke,angle:4}),...Array.from({length:4},(_,i)=>rect(x+66,y+28+i*34,100,2,ink)),...Array.from({length:4},(_,i)=>rect(x+50,y+21+i*34,12,12,i%2?accent:secondary,{stroke:ink,strokeWidth:1}))];
 return [rect(x+15,y,205,150,style.background,{...stroke,angle:-3}),rect(x+42,y+30,62,45,secondary,{rx:12,ry:12,angle:-7}),rect(x+112,y+64,68,46,accent,{rx:14,ry:14,angle:8}),rect(x+205,y-18,9,180,ink,{angle:24}),rect(x+194,y-23,10,30,secondary,{angle:24})];
}

export function composeQuickPlan(plan){
 const {style}=plan,count=plan.pages.length,art=[];
 const draft={title:plan.title,alternatives:[],body:plan.caption,tags:plan.tags,slides:[]};
 const pages=plan.pages.map((spec,i)=>{
  const objects=frame(style),slots=[];
  const illustrations=pageIllustrationSlots(spec);
  const addText=(value,x,y,w,h,size,binding,extra={})=>{
   if(!value)return;
   const o=text(value,x,y,w,h,size,style.ink,binding,extra);objects.push(o);slots.push({objectId:o.id,field:binding,width:w,height:h,minFontSize:binding==='body'?28:binding==='title'?54:22,...(binding==='body'?{minLastLine:4}:{})});
  };
  const addArt=(brief,box)=>{if(brief)art.push({page:i,brief,box});};
  const cover=spec.kind==='cover';
  addText(spec.kicker,100,100,880,48,28,'kicker',{fill:style.muted,textAlign:cover?'center':'left'});
  objects.push(highlight(cover?130:100,cover?330:295,cover?820:760,style.accent));
  addText(spec.title,100,cover?160:150,880,cover?275:235,cover?94:84,'title',{fontFamily:style.titleFont,fontWeight:'bold',textAlign:cover?'center':'left',lineHeight:1.15});
  if(cover){
   const copy=pagePlanBody(spec);
   const lines=copy.split('\n').reduce((n,line)=>n+Math.max(1,Math.ceil([...line].reduce((n,c)=>n+(/[\x00-\x7f]/.test(c)?.6:1),0)*36/720)),0);
   const copyHeight=copy?Math.max(85,Math.min(250,lines*48+25)):0;
   if(copy){objects.push(rect(160,450,760,copyHeight,style.secondary,{rx:35,ry:35,opacity:.7}));addText(copy,180,460,720,copyHeight-15,36,'body',{textAlign:'center'});}
   const artTop=Math.max(575,450+copyHeight+30);
   addArt(illustrations[0]?.brief,{left:100,top:artTop,width:880,height:1210-artTop});
  }else{
   const cards=spec.layout==='cards'||spec.layout==='sidebar';
   const main=illustrations[0]?.key==='image',start=420,end=spec.footer?1190:1250;
   const row=(end-start)/Math.max(1,spec.blocks.length);
   for(const [j,b]of spec.blocks.entries()){
    const nativeIcon=style.nativeIcons&&!b.imageBrief&&!main,y=start+j*row,hasArt=main||!!b.imageBrief||nativeIcon,artLeft=!main&&spec.kind==='summary';
    const x=hasArt&&artLeft?405:110,w=hasArt?555:860;
    if(cards)objects.push(rect(82,y-12,main?606:914,row-12,'#FFFDFA',{name:'canvas_card_background',rx:28,ry:28,shadow:{color:'#46332318',blur:10,offsetY:3}}));
    else if(j)objects.push(rect(110,y-22,860,1,style.muted,{opacity:.4}));
    if(b.heading){objects.push(highlight(x,y+40,Math.min(w,b.heading.length*42+28),j%2?style.accent:style.secondary));addText(b.heading,x,y,w,78,44,'body',{fontFamily:style.titleFont,fontWeight:'bold'});}
    addText(b.body,x,y+(b.heading?92:0),w,row-(b.heading?115:20),36,'body');
    addArt(illustrations.find(slot=>slot.key==='art'+(j+1))?.brief,{left:artLeft?100:715,top:y+2,width:artLeft?270:260,height:row-36});
    if(nativeIcon)objects.push(...doodle(style,j,artLeft?110:715,y+30));
   }
   if(main)addArt(spec.imageBrief,spec.layout==='sidebar'?{left:705,top:start,width:295,height:end-start}:{left:715,top:500,width:260,height:550});
  }
  if(spec.footer){objects.push(highlight(110,1280,860,style.accent));addText(spec.footer,120,1250,840,80,32,'footer',{fontFamily:style.titleFont,textAlign:'center'});}
  addText(`${String(i+1).padStart(2,'0')} / ${String(count).padStart(2,'0')}`,850,1340,135,45,26,'pageNumber',{fill:style.muted,textAlign:'right'});
  const body=pagePlanBody(spec);
  if(body.length>350)throw Error('single_page_content_too_long');
  const canvas=normalizeCanvasDocument({version:1,width:1080,height:1440,background:style.background,objects,templateId:'quick-design-v1',designPrompt:style.artwork});
  draft.slides.push({kind:spec.kind,title:spec.title,body,note:'',sourceIds:spec.sourceIds,imageSourceId:null,canvas});
  return {slideIndex:i,canvas,slots,assets:{}};
 });
 return {draft,pages,art};
}
