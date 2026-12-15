import Stripe from 'stripe';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {CloudError,unwrap} from './backend.js';
import {membershipSummary,usageDB} from './entitlements.js';
import {stripeCheckoutEnabled,stripePrices} from './deployment-features.js';
import {workbenchUrl} from './public-address.js';

const normalizePlan=plan=>plan==='creator'?'plus':plan==='ai'?'pro':plan;
const returnUrl=process.env.MUTY_BILLING_RETURN_URL||workbenchUrl+'?view=membership';
function stripe(){
  if(!process.env.MUTY_STRIPE_SECRET_KEY)throw new CloudError(503,'Subscription checkout is not configured.');
  return new Stripe(process.env.MUTY_STRIPE_SECRET_KEY,{httpClient:Stripe.createFetchHttpClient()});
}
async function customerFor(db,s,user){
  const table=db.from('muty_memberships');
  let row=unwrap(await table.select('customer').eq('owner_id',user.id).maybeSingle());
  if(row)return row.customer;
  const customer=await s.customers.create({metadata:{muty_owner:user.id}},{idempotencyKey:'muty-customer-'+user.id});
  unwrap(await table.upsert({owner_id:user.id,customer:customer.id},{onConflict:'owner_id',ignoreDuplicates:true}));
  return unwrap(await table.select('customer').eq('owner_id',user.id).single()).customer;
}
export async function billingLink(user,payload){
  const target=z.enum(['plus','pro','manage']).parse(normalizePlan(payload?.plan));
  if(!stripeCheckoutEnabled())throw new CloudError(503,'Subscription checkout is not configured.');
  const db=usageDB(),s=stripe(),customer=await customerFor(db,s,user);
  const lease=new Date(Date.now()+120000).toISOString();
  const row=unwrap(await db.from('muty_memberships').update({checkout_until:lease}).eq('owner_id',user.id)
    .or('checkout_until.is.null,checkout_until.lt.'+new Date().toISOString()).select('owner_id').maybeSingle());
  if(!row)throw new CloudError(409,'Another checkout is opening. Please try again in a moment.');
  try{return await checkoutFor(s,customer,target);}
  finally{unwrap(await db.from('muty_memberships').update({checkout_until:null}).eq('owner_id',user.id).eq('checkout_until',lease));}
}
async function checkoutFor(s,customer,target){
  const prices=stripePrices();
  const subscriptions=await s.subscriptions.list({customer,status:'all',limit:100});
  if(target==='manage'||subscriptions.data.some(sub=>!['canceled','incomplete_expired'].includes(sub.status)&&sub.items.data.some(i=>Object.values(prices).includes(i.price.id)))){
    return {url:(await s.billingPortal.sessions.create({customer,return_url:returnUrl})).url};
  }
  const sessions=await s.checkout.sessions.list({customer,status:'open',limit:50});
  for(const session of sessions.data.filter(item=>item.metadata?.muty_plan)){
    if(normalizePlan(session.metadata.muty_plan)===target)return {url:session.url};
    await s.checkout.sessions.expire(session.id);
  }
  const session=await s.checkout.sessions.create({customer,mode:'subscription',line_items:[{price:prices[target],quantity:1}],
    success_url:returnUrl+(returnUrl.includes('?')?'&':'?')+'checkout_session={CHECKOUT_SESSION_ID}',cancel_url:returnUrl,metadata:{muty_plan:target}},
    {idempotencyKey:'muty-checkout-'+randomUUID()});
  return {url:session.url};
}
export async function stripeEvent(request){
  const s=stripe(),secret=process.env.MUTY_STRIPE_WEBHOOK_SECRET;
  if(!secret)throw new CloudError(503,'Webhook is not configured.');
  let event;
  try{event=s.webhooks.constructEvent(await request.text(),request.headers.get('stripe-signature'),secret);}
  catch{throw new CloudError(400,'Invalid Stripe signature.');}
  if(!['customer.subscription.created','customer.subscription.updated','customer.subscription.deleted','invoice.paid','invoice.payment_failed','checkout.session.completed'].includes(event.type))return;
  const customer=event.data.object.customer;
  if(typeof customer!=='string')return;
  const db=usageDB(),table=db.from('muty_memberships');
  if(!unwrap(await table.select('owner_id').eq('customer',customer).maybeSingle()))return;
  await syncSubscription(s,table,customer);
}
export async function confirmCheckout(user,payload){
  const sessionId=z.string().regex(/^cs_[A-Za-z0-9_]{8,220}$/).parse(payload?.session);
  const s=stripe(),table=usageDB().from('muty_memberships');
  const row=unwrap(await table.select('customer').eq('owner_id',user.id).maybeSingle());
  if(!row)throw new CloudError(404,'No checkout for this account.');
  const session=await s.checkout.sessions.retrieve(sessionId);
  if(session.customer!==row.customer||session.mode!=='subscription'||session.status!=='complete')
    throw new CloudError(409,'This checkout has not completed for this account.');
  await syncSubscription(s,table,row.customer);
  return membershipSummary(user);
}
async function syncSubscription(s,table,customer){
  const prices=stripePrices();
  if(!prices.plus||!prices.pro)throw new CloudError(503,'Subscription prices are not configured.');
  const timestamp=new Date().toISOString();
  const list=await s.subscriptions.list({customer,status:'all',limit:100});
  const items=list.data.filter(sub=>['active','trialing'].includes(sub.status)).flatMap(sub=>sub.items.data);
  const plan=['pro','plus'].find(p=>items.some(i=>i.price.id===prices[p]));
  const item=items.find(i=>i.price.id===prices[plan]);
  const iso=n=>n?new Date(n*1000).toISOString():null;
  unwrap(await table.update({plan:plan||'free',period_start:iso(item?.current_period_start),period_end:iso(item?.current_period_end),synced_at:timestamp})
    .eq('customer',customer).or('synced_at.is.null,synced_at.lte.'+timestamp));
}
