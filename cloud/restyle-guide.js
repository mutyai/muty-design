// Keep content separate from the reference's visual instructions.
const solid = value => typeof value === 'string' && /^#[a-f0-9]{6}$/i.test(value);
const visible = o => o.visible !== false && o.opacity !== 0;
const leaves = objects => objects.flatMap(o => o.objects ? leaves(o.objects) : [o]);
const colors = list => [...new Set(list.map(o=>o.fill).filter(solid))];
export function sourceLayers(canvas,prepared=false) {
  return canvas.objects.filter(o=>prepared||typeof o.text==='string'||o.type==='Image'||o.type==='Group'||o.role!=='decoration')
    .map(({id,type,text,binding,assetRef,width,height,objects})=>({
      id,type,text,binding,assetRef,...(objects?{objects}:{}),
      ...(typeof text==='string'?{}:{width,height})
    }));
}

export function referenceGuide(canvas) {
  const layers=leaves(canvas.objects).filter(visible);
  const text=layers.filter(o=>typeof o.text==='string');
  const accents=colors(layers.filter(o=>!o.text && ['Rect','Path','Circle'].includes(o.type)));
  return {
    width:canvas.width,height:canvas.height,background:canvas.background,inks:colors(text),accents,
    layout:layers.slice(0,60).map(o=>({
      type:o.type,role:o.binding,box:[o.left,o.top,o.width*(o.scaleX??1),o.height*(o.scaleY??1)],
      angle:o.angle,fill:o.fill,font:o.fontFamily,size:o.fontSize,weight:o.fontWeight,align:o.textAlign
    }))
  };
}

export const styleRule='The selected template controls the visual style. Use its exact background, title ink, contrasting accents, type hierarchy, whitespace and image placement. Recompose for longer copy without shrinking it excessively. Never copy sample wording or sample assets. Keep every original text and image, including assetRef. Use only the source content, never its old style.';

function signature(canvas) {
  return leaves(canvas.objects).filter(visible).flatMap(o=>{
    if(typeof o.text==='string')return ['text:'+o.text.replace(/\s/g,'')];
    if(o.type==='Image')return ['image:'+JSON.stringify(o.assetRef,Object.keys(o.assetRef||{}).sort())];
    return [];
  }).sort().join('\n');
}

export function verifyRestyle(source,canvas,guide) {
  if(!guide)return;
  if(signature(source)!==signature(canvas))throw Error('restyled_page_missing_original_elements');
  const content=c=>leaves(c.objects).filter(o=>visible(o)&&(typeof o.text==='string'||o.type==='Image'));
  const same=content(source).every((o,i)=>{
    const next=content(canvas)[i];
    return next && ['left','top','width','height','fontSize','scaleX','scaleY'].every(k=>Math.abs((o[k]??1)-(next[k]??1))<2);
  });
  const bg=solid(guide.background)?guide.background.toLowerCase():null;
  const used=colors(leaves(canvas.objects).filter(visible)).map(c=>c.toLowerCase());
  const matched=list=>list.some(c=>used.includes(c.toLowerCase()));
  if(same && (source.background===canvas.background || bg!==String(canvas.background).toLowerCase()))
    throw Error('restyled_reference_mismatch');
  if(bg && String(canvas.background).toLowerCase()!==bg)throw Error('restyled_reference_mismatch');
  if(guide.accents.length && !matched(guide.accents) && guide.inks.length && !matched(guide.inks))
    throw Error('restyled_reference_mismatch');
}
