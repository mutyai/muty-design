// Translate stable English message IDs. Use named placeholders for dynamic values.
const studioLanguageKey = 'muty-design.language';
const studioLanguageEvent = 'muty-design:language';
const simplifiedChineseLanguageName = () => studioMessages['zh-CN']?.simplified_chinese_language ?? 'Simplified Chinese';
const studioLanguages = {en:'English', get 'zh-CN'(){return simplifiedChineseLanguageName();}, fr:'Français', de:'Deutsch', es:'Español', get ja(){return studioMessages.ja?.japanese_language ?? 'Japanese';}};

function studioLanguage() {
  const language=globalThis.document?.documentElement?.lang;
  return Object.hasOwn(studioLanguages,language)?language:'en';
}

function setStudioLanguage(language, {remember = true} = {}) {
  if (!Object.hasOwn(studioLanguages,language)) return;
  document.documentElement.lang = language;
  if (remember) {
    try { localStorage.setItem(studioLanguageKey, language); } catch {}
  }
  document.dispatchEvent(new Event(studioLanguageEvent));
}

try {
  const preferred = localStorage.getItem(studioLanguageKey);
  if (Object.hasOwn(studioLanguages,preferred)) document.documentElement.lang=preferred;
} catch {}

function applyStudioHostLocale(locale) {
  if (typeof locale!=='string') return;
  try {
    if (Object.hasOwn(studioLanguages,localStorage.getItem(studioLanguageKey))) return;
  } catch {}
  const base=locale.toLowerCase().split(/[-_]/)[0];
  setStudioLanguage(base==='zh'?'zh-CN':base,{remember:false});
}

// Older saved jobs and API responses can contain display copy instead of an ID.
const studioLegacyIds = new Map();
for (const [id, text] of Object.entries(studioMessages['zh-CN'] ?? {})) {
  if (!id.startsWith('account.')) studioLegacyIds.set(text,id);
}
for (const [id, text] of Object.entries(studioMessages.en)) {
  if (id.startsWith('account.')) studioLegacyIds.set(text,id);
}
function studioText(message, values = {}) {
  if (typeof message !== 'string') return message;
  const language=studioLanguage();
  const dictionary=studioMessages[language];
  const id=Object.hasOwn(studioMessages.en,message)||Object.hasOwn(studioMessages['zh-CN']??{},message)
    ? message : studioLegacyIds.get(message);
  const translated=dictionary?.[id]??studioMessages.en[id]??studioMessages['zh-CN']?.[id]??message;
  return translated.replace(/\{([a-zA-Z][\w]*)\}/g, (placeholder, key) =>
    Object.hasOwn(values, key) ? String(values[key]) : placeholder);
}

// Use inside HTML templates, including attribute values. Interpolated names stay literal.
function studioHtml(message, values) {
  return studioText(message, values).replace(/[&<>"']/g, letter =>
    ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[letter]);
}

function studioLanguageButton({fullLabel=false}={}) {
  const current=studioLanguage();
  const label=studioHtml("interface_language");
  const globe='<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></svg>';
  const options=Object.entries(studioLanguages).map(([lang,name])=>`<button type="button" data-language="${lang}" lang="${lang}" aria-pressed="${lang===current}">${name}<span aria-hidden="true">✓</span></button>`).join('');
  return `<span class="studio-language-field"><button type="button" class="studio-language" aria-label="${label}" aria-expanded="false" aria-haspopup="true">${globe}${fullLabel?`<span lang="${current}">${studioLanguages[current]}</span>`:''}</button><span class="studio-language-menu" popover aria-label="${label}"><strong>${label}</strong>${options}</span></span>`;
}

function bindStudioLanguagePicker(button,onSelect) {
  const menu=button.nextElementSibling;
  button.onclick=()=>menu.togglePopover();
  menu.addEventListener('beforetoggle',event=>{
    const open=event.newState==='open';
    button.setAttribute('aria-expanded',String(open));
    if(!open)return;
    const box=button.getBoundingClientRect();
    const above=box.top,below=innerHeight-box.bottom;
    const openAbove=below<268&&above>below;
    menu.style.left=`${Math.max(8,Math.min(box.left,innerWidth-188))}px`;
    menu.style.top=openAbove?'auto':`${box.bottom+6}px`;
    menu.style.bottom=openAbove?`${innerHeight-box.top+6}px`:'auto';
    menu.style.maxHeight=`${Math.max(40,(openAbove?above:below)-14)}px`;
  });
  menu.addEventListener('toggle',event=>{
    if(event.newState==='open')menu.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
  });
  menu.onclick=event=>{
    const option=event.target.closest('[data-language]');
    if(!option)return;
    menu.hidePopover();
    button.focus();
    onSelect(option.dataset.language);
  };
}

// Both plugin cards render the same stages. Each backend reports its own current stage.
const studioCreationStages = ['organize_content', 'design_pages', 'complete'];

function studioCreationStagesMarkup(labels, stage) {
  return `<ol class="stages" aria-label="${studioHtml("creation_stages")}">${labels.map((label,index)=>
    `<li${index<stage?' class="done"':''}${index===stage?' aria-current="step"':''}>${index<stage?'✓ ':''}${studioHtml(label)}</li>`).join('')}</ol>`;
}

function studioCreationProgressMarkup({stage,running,completedPages,pageCount}){
  const index=['organize','design','complete'].indexOf(stage);
  if (index<0) return '';
  const stages=studioCreationStagesMarkup(studioCreationStages,index);
  if (!running) return stages;
  const measured=Number.isInteger(pageCount)&&pageCount>0&&Number.isInteger(completedPages)&&completedPages>=0&&completedPages<=pageCount;
  const progress=`<progress aria-label="${studioHtml("generating_pages")}"${measured?` value="${completedPages}" max="${pageCount}"`:''}></progress>`;
  return stages+progress+(measured?`<p class="status">${studioHtml("completed_page_count",{count:completedPages,total:pageCount})}</p>`:'');
}

// Progress payloads keep their phase codes across locales and older saved jobs.
const studioProgressLabels = {
  preparing: "preparing",
  reading: "reading_sources",
  filtering: "finding_relevant_sources",
  locating: "finding_relevant_sources",
  writing: "writing_copy",
  outline: "creating_the_outline",
  planning: "planning_pages",
  revising: "revising_outline",
  designing: "designing_pages",
  design: "designing_pages",
  layout: "laying_out_pages",
  measuring: "checking_layout",
  images: "image_generation",
  'awaiting-assets': "waiting_for_artwork",
  validating: "checking_and_saving",
  exporting: "preparing_the_finished_design",
  completed: "complete_2",
};

function studioProgressText(message, phase, values) {
  if (studioLanguage() !== 'zh-CN' && !Object.hasOwn(studioMessages.en, message) && !studioLegacyIds.has(message) && studioProgressLabels[phase]) {
    return studioText(studioProgressLabels[phase]);
  }
  if (message === "outline_design_page_progress" && values) {
    return studioText(message, {...values, detail:studioText(values.detail)});
  }
  return studioText(message, values);
}
