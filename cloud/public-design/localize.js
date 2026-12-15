(()=>{
  const locales=/* PUBLIC_LOCALES */ {};
  let preferred;
  try{preferred=localStorage.getItem('muty-design.language');}catch{}
  const lang=[preferred,...navigator.languages,navigator.language,'en'].filter(Boolean)
    .map(l=>l.toLowerCase().split('-')[0]).map(l=>l==='zh'?'zh-CN':l)
    .find(l=>Object.hasOwn(locales,l));
  const dict=locales[lang];
  document.documentElement.lang=lang;
  const name=document.querySelector('h1')?.textContent;
  for(const el of document.querySelectorAll('[data-copy]')){
    const text=dict[el.dataset.copy];
    if(text)el.textContent=text.replace('{count}',el.dataset.count).replace('{name}',()=>name);
  }
  const heading=document.querySelector('h1');
  if(heading){
    const title=document.querySelector('[data-template]')?dict.public_template.replace('{name}',()=>name):heading.innerText;
    document.title=title+' · Muty Design';
    const description=document.querySelector('header p');
    if(description)document.querySelector('meta[name=description]').content=description.textContent;
  }
  window.mutyShareText=dict;
})();
