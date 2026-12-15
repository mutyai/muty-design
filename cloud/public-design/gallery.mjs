import {mkdir,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {workbenchOrigin} from '../public-address.js';
const base='/design/templates';
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
function layout(title,description,body,url,image,schema,browseUrl='/?view=templates&tab=recommended'){
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="icon" type="image/png" sizes="256x256" href="/design/muty-logo.png">
<title>${esc(title)} · Muty Design</title><meta name="description" content="${esc(description)}">
${url?`<link rel="canonical" href="${esc(url)}"><meta property="og:url" content="${esc(url)}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}">
<meta property="og:image" content="${esc(image)}"><script type="application/ld+json">${JSON.stringify({'@context':'https://schema.org',...schema}).replaceAll('<','\\u003c')}</script>`:'<meta name="robots" content="noindex,nofollow">'}
<style>*{box-sizing:border-box}body{margin:auto;padding:0 5vw 72px;max-width:1340px;background:#faf8f6;color:#251d24;font:16px/1.5 system-ui}nav,header{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}nav{padding:24px 0;border-bottom:1px solid #ded9d5}nav a:first-child{font-size:21px;color:#cf174a}a{color:inherit;text-decoration:none;font-weight:650}a:hover{text-decoration:underline}header{margin:44px 0 28px}h1{font-size:clamp(30px,5vw,62px);letter-spacing:-.045em;line-height:1.08;margin:0;overflow-wrap:anywhere}header div{max-width:100%}p,small{color:#675e67}p{max-width:65ch}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,246px),1fr));gap:32px 20px}img{display:block;width:100%;border-radius:14px;box-shadow:0 6px 22px #37212a12;margin-bottom:12px}section img{aspect-ratio:3/4;object-fit:contain;background:white}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,360px),1fr));gap:24px}figure{margin:0 auto;width:100%;max-width:660px}figcaption{text-align:center;color:#675e67}.cta{background:#ce1246;color:white;border-radius:32px;padding:14px 24px}h2{margin-top:60px}</style><script defer src="/design/public-language.js"></script></head>
<body><nav><a href="/">Muty Design</a><a href="${esc(browseUrl)}" data-copy="browse_templates">Browse templates</a></nav>${body}</body></html>`;
}
const frames=(images,title)=>'<main>'+images.map((src,i)=>`<figure><img ${i?'loading="lazy"':''} src="${esc(src)}" alt="${esc(title)} · ${i+1}"><figcaption>${i+1} / ${images.length}</figcaption></figure>`).join('')+'</main>';
function deferredFrames(pages,title,token,cover){
  const data=JSON.stringify({pages,token}).replaceAll('<','\\u003c');
  return `<style>
.preview-slot{position:relative;overflow:hidden;border-radius:14px;margin-bottom:12px;background:#f2eeef;box-shadow:0 6px 22px #37212a12}
.preview-slot img{position:absolute;inset:0;height:100%;object-fit:contain;margin:0;opacity:0;transition:opacity .24s ease}
.preview-slot img[src]{opacity:1}
.preview-slot:not(:has(img[src])):before{content:"";position:absolute;inset:0;background:linear-gradient(105deg,transparent 32%,#ffffffad 50%,transparent 68%) 100% 0/300% 100%;animation:sweep 2s ease-in-out infinite}
.preview-slot span{position:absolute;inset:0;display:grid;place-content:center;justify-items:center;gap:12px;color:#75656c;font-size:14px}
.preview-slot span:before{content:"";width:24px;height:24px;border-radius:50%;border:3px solid #e6d9dd;border-top-color:#db2458;animation:spin .9s linear infinite}
.preview-slot img[src]+span{visibility:hidden}
[data-error] .preview-slot:before,[data-error] span:before{display:none}
[data-error] span{visibility:visible!important;background:#fff9}
.preview-slot button{background:white;border:1px solid #e5ced6;border-radius:20px;padding:7px 18px;color:#ae1644;cursor:pointer}
@keyframes sweep{to{background-position:0 0}}
@keyframes spin{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){.preview-slot:before,.preview-slot span:before{animation:none!important}.preview-slot img{transition:none}}
</style><main>${pages.map((page,i)=>`<figure data-page="${i}">
    <div class="preview-slot" style="aspect-ratio:${Number(page.width)}/${Number(page.height)}">
      <img ${!i&&cover?'src="'+esc(cover)+'"':''} alt="${esc(title)} · ${i+1}">
      <span role="status"><small data-copy="loading">Loading…</small><button hidden data-copy="retry">Retry</button></span>
    </div>
    <figcaption>${i+1} / ${pages.length}</figcaption>
  </figure>`).join('')}</main>
  <script type="application/json" id="snapshot">${data}</script>
  <script src="/design/fabric.js" defer></script><script type="module" src="/design/share-view.js"></script>`;
}
export function publicPage({title,images,token,pages,cover}){
  return layout(title,'Shared design',`<header><div><h1>${esc(title)}</h1><p data-copy="public_share">Shared with a link · Edit a copy in your own workspace. Sign-in required.</p></div>
<a class="cta" href="/#remix=${encodeURIComponent(token)}"><span data-copy="share_make_copy">Make a copy</span> →</a></header>${images?frames(images,title):deferredFrames(pages,title,token,cover)}`);
}
export async function buildGallery(output,templates,catalogBase){
  const dir=join(output,'templates');
  await rm(dir,{recursive:true,force:true});
  await rm(dir+'.html',{force:true});
  const seen=new Set(),items=[];
  for(const t of templates){
    if(t.origin!=='cloud'||!/^cloud-[\w-]+$/.test(t.id)||!t.variants.length||!(/\bMIT\b/.test(t.description)&&/OpenTempl/i.test(t.description)))continue;
    const name=t.name.replace(/ · \d+\/\d+$/,'');
    const slug=name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
    if(!slug||seen.has(slug))continue;
    if(/^page-\d+$/.test(slug)||slug.length>90)continue;
    seen.add(slug);
    const images=t.variants.map(v=>new URL(v.thumbnail.path,catalogBase).href);
    items.push({name,images,id:t.id,credit:t.description,url:workbenchOrigin+base+'/'+slug,slug});
  }
  const featured=new Set([
    "announcement-story-with-blob",
    "assembly-manual-page",
    "atomic-home-exhibition",
    "big-number-story",
    "block-party-flyer",
    "boxed-info-flyer",
    "ceramics-fair-poster",
    "checker-warp-poster",
    "city-arches-poster",
    "coordinates-announcement",
    "dissolving-block",
    "exhibition-poster-big-lowercase",
    "exhibition-poster-red-disc",
    "exhibition-poster-with-photos",
    "fashion-house-poster-giant-letter",
    "flower-market-printed-poppies",
    "flower-share-cut-paper-blooms",
    "funding-announcement",
    "grumpy-mascot-product-poster",
    "hand-lettered-cover",
    "herbarium-exhibition-blue-ink",
    "horizon-story-first-light",
    "invoice-tight-grid",
    "marked-up-manifesto",
    "menu-in-colour-cards",
    "mist-and-hills-poster",
    "open-mic-with-red-loop",
    "open-roles-post",
    "orb-flyer",
    "paper-layers-portrait",
    "playground-club-poster",
    "practice-poster-ink-circle",
    "price-list-on-a-receipt",
    "run-club-poster",
    "seaside-travel-poster",
    "seed-library-torn-paper-collage",
    "sliced-portrait-cover",
    "smiley-flyer",
    "spec-sheet",
    "specimen-label-card",
    "stepped-blocks-poster",
    "sun-and-blocks-poster",
    "symposium-flyer-gradient-blocks",
    "twin-birthday-post",
    "welcome-a-new-hire",
    "window-portrait-poster",
    "wine-fair-poster-cut-paper-grapes",
    "workshop-flyer-hands-in-clay",
    "video-thumbnail",
    "sketchbook-pitch-deck",
    "startup-pitch-deck",
    "quarterly-review-deck"
]);
  items.sort((a,b)=>Number(featured.has(b.slug))-Number(featured.has(a.slug))||a.slug.localeCompare(b.slug));
  items.splice(52);
  if(!items.length)return [];
  await mkdir(dir,{recursive:true});
  const cards=list=>'<section>'+list.map(t=>`<a href="${esc(t.url)}"><img loading="lazy" alt="${esc(t.name)}" src="${esc(t.images[0])}">${esc(t.name)}<br><small data-count="${t.images.length}" data-copy="${t.images.length===1?'message_1_page':'count_pages'}">${t.images.length} ${t.images.length===1?'page':'pages'}</small></a>`).join('')+'</section>';
  const urls=[];
  for(let i=0;i<items.length;i+=24){
    const list=items.slice(i,i+24),page=i/24+1,url=workbenchOrigin+base+(i?'/page-'+page:'');
    const title='Editable design templates'+(i?' · '+page:'');
    const desc='Browse social posts, posters and slide decks. Open a template and edit text, images and layout in your browser.';
    const links=`<nav>${i?`<a href="${base}${i===24?'':'/page-'+(page-1)}">← <span data-copy="public_prev">Previous</span></a>`:''}<span>${page} / ${Math.ceil(items.length/24)}</span>${i+24<items.length?`<a href="${base}/page-${page+1}"><span data-copy="public_next">Next</span> →</a>`:''}</nav>`;
    await writeFile((i?join(dir,'page-'+page):dir)+'.html',layout(title,desc,`<header><div><h1><span data-copy="public_gallery">Editable design templates</span>${i?' · '+page:''}</h1><p data-copy="public_intro">${desc}</p></div></header>${cards(list)}${links}`,url,list[0].images[0],{'@type':'ItemList',itemListElement:list.map((t,j)=>({'@type':'ListItem',position:j+1,url:t.url,name:t.name}))},base));
    urls.push(url);
  }
  for(const t of items){
    const {name,images,url,slug}=t;
    const [tipKey,tip]=/deck|slides|presentation/.test(slug)?['deck','Start with the opening slide. Put one takeaway on each following page and finish with a next step.']:
      /ticket|event|session|festival/.test(slug)?['event','Put your date and venue together. Keep the event name large enough to read on a phone.']:
      /card|studio/.test(slug)?['card','Replace the sample identity and contact details. Check the spacing with your longest address.']:
      /thumbnail|cover|banner/.test(slug)?['banner','Choose one focal image, then shorten your headline until it reads clearly at thumbnail size.']:
      ['default','Start with the headline. Replace sample text and images, then adjust the spacing between layers.'];
    const desc=`Customize the ${name} template in Muty Design. Replace the text and artwork, then export your design as images, PDF or PowerPoint.`;
    const related=items.filter(x=>x!==t&&x.slug.split('-').at(-1)===slug.split('-').at(-1)).slice(0,4);
    const body=`<header><div><h1 data-template>${esc(name)}</h1><p data-copy="public_customize">${esc(desc)}</p><p data-copy="public_${tipKey}">${tip}</p></div><a class="cta" href="/?template=${t.id}"><span data-copy="use_this_template">Use this template</span> →</a></header>${frames(images,name)}<p>${esc(t.credit)}</p>${related.length?'<h2 data-copy="public_related">Similar templates</h2>'+cards(related):''}`;
    await writeFile(join(dir,slug+'.html'),layout(name+' template',desc,body,url,images[0],{'@type':'CreativeWork',name,url,image:images,description:desc}));
    urls.push(url);
  }
  return urls;
}

export function expiredPage(){
  return layout('Share unavailable','Share unavailable','<header><h1 data-copy="public_expired">This share is unavailable.</h1></header>');
}
