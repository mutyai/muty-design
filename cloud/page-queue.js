// Establish the lead page before parallel work. Drain in-flight pages before
// reporting an error, so a retry sees the complete set of successful pages.
export async function runPageQueue(indexes,{done,render,save,signal,serial=()=>false,onProgress=()=>{}}){
  const pending=indexes.filter(i=>!done.has(i)),active=new Set();
  let failure,stopped=false,writes=Promise.resolve();
  const progress=()=>onProgress({active:[...active],done:[...done]});
  async function next(){
    signal?.throwIfAborted();
    const index=pending.shift(),start=Date.now();
    active.add(index);progress();
    try{
      const result=await render(index);
      signal?.throwIfAborted();
      if(!result){stopped=true;return;}
      const elapsedMs=Date.now()-start;
      // Checkpoints can share a revision or a file. Commit in completion order.
      writes=writes.then(async()=>{
        signal?.throwIfAborted();
        await save(index,result,elapsedMs);
        done.add(index);
      });
      await writes;
    }catch(error){failure??=error;}
    finally{active.delete(index);progress();}
  }
  if(pending.length&&pending[0]===indexes[0])await next();
  async function worker(){
    while(pending.length&&!failure&&!stopped){
      if(serial()&&active.size)return;
      await next();
    }
  }
  await Promise.all([worker(),worker()]);
  signal?.throwIfAborted();
  if(failure)throw failure;
  return !stopped;
}

export function pageStyle(canvas){
  if(!canvas)return;
  const text=canvas.objects.filter(o=>typeof o.text==='string');
  const title=text.find(o=>o.binding==='title')||text[0];
  const body=text.find(o=>o.binding==='body');
  return {background:canvas.background,palette:[...new Set(text.map(o=>o.fill))].slice(0,5),
    margin:title?.left,titleFont:title?.fontFamily,titleSize:title?.fontSize,bodyFont:body?.fontFamily,bodySize:body?.fontSize};
}
