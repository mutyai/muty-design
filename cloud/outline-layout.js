import {styleRule} from './restyle-guide.js';
import {fitPhoto} from './photo-fit.js';
// The model supplies geometry. Approved text and asset bindings stay local.
const fields=['title','body','note'];
const hex=value=>typeof value==='string'&&/^#[a-f0-9]{6}$/i.test(value);
const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
const palette=canvas=>[...new Set([canvas?.background,...(canvas?.objects||[]).map(o=>o.fill)].filter(hex))].slice(0,7);

export function outlineContract({width,height},cover,slide,photo,master){
  const title=cover?.objects.find(o=>o.binding==='title');
  const identity=cover?{palette:palette(cover),fontFamily:title?.fontFamily,margin:title?.left,
    bodySize:cover.objects.find(o=>o.binding==='body')?.fontSize}:null;
  return `Design an editable ${width}x${height}px page. Return {"canvases":[{"background":"#ffffff","objects":[...]}]${photo?', "artworkBox":{...}':''}}.
Use top-left pixels. For each binding in ${JSON.stringify(fields.filter(k=>slide[k]?.trim()))} give exactly one {"binding":"title","left":60,"top":80,"width":900,"fontSize":76,"fill":"#182720","fontWeight":700}. Omit text and ids; the editor inserts the exact copy. Allow full wrapped height at 1.35x line spacing. Optional fontFamily Arial or Georgia and textAlign. Add purposeful Rect (left,top,width,height,rx) or Circle (left,top,radius) accents with type and hex fill behind text. Keep generous margins, strong contrast and clear hierarchy. No text over images. ${master?styleRule+' Follow template.layout. Use the exact titleInk and at least one accent shape. Omit empty image areas.':identity?'Reuse this cover identity, varying composition by page role: '+JSON.stringify(identity):'Set a distinctive visual identity for the series.'}`;
}

function luminance(color){
  return color.slice(1).match(/../g).reduce((sum,channel,i)=>{
    const v=parseInt(channel,16)/255;
    return sum+[.2126,.7152,.0722][i]*(v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
  },0);
}
function ink(background,preferred){
  const a=luminance(background);
  if(hex(preferred)){
    const b=luminance(preferred);
    if((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5)return preferred;
  }
  return a>.179?'#000000':'#ffffff';
}

const right=o=>o.left+o.width;
const bottom=o=>o.top+o.height;
const overlaps=(a,b)=>a.left<right(b)&&b.left<right(a)&&a.top<bottom(b)&&b.top<bottom(a);

// Preserve word boundaries for space-delimited copy. Unbroken identifiers,
// mixed CJK paragraphs and URLs still need grapheme-level wrapping.
function wrapByGrapheme(text){
  return /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|\S{24}/u.test(text);
}

function measuredHeight(o,size){
  // Use the editor's actual grapheme wrapping, including fallback fonts.
  if(globalThis.fabric?.Textbox){
    const box=new globalThis.fabric.Textbox(o.text,{width:o.width,fontSize:size,fontFamily:o.fontFamily,
      fontWeight:o.fontWeight,lineHeight:o.lineHeight,splitByGrapheme:o.splitByGrapheme,strokeWidth:0});
    return box.width>o.width+.1?Infinity:Math.ceil(box.height);
  }
  return Math.ceil(o.text.split('\n').reduce((n,line)=>n+Math.max(1,Math.ceil(Array.from(line).length*size*1.1/o.width)),0)*size*1.4);
}

function fit(o,maxHeight,minSize){
  let low=minSize,high=o.fontSize,best;
  while(low<=high){
    const size=high===o.fontSize?high:Math.floor((low+high)/2);
    const height=measuredHeight(o,size);
    if(height<=maxHeight){
      best={fontSize:size,height};
      low=size+1;
    }else high=size-1;
  }
  if(!best)return false;
  Object.assign(o,best);
  return true;
}

// Return null if a local repair would destroy the composition. The caller
// can then recompose this page without spending another model request.
export function fitOutline(canvas,slide,photo,index,limits={},guide){
  const {width,height}=canvas,unit=Math.min(width,height);
  if(!Array.isArray(canvas.objects)||canvas.objects.length>100)return null;
  const background=hex(canvas.background)?canvas.background:'#ffffff';
  const objects=[],texts=[],ids=new Set(),seen=new Set();
  for(const raw of canvas.objects){
    if(!raw||![raw.left,raw.top].every(Number.isFinite))return null;
    const id=typeof raw.id==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(raw.id)&&!ids.has(raw.id)?raw.id:'layer'+objects.length;
    if(ids.has(id))return null;
    ids.add(id);
    const o={id,left:raw.left,top:raw.top,width:raw.width,fill:hex(raw.fill)?raw.fill:'#202925'};
    if(raw.type==='Rect'||raw.type==='Circle'){
      if(Math.abs(o.left)>10000||Math.abs(o.top)>10000)return null;
      if(raw.type==='Circle'){
        if(!Number.isFinite(raw.radius)||raw.radius<=0||raw.radius>5000)return null;
        o.radius=raw.radius;
        o.width=o.height=2*o.radius;
      }else{
        if(![raw.width,raw.height].every(v=>Number.isFinite(v)&&v>0&&v<=10000))return null;
        o.height=raw.height;
        o.rx=o.ry=Number.isFinite(raw.rx)?clamp(raw.rx,0,1000):0;
      }
      o.type=raw.type;
    }else{
      const key=raw.binding;
      if(!fields.includes(key)||!slide[key]?.trim()||seen.has(key)||!Number.isFinite(o.width))return null;
      seen.add(key);
      o.left=Math.max(0,o.left);
      o.top=Math.max(0,o.top);
      o.width=Math.min(width-o.left,o.width);
      if(o.width<unit*.08||o.top>=height)return null;
      const min=Math.max(12,Math.round(unit*(key==='title' ? .038 : .021)));
      const preferred={title:index===0&&!photo ? .118 : .071,body:.044,note:.029}[key];
      Object.assign(o,{type:'Textbox',binding:key,text:slide[key],lineHeight:1.16,splitByGrapheme:wrapByGrapheme(slide[key]),
        fontFamily:['Georgia','Arial','Helvetica Neue'].includes(raw.fontFamily)?raw.fontFamily:'system-ui',
        fontSize:clamp(Math.round(Number(raw.fontSize)||0),Math.round(unit*preferred),500),
        fontWeight:['bold','normal',400,500,600,700,800,900].includes(raw.fontWeight)?raw.fontWeight:(key==='title'?'bold':'normal'),
        textAlign:['center','right'].includes(raw.textAlign)?raw.textAlign:'left'});
      texts.push({o,min});
    }
    objects.push(o);
  }
  if(fields.some(k=>slide[k]?.trim()&&!seen.has(k)))return null;
  const image=photo&&{...photo,width:photo.width*photo.scaleX,height:photo.height*photo.scaleY};
  for(const {o,min} of texts){
    let end=limits[o.binding]??height;
    for(const other of [...texts.map(t=>t.o),image]){
      if(!other||o===other||right(other)<=o.left||other.left>=right(o)||other.top<o.top)continue;
      end=Math.min(end,other.top-unit*.012);
    }
    // Fit to the visible card before choosing ink. A few pixels of text
    // overflow must not make the page background look like the text surface.
    const card=objects.findLast(shape=>shape.type==='Rect'&&shape.left<=o.left&&
      right(shape)>=right(o)&&shape.top<=o.top&&bottom(shape)-o.top>=min*1.5);
    if(card)end=Math.min(end,bottom(card)-unit*.01);
    for(const shape of objects){
      if(shape.type==='Rect'&&shape.height<=unit*.01&&shape.top>o.top&&right(shape)>o.left&&shape.left<right(o)){
        end=Math.min(end,shape.top-unit*.012);
      }
    }
    if(!fit(o,end-o.top,min)){
      if(o.splitByGrapheme)return null;
      o.splitByGrapheme=true;
      if(!fit(o,end-o.top,min))return null;
    }
    if(image&&overlaps(o,image))return null;
    let surface=background;
    for(const shape of objects){
      if(shape.type==='Textbox'||!overlaps(o,shape))continue;
      if(shape.type==='Rect'&&shape.left<=o.left&&shape.top<=o.top&&right(shape)>=right(o)&&bottom(shape)>=bottom(o))surface=shape.fill;
      else if(shape.width<=unit*.01||shape.height<=unit*.01)return null;
    }
    const preferred=o.binding==='title'&&hex(guide?.titleInk)?guide.titleInk:o.fill;
    o.fill=ink(surface,preferred)===preferred?preferred:
      guide?.inks.find(color=>ink(surface,color)===color)??ink(surface,preferred);
  }
  // Decorations never obscure the editable copy.
  return {version:1,width,height,background,objects:[
    ...objects.filter(o=>o.type!=='Textbox'),...texts.map(t=>t.o),...(photo?[photo]:[])]};
}

export function placePhoto(photo,box,dimensions){
  const {left,top,width,height}=box??{};
  if(![left,top,width,height].every(Number.isFinite)||left<0||top<0||width<1||height<1||
     left+width>dimensions.width||top+height>dimensions.height){
    return null;
  }
  const fit=fitPhoto(photo,box);
  if(!fit)return null;
  return {id:crypto.randomUUID().replaceAll('-',''),type:'Image',assetRef:photo.assetRef,originX:'left',originY:'top',
    name:photo.title,...fit};
}

export function editorialPage(slide,photo,{width,height},index,cover){
  const unit=Math.min(width,height),margin=Math.round(unit*.06),wide=width>height;
  const background=hex(cover?.background)?cover.background:'#faf8f3';
  const title=cover?.objects.find(o=>o.binding==='title');
  const color=ink(background,title?.fill||'#20272b');
  const accent=palette(cover).find(c=>c!==background&&c!==color)||color;
  const objects=[];
  if(photo){
    const box=wide?{left:Math.round(width*.54),top:margin,width:Math.round(width*.46)-margin,height:height-2*margin}:
      {left:margin,top:margin,width:width-2*margin,height:Math.round(height*.41)};
    objects.push(placePhoto(photo,box,{width,height}));
  }
  const copyWidth=wide&&photo?Math.round(width*.48)-margin:width-2*margin;
  const start=photo&&!wide?Math.round(height*.5):margin;
  const gap=Math.round(unit*.024);
  objects.push({type:'Rect',id:'rule',left:margin,top:start,width:unit*.12,height:unit*.007,fill:accent});
  const text=fields.filter(k=>slide[k]?.trim()).map(binding=>({
    id:binding,type:'Textbox',binding,text:slide[binding],splitByGrapheme:wrapByGrapheme(slide[binding]),left:margin,width:copyWidth,lineHeight:1.16,
    fontFamily:binding==='title'?title?.fontFamily||'system-ui':'system-ui',
    fill:color,fontWeight:binding==='title'?'bold':'normal',
    fontSize:Math.round(unit*({title:index===0 ? .085 : .067,body:.038,note:.026})[binding]),
  }));
  const room=height-start-margin-gap*(text.length+1);
  for(const o of text){
    o.height=measuredHeight(o,o.fontSize);
    if(!Number.isFinite(o.height)){
      o.splitByGrapheme=true;
      o.height=measuredHeight(o,o.fontSize);
    }
  }
  // Allocate space by actual content density instead of fixed title/body percentages.
  while(text.reduce((s,o)=>s+o.height,0)>room){
    const largest=text.filter(o=>o.fontSize>8).sort((a,b)=>b.height-a.height)[0];
    if(!largest)return null;
    largest.fontSize=Math.max(8,Math.floor(largest.fontSize*.94));
    largest.height=measuredHeight(largest,largest.fontSize);
  }
  let top=start+gap*2;
  for(const o of text){
    o.top=o.binding==='note'?Math.max(top,height-margin-o.height):top;
    top=o.top+o.height+gap;
    objects.push(o);
  }
  return {version:1,width,height,background,objects};
}

// Recompose from the master when the model returns unusable geometry. The
// approved copy and assigned photo remain local even during error recovery.
export function referencePage(slide,photo,{width,height},index,guide){
  const {layout,background,inks,accents}=guide;
  if(!hex(background))return null;
  const title=layout.find(o=>o.role==='title');
  const hero=layout.find(o=>o.type==='Image');
  const accent=accents.find(c=>c.toLowerCase()!==background.toLowerCase())||inks[0]||ink(background);
  const body=layout.filter(o=>o.role==='body').at(-1);
  const paper=layout.filter(o=>o.type==='Rect'&&hex(o.fill)&&o.fill!==background&&body&&
    o.box[0]<=body.box[0]&&o.box[1]<=body.box[1]&&o.box[0]+o.box[2]>=body.box[0]+body.box[2]&&
    o.box[1]+o.box[3]>=body.box[1]+body.box[3]).at(-1)?.fill||accent;
  const unit=Math.min(width,height),gap=Math.round(unit*.02);
  const margin=clamp(Math.round((title?.box[0]||0)/guide.width*width),gap*2,unit*.09);
  const span=width-2*margin;
  const titleHeight=Math.round(height*clamp((hero?.box[1]||0)/guide.height-margin/height,.16,.24));
  const imageHeight=photo?Math.round(height*clamp((hero?.box[3]||0)/guide.height,.29,.45)):0;
  const top=margin+titleHeight;
  const cardTop=top+imageHeight+(photo?gap:0);
  const objects=[{type:'Rect',left:margin,top:margin,width:span*.28,height:gap*.6,fill:accent}];
  const text=(binding,left,top,width,fontSize,fill)=>({binding,left,top,width,fontSize,fill,
    ...(binding==='title'?{fontWeight:title?.weight,fontFamily:title?.font,textAlign:title?.align}:{})});
  if(slide.title)objects.push(text('title',margin,margin+gap,span,(title?.size||80)*width/guide.width,guide.titleInk||inks[0]));
  if(photo)objects.push({type:'Rect',left:margin-gap/2,top:top-gap/2,width:span+gap,height:imageHeight+gap,fill:accent});
  const end=height-margin-(slide.note?height*.09:0);
  if(slide.body){
    objects.push({type:'Rect',left:margin,top:cardTop,width:span,height:end-cardTop,rx:gap,fill:paper});
    objects.push(text('body',margin+gap,cardTop+gap,span-2*gap,unit*.048,inks.find(c=>ink(paper,c)===c)));
  }
  if(slide.note)objects.push(text('note',margin,end+gap,span,unit*.026,inks.find(c=>ink(background,c)===c)));
  const image=photo&&placePhoto(photo,{left:margin,top,width:span,height:imageHeight},{width,height});
  if(photo&&!image)return null;
  const page=fitOutline({width,height,background,objects},slide,image,index,{body:end-gap},guide);
  if(page&&page.objects.some(o=>o.binding==='body'&&bottom(o)>end))return null;
  return page;
}

// Restore the width of a single, full-row photo when the model has shrunk
// its entire frame to the aspect ratio of the bitmap. Never stretch pixels.
export function referencePhoto(photo,box,target,canvas,guide){
  const original=placePhoto(photo,box,target);
  if(!original||!guide||!Array.isArray(canvas?.objects))return original;
  const images=guide.layout.filter(layer=>layer.type==='Image');
  if(images.length!==1||images[0].angle)return original;
  const [x,,w]=images[0].box;
  if(w<guide.width*.78||x<0||x+w>guide.width+1)return original;
  const next={...box,left:Math.round(x*target.width/guide.width),width:Math.round(w*target.width/guide.width)};
  if(next.width<box.width*1.1||box.width<target.width*.4)return original;
  const fitted=placePhoto(photo,next,target);
  if(!fitted||Math.abs(fitted.width*fitted.scaleX-next.width)>1)return original;
  const tolerance=Math.min(box.width,box.height)*.065;
  const frames=[],marks=[];
  for(const o of canvas.objects){
    if(!o)return original;
    const rect=o.type==='Rect';
    if(rect&&['left','top'].every(k=>Math.abs(o[k]-box[k])<tolerance)&&
       Math.abs(right(o)-right(box))<tolerance&&Math.abs(bottom(o)-bottom(box))<tolerance){
      frames.push(o);
      continue;
    }
    if(rect&&o.width<box.width*.25&&o.height<tolerance&&
       (Math.abs(o.top-box.top)<tolerance||Math.abs(bottom(o)-bottom(box))<tolerance)&&
       (Math.abs(o.left-box.left)<tolerance||Math.abs(right(o)-right(box))<tolerance)){
      marks.push(o);
      continue;
    }
    if(overlaps({...o,width:o.width||2*o.radius,height:o.height||o.fontSize||2*o.radius},next))return original;
  }
  if(!frames.length)return original;
  for(const o of frames){
    o.left+=next.left-box.left;
    o.width+=next.width-box.width;
  }
  for(const o of marks)o.left+=o.left<box.left+box.width/2?next.left-box.left:right(next)-right(box);
  return fitted;
}
