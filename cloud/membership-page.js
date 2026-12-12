import {studioLanguage,t} from './browser-i18n.js';

const number=value=>new Intl.NumberFormat(studioLanguage()).format(value);
const plans=[
  {id:'free',name:'Free',credits:0,storage:'500 MB',storageBytes:500e6},
  {id:'creator',name:'Plus',credits:10000,storage:'10 GB',storageBytes:10e9},
  {id:'ai',name:'Pro',credits:50000,storage:'20 GB',storageBytes:20e9}
];

function node(tag,text,className){
  const el=document.createElement(tag);
  if(text)el.textContent=text;
  if(className)el.className=className;
  return el;
}
export function mountMembership(container,service,{home}){
  const page=node('main',null,'membership-page');
  const nav=node('nav',null,'membership-nav');
  const brand=node('a','Muty Design');brand.href=home;
  const logo=node('img');logo.src=new URL('./muty-logo.png',import.meta.url).href;logo.alt='';logo.width=28;logo.height=28;brand.prepend(logo);
  const back=node('a',t('membership.back'),'membership-back');back.href=home;
  const arrow=node('span','←');arrow.setAttribute('aria-hidden','true');back.prepend(arrow);
  nav.append(brand,back);
  const hero=node('header',null,'membership-hero');
  hero.append(node('h1',t('membership.title')),
    node('p',t('membership.description')));
  const cards=node('section',null,'membership-grid');cards.setAttribute('aria-label',t('membership.compare'));
  const status=node('p',null,'membership-status');status.setAttribute('role','status');
  page.append(nav,hero,cards,status);container.replaceChildren(page);
  let busy=false;
  async function go(button,target){
    if(busy)return;
    busy=true;button.disabled=true;status.textContent='';
    try{
      if(!service.signedIn()&&!await service.login()){status.textContent='';return;}
      const member=await service.summary();
      if(member?.plan===target){await refresh();return;}
      const {url}=await service.request('billing_link',{plan:target});
      location.assign(url);
    }catch(error){status.textContent=error.message;}
    finally{busy=false;button.disabled=false;}
  }
  function render(member){
    const hostedAI=service.hostedAIEnabled;
    const details=[
      {value:t('membership.free_value'),
        features:[t('membership.save_100'),t('membership.editable_templates'),
          t('membership.export_pdf'),
          t('membership.export_powerpoint'),
          t('membership.resize')]},
      {value:hostedAI?t('membership.plus_value'):t('membership.plus_storage'),
        features:[t('membership.free_features'),t('membership.unlimited_designs'),
          ...(hostedAI?[t('membership.ai_creation'),
          t('membership.ai_revision'),
          t('membership.ai_reflow')]:[])]},
      {value:hostedAI?t('membership.pro_value'):t('membership.pro_storage'),
        features:[t('membership.plus_features'),t('membership.unlimited_designs'),
          ...(hostedAI?[t('membership.more_credits'),
          t('membership.revisions_and_images'),
          t('membership.channel_versions')]:[])]}
    ];
    cards.replaceChildren(...plans.map((plan,i)=>{
      const card=node('article',null,'membership-card');card.dataset.plan=plan.id;
      const active=member?.plan===plan.id;
      card.append(node('h2',plan.name),node('p',details[i].value,'membership-value'));
      const price=node('div',null,'membership-price');
      const label=plan.id==='free'?t('membership.free'):service.priceLabel(plan.id);
      if(label){
        price.append(node('strong',label));
        if(plan.id!=='free')price.append(node('span',t('membership.per_month')));
      }else price.append(node('span',t('membership.checkout_price')));
      card.append(price);
      const list=node('ul');
      const features=[
        ...(hostedAI?[plan.credits?t('membership.monthly_credits',{count:number(plan.credits)}):
          t('membership.zero_credits')]:[]),
        t('membership.cloud_storage',{storage:plan.storage}),
        ...details[i].features,
        t('membership.own_ai')
      ];
      for(const text of features)list.append(node('li',text));
      const button=node('button',active?t('membership.current_plan'):plan.id==='free'?member?t('membership.cancellation_options'):t('membership.start_free'):
        member?.plan&&member.plan!=='free'?t('membership.manage_subscription'):t('membership.subscribe',{plan:plan.name}));
      button.disabled=active;
      button.onclick=()=>plan.id==='free'&&(!member||member.plan==='free')?location.assign(home):go(button,plan.id==='free'?'manage':plan.id);
      card.append(list,button);return card;
    }));
  }
  let revision=0;
  async function refresh(){
    const request=++revision;
    if(!cards.childElementCount)render(null);
    const address=new URL(location.href),session=address.searchParams.get('checkout_session');
    try{
      const member=service.signedIn()?await service.summary({session}):null;
      if(request!==revision)return;
      render(member);
      if(member&&session){
        address.searchParams.delete('checkout_session');history.replaceState(history.state,'',address);
        status.textContent=member.plan==='free'?t('membership.payment_syncing'):t('membership.subscription_synced');
      }
    }catch(error){if(request===revision)status.textContent=error.message;}
  }
  window.addEventListener('muty-account-change',refresh);
  void refresh();
}
