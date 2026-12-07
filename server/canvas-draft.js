import {MAX_CANVAS_PAGES} from '../web/canvas-limits.js';
import {distributeBoundText} from './canvas-text.js';
import { canvasAsset, canvasObjects } from './canvas-document.js';
import { enableCanvasSlide } from './canvas-templates.js';

// Split only on capacity overflow, retaining every grapheme and separator verbatim.
export function paginateSuiteSlides(slides){
  const lines=value=>String(value).split('\n').reduce((n,line)=>n+Math.max(1,Math.ceil([...line].reduce((a,c)=>a+(c.charCodeAt(0)<128?.6:1),0)/26)),0);
  const result=[];
  for(const slide of slides){
    if(slide.canvas){result.push(slide);continue;}
    let part='',parts=[];
    for(const {segment} of new Intl.Segmenter('zh',{granularity:'grapheme'}).segment(slide.body||'')){
      if(part&&lines(part+segment)>15){parts.push(part);part='';}part+=segment;
    }
    parts.push(part);parts.forEach((body,i)=>result.push({...slide,body,kind:i?'content':slide.kind}));
  }
  if(result.length>MAX_CANVAS_PAGES)throw Error('内容超过画布的可读容量，请缩短内容后重新生成；原稿已保留');
  return result;
}

export async function canvasDraft(project, draft, { force = false, automatic = false } = {}) {
  const next = structuredClone(draft);
  if(automatic)next.slides=paginateSuiteSlides(next.slides);
  next.slides = await Promise.all(next.slides.map(async (slide, index) => {
    if (slide.canvas && !force) return slide;
    let image = null;
    const ref = slide.design?.background === 'image' ? { kind: 'design', id: slide.design.backgroundAssetId }
      : slide.imageSourceId ? { kind: 'source', sourceId: slide.imageSourceId, imageIndex: 0 } : null;
    if (ref) { const { width, height } = await canvasAsset(project, ref); image = { assetRef: ref, width, height }; }
    const output=enableCanvasSlide(slide, 'magazine', image, { index, count: next.slides.length, footer: project.name,
      backgroundImage: slide.design?.background === 'image', backgroundColor: slide.design?.background === 'solid' ? slide.design.backgroundColor : undefined });
    return output;
  }));
  return next;
}

// Content fields are derived from bound canvas text, including text inside groups.
export function syncCanvasContent(draft) {
  for (const [index, slide] of draft.slides.entries()) if (slide.canvas) {
    const nodes = canvasObjects(slide.canvas);
    for (const node of nodes) if (node.binding === 'pageNumber') node.text = `${String(index + 1).padStart(2, '0')} / ${String(draft.slides.length).padStart(2, '0')}`;
    for (const key of ['title', 'body', 'note']) {
      const matches = nodes.filter((object) => object.binding === key && typeof object.text === 'string');
      if (matches.length) slide[key] = matches.map((object) => object.text).join(matches.every(o=>o.bindingJoin==='concat')?'':'\n');
    }
  }
  return draft;
}

export function rewriteCanvasSlide(slide, content) {
  if (!slide.canvas) return { ...slide, ...content };
  const canvas = structuredClone(slide.canvas);
  const nodes=canvasObjects(canvas);
  for(const key of ['title','body','note']){
    const matches=nodes.filter(o=>(o.binding||(['title','body'].includes(o.role)?o.role:null))===key&&typeof o.text==='string');
    const parts=distributeBoundText(content[key]||'',matches);
    matches.forEach((o,i)=>{o.text=parts[i];o.styles=[];if(matches.length>1)o.bindingJoin='concat';});
  }
  return { ...slide, ...content, canvas };
}
