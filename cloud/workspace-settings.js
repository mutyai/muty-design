import {t} from './browser-i18n.js';

export const outlinePreference={
  enabled(){try{return localStorage.getItem('muty-design.auto-outline')==='true';}catch{return false;}},
  set(value){localStorage.setItem('muty-design.auto-outline',String(value));},
};
const outlinePreferenceLabel='skip_outline_review_and_go_straight_to_canvas';
const modes={light:'light',dark:'dark',auto:'auto'};
const accents={
  rose:'rose',coral:'coral',amber:'amber',olive:'olive',
  teal:'teal',sky:'sky',ocean:'ocean',indigo:'indigo',plum:'plum',graphite:'graphite',
  slate:'slate',navy:'navy',pine:'pine',burgundy:'burgundy',
};
const icons={
  creation:'<path d="M4 5h16M4 12h16M4 19h16"/><circle cx="9" cy="5" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="8" cy="19" r="2"/>',
  providers:'<rect x="5" y="5" width="14" height="14" rx="3"/><path d="M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3m-10-3h2"/>',
  general:'<circle cx="12" cy="8" r="3.5"/><path d="M5 21v-1a7 7 0 0 1 14 0v1"/>',
};
const themeKey='muty-design.appearance';
const systemTheme=matchMedia('(prefers-color-scheme: dark)');

function appearance(){
  try{
    const value=JSON.parse(localStorage.getItem(themeKey));
    if(Object.hasOwn(modes,value?.mode)){
      const accent=value.accent==='jade'?'teal':value.accent;
      return {mode:value.mode,accent:Object.hasOwn(accents,accent)?accent:'rose'};
    }
  }catch{}
  return {mode:'light',accent:'rose'};
}

export function applyWorkspaceAppearance(value=appearance()){
  const root=document.documentElement;
  root.dataset.workspaceTheme=value.mode;
  root.dataset.workspaceResolvedTheme=value.mode==='auto'?(systemTheme.matches?'dark':'light'):value.mode;
  root.dataset.workspaceAccent=value.accent;
}

systemTheme.addEventListener('change',()=>{
  if(document.documentElement.dataset.workspaceTheme==='auto')applyWorkspaceAppearance();
});
window.addEventListener('storage',event=>{
  if(event.key===themeKey)applyWorkspaceAppearance();
});

export function openWorkspaceSettings({host,account,connection,languageButton,bindLanguage,focusModel=false,initialProvider,section='general',onSection,onReady}){
  if(document.querySelector('.workspace-settings-page'))return false;
  const app=document.querySelector('#app');
  const trigger=document.activeElement;
  const page=document.createElement('main');
  page.className='workspace-settings-page';
  page.innerHTML='<aside><button type="button" data-settings-back></button><h1></h1><nav class="workspace-nav"></nav></aside><div class="settings-body"><header><h2></h2></header><div class="settings-pane"></div></div>';
  const find=selector=>page.querySelector(selector);
  const pane=find('.settings-pane');
  const nav=find('nav');
  const tabs={general:'general',providers:'model_providers',creation:'creation_preferences'};
  const requestedSection=['account','appearance'].includes(section)?'general':section;
  let selected=focusModel?'providers':Object.hasOwn(tabs,requestedSection)?requestedSection:'general';
  const providerPane=document.createElement('div');
  let disposeProviders,closed=false,saved=false,renderId=0;
  let resolve;
  const result=new Promise(done=>{resolve=done;});

  function close(){
    if(closed)return;
    closed=true;
    disposeProviders?.();
    page.remove();
    app.inert=false;
    const fallback=[...app.querySelectorAll('[data-remote-account],[data-workspace-settings]')].find(button=>button.getClientRects().length);
    (trigger?.isConnected?trigger:fallback)?.focus({preventScroll:true});
    resolve(saved);
  }

  function appendAppearance(){
    pane.insertAdjacentHTML('beforeend','<div class="settings-card"><h3 data-theme-title></h3><div class="settings-theme-grid"></div></div><div class="settings-card settings-palette"><div><h3 data-accent-title></h3><div class="settings-swatches"></div></div><div class="settings-accent-preview" aria-hidden="true"><span></span><div><i></i><i></i><b></b></div></div></div>');
    find('[data-theme-title]').textContent=t("theme");
    find('[data-accent-title]').textContent=t("accent_color");
    const value=appearance();
    for(const [field,choices,selector] of [['mode',modes,'.settings-theme-grid'],['accent',accents,'.settings-swatches']]){
      const group=find(selector);
      group.setAttribute('role','group');
      group.setAttribute('aria-label',find(field==='mode'?'[data-theme-title]':'[data-accent-title]').textContent);
      for(const [id,label] of Object.entries(choices)){
        const button=document.createElement('button');
        button.type='button';
        button.dataset[field]=id;
        button.setAttribute('aria-pressed',String(value[field]===id));
        const preview=document.createElement('span');
        preview.setAttribute('aria-hidden','true');
        button.append(preview,document.createTextNode(t(label)));
        button.onclick=()=>{
          value[field]=id;
          try{localStorage.setItem(themeKey,JSON.stringify(value));}catch{}
          applyWorkspaceAppearance(value);
          for(const item of group.children)item.setAttribute('aria-pressed',String(item===button));
        };
        group.append(button);
      }
    }
  }

  function showGeneral(){
    const user=account?.user();
    const email=user?.email||connection?.email;
    const name=user?.user_metadata?.display_name||user?.user_metadata?.full_name||'';
    pane.innerHTML='<div class="settings-card settings-account"></div><div class="settings-card settings-general-language"><div class="settings-row"><strong></strong></div></div>';
    const languageRow=find('.settings-general-language .settings-row');
    languageRow.querySelector('strong').textContent=t("interface_language");
    languageRow.insertAdjacentHTML('beforeend',languageButton());
    bindLanguage(find('.studio-language'),()=>{
      disposeProviders?.();
      disposeProviders=null;
      void render();
      find('.studio-language')?.focus();
    });
    appendAppearance();
    const card=find('.settings-account');
    if(!email){
      if(!account){card.textContent=t("this_workspace_uses_codex_for_ai_tasks");return;}
      const login=document.createElement('button');
      login.type='button';
      login.textContent=t("account.sign_in");
      login.onclick=async()=>{if(await account.require('account')&&!closed&&selected==='general')showGeneral();};
      card.append(login);
      return;
    }
    card.innerHTML='<h3 class="settings-profile-title"></h3><div class="settings-identity"><span aria-hidden="true"></span><div><strong></strong><p></p></div></div>';
    find('.settings-profile-title').textContent=t("profile");
    const identity=find('.settings-identity');
    identity.querySelector('span').textContent=Array.from(name.trim()||email)[0].toUpperCase();
    identity.querySelector('strong').textContent=name||t("account");
    identity.querySelector('p').textContent=email;
    if(!account?.updateDisplayName)return;
    card.insertAdjacentHTML('beforeend','<form><label for="settings-display-name"></label><div><input id="settings-display-name" required maxlength="80" autocomplete="name"><button type="submit"></button></div></form><p role="status"></p>');
    find('form label').textContent=t("display_name");
    const input=find('form input');
    input.value=name;
    const save=find('form button');
    save.textContent=t("account.save_profile");
    const status=card.querySelector('[role=status]');
    find('form').onsubmit=async event=>{
      event.preventDefault();
      const next=input.value.trim();
      if(!next)return input.focus();
      save.disabled=true;
      try{
        await account.updateDisplayName(next);
        if(!closed&&selected==='general'&&card.isConnected){
          identity.querySelector('strong').textContent=next;
          identity.querySelector('span').textContent=Array.from(next)[0].toUpperCase();
          status.textContent=t("account.profile_saved");
        }
      }
      catch(error){status.textContent=error.message;}
      finally{save.disabled=false;}
    };
  }

  async function render(){
    const id=++renderId;
    pane.replaceChildren();
    page.setAttribute('aria-label',t("settings"));
    find('h1').textContent=t("settings");
    find('h2').textContent=t(tabs[selected]);
    const back=find('[data-settings-back]');
    back.textContent='←  '+t("back_to_workspace");
    back.onclick=close;
    nav.setAttribute('aria-label',t("settings"));
    nav.replaceChildren();
    for(const [key,label] of Object.entries(tabs)){
      const button=document.createElement('button');
      button.type='button';
      button.innerHTML='<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">'+icons[key]+'</svg>';
      button.append(document.createTextNode(t(label)));
      if(key===selected){button.classList.add('active');button.setAttribute('aria-current','page');}
      button.onclick=()=>{if(selected!==key){selected=key;onSection?.(key);void render();nav.querySelector('[aria-current]')?.focus();}};
      nav.append(button);
    }
    if(selected==='creation'){
      pane.innerHTML='<div class="settings-card"><label><input type="checkbox"> <span></span></label></div>';
      find('.settings-card span').textContent=t(outlinePreferenceLabel);
      const checkbox=find('.settings-card input');
      checkbox.checked=outlinePreference.enabled();
      checkbox.onchange=()=>{try{outlinePreference.set(checkbox.checked);}catch{checkbox.checked=outlinePreference.enabled();}};
    }
    if(selected==='general')showGeneral();
    if(selected==='providers'){
      pane.append(providerPane);
      if(disposeProviders)return;
      try{
        const {mountProviderSettings}=await import('./provider-settings.js');
        if(closed||id!==renderId)return;
        disposeProviders=mountProviderSettings(providerPane,{focusModel,initialProvider,host,onSave:ready=>{
          saved=true;
          if(focusModel&&ready)close();
        }});
      }catch(error){
        if(!closed&&id===renderId)pane.textContent=error.message;
      }
    }
  }

  app.inert=true;
  document.body.append(page);
  page.addEventListener('keydown',event=>{if(event.key==='Escape'&&!event.defaultPrevented)close();});
  onReady?.(close);
  onSection?.(selected);
  void render();
  find('[data-settings-back]').focus();
  return result;
}
