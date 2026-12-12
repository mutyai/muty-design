import {randomUUID} from 'node:crypto';
import {normalizeCanvasDocument,canvasObjects} from './canvas-document.js';
import {distributeBoundText} from './canvas-text.js';

export const suiteLayouts=[
  ['cover','suite_cover_layout','cover'],['reading','suite_reading_layout','content'],['dense','suite_dense_layout','content'],
  ['points','suite_points_layout','content'],['comparison','suite_comparison_layout','content'],['steps','suite_steps_layout','content'],['closing','suite_closing_layout','summary'],
].map(([id,name,kind])=>({id,name,kind}));
export const designSuites=[
  {id:'suite-editorial',name:'suite_editorial_name',category:'editorial',description:'suite_editorial_description',color:'#b45d43',background:'#faf5ec',ink:'#302d29',muted:'#756c63',panel:'#eee4d6',font:'Songti SC',tags:['magazine','reading','story']},
  {id:'suite-notes',name:'suite_notes_name',category:'educational',description:'suite_notes_description',color:'#326899',background:'#f3f7fb',ink:'#24394d',muted:'#5b7389',panel:'#e4edf5',font:'PingFang SC',tags:['knowledge','learning','engineering','tutorial']},
  {id:'suite-contrast',name:'suite_contrast_name',category:'educational',description:'suite_contrast_description',color:'#b1372d',background:'#f7f6f1',ink:'#252627',muted:'#6e706d',panel:'#eae9e2',font:'PingFang SC',tags:['opinion','comparison','management','analysis']},
].map(s=>({...s,version:1,suite:true,variants:suiteLayouts}));
export const isDesignSuite=id=>designSuites.some(s=>s.id===id);
// Retain separators in each part so multi-frame bindings reconstruct the source verbatim.
export function contentBlocks(body){return String(body||'').match(/[^\n]+\n*|\n+/g)||[];}
export function selectSuiteLayout(slide,index=0,count=1){
  const body=String(slide.body||''),blocks=contentBlocks(body),dense=body.length>230||blocks.length>6;
  if(index===0||slide.kind==='cover'&&count===1)return dense?'reading':'cover';
  if(index===count-1&&count>1)return dense?'dense':'closing';
  if(dense)return 'dense';
  if(blocks.length===2&&/\u5bf9\u6bd4|\u533a\u522b|\u76f8\u6bd4|vs\b|\u5bf9\u7167/i.test(slide.title+' '+body))return 'comparison';
  if(blocks.length>=2&&blocks.length<=6&&Math.max(...blocks.map(s=>s.length))<=85){
    if(/\u6b65\u9aa4|\u6d41\u7a0b|\u7b2c[\u4e00\u4e8c\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d\d]+\u6b65/.test(slide.title+' '+body)||blocks.every(s=>/^\s*\d+[.\u3001\uff09)]/.test(s)))return 'steps';
    if(blocks.length>=3||blocks.every(s=>/^\s*[-•·✓]/.test(s)))return 'points';
  }
  return 'reading';
}
const node=(type,props)=>({type,id:randomUUID(),originX:'left',originY:'top',...props});
export function suiteDocument(id,content={},image=null){
  const s=designSuites.find(s=>s.id===id);if(!s)return null;
  const index=content.index||0,count=content.count||1,requested=content.variant==='content'?'reading':content.variant,objects=[];
  let layout=requested||selectSuiteLayout(content,index,count);
  if(!suiteLayouts.some(v=>v.id===layout))throw Error('suite_layout_not_found');
  const blocks=contentBlocks(content.body);
  if(['points','steps'].includes(layout)&&(blocks.length<2||blocks.length>6))layout='dense';
  const rect=(x,y,w,h,fill,extra={})=>objects.push(node('Rect',{left:x,top:y,width:w,height:h,fill,...extra}));
  const text=(value,binding,x,y,w,h,size,extra={})=>objects.push(node('Textbox',{name:({title:'Page title',body:'Page body',note:'Page note',pageNumber:'Page number',footer:'Project byline'})[binding]||'Section decoration',text:String(value??''),left:x,top:y,width:w,height:h,fontSize:size,fontFamily:'PingFang SC',fill:s.ink,lineHeight:1.38,splitByGrapheme:true,...(binding?{binding,role:['title','body'].includes(binding)?binding:'decoration'}:{}),...extra}));
  const body=String(content.body||''),title=String(content.title||'A new perspective');
  rect(0,0,18,1440,s.color,{name:'Suite border',locked:true});
  if(id==='suite-notes'){rect(18,0,1062,124,s.panel);for(let i=0;i<4;i++)rect(78+i*48,132,32,7,s.color,{opacity:.25+i*.18});}
  if(id==='suite-editorial'){rect(78,130,924,2,s.ink);rect(78,1346,924,1,s.panel);}
  if(id==='suite-contrast'){rect(18,0,1062,124,s.ink);text(String(index+1).padStart(2,'0'),null,746,142,256,235,172,{fill:s.color,opacity:.08,fontWeight:'bold'});}
  const headerInk=id==='suite-contrast'?'#ffffff':s.muted;
  text(s.name,null,78,61,720,44,24,{fill:headerInk});text(`${String(index+1).padStart(2,'0')} / ${String(count).padStart(2,'0')}`,'pageNumber',865,61,137,44,24,{textAlign:'right',fill:headerInk});
  const titleY=layout==='cover'?235:164,titleH=layout==='cover'?360:225;
  const titleUnits=[...title].reduce((n,c)=>n+(c.charCodeAt(0)<128?.6:1),0),titleLines=Math.max(title.split('\n').length,Math.ceil(titleUnits*58/924));
  const bodyStart=Math.max(300,164+Math.min(225,58*1.13*(1+(titleLines-1)*1.2))+54);
  text(title,'title',78,titleY,924,titleH,layout==='cover'?84:58,{fontFamily:s.font,fontWeight:'bold',lineHeight:1.2});
  let imageFrame=null;
  if(layout==='cover'){
    rect(78,166,id==='suite-contrast'?924:54,12,s.color);rect(78,658,924,572,s.panel,{rx:id==='suite-contrast'?0:18,ry:id==='suite-contrast'?0:18,name:'Cover content panel'});
    imageFrame=image?{x:630,y:710,w:325,h:435}:null;
    text(body,'body',116,706,image?470:840,465,42);
  }else if(layout==='points'||layout==='steps'||layout==='comparison'){
    const two=layout==='comparison',gap=24,top=bodyStart,available=1230-top;
    const parts=two?distributeBoundText(body,[{width:450,height:available},{width:450,height:available}]):contentBlocks(body);
    parts.forEach((part,i)=>{
      const x=two?78+i*474:78,y=two?top:top+i*(available/parts.length),w=two?450:924,h=two?available:available/parts.length-gap;
      rect(x,y,w,h,s.panel,{rx:id==='suite-contrast'?0:12,ry:id==='suite-contrast'?0:12,...(id==='suite-contrast'?{stroke:s.ink,strokeWidth:2}:{}),name:two?'Comparison panel':'Key-point panel'});
      const numbered=layout==='steps'&&!/^\s*\d+[.\u3001\uff09)]/.test(part);
      if(numbered){text(String(i+1).padStart(2,'0'),null,x+20,y+23,70,48,28,{fill:s.color,fontWeight:'bold'});}
      text(part,'body',x+(numbered?104:28),y+22,w-(numbered?132:56),h-44,two?36:39,{bindingJoin:'concat'});
    });
  }else{
    const top=layout==='closing'?Math.max(410,bodyStart):bodyStart;
    if(id==='suite-notes'){rect(60,top-18,960,1242-top,'#ffffff',{rx:12,ry:12});rect(60,top-18,7,1242-top,s.color);}
    if(layout==='closing')rect(78,421,54,12,s.color);
    imageFrame=image&&layout==='reading'&&body.length<150?{x:684,y:813,w:318,h:380}:null;
    text(body,'body',78,top,imageFrame?555:924,1230-top,layout==='dense'?34:layout==='closing'&&body.length<120?48:38);
  }
  if(imageFrame){const {x,y,w,h}=imageFrame,scale=Math.max(w/image.width,h/image.height);objects.push(node('Image',{name:'Page artwork',role:'decoration',assetRef:image.assetRef,left:x,top:y,width:w/scale,height:h/scale,scaleX:scale,scaleY:scale,cropX:(image.width-w/scale)/2,cropY:(image.height-h/scale)/2}));}
  text(content.note||'','note',78,1260,924,72,24,{fill:s.muted});text(content.footer||'','footer',78,1366,924,48,18,{fill:s.muted});
  return normalizeCanvasDocument({version:1,width:1080,height:1440,templateId:id,templateVersion:1,layoutId:layout,background:s.background,objects});
}
export function suiteSlots(canvas){return canvasObjects(canvas).filter(o=>o.binding).map(o=>({objectId:o.id,field:o.binding,width:o.width,height:o.height,minFontSize:o.binding==='body'?32:o.binding==='title'?44:undefined}));}
