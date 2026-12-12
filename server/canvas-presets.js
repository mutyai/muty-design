import presetCopy from '../web/locales/templates/canvas-presets.zh-CN.json' with {type:'json'};
import { randomUUID } from 'node:crypto';
import { normalizeCanvasDocument } from './canvas-document.js';

// Original layouts, not downloaded marketplace assets. All marks remain editable vectors.
export const canvasPresetCatalog = [
  {id:'photostory',version:1,...presetCopy.photostory,color:'#304a40'},
  {id:'journal',version:1,...presetCopy.journal,color:'#b97b5d'},
  {id:'knowledge',version:1,...presetCopy.knowledge,color:'#c8e589'},
  {id:'tech',version:1,...presetCopy.tech,color:'#3d6af2'},
  {id:'bold',version:1,...presetCopy.bold,color:'#f5d75f'},
];
const n=(type,options)=>({type,id:randomUUID(),originX:'left',originY:'top',...options});
const r=(x,y,w,h,fill,extra={})=>n('Rect',{left:x,top:y,width:w,height:h,fill,...extra});
const t=(value,x,y,w,h,size,fill,binding,extra={})=>n('Textbox',{name:({title:'Page title',body:'Page body',note:'Page note',footer:'Project byline',pageNumber:'Page number',kicker:'Section heading'})[binding]||'Decorative text',left:x,top:y,width:w,height:h,text:value??'',fontSize:size,fontFamily:'PingFang SC',fill,lineHeight:1.38,splitByGrapheme:true,...(binding?{binding,role:['title','body'].includes(binding)?binding:'decoration'}:{}),...extra});
const c=(x,y,radius,fill,extra={})=>n('Circle',{left:x,top:y,radius,width:radius*2,height:radius*2,fill,...extra});
const line=(x,y,w,color,extra={})=>n('Line',{left:x,top:y,width:w,height:0,x1:0,y1:0,x2:w,y2:0,stroke:color,strokeWidth:1,fill:'transparent',...extra});
function photo(image,x,y,w,h) {
  if(!image)return [];
  const scale=Math.max(w/image.width,h/image.height),width=w/scale,height=h/scale;
  return [n('Image',{name:'Replaceable artwork',role:'decoration',assetRef:image.assetRef,left:x,top:y,width,height,cropX:(image.width-width)/2,cropY:(image.height-height)/2,scaleX:scale,scaleY:scale})];
}
export function presetVariant(content) {return content.variant|| (content.kind==='cover'?'cover':content.kind==='summary'?'closing':'content');}
export function createPresetDocument(id,content={},image=null) {
  const v=presetVariant(content),cover=v==='cover',closing=v==='closing';let bg,ink,muted,accent,objects=[];
  const title=content.title??'Give your ideas a voice',body=content.body??'Start with a new perspective. Record your observations and share what you learn.',note=content.note??'';
  const txt=(value,x,y,w,h,size,color,binding,extra)=>objects.push(t(value,x,y,w,h,size,color,binding,extra));
  const titleAt=(x,y,w,h,size,color,extra)=>txt(title,x,y,w,h,size,color,'title',{fontWeight:'bold',...extra});
  const bodyAt=(x,y,w,h,size,color,extra)=>txt(body,x,y,w,h,size,color,'body',extra);
  if(id==='photostory') {
    bg=cover||closing?'#233c33':'#f3f1e9';ink=cover||closing?'#fffaf0':'#253a31';muted=cover||closing?'#d4dccf':'#778175';accent='#e8c66c';
    objects.push(r(0,0,1080,cover||closing?1440:580,'#476b5d',{name:'Photograph area',locked:true,role:'background'}));
    if(image)objects.push(...photo(image,0,0,1080,cover||closing?1440:580));
    else {
      objects.push(c(715,115,110,'#d8c681',{name:'Mountain sunlight'}),n('Path',{name:'Mountain silhouettes',left:0,top:250,width:1080,height:500,path:[['M',0,500],['L',0,240],['L',300,0],['L',560,270],['L',790,70],['L',1080,300],['L',1080,500],['Z']],fill:'#70917d'}),n('Path',{name:'Foreground mountains',left:0,top:450,width:1080,height:600,path:[['M',0,600],['L',0,250],['L',500,0],['L',1080,400],['L',1080,600],['Z']],fill:'#304f40'}));
    }
    if(image)objects.push(r(0,0,1080,150,'#172d25',{opacity:.64,name:'Photograph header panel'}));
    if(cover){objects.push(r(0,700,1080,740,'#172d25',{opacity:.86,name:'Reading background'}));titleAt(76,745,900,250,96,ink,{fontFamily:'Songti SC'});bodyAt(80,1050,880,245,36,ink);}
    else if(closing){txt('“',64,230,300,280,260,accent);titleAt(84,500,900,330,100,ink,{fontFamily:'Songti SC'});objects.push(r(65,940,950,365,'#172d25',{opacity:.9,rx:18,ry:18}));bodyAt(100,995,875,250,39,ink);}
    else {objects.push(r(0,580,1080,860,bg,{name:'Full body text panel',role:'background',locked:true}));titleAt(78,655,910,230,78,ink,{fontFamily:'Songti SC'});bodyAt(80,945,910,330,38,ink);}
  } else if(id==='journal') {
    bg='#eee6d4';ink='#443b31';muted='#877968';accent='#a85f45';
    for(let y=48;y<1400;y+=64)objects.push(line(0,y,1080,'#ded5bf'));
    objects.push(r(74,195,930,1110,'#d8c8a9',{angle:1.4,name:'Paper shadow'}),r(74,170,930,1110,'#fffaf0',{name:'Content paper',rx:8,ry:8}),r(400,142,280,72,'#c4ce9a',{angle:-4,opacity:.85,name:'Translucent tape'}));
    if(cover){objects.push(r(130,280,825,310,'#f0d39a',{angle:-1.5,name:'Title note'}));titleAt(150,307,770,260,94,ink,{fontFamily:'STKaiti'});bodyAt(143,700,785,450,41,ink);}
    else if(closing){objects.push(c(725,265,85,'#efdfc2',{stroke:accent,strokeWidth:2,name:'Notebook stamp'}));txt('NOTES',748,325,150,55,30,accent);titleAt(145,470,770,245,88,ink,{fontFamily:'STKaiti'});bodyAt(145,815,770,340,40,ink);}
    else {titleAt(140,285,785,230,76,ink,{fontFamily:'STKaiti'});objects.push(r(128,572,820,615,'#f7f0df',{rx:8,ry:8,name:'Body paper'}));bodyAt(158,614,750,520,39,ink);}
  } else if(id==='knowledge') {
    bg='#fbfcf5';ink='#253b2b';muted='#6c7e67';accent='#bfdb83';
    objects.push(r(0,0,1080,145,accent,{name:'Index header'}));
    if(cover){titleAt(78,250,920,355,107,ink);objects.push(r(78,730,924,555,'#eef2e4',{rx:26,ry:26,name:'Checklist panel'}),r(116,790,6,405,'#8ba86b',{name:'Reading guide'}));bodyAt(170,792,770,405,42,ink);txt('01',780,590,220,120,100,'#8ba86b');}
    else if(closing){txt('TAKEAWAYS',80,240,920,60,32,muted);titleAt(80,380,910,280,94,ink);objects.push(r(78,770,924,500,accent,{rx:24,ry:24}));bodyAt(125,825,820,390,41,ink);}
    else {titleAt(80,225,920,230,78,ink);objects.push(r(80,540,920,735,'#eef2e4',{rx:24,ry:24}));bodyAt(125,595,825,620,40,ink);for(let y=595;y<1215;y+=150)objects.push(c(91,y+11,7,'#91ae72'));}
  } else if(id==='tech') {
    bg=cover||closing?'#121d35':'#eef2f9';ink=cover||closing?'#f5f8ff':'#1b2d4d';muted=cover||closing?'#a8badc':'#5c7193';accent='#537df4';
    if(cover||closing){for(let x=60;x<1080;x+=120)objects.push(n('Line',{left:x,top:170,width:0,height:1130,x1:0,y1:0,x2:0,y2:1130,stroke:'#263554',strokeWidth:1}));for(let y=220;y<1300;y+=120)objects.push(line(60,y,960,'#263554'));}
    objects.push(r(76,174,150,16,accent,{name:'System accent block'}));
    if(cover){objects.push(c(740,260,110,'#345dcb',{opacity:.6}),c(830,350,52,'#7ea4ff',{opacity:.65}));titleAt(80,285,880,350,102,ink);objects.push(r(76,820,928,460,'#1d2d4a',{rx:20,ry:20,stroke:'#3e5680',strokeWidth:2}));bodyAt(120,875,840,340,40,ink);}
    else if(closing){txt('NEXT / INSIGHT',82,255,850,65,30,muted);titleAt(82,425,900,320,98,ink);bodyAt(90,940,890,310,40,ink);objects.push(line(80,870,920,accent,{strokeWidth:2}));}
    else {titleAt(80,260,920,250,80,ink);objects.push(r(76,600,928,680,'#ffffff',{rx:24,ry:24}),r(76,600,14,680,accent));bodyAt(130,655,810,555,40,ink);}
  } else if(id==='bold') {
    bg='#f5d866';ink='#232322';muted='#66572e';accent='#e95c43';
    objects.push(r(0,0,1080,150,'#232322',{name:'Black header'}));
    if(cover){objects.push(c(766,215,140,accent),r(60,270,960,470,'#232322',{rx:6,ry:6,name:'Headline panel'}));titleAt(95,310,890,385,120,'#fffbea');objects.push(r(64,895,952,390,'#fff7da',{rx:24,ry:24}));bodyAt(105,940,875,300,42,ink);}
    else if(closing){objects.push(c(785,300,100,accent));txt('NEXT',78,240,720,140,120,ink,undefined,{fontWeight:'bold'});titleAt(78,490,915,270,100,ink);objects.push(r(65,880,950,405,'#232322',{rx:24,ry:24}));bodyAt(110,930,860,305,42,'#fffbea');}
    else {objects.push(r(65,230,950,255,accent,{rx:8,ry:8}));titleAt(100,265,870,190,80,'#fffbea');objects.push(r(65,600,950,680,'#fff9e3',{rx:24,ry:24}));bodyAt(115,660,850,550,42,ink);}
  } else return null;
  const headerColor=id==='photostory'?'#fff9e9':id==='bold'?'#fff7da':id==='knowledge'?'#253b2b':muted;
  txt(content.kicker||({photostory:'FIELD / MEMORY',journal:'EVERYDAY NOTES',knowledge:'THE FIELD GUIDE',tech:'IDEAS / SYSTEM',bold:'MAKE IT MATTER'})[id],76,63,780,50,26,headerColor,'kicker');
  txt(`${String((content.index||0)+1).padStart(2,'0')} / ${String(content.count||1).padStart(2,'0')}`,875,65,130,45,24,headerColor,'pageNumber',{textAlign:'right'});
  if(note)txt(note,80,1307,920,62,24,muted,'note');
  txt(content.footer||'',80,1380,920,40,22,muted,'footer');
  return normalizeCanvasDocument({version:1,width:1080,height:1440,background:content.backgroundColor||bg,templateId:id,templateVersion:1,objects});
}
