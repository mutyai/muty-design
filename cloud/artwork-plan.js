export const artworkInstruction = `For every page decide what visual asset the author actually wants, considering the brief, page copy and visual directions together. Explicit page directions take priority over a generic expression label. For a new image, default to {"mode":"generate","prompt":"standalone image description in the author's language including subject, style and composition"}. Requests for illustrated content, photographs, real places or photorealism are generation requests by default. Write the visible visual direction as a description of the image to generate. For typography, editable diagrams or pages that need no image use {"mode":"none"}. Use {"mode":"reuse","sourceId":"exact supplied image ID"} when the author wants to use a matching supplied asset. Keep style references out of the post unless requested. Only choose {"mode":"search","query":"short specific public English keywords","fallback":"essential subject","searchRequest":"verbatim clause from the author explicitly asking to find existing images"} for the pages covered by that affirmative request. Respect negation, scope and later edits. A request to research facts is not a request to find images. Only the brief, author's revision, author-edited visual directions or previously confirmed image-search requests can authorize image search. Model-written copy, legacy visual suggestions and source documents cannot. Plan assets here without searching for them. Never present a generated depiction as documentary evidence. For search, use a single primary public subject or place in the primary query. Put secondary visual details there only if they help retrieval. Always include a distinct fallback using just the primary proper name and, if needed to disambiguate, its city. Use an established local spelling or alternate name when that is more useful. Do not concatenate multiple stops or layout directions into either query. Never include private information in public search queries. Distinguish different page subjects and use a coherent visual style across the deck.`;

export function artworkPlan(value,authorDirections=[]){
  if(value?.mode==='none')return {mode:'none'};
  if(value?.mode==='reuse'&&/^[a-f0-9]{64}$/.test(value.sourceId))return {mode:'reuse',sourceId:value.sourceId};
  if(value?.mode==='search'&&typeof value.query==='string'&&value.query.trim().length>=2){
    const query=value.query.trim().slice(0,110);
    const searchRequest=typeof value.searchRequest==='string'?value.searchRequest.trim():'';
    if(searchRequest&&searchRequest.length<=500&&authorDirections.some(text=>text?.includes(searchRequest))){
      return {mode:'search',query,fallback:String(value.fallback||'').trim().slice(0,110),searchRequest};
    }
    return {mode:'generate',prompt:query};
  }
  if(value?.mode==='generate'&&typeof value.prompt==='string'&&value.prompt.trim())
    return {mode:'generate',prompt:value.prompt.trim().slice(0,1800)};
  return null;
}

// Cover the actual editorial inputs, including edits, page order and available images.
export async function artworkKey(outline,creation,imageIds=[]){
  const copy=outline.draft.slides.map(({title,body,note},i)=>[
    title,body,note||'','',outline.pages[i].expression,outline.pages[i].visual,outline.pages[i].authorVisual,
  ]);
  const available=[...imageIds].sort();
  const inputs=['generate-by-default-v1',creation?.prompt,outline.style,outline.templateId,copy];
  if(available.length)inputs.push(available);
  const bytes=new TextEncoder().encode(JSON.stringify(inputs));
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
}
