import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {workbenchOrigin,designServicePath} from '../public-address.js';

const languages={en:'English','zh-CN':'\u7b80\u4f53\u4e2d\u6587',ja:'日本語',fr:'Français',de:'Deutsch',es:'Español'};
const repo='https://github.com/mutyai/muty-design';
const path=lang=>'/codex'+(lang==='en'?'':'/'+lang);
const url=lang=>workbenchOrigin+path(lang);
const commands=local=>[
  'git clone '+repo+'.git',
  'cd muty-design',
  'codex plugin marketplace add .',
  ...(local?['npm ci']:[]),
  'codex plugin add muty-design'+(local?'-local':'')+'@muty-design',
].join('\n');

export async function buildCodex(output,{seoHead,escapeHtml,jsonLd}){
  await mkdir(join(output,'codex'),{recursive:true});
  const langs=Object.keys(languages);
  const css=await readFile(new URL('./codex.css',import.meta.url),'utf8');
  for(const locale of langs){
    const copy=JSON.parse(await readFile(new URL('../../web/locales/'+locale+'.json',import.meta.url),'utf8'));
    const t=key=>escapeHtml(copy['codex_'+key]);
    const title=copy.codex_guide+' · Muty Design';
    const plugins=['cloud','local'];
    const schema={'@context':'https://schema.org','@type':'WebPage',name:title,url:url(locale),
      description:copy.codex_lead,inLanguage:locale,relatedLink:repo,
      mainEntity:plugins.map(kind=>({'@type':'HowTo',name:copy['codex_'+kind+'_cta'],
        url:url(locale)+'#'+kind,step:[copy.codex_prepare,commands(kind==='local'),copy['codex_after_'+kind]]
          .map(text=>({'@type':'HowToStep',text}))}))};
    const html=`<!doctype html>
<html lang="${locale}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${seoHead({title,description:copy.codex_lead,locale,url:url(locale)})}
<link rel="icon" href="${designServicePath}/muty-logo.png">
${langs.map(l=>`<link rel="alternate" hreflang="${l}" href="${url(l)}">`).join('\n')}
<link rel="alternate" hreflang="x-default" href="${url('en')}">
${jsonLd(schema)}
<style>${css}</style></head>
<body>
<header><a href="/"><img width="28" height="28" src="${designServicePath}/muty-logo.png" alt="">Muty Design</a>
<select aria-label="Language">${langs.map(l=>`<option value="${path(l)}${l==='en'?'?lang=en':''}" ${l===locale?'selected':''}>${languages[l]}</option>`).join('')}</select></header>
<main><small>${t('guide')}</small><h1>${t('heading')}</h1>
<p class="lead">${t('lead')}</p>
<p>${t('prepare')}<br>${t('existing')}</p>
<div class="paths">${plugins.map(kind=>`<section id="${kind}">
<h2>${t(kind)}</h2><p>${t(kind+'_note')}</p>
<pre><code>${commands(kind==='local')}</code></pre>
<button data-done="${t('copied')}" aria-live="polite">${t('copy')}</button>
<p>${t('after_'+kind)}</p></section>`).join('')}</div>
<aside><h2>${t('example')}</h2><p>${t('prompt')}</p></aside>
<a href="${repo}">${t('repo')} ↗</a></main>
<script>
document.querySelector('select').onchange=e=>location.assign(e.target.value+location.hash);
for(const button of document.querySelectorAll('button')){
  const label=button.textContent;
  button.onclick=async()=>{
    const code=button.previousElementSibling;
    try{
      await navigator.clipboard.writeText(code.textContent);
      button.textContent=button.dataset.done;
      setTimeout(()=>button.textContent=label,1800);
    }catch{window.getSelection().selectAllChildren(code)}
  };
}
</script></body></html>`;
    await writeFile(join(output,path(locale).slice(1)+'.html'),html);
  }
  return langs.map(url);
}
