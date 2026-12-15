process.env.MUTY_SUPABASE_URL='https://fixture.supabase.co';
import test from 'node:test';
import assert from 'node:assert/strict';
process.env.MUTY_STRIPE_AI_PRICE='price_test_ai';
process.env.MUTY_STRIPE_CREATOR_PRICE='price_test_creator';
const {generateForMember}=await import('../cloud/hosted-ai.js');
const {stripeEvent,billingLink}=await import('../cloud/stripe-billing.js');
const {membershipSummary,reserveBlob}=await import('../cloud/entitlements.js');
const {deploymentFeatures}=await import('../cloud/deployment-features.js');
import {randomUUID} from 'node:crypto';

test('platform generation reserves credits before dispatch, uses fixed models and releases failed requests',async t=>{
  const calls=[];
  let entitled=false,failed=false;
  const user={id:randomUUID()};
  t.mock.method(globalThis,'fetch',async(input,init)=>{
    const url=typeof input==='string'?input:input.url;
    if(url.includes('/rpc/muty_reserve_ai')){
      calls.push('reserve');
      return Response.json(entitled?null:{code:'P0001',message:'AI credit limit reached'},{status:entitled?200:400});
    }
    if(url.includes('/muty_ai_usage')||url.includes('/rpc/muty_refund_ai')){
      if(init.method==='PATCH'){
        const row=JSON.parse(init.body);
        if(row.model==='resolved/text'){
          assert.equal(row.total_tokens,23);
          assert.equal(row.cost_usd,0.003);
        }else assert.equal(row.cost_usd,null);
        calls.push(row.model);return new Response(null,{status:204});
      }
      calls.push('refund');return new Response(null,{status:204});
    }
    const body=JSON.parse(init.body);
    const image=body.model==='test/image';
    assert.equal(url,'https://openrouter.ai/api/v1/'+(image?'images':'chat/completions'));
    calls.push(body.model);
    if(init.signal?.aborted)throw init.signal.reason;
    if(failed)return new Response(null,{status:502});
    if(image){
      assert.deepEqual(body,{model:'test/image',prompt:'Example',response_format:'b64_json'});
      return Response.json({data:[{media_type:'image/jpeg',b64_json:'AQ=='}]});
    }
    assert.equal(body.model,'test/text');
    assert.deepEqual(body.reasoning,{effort:'medium',exclude:true});
    assert.deepEqual(body.response_format,{type:'json_object'});
    return Response.json({model:'resolved/text',usage:{prompt_tokens:20,completion_tokens:3,total_tokens:23,cost:0.003},choices:[{message:{content:'{"pages":[]}'}}]});
  });
  const env={MUTY_PLATFORM_TEXT_MODEL:'test/text',MUTY_PLATFORM_IMAGE_MODEL:'test/image',MUTY_SUPABASE_SERVICE_ROLE_KEY:'test-only',MUTY_OPENROUTER_API_KEY:'test-only'};
  for(const [key,value] of Object.entries(env)){
    const old=process.env[key];process.env[key]=value;
    t.after(()=>{if(old===undefined)delete process.env[key];else process.env[key]=old;});
  }
  const run=kind=>generateForMember(user,{requestId:randomUUID(),prompt:'Example',kind},new AbortController().signal);
  await assert.rejects(run('text'),{status:402});
  assert.deepEqual(calls,['reserve']);
  entitled=true;
  assert.deepEqual(await run('text'),{result:{pages:[]}});
  assert.deepEqual(await run('image'),{image:'data:image/jpeg;base64,AQ=='});
  failed=true;
  await assert.rejects(run('text'),{status:502});
  assert.deepEqual(calls.slice(1),['reserve','test/text','resolved/text','reserve','test/image',null,'reserve','test/text','refund']);
  failed=false;const cancelled=new AbortController();cancelled.abort();
  await assert.rejects(generateForMember(user,{requestId:randomUUID(),prompt:'Cancelled',kind:'text'},cancelled.signal),{status:502});
  assert.deepEqual(calls.slice(-3),['reserve','test/text','refund']);
});

test('Stripe webhook rejects unsigned changes',async t=>{
  for(const key of ['MUTY_STRIPE_SECRET_KEY','MUTY_STRIPE_WEBHOOK_SECRET']){
    const old=process.env[key];process.env[key]='test-only';
    t.after(()=>{if(old===undefined)delete process.env[key];else process.env[key]=old;});
  }
  await assert.rejects(stripeEvent(new Request('https://example.test',{method:'POST',body:'{}'})),{status:400});
});

test('checkout return confirms the signed-in customer and syncs the Stripe price and period',async t=>{
  const {confirmCheckout}=await import('../cloud/stripe-billing.js');
  for(const key of ['MUTY_STRIPE_SECRET_KEY','MUTY_SUPABASE_SERVICE_ROLE_KEY']){
    const old=process.env[key];process.env[key]='test-only';
    t.after(()=>{if(old===undefined)delete process.env[key];else process.env[key]=old;});
  }
  let customer='cus_other',update;
  const summary={plan:'pro',credits:50000,remaining:50000};
  t.mock.method(globalThis,'fetch',async(input,init)=>{
    const url=String(input.url||input);
    if(url.includes('/checkout/sessions/'))return Response.json({customer,mode:'subscription',status:'complete'});
    if(url.includes('stripe.com/v1/subscriptions'))return Response.json({data:[{status:'active',items:{data:[{
      price:{id:'price_test_ai'},current_period_start:1800000000,current_period_end:1802600000}]}}]});
    if(url.includes('/muty_memberships')){
      if(init?.method==='PATCH'){update=JSON.parse(init.body);return new Response(null,{status:204});}
      return Response.json([{customer:'cus_mine'}]);
    }
    if(url.includes('/muty_member_balance'))return Response.json(summary);
    throw Error('Unexpected request '+url);
  });
  const run=()=>confirmCheckout({id:randomUUID()},{session:'cs_test_123456789'});
  await assert.rejects(run(),{status:409});
  assert.equal(update,undefined);
  customer='cus_mine';
  assert.deepEqual(await run(),{plan:'pro',credits:50000,remaining:50000});
  summary.remaining=49857;
  assert.deepEqual(await membershipSummary({id:randomUUID()}),{plan:'pro',credits:50000,remaining:49857});
  summary.remaining=0;
  assert.equal((await membershipSummary({id:randomUUID()})).remaining,0);
  Object.assign(summary,{plan:'plus',credits:10000,remaining:9000});
  assert.deepEqual(await membershipSummary({id:randomUUID()}),{plan:'plus',credits:10000,remaining:9000});
  assert.equal(update.plan,'pro');
  assert.equal(Date.parse(update.period_end),1802600000000);
});


test('a workspace with Stripe disabled can reserve storage and report usage',async t=>{
  for(const [key,value] of Object.entries({MUTY_STRIPE_SECRET_KEY:'',MUTY_SUPABASE_SERVICE_ROLE_KEY:'test-only'})){
    const old=process.env[key];process.env[key]=value;
    t.after(()=>{if(old===undefined)delete process.env[key];else process.env[key]=old;});
  }
  const user={id:randomUUID()}, asset='a'.repeat(64), calls=[];
  t.mock.method(globalThis,'fetch',async (input,init)=>{
    const url=String(input.url||input);
    if(url.endsWith('/rpc/muty_reserve_blob')){
      calls.push('reserve');
      assert.deepEqual(JSON.parse(init.body),{uid:user.id,aid:asset,size_bytes:1024});
      return Response.json(null);
    }
    if(url.endsWith('/rpc/muty_member_balance')){
      calls.push('summary');
      return Response.json({plan:'free',credits:0,remaining:0,storage_limit:500000000,used_bytes:1024});
    }
    throw Error('Unexpected request '+url);
  });
  assert.equal(deploymentFeatures().stripeBilling,false);
  await assert.rejects(billingLink(user,{plan:'plus'}),{status:503});
  await reserveBlob(user.id,asset,1024);
  assert.equal((await membershipSummary(user)).used_bytes,1024);
  assert.deepEqual(calls,['reserve','summary']);
});
