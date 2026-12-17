import {buildCodex} from './codex.mjs';
import {stripeCheckoutEnabled} from '../deployment-features.js';
import { mkdir, copyFile, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { designServicePath, workbenchOrigin, workbenchUrl } from '../public-address.js';
import { locales, pages, publicPath, socialChannels } from './content.mjs';

const asset = designServicePath + '/product-assets/';
const appId = workbenchUrl + '#application';
const shareImage = workbenchOrigin + asset + 'share.jpg';
export const workspaceSeo = {
  title: 'Muty Design by Muty AI | Open-Source AI Design Tool',
  description: 'Create editable social media posts, carousels and presentations with Muty Design by Muty AI. Try the browser editor or self-host the open-source app from GitHub.',
  url: workbenchUrl,
};

const escapeHtml = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const jsonLd = value => '<script type="application/ld+json">' +
  JSON.stringify(value).replaceAll('<', '\\u003c') + '</script>';
const fullUrl = (page, locale) => workbenchOrigin + publicPath(page, locale);

export function seoHead({title, description, url, locale='en'}) {
  const t = escapeHtml(title), d = escapeHtml(description), u = escapeHtml(url);
  return `<title>${t}</title>
  <meta name="description" content="${d}">
  <link rel="canonical" href="${u}">
  <meta name="robots" content="max-image-preview:large">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Muty Design">
  <meta property="og:locale" content="${({en:'en_US',ja:'ja_JP',de:'de_DE',es:'es_ES',fr:'fr_FR','zh-CN':'zh_CN'})[locale]}">
  <meta property="og:title" content="${t}">
  <meta property="og:description" content="${d}">
  <meta property="og:url" content="${u}">
  <meta property="og:image" content="${shareImage}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="Muty Design">
  <meta name="twitter:card" content="summary_large_image">`;
}

const application = {
  '@type': 'WebApplication',
  '@id': appId,
  name: 'Muty Design',
  url: workbenchUrl,
  applicationCategory: 'DesignApplication',
  operatingSystem: 'Web browser',
  browserRequirements: 'Requires JavaScript',
  publisher: {'@type': 'Organization', name: 'Muty AI', url: workbenchOrigin + '/'},
  image: shareImage,
};

export const workspaceSeoHead = seoHead(workspaceSeo) + '\n  ' + jsonLd({
  '@context': 'https://schema.org',
  '@graph': [
    {'@type':'Organization','@id':workbenchUrl+'#organization',name:'Muty AI',
      url:workbenchUrl,logo:workbenchUrl+'muty-logo.png',sameAs:['https://github.com/mutyai']},
    {'@type':'WebSite','@id':workbenchUrl+'#website',name:'Muty AI',alternateName:'MutyAI',
      url:workbenchUrl,publisher:{'@id':workbenchUrl+'#organization'},mainEntity:{'@id':appId}},
    {...application,'@type':['SoftwareApplication','WebApplication'],
      publisher:{'@id':workbenchUrl+'#organization'},description:workspaceSeo.description,
      sameAs:['https://github.com/mutyai/muty-design']},
  ],
});

function pageHtml(key, locale, page, galleryEnabled=false) {
  const labels = locales[locale];
  const en = locale === 'en';
  const url = fullUrl(key, locale);
  const alternate = en ? 'zh-CN' : 'en';
  const description = page.description ?? page.lead;
  const href = target => publicPath(target, locale);
  const nav = Object.keys(pages).map(target =>
    `<a href="${href(target)}"${key === target ? ' aria-current="page"' : ''}>${labels[target]}</a>`).join('');
  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      {'@type': 'WebPage', '@id': url, url, name: page.title, description,
        inLanguage: locale, about: {'@id': appId}},
      {...application, description: pages.overview[locale].lead},
    ],
  };

  return `<!doctype html>
<html lang="${locale}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  ${seoHead({title:page.title, description, url, locale})}
  <link rel="alternate" hreflang="en" href="${fullUrl(key, 'en')}">
  <link rel="alternate" hreflang="zh-CN" href="${fullUrl(key, 'zh-CN')}">
  <link rel="alternate" hreflang="x-default" href="${fullUrl(key, 'en')}">
  <link rel="icon" href="/design/muty-logo.png">
  <link rel="stylesheet" href="${asset}studio-product.css">
  ${jsonLd(schema)}
</head>
<body>
  <header class="site-header">
    <a class="brand" href="${href('overview')}"><img src="/design/muty-logo.png" width="30" height="30" alt=""> Muty Design</a>
    <nav aria-label="${labels.nav}">${nav}</nav>
    <a class="language" lang="${alternate}" hreflang="${alternate}" href="${fullUrl(key, alternate)}">${escapeHtml(locales[alternate].languageName)}</a>
  </header>
  <main>
    <section class="hero">
      <div class="hero-copy">
        <h1>${escapeHtml(page.heading)}</h1>
        <p>${escapeHtml(page.lead)}</p>
        <div class="hero-actions">
          <a class="primary" href="/">${labels.open}<span aria-hidden="true"> →</span></a>
          <a class="secondary" href="${galleryEnabled?'/design/templates':'/?view=templates&amp;tab=recommended'}">${labels.templates}</a>
        </div>
      </div>
      <figure class="carousel" aria-label="${labels.visualAlt}">
        <img src="${asset}carousel-2.webp" width="480" height="640" alt="">
        <img src="${asset}carousel-3.webp" width="480" height="640" alt="">
        <img src="${asset}carousel-1.webp" width="480" height="640" alt="">
      </figure>
    </section>
    <section class="details">
      <h2>${labels.details}</h2>
      <div class="features">${page.features.map(([title, body]) =>
        `<article><h3>${escapeHtml(title)}</h3><p>${escapeHtml(body)}</p></article>`).join('')}</div>
    </section>
    ${key === 'social' ? channelSection(labels, en) : ''}
    <section class="details workflow">
      <h2>${labels.workflow}</h2>
      <ol>${page.steps.map(([title, body]) =>
        `<li><h3>${escapeHtml(title)}</h3><p>${escapeHtml(body)}</p></li>`).join('')}</ol>
    </section>
  </main>
  <footer class="site-footer">
    <nav aria-label="${labels.related}">
      ${nav}
      <a href="https://github.com/mutyai/muty-design">Muty Design on GitHub</a>
      ${workbenchOrigin === 'https://www.mutyai.com' ? '<a href="/note">Muty Note</a>' : ''}
      ${stripeCheckoutEnabled() ? `<a href="/?view=membership">${labels.plans}</a>` : ''}
      <a href="/design/support">${labels.support}</a>
      <a href="/design/privacy">${labels.privacy}</a>
    </nav>
    <small>Muty Design · Muty AI</small>
  </footer>
</body>
</html>
`;
}

function channelSection(labels, en) {
  return `<section class="details channel-formats" aria-labelledby="channel-formats-title">
    <h2 id="channel-formats-title">${labels.channelHeading}</h2>
    <p>${labels.channelLead}</p>
    <ul>${socialChannels.map(({name,zhName,ratios,en:english,zh}) => `<li>
      <h3>${escapeHtml(en ? name : zhName ?? name)}</h3>
      <p>${escapeHtml(en ? english : zh)}</p>
      <span>${escapeHtml(ratios)}</span>
    </li>`).join('')}</ul>
  </section>`;
}

export async function buildPublicDesign(output) {
  const assets = join(output, 'product-assets');
  await mkdir(assets, {recursive:true});
  const {library,catalogBase}=await import('../backend.js');
  const {buildGallery}=await import('./gallery.mjs');
  const urls = [workbenchUrl,...await buildGallery(output,(await library.metadata()).templates,catalogBase)];
  const galleryEnabled=urls.length>1;
  urls.push(...await buildCodex(output,{seoHead,escapeHtml,jsonLd}));
  if (workbenchOrigin === 'https://www.mutyai.com') {
    for (const suffix of ['', '/pricing', '/privacy', '/terms', '/security'])
      urls.push(workbenchOrigin + '/note' + suffix);
  }
  for (const [key, content] of Object.entries(pages)) {
    for (const [locale, page] of Object.entries(content)) {
      const relative = publicPath(key, locale);
      const file = join(output, relative.slice(1) + '.html');
      await mkdir(dirname(file), {recursive:true});
      await writeFile(file, pageHtml(key, locale, page, galleryEnabled));
      urls.push(fullUrl(key, locale));
    }
  }

  await Promise.all([
    writeFile(join(output, 'robots.txt'),
      `User-agent: *\nDisallow: /design/api/\nDisallow: /design/oauth/\nDisallow: /design/auth/\n\nSitemap: ${workbenchOrigin}/sitemap.xml\n`),
    writeFile(join(output, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(url => `  <url><loc>${escapeHtml(url)}</loc></url>`).join('\n')}\n</urlset>\n`),
    ...['studio-product.css','share.jpg','carousel-1.webp','carousel-2.webp','carousel-3.webp'].map(name =>
      copyFile(new URL(name, import.meta.url), join(assets,name))),
  ]);
}
