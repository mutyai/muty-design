import {randomUUID} from 'node:crypto';
const fields=['kind','title','body','note','sourceIds','imageSourceId'];
export const contentOf=slide=>Object.fromEntries(fields.map(k=>[k,structuredClone(slide[k])]));
const same=(slide,record)=>['title','body','note'].every(k=>slide[k]===record.rendered[k]);
// Extractive condensation: never invent a statement, and always retain units containing
// numbers, named technical tokens, definitions, conditions, negation or uncertainty.
export function condenseBody(body,budget=170){
 const units=body.split(/\n+|(?<=[。！？；])(?=[^\n])/u).map(s=>s.trim()).filter(s=>s&&!/^[•·●\-\s]+$/.test(s));
 const seen=new Set(),unique=units.filter(s=>{const key=s.replace(/^[•·●]\s*/,'').replace(/\s+/g,'');if(seen.has(key))return false;seen.add(key);return true;});
 if(body.length<=budget&&units.length<=8)return {body,changed:false};
 const protectedUnit=s=>/\d|[A-Za-z][A-Za-z_]{1,}|不|无|未|非|仅|只|必须|应当|需|禁止|避免|如果|若|除非|除外|可能|可以|建议|通常|一般|条件|前提|风险|定义|是指|意味着|取决于|至少|至多|最多|最少|不得|不可|相关|因果/.test(s);
 const score=s=>protectedUnit(s)?100:/^(总的来说|综上所述|不难发现|值得一提|希望大家|我们可以看到|简单来说|举个例子)/.test(s)?0:2;
 const keep=new Set(unique.map((s,i)=>score(s)>=100||i===0?i:-1).filter(i=>i>=0));
 let used=[...keep].reduce((n,i)=>n+unique[i].length,0);
 for(let i=0;i<unique.length;i++)if(!keep.has(i)&&score(unique[i])>0&&used+unique[i].length<=budget){keep.add(i);used+=unique[i].length;}
 // Keep a meaningful reading minimum rather than stripping a paragraph to a slogan.
 if(used<Math.min(70,body.length*.45))for(let i=0;i<unique.length&&used<Math.min(70,body.length*.45);i++)if(!keep.has(i)){keep.add(i);used+=unique[i].length;}
 const result=unique.filter((_,i)=>keep.has(i)).join('\n');return {body:result||body,changed:result!==body};
}
export function contentPlan(draft,slideIndex,scope,mode){
 if(!['smart','full'].includes(mode))throw Error('请选择智能适配或保留全文');
 const next=structuredClone(draft),start=scope==='deck'?0:slideIndex,end=scope==='deck'?next.slides.length:slideIndex+1;
 let from=start,to=end;
 const unsafe=new Set(next.slides.filter(s=>s.templateContent&&!same(s,s.templateContent)).map(s=>s.templateContent.id));
 const canJoin=(a,b)=>a&&b&&!a.manualPage&&!b.manualPage&&a.templateContent&&b.templateContent&&!unsafe.has(a.templateContent.id)&&!unsafe.has(b.templateContent.id)&&same(a,a.templateContent)&&same(b,b.templateContent)&&a.canvas?.layoutId==='dynamic-original'&&b.canvas?.layoutId==='dynamic-original'&&a.title===b.title&&a.body!==b.body&&JSON.stringify(a.sourceIds)===JSON.stringify(b.sourceIds)&&a.note===b.note;
 const record=next.slides[slideIndex]?.templateContent;
 if(scope!=='deck'&&record&&same(next.slides[slideIndex],record)&&!next.slides.some(s=>s.templateContent?.id===record.id&&!same(s,s.templateContent))){
  while(from>0&&((next.slides[from-1].templateContent?.id===record.id&&same(next.slides[from-1],next.slides[from-1].templateContent))||canJoin(next.slides[from-1],next.slides[from])))from--;
  while(to<next.slides.length&&((next.slides[to].templateContent?.id===record.id&&same(next.slides[to],next.slides[to].templateContent))||canJoin(next.slides[to-1],next.slides[to])))to++;
 }
 const sources=[];
 for(let i=from;i<to;i++){
  const slide=next.slides[i],old=slide.templateContent;
  const reusable=old&&!unsafe.has(old.id)&&same(slide,old);
  if(reusable&&sources.at(-1)?.templateContent?.id===old.id)continue;
  const original=reusable?structuredClone(old.original):contentOf(slide),id=reusable?old.id:randomUUID();
  const previous=sources.at(-1);
  if(reusable&&canJoin(previous,slide)&&previous.templateContent.original.body.length+original.body.length+2<=350){
   const joined=previous.templateContent.original;joined.body+='\n\n'+original.body;previous.body=joined.body;previous.templateContent.rendered.body=joined.body;continue;
  }
  sources.push({...slide,...original,templateContent:{id,original,rendered:{title:original.title,body:original.body,note:original.note},mode}});
 }
 next.slides.splice(from,to-from,...sources);
 return {draft:next,index:from,count:sources.length,originalCount:draft.slides.length};
}
