// Split bound text without dropping graphemes, including whitespace and separators.
export function distributeBoundText(value,slots){
 const units=[...new Intl.Segmenter('zh',{granularity:'grapheme'}).segment(value)].map(s=>s.segment),weights=slots.map(s=>Math.max(1,s.width*s.height));let cursor=0,remaining=weights.reduce((a,b)=>a+b,0);
 return slots.map((slot,i)=>{
  if(i===slots.length-1)return units.slice(cursor).join('');
  const share=(units.length-cursor)*weights[i]/remaining,target=Math.min(units.length,Math.max(cursor+1,Math.round(cursor+share))),radius=Math.max(2,Math.min(12,Math.round(share*.3)));let end=target,best=Infinity;
  for(let j=Math.max(cursor+1,target-radius);j<Math.min(units.length-1,target+radius);j++)if(/[\n\u3002\uff01\uff1f\uff1b\uff0c,;!?]/.test(units[j])&&Math.abs(j+1-target)<best&&units.slice(cursor,j+1).join('').trim()){end=j+1;best=Math.abs(j+1-target);}
  while(end<units.length&&/^[\uff0c\u3002\uff01\uff1f\u3001\uff1b\uff1a\uff09\u300b\u3011\u3009\u300d\u300f…,.!?;:)\]}\s]+$/.test(units[end]))end++;
  const part=units.slice(cursor,end).join('');cursor=end;remaining-=weights[i];return part;
 });
}
