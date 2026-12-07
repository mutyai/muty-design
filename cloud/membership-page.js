import {studioLanguage} from './browser-i18n.js';

const copy=(zh,en)=>studioLanguage().startsWith('zh')?zh:en;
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
  const back=node('a',copy('返回工作区','Back to workspace'),'membership-back');back.href=home;
  const arrow=node('span','←');arrow.setAttribute('aria-hidden','true');back.prepend(arrow);
  nav.append(brand,back);
  const hero=node('header',null,'membership-hero');
  hero.append(node('h1',copy('会员方案','Membership plans')),
    node('p',copy('从社交图文到演示文稿，制作、调整和导出多媒体内容。','Create, resize, and export content for social posts and presentations.')));
  const cards=node('section',null,'membership-grid');cards.setAttribute('aria-label',copy('比较会员方案','Compare membership plans'));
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
      {value:copy('用自己的 AI 开始创作','Create with your own AI'),
        features:[copy('最多保存 100 个作品','Save up to 100 designs'),copy('模板与可编辑画布','Templates and editable canvases'),
          copy('导出图片与多页 PDF','Export images and multi-page PDFs'),
          copy('导出 PowerPoint（.pptx）','Export PowerPoint (.pptx)'),
          copy('调整画布比例，适配发布渠道','Resize canvases for different channels')]},
      {value:hostedAI?copy('日常创作与 AI 配图','Create regularly with Muty AI'):copy('更多云端创作空间','More space for cloud designs'),
        features:[copy('包含 Free 的编辑与导出功能','Includes Free editing and exports'),copy('不限保存作品数','Save unlimited designs'),
          ...(hostedAI?[copy('Muty AI 生成大纲、版式和配图','AI outlines, layouts and illustrations'),
          copy('用 AI 修改大纲和画布文案','Revise outlines and copy with AI'),
          copy('换比例后用 AI 重新排版','Reflow layouts for new aspect ratios')]:[])]},
      {value:hostedAI?copy('高频制作 AI 图文','Create with AI more often'):copy('更大的云端素材空间','More space for cloud assets'),
        features:[copy('包含 Plus 的全部创作功能','Includes all Plus creation features'),copy('不限保存作品数','Save unlimited designs'),
          ...(hostedAI?[copy('Plus 的 5 倍 AI 点数','5× the AI credits of Plus'),
          copy('反复改稿与生成配图','More room for revisions and images'),
          copy('为同一主题制作多渠道版本','Create variants for multiple channels')]:[])]}
    ];
    cards.replaceChildren(...plans.map((plan,i)=>{
      const card=node('article',null,'membership-card');card.dataset.plan=plan.id;
      const active=member?.plan===plan.id;
      card.append(node('h2',plan.name),node('p',details[i].value,'membership-value'));
      const price=node('div',null,'membership-price');
      const label=plan.id==='free'?copy('免费','Free'):service.priceLabel(plan.id);
      if(label){
        price.append(node('strong',label));
        if(plan.id!=='free')price.append(node('span',copy('/ 月','/ month')));
      }else price.append(node('span',copy('价格以结账页面为准','See checkout for pricing')));
      card.append(price);
      const list=node('ul');
      const features=[
        ...(hostedAI?[plan.credits?number(plan.credits)+copy(' 平台 AI 点数 / 月',' platform AI credits / month'):
          copy('平台 AI 点数为 0','0 platform AI credits')]:[]),
        plan.storage+copy(' 云端素材空间',' cloud asset storage'),
        ...details[i].features,
        copy('连接本机 AI 终端或自带 API Key','Local AI or your API key')
      ];
      for(const text of features)list.append(node('li',text));
      const button=node('button',active?copy('当前方案','Current plan'):plan.id==='free'?member?copy('查看取消选项','View cancellation options'):copy('免费开始','Start free'):
        member?.plan&&member.plan!=='free'?copy('管理订阅','Manage subscription'):copy('订阅','Subscribe to')+' '+plan.name);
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
        status.textContent=member.plan==='free'?copy('付款状态正在同步，请稍后刷新。','Payment is syncing. Check back shortly.'):copy('订阅已同步。','Subscription synced.');
      }
    }catch(error){if(request===revision)status.textContent=error.message;}
  }
  window.addEventListener('muty-account-change',refresh);
  void refresh();
}
