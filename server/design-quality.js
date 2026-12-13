// Only infer a background when it is a solid, axis-aligned surface.
// A photograph or partial overlay needs visual review, not a guessed colour.
const hex = /^#[a-f\d]{6}$/i;
const channels = color => [1,3,5].map(i=>parseInt(color.slice(i,i+2),16));
function luminance(rgb) {
  return rgb.reduce((sum,v,i)=>{
    const x=v/255;
    return sum+[.2126,.7152,.0722][i]*(x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
  },0);
}
const ratio = (a,b) => (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
const overlaps = (a,b) => a.left<b.left+b.width-.1 && b.left<a.left+a.width-.1 &&
  a.top<b.top+b.height-.1 && b.top<a.top+a.height-.1;
const contains = (a,b) => a.left<=b.left && a.top<=b.top &&
  a.left+a.width>=b.left+b.width && a.top+a.height>=b.top+b.height;

function surface(canvas,text) {
  let base=hex.test(canvas.background)?channels(canvas.background):null;
  for(const layer of canvas.objects){
    if(layer===text)break;
    if(layer.visible===false||layer.opacity===0||typeof layer.text==='string'||layer.fill==='transparent'&&layer.type!=='Image')continue;
    const bounds={...layer,width:layer.width*(layer.scaleX??1),height:layer.height*(layer.scaleY??1)};
    if(!overlaps(bounds,text))continue;
    if(layer.type!=='Rect'||layer.angle||!hex.test(layer.fill)||!contains(bounds,text)){base=null;continue;}
    const alpha=layer.opacity??1;
    if(base||alpha===1)base=channels(layer.fill).map((v,i)=>alpha*v+(1-alpha)*(base?.[i]??0));
  }
  return base;
}

export function checkDesign(canvas, {images=[],palette=[],expected}={}) {
  const issues=[],texts=canvas.objects.filter(o=>typeof o.text==='string'&&o.visible!==false);
  let repairs=0;
  if(expected && (texts.length!==expected.length || texts.some((o,i)=>o.text!==expected[i])))issues.push('copy');
  const bounds={left:0,top:0,width:canvas.width,height:canvas.height};
  for(const [i,item] of [...texts,...images].entries()){
    if(!contains(bounds,item))issues.push('bounds');
    if(texts.slice(0,i).some(other=>overlaps(item,other)))issues.push('overlap');
    if(i>=texts.length)continue;
    const bg=surface(canvas,item);
    if(!bg||!hex.test(item.fill))continue;
    const light=luminance(bg);
    const readable=color=>hex.test(color)&&ratio(light,luminance(channels(color)))>=4.5;
    if(readable(item.fill))continue;
    item.fill=[...palette,'#181818','#ffffff','#000000'].find(readable);
    repairs++;
  }
  return {repairs,issues};
}
