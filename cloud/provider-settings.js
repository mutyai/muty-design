import {t} from './browser-i18n.js';
import {authorizeLocalConnection,discoverLocalTerminals,refreshLocalConnection,startLocalCodexLogin,selectBrowserModel,baseAddress,browserModelOptions,listProviderModels,modelSettings,mutyPlatformAvailable,protocols,providerKey,providerProfile,providers,
  providerSettings,removeProvider,requestModel,storeProvider} from './browser-models.js';

const glyphs={
  monitor:'<rect x="3" y="3" width="18" height="13" rx="2"/><path d="M8 21h8m-4-5v5"/>',
  download:'<path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/>',
  windows:'<path d="M3 5l8-1v8H3Zm10-1 8-1v9h-8ZM3 14h8v8l-8-1Zm10 0h8v10l-8-1Z" fill="currentColor" stroke="none"/>',
  apple:'<path d="M16.5 2c.2 2-1.4 4-3.3 4 .1-2 1.6-3.7 3.3-4ZM20 17c-.8 2-2.1 4-3.7 4-1.1 0-1.7-.7-3-.7s-2 .7-3 .7C7.5 21 4 15.8 4 11.8 4 8.4 6 6 8.8 6c1.4 0 2.6.8 3.5.8s2.4-.9 3.9-.8c1.7.1 3 .8 3.8 2-3.3 1.8-3 6.6 0 8Z" fill="currentColor" stroke="none"/>',
  check:'<path d="m5 12 4 4L19 6"/>',
  search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  refresh:'<path d="M20 4v6h-6M4 20v-6h6"/><path d="M5.2 8a7.5 7.5 0 0 1 12.5-3L20 8M4 16l2.3 3A7.5 7.5 0 0 0 19 16"/>',
  eye:'<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
};
function icon(name){return `<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${glyphs[name]}</svg>`;}
const darkInkBrands=new Set(['openai','anthropic','kimi','xai','openrouter','groq']);
const terminalGuides=[
  ['codex','Codex CLI','https://developers.openai.com/codex/cli#install-codex'],
  ['dsh','DeepSeek Harness','https://github.com/deepseek-ai/deepseek-harness#readme'],
  ['claude','Claude Code','https://code.claude.com/docs/en/setup'],
  ['gemini','Gemini CLI','https://geminicli.com/docs/get-started/installation/'],
  ['cursor','Cursor Agent','https://cursor.com/docs/cli/installation'],
  ['opencode','OpenCode','https://opencode.ai/docs/'],
  ['qwen','Qwen Code','https://github.com/QwenLM/qwen-code#readme'],
  ['copilot','GitHub Copilot CLI','https://docs.github.com/en/copilot/how-tos/set-up/install-copilot-cli'],
  ['droid','Droid','https://docs.factory.ai/cli/getting-started/quickstart'],
  ['pi','Pi','https://pi.dev/'],
  ['codebuddy','WorkBuddy Code','https://www.workbuddy.ai/docs/cli/README'],
];
function brandMark(id,name){
  const mark=document.createElement(id!=='localcodex'&&Object.hasOwn(providers,id)?'img':'span');
  mark.className='provider-brand';
  if(darkInkBrands.has(id))mark.classList.add('provider-brand-dark-ink');
  mark.setAttribute('aria-hidden','true');
  if(mark.tagName==='IMG'){
    mark.alt='';
    mark.src=new URL(id==='muty'?'./muty-logo.png':'./provider-logos/'+id+'.svg',import.meta.url).href;
  }else if(id==='localcodex')mark.innerHTML=icon('monitor');
  else mark.textContent=Array.from(name||'+')[0].toUpperCase();
  return mark;
}

async function recommendConnector(panel){
  const device=navigator.userAgentData;
  if(!device?.getHighEntropyValues||device.mobile)return;
  if(!['macOS','Windows'].includes(device.platform))return;
  let hints;
  try{
    hints=await device.getHighEntropyValues(['architecture','bitness','wow64']);
  }catch{
    return;
  }
  if(hints.bitness!=='64'||hints.wow64)return;
  const architecture=hints.architecture==='arm'?'arm64':hints.architecture==='x86'?'x64':null;
  if(!architecture)return;
  const options=panel.querySelector('.local-download-options');
  const match=Array.from(options.querySelectorAll('a')).find(link=>
    link.dataset.package===device.platform+'-'+architecture);
  if(!match)return;
  const recommended=panel.querySelector('.local-recommended');
  recommended.querySelector('a').href=match.href;
  recommended.querySelector('small').textContent=device.platform+' · '+match.querySelector('span').textContent;
  options.open=false;
  recommended.hidden=false;
}

export function mountProviderSettings(container,{focusModel=false,initialProvider,onSave,host=false}={}){
  const dialog=document.createElement('section');
  dialog.className='provider-settings';
  dialog.setAttribute('aria-labelledby','provider-settings-title');
  dialog.innerHTML=`
    <header class="provider-settings-header">
      <div><h2 id="provider-settings-title" data-label="model_providers"></h2><p data-label="connect_your_own_ai_models"></p></div>
    </header>
    <div class="provider-settings-layout">
      <aside aria-label="${t("model_providers")}">
        <div class="provider-nav-tools">
          <label class="provider-search">${icon('search')}<input type="search" data-provider-search data-placeholder="search_providers"></label>
          <button type="button" data-new data-tip="add_provider_2">${icon('plus')}</button>
        </div>
        <div data-provider-list></div>
        <select data-provider-select aria-label="${t("choose_a_provider")}"></select>
      </aside>
      <form autocomplete="off" novalidate>
        <div class="provider-settings-content">
          <section data-membership hidden></section>
          <section data-local hidden>
            <div class="local-heading"><span class="local-heading-icon">${icon('monitor')}</span><div><h3 data-label="local_ai_terminals_2"></h3><p data-label="muty_connector_uses_ai_command_line_tools_on"></p></div></div>
            <ol class="local-setup">
              <li class="local-install">
                <h4 aria-live="polite" data-label="download_and_start_the_connector"></h4>
                <p data-label="download_the_version_for_your_computer_then_install"></p>
              <div class="local-recommended" hidden><a download class="primary">${icon('download')}<span data-label="download_the_connector"></span></a><small></small></div>
              <details class="local-download-options" open>
                <summary data-label="view_all_versions"></summary>
                <div class="local-download-grid">${[['apple','macOS',[['Apple Silicon','macOS-arm64'],['Intel','macOS-x64']]],['windows','Windows',[['x64','Windows-x64'],['ARM64','Windows-arm64']]]].map(([os,name,versions])=>`<div class="local-download-card"><div class="local-os">${icon(os)}<strong>${name}</strong></div><div class="local-download-versions">${versions.map(([label,file])=>`<a download data-package="${file}" href="${new URL('./muty-connector-'+file+(os==='apple'?'.pkg':'.exe'),import.meta.url).href}"><span>${label}</span>${icon('download')}</a>`).join('')}</div></div>`).join('')}</div>
              </details>
              </li>
              <li class="local-detected">
                <div class="local-section-heading"><h4 data-label="choose_a_local_terminal"></h4><button type="button" data-detect data-label="detect_terminals"></button></div>
                <div data-local-terminals class="provider-local-terminals"></div>
                <details data-install-guide class="local-plugin-option" hidden>
                  <summary data-label="can_t_find_your_ai_tool"></summary>
                  <div class="local-terminal-guide">
                    <select data-install-choice aria-label="${t("choose_a_tool_to_install")}"></select>
                    <a data-install-link target="_blank" rel="noopener noreferrer" data-label="official_installation_guide"></a>
                    <p data-install-help></p>
                  </div>
                </details>
              </li>
              <li class="local-approval" hidden>
                <h4 data-label="connect_and_authorize"></h4>
                <p data-label="select_connect_below_then_approve_the_connection_on"></p>
              </li>
            </ol>
            <details class="local-plugin-option">
              <summary data-label="use_muty_design_in_codex_desktop"></summary>
              <p data-label="open_plugins_in_codex_and_install_muty_design"></p>
            </details>
          </section>
          <section aria-labelledby="provider-name">
            <div class="provider-settings-heading"><div class="brand-heading"><span data-brand></span><h3 id="provider-name"></h3></div></div>
            <div class="provider-field" data-custom-name><label for="provider-custom-name" data-label="provider_name"></label><input id="provider-custom-name" name="providerName" maxlength="80"></div>
            <div class="provider-field" data-protocol><label for="provider-protocol" data-label="api_protocol"></label><select id="provider-protocol" name="protocol"></select></div>
            <div class="provider-field"><div><label for="provider-key">API Key</label><p data-label="your_browser_connects_directly_to_this_address_the"></p></div>
              <div class="provider-key"><input id="provider-key" name="key" type="password" autocomplete="off" maxlength="1000" spellcheck="false" placeholder="API Key"><button type="button" data-reveal data-tip="show_api_key" aria-pressed="false">${icon('eye')}</button></div></div>
            <div class="provider-field"><div><label for="provider-base" data-label="api_base_url"></label><p data-host></p></div><input id="provider-base" name="base" type="url" maxlength="500" spellcheck="false"></div>
            <div class="provider-field"><label for="probe-model" data-label="connection_check"></label><div class="provider-inline"><select id="probe-model" name="probe"></select><button type="button" data-test data-label="test_connection"></button></div></div>
          </section>
          <section aria-labelledby="provider-models-title">
            <div class="provider-settings-heading">
              <h3 id="provider-models-title" data-label="model_list"></h3>
              <div class="provider-catalog-tools"><label class="provider-search">${icon('search')}<input type="search" data-model-search data-placeholder="search_models"></label>
                <button type="button" data-fetch data-tip="fetch_models">${icon('refresh')}<span data-label="fetch_models"></span></button>
                <button type="button" data-manual-toggle data-tip="add_model" aria-expanded="false">${icon('plus')}</button></div>
            </div>
            <div class="provider-settings-add" hidden>
              <input type="text" name="manual" maxlength="150" spellcheck="false" data-placeholder="enter_model_id">
              <button type="button" data-add-model data-label="add_model"></button>
            </div>
            <div class="provider-catalog-filters"><button type="button" data-all data-label="all"></button><button type="button" data-enabled data-label="enabled"></button></div>
            <div data-model-list></div>
            <button type="button" data-more data-label="show_more" hidden></button>
          </section>
        </div>
        <footer>
          <p data-status role="status"></p>
          <div class="provider-settings-actions">
            <button type="button" data-remove data-label="clear_settings"></button>
            <button class="primary" type="submit" data-label="save_settings"></button>
          </div>
        </footer>
      </form>
    </div>
    <dialog class="local-setup-modal" aria-labelledby="local-setup-modal-title" aria-describedby="local-setup-modal-description">
      <span class="local-heading-icon">${icon('download')}</span>
      <h3 id="local-setup-modal-title" data-label="start_muty_connector_first"></h3>
      <p id="local-setup-modal-description" data-label="download_and_install_muty_connector_if_needed_open"></p>
      <div class="local-modal-actions">
        <button type="button" data-local-modal-close data-label="close"></button>
        <button type="button" data-local-modal-retry data-label="i_opened_it_check_again"></button>
        <a class="primary" data-local-modal-download data-label="download_the_connector"></a>
      </div>
    </dialog>`;
  const el=(selector)=>dialog.querySelector(selector);
  for(const node of dialog.querySelectorAll('[data-label]'))node.textContent=t(node.dataset.label);
  if(!host)void recommendConnector(dialog);
  for(const node of dialog.querySelectorAll('[data-placeholder]')){
    node.placeholder=t(node.dataset.placeholder);
    node.setAttribute('aria-label',node.placeholder);
  }
  for(const node of dialog.querySelectorAll('[data-tip]')){
    node.title=t(node.dataset.tip);node.setAttribute('aria-label',node.title);
  }
  const form=el('form');
  const {providerName,base,key,protocol,manual}=form.elements;
  const status=el('[data-status]'),modelSearch=el('[data-model-search]'),modelList=el('[data-model-list]');
  const providerSearch=el('[data-provider-search]'),providerSelect=el('[data-provider-select]');
  const drafts=new Map();
  let selected,profile,limit,pending,enabledOnly=false;
  const probe=form.elements.probe;
  const setupModal=el('.local-setup-modal');
  const submit=el('[type=submit]');
  const lifetime=new AbortController();
  let discovered,preferredTerminal,autoDetection,setupTerminal,setupDeadline=0,loginDeadline=0;
  let connectorStatus='checking';
  const localToken=()=>providerKey(providerProfile('localcodex'));
  const canConnect=()=>connectorStatus==='online'&&Boolean(localToken()||discovered?.terminals.some(model=>model.id===preferredTerminal));
  function waitForSetup(terminal){
    setupTerminal=terminal;
    setupDeadline=Date.now()+180000;
  }
  function finishSetup(terminals){
    if(!setupDeadline)return;
    if(setupTerminal){
      if(!terminals.some(model=>model.id===setupTerminal))return;
      preferredTerminal=setupTerminal;
    }
    setupDeadline=0;
  }
  function syncSubmit(){
    submit.disabled=selected==='localcodex'&&(Boolean(pending)||!canConnect());
  }
  function markConnectorUnavailable(){
    connectorStatus='unavailable';
    discovered=undefined;
    renderLocalTerminals();
  }
  el('[data-local-modal-close]').onclick=()=>setupModal.close();
  el('[data-local-modal-retry]').onclick=()=>{setupModal.close();void localAction(true);};
  el('.local-install').onclick=event=>{if(event.target.closest('a[download]'))waitForSetup();};
  el('[data-local-modal-download]').onclick=event=>{
    waitForSetup();
    if(el('.local-recommended a').hasAttribute('href'))return;
    event.preventDefault();setupModal.close();
    const options=el('.local-download-options');options.open=true;options.querySelector('summary').focus();
  };
  function localError(error,{interactive=false,checking=true}={}){
    if(checking||error.code==='CONNECTOR_UNREACHABLE'||error.code==='CONNECTION_EXPIRED')markConnectorUnavailable();
    status.textContent=error.message;
    if(interactive&&error.code==='CONNECTOR_UNREACHABLE'){
      const link=el('[data-local-modal-download]');
      const href=el('.local-recommended a').getAttribute('href');
      link.href=href||'#';
      link.toggleAttribute('download',Boolean(href));
      setupModal.showModal();
    }else if(error.code==='CONNECTION_EXPIRED'){
      removeProvider('localcodex');
      preferredTerminal=undefined;
      el('[data-remove]').hidden=true;
      renderLocalTerminals();onSave?.(false);
    }
  }


  for(const [value,label] of Object.entries(protocols))protocol.add(new Option(label,value));
  function renderLocalTerminals(){
    const list=el('[data-local-terminals]');
    syncSubmit();
    list.replaceChildren();
    const stored=providerSettings().profiles.find(p=>p.id==='localcodex');
    const current=browserModelOptions().selected;
    const connected=Boolean(localToken());
    const detected=connectorStatus==='online';
    const models=detected?(connected?stored?.models:discovered?.terminals)||[]:[];
    const awaitingLogin=models.some(model=>model.id===preferredTerminal&&model.login==='required');
    if(selected==='localcodex'){
      submit.textContent=t(awaitingLogin?(loginDeadline?"check_again":"sign_in_to_codex"):connected?"refresh_terminals":"connect_local_terminals");
      el('[data-remove]').textContent=t("disconnect");
    }
    dialog.classList.toggle('local-connected',connected&&detected);
    el('.local-install h4').textContent=t(detected?"muty_connector_is_ready":connectorStatus==='checking'?"checking_muty_connector":discovered===null?"download_and_start_the_connector":"couldn_t_reach_muty_connector");
    const installHint=el('.local-install p');
    installHint.hidden=detected||connectorStatus==='checking';
    installHint.textContent=t(discovered===null?"download_the_version_for_your_computer_then_install":"if_installed_open_muty_connector_and_allow_local");
    if(!models.length){
      const hint=document.createElement('p');
      hint.textContent=t(detected?"no_supported_command_line_tools_detected_yet_choose":discovered===null?"download_and_install_the_latest_connector_then_return":connectorStatus==='checking'?"detecting_local_terminals":"start_the_connector_and_return_here_to_see");
      list.append(hint);
    }
    el('.local-approval').hidden=!models.length||connected;
    if(detected&&!el('.local-install').classList.contains('connector-ready'))el('.local-download-options').open=false;
    el('.local-recommended').parentElement.classList.toggle('connector-ready',detected);
    const guide=el('[data-install-guide]');
    const choice=el('[data-install-choice]');
    const missing=terminalGuides.filter(([id])=>!models.some(model=>model.id===id));
    guide.hidden=!detected||!missing.length;
    if(!guide.hidden){
      if(guide.dataset.options!==missing.map(item=>item[0]).join(',')){
        const previous=choice.value;
        choice.replaceChildren(...missing.map(([id,name])=>new Option(name,id)));
        if(missing.some(([id])=>id===previous))choice.value=previous;
        guide.dataset.options=missing.map(item=>item[0]).join(',');
        guide.open=!models.length;
      }
      const updateGuide=()=>{
        const [id,,url]=missing.find(item=>item[0]===choice.value);
        const link=el('[data-install-link]');
        link.href=url;
        link.onclick=()=>waitForSetup(id);
        el('[data-install-help]').textContent=t(id==='codex'&&(connected?stored?.codexStatus:discovered?.codexStatus)==='incompatible'
          ?"codex_was_found_update_it_to_connect":id==='dsh'?"already_have_deepseek_desktop_open_manage_dsh_command":"follow_the_guide_to_install_or_enable_the",{command:id==='cursor'?'cursor-agent':id});
      };
      choice.onchange=updateGuide;
      updateGuide();
    }
    for(const model of models){
      const button=document.createElement('button');
      button.type='button';button.className='provider-local-terminal';
      button.setAttribute('aria-pressed',String(model.id===(preferredTerminal||(connected&&current?.profile.id==='localcodex'?current.model.id:undefined))));
      const name=document.createElement('strong');
      name.textContent=model.name;
      const identity=document.createElement('span');identity.className='local-terminal-identity';identity.append(name);
      const login=document.createElement('small');
      login.textContent=t(model.login==='required'?"sign_in_required":model.login==='ready'?"signed_in":"detected");
      identity.append(login);
      const mark=document.createElement('span');mark.className='local-terminal-mark';mark.innerHTML=icon('monitor');
      const selectedMark=document.createElement('span');selectedMark.className='local-terminal-check';selectedMark.innerHTML=icon('check');
      button.title=model.version||model.name;button.append(mark,identity,selectedMark);
      button.onclick=()=>{
        preferredTerminal=model.id;
        if(connected&&model.enabled){selectBrowserModel(JSON.stringify(['localcodex',model.id]));onSave?.(true);}
        renderLocalTerminals();
        list.querySelectorAll('.provider-local-terminal')[models.indexOf(model)]?.focus();
      };
      list.append(button);
    }

  }
  function showHostedProvider(){
    const service=window.mutyMembership;
    return !!service && service.hostedAIEnabled!==false && (service.billingEnabled!==false || mutyPlatformAvailable());
  }
  function providerRows(){
    const query=providerSearch.value.trim().toLowerCase();
    const savedProfiles=providerSettings().profiles;
    const entries=new Map(['localcodex',...Object.keys(providers).filter(id=>id!=='localcodex')].map(id=>[id,providerProfile(id)]));
    for(const item of [...savedProfiles,...drafts.values()])entries.set(item.id,item);
    const list=el('[data-provider-list]');
    list.replaceChildren();providerSelect.replaceChildren();
    for(const item of entries.values()){
      if((host&&item.id==='localcodex')||(item.id==='muty'&&!showHostedProvider()))continue;
      const name=t(providers[item.id]?.name||item.name||"custom_provider");
      providerSelect.add(new Option(name,item.id));
      if(!name.toLowerCase().includes(query)&&item.id!==selected)continue;
      const button=document.createElement('button');
      button.type='button';button.append(brandMark(item.id,name),document.createTextNode(name));
      button.setAttribute('aria-pressed',String(item.id===selected));
      button.onclick=()=>choose(item.id);
      list.append(button);
    }
    providerSelect.value=selected;
  }
  function renderModels(){
    const query=modelSearch.value.trim().toLowerCase();
    el('[data-all]').setAttribute('aria-pressed',String(!enabledOnly));
    el('[data-enabled]').setAttribute('aria-pressed',String(enabledOnly));
    const previous=probe.value;
    probe.replaceChildren(...profile.models.map(item=>new Option(item.name,item.id)));
    if(!probe.length)probe.add(new Option(t("check_model_catalog"),''));
    probe.value=profile.models.some(item=>item.id===previous)?previous:probe.options[0].value;
    const matches=profile.models.filter(item=>(!enabledOnly||item.enabled)&&[item.name,item.id].some(value=>value.toLowerCase().includes(query)));
    modelList.replaceChildren();
    if(!matches.length){
      const empty=document.createElement('p');
      empty.textContent=t(query||enabledOnly?"no_matching_models":"fetch_the_provider_s_model_list_or_enter");
      modelList.append(empty);
    }
    for(const item of matches.slice(0,limit)){
      const row=document.createElement('div');
      row.className='provider-model-row';
      const name=document.createElement('div');
      const title=document.createElement('strong');
      const id=document.createElement('small');
      title.textContent=item.name;id.textContent=item.id;
      name.append(title);
      if(item.name!==item.id)name.append(id);
      const controls=document.createElement('div');
      controls.className='provider-model-controls';
      const capabilities=document.createElement('div');
      capabilities.className='provider-model-capabilities';
      const preset=providers[selected]?.models.find(([id])=>id===item.id);
      const tokenCount=item.contextLength||item.inputTokenLimit;
      for(const label of [
        (item.imageInput??preset?.[1])&&t("vision"),
        item.toolCalling&&t("tool_calling"),
        tokenCount&&t(item.contextLength?"context_count_tokens":"input_limit_count_tokens",
          {count:tokenCount.toLocaleString(document.documentElement.lang||undefined)}),
      ].filter(Boolean)){
        const badge=document.createElement('span');
        badge.textContent=label;
        capabilities.append(badge);
      }
      if(capabilities.childElementCount)name.append(capabilities);
      const toggle=document.createElement('label');
      const check=document.createElement('input');
      check.type='checkbox';check.checked=item.enabled;
      check.setAttribute('aria-label',t("enable_model")+' · '+item.id);
      toggle.append(check,document.createTextNode(t("enable_model")));
      check.onchange=()=>{
        item.enabled=check.checked;
        if(enabledOnly)renderModels();
      };
      controls.append(toggle);
      row.append(name,controls);modelList.append(row);
    }
    el('[data-more]').hidden=matches.length<=limit;
  }
  function addressHint(){
    let normalized,host='';
    try{normalized=baseAddress(base.value,protocol.value);host=new URL(normalized).host;}catch{}
    el('[data-host]').textContent=host?t("the_api_key_will_be_sent_to_host",{host}):t("enter_the_https_base_url_provided_by_the");
  }
  function rememberDraft(){
    if(!profile)return;
    Object.assign(profile,{base:base.value,protocol:protocol.value,key:key.value,
      name:providerName.value.trim()});
  }
  function choose(id){
    if((host&&(id==='localcodex'||id==='codex-session'))||(id==='muty'&&!showHostedProvider()))id='openai';
    if(selected===id)return;
    pending?.abort();
    autoDetection?.abort();
    rememberDraft();
    selected=id;
    const custom=!Object.hasOwn(providers,id);
    if(!drafts.has(id)){
      const stored=providerSettings().profiles.find(item=>item.id===id)||providerProfile(id);
      drafts.set(id,{...stored,key:providerKey(stored)});
    }
    profile=drafts.get(id);
    const local=id==='localcodex';
    el('[data-local]').hidden=!local;
    for(const section of dialog.querySelectorAll('.provider-settings-content > section:not([data-local]):not([data-membership])'))section.hidden=local||id==='muty';
    el('[data-membership]').hidden=id!=='muty';
    el('footer').hidden=id==='muty';
    if(id==='muty')void showMembership();
    if(local){connectorStatus='checking';renderLocalTerminals();}
    else syncSubmit();
    if(!local)submit.textContent=t("save_settings");
    el('[data-remove]').textContent=t(local?"disconnect":"clear_settings");
    providerName.value=profile.name;
    protocol.value=profile.protocol;
    base.value=profile.base;
    key.value=profile.key;
    key.type='password';el('[data-reveal]').setAttribute('aria-pressed','false');
    enabledOnly=false;probe.replaceChildren();
    el('.provider-settings-add').hidden=true;el('[data-manual-toggle]').setAttribute('aria-expanded','false');
    el('[data-brand]').replaceChildren(brandMark(id,profile.name));
    manual.value='';modelSearch.value='';status.textContent='';
    el('[data-custom-name]').hidden=el('[data-protocol]').hidden=!custom;
    el('#provider-name').textContent=t(providers[id]?.name||profile.name||"custom_provider");
    el('[data-remove]').hidden=!providerSettings().profiles.some(item=>item.id===id);
    limit=40;
    providerRows();addressHint();renderModels();
    if(local)void autoDetectTerminals();
  }
  async function showMembership(){
    const pane=el('[data-membership]'),service=window.mutyMembership;
    pane.innerHTML=`
      <div class="local-heading"><span class="local-heading-icon" data-muty-brand></span>
        <div><h3>Muty AI</h3><p data-copy="create_with_muty_ai"></p></div>
      </div>
      <dl class="muty-provider-models" hidden>
        <div><dt data-copy="copy_and_layout"></dt><dd data-copy="outlines_canvas_copy_and_layouts"></dd></div>
        <div><dt data-copy="ai_illustrations"></dt><dd data-copy="illustrations_on_demand"></dd></div>
      </dl>
      <div class="muty-provider-access">
        <div><strong data-access-title></strong><p data-access-detail></p></div>
        <div class="muty-provider-actions"><button class="primary" type="button" hidden></button><a></a></div>
      </div>
      <p class="muty-provider-feedback" role="status"></p>`;
    pane.querySelector('[data-muty-brand]').append(brandMark('muty','Muty AI'));
    for(const item of pane.querySelectorAll('[data-copy]'))item.textContent=t(item.dataset.copy);
    const link=pane.querySelector('a'),button=pane.querySelector('button'),note=pane.querySelector('[role=status]');
    link.href=service.url;if(host){link.target='_blank';link.rel='noopener';}link.textContent=t("upgrade");
    const title=pane.querySelector('[data-access-title]'),detail=pane.querySelector('[data-access-detail]');
    title.textContent=t("available_with_plus_and_pro");
    detail.textContent=t("upgrade_to_generate_outlines_layouts_and_illustrations_with");
    try{
      const member=service.signedIn()?await service.summary():null;
      if(!pane.contains(note)||!mutyPlatformAvailable(member))return;
      title.textContent=t("included_with_plan",{plan:member.plan==='pro'?'Pro':'Plus'});
      detail.textContent=t("select_muty_ai_in_the_workspace_to_get");
      pane.querySelector('dl').hidden=false;
      link.hidden=true;
      const choice=browserModelOptions().options.find(option=>option.profile.id==='muty');
      if(!choice)return;
      button.hidden=false;button.textContent=t("use_muty_ai");
      button.onclick=()=>{
        selectBrowserModel(choice.value);
        onSave?.(true);note.textContent=t("muty_ai_selected");
      };
    }catch(error){note.textContent=error.message;}
  }
  function configuration(requireKey=false){
    rememberDraft();
    const {key:secret,...current}=profile;
    current.base=baseAddress(current.base,current.protocol);
    if(!current.name)throw Error(t("enter_a_provider_name"));
    if(requireKey&&!secret.trim())throw Error(t("enter_an_api_key"));
    return {profile:current,secret:secret.trim()};
  }
  function save(){
    try{
      const {profile:current,secret}=configuration();
      storeProvider(current,secret);
      Object.assign(profile,current,{key:secret});
      el('[data-remove]').hidden=false;
      providerRows();
      status.textContent=t("model_settings_saved");
      if(initialProvider&&focusModel){
        const ready=browserModelOptions().options.find(option=>option.profile.id===current.id&&option.ready);
        if(ready)selectBrowserModel(ready.value);
        onSave?.(Boolean(ready));
      }else onSave?.(Boolean(modelSettings()));
    }catch(error){status.textContent=error.message;}
  }
  async function withProvider(operation){
    if(pending)return;
    const request=new AbortController();
    try{
      const {profile:current,secret}=configuration(true);
      pending=request;
      el('[data-fetch]').disabled=true;
      el('[data-test]').disabled=true;
      status.textContent=t(operation==='list'?"fetching_models":"testing_connection");
      const config={...current,key:secret};
      if(operation==='list'||!probe.value){
        const fetched=await listProviderModels(config,request.signal);
        if(request.signal.aborted)return;
        const merged=new Map(profile.models.map(item=>[item.id,item]));
        for(const incoming of fetched){
          const previous=merged.get(incoming.id);
          merged.set(incoming.id,{...previous,...incoming,enabled:previous?.enabled||false,
            imageInput:incoming.imageInput??previous?.imageInput});
        }
        profile.models=[...merged.values()];
        renderModels();
        status.textContent=t(!fetched.length?"the_provider_did_not_return_a_model_list"
          :operation==='list'?"fetched_count_models":"model_list_loaded_choose_a_model_and_run",{count:fetched.length});
      }else{
        await requestModel({...config,model:probe.value},'Reply with OK.',{json:false,signal:request.signal});
        if(!request.signal.aborted)status.textContent=t("connection_successful");
      }
    }catch(error){if(!request.signal.aborted)status.textContent=error.message;}
    finally{
      pending=null;
      el('[data-fetch]').disabled=false;
      el('[data-test]').disabled=false;
    }
  }
  function addModel(){
    const id=manual.value.trim();
    if(!id)return;
    const existing=profile.models.find(item=>item.id===id);
    if(existing)existing.enabled=true;
    else profile.models.unshift({id,name:id,enabled:true});
    manual.value='';modelSearch.value='';
    el('.provider-settings-add').hidden=true;el('[data-manual-toggle]').setAttribute('aria-expanded','false');
    renderModels();
    el('[data-manual-toggle]').focus();
  }

  providerSearch.oninput=providerRows;
  providerSelect.onchange=()=>choose(providerSelect.value);
  el('[data-new]').onclick=()=>{
    choose('custom-'+crypto.randomUUID());
    providerName.focus();
  };
  providerName.oninput=()=>{profile.name=providerName.value.trim();el('#provider-name').textContent=profile.name||t("custom_provider");providerRows();};
  base.oninput=protocol.onchange=()=>{
    pending?.abort();
    if(key.value){key.value='';status.textContent=t("the_api_address_or_protocol_changed_re_enter");}
    addressHint();
  };
  probe.onchange=key.oninput=()=>{pending?.abort();status.textContent='';};
  async function detectTerminals(signal){
    const result=await discoverLocalTerminals(signal);
    if(signal.aborted)return;
    const nextStatus=result?'online':'unavailable';
    if(connectorStatus===nextStatus&&JSON.stringify(discovered)===JSON.stringify(result))return;
    connectorStatus=nextStatus;
    discovered=result;
    const terminals=result?.terminals||[];
    if(!terminals.some(model=>model.id===preferredTerminal))preferredTerminal=terminals.length===1?terminals[0].id:undefined;
    if(result){
      status.textContent='';
      if(setupModal.open)setupModal.close();
    }
    if(result)finishSetup(terminals);
    renderLocalTerminals();
  }
  function updateLocalProfile(local,{complete=false}={}){
    connectorStatus='online';
    if(setupModal.open)setupModal.close();
    drafts.set('localcodex',{...local,key:providerKey(local)});
    profile=drafts.get('localcodex');
    providerRows();
    el('[data-remove]').hidden=false;
    const current=browserModelOptions().selected;
    const preferred=preferredTerminal?local.models.find(model=>model.id===preferredTerminal):
      local.models.find(model=>current?.profile.id===local.id&&model.id===current.model.id)||local.models[0];
    if(preferred)preferredTerminal=preferred.id;
    const ready=Boolean(preferred?.enabled);
    if(ready&&complete)selectBrowserModel(JSON.stringify([local.id,preferred.id]));
    if(ready)loginDeadline=0;
    renderLocalTerminals();
    status.textContent=t(ready?"connection_successful":preferred?.login==='required'?
      (loginDeadline?"finish_signing_in_to_codex_in_your_browser":"sign_in_to_codex_to_continue"):"choose_an_available_local_ai");
    if(ready&&complete)onSave?.(true);
  }
  async function autoDetectTerminals(){
    const connected=Boolean(localToken());
    if(selected!=='localcodex'||document.hidden||(pending&&!pending.signal.aborted)||(autoDetection&&!autoDetection.signal.aborted))return;
    const controller=new AbortController();
    autoDetection=controller;
    try{
      if(connected){
        const local=await refreshLocalConnection(controller.signal);
        if(!controller.signal.aborted){
          finishSetup(local.models);
          updateLocalProfile(local,{complete:Boolean(loginDeadline)});
        }
      }else await detectTerminals(controller.signal);
    }catch(error){
      if(!controller.signal.aborted)localError(error);
    }finally{
      if(autoDetection===controller)autoDetection=null;
    }
  }
  async function localAction(detectOnly=false){
    if(pending||(!detectOnly&&!canConnect()))return;
    autoDetection?.abort();
    const controller=new AbortController();
    pending=controller;
    submit.disabled=el('[data-detect]').disabled=true;
    status.textContent=t("detecting_local_terminals");
    try{
      if(detectOnly&&localToken()){
        const local=await refreshLocalConnection(controller.signal);
        if(!controller.signal.aborted){finishSetup(local.models);updateLocalProfile(local,{complete:Boolean(loginDeadline)});}
        return;
      }
      if(detectOnly){
        await detectTerminals(controller.signal);
        if(controller.signal.aborted)return;
        status.textContent='';
        return;
      }
      const stored=providerSettings().profiles.find(item=>item.id==='localcodex');
      const needsLogin=localToken()&&stored?.models.some(model=>model.id===preferredTerminal&&model.login==='required');
      if(!detectOnly&&needsLogin&&!loginDeadline){
        const {started}=await startLocalCodexLogin(controller.signal);
        if(controller.signal.aborted)return;
        loginDeadline=Date.now()+300000;
        if(started)status.textContent=t("finish_signing_in_to_codex_in_your_browser");
        else{
          const local=await refreshLocalConnection(controller.signal);
          if(!controller.signal.aborted)updateLocalProfile(local,{complete:true});
        }
        renderLocalTerminals();
        return;
      }
      const local=await authorizeLocalConnection(controller.signal,()=>{
        status.textContent=t("approve_the_connection_in_the_local_window");
      });
      if(controller.signal.aborted)return;
      updateLocalProfile(local,{complete:!detectOnly||Boolean(loginDeadline)});
    }catch(error){
      if(!controller.signal.aborted)localError(error,{interactive:true,checking:detectOnly});
    }finally{
      if(pending===controller)pending=null;
      el('[data-detect]').disabled=false;
      syncSubmit();
    }
  }
  el('[data-detect]').onclick=()=>void localAction(true);
  form.onsubmit=event=>{
    event.preventDefault();
    if(selected==='muty')return;
    if(selected==='localcodex')void localAction();
    else save();
  };
  el('[data-remove]').onclick=()=>{
    pending?.abort();
    removeProvider(selected);
    if(selected==='localcodex'){discovered=undefined;preferredTerminal=undefined;loginDeadline=0;setupDeadline=0;}
    const resetId=Object.hasOwn(providers,selected)?selected:'openai';
    drafts.delete(selected);selected=null;profile=null;
    choose(resetId);
    status.textContent=t("model_settings_cleared");
  };
  el('[data-fetch]').onclick=()=>void withProvider('list');
  el('[data-test]').onclick=()=>void withProvider('test');
  el('[data-reveal]').onclick=()=>{
    key.type=key.type==='password'?'text':'password';
    el('[data-reveal]').setAttribute('aria-pressed',String(key.type==='text'));
  };
  el('[data-manual-toggle]').onclick=()=>{
    const box=el('.provider-settings-add');
    box.hidden=!box.hidden;
    el('[data-manual-toggle]').setAttribute('aria-expanded',String(!box.hidden));
    if(!box.hidden)manual.focus();
  };
  for(const [selector,enabled] of [['[data-all]',false],['[data-enabled]',true]]){
    el(selector).onclick=()=>{enabledOnly=enabled;limit=40;renderModels();};
  }
  el('[data-add-model]').onclick=addModel;
  manual.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();addModel();}};
  modelSearch.oninput=()=>{limit=40;renderModels();};
  el('[data-more]').onclick=()=>{limit+=40;renderModels();};

  const activeModel=browserModelOptions().selected;
  const openLocal=!host&&(new URLSearchParams(location.search).get('connect')==='local'||(focusModel&&!activeModel?.ready));
  choose(initialProvider||(openLocal?'localcodex':activeModel?.profile.id||'openai'));
  container.append(dialog);
  if(!host)window.addEventListener('focus',autoDetectTerminals,{signal:lifetime.signal});
  if(!host)document.addEventListener('visibilitychange',autoDetectTerminals,{signal:lifetime.signal});
  const timer=setInterval(()=>{
    if(loginDeadline&&Date.now()>=loginDeadline){
      loginDeadline=0;
      if(selected==='localcodex'){
        renderLocalTerminals();
        status.textContent=t("sign_in_to_codex_to_continue");
      }
    }
    if(setupDeadline&&Date.now()>=setupDeadline)setupDeadline=0;
    if(loginDeadline||setupDeadline)void autoDetectTerminals();
  },3500);
  if(focusModel)(selected==='localcodex'?(submit.disabled?el('[data-detect]'):submit):key).focus();
  return ()=>{clearInterval(timer);lifetime.abort();autoDetection?.abort();pending?.abort();dialog.remove();};
}
