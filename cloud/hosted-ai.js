import {z} from 'zod';
import {CloudError,unwrap} from './backend.js';
import {usageDB} from './entitlements.js';

const modelInput=z.object({requestId:z.string().uuid(),kind:z.enum(['image','text']),prompt:z.string().min(1).max(100000),
  system:z.string().max(50000).default(''),json:z.boolean().default(true),
  images:z.array(z.string().max(3500000).regex(/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/)).max(8).default([])});
export async function generateForMember(user,payload,signal){
  const {kind,prompt,system,images,json,requestId}=modelInput.parse(payload);
  const key=process.env.MUTY_OPENROUTER_API_KEY;
  if(!key)throw new CloudError(503,'Platform AI is not configured.');
  const image=kind==='image';
  const modelKey=image?'MUTY_PLATFORM_IMAGE_MODEL':'MUTY_PLATFORM_TEXT_MODEL';
  const model=process.env[modelKey];
  if(!model)throw new CloudError(503,'Platform AI is not configured.');
  const db=usageDB();
  const hold=await db.rpc('muty_reserve_ai',{uid:user.id,rid:requestId,request_kind:kind,requested:model});
  if(hold.error?.code==='23505')throw new CloudError(409,'This generation request was already submitted.');
  if(hold.error?.message==='AI credit limit reached')throw new CloudError(402,'Insufficient Muty AI credits. Choose a paid plan or switch to your own AI.');
  unwrap(hold);
  try{
    const platformInstructions=['You are Muty AI. Refer to the service as Muty AI. Keep private routing and model configuration out of the response.',system].filter(Boolean).join('\n\n');
    const content=images.length&&!image?[{type:'text',text:prompt},...images.map(url=>({type:'image_url',image_url:{url}}))]:prompt;
    const path=image?'images':'chat/completions';
    const body=image
      ?{model,prompt,response_format:'b64_json'}
      :{model,reasoning:{effort:'medium',exclude:true},
        messages:[{role:'system',content:platformInstructions},{role:'user',content}],
        max_tokens:json?12000:2048,...(json?{response_format:{type:'json_object'}}:{})};
    const res=await fetch('https://openrouter.ai/api/v1/'+path,{method:'POST',signal:AbortSignal.any([signal,AbortSignal.timeout(140000)]),
      headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
      body:JSON.stringify(body)});
    if(!res.ok){
      console.warn('Muty AI provider rejected request',{kind,status:res.status,requestId});
      throw new CloudError(502,'The platform AI provider could not complete this request.');
    }
    const result=await res.json();
    const complete=async output=>{
      // Accounting metadata should never turn delivered content into a failed request.
      const usage=result.usage||{};
      const tokens=n=>Number.isSafeInteger(n)&&n>=0?n:null;
      const input=tokens(usage.prompt_tokens??usage.input_tokens);
      const generated=tokens(usage.completion_tokens??usage.output_tokens);
      const row={
        model:typeof result.model==='string'?result.model:null,
        provider_request_id:typeof result.id==='string'?result.id:null,
        prompt_tokens:input,completion_tokens:generated,
        total_tokens:tokens(usage.total_tokens)??(input!=null&&generated!=null?input+generated:null),
        cost_usd:Number.isFinite(usage.cost)&&usage.cost>=0?usage.cost:null,
        completed_at:new Date().toISOString(),
      };
      try{
        unwrap(await db.from('muty_ai_usage').update(row).eq('request_id',requestId).eq('owner_id',user.id));
      }catch{console.warn('AI usage metadata unavailable',{requestId});}
      return output;
    };
    if(image){
      const {b64_json,media_type='image/png'}=result.data?.[0]||{};
      if(typeof b64_json!=='string'||!b64_json||!['image/png','image/jpeg','image/webp'].includes(media_type))
        throw new CloudError(502,'Could not deliver the generated image.');
      let url='data:'+media_type+';base64,'+b64_json;
      if(url.length>4200000){
        const {default:sharp}=await import('sharp');
        const bytes=await sharp(Buffer.from(url.slice(url.indexOf(',')+1),'base64')).resize({width:2048,height:2048,fit:'inside',withoutEnlargement:true}).webp({quality:85}).toBuffer();
        url='data:image/webp;base64,'+bytes.toString('base64');
      }
      return complete({image:url});
    }
    const message=result.choices?.[0]?.message;
    if(!message?.content?.trim())throw new CloudError(502,'The model returned no text.');
    return complete({result:json?JSON.parse(message.content):message.content});
  }catch(error){
    unwrap(await db.rpc('muty_refund_ai',{uid:user.id,rid:requestId}));
    throw error instanceof CloudError?error:new CloudError(502,'Generation did not finish. Please try again.');
  }
}
