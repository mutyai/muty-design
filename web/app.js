function studioEntryFromTool(params) {
  const data=params?.structuredContent||params?.toolOutput||params;
  if(data?.entry) return data.entry;
  const url=data?.url||(params?.content||[]).find(c=>c.type==='text')?.text?.match(/http:\/\/(?:127\.0\.0\.1|localhost):[0-9]+\/[^\s]*/)?.[0];
  if(url) {
    try {const u=new URL(url);return {workId:u.searchParams.get('work')||undefined,taskId:u.searchParams.get('task')||undefined,step:u.searchParams.get('step')||'auto',newWork:u.searchParams.get('new')==='1'};}catch{}
  }
  const args=params?.arguments;
  if(args&&(args.workId||args.taskId||args.newWork||args.step)) return {...args,step:args.step||'auto'};
  return null;
}

function studioToolData(result) {
  if(result?.isError) throw Error(result.content?.find(c=>c.type==='text')?.text||studioText("studio_action_failed"));
  if(result?.structuredContent&&Object.hasOwn(result.structuredContent,'data')) return result.structuredContent.data;
  // Some hosts preserve text content but omit structuredContent.
  for(const item of result?.content||[]) if(item.type==='text') {try{return JSON.parse(item.text);}catch{}}
  throw Error(studioText("the_project_data_is_incomplete_reopen_the_project"));
}

const studioSessionMemory=new Map();
const studioSession={
 getItem(key){try{return window.sessionStorage.getItem(key)??studioSessionMemory.get(key)??null;}catch{return studioSessionMemory.get(key)??null;}},
 setItem(key,value){studioSessionMemory.set(key,String(value));try{window.sessionStorage.setItem(key,value);}catch{}},
 removeItem(key){studioSessionMemory.delete(key);try{window.sessionStorage.removeItem(key);}catch{}}
};
const root = document.querySelector("#app");
const state = {
  init: null,
  entryMode: "waiting",
  entryRequest: {step:"auto"},
  entryTask: null,
  progressPreviews: [],
  sidebarCollapsed: readSidebarPreference(),
  project: null,
  imports: [],
  stagingPromise: Promise.resolve(),
  step: 0,
  slide: 0,
  tab: "page",
  previews: [],
  designOptions: null,
  designCompare: false,
  savedDraft: null,
  localRedo: null,
  busy: false,
  picking: false,
  error: "",
  dirty: false,
};
const escape = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ],
  );
if(window.mutyRemote){
  window.mutyRemote.openSettings=openWorkspaceSettings;
  window.mutyRemote.notify=toast;
}
const cardHost = window.mutyStudioHost;
const isLocal = !cardHost && ["127.0.0.1", "localhost"].includes(location.hostname);
const hash = new URLSearchParams(location.hash.slice(1));
if (hash.get("token")) {
  studioSession.setItem("studio-token", hash.get("token"));
  history.replaceState(null, "", location.pathname+location.search);
}
let rpcId = 0;
const requests = new Map();
function rpc(method, params) {
  if (cardHost) return cardHost.rpc(method, params);
  return new Promise((resolve, reject) => {
    const id = ++rpcId;
    const timer = setTimeout(() => {
      requests.delete(id);
      reject(new Error(studioText("connection_timed_out_reopen_the_studio")));
    }, 140000);
    requests.set(id, { resolve, reject, timer });
    parent.postMessage({ jsonrpc: "2.0", id, method, params }, "*");
  });
}
window.addEventListener("message", (event) => {
  if (window.mutyRemote || cardHost || event.source !== parent || event.data?.jsonrpc !== "2.0") return;
  if (['ui/notifications/tool-input','ui/notifications/tool-result'].includes(event.data.method)) {
    const entry=studioEntryFromTool(event.data.params);
    if(entry) queueStudioEntry(entry);
    else if(event.data.params?.isError) queueStudioEntry({view:'error',error:event.data.params.content?.find(c=>c.type==='text')?.text||studioText("couldn_t_open_project_2")});
    return;
  }
  const entry = requests.get(event.data.id);
  if (entry) {
    clearTimeout(entry.timer);
    requests.delete(event.data.id);
    if (event.data.error)
      entry.reject(new Error(event.data.error.message || studioText("plugin_request_failed")));
    else entry.resolve(event.data.result);
  }
});
async function api(action,args={},prepared=false){
  const result=await studioRequest(action,args,prepared);
  if(['template_save','template_import','template_pptx_import','template_image_save','template_ai_save'].includes(action)){
    prepareSavedTemplate(result);
  }
  return result;
}
async function studioRequest(action, args = {}, prepared = false) {
  if (window.mutyRemote) return window.mutyRemote.action(action, args);
  if (isLocal) {
    const response = await fetch("/api", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${studioSession.getItem("studio-token") || ""}`,
      },
      body: JSON.stringify({ action, args }),
    });
    const result = await response.json();
    if(!response.ok){if(result.feature&&!prepared){await requestDependency(result.feature);return api(action,args,true);}throw new Error(result.error||studioText("request_failed"));}
    return result.data;
  }
  const result = await rpc("tools/call", {
    name: "studio_action",
    arguments: { action, args },
  });
  if(result?.isError&&result.structuredContent?.feature&&!prepared){await requestDependency(result.structuredContent.feature);return api(action,args,true);}
  if (result?.isError)
    throw new Error(
      result.content?.find((item) => item.type === "text")?.text || studioText("action_failed"),
    );
  return studioToolData(result);
}
let dependencyPrompt,dependencyPromptFeature;
function requestDependency(feature){
 if(dependencyPrompt)return dependencyPromptFeature===feature?dependencyPrompt:dependencyPrompt.then(()=>requestDependency(feature));
 dependencyPromptFeature=feature;
 dependencyPrompt=new Promise((resolve,reject)=>{
  const manual=feature==='chrome',d=document.createElement('dialog');d.className='dependency-dialog';
  const label=manual?studioText("chrome_is_required_for_xiaohongshu_uploads"):feature==='python'?studioText("set_up_document_reading"):studioText("set_up_preview_and_export");
  d.innerHTML=`<header><h2>${label}</h2></header><p>${manual?studioText("install_google_chrome_and_try_again_you_can"):feature==='python'?studioText("muty_design_reuses_existing_components_when_available_and"):studioText("muty_design_reuses_your_browser_when_possible_a")}</p><div data-preparation-status role="status" hidden><span></span><progress></progress><small></small></div><p data-error role="alert"></p><footer><button data-cancel>${studioHtml("not_now")}</button><button class="primary" data-start>${manual?studioText("open_download_page"):studioText("set_up")}</button></footer>`;
  document.body.append(d);let id,finished=false,pollTimer;const cancel=d.querySelector('[data-cancel]'),start=d.querySelector('[data-start]'),status=d.querySelector('[data-preparation-status]');
  const finish=(error)=>{if(finished)return;finished=true;clearTimeout(pollTimer);d.close();d.remove();error?reject(error):resolve();};
  const stop=()=>{if(id)void api('dependency_cancel',{preparationId:id},true).catch(()=>{});finish(Object.assign(Error(studioText("setup_canceled_your_input_was_kept")),{code:'DEPENDENCY_CANCELLED'}));};
  cancel.onclick=stop;d.oncancel=e=>{e.preventDefault();stop();};
  const poll=async()=>{try{const j=await api('dependency_status',{preparationId:id},true);if(finished)return;status.querySelector('span').textContent=studioText(j.message);const progress=status.querySelector('progress'),hint=status.querySelector('small'),p=j.progress||{};if(p.totalBytes){progress.max=p.totalBytes;progress.value=p.downloadedBytes||0;hint.textContent=((p.downloadedBytes||0)/1048576).toFixed(1)+' / '+(p.totalBytes/1048576).toFixed(1)+' MB';}else if(p.percent!==undefined){progress.max=100;progress.value=p.percent;hint.textContent=p.percent+'%';}else{progress.removeAttribute('value');hint.textContent=p.downloadedBytes?studioText("size_mb_downloaded",{size:((p.downloadedBytes||0)/1048576).toFixed(1)}):'';}
   if(j.status==='completed'){finish();return;}if(j.status==='failed'||j.status==='cancelled'){id=null;start.disabled=false;start.textContent=studioText("retry");cancel.textContent=studioText("close");d.querySelector('[data-error]').textContent=studioText(j.message);return;}pollTimer=setTimeout(poll,500);
  }catch(error){if(!finished){start.disabled=false;d.querySelector('[data-error]').textContent=studioText(error.message);}}};
  start.onclick=async()=>{start.disabled=true;try{if(manual){await api('dependency_chrome_open',{},true);start.disabled=false;start.textContent=studioText("installed_retry");start.onclick=()=>finish();return;}d.querySelector('[data-error]').textContent='';status.hidden=false;cancel.textContent=studioText("cancel_setup");const j=await api('dependency_start',{feature},true);id=j.id;if(finished){void api('dependency_cancel',{preparationId:id},true);return;}void poll();}catch(error){start.disabled=false;d.querySelector('[data-error]').textContent=studioText(error.message);}};d.showModal();
 }).finally(()=>{dependencyPrompt=null;});return dependencyPrompt;
}
function toast(text) {
  text = studioText(text);
  const el = document.querySelector("#toast");
  el.textContent = text;
  el.style.display = "block";
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (el.style.display = "none"), 4500);
}
async function perform(fn, {renderOnStart = true} = {}) {
  if (state.busy) return;
  state.busy = true;
  state.error = "";
  if (renderOnStart) render();
  try {
    await fn();
  } catch (error) {
    if(error.code==='AUTH_CANCELLED')return;
    state.errorDetail = error;
    state.error = studioErrorMessage(error, studioText("couldn_t_complete_this_action_try_again"));
  } finally {
    state.busy = false;
    render();
  }
}
function usesCanvasEditor() {
  return Boolean(state.init?.canvasSupport && typeof CanvasStudio !== 'undefined');
}
function setProject(project, step) {
  if(!project?.id||typeof project.name!=="string")throw Error(studioText("the_project_data_is_incomplete_reopen_the_project_2"));
  if(state.project?.id!==project.id){if(state.project)state.ideaRatio=null;void api('studio_remember',{workId:project.id}).catch(()=>{});state.outlineEditing=false;state.outlineRequest='';state.imports=(project.creation?.attachments||[]).filter(a=>!project.selectedSourceIds?.includes(a.id)).map(a=>({...a,contentHash:a.contentHash||a.source?.contentHash,id:a.id,stageId:a.id,status:'attached',args:{paths:[a.path]},error:''}));}
  if (state.designOptions && (state.project?.id !== project.id || JSON.stringify(state.project?.draft) !== JSON.stringify(project.draft))) state.designOptions = null;
  if (state.project?.id !== project.id) state.designCompare = false;
  state.project = project;
  state.savedDraft = project.draft && !usesCanvasEditor() ? structuredClone(project.draft) : null;
  state.localRedo = null;
  state.dirty = false;
  if (step !== undefined) state.step = step;
  if(state.step===1&&!project.draft&&!project.outline&&['failed','cancelled'].includes(project.job?.status))state.step=0;
}
let listRequestVersion=0;
async function refreshList({recent=false}={}) {
  const version=++listRequestVersion;
  const projects=await api(recent?"recent_works":"list");
  if(version!==listRequestVersion)return;
  state.projectsPartial=recent;
  state.init.projects=projects.filter(project=>project?.id&&typeof project.name==='string');
  document.querySelectorAll('.project-link[data-open]').forEach((link) => {
    const item = state.init.projects.find((project) => project.id === link.dataset.open);
    if (item) link.querySelector('strong').textContent = item.name;
  });
}
async function refreshPreviews(force = false) {
  if (!force && state.step === 2 && usesCanvasEditor()) return;
  if (!state.project?.draft || xhsRunning()) return;
  state.previews = (await api("preview", { id: state.project.id })).images;
  if (state.tab === "design") await loadDesignOptions();
}
async function loadDesignOptions() {
  if (usesCanvasEditor() || !state.init.designCatalog || state.designOptions || !state.project?.draft || state.project.draft.slides.every((slide) => slide.canvas)) return;
  state.designOptions = (await api("design_options", { id: state.project.id, draft: state.project.draft })).options;
}
function running() {
  return state.project?.job?.status === "running";
}
function disabled() {
  return state.busy || running() || xhsRunning() ? "disabled" : "";
}
function xhsRunning() {
  return ["rendering", "opening", "waiting_login", "uploading", "filling"].includes(state.project?.xhsPreparation?.status);
}
function deliveryActions(project) {
  const pptxSize = powerPointSize(project.draft.slides);
  const channels = [
    [studioText("xiaohongshu"), "https://creator.xiaohongshu.com/publish/publish"],
    [studioText("douyin"), "https://creator.douyin.com/creator-micro/content/upload"],
    ["Instagram", "https://www.instagram.com/"],
    ["LinkedIn", "https://www.linkedin.com/feed/"],
  ];
  return `<div class="delivery-export-options"><section class="panel delivery-panel" aria-labelledby="local-export-heading">
    <div class="delivery-section-copy">
      <h3 id="local-export-heading">${studioHtml("export_to_this_device")}</h3>
      <p>${studioHtml("save_numbered_images_and_the_caption_to_your")}</p>
      ${project.designAssets?.some(asset=>asset.animated)?`<p>${studioHtml("export.animated_and_static_formats")}</p>`:''}
    </div>
    ${window.mutyRemote?.account?.workspace.has(project.id)?`<button id="save-cloud-work" class="primary delivery-export-button" ${disabled()}>${studioHtml("save_to_my_projects")}</button>`:''}
    <button id="save" class="primary delivery-export-button" ${disabled()}>${studioHtml("export_images_and_copy")}</button>
    ${project.exportPath?`<button id="reveal" class="subtle delivery-reveal" ${disabled()}>${studioHtml("open_folder_2")}</button>`:''}
  </section>
  <section class="panel delivery-panel" aria-labelledby="pdf-export-heading">
    <div class="delivery-section-copy">
      <h3 id="pdf-export-heading">${studioHtml("export_as_pdf")}</h3>
      <p>${studioHtml("combine_all_pages_into_one_pdf_for_linkedin")}</p>
    </div>
    <button id="save-pdf" class="primary delivery-export-button" ${disabled()}>${studioHtml("export_pdf")}</button>
    ${project.pdfExportPath?`<button id="reveal-pdf" class="subtle delivery-reveal" ${disabled()}>${studioHtml("show_in_folder")}</button>`:''}
  </section>
  <section class="panel delivery-panel" aria-labelledby="pptx-export-heading">
    <div class="delivery-section-copy">
      <h3 id="pptx-export-heading">PowerPoint</h3>
      <p id="pptx-export-description">${studioHtml(pptxSize ? "export_as_pptx_in_page_order_and_at" : "powerpoint_export_requires_all_pages_to_share_a")}</p>
    </div>
    <button id="save-pptx" class="primary delivery-export-button" aria-describedby="pptx-export-description" ${pptxSize ? disabled() : 'disabled'}>${studioHtml("export_ppt")}</button>
    ${project.pptxExportPath?`<button id="reveal-pptx" class="subtle delivery-reveal" ${disabled()}>${studioHtml("show_in_folder")}</button>`:''}
  </section></div>
  <section class="panel delivery-channels" aria-labelledby="manual-publish-heading">
    <div class="delivery-section-copy">
      <h3 id="manual-publish-heading">${studioHtml("publish_manually")}</h3>
      <p>${studioHtml("open_a_platform_upload_your_images_or_pdf")}</p>
    </div>
    <div class="delivery-channel-links">${channels.map(([name,url])=>`<a href="${url}" target="_blank" rel="noopener noreferrer">${escape(name)} <span aria-hidden="true">↗</span></a>`).join('')}</div>
  </section>`;
}
function readSidebarPreference() {
  try { return localStorage.getItem('studio-sidebar-collapsed') === 'true'; } catch { return false; }
}
function sidebarIcon(name){
 if(name==='brand')return `<svg width="34" height="34" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><defs><linearGradient id="muty-ribbon-a" x1="7" y1="10" x2="29" y2="37" gradientUnits="userSpaceOnUse"><stop stop-color="#FF6D8B"/><stop offset="1" stop-color="#F51E50"/></linearGradient><linearGradient id="muty-ribbon-b" x1="26" y1="13" x2="41" y2="35" gradientUnits="userSpaceOnUse"><stop stop-color="#FF8FA7"/><stop offset="1" stop-color="#FF365F"/></linearGradient></defs><path d="M6 35V16.5C6 10.5 12.7 7.8 17 12.8L32 31.4L25 37L14 23.1V35C14 37.2 12.2 39 10 39S6 37.2 6 35Z" fill="url(#muty-ribbon-a)"/><path d="M23.5 20.8L30.7 12.4C35 7.5 42 10.4 42 16.5V35C42 37.2 40.2 39 38 39S34 37.2 34 35V23.1L28.7 29.7L23.5 23.3V20.8Z" fill="url(#muty-ribbon-b)"/><path d="M23.5 20.8L28.7 27.2L26.7 29.5L21.5 23Z" fill="#C71646" opacity=".2"/></svg>`;
 const paths={create:'<path d="m15 4 5 5M4 20l5-1L20 8a2.8 2.8 0 0 0-4-4L5 15l-1 5Z"/><path d="M14 20h6"/>',works:'<rect x="6" y="3" width="14" height="17" rx="3"/><path d="M6 7H4a1 1 0 0 0-1 1v12a2 2 0 0 0 2 2h11M10 8h6M10 12h6M10 16h3"/>',settings:'<circle cx="12" cy="12" r="3"/><path d="M10 3h4l.5 2.3 2 .9 2-.9 2 3.4-1.6 1.6.1 2.5 1.6 1.6-2 3.5-2.1-.9-2 .9-.5 2.1h-4l-.5-2.1-2-.9-2.1.9-2-3.5 1.6-1.6v-2.5L3.4 8.7l2-3.4 2 .9 2-.9z"/>',templates:'<rect x="3" y="3" width="7" height="18" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',collapse:'<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16m7-11-3 3 3 3"/>'};
 return `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
}
function codexIcon(kind){
 const path=kind==='cloud'?'M6 18a4.5 4.5 0 0 1-1-8.9A7 7 0 0 1 18.6 10 4 4 0 0 1 18 18Z':kind==='local'?'M3 4h18v12H3zM12 16v4M8 20h8':'M4 5h4a3 3 0 1 1 6 0h4a1 1 0 0 1 1 1v4a3 3 0 1 1 0 6v4a1 1 0 0 1-1 1h-4a3 3 0 1 0-6 0H4a1 1 0 0 1-1-1v-4a3 3 0 1 0 0-6V6a1 1 0 0 1 1-1Z';
 return `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${path}"/></svg>`;
}
function codexLauncher(){
 const label=studioHtml("codex_use");
 return `<button type="button" id="use-codex" aria-haspopup="dialog" aria-label="${label}" title="${label}">${codexIcon()}</button>`;
}
function showCodexChoice(){
 const lang=studioLanguage();
 const guide=lang==='en'?'/codex?lang=en':'/codex/'+lang;
 const dialog=document.createElement('dialog');
 dialog.className='codex-choice';
 dialog.setAttribute('aria-labelledby','codex-choice-heading');
 dialog.innerHTML=`<header><h2 id="codex-choice-heading">${studioHtml("codex_use")}</h2><button aria-label="${studioHtml("close")}">×</button></header>
 <p>${studioHtml("codex_choose")}</p>
 <div class="codex-options">${['cloud','local'].map(kind=>`<a data-choice="${kind}" href="${guide}#${kind}" target="_blank" rel="noopener">
 <strong>${codexIcon(kind)}${studioHtml('codex_'+kind)}</strong>
 <span>${studioHtml('codex_'+kind+'_note')}</span>
 <b>${studioHtml('codex_'+kind+'_cta')} ↗</b></a>`).join('')}</div>`;
 dialog.querySelector('button').onclick=()=>dialog.close();
 for(const link of dialog.querySelectorAll('a'))link.onclick=()=>{
   if(!dialog.open)return;
   window.mutyRemote?.account?.reportCodex?.(link.dataset.choice);
   dialog.close();
 };
 dialog.onclose=()=>dialog.remove();
 bindDialogBackdrop(dialog);
 document.body.append(dialog);
 dialog.showModal();
 window.mutyRemote?.account?.reportCodex?.('open');
}
function githubLink() {
  return `<a class="home-github-link" href="https://github.com/mutyai/muty-design" target="_blank" rel="noopener noreferrer" aria-label="GitHub" title="GitHub"><svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .75a11.25 11.25 0 0 0-3.56 21.92c.56.1.77-.24.77-.54v-2.1c-3.13.68-3.79-1.33-3.79-1.33-.51-1.3-1.25-1.64-1.25-1.64-1.02-.7.08-.68.08-.68 1.13.08 1.73 1.16 1.73 1.16 1 1.72 2.63 1.22 3.27.93.1-.73.4-1.23.71-1.51-2.5-.29-5.12-1.25-5.12-5.56 0-1.23.44-2.23 1.15-3.02-.12-.28-.5-1.43.1-2.98 0 0 .94-.3 3.1 1.15a10.8 10.8 0 0 1 5.64 0c2.15-1.45 3.1-1.15 3.1-1.15.6 1.55.22 2.7.1 2.98.72.79 1.15 1.79 1.15 3.02 0 4.32-2.63 5.27-5.14 5.55.4.35.76 1.03.76 2.09v3.42c0 .3.2.65.77.54A11.25 11.25 0 0 0 12 .75Z"/></svg></a>`;
}
function remoteAccountButton(id = 'remote-account') {
  const account=window.mutyRemote?.account;
  const email=window.mutyRemote?.connection?.email;
  if(!account&&!email)return '';
  const user=account?.user()||(email?{email}:null);
  const name=user?.user_metadata?.display_name||user?.user_metadata?.full_name||user?.email;
  const label=user?(name||studioText("account")):studioText("sign_in");
  return `<button id="${id}" data-remote-account class="sidebar-toggle remote-account" title="${escape(label)}" aria-label="${escape(label)}"><span aria-hidden="true">${user?escape((name||'M').trim().slice(0,1).toUpperCase()):'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="8" r="3.5"/><path d="M4.5 21v-1a7.5 7.5 0 0 1 15 0v1"/></svg>'}</span>${user&&window.mutyMembership?`<span class="remote-account-name">${escape(name||label)}</span>`:""}<small data-plan-badge hidden></small></button>`;
}
function listedWorks(projects=state.init.projects) {
  return projects.filter(project=>project.hasDraft||project.hasOutline);
}
function sidebarRecentProjects() {
  const works=listedWorks();
  return `<div class="sidebar-project-heading"><div class="sidebar-caption">${studioHtml("recent_projects")}</div></div>${works.length ? works.slice(0,6).map((item) => `<div class="project-row"><button class="project-link ${item.id === state.project?.id ? "active" : ""}" data-open="${item.id}"><strong>${escape(item.name)}</strong><span>${escape((item.updatedAt||" ").slice(0,10))}</span></button><details class="project-menu"><summary aria-label="${studioHtml("manage_project_name",{name:item.name})}" title="${studioHtml("project_actions")}">⋯</summary><div><button data-project-rename="${item.id}">${studioHtml("rename")}</button><button data-project-delete="${item.id}">${studioHtml("permanently_delete")}</button></div></details></div>`).join("") : state.homeProjectsPending ? "" : `<div class="hint" style="padding:0 9px">${studioHtml("your_first_project_will_appear_here")}</div>`}`;
}
function workspaceSettingsButton(){
  if(!window.mutyRemote)return studioLanguageButton({fullLabel:true});
  return `<button type="button" class="sidebar-toggle workspace-settings-button" data-workspace-settings aria-label="${studioHtml("settings")}" title="${studioHtml("settings")}">${sidebarIcon('settings')}</button>`;
}
let closeWorkspaceSettings, settingsReturnUrl, restoringView=false;
function writeWorkspaceUrl(view,tab,{replace=false}={}){
  const url=new URL(location.href);
  for(const key of ['view','tab','from','fromTab'])url.searchParams.delete(key);
  if(view==='settings'){
    if(state.workspace)url.searchParams.set('from',state.workspace);
    if(state.workspace==='templates'&&state.galleryTab)url.searchParams.set('fromTab',state.galleryTab);
  }else{
    for(const key of ['work','step','task','new','connect','signin'])url.searchParams.delete(key);
  }
  if(view&&view!=='create')url.searchParams.set('view',view);
  if(tab)url.searchParams.set('tab',tab);
  if(url.href!==location.href)history[replace?'replaceState':'pushState'](view==='settings'?(replace?history.state:{mutySettings:true}):null,'',url.href);
}
async function openWorkspaceSettings(options={}){
  if(closeWorkspaceSettings)return;
  const routed=window.mutyRemote.browserMode;
  const previous=new URL(location.href);
  const direct=previous.searchParams.get('view')==='settings';
  if(routed&&!direct)writeWorkspaceUrl('settings',options.focusModel?'providers':options.section||'general');
  const saved=await window.mutyRemote.showSettings({
    ...options,
    onReady:close=>{closeWorkspaceSettings=close;},
    onSection:tab=>{if(routed)writeWorkspaceUrl('settings',tab,{replace:true});},
    languageButton:()=>studioLanguageButton({fullLabel:true}),
    bindLanguage:(button,onChange)=>bindStudioLanguagePicker(button,async language=>{
      await changeWorkspaceLanguage(language);
      onChange();
    }),
  });
  closeWorkspaceSettings=null;
  if(routed&&!restoringView&&new URL(location.href).searchParams.get('view')==='settings'){
    if(!direct||history.state?.mutySettings){
      if(!direct)settingsReturnUrl=previous.href;
      history.back();
    }
    else{
      const url=new URL(location.href);
      const from=url.searchParams.get('from'),tab=url.searchParams.get('fromTab');
      for(const key of ['view','tab','from','fromTab'])url.searchParams.delete(key);
      if(from)url.searchParams.set('view',from);
      if(tab)url.searchParams.set('tab',tab);
      history.replaceState(null,'',url.href);
    }
  }
  await refreshCreationModel();
  inlineCanvas?.syncSelectionAppearance();
  return saved;
}
const aiSetupDraftKey='muty-design.ai-setup-draft';
let aiSetupChoice;
function chooseCreationAI(trigger){
  if(aiSetupChoice)return aiSetupChoice;
  const service=window.mutyMembership;
  const paid=['plus','ai'].includes(service?.current()?.plan);
  const hostedAI=service&&service.hostedAIEnabled!==false&&(service.billingEnabled!==false||paid);
  const dialog=document.createElement('dialog');
  dialog.className='ai-setup-dialog';
  dialog.setAttribute('aria-labelledby','ai-setup-title');
  dialog.innerHTML=`
    <header><h2 id="ai-setup-title">${studioHtml("connect_ai")}</h2>
      <button type="button" data-close aria-label="${studioHtml("close")}">×</button>
    </header>
    <div class="ai-setup-choices">
${window.mutyRemote?.sendToHost?`<button type="button" data-choice="codex-session" autofocus><strong>Codex</strong><span>${studioHtml("handled_by_the_current_codex_session")}</span></button>`:`<button type="button" data-choice="localcodex" autofocus><strong>${studioHtml("connect_local_ai")}</strong><span>${studioHtml("use_an_ai_command_line_tool_installed_on")}</span></button>`}
      <button type="button" data-choice="openai"><strong>${studioHtml("use_your_own_api_key")}</strong><span>${studioHtml("enter_an_api_key_from_a_provider_such")}</span></button>
      ${hostedAI?`<button type="button" data-choice="muty"><strong>Muty AI</strong><span>${studioHtml(paid?"use_the_ai_credits_included_in_your_membership":"generate_outlines_layouts_and_illustrations_with_a_plus")}</span>${paid?'':`<small>${studioHtml("view_plans")}</small>`}</button>`:''}
    </div>`;
  const result=new Promise(resolve=>{
    let choice='';
    dialog.querySelector('[data-close]').onclick=()=>dialog.close();
    for(const button of dialog.querySelectorAll('[data-choice]')){
      button.onclick=()=>{choice=button.dataset.choice;dialog.close();};
    }
    bindDialogBackdrop(dialog);
    dialog.addEventListener('close',()=>{dialog.remove();trigger?.focus?.({preventScroll:true});resolve(choice);},{once:true});
  });
  document.body.append(dialog);
  dialog.showModal();
  aiSetupChoice=result.then(async choice=>{
    if(!choice)return false;
    if(choice==='codex-session'){
      const models=await window.mutyRemote.browserModels();
      models.selectBrowserModel(JSON.stringify(['codex-session','current']));await refreshCreationModel();return true;
    }
    if(choice==='muty'){
      const models=await window.mutyRemote.browserModels();
      const option=models.options.find(item=>item.profile.id==='muty'&&item.ready);
      if(option){models.selectBrowserModel(option.value);await refreshCreationModel();return true;}
      try{
        sessionStorage.setItem(aiSetupDraftKey,JSON.stringify({idea:state.idea??document.querySelector('#creation-idea')?.value??'',ratio:ideaCanvasRatio(),pages:creationPageSelection()}));
      }catch{}
      if(window.mutyRemote?.sendToHost)await openWorkspaceSettings({focusModel:true,initialProvider:'muty'});
      else location.assign(service.url);
      return false;
    }
    const saved=await openWorkspaceSettings({focusModel:true,initialProvider:choice});
    return Boolean(saved&&(await window.mutyRemote.browserModels()).selected?.ready);
  }).finally(()=>{aiSetupChoice=null;});
  return aiSetupChoice;
}

async function refreshCreationModel(){
  const host=document.querySelector('#creation-model');
  if(!host)return;
  const {options,selected,selectBrowserModel}=await window.mutyRemote.browserModels();
  if(!host.isConnected)return;
  if(!options.some(option=>option.ready)){
    const button=document.createElement('button');
    button.type='button';
    button.textContent=studioText("connect_ai");
    button.onclick=()=>chooseCreationAI(button).catch(error=>toast(error.message));
    host.replaceChildren(button);
    return;
  }
  const select=document.createElement('select');
  select.setAttribute('aria-label',studioText("default_model"));
  const groups=new Map();
  for(const {model,profile,name,value,ready} of options){
    if(!groups.has(profile.id)){
      const group=document.createElement('optgroup');
      group.label=name;
      groups.set(profile.id,group);
      select.append(group);
    }
    const option=new Option(model.name,value);option.disabled=!ready;
    groups.get(profile.id).append(option);
  }
  if(!selected){
    const placeholder=new Option(studioText("choose_a_model"),'');
    placeholder.disabled=true;
    select.prepend(placeholder);
  }
  select.append(new Option(studioText("connect_another_ai"),'connect-ai'));
  select.value=selected?.value||'';
  select.title=selected?.model.name||studioText("choose_a_model");
  let lastValue=select.value;
  select.onchange=()=>{
    if(select.value==='connect-ai'){
      select.value=lastValue;
      void chooseCreationAI(select).catch(error=>toast(error.message));
      return;
    }
    selectBrowserModel(select.value);
    lastValue=select.value;
    select.title=select.selectedOptions[0].textContent;
  };
  host.replaceChildren(select);
}
function bindWorkspaceSettings(){
  for(const button of root.querySelectorAll('[data-workspace-settings]')){
    button.onclick=()=>openWorkspaceSettings().catch(error=>toast(error.message));
  }
}
function creationNav() {
  const main = `<button data-workspace="create" aria-label="${studioHtml("ai_creation")}" data-tooltip="${studioHtml("ai_creation")}" class="${!state.workspace?'active':''}">${sidebarIcon('create')}<span class="workspace-label">${studioHtml("ai_creation")}</span></button>`;
  if (!window.mutyRemote?.browserMode) return main;
  return `<div class="creation-split">${main}<button id="creation-mode-toggle" popovertarget="creation-modes" aria-label="${studioHtml("choose_creation_mode")}" title="${studioHtml("choose_creation_mode")}">⌄</button></div>
    <div id="creation-modes" popover>
      <button data-workspace="create">${sidebarIcon('create')}${studioHtml("ai_creation")}</button>
      <button data-workspace="templates">${sidebarIcon('templates')}${studioHtml("start_with_a_template")}</button>
      <button id="guest-new-design">${CanvasTools.icon('page')}${studioHtml("blank_canvas")}</button>
    </div>`;
}
function sidebar() {
  return `<aside class="sidebar"><div class="sidebar-heading"><button class="brand" data-workspace="create" aria-label="${studioHtml("muty_design_home")}" title="${studioHtml("back_to_create")}"><span class="brand-icon">${sidebarIcon('brand')}</span><span class="brand-name">Muty Design</span></button></div><div id="sidebar-sections" class="sidebar-sections"><nav class="workspace-nav">${creationNav()}<button data-workspace="works" aria-label="${studioHtml("my_projects")}" data-tooltip="${studioHtml("my_projects")}" class="${state.workspace==='works'?'active':''}">${sidebarIcon('works')}<span class="workspace-label">${studioHtml("my_projects")}</span></button><button data-workspace="templates" aria-label="${studioHtml("template_library")}" data-tooltip="${studioHtml("template_library")}" class="${state.workspace==='templates'?'active':''}">${sidebarIcon('templates')}<span class="workspace-label">${studioHtml("template_library")}</span></button></nav><div id="sidebar-recent">${sidebarRecentProjects()}</div></div><footer class="sidebar-footer">${remoteAccountButton()}${workspaceSettingsButton()}<button id="toggle-sidebar" class="sidebar-toggle" aria-controls="sidebar-sections" aria-expanded="${!state.sidebarCollapsed}" aria-label="${state.sidebarCollapsed ? studioText("expand_sidebar") : studioText("collapse_sidebar")}" title="${state.sidebarCollapsed ? studioText("expand_sidebar") : studioText("collapse_sidebar")}">${sidebarIcon('collapse')}</button></footer></aside>`;
}
function toggleSidebar() {
  state.sidebarCollapsed = !state.sidebarCollapsed;
  try { localStorage.setItem('studio-sidebar-collapsed', String(state.sidebarCollapsed)); } catch {}
  document.querySelector('.shell').classList.toggle('sidebar-collapsed', state.sidebarCollapsed);
  const button = document.querySelector('#toggle-sidebar'), label = state.sidebarCollapsed ? studioText("expand_sidebar") : studioText("collapse_sidebar");
  button.setAttribute('aria-expanded', String(!state.sidebarCollapsed)); button.setAttribute('aria-label', label); button.title = label; button.innerHTML = sidebarIcon('collapse');
}

function steps() {
  const labels = ["idea", "outline", "design_2", "export"];
  return `<nav class="stepper" aria-label="${studioHtml("creation_workflow")}">${labels.map((key, index) => {
    const label=studioHtml(key), current=state.step===index;
    const disabled=(!state.project&&index>0)||(index===1&&!state.project?.outline)||(index>=2&&!state.project?.draft)||(index===3&&running())||state.busy||collecting();
    return `${index?'<span class="step-divider" aria-hidden="true"></span>':''}<button class="step ${current?'current':''}" data-step="${index}" ${current?'aria-current="step"':''} ${disabled?'disabled':''} title="${label}"><b aria-hidden="true">${index+1}</b><span class="step-label">${label}</span></button>`;
  }).join("")}</nav>`;
}
function safeWebUrl(value) {
  try { const url = new URL(value); return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url.href : ""; } catch { return ""; }
}
function originLink(source) {
  const url = safeWebUrl(source.origin?.url);
  if (!url) return "";
  const status = { read: studioText("full_text_read"), partial: studioText("partial_content_review_needed"), pasted: studioText("pasted_text") }[source.origin.readStatus] || studioText("web_source");
  return `<div class="source-origin"><a href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(source.origin.site || new URL(url).hostname)} ↗</a><span class="read-state ${source.origin.readStatus === "partial" ? "partial" : ""}">${status}</span>${source.origin.publishedAt ? `<span>${escape(source.origin.publishedAt)}</span>` : ""}</div>`;
}
function collecting() { return state.picking || state.imports.some((item) => ["staging", "queued", "reading"].includes(item.status)); }
function activeSources() {
  const project=state.project;
  const selected=new Set(project?.selectedSourceIds);
  return (project?.sources||[]).filter(source=>!source.archived&&!source.imageEdit&&
    (!source.sourceRole||source.sourceRole==='input')&&
    (!window.mutyRemote||selected.has(source.id)));
}
// Legacy cloud uploads have random IDs. Compare bytes only for possible duplicates.
const attachmentHashes=new Map();
const checkingAttachments=new WeakSet();
const checkedAttachments=new WeakSet();
function pendingAttachmentNames(sources){
  const names=new Set(),seen=new Set();
  if(!window.mutyRemote?.attachmentHash||checkedAttachments.has(state.project))return names;
  const duplicates=new Set();
  for(const s of sources)if(s.images?.length){
    if(seen.has(s.title))duplicates.add(s.title);
    seen.add(s.title);
  }
  for(const s of sources)if(s.images?.length&&duplicates.has(s.title)&&!inputHash(s))names.add(s.title);
  return names;
}
function inputHash(source){return source.contentHash||attachmentHashes.get(source.id);}
async function checkLegacyAttachments(){
  const project=state.project;
  if(!project||!window.mutyRemote?.attachmentHash||checkingAttachments.has(project))return;
  checkingAttachments.add(project);
  const photos=activeSources().filter(s=>s.images?.length);
  const names=pendingAttachmentNames(photos);
  const pending=photos.filter(s=>!inputHash(s)&&names.has(s.title));
  if(!pending.length)return;
  async function check(){
    while(pending.length&&state.project===project){
      const source=pending.shift();
      try{attachmentHashes.set(source.id,await window.mutyRemote.attachmentHash(source.id));}
      catch{} // Keep distinct chips when equality cannot be established.
    }
  }
  await Promise.all([check(),check(),check()]);
  checkingAttachments.delete(project);
  if(state.project===project){checkedAttachments.add(project);refreshCreationAttachments();}
}
function materialGroups() {
  const groups = new Map();
  const sources=activeSources(),names=pendingAttachmentNames(sources);
  for (const source of sources) {
    const pending=!!source.images?.length&&names.has(source.title);
    const hash=inputHash(source);
    const key = pending ? 'checking:'+source.title : hash ? 'sha256:'+hash : source.origin?.url || source.origin?.path || source.id;
    if (!groups.has(key)) {
      const title = source.origin?.url ? source.origin.title || source.title.replace(/ · \u7b2c \d+ \u6bb5$/, "") : source.origin?.packageName || source.origin?.path?.split(/[\\/]/).pop() || source.title;
      groups.set(key, { key: encodeURIComponent(key), title, pending, sources: [], origin: source.origin || {} });
    }
    groups.get(key).sources.push(source);
  }
  return [...groups.values()];
}
function currentAnalysisPlan() {
  return state.project?.analysisPlan ?? analysisPlan(state.project?.sources || [], state.project?.selectedSourceIds || []);
}
function attachmentProcessingBanner(){const items=state.imports.filter(x=>x.currentBatch);if(!items.some(x=>['queued','reading'].includes(x.status)))return '';const done=items.filter(x=>x.status==='done').length,current=items.find(x=>x.status==='reading');return `<section class="generation-progress"><header><strong>${studioHtml("reading_attachments")}${current?' · '+escape(current.label):''}</strong><span>${studioHtml("done_total_files",{done,total:items.length})}</span></header><progress max="${items.length}" value="${done}" aria-label="${studioHtml("attachments_read")}"></progress><p>${studioHtml("the_outline_will_be_created_after_reading_existing")}</p></section>`;}
const dismissedJobErrors=new Set();
function savedOutlinePages(job=state.project?.job){
  return job?.type==='outline-render'&&job.execution==='browser'&&['failed','cancelled'].includes(job.status)
    ?job.progress?.completedPages||0:0;
}
function jobFailureBanner(){
  const job=state.project?.job;
  if(job?.status!=='failed'||dismissedJobErrors.has(job.id))return '';
  const retryReading=job.type!=='outline-render'&&(job.plan?.strategy==='batched'||currentAnalysisPlan().strategy==='batched');
  const message=job.error==='\u6444\u5f71\u6216\u63d2\u753b\u9875\u7f3a\u5c11\u914d\u56fe\u65b9\u6848'
    ?studioText("artwork_rules_conflicted_use_the_button_at_the"):studioText(job.error);
  const completed=savedOutlinePages(job);
  const savedProgress=completed?`<p>${studioHtml("complete_2")} ${studioHtml("done_total_pages",{done:completed,total:job.progress.totalPages})}</p>`:'';
  return `<div class="error-banner job-error-notice"><div><div role="alert">${escape(message)}</div>${savedProgress}${retryReading?`<button id="retry-generation" class="small">${studioHtml("retry_using_read_sources")}</button>`:''}</div><button id="dismiss-job-error" type="button" aria-label="${studioHtml("close")}" title="${studioHtml("close")}">×</button></div>`;
}
function jobBanner(){
 const job=state.project?.job;if(!running())return '';
 const p=job.progress?.phase==='waiting'?{phase:'planning',message:job.type==='outline-render'?'creating_canvas':'creating_the_outline'}:job.progress;
 const elapsed=Math.max(0,Math.floor((Date.now()-Date.parse(job.startedAt))/1000)),time=`${studioText("minutes_m_seconds_s",{minutes:Math.floor(elapsed/60),seconds:elapsed%60})}`,done=p?.completedPages||0,total=p?.totalPages;
 const progressBar=total&&done>0
  ?`<progress max="${total}" value="${done}" aria-label="${studioHtml("completed_design_pages")}"></progress>`
  :`<progress aria-label="${studioHtml("working_on_this_stage")}"></progress>`;
 const remote=window.mutyRemote;
 const externalJob=job.execution==='browser';
 const canResume=remote&&externalJob&&!remote.isJobActive(job.id);
 return `<section class="job-banner generation-progress" role="status"><header><strong>${escape(studioProgressText(p?.message,p?.phase,p?.messageValues)||studioText("preparing"))}</strong><span>${studioHtml("elapsed")} ${time}</span>${canResume?'<button id="resume-codex-job" class="small">'+studioHtml("resume_generation")+'</button>':''}<button id="cancel-job" class="small">${studioHtml("stop")}</button></header>${progressBar}${total?`<p>${studioHtml("complete_2")} ${studioHtml("done_total_pages",{done,total})}${p.cachedPages?` ${studioHtml("cached_reused",{cached:p.cachedPages})}`:''}</p><div class="generation-page-states">${(p.pageStates||[]).map((s,i)=>`<span class="${s.phase==='completed'?'done':''}">P${i+1} · ${s.phase==='completed'?studioText("done"):s.phase==='images'?studioText("image_generation"):s.phase==='photo-search'?studioText("finding_photos"):s.phase==='measuring'?studioText("checking_layout"):s.phase==='queued'?studioText("waiting"):studioText("designing")}</span>`).join('')}</div>`:`<p>${studioHtml("current_stage")}${escape(({reading:studioText("reading_sources"),filtering:studioText("finding_relevant_sources"),writing:studioText("writing_copy"),planning:studioText("planning_pages"),revising:studioText("revising_outline"),layout:studioText("laying_out_pages"),validating:studioText("checking_and_saving")})[p?.phase]||studioText("preparing_2"))} ${studioHtml("updates_automatically_stopping_keeps_the_original")}</p>`}</section>`;
}
function outlineLoadingScreen(){return `<section class="outline-loading"><span class="creation-kicker">${studioHtml("organizing_your_idea")}</span><h2>${studioHtml("good_content_starts_with_a_clear_outline")}</h2><p>${studioHtml("planning_the_title_copy_and_visuals_for_each")}</p><div class="skeleton-grid">${[1,2,3].map(i=>`<div><b>P${i}</b><i></i><i></i><i></i><i></i></div>`).join('')}</div></section>`;}
function ideaCanvasRatio() {
  return state.ideaRatio ?? state.project?.creation?.ratio ?? canvasRatio(state.project?.draft?.slides[0]?.canvas);
}
// Platform marks from Simple Icons 14.15.0.
const homeChannelMarks = {
 'xiaohongshu':['#e92047','<path d="M22.405 9.879c.002.016.01.02.07.019h.725a.797.797 0 0 0 .78-.972.794.794 0 0 0-.884-.618.795.795 0 0 0-.692.794c0 .101-.002.666.001.777zm-11.509 4.808c-.203.001-1.353.004-1.685.003a2.528 2.528 0 0 1-.766-.126.025.025 0 0 0-.03.014L7.7 16.127a.025.025 0 0 0 .01.032c.111.06.336.124.495.124.66.01 1.32.002 1.981 0 .01 0 .02-.006.023-.015l.712-1.545a.025.025 0 0 0-.024-.036zM.477 9.91c-.071 0-.076.002-.076.01a.834.834 0 0 0-.01.08c-.027.397-.038.495-.234 3.06-.012.24-.034.389-.135.607-.026.057-.033.042.003.112.046.092.681 1.523.787 1.74.008.015.011.02.017.02.008 0 .033-.026.047-.044.147-.187.268-.391.371-.606.306-.635.44-1.325.486-1.706.014-.11.021-.22.03-.33l.204-2.616.022-.293c.003-.029 0-.033-.03-.034zm7.203 3.757a1.427 1.427 0 0 1-.135-.607c-.004-.084-.031-.39-.235-3.06a.443.443 0 0 0-.01-.082c-.004-.011-.052-.008-.076-.008h-1.48c-.03.001-.034.005-.03.034l.021.293c.076.982.153 1.964.233 2.946.05.4.186 1.085.487 1.706.103.215.223.419.37.606.015.018.037.051.048.049.02-.003.742-1.642.804-1.765.036-.07.03-.055.003-.112zm3.861-.913h-.872a.126.126 0 0 1-.116-.178l1.178-2.625a.025.025 0 0 0-.023-.035l-1.318-.003a.148.148 0 0 1-.135-.21l.876-1.954a.025.025 0 0 0-.023-.035h-1.56c-.01 0-.02.006-.024.015l-.926 2.068c-.085.169-.314.634-.399.938a.534.534 0 0 0-.02.191.46.46 0 0 0 .23.378.981.981 0 0 0 .46.119h.59c.041 0-.688 1.482-.834 1.972a.53.53 0 0 0-.023.172.465.465 0 0 0 .23.398c.15.092.342.12.475.12l1.66-.001c.01 0 .02-.006.023-.015l.575-1.28a.025.025 0 0 0-.024-.035zm-6.93-4.937H3.1a.032.032 0 0 0-.034.033c0 1.048-.01 2.795-.01 6.829 0 .288-.269.262-.28.262h-.74c-.04.001-.044.004-.04.047.001.037.465 1.064.555 1.263.01.02.03.033.051.033.157.003.767.009.938-.014.153-.02.3-.06.438-.132.3-.156.49-.419.595-.765.052-.172.075-.353.075-.533.002-2.33 0-4.66-.007-6.991a.032.032 0 0 0-.032-.032zm11.784 6.896c0-.014-.01-.021-.024-.022h-1.465c-.048-.001-.049-.002-.05-.049v-4.66c0-.072-.005-.07.07-.07h.863c.08 0 .075.004.075-.074V8.393c0-.082.006-.076-.08-.076h-3.5c-.064 0-.075-.006-.075.073v1.445c0 .083-.006.077.08.077h.854c.075 0 .07-.004.07.07v4.624c0 .095.008.084-.085.084-.37 0-1.11-.002-1.304 0-.048.001-.06.03-.06.03l-.697 1.519s-.014.025-.008.036c.006.01.013.008.058.008 1.748.003 3.495.002 5.243.002.03-.001.034-.006.035-.033v-1.539zm4.177-3.43c0 .013-.007.023-.02.024-.346.006-.692.004-1.037.004-.014-.002-.022-.01-.022-.024-.005-.434-.007-.869-.01-1.303 0-.072-.006-.071.07-.07l.733-.003c.041 0 .081.002.12.015.093.025.16.107.165.204.006.431.002 1.153.001 1.153zm2.67.244a1.953 1.953 0 0 0-.883-.222h-.18c-.04-.001-.04-.003-.042-.04V10.21c0-.132-.007-.263-.025-.394a1.823 1.823 0 0 0-.153-.53 1.533 1.533 0 0 0-.677-.71 2.167 2.167 0 0 0-1-.258c-.153-.003-.567 0-.72 0-.07 0-.068.004-.068-.065V7.76c0-.031-.01-.041-.046-.039H17.93s-.016 0-.023.007c-.006.006-.008.012-.008.023v.546c-.008.036-.057.015-.082.022h-.95c-.022.002-.028.008-.03.032v1.481c0 .09-.004.082.082.082h.913c.082 0 .072.128.072.128V11.19s.003.117-.06.117h-1.482c-.068 0-.06.082-.06.082v1.445s-.01.068.064.068h1.457c.082 0 .076-.006.076.079v3.225c0 .088-.007.081.082.081h1.43c.09 0 .082.007.082-.08v-3.27c0-.029.006-.035.033-.035l2.323-.003c.098 0 .191.02.28.061a.46.46 0 0 1 .274.407c.008.395.003.79.003 1.185 0 .259-.107.367-.33.367h-1.218c-.023.002-.029.008-.028.033.184.437.374.871.57 1.303a.045.045 0 0 0 .04.026c.17.005.34.002.51.003.15-.002.517.004.666-.01a2.03 2.03 0 0 0 .408-.075c.59-.18.975-.698.976-1.313v-1.981c0-.128-.01-.254-.034-.38 0 .078-.029-.641-.724-.998z"/>'],
 'douyin':['#15161b','<path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z"/>'],
 'wechat':['#128143','<path d="M8.691 2.188C3.891 2.188 0 5.476 0 9.53c0 2.212 1.17 4.203 3.002 5.55a.59.59 0 0 1 .213.665l-.39 1.48c-.019.07-.048.141-.048.213 0 .163.13.295.29.295a.326.326 0 0 0 .167-.054l1.903-1.114a.864.864 0 0 1 .717-.098 10.16 10.16 0 0 0 2.837.403c.276 0 .543-.027.811-.05-.857-2.578.157-4.972 1.932-6.446 1.703-1.415 3.882-1.98 5.853-1.838-.576-3.583-4.196-6.348-8.596-6.348zM5.785 5.991c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 0 1-1.162 1.178A1.17 1.17 0 0 1 4.623 7.17c0-.651.52-1.18 1.162-1.18zm5.813 0c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 0 1-1.162 1.178 1.17 1.17 0 0 1-1.162-1.178c0-.651.52-1.18 1.162-1.18zm5.34 2.867c-1.797-.052-3.746.512-5.28 1.786-1.72 1.428-2.687 3.72-1.78 6.22.942 2.453 3.666 4.229 6.884 4.229.826 0 1.622-.12 2.361-.336a.722.722 0 0 1 .598.082l1.584.926a.272.272 0 0 0 .14.047c.134 0 .24-.111.24-.247 0-.06-.023-.12-.038-.177l-.327-1.233a.582.582 0 0 1-.023-.156.49.49 0 0 1 .201-.398C23.024 18.48 24 16.82 24 14.98c0-3.21-2.931-5.837-6.656-6.088V8.89c-.135-.01-.27-.027-.407-.03zm-2.53 3.274c.535 0 .969.44.969.982a.976.976 0 0 1-.969.983.976.976 0 0 1-.969-.983c0-.542.434-.982.97-.982zm4.844 0c.535 0 .969.44.969.982a.976.976 0 0 1-.969.983.976.976 0 0 1-.969-.983c0-.542.434-.982.969-.982z"/>'],
 'Instagram':['#b63176','<path d="M7.0301.084c-1.2768.0602-2.1487.264-2.911.5634-.7888.3075-1.4575.72-2.1228 1.3877-.6652.6677-1.075 1.3368-1.3802 2.127-.2954.7638-.4956 1.6365-.552 2.914-.0564 1.2775-.0689 1.6882-.0626 4.947.0062 3.2586.0206 3.6671.0825 4.9473.061 1.2765.264 2.1482.5635 2.9107.308.7889.72 1.4573 1.388 2.1228.6679.6655 1.3365 1.0743 2.1285 1.38.7632.295 1.6361.4961 2.9134.552 1.2773.056 1.6884.069 4.9462.0627 3.2578-.0062 3.668-.0207 4.9478-.0814 1.28-.0607 2.147-.2652 2.9098-.5633.7889-.3086 1.4578-.72 2.1228-1.3881.665-.6682 1.0745-1.3378 1.3795-2.1284.2957-.7632.4966-1.636.552-2.9124.056-1.2809.0692-1.6898.063-4.948-.0063-3.2583-.021-3.6668-.0817-4.9465-.0607-1.2797-.264-2.1487-.5633-2.9117-.3084-.7889-.72-1.4568-1.3876-2.1228C21.2982 1.33 20.628.9208 19.8378.6165 19.074.321 18.2017.1197 16.9244.0645 15.6471.0093 15.236-.005 11.977.0014 8.718.0076 8.31.0215 7.0301.0839m.1402 21.6932c-1.17-.0509-1.8053-.2453-2.2287-.408-.5606-.216-.96-.4771-1.3819-.895-.422-.4178-.6811-.8186-.9-1.378-.1644-.4234-.3624-1.058-.4171-2.228-.0595-1.2645-.072-1.6442-.079-4.848-.007-3.2037.0053-3.583.0607-4.848.05-1.169.2456-1.805.408-2.2282.216-.5613.4762-.96.895-1.3816.4188-.4217.8184-.6814 1.3783-.9003.423-.1651 1.0575-.3614 2.227-.4171 1.2655-.06 1.6447-.072 4.848-.079 3.2033-.007 3.5835.005 4.8495.0608 1.169.0508 1.8053.2445 2.228.408.5608.216.96.4754 1.3816.895.4217.4194.6816.8176.9005 1.3787.1653.4217.3617 1.056.4169 2.2263.0602 1.2655.0739 1.645.0796 4.848.0058 3.203-.0055 3.5834-.061 4.848-.051 1.17-.245 1.8055-.408 2.2294-.216.5604-.4763.96-.8954 1.3814-.419.4215-.8181.6811-1.3783.9-.4224.1649-1.0577.3617-2.2262.4174-1.2656.0595-1.6448.072-4.8493.079-3.2045.007-3.5825-.006-4.848-.0608M16.953 5.5864A1.44 1.44 0 1 0 18.39 4.144a1.44 1.44 0 0 0-1.437 1.4424M5.8385 12.012c.0067 3.4032 2.7706 6.1557 6.173 6.1493 3.4026-.0065 6.157-2.7701 6.1506-6.1733-.0065-3.4032-2.771-6.1565-6.174-6.1498-3.403.0067-6.156 2.771-6.1496 6.1738M8 12.0077a4 4 0 1 1 4.008 3.9921A3.9996 3.9996 0 0 1 8 12.0077"/>'],
 'Pinterest':['#bd1740','<path d="M12.017 0C5.396 0 .029 5.367.029 11.987c0 5.079 3.158 9.417 7.618 11.162-.105-.949-.199-2.403.041-3.439.219-.937 1.406-5.957 1.406-5.957s-.359-.72-.359-1.781c0-1.663.967-2.911 2.168-2.911 1.024 0 1.518.769 1.518 1.688 0 1.029-.653 2.567-.992 3.992-.285 1.193.6 2.165 1.775 2.165 2.128 0 3.768-2.245 3.768-5.487 0-2.861-2.063-4.869-5.008-4.869-3.41 0-5.409 2.562-5.409 5.199 0 1.033.394 2.143.889 2.741.099.12.112.225.085.345-.09.375-.293 1.199-.334 1.363-.053.225-.172.271-.401.165-1.495-.69-2.433-2.878-2.433-4.646 0-3.776 2.748-7.252 7.92-7.252 4.158 0 7.392 2.967 7.392 6.923 0 4.135-2.607 7.462-6.233 7.462-1.214 0-2.354-.629-2.758-1.379l-.749 2.848c-.269 1.045-1.004 2.352-1.498 3.146 1.123.345 2.306.535 3.55.535 6.607 0 11.985-5.365 11.985-11.987C23.97 5.39 18.592.026 11.985.026L12.017 0z"/>'],
 'TikTok':['#17181e','<path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z"/>'],
 'Facebook':['#1264db','<path d="M9.101 23.691v-7.98H6.627v-3.667h2.474v-1.58c0-4.085 1.848-5.978 5.858-5.978.401 0 .955.042 1.468.103a8.68 8.68 0 0 1 1.141.195v3.325a8.623 8.623 0 0 0-.653-.036 26.805 26.805 0 0 0-.733-.009c-.707 0-1.259.096-1.675.309a1.686 1.686 0 0 0-.679.622c-.258.42-.374.995-.374 1.752v1.297h3.919l-.386 2.103-.287 1.564h-3.246v8.245C19.396 23.238 24 18.179 24 12.044c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.628 3.874 10.35 9.101 11.647Z"/>'],
 'X':['#1e1e23','<path d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z"/>'],
 'WhatsApp':['#17854b','<path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/>'],
 'YouTube':['#d91e28','<path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>'],
 'bilibili':['#cf3777','<path d="M17.813 4.653h.854c1.51.054 2.769.578 3.773 1.574 1.004.995 1.524 2.249 1.56 3.76v7.36c-.036 1.51-.556 2.769-1.56 3.773s-2.262 1.524-3.773 1.56H5.333c-1.51-.036-2.769-.556-3.773-1.56S.036 18.858 0 17.347v-7.36c.036-1.511.556-2.765 1.56-3.76 1.004-.996 2.262-1.52 3.773-1.574h.774l-1.174-1.12a1.234 1.234 0 0 1-.373-.906c0-.356.124-.658.373-.907l.027-.027c.267-.249.573-.373.92-.373.347 0 .653.124.92.373L9.653 4.44c.071.071.134.142.187.213h4.267a.836.836 0 0 1 .16-.213l2.853-2.747c.267-.249.573-.373.92-.373.347 0 .662.151.929.4.267.249.391.551.391.907 0 .355-.124.657-.373.906zM5.333 7.24c-.746.018-1.373.276-1.88.773-.506.498-.769 1.13-.786 1.894v7.52c.017.764.28 1.395.786 1.893.507.498 1.134.756 1.88.773h13.334c.746-.017 1.373-.275 1.88-.773.506-.498.769-1.129.786-1.893v-7.52c-.017-.765-.28-1.396-.786-1.894-.507-.497-1.134-.755-1.88-.773zM8 11.107c.373 0 .684.124.933.373.25.249.383.569.4.96v1.173c-.017.391-.15.711-.4.96-.249.25-.56.374-.933.374s-.684-.125-.933-.374c-.25-.249-.383-.569-.4-.96V12.44c0-.373.129-.689.386-.947.258-.257.574-.386.947-.386zm8 0c.373 0 .684.124.933.373.25.249.383.569.4.96v1.173c-.017.391-.15.711-.4.96-.249.25-.56.374-.933.374s-.684-.125-.933-.374c-.25-.249-.383-.569-.4-.96V12.44c.017-.391.15-.711.4-.96.249-.249.56-.373.933-.373Z"/>'],
};

function homeChannelMark(name) {
 if(name==='LinkedIn')return '<span class="home-channel-logo home-linkedin" aria-hidden="true">in</span>';
 const [color,mark]=homeChannelMarks[name];
 return `<svg class="home-channel-logo" aria-hidden="true" viewBox="0 0 24 24" fill="${color}">${mark}</svg>`;
}

const homeFormats = {
 social: {
  'xiaohongshu':[['photo_post','3:4'],['post_cover','3:4',1],['square_photo_post', '1:1'],['tall_image', '2:3', 1]],
  'douyin':[['vertical_photo_post','9:16'],['photo_post_cover','3:4',1],['daily_photo_journal', '3:4'],['product_photo_post', '3:4']],
  'wechat':[['wechat_article_cover','2.35:1',1],['moments_image','1:1',1],['article_illustration','4:3',1],['official_account_thumbnail', '1:1', 1],['portrait_moments_image', '3:4', 1],['official_account_long_image', '9:16', 1]],
  'Instagram':[['portrait_post','4:5'],['square_post','1:1'],['story_image','9:16',1],['portrait_photo', '3:4'],['reels_cover', '9:16', 1],['profile_picture', '1:1', 1]],
  'LinkedIn':[['pdf_carousel','4:5'],['square_post','1:1',1],['landscape_post', '16:9', 1],['profile_picture', '1:1', 1]],
  'Pinterest':[['image_pin','2:3',1],['square_pin', '1:1', 1],['full_screen_inspiration', '9:16', 1]],
  'TikTok':[['full_screen_photo_post','9:16'],['video_cover', '9:16', 1],['square_photo_post_2', '1:1']],
  'Facebook':[['portrait_post','4:5'],['square_post','1:1'],['landscape_post', '16:9', 1],['story_image', '9:16', 1],['profile_picture', '1:1', 1]],
  'X':[['landscape_image','16:9',1],['square_image','1:1',1],['portrait_image', '4:5', 1],['profile_picture', '1:1', 1]],
  'WhatsApp':[['status_image','9:16',1],['chat_image', '1:1', 1],['profile_picture', '1:1', 1]],
  'YouTube':[['video_thumbnail','16:9',1],['shorts_cover','9:16',1],['square_community_image', '1:1', 1],['channel_avatar', '1:1', 1]],
  'bilibili':[['video_cover','4:3',1],['widescreen_title_card','16:9',1],['portrait_video_frame', '9:16', 1],['feed_image', '1:1', 1]],
 },
 slides: {'':[['widescreen_presentation','16:9'],['standard_presentation','4:3']]},
 video: {'':[['landscape_video_cover','16:9',1],['portrait_video_cover','9:16',1],['widescreen_title_card','16:9',1]]},
 print: {'':[['portrait_poster','2:3',1],['square_card','1:1',1],['landscape_card','4:3',1]]},
};
const homeFormatLabels = {social:'social_media',slides:'presentations',video:'video_assets',print:'print'};
const homeFormatIcons = {social:'social-post',slides:'presentation',video:'video',print:'printer'};

const starterTemplateIds=['swiss','botanical','tech','pop','journal'];

function starterTemplate(id) {
 if(state.init.starterTemplates)return state.init.starterTemplates.find(template=>template.id===id);
 const item=state.init.canvasSupport?.templates.find(template=>template.id===id);
 if(!item)return null;
 return {...item,ratio:'3:4',variants:item.variants||[
   {id:'cover',name:studioText("cover")},{id:'content',name:studioText("body")},{id:'closing',name:studioText("template.closing")},
 ]};
}

function bindStarterTemplates(scope) {
 for(const button of scope.querySelectorAll('[data-starter-template]')){
   const item=starterTemplate(button.dataset.starterTemplate);
   if(!item)continue;
   button.onclick=()=>openGalleryPreview(item,()=>{
     state.referenceTemplate=item.id;
     state.referenceTemplateName=item.name;
     refreshCreationAttachments();
   },ideaCanvasRatio(),()=>openEditableTemplate(item)).catch(error=>toast(error.message));
   const cover=button.querySelector('.creation-recent-cover');
   void (async()=>{
     try{
       const variant=item.variants[0];
       const result=variant.previewImage?variant:await api('template_thumbnail',{templateId:item.id,variantId:variant.id});
       if(!cover.isConnected)return;
       const img=new Image();
       img.alt='';
       img.src=result.previewImage||await galleryCanvasImage(result.page);
       if(cover.isConnected)cover.replaceChildren(img);
     }catch{/* A cover can fail without disabling template selection. */}
   })();
 }
}

function creationShortcuts() {
 return `<nav class="creation-shortcuts" aria-label="${studioHtml("create_shortcuts")}">${Object.entries(homeFormatLabels).map(([key,label])=>`
   <button type="button" data-home-format="${key}"><span>${CanvasTools.icon(homeFormatIcons[key])}</span>${studioHtml(label)}</button>`).join('')}</nav>
   <div id="creation-recent-list">${creationRecentDesigns()}</div>`;
}

function isGuestVisitor() {
 const account=window.mutyRemote?.account;
 return Boolean(account && !account.user());
}

function creationRecentDesigns() {
 if(state.homeProjectsPending){
   return `<section class="creation-recent" aria-busy="true"><header><h2>${studioHtml("recent_designs")}</h2></header>
     <div class="creation-recent-grid creation-recent-placeholder" aria-hidden="true">${'<span></span>'.repeat(5)}</div></section>`;
 }
 if(state.homeProjectsFailed){
   return `<section class="creation-recent"><header><h2>${studioHtml("recent_designs")}</h2><button id="retry-home-projects" type="button">${studioHtml("retry")}</button></header>
     <p role="status">${studioHtml("request_failed")}</p></section>`;
 }
 const recent=state.init.projects.filter(work=>work.hasDraft).slice(0,5);
 const starters=(state.init.starterTemplates??starterTemplateIds.map(starterTemplate).filter(Boolean)).slice(0,5-recent.length);
 const dates=new Intl.DateTimeFormat(studioLanguage(),{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
 return `<section class="creation-recent"><header><h2>${studioHtml(recent.length?"recent_designs":"featured_templates")}</h2>${!recent.length&&starters.length&&isGuestVisitor()?`<span class="guest-template-hint">${studioHtml("guest_template_hint")}</span>`:''}${recent.length?`<button type="button" data-workspace="works">${studioHtml("view_all")}</button>`:`<button type="button" id="home-browse-templates">${studioHtml("browse_templates")}</button>`}</header>
   <div class="creation-recent-grid">${recent.map(work=>{
     const time=new Date(work.updatedAt);
     const type=work.mode==='canvas'?'canvas_design':'post_design';
     return `<button type="button" class="creation-recent-card" data-open="${escape(work.id)}"><span class="creation-recent-cover" data-work-preview="${escape(work.id)}" data-cover-version="${escape(work.coverVersion||'')}">${CanvasTools.icon('page')}</span>
       <strong title="${escape(work.name)}">${escape(work.name)}</strong><span class="creation-recent-meta">${studioHtml(type)}${Number.isFinite(+time)?`<time datetime="${time.toISOString()}">${escape(dates.format(time))}</time>`:''}</span></button>`;
   }).join('')}${starters.map(item=>`<button type="button" class="creation-recent-card" data-starter-template="${escape(item.id)}"><span class="creation-recent-cover">${CanvasTools.icon('template')}</span>
     <strong title="${escape(item.name)}">${escape(item.name)}</strong><span class="creation-recent-meta">${item.id.startsWith('cloud-')?`${escape(item.ratio)} · ${item.variants.length===1?studioHtml("message_1_page"):studioHtml("count_pages",{count:item.variants.length})}`:studioHtml(item.category||"templates")}</span></button>`).join('')}</div></section>`;
}

function openHomeFormats(category,{onSelect}={}) {
 const groups=Object.entries(homeFormats[category]),title=studioText(homeFormatLabels[category]);
 const dialog=document.createElement('dialog');
 dialog.className='home-format-dialog';
 dialog.setAttribute('aria-label',title);
 dialog.innerHTML=`<header><h2>${escape(title)}</h2><button type="button" data-format-close aria-label="${studioHtml("close_preview")}">×</button></header>
   ${groups.length>1?`<div class="home-channel-scroll"><button type="button" data-channel-scroll="-1" aria-label="${studioHtml("scroll_channels_left")}">${CanvasTools.icon('left')}</button>
    <div class="home-format-channels" role="group" aria-label="${studioHtml("channels")}">${groups.map(([name],i)=>`<button type="button" data-format-group="${i}" aria-pressed="${i===0}">${homeChannelMark(name)}${studioHtml(name)}</button>`).join('')}</div>
    <button type="button" data-channel-scroll="1" aria-label="${studioHtml("scroll_channels_right")}">${CanvasTools.icon('right')}</button></div>`:''}
   <div class="home-format-items"></div>${onSelect?'':`<footer><button type="button" data-format-library>${studioHtml("browse_templates")}</button></footer>`}`;
 bindDialogBackdrop(dialog);
 dialog.addEventListener('close',()=>dialog.remove(),{once:true});
 const items=dialog.querySelector('.home-format-items');
 const channels=dialog.querySelector('.home-format-channels');
 if(channels){
   const [previous,next]=dialog.querySelectorAll('[data-channel-scroll]');
   const update=()=>{
     previous.disabled=channels.scrollLeft<=1;
     next.disabled=channels.scrollLeft+channels.clientWidth>=channels.scrollWidth-1;
   };
   channels.addEventListener('scroll',update,{passive:true});
   const observer=new ResizeObserver(update);
   observer.observe(channels);
   dialog.addEventListener('close',()=>observer.disconnect(),{once:true});
 }
 let activeGroup=0;
 function selectGroup(index) {
   activeGroup=index;
   for(const button of dialog.querySelectorAll('[data-format-group]'))button.setAttribute('aria-pressed',String(Number(button.dataset.formatGroup)===index));
   items.scrollTop=0;
   items.innerHTML=groups[index][1].map(([name,ratio],i)=>{
     const {width,height}=canvasDimensions(ratio);
     const scale=68/Math.max(width,height);
     return `<button type="button" data-format-preset="${i}"><span class="home-format-art" aria-hidden="true"><span style="width:${width*scale}px;height:${height*scale}px"><i></i><i></i></span></span>
       <strong>${studioHtml(name)}</strong><small>${ratio} · ${width} × ${height} px</small></button>`;
   }).join('');
 }
 dialog.addEventListener('click',event=>{
   const button=event.target.closest('button');
   if(!button)return;
   if(button.hasAttribute('data-channel-scroll'))channels.scrollBy({left:Number(button.dataset.channelScroll)*channels.clientWidth*.8,behavior:'smooth'});
   if(button.hasAttribute('data-format-close'))dialog.close();
   if(button.hasAttribute('data-format-library')){dialog.close();void openReferenceLibrary();}
   if(button.hasAttribute('data-format-group'))selectGroup(Number(button.dataset.formatGroup));
   if(button.hasAttribute('data-format-preset')){
     const [,ratio,pages]=groups[activeGroup][1][Number(button.dataset.formatPreset)];
     if(onSelect){dialog.close();onSelect(ratio);return;}
     const ratioButton=document.querySelector('#creation-ratio');
     const ratioChanged=ratioButton.value!==ratio;
     setPickerValue(ratioButton,ratio);
     ratioButton.dispatchEvent(new Event('change',{bubbles:true}));
     if(pages){
       const pageButton=document.querySelector('#creation-pages');
       setPickerValue(pageButton,pages);
       pageButton.dispatchEvent(new Event('change',{bubbles:true}));
     }
     dialog.close();
     if(ratioChanged){
       ratioButton.animate([{backgroundColor:'var(--ui-accent-line)'},{}],{duration:1800});
       toast(studioText("canvas_ratio_set_to_ratio",{ratio}));
     }
     document.querySelector('#creation-idea')?.focus();
   }
 });
 const heightReference=category==='social'?groups.findIndex(([channel])=>channel==='wechat'):-1;
 selectGroup(heightReference<0?0:heightReference);
 document.body.append(dialog);
 dialog.showModal();
 if(heightReference>=0){
   dialog.style.height=`${dialog.getBoundingClientRect().height}px`;
   dialog.classList.add('home-format-dialog-fixed');
   selectGroup(0);
 }
}
function creationPageSelection(creation=state.project?.creation){
 return state.ideaPages??(creation?.pageCountPreference===undefined?creation?.pageCount:creation.pageCountPreference)??'auto';
}

function openCustomPageCount(button,{max=MAX_GENERATED_PAGES,label="number_of_pages",apply}={}){
 const dialog=document.createElement('dialog');
 const title=studioText("custom_page_count");
 dialog.className='project-action-dialog';
 dialog.setAttribute('aria-label',title);
 dialog.innerHTML=`<form><h3>${escape(title)}</h3><label>${studioHtml(label)}<input type="number" inputmode="numeric" min="1" max="${max}" step="1" required value="${Number(button.value)||PAGE_COUNT_PRESET_LIMIT}"></label><footer><button type="button" data-cancel>${studioHtml("cancel")}</button><button type="submit" class="primary">${studioHtml("ok")}</button></footer></form>`;
 const input=dialog.querySelector('input');
 dialog.querySelector('[data-cancel]').onclick=()=>dialog.close();
 dialog.querySelector('form').onsubmit=event=>{
   event.preventDefault();
   if(!input.checkValidity())return;
   const count=input.valueAsNumber;
   dialog.close();
   if(apply)apply(count);
   else{
     setPickerValue(button,count);
     button.dispatchEvent(new Event('change',{bubbles:true}));
   }
 };
 dialog.addEventListener('close',()=>{dialog.remove();button.focus();},{once:true});
 document.body.append(dialog);
 dialog.showModal();
 input.select();
}

function creationScreen(){
 const c=state.project?.creation;
 const idea=state.idea??c?.prompt??state.project?.topic??'';
 const chosen=state.referenceTemplate??c?.templateId??'';
 return `<section class="creation-home"><div class="creation-intro"><span class="creation-kicker">${studioHtml("let_inspiration_flow")}</span><h1>${studioHtml("great_design_made_easy")}</h1><p>${studioHtml("tell_ai_your_idea_and_get")}<strong class="creation-highlight">${studioHtml("a_standout_title_copy_and_cover")}</strong>${studioHtml("punctuation")}</p></div><div class="idea-composer materials-panel"><textarea id="creation-idea" maxlength="3000" aria-label="${studioHtml("idea")}" placeholder="${studioHtml("what_would_you_like_to_post_try_turn")}">${escape(idea)}</textarea><div id="creation-attachments">${creationAttachments()}</div><div class="composer-footer"><div class="composer-tools"><div class="attachment-menu-wrap"><button id="creation-add" class="composer-add" aria-label="${studioHtml("add_attachments")}" aria-haspopup="menu" aria-expanded="false" ${disabled()}><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M8 1.8v12.4M.8 8h14.4"/></svg></button><div id="attachment-menu" role="menu" hidden><button id="attach-files" role="menuitem">${studioHtml("add_files_or_folders")}</button><button id="attach-images" role="menuitem">${studioHtml("add_images")}</button></div></div><button id="creation-template">${sidebarIcon('templates')}<span>${chosen?studioText("change_template"):studioText("reference_template")}</span></button>${ratioPicker("creation-ratio", 'id="creation-ratio"', ideaCanvasRatio())}${optionPicker("creation-pages", 'id="creation-pages"', "number_of_pages", creationPageSelection(c), ['auto',...Array.from({length:MAX_GENERATED_PAGES},(_,i)=>i+1)], count=>studioHtml(count==='auto'?"auto":Number(count)===1?"message_1_page":"count_pages",{count}), ()=>CanvasTools.icon("page"),false,true)}</div><div class="composer-submit">${window.mutyRemote?.browserModels?'<div id="creation-model"></div>':''}${window.mutyRemote?.voiceInput!==false?`<button id="creation-voice" class="composer-voice" aria-label="${studioHtml("dictate")}" title="${studioHtml(window.mutyRemote?.browserMode?"use_browser_dictation":"dictate")}" ${disabled()}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8"/></svg></button>`:''}<button id="creation-generate" class="primary" ${disabled()||collecting()?'disabled':''}>${studioHtml("generate")} <span>➤</span></button></div></div><input id="drop-file-input" type="file" multiple hidden><input id="creation-image-input" type="file" accept="image/*" multiple hidden></div>${creationShortcuts()}${window.mutyRemote?.browserMode&&!state.project?productLinks():''}</section>`;
}
function productLinks(){
 const chinese=studioLanguage()==='zh-CN';
 const prefix=chinese?'/zh':'';
 return `<nav class="creation-product-links" aria-label="Muty Design">
  <a href="${chinese?prefix:prefix+'/about'}">${studioHtml("about_muty_design")}</a>
  <a href="${prefix}/social-media-post-maker">${studioHtml("marketing_posts")}</a>
  <a href="${prefix}/canvas-editor">${studioHtml("canvas_editor")}</a>
  <a href="${chinese?'/about':'/zh'}" lang="${chinese?'en':'zh-CN'}" hreflang="${chinese?'en':'zh-CN'}">${chinese?'English':escape(simplifiedChineseLanguageName())}</a>
 </nav>`;
}
function creationAttachments(){
 const chosen=state.referenceTemplate??state.project?.creation?.templateId;
 return `${chosen?`<div class="attachment-chip template-chip"><button id="preview-idea-template" title="${studioHtml("preview_selected_template")}">▧ ${escape(state.referenceTemplateName||studioText("selected_reference_template"))}</button><button id="remove-idea-template" aria-label="${studioHtml("remove_reference_template")}">×</button></div>`:''}${materialGroups().map(g=>g.pending?`<div class="attachment-chip" aria-busy="true"><span>${escape(g.title)}</span><button disabled aria-hidden="true">…</button></div>`:`<div class="attachment-chip"><span>${escape(g.title)}</span><button data-idea-remove="${escape(g.key)}" aria-label="${studioHtml("remove_source")}">×</button></div>`).join('')}${state.imports.filter(x=>x.status!=='done').map(x=>`<div class="attachment-chip ${x.status==='failed'?'attachment-error':''}">${x.thumbnail?`<img src="${escape(x.thumbnail)}" alt="${escape(x.label)}">`:'<span aria-hidden="true">▤</span>'}<span title="${escape(x.label)}">${escape(x.label)}</span>${x.status==='failed'?`<span title="${escape(x.error)}">${studioHtml("couldn_t_read_file_2")}</span>`:''}${x.status==='staging'?`<span>${studioHtml("adding")}</span>`:`<button data-import-dismiss="${x.id}" aria-label="${studioHtml("remove_name",{name:x.label})}">×</button>`}</div>`).join('')}`;
}
async function previewSelectedReference(){
 const id=state.referenceTemplate??state.project?.creation?.templateId;if(!id)return;
 try{const result=await api('template_list',{tab:id.startsWith('tpl-')?'mine':id.startsWith('cloud-')?'recommended':'all'});const item=result.templates.find(t=>t.id===id);if(!item)throw Error(studioText("this_template_is_unavailable"));await openGalleryPreview(item);}catch(e){toast(e.message);}
}
function bindCreationAttachments(){
 if(state.project&&window.mutyRemote)void checkLegacyAttachments();
 on('preview-idea-template','click',()=>previewSelectedReference());
 document.querySelectorAll('[data-import-dismiss]').forEach(b=>b.onclick=()=>{state.imports=state.imports.filter(x=>x.id!==b.dataset.importDismiss);refreshCreationAttachments();});
 on('remove-idea-template','click',()=>{state.referenceTemplate='';state.referenceTemplateName='';refreshCreationAttachments();});
 document.querySelectorAll('[data-idea-remove]').forEach(b=>b.onclick=()=>{const g=materialGroups().find(g=>g.key===b.dataset.ideaRemove);if(g&&!g.pending)enqueueMaterials([{action:'remove_sources',label:g.title,args:{sourceIds:g.sources.map(s=>s.id)}}]);});
}
async function stageCreationItems(items){
 const queued=items.map(item=>({...item,id:studioObjectId(),status:'staging',error:''}));state.imports.push(...queued);refreshCreationAttachments();
 state.stagingPromise=state.stagingPromise.then(async()=>{
   for(const item of queued){
     try{
       const seen=new Set(state.imports.filter(x=>x.status==='attached'&&x.contentHash).map(x=>x.contentHash));
       if(state.project)for(const source of activeSources())if(inputHash(source))seen.add(inputHash(source));
       const uploaded=item.files&&!window.mutyRemote?await receiveDroppedFiles(item):null;
       const paths=uploaded?uploaded.flatMap(root=>[...new Set(item.files.map(f=>f.path.split('/')[0]))].map(name=>root+'/'+name)):item.args?.paths;
       const result=item.files&&window.mutyRemote?await window.mutyRemote.stageFiles(item.files,[...seen]):await api('attachment_stage',{paths});
       const index=state.imports.indexOf(item);
       if(index<0)continue;
       const unique=result.attachments.filter(a=>{
         if(!a.contentHash)return true;
         if(seen.has(a.contentHash))return false;
         seen.add(a.contentHash);
         return true;
       });
       state.imports.splice(index,1,...unique.map(a=>({...a,stageId:a.id,status:'attached',args:{paths:[a.path]},error:''})));
     }catch(e){
       if(e.code==='AUTH_CANCELLED')state.imports=state.imports.filter(x=>x!==item);
       else{item.status='failed';item.error=e.message;}
     }
     refreshCreationAttachments();
   }
 });
 await state.stagingPromise;
}
function refreshCreationAttachments(){const el=document.querySelector('#creation-attachments');if(el){el.innerHTML=creationAttachments();bindCreationAttachments();const b=document.querySelector('#creation-generate');if(b)b.disabled=state.busy||running()||collecting();}}
async function openGuestDesign(templateId){
  await perform(async()=>{
    const p=await api('guest_new',{templateId,ratio:ideaCanvasRatio(),name:(document.querySelector('#creation-idea')?.value||'')});
    await applyStudioEntry({workId:p.id,step:'canvas'});
  });
}
function bindCreation(){
 if(!document.querySelector('#creation-idea'))return;
 void refreshCreationModel().catch(error=>toast(error.message));
 bindAttachmentDrop();
 bindCreationRecents();
 for(const button of document.querySelectorAll("[data-home-format]"))button.onclick=()=>openHomeFormats(button.dataset.homeFormat);
 on('creation-voice','click',()=>startCreationVoice());
 bindOptionPicker(document.getElementById('creation-ratio'));
 const pagePicker=document.getElementById('creation-pages');
 bindOptionPicker(pagePicker,()=>openCustomPageCount(pagePicker));
 on('creation-ratio','change',e=>{state.ideaRatio=e.target.value;});
 on('creation-idea','input',e=>{state.idea=e.target.value;});on('creation-pages','change',e=>{state.ideaPages=e.target.value==='auto'?'auto':Number(e.target.value);});
 on('creation-template','click',()=>openReferenceLibrary());bindCreationAttachments();
 const menu=document.querySelector('#attachment-menu'),add=document.querySelector('#creation-add');
 const close=()=>{menu.hidden=true;add.setAttribute('aria-expanded','false');};
 add.onclick=()=>{menu.hidden=!menu.hidden;add.setAttribute('aria-expanded',String(!menu.hidden));};
 if(state.attachmentDismiss)document.removeEventListener('pointerdown',state.attachmentDismiss);
 if(state.attachmentKeyDismiss)document.removeEventListener('keydown',state.attachmentKeyDismiss);state.attachmentKeyDismiss=e=>{if(e.key==='Escape'&&!menu.hidden){close();add.focus();}};document.addEventListener('keydown',state.attachmentKeyDismiss);
 state.attachmentDismiss=e=>{if(!e.target.closest('.attachment-menu-wrap'))close();};document.addEventListener('pointerdown',state.attachmentDismiss);
 menu.onkeydown=e=>{if(e.key==='Escape'){close();add.focus();}};
 on('attach-files','click',async()=>{close();if(state.picking||running()||state.busy)return;if(window.mutyRemote){const input=document.createElement('input');input.type='file';input.multiple=true;input.onchange=()=>queueBrowserFiles([...input.files].map(file=>({path:file.name,file})));input.click();return;}state.picking=true;refreshCreationAttachments();try{const r=await api('pick',{kind:'mixed',labels:{title:studioText('choose_files_or_folders_title'),prompt:studioText('add_picker_selection')}});state.picking=false;if(r.paths.length)await stageCreationItems(r.paths.map(path=>({label:path.split('/').pop(),args:{paths:[path]}})));}catch(e){toast(studioText(e.message));}finally{state.picking=false;refreshCreationAttachments();}});
 on('attach-images','click',()=>{close();document.querySelector('#creation-image-input').click();});
 on('creation-image-input','change',e=>{queueBrowserFiles([...e.target.files].map(file=>({path:file.name,file})));e.target.value='';});
 on('creation-idea','keydown',event=>{
  if(event.key!=='Enter'||event.shiftKey||event.isComposing||event.keyCode===229)return;
  event.preventDefault();
  if(!event.repeat)document.getElementById('creation-generate')?.click();
 });
 on('creation-idea','paste',e=>{const files=[...e.clipboardData.files];if(files.length){e.preventDefault();queueBrowserFiles(files.map(file=>({path:file.name,file})));}});
 on('creation-generate','click',async event=>{if(state.voiceActive){toast(studioText("finish_dictating_first"));return;}const trigger=event.currentTarget;const prompt=document.querySelector('#creation-idea').value.trim();if(!prompt){toast(studioText("enter_an_idea_to_get_started"));document.querySelector('#creation-idea').focus();return;}state.idea=prompt;
 if(window.mutyRemote?.browserModels){
   try{
     const models=await window.mutyRemote.browserModels();
     if(!models.selected?.ready&&!await chooseCreationAI(trigger))return;
   }catch(error){toast(error.message);return;}
 }
 const selection=creationPageSelection();const pageCountPreference=selection==='auto'?null:selection;return perform(async()=>{if(window.mutyRemote?.account&&!await window.mutyRemote.account.require('generate'))return;await state.stagingPromise;const pending=state.imports.filter(x=>['attached','failed'].includes(x.status));if(pending.some(x=>!x.stageId))throw Error(studioText("remove_failed_attachments_and_try_again"));for(const x of pending){x.status='queued';x.currentBatch=true;}await processMaterialQueue();if(state.imports.some(x=>x.status==='failed'))throw Error(studioText("couldn_t_read_an_attachment_remove_it_or"));if(!state.project)setProject(await api('creation_new'));setProject(await api('creation_save',{id:state.project.id,revision:state.project.revision,prompt,attachments:[],inputHashes:Object.fromEntries(activeSources().filter(s=>attachmentHashes.has(s.id)).map(s=>[s.id,inputHash(s)])),ratio:ideaCanvasRatio(),pageCountPreference,templateId:state.referenceTemplate??state.project.creation?.templateId??''}));setProject(await api('outline_generate',{id:state.project.id,revision:state.project.revision}),1);state.ideaRatio=null;await refreshList();});});
}
async function startCreationVoice(){
  if(state.voiceActive||state.busy||running())return;
  const input=document.querySelector('#creation-idea');
  const button=document.querySelector('#creation-voice');
  if(!input||!button)return;

  const {value:base,selectionEnd:end}=input;
  const icon=button.innerHTML;
  const title=button.title;
  delete button.dataset.voiceError;
  state.voiceActive=true;
  let id,finished=false,ending=false;

  function finish(text,error){
    if(finished)return;
    finished=true;
    state.voiceActive=false;
    state.activeVoiceId=null;
    clearTimeout(state.voicePoll);
    button.removeEventListener('click',stop);
    button.removeEventListener('keydown',cancelOnEscape);
    button.removeAttribute('aria-pressed');
    button.setAttribute('aria-label',studioText("dictate"));
    button.classList.remove('listening');
    button.title=title;
    button.innerHTML=icon;
    if(text&&input.isConnected){
      const caret=input.value===base?end:input.selectionEnd;
      input.setRangeText(text,caret,caret,'end');
      state.idea=input.value;
      input.focus();
    }
    if(error)toast(studioText(error));
  }

  async function stop(){
    if(ending)return;
    ending=true;
    try{await api('voice_stop',{voiceId:id});}
    catch(error){
      void api('voice_cancel',{voiceId:id}).catch(()=>{});
      finish('',error.message);
    }
  }

  function cancelOnEscape(event){
    if(event.key!=='Escape')return;
    event.preventDefault();
    void api('voice_cancel',{voiceId:id}).catch(()=>{});
    finish();
  }

  async function poll(){
    try{
      const result=await api('voice_status',{voiceId:id});
      if(finished)return;
      button.classList.toggle('listening',result.status==='listening');
      if(result.status==='completed')return finish(result.text,result.text?'':studioText("no_speech_was_captured_try_again"));
      if(result.status==='failed'){button.dataset.voiceError=result.code||'unknown';return finish('',result.message||studioText("dictation_didn_t_complete"));}
      if(result.status==='cancelled')return finish();
      state.voicePoll=setTimeout(poll,600);
    }catch(error){
      if(finished)return;
      void api('voice_cancel',{voiceId:id}).catch(()=>{});
      finish('',error.message);
    }
  }

  try{
    const task=await api('voice_start');
    id=task.id;
    state.activeVoiceId=id;
    button.setAttribute('aria-pressed','true');
    button.setAttribute('aria-label',studioText("finish_dictation"));
    button.title=studioText("finish_dictation");
    button.innerHTML='<span class="voice-wave" aria-hidden="true"><i></i><i></i><span class="voice-stop-icon"></span><i></i><i></i></span>';
    button.addEventListener('click',stop);
    button.addEventListener('keydown',cancelOnEscape);
    void poll();
  }catch(error){button.dataset.voiceError=error.code||'unknown';finish('',error.message);}
}
window.addEventListener('pagehide',()=>{if(isLocal&&state.activeVoiceId)fetch('/api',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json',Authorization:'Bearer '+(studioSession.getItem('studio-token')||'')},body:JSON.stringify({action:'voice_cancel',args:{voiceId:state.activeVoiceId}})}).catch(()=>{});});
document.addEventListener('click',event=>{for(const hint of document.querySelectorAll('.local-storage-hint[open]'))if(!hint.contains(event.target))hint.removeAttribute('open');});
document.addEventListener('keydown',event=>{if(event.key==='Escape')for(const hint of document.querySelectorAll('.local-storage-hint[open]'))hint.removeAttribute('open');});
function localStorageHint(){if(window.mutyRemote)return "";return `<details class="local-storage-hint"><summary title="${studioHtml("view_storage_location")}">${sidebarIcon('works')}<span>${studioHtml("stored_locally")}</span></summary><div><strong>${studioHtml("your_projects_and_personal_templates_are_stored_on")}</strong><p>${studioHtml("to_back_up_or_move_your_projects_copy")}</p><button id="open-local-storage" class="open-local-storage">${studioHtml("open_folder_2")}</button></div></details>`;}
function worksScreen(){return `<section class="works-workspace"><header class="workspace-heading"><div><div class="workspace-title-storage"><h1>${studioHtml("my_projects")}</h1>${localStorageHint()}</div></div><div class="works-tools">${searchField(`<input id="works-query" type="search" placeholder="${studioHtml("search_projects")}" aria-label="${studioHtml("search_projects")}">`)}<button id="works-manage">${studioHtml("manage_projects_2")}</button></div></header><div class="works-grid">${listedWorks().map(p=>`<article class="work-card" data-work-name="${escape(p.name.toLowerCase())}"><button data-open="${p.id}"><div class="work-cover" ${p.hasDraft?`data-work-preview="${p.id}" data-cover-version="${escape(p.coverVersion||'')}"`:''}><span aria-hidden="true">▤</span></div><strong>${escape(p.name)}</strong><small>${escape((p.updatedAt||'').slice(0,10))} · ${!p.hasDraft?studioHtml("outline_draft"):p.slideCount||p.pageCount?studioHtml((p.slideCount||p.pageCount)===1?"message_1_page":"count_pages",{count:p.slideCount||p.pageCount}):studioHtml("create")}</small></button><details class="project-menu"><summary aria-label="${studioHtml("manage_project_name",{name:p.name})}" title="${studioHtml("project_actions")}">⋯</summary><div>${window.mutyRemote?.browserMode&&p.hasDraft?`<button data-share-work="${p.id}">${studioHtml("share_work")}</button>`:''}<button data-project-rename="${p.id}">${studioHtml("rename")}</button><button data-project-delete="${p.id}">${studioHtml("permanently_delete")}</button></div></details></article>`).join('')||`<p class="hint">${studioHtml("no_projects_yet_start_with_an_idea")}</p>`}</div></section>`;}
function galleryFavoriteIcon(selected){return `<svg width="18" height="18" viewBox="0 0 24 24" fill="${selected?'currentColor':'none'}" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="m12 3 2.8 5.7 6.3.9-4.5 4.4 1.1 6.2-5.7-3-5.7 3 1.1-6.2L3.2 9.6l6.3-.9Z"/></svg>`;}
async function deletePersonalTemplate(item){
 const confirmed=await projectActionDialog({
   title:studioText("delete_template"),
   message:`${studioText("remove_name_from_the_library_projects_already_using",{name:item.name})}`,
   confirmLabel:studioText("delete_template"),
   danger:true
 });
 if(!confirmed)return false;
 await api('template_update',{templateId:item.id,archived:true});
 toast(studioText("template_deleted"));
 return true;
}
const galleryRequests=new WeakMap();
async function templateGallery(container,{select=false,refreshCloud=false}={}){
 const request={};galleryRequests.set(container,request);
 const current=()=>container.isConnected&&galleryRequests.get(container)===request;
 const tab=(select?state.referenceTab:state.galleryTab)||'recommended';
 const query=(select?state.referenceQuery:state.galleryQuery)||'';
 const canDelete=!select&&tab==='mine';
 container.classList.toggle('personal-template-grid',canDelete);
 const ratioFilter=select?state.referenceRatio:state.galleryRatio;
 container.innerHTML=`<p class="hint">${studioHtml("loading_templates")}</p>`;
 try{const result=await api('template_list',{tab,query,pageCount:(select?state.referencePages:state.galleryPages)||'all',refreshCloud});if(!current())return;
 const templates=ratioFilter?result.templates.filter(item=>item.ratio===ratioFilter):result.templates;
 const cards=templates.map(template=>({template,layout:templateCardLayout(template)}));
 const firstShape=cards[0]?.layout.shape;
 const uniformShape=firstShape&&cards.every(card=>card.layout.shape===firstShape)?firstShape:'mixed';
 container.innerHTML=`<div class="reference-grid" data-template-grid="${uniformShape}">${cards.map(({template:t,layout})=>`
   <button data-template-shape="${layout.shape}" data-reference-id="${escape(t.id)}" data-reference-name="${escape(t.name)}">
     <div data-reference-thumb="${escape(t.id)}" style="--template-ratio:${layout.aspect}"><span>▧</span></div>
     <strong title="${escape(t.name)}">${escape(t.name)}</strong>
     <small class="reference-card-size">${layout.label} · ${studioHtml("count_pages",{count:t.variants.length})}</small>
   </button>`).join('')||`<p>${studioHtml("no_matching_templates")}</p>`}</div>`;
 for(const b of container.querySelectorAll('[data-reference-id]')){
 const item=templates.find(t=>String(t.id)===b.dataset.referenceId),host=b.querySelector('[data-reference-thumb]');if(!item?.variants?.length||!host)continue;let index=0,timer,loading=false;const pageBadge=document.createElement('span');pageBadge.className='gallery-page-badge';pageBadge.textContent=studioText("page_page_total",{page:1,total:item.variants.length});host.append(pageBadge);
 const show=async(next)=>{if(loading)return;loading=true;try{const src=await templateImageSource(item,item.variants[next],api,galleryCanvasImage);if(!host.isConnected)return;const img=document.createElement('img');img.alt=item.name;img.src=src;index=next;pageBadge.textContent=studioText("page_page_total",{page:index+1,total:item.variants.length});host.replaceChildren(img,pageBadge);}catch{}finally{loading=false;}};
 b.onpointermove=e=>{b.dataset.direction=e.clientX<b.getBoundingClientRect().left+b.offsetWidth/2?'-1':'1';};
 b.onpointerenter=()=>{clearInterval(timer);if(item.variants.length>1)timer=setInterval(()=>{if(!b.isConnected){clearInterval(timer);return;}void show((index+Number(b.dataset.direction||1)+item.variants.length)%item.variants.length);},1000);};b.onpointerleave=()=>clearInterval(timer);
 const star=document.createElement('span');star.className='gallery-favorite';star.title=item.favorite?studioText("remove_from_favorites"):studioText("add_to_favorites");star.setAttribute('role','button');star.tabIndex=0;star.setAttribute('aria-label',studioText("favorite_name",{name:item.name}));star.innerHTML=galleryFavoriteIcon(item.favorite);star.onclick=async e=>{e.stopPropagation();try{const r=await api('template_preference',{templateId:item.id,favorite:!item.favorite});item.favorite=r.favorite;star.innerHTML=galleryFavoriteIcon(r.favorite);star.title=r.favorite?studioText("remove_from_favorites"):studioText("add_to_favorites");if(tab==='favorites'&&current())await templateGallery(container,{select});}catch(e){toast(e.message);}};star.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();star.click();}};b.append(star);
 const actions=document.createElement('span');actions.className='gallery-hover-actions';b.append(actions);
 const useReference=async()=>{state.referenceTemplate=item.id;state.referenceTemplateName=item.name;if(select){container.closest('dialog').close();refreshCreationAttachments();}else{await navigateWorkspace('create');state.referenceTemplate=item.id;state.referenceTemplateName=item.name;render();}};
 const quick=document.createElement('span');quick.className='gallery-use-reference';quick.setAttribute('role','button');quick.tabIndex=0;quick.innerHTML='<svg width=17 height=17 viewBox="0 0 24 24" fill=none stroke=currentColor stroke-width=1.8><path d="m5 12 4.5 4.5L19 7" stroke-linecap="round" stroke-linejoin="round"/></svg>';quick.title=studioText("use_template");quick.setAttribute('aria-label',studioText("use_template"));quick.onclick=e=>{e.stopPropagation();if(select&&item.ratio&&!canReuseCanvasRatio(canvasDimensions(item.ratio),canvasDimensions(ideaCanvasRatio())))void preview();else void useReference();};quick.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();quick.click();}};actions.append(quick);
 if(canDelete){
   const remove=document.createElement('span');
   remove.className='gallery-use-reference gallery-delete-template';
   remove.setAttribute('role','button');
   remove.setAttribute('aria-label',studioText("delete_template_name",{name:item.name}));
   remove.title=studioText("delete_template");
   remove.tabIndex=0;
   remove.innerHTML=CanvasTools.icon('trash');
   remove.onclick=async event=>{
     event.stopPropagation();
     clearInterval(timer);
     try{
       if(await deletePersonalTemplate(item) && container.isConnected)await templateGallery(container);
     }catch(error){toast(studioErrorMessage(error,studioText("couldn_t_delete_the_template_try_again")));}
   };
   remove.onkeydown=event=>{
     if(event.key==='Enter'||event.key===' '){
       event.preventDefault();
       event.stopPropagation();
       remove.click();
     }
   };
   actions.prepend(remove);
 }
 const preview=()=>{clearInterval(timer);openGalleryPreview(item,useReference,select?ideaCanvasRatio():undefined,select?null:()=>openEditableTemplate(item));};b.onclick=preview;
 }
 if(tab==='mine')backfillTemplates(templates,current);
 const byId=new Map(templates.map(item=>[item.id,item]));
 const observer=new IntersectionObserver(entries=>{
   for(const {target,isIntersecting} of entries)if(isIntersecting){
     observer.unobserve(target);
     const item=byId.get(target.dataset.referenceThumb);
     if(!item?.variants?.length)continue;
     void scheduleCover(item,async()=>{
       if(!current()||!target.isConnected)return;
       try{
         const url=await templateImageSource(item,item.variants[0],api,galleryCanvasImage);
         if(!current()||!target.isConnected||target.querySelector('img'))return;
         const img=new Image();img.alt=studioText("template_preview_2");img.src=url;
         target.replaceChildren(...[img,target.querySelector('.gallery-page-badge')].filter(Boolean));
       }catch{if(!target.querySelector('img'))target.textContent=studioText("preview_unavailable");}
     });
   }
 },{rootMargin:'100px'});
 container.querySelectorAll('[data-reference-thumb]').forEach(el=>observer.observe(el));
 setTimeout(()=>{if(!container.isConnected)observer.disconnect();},20000);
 }catch(error){
   if(!current())return;
   const message=document.createElement('p');message.className='hint';message.setAttribute('role','alert');
   message.textContent=studioErrorMessage(error,studioText("couldn_t_load_templates_try_again"));
   const retry=document.createElement('button');retry.textContent=studioText("retry");retry.onclick=()=>templateGallery(container,{select,refreshCloud:true});
   container.replaceChildren(message,retry);
 }
}
function bindDialogBackdrop(d){let outside=false;const isOutside=e=>{const r=d.getBoundingClientRect();return e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom;};d.addEventListener('pointerdown',e=>{outside=e.target===d&&isOutside(e)});d.addEventListener('click',e=>{if(outside&&e.target===d&&isOutside(e))d.close();outside=false;});}
async function openEditableTemplate(item){
 const account=window.mutyRemote?.account;
 if(!account||account.user())await persistCreationIdea();
 const p=await api(account&&!account.user()?'guest_new':'template_create_work',{templateId:item.id});
 await applyStudioEntry({workId:p.id,step:'canvas'});
 if(!account||account.user())void refreshList().catch(error=>toast(error.message));
}
async function openGalleryPreview(item,onUse,ratio,onEdit){
 const distant=ratio&&item.ratio&&!canReuseCanvasRatio(canvasDimensions(item.ratio),canvasDimensions(ratio));
 const size=item.ratio?studioHtml("canvas_ratio_ratio",{ratio:item.ratio}):"";
 const d=document.createElement('dialog');d.className='reference-dialog gallery-preview-dialog';d.dataset.templateShape=templateCardLayout(item).shape;bindDialogBackdrop(d);d.innerHTML=`<header><div><h2>${escape(item.name)}</h2><p>${studioHtml("page_designs_count",{count:item.variants.length})}${size?` · ${size}`:""}</p></div><button aria-label="${studioHtml("close_preview")}">×</button></header><div class="gallery-preview-pages"></div>${onUse||onEdit?`<footer>
  ${onUse?`<button type="button" data-use-reference class="${onEdit?'gallery-reference-button':'primary'}">${studioHtml(distant&&!onEdit?"use_this_style_at_the_selected_ratio":"use_as_reference")}</button>`:''}
  ${onEdit?`<button type="button" class="primary" data-edit-template>${studioHtml(isGuestVisitor()?"guest_edit_template":"use_this_template")}</button>`:''}
 </footer>`:''}`;document.body.append(d);d.onclose=()=>d.remove();d.querySelector('header button').onclick=()=>d.close();const actions=[...d.querySelectorAll('footer button')];
 for(const button of actions)button.onclick=async()=>{
  for(const action of actions)action.disabled=true;
  try{await (button.hasAttribute('data-edit-template')?onEdit:onUse)();d.close();}
  catch(error){toast(error.message);}
  finally{for(const action of actions)action.disabled=false;}
 };
 d.showModal();
 await referencePages(item.variants,()=>d.open,async v=>{
   const figure=document.createElement('figure');
   figure.innerHTML='<p>'+studioHtml("loading_2")+'</p>';
   d.querySelector('.gallery-preview-pages').append(figure);
   try{
     const img=new Image();
     img.alt=studioText(v.name||"page_design_2");
     img.src=await templateImageSource(item,v,api,galleryCanvasImage);
     await img.decode();
     if(!d.open)return;
     const label=document.createElement('figcaption');label.textContent=img.alt;
     figure.replaceChildren(img,label);
   }catch(error){figure.textContent=studioErrorMessage(error,studioText("this_page_preview_is_unavailable"));}
 });

}
async function galleryCanvasImage(page,webp=false){
 await window.mutyRemote?.ensureCanvas();
 const width=webp?Math.min(640,Math.round(1280*page.canvas.width/page.canvas.height)):360;
 const canvas=new fabric.StaticCanvas(document.createElement('canvas'),{width,height:Math.round(width*page.canvas.height/page.canvas.width),enableRetinaScaling:false});
 try{
   await createCanvasRuntime(fabric).load(canvas,page.canvas,ref=>Promise.resolve(page.assets[JSON.stringify(ref)]),{autoplay:false,decodeMotion:false});
   canvas.setZoom(width/page.canvas.width);canvas.renderAll();
   if(!webp)return canvas.toDataURL({format:'png'});
   const el=canvas.getElement();
   const url=el.toDataURL('image/webp',.84);
   return url.length<=350000||url.startsWith('data:image/png;')?url:el.toDataURL('image/webp',.65);
 }finally{await canvas.dispose();}
}
function openTemplateImport(onSaved){
 const importer=Object.create(CanvasTemplateLibrary.prototype);
 importer.e={api,project:{},esc:escape,dialog:document.body,error:error=>toast(studioErrorMessage(error)),lockedJob:()=>false};
 importer.dialogs=new Set();
 importer.thumbnail=galleryCanvasImage;
 importer.openImport(onSaved);
}
function openGalleryImport(){
 openTemplateImport(async()=>{
   state.galleryTab='mine';state.galleryQuery='';state.galleryRatio=null;state.galleryPages=null;
   if(state.workspace==='templates')render();
 });
}
function templateSourceButtons(selected='recommended',attribute){
 return [['recommended','recommended'],['mine','my_templates'],['favorites','favorites']].map(([tab,label])=>{
   const active=tab===selected;
   return `<button type="button" ${attribute}="${tab}" class="${active?'active':''}" aria-pressed="${active}">${studioHtml(label)}</button>`;
 }).join('');
}
function galleryScreen(){return `<section class="gallery-workspace"><header class="workspace-heading"><div class="workspace-title-storage"><h1>${studioHtml("template_library")}</h1>${state.galleryTab==='mine'?localStorageHint():''}</div><button type="button" id="gallery-add-template" class="tpl-add-trigger">${CanvasTools.icon("plus")}<span>${studioHtml("add_template")}</span></button></header><div class="gallery-tools"><div role="group" aria-label="${studioHtml("template_source")}">${templateSourceButtons(state.galleryTab,"data-gallery-tab")}</div><div class="gallery-filters">${templatePageFilter("gallery-pages",state.galleryPages)}${templateRatioPicker("gallery-ratio",state.galleryRatio)}</div><form id="gallery-search">${searchField(`<input type="search" id="gallery-query" placeholder="${studioHtml("search_templates")}" value="${escape(state.galleryQuery||'')}">`,!!state.galleryQuery)}<button>${studioHtml("search")}</button></form></div><div id="standalone-gallery"></div></section>`;}
async function openReferenceLibrary(){
 const d=document.createElement('dialog');
 d.className='reference-dialog';
 d.setAttribute('aria-labelledby','reference-library-title');
 bindDialogBackdrop(d);
 const query=state.referenceQuery||'';
 d.innerHTML=`<header class="reference-library-heading">
   <h2 id="reference-library-title">${studioHtml("pick_a_reference_template")}</h2>
   <button type="button" id="reference-add-template" class="tpl-add-trigger">${CanvasTools.icon("plus")}<span>${studioHtml("add_template")}</span></button>
   <button type="button" data-close-reference autofocus aria-label="${studioHtml("close")}">×</button>
   <div class="reference-library-toolbar">
     <div class="reference-library-tabs" role="group" aria-label="${studioHtml("template_source")}">${templateSourceButtons(state.referenceTab,"data-reference-tab")}</div>
     <div class="reference-library-controls">
       ${templatePageFilter("reference-pages",state.referencePages,"reference_template_page_count")}${templateRatioPicker("reference-ratio",state.referenceRatio)}
       <form>${searchField(`<input type="search" placeholder="${studioHtml("search_templates")}" aria-label="${studioHtml("search_templates")}" value="${escape(query)}">`,!!query)}<button type="submit">${studioHtml("search")}</button></form>
     </div>
   </div>
 </header><div data-reference-list></div>`;
 document.body.append(d);
 const list=d.querySelector('[data-reference-list]');
 const load=(refreshCloud=false)=>templateGallery(list,{select:true,refreshCloud});
 const pages=d.querySelector('#reference-pages'),ratio=d.querySelector('#reference-ratio');
 const bindFilters=()=>{
   bindTemplatePageFilter(pages,value=>{state.referencePages=value==='all'?null:value;void load();});
   bindTemplateRatioFilter(ratio,value=>{state.referenceRatio=value==='all'?null:value;void load();});
 };
 bindFilters();
 const tabs=d.querySelectorAll('[data-reference-tab]');
 const selectTab=selected=>{
   state.referenceTab=selected;
   for(const tab of tabs){
     const active=tab.dataset.referenceTab===selected;
     tab.classList.toggle('active',active);
     tab.setAttribute('aria-pressed',String(active));
   }
 };
 for(const button of tabs)button.onclick=()=>{
   if(button.classList.contains('active'))return;
   selectTab(button.dataset.referenceTab);
   void load();
 };
 const search=d.querySelector('form'),searchInput=search.querySelector('input');
 search.onsubmit=event=>{
   event.preventDefault();
   state.referenceQuery=searchInput.value;
   void load(true);
 };
 d.querySelector('#reference-add-template').onclick=()=>openTemplateImport(async()=>{
   if(!d.open)return;
   state.referenceQuery=searchInput.value='';
   state.referenceRatio=state.referencePages=null;
   pages.innerHTML=templatePageFilterOptions();
   ratio.value='all';
   syncSearchClear(searchInput);
   bindFilters();
   selectTab('mine');
   await load();
 });
 d.querySelector('[data-close-reference]').onclick=()=>d.close();
 d.onclose=()=>d.remove();
 d.showModal();
 await load(true);
}
async function persistCreationIdea(){
 if(state.step!==0||!document.querySelector('#creation-idea'))return;
 const prompt=(state.idea??document.querySelector('#creation-idea').value).trim();const attachments=state.imports.filter(x=>x.stageId&&x.status!=='done').map(x=>x.stageId);if(!prompt&&!attachments.length)return;
 const selection=creationPageSelection(),pageCountPreference=selection==='auto'?null:selection,templateId=state.referenceTemplate??state.project?.creation?.templateId??'';
 const saved=state.project?.creation,ratio=ideaCanvasRatio();
 if(state.project && (saved?.prompt??state.project.topic??'').trim()===prompt
   && (saved?.pageCountPreference===undefined?(saved?.pageCount??null):saved.pageCountPreference)===pageCountPreference && (saved?.templateId??'')===templateId && (saved?.ratio??'3:4')===ratio
   && JSON.stringify((saved?.attachments||[]).map(a=>a.id))===JSON.stringify(attachments))return;
 if(!state.project){const pending=state.imports;setProject(await api('creation_new'));state.imports=pending;}
 setProject(await api('creation_save',{id:state.project.id,revision:state.project.revision,prompt,pageCountPreference,templateId,attachments,ratio}));state.ideaRatio=null;await refreshList();
}
async function navigateWorkspace(view,{fromUrl=false}={}){
 if(view==='works'&&window.mutyRemote?.account&&!await window.mutyRemote.account.require('account'))return;
 if(state.voiceActive){toast(studioText("finish_or_cancel_dictation_first"));return;}
 if(collecting()||running()){toast(studioText("wait_for_the_current_task_to_finish_before"));return;}
 if(!window.mutyRemote?.account||window.mutyRemote.account.user()||state.project)await persistCreationIdea();if(state.step===2&&inlineCanvas)await commitEdits();if(state.step===1&&state.project?.outline&&state.outlineEditing)await persistOutline();
 if(view==='works'&&(state.projectsPartial||state.homeProjectsPending||state.homeProjectsFailed)){
   state.homeProjectsPending=false;
   await refreshList();
   state.homeProjectsFailed=false;
 }
 state.entryMode='project';state.entryTask=null;
 state.workspace=view==='create'?null:view;
 if(window.mutyRemote?.browserMode&&!fromUrl)writeWorkspaceUrl(view,view==='templates'?state.galleryTab||'recommended':null);
 if(view==='create'){state.project=null;state.idea='';state.ideaPages=null;state.ideaRatio=null;state.referenceTemplate='';state.referenceTemplateName='';state.imports=[];state.step=0;state.error='';}
 render();
}
async function changeWorkspaceLanguage(language) {
  if (language === studioLanguage()) return;
  if (state.voiceActive) return toast(studioText("finish_or_cancel_dictation_first"));
  if (state.busy || collecting() || running() || xhsRunning()) return toast(studioText("wait_for_the_current_task_to_finish_before"));
  await perform(async () => {
    if (state.step === 2) await commitEdits();
    if (state.step === 1 && state.project?.outline && state.outlineEditing) await persistOutline();
    await setStudioLanguage(language);
    inlineCanvasProjectId = null;
  });
  [...root.querySelectorAll('.studio-language, [data-workspace-settings]')].find(button => button.getClientRects().length)?.focus();
}

let accountPopup,accountAnchor,accountCloseTimer,accountPinned=false;
const membershipLabels={free:'Free',plus:'Plus',pro:'Pro'};
function closeAccountPopup(){
 clearTimeout(accountCloseTimer);
 if(accountPopup?.matches(':popover-open'))accountPopup.hidePopover();
 accountAnchor?.setAttribute('aria-expanded','false');
 accountPinned=false;
}
function scheduleAccountClose(){
 clearTimeout(accountCloseTimer);
 if(!accountPinned)accountCloseTimer=setTimeout(closeAccountPopup,180);
}
function fillAccountPopup(popup,user,member){
 const name=user.user_metadata?.display_name||user.user_metadata?.full_name||user.email||studioText("account");
 const plan=membershipLabels[member?.plan];
 const count=new Intl.NumberFormat(studioLanguage(),{maximumFractionDigits:1});
 const storage=bytes=>{
  const gb=Number(bytes)/1e9;
  return count.format(gb>=1?gb:gb*1000)+(gb>=1?' GB':' MB');
 };
 popup.querySelector('[data-account-initial]').textContent=Array.from(name)[0].toUpperCase();
 popup.querySelector('[data-account-name]').textContent=name;
 const email=popup.querySelector('[data-account-email]');
 email.textContent=user.email||'';
 email.title=user.email||'';
 popup.querySelector('[data-account-plan]').textContent=plan||'…';
 const upgrade=popup.querySelector('[data-account-upgrade]');
 const billingEnabled=window.mutyMembership?.billingEnabled!==false;
 upgrade.hidden=!billingEnabled;
 upgrade.textContent=studioText(member?.plan==='pro'?"view_plans":"upgrade");
 popup.querySelector('[data-billing]').hidden=!billingEnabled||!member||member.plan==='free';
 popup.querySelector('[data-account-credits]').textContent=member?
   (member.credits?count.format(member.remaining):studioText("use_your_own_ai")):'…';
 popup.querySelector('[data-account-storage]').textContent=member?
   storage(member.used_bytes)+' / '+storage(member.storage_limit):'…';
}
function positionAccountPopup(popup,button){
 const rail=button.closest('.sidebar')?.getBoundingClientRect();
 const mobileBar=button.closest('.mobile-language');
 const mobileBottom=mobileBar?.getBoundingClientRect().bottom;
 if(mobileBottom)popup.style.maxHeight=Math.max(64,innerHeight-mobileBottom-14)+'px';
 const anchor=button.getBoundingClientRect(),box=popup.getBoundingClientRect();
 if(rail){
   popup.style.left=(rail.left+8)+'px';
   popup.style.top=Math.max(8,anchor.top-box.height-6)+'px';
 }else if(mobileBar){
   popup.style.left=Math.max(8,Math.min(anchor.right-box.width,innerWidth-box.width-8))+'px';
   popup.style.top=(mobileBottom+6)+'px';
 }
}
function openAccountPopup(button,user,focus){
 clearTimeout(accountCloseTimer);
 if(accountAnchor!==button||!accountPopup?.matches(':popover-open')){
   closeAccountPopup();
   accountPopup?.remove();
   const popup=document.createElement('div');
   popup.id='workspace-account-popup';
   popup.className='workspace-account-popup';
   popup.setAttribute('popover','auto');
   popup.setAttribute('aria-label',studioText("account"));
   popup.innerHTML=`
    <div class="account-popup-identity"><span aria-hidden="true" data-account-initial></span><div><strong data-account-name></strong><small data-account-email></small></div></div>
    <section class="account-popup-usage"><header><strong data-account-plan></strong><a data-account-upgrade></a></header>
      <dl><div><dt>${studioHtml("ai_credits")}</dt><dd data-account-credits></dd></div>
          <div><dt>${studioHtml("storage")}</dt><dd data-account-storage></dd></div></dl>
    </section>
    <div class="account-popup-actions">
      <button type="button" data-billing hidden>${studioHtml("manage_billing")}</button>
      <button type="button" data-settings>${sidebarIcon('settings')}${studioHtml("settings")}</button>
      <button type="button" data-signout>${studioHtml("sign_out")}</button>
    </div>`;
   popup.querySelector('a').href=window.mutyMembership.url;
   if(window.mutyRemote?.sendToHost){popup.querySelector('a').target='_blank';popup.querySelector('a').rel='noopener';}
   popup.querySelector('[data-settings]').onclick=()=>{
     closeAccountPopup();
     button.focus();
     void openWorkspaceSettings({section:'general'}).catch(error=>toast(error.message));
   };
   const billing=popup.querySelector('[data-billing]');
   billing.onclick=async()=>{
     billing.disabled=true;
     try{
       const {url}=await window.mutyMembership.request('billing_link',{plan:'manage'});
       if(window.mutyRemote?.sendToHost)await window.mutyRemote.openLink(url);else location.assign(url);
     }catch(error){toast(error.message);billing.disabled=false;}
   };
   const signOut=popup.querySelector('[data-signout]');
   if(window.mutyRemote.account.connectionHint)signOut.textContent=studioText("manage_plugin_connection");
   signOut.onclick=async()=>{
     signOut.disabled=true;
     try{if(window.mutyRemote.account.connectionHint){toast(studioText(window.mutyRemote.account.connectionHint));signOut.disabled=false;}else await window.mutyRemote.account.signOut();}
     catch(error){toast(error.message);signOut.disabled=false;}
   };
   popup.onkeydown=event=>{
     if(event.key!=='Escape')return;
     event.preventDefault();
     closeAccountPopup();
     button.focus();
   };
   popup.onpointerenter=()=>clearTimeout(accountCloseTimer);
   popup.onpointerleave=scheduleAccountClose;
   popup.addEventListener('toggle',()=>{
     if(!popup.matches(':popover-open')&&accountPopup===popup){
       closeAccountPopup();
     }
   });
   document.body.append(popup);
   accountPopup=popup;
   accountAnchor=button;
   accountPinned=false;
   fillAccountPopup(popup,user,window.mutyMembership.current());
   popup.showPopover();
   button.setAttribute('aria-expanded','true');
   positionAccountPopup(popup,button);
   void window.mutyMembership.summary().catch(()=>{});
 }
 if(focus){accountPinned=true;accountPopup.querySelector('[data-settings]').focus();}
}
function bindAccountButtons(){
 const service=window.mutyMembership;
 const user=window.mutyRemote?.account?.user();
 if(accountAnchor&&(!accountAnchor.isConnected||!user))closeAccountPopup();
 const member=service?.current();
 const label=membershipLabels[member?.plan];
 if(user&&accountPopup?.matches(':popover-open')){
   fillAccountPopup(accountPopup,user,member);
   positionAccountPopup(accountPopup,accountAnchor);
 }
 for(const button of root.querySelectorAll('[data-remote-account]')){
   const canOpen=Boolean(user&&service&&typeof HTMLElement.prototype.showPopover==='function');
   button.onclick=()=>{
     if(!canOpen){
       if(service&&!user)void service.login().catch(error=>toast(error.message));
       else void openWorkspaceSettings({section:'general'}).catch(error=>toast(error.message));
       return;
     }
     if(accountPinned&&accountAnchor===button&&accountPopup?.matches(':popover-open'))closeAccountPopup();
     else openAccountPopup(button,user,true);
   };
   if(canOpen){
     button.setAttribute('aria-controls','workspace-account-popup');
     button.setAttribute('aria-expanded',String(button===accountAnchor&&accountPopup?.matches(':popover-open')));
     button.onpointerenter=event=>{if(event.pointerType==='mouse')openAccountPopup(button,user,false);};
     button.onpointerleave=scheduleAccountClose;
     button.removeAttribute('title');
   }
   const badge=button.querySelector('[data-plan-badge]');
   badge.hidden=!label;
   badge.textContent=label||'';
   badge.dataset.plan=member?.plan||'';
 }
}
function bindWorkspace(){
 const modes=root.querySelector('.sidebar #creation-modes');
 if(modes){
   root.querySelector(':scope > #creation-modes')?.remove();
   root.append(modes);
   modes.onbeforetoggle=event=>{
     if(event.newState!=='open')return;
     const trigger=event.source||[...root.querySelectorAll('[popovertarget=creation-modes]')].find(button=>button.getClientRects().length);
     if(!trigger)return;
     const anchor=trigger.getBoundingClientRect();
     modes.style.top=Math.min(anchor.bottom+4,window.innerHeight-150)+'px';
     modes.style.left=Math.max(4,Math.min(anchor.left,window.innerWidth-212))+'px';
   };
   modes.onclick=()=>modes.hidePopover();
   on('guest-new-design','click',()=>openGuestDesign());
 }
 bindWorkspaceSettings();
 for(const button of root.querySelectorAll('.studio-language'))bindStudioLanguagePicker(button,changeWorkspaceLanguage);
 bindAccountButtons();
 on('open-local-storage','click',async e=>{const b=e.currentTarget;b.disabled=true;try{await api('reveal_storage');}catch(error){toast(error.message);}finally{b.disabled=false;}});
 on('works-manage','click',()=>openProjectManager().catch(e=>toast(e.message)));
 for(const b of document.querySelectorAll('[data-workspace]'))b.onclick=()=>navigateWorkspace(b.dataset.workspace).catch(e=>toast(e.message));
 on('works-query','input',e=>{document.querySelectorAll('[data-work-name]').forEach(c=>c.hidden=!c.dataset.workName.includes(e.target.value.toLowerCase()));});
 const gallery=document.querySelector('#standalone-gallery');if(gallery){on('gallery-add-template','click',openGalleryImport);for(const [id,key] of [['gallery-pages','galleryPages'],['gallery-ratio','galleryRatio']]){const el=document.getElementById(id),apply=value=>{state[key]=value==='all'?null:value;void templateGallery(gallery);};if(id==='gallery-ratio')bindTemplateRatioFilter(el,apply);else bindTemplatePageFilter(el,apply);}void templateGallery(gallery);for(const b of document.querySelectorAll('[data-gallery-tab]'))b.onclick=()=>{state.galleryTab=b.dataset.galleryTab;if(window.mutyRemote?.browserMode)writeWorkspaceUrl('templates',state.galleryTab);render();};on('gallery-search','submit',e=>{e.preventDefault();state.galleryQuery=document.querySelector('#gallery-query').value;void templateGallery(gallery,{refreshCloud:true});});}
}

function bindWorkPreviews(scope=document){
  const covers=scope.querySelectorAll('[data-work-preview]');
  if(!covers.length)return;
  const show=(target,src)=>{
    if(!target?.isConnected)return;
    const img=document.createElement('img');
    img.src=src;
    img.alt=target.parentElement.querySelector('strong')?.textContent||'';
    target.replaceChildren(img);
  };
  async function renderLocalCover(target){
    try{
      const project=await api('get',{id:target.dataset.workPreview});
      const page=project.draft?.slides[0]?.canvas;
      if(!page||!target.isConnected)return;
      await window.mutyRemote?.ensureCanvas();
      if(!target.isConnected)return;
      const canvas=new fabric.StaticCanvas(document.createElement('canvas'),{
        width:300,height:Math.round(300*page.height/page.width),enableRetinaScaling:false,
      });
      try{
        await createCanvasRuntime(fabric).load(canvas,page,ref=>api('canvas_asset',{id:project.id,assetRef:ref}));
        canvas.setZoom(300/page.width);
        canvas.renderAll();
        show(target,canvas.toDataURL({format:'png'}));
      }finally{await canvas.dispose();}
    }catch{}
  }
  const load=window.mutyRemote?.loadWorkCovers;
  const observer=new IntersectionObserver(entries=>{
    const batch=new Map();
    for(const entry of entries){
      if(!entry.isIntersecting)continue;
      const {target}=entry;
      observer.unobserve(target);
      if(load&&target.dataset.coverVersion){
        batch.set(target.dataset.workPreview,target);
      }else void renderLocalCover(target);
    }
    if(batch.size){
      const requests=[...batch].map(([id,target])=>({id,version:target.dataset.coverVersion}));
      void load(requests,({id},src)=>show(batch.get(id),src)).catch(()=>{});
    }
  },{rootMargin:'100px'});
  covers.forEach(el=>observer.observe(el));
}

function bindCreationRecents(){
  const holder=document.getElementById('creation-recent-list');
  if(!holder)return;
  bindStarterTemplates(holder);
  on('home-browse-templates','click',()=>openReferenceLibrary());
  on('retry-home-projects','click',()=>void loadHomeProjects());
}
function updateHomeProjects(){
  const sidebarList=document.getElementById('sidebar-recent');
  if(sidebarList)sidebarList.innerHTML=sidebarRecentProjects();
  const holder=document.getElementById('creation-recent-list');
  if(holder){
    holder.innerHTML=creationRecentDesigns();
    const works=holder.querySelector('[data-workspace="works"]');
    if(works)works.onclick=()=>navigateWorkspace('works').catch(error=>toast(error.message));
    bindCreationRecents();
    bindWorkPreviews(holder);
  }
  bindProjectNavigation();
}

let homeProjectLoad;
function loadHomeProjects(){
  if(homeProjectLoad)return homeProjectLoad;
  if(!state.homeProjectsPending){
    state.homeProjectsPending=true;
    state.homeProjectsFailed=false;
    updateHomeProjects();
  }
  homeProjectLoad=refreshList({recent:!!window.mutyRemote}).catch(()=>{
    state.homeProjectsFailed=true;
  }).finally(()=>{
    state.homeProjectsPending=false;
    homeProjectLoad=null;
    updateHomeProjects();
  });
  return homeProjectLoad;
}

function projectHeading() {
  const navigation = `<div class="project-navigation">${steps()}</div>`;
  if (state.step === 0) return navigation;
  return `<div class="page-heading ${state.step === 2 && state.init.canvasSupport ? 'canvas-project-heading' : ''}"><div class="eyebrow">CONTENT PROJECT</div><div class="project-title-line"><h1>${escape(state.project.name)}</h1><details class="project-rename"><summary aria-label="${studioHtml("rename_project")}" title="${studioHtml("rename_project")}">${'<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="m15 5 4 4M4 20l4-1L20 7a2.8 2.8 0 0 0-4-4L4 15z"/></svg>'}</summary><div><label for="rename-name">${studioHtml("project_name")}</label><input id="rename-name" maxlength="120" value="${escape(state.project.name)}"><button id="save-project-name" class="small" ${state.busy || collecting() ? "disabled" : ""}>${studioHtml("save_name")}</button></div></details></div><p>${studioHtml("sources_files_items_items",{files:materialGroups().length,items:activeSources().length})}</p></div>${navigation}`;
}
const outlineExpressions={editorial:studioText("text_layout"),comparison:studioText("side_by_side_comparison"),flow:studioText("flowchart"),list:studioText("checklist"),photo:studioText("photo_story"),illustration:studioText("illustrated_explanation")};
function outlineMarkdown(slide,page){return page.markdown??`# ${slide.title}\n\n${slide.body}`;}
function markdownPreview(text){return text.split('\n').map(line=>{const safe=escape(line).replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>').replace(/\*([^*]+)\*/g,'<em>$1</em>');const h=safe.match(/^(#{1,4})\s+(.*)/);return h?`<h${h[1].length+1}>${h[2]}</h${h[1].length+1}>`:line.trim()?`<p>${safe.replace(/^[-*]\s+/,'• ')}</p>`:'<div class="md-space"></div>';}).join('');}
function outlineScreen(){const o=state.project.outline;
 return `<section class="outline-workspace"><header class="outline-heading"><div><div class="outline-title-row"><h2>${studioHtml("edit_outline_2")}</h2>${window.mutyRemote?.outlinePreference?`<label class="outline-auto-option"><input type="checkbox" id="outline-auto" ${window.mutyRemote.outlinePreference.enabled()?'checked':''}><span>${studioHtml("skip_outline_review_and_go_straight_to_canvas")}</span></label>`:''}</div><p>${studioHtml("edit_copy_and_artwork_notes_drag_the_handles")}</p></div><div class="row"><button id="outline-back" class="outline-icon-action" title="${studioHtml("back_to_idea")}" aria-label="${studioHtml("back_to_idea")}" ${disabled()}><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m10 5-7 7 7 7M3 12h18"/></svg></button><button id="outline-save" class="outline-icon-action" title="${studioHtml("save_outline")}" aria-label="${studioHtml("save_outline")}" ${disabled()}><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3h12l4 4v14H3V3h2Z"/><path d="M7 3v6h10V3M7 21v-8h10v8"/></svg></button><button id="outline-ai-focus" class="outline-ai-trigger" ${disabled()}>${studioHtml("revise_with_ai")}</button><button id="outline-next" class="primary" ${disabled()}>${savedOutlinePages()&&!state.outlineEditing?studioText("continue_design"):state.project.draft?.slides.some(s=>s.canvas)?studioText("rebuild_design_2"):state.project.job?.type==='outline-render'&&['failed','cancelled'].includes(state.project.job.status)?studioText("regenerate_design"):studioText("generate_editable_design")}</button></div></header><div class="outline-grid">${o.draft.slides.map((slide,i)=>{const editing=state.editOutlinePage===i,md=outlineMarkdown(slide,o.pages[i]);return `<article class="panel outline-page outline-simple" data-outline-page="${i}"><header><strong>P${i+1}</strong><span class="outline-kind">${({cover:studioText("cover"),summary:studioText("summary"),quiz:studioText("question"),answer:studioText("answer")})[slide.kind]||studioText("content")}</span><button data-outline-edit="${i}" aria-label="${studioHtml("edit_page_page_copy",{page:i+1})}" title="${studioHtml("edit_copy")}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path stroke-linecap="round" stroke-linejoin="round" d="m14.5 5.5 4 4M3.5 20.5l5-1L20 8a2.8 2.8 0 0 0-4-4L4.5 15.5z"/></svg></button><button draggable="${!disabled()}" data-outline-drag="${i}" aria-label="${studioHtml("drag_to_reorder_page_page",{page:i+1})}" title="${studioHtml("drag_to_reorder")}"><svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg></button><button data-outline-remove="${i}" aria-label="${studioHtml("delete_page_page",{page:i+1})}" ${o.pages.length===1||disabled()?'disabled':''}><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg></button></header><textarea data-field="markdown" class="outline-markdown" aria-label="${studioHtml("page_page_markdown_copy",{page:i+1})}" ${editing?'':'hidden'}>${escape(md)}</textarea><div class="outline-markdown-preview" data-edit-preview="${i}" tabindex="0" role="button" aria-label="${studioHtml("edit_page_page_copy",{page:i+1})}" ${editing?'hidden':''}>${markdownPreview(md)}</div><label class="outline-visual-label">${studioHtml("artwork_notes")}<textarea data-field="visual" maxlength="1200" rows="4" aria-label="${studioHtml("page_page_artwork_notes",{page:i+1})}">${escape(o.pages[i].visual)}</textarea></label></article>`;}).join('')}<button id="outline-add" class="outline-add-card" ${disabled()}>＋<span>${studioHtml("add_page_2")}</span></button></div>${o.researchSources?.length?`<details class="outline-research"><summary>${studioHtml("research_sources")}</summary><ul>${o.researchSources.filter(source=>/^https:\/\//i.test(source.url)).map(source=>`<li><a href="${escape(source.url)}" target="_blank" rel="noopener noreferrer">${escape(source.title)}</a></li>`).join('')}</ul></details>`:''}${state.project.outlineUndoAvailable?`<button id="outline-ai-undo" class="subtle small" ${disabled()}>${studioHtml("undo_ai_revision")}</button>`:''}</section>`;}
function readOutline(){
  const outline=structuredClone(state.project.outline);
  document.querySelectorAll('[data-outline-page]').forEach(card=>{
    const i=Number(card.dataset.outlinePage),page=outline.pages[i],slide=outline.draft.slides[i];
    const markdown=card.querySelector('[data-field="markdown"]').value,lines=markdown.trim().split('\n');
    slide.title=(lines.shift()||'').replace(/^#{1,6}\s*/,'').replace(/\*\*/g,'').trim();
    slide.body=lines.join('\n').trim().replace(/^#{1,6}\s*/gm,'').replace(/\*\*([^*]+)\*\*/g,'$1').replace(/\*([^*]+)\*/g,'$1');
    page.markdown=markdown;
    const visual=card.querySelector('[data-field="visual"]').value;
    if(visual!==page.visual){
      page.visual=visual;
      page.authorVisual=visual;
      delete page.artwork;
      delete page.artworkSourceId;
    }
  });
  return outline;
}
async function persistOutline(stage){const outline=readOutline();if(stage)outline.stage=stage;setProject(await api('outline_save',{id:state.project.id,revision:state.project.revision,outline}));state.outlineEditing=false;}
async function openOutlineAdjust(){
 if(running()||state.busy)return;
 const d=document.createElement('dialog');d.className='outline-adjust-dialog';d.innerHTML=`<header><div><h2>${studioHtml("revise_with_ai")}</h2><p>${studioHtml("revise_copy_page_count_and_artwork_notes_together")}</p></div><button data-close aria-label="${studioHtml("close")}">×</button></header><form><textarea maxlength="2000" rows="5" aria-label="${studioHtml("outline_instructions")}" placeholder="${studioHtml("e_g_use_three_pages_shorten_the_copy")}">${escape(state.outlineRequest||'')}</textarea><p data-error role="alert"></p><footer><button type="button" data-cancel>${studioHtml("cancel")}</button><button class="primary" type="submit">${studioHtml("revise_outline")}</button></footer></form>`;
 document.body.append(d);d.onclose=()=>d.remove();d.querySelector('[data-close]').onclick=()=>d.close();d.querySelector('[data-cancel]').onclick=()=>d.close();d.showModal();d.querySelector('textarea').focus();
 d.querySelector('form').onsubmit=async e=>{e.preventDefault();const instruction=d.querySelector('textarea').value.trim();if(!instruction){d.querySelector('[data-error]').textContent=studioText("enter_your_revision_instructions");return;}state.outlineRequest=instruction;const buttons=d.querySelectorAll('button');buttons.forEach(b=>b.disabled=true);try{await persistOutline('editing');setProject(await api('outline_revise',{id:state.project.id,revision:state.project.revision,instruction}),1);state.editOutlinePage=null;d.close();render();}catch(error){d.querySelector('[data-error]').textContent=studioText(error.message);buttons.forEach(b=>b.disabled=false);}};
}
function moveOutlinePage(o,from,to){if(from===to)return o;const [slide]=o.draft.slides.splice(from,1),[page]=o.pages.splice(from,1);o.draft.slides.splice(to,0,slide);o.pages.splice(to,0,page);return o;}
function bindOutline(){const workspace=document.querySelector('.outline-workspace');if(!workspace)return;on('outline-auto','change',e=>{try{window.mutyRemote.outlinePreference.set(e.target.checked);}catch{e.target.checked=window.mutyRemote.outlinePreference.enabled();}});
 workspace.oninput=e=>{if(['outline-auto','outline-ai-request'].includes(e.target.id))return;state.project.outline=readOutline();state.outlineEditing=true;const undo=document.querySelector('#outline-ai-undo');if(undo)undo.disabled=true;};
 on('outline-ai-focus','click',()=>openOutlineAdjust());
 on('outline-ai-undo','click',()=>perform(async()=>{if(state.outlineEditing)throw Error(studioText("save_your_outline_edits_first"));setProject(await api('outline_revise_undo',{id:state.project.id,revision:state.project.revision}),1);state.editOutlinePage=null;}));
 on('outline-ai-stop','click',()=>perform(async()=>{setProject(await api('cancel',{id:state.project.id,jobId:state.project.job.id}));}));
 for(const input of document.querySelectorAll('.outline-markdown'))input.onblur=()=>{state.project.outline=readOutline();state.editOutlinePage=null;const preview=input.closest('article').querySelector('.outline-markdown-preview');preview.innerHTML=markdownPreview(input.value);input.hidden=true;preview.hidden=false;};
 const saveOrder=o=>perform(async()=>{setProject(await api('outline_save',{id:state.project.id,revision:state.project.revision,outline:o}));state.outlineEditing=false;state.editOutlinePage=null;});
 on('outline-save','click',()=>perform(async()=>{await persistOutline();toast(studioText("outline_saved"));}));on('outline-back','click',()=>perform(async()=>{await persistOutline('editing');state.step=0;}));on('outline-next','click',()=>perform(async()=>{
   const resuming=savedOutlinePages()>0&&!state.outlineEditing;
   const rebuild=!!state.project.draft?.slides.some(s=>s.canvas);
   if(!resuming){
     if(rebuild&&!await confirmOutlineRebuild())return;
     await persistOutline('design');
   }
   setProject(await api('outline_render',{id:state.project.id,revision:state.project.revision,rebuild}));
 }));
 for(const b of document.querySelectorAll('[data-outline-edit],[data-edit-preview]')){const edit=()=>{state.project.outline=readOutline();const i=Number(b.dataset.outlineEdit??b.dataset.editPreview);state.editOutlinePage=i;render();document.querySelector(`[data-outline-page="${i}"] .outline-markdown:not([hidden])`)?.focus();};b.onclick=edit;if(b.dataset.editPreview!==undefined)b.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();edit();}};}
 for(const b of document.querySelectorAll('[data-outline-remove]'))b.onclick=()=>{const o=readOutline(),i=Number(b.dataset.outlineRemove);o.draft.slides.splice(i,1);o.pages.splice(i,1);saveOrder(o);};
 on('outline-add','click',()=>{const o=readOutline();if(o.pages.length>=15){toast(studioText("an_outline_can_have_up_to_15_pages"));return;}o.draft.slides.push({kind:'content',title:studioText("new_page"),body:'',note:'',sourceIds:[],imageSourceId:null});o.pages.push({expression:'editorial',visual:''});saveOrder(o);});
 for(const handle of document.querySelectorAll('[data-outline-drag]')){handle.ondragstart=e=>{state.outlineDrag=Number(handle.dataset.outlineDrag);e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',handle.dataset.outlineDrag);handle.closest('article').classList.add('dragging');};handle.ondragend=()=>{state.outlineDrag=null;document.querySelectorAll('.outline-page').forEach(c=>c.classList.remove('dragging','drag-over'));};}
 for(const card of document.querySelectorAll('[data-outline-page]')){card.ondragover=e=>{if(state.outlineDrag==null||disabled())return;e.preventDefault();card.classList.add('drag-over');};card.ondragleave=()=>card.classList.remove('drag-over');card.ondrop=e=>{if(state.outlineDrag==null||disabled())return;e.preventDefault();saveOrder(moveOutlinePage(readOutline(),state.outlineDrag,Number(card.dataset.outlinePage)));state.outlineDrag=null;};}
}

function currentTheme() { return state.project.draft.design?.theme || "classic"; }
function designComparison() {
  return `<dialog id="design-comparison"><div class="comparison-heading"><div><span class="eyebrow">SAME CONTENT, DIFFERENT EXPRESSION</span><h2>${studioHtml("choose_a_design_direction")}</h2><p>${studioHtml("each_option_previews_the_same_cover_and_copy")}</p></div><button id="close-design-comparison" class="subtle" aria-label="${studioHtml("close_design_comparison")}">✕</button></div><div class="comparison-grid">${(state.designOptions || []).map((option) => `<button class="comparison-card ${currentTheme() === option.id ? "active" : ""}" data-theme="${option.id}" ${disabled() || (option.error ? "disabled" : "")}><div class="comparison-pages">${option.images.map((item) => `<img src="${item.dataUrl}" alt="${studioHtml(option.name)} · ${studioHtml("page_page_3",{page:item.index+1})}">`).join("")}</div><strong>${studioHtml(option.name)}</strong><p>${studioHtml(option.error || option.description)}</p><span>${currentTheme() === option.id ? studioText("current_style") : studioText("use_this_design")}</span></button>`).join("")}</div><p class="comparison-note">${studioHtml("you_can_adjust_the_colors_fonts_and_page")}</p></dialog>`;
}
function designPanel() {
  const catalog = state.init.designCatalog;
  if (!catalog) return `<p>${studioHtml("design_options_are_unavailable_reopen_the_studio")}</p>`;
  const design = state.project.draft.design || {};
  return `<div class="design-intro"><span class="eyebrow">DESIGN DIRECTION</span><h2>${studioHtml("find_a_look_for_your_project")}</h2><p>${studioHtml("compare_three_looks_using_your_own_copy_changing")}</p></div><button id="compare-designs" class="small compare-designs" ${disabled()}>${studioHtml("compare_designs")}</button><div class="theme-options" aria-label="${studioHtml("project_style")}">${catalog.themes.map((theme) => {
    const option = state.designOptions?.find((item) => item.id === theme.id);
    return `<button class="theme-option ${currentTheme() === theme.id ? "active" : ""}" data-theme="${theme.id}" aria-pressed="${currentTheme() === theme.id}" ${disabled() || (option?.error ? "disabled" : "")}><span class="theme-previews">${option?.images?.length ? option.images.map((item) => `<img src="${item.dataUrl}" alt="${studioHtml(theme.name)} · ${studioHtml("page_page_3",{page:item.index+1})}">`).join("") : `<span class="theme-placeholder">${option?.error ? studioText("copy_needs_adjustment") : studioText("preparing_preview")}</span>`}</span><span class="theme-name">${studioHtml(theme.name)}<i>${currentTheme() === theme.id ? studioText("selected") : studioText("select")}</i></span><span class="theme-description">${studioHtml(option?.error || theme.description)}</span></button>`;
  }).join("")}</div><div class="row between"><button id="classic-theme" class="subtle small" ${disabled()}>${currentTheme() === "classic" ? studioText("using_classic_cards") : studioText("use_classic_cards")}</button><button id="refresh-designs" class="subtle small" ${disabled()}>${studioHtml("refresh_preview")}</button></div><label class="field">${studioHtml("project_colors")}</label><div class="palette-options">${catalog.palettes.map((item) => `<button data-palette="${item.id}" class="palette-option ${(design.palette || "original") === item.id ? "active" : ""}" aria-pressed="${(design.palette || "original") === item.id}" ${disabled()}><i style="background:${item.color}"></i>${studioHtml(item.name)}</button>`).join("")}</div><label class="field" for="design-font">${studioHtml("title_font")}</label><select id="design-font"><option value="" ${!design.font ? "selected" : ""}>${studioHtml("use_style_default")}</option><option value="sans" ${design.font === "sans" ? "selected" : ""}>${studioHtml("modern_sans")}</option><option value="serif" ${design.font === "serif" ? "selected" : ""}>${studioHtml("humanist_serif")}</option></select><div class="design-help">${studioHtml("choose_a_project_style_then_customize_each_page")}</div>`;
}
function pageDesignControls(slide) {
  if (!state.init.designCatalog) return "";
  const design = slide.design || {};
  return `<div class="page-design"><div class="section-label">${studioHtml("page_design")} <span>${studioHtml("only_affects_page_page",{page:state.slide+1})}</span></div><label class="field" for="page-layout">${studioHtml("page_layout")}</label><select id="page-layout">${state.init.designCatalog.layouts.map((item) => `<option value="${item.id}" ${(design.layout || "auto") === item.id ? "selected" : ""}>${studioHtml(item.name)} · ${studioHtml(item.description)}</option>`).join("")}</select><div class="background-settings"><label class="field" for="page-background">${studioHtml("card_background")}</label><select id="page-background">${[["theme", studioText("use_project_style")], ["solid", studioText("solid_color")], ["paper", studioText("notebook_paper")], ["grid", studioText("grid_paper")], ["gradient", studioText("soft_gradient")], ["image", studioText("custom_image")]].map(([value, name]) => `<option value="${value}" ${(design.background || "theme") === value ? "selected" : ""}>${name}</option>`).join("")}</select>${design.background === "solid" ? `<label class="color-field" for="background-color"><input type="color" id="background-color" value="${design.backgroundColor || "#f8f7f1"}">${studioHtml("choose_background_color")}</label>` : ""}${design.background === "image" ? `<label class="field" for="background-asset">${studioHtml("uploaded_background")}</label><select id="background-asset"><option value="">${studioHtml("choose_image")}</option>${(state.project.designAssets || []).map((asset) => `<option value="${asset.id}" ${design.backgroundAssetId === asset.id ? "selected" : ""}>${escape(asset.name)}</option>`).join("")}</select>` : ""}<button id="upload-background" class="small" ${disabled()}>${studioHtml("upload_background")}</button><input id="background-file" class="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp" aria-label="${studioHtml("upload_background_image")}"><p class="hint">${studioHtml("text_remains_editable_the_image_fills_the_background")}</p></div></div>`;
}
function editorScreen() {
  if (usesCanvasEditor()) return `<div id="canvas-editor-host" aria-live="polite"><div class="initial-loading">${studioHtml("preparing_editable_layers")}</div></div>`;
  const draft = state.project.draft;
  state.slide = Math.min(state.slide, draft.slides.length - 1);
  const slide = draft.slides[state.slide];
  const preview = state.previews[state.slide];
  const sources = slide.sourceIds.map((id) => state.project.sources.find((source) => source.id === id)).filter(Boolean);
  const history = state.project.editHistory || {};

  return `<div class="stage-heading editor-heading"><div><h2>${studioHtml("edit_design")}</h2><p>${studioHtml("choose_a_visual_style_then_set_the_layout")}</p></div><div class="history-actions"><button id="undo-edit" class="small" title="${studioHtml(state.dirty ? "discard_unapplied_edits" : history.undoLabel || "")}" ${disabled() || (!state.dirty && !history.canUndo ? "disabled" : "")}>${studioHtml("undo")}</button><button id="redo-edit" class="small" title="${studioHtml(history.redoLabel || "")}" ${disabled() || (!state.localRedo && !history.canRedo ? "disabled" : "")}>${studioHtml("redo")}</button><button id="restore-design" class="subtle small" title="${studioHtml("restore_the_original_draft_this_can_be_undone")}" ${disabled() || (!history.canRestore && !state.dirty ? "disabled" : "")}>${studioHtml("restore_original_draft")}</button></div></div><div class="editor-layout"><section class="canvas-column"><div class="canvas-caption"><span>${studioHtml(state.init.designCatalog?.themes.find((item) => item.id === currentTheme())?.name || "classic_cards")} <span class="canvas-dot">·</span> ${studioHtml("page_page_3",{page:state.slide+1})}</span><button id="edit-canvas-text" class="subtle small" ${disabled()}>${studioHtml("edit_page_copy")}</button></div><div class="preview-area">${preview ? `<img id="main-preview" src="${preview.dataUrl}" alt="${studioHtml("preview_of_page_page_2",{page:state.slide+1})}">` : `<div class="preview-placeholder">${studioHtml("preparing_the_preview")}</div>`}<div class="thumbnails">${state.previews.map((item) => `<button class="thumbnail ${item.index === state.slide ? "active" : ""}" data-slide="${item.index}" aria-label="${studioHtml("page_page_3",{page:item.index+1})}" ${disabled()}><img src="${item.dataUrl}" alt=""></button>`).join("")}</div></div><div class="slide-nav row"><span id="edit-status">${state.dirty ? studioText("unapplied_text_edits") : studioText("preview_up_to_date")}</span><div class="row"><button class="small" id="move-up" ${disabled() || (state.slide === 0 ? "disabled" : "")}>${studioHtml("move_earlier")}</button><button class="small" id="move-down" ${disabled() || (state.slide === draft.slides.length - 1 ? "disabled" : "")}>${studioHtml("move_later")}</button></div></div></section><section class="panel editor-panel"><div class="editor-toolbar"><div class="editor-tabs">${state.init.designCatalog ? `<button data-tab="design" class="${state.tab === "design" ? "active" : ""}">${studioHtml("project_design")}</button>` : ""}<button data-tab="page" class="${state.tab === "page" ? "active" : ""}">${studioHtml("current_page")}</button><button data-tab="copy" class="${state.tab === "copy" ? "active" : ""}">${studioHtml("post_copy")}</button></div><button class="subtle small" id="regenerate" ${disabled()}>${studioHtml("regenerate_all_pages")}</button></div>${state.tab === "design" ? designPanel() : editorFields(slide, sources, draft)}<div class="actions editor-apply"><button id="apply-edit" ${disabled()}>${studioHtml("apply_refresh_preview")}</button></div></section></div>${state.designCompare ? designComparison() : ""}<div class="stage-actions"><p>${studioHtml("design_changes_save_immediately_apply_text_edits_to")}</p><button id="to-delivery" class="primary" ${state.busy || running() ? "disabled" : ""}>${studioHtml("publish_export")}</button></div>`;
}
function editorFields(slide, sources, draft) {
  return state.tab !== "copy"
      ? `${pageDesignControls(slide)}<label class="field" for="slide-title">${studioHtml("page_title")}</label><textarea id="slide-title" rows="2" maxlength="60">${escape(slide.title)}</textarea><label class="field" for="slide-body">${studioHtml("page_copy")}</label><textarea id="slide-body" class="slide-body" maxlength="350">${escape(slide.body)}</textarea><label class="field" for="slide-note">${studioHtml("footer_note")}</label><input id="slide-note" maxlength="90" value="${escape(slide.note)}"><label class="field" for="slide-image">${studioHtml("artwork_2")}</label><select id="slide-image"><option value="">${studioHtml("text_only")}</option>${state.project.sources
          .filter((source) => source.images.length)
          .map(
            (source) =>
              `<option value="${source.id}" ${slide.imageSourceId === source.id ? "selected" : ""}>${escape(source.title)}</option>`,
          )
          .join(
            "",
          )}</select><div class="section-label">${studioHtml("page_sources")}</div>${sources.length ? sources.map((source) => `<details><summary>${escape(source.title)}</summary><div class="source-detail">${originLink(source)}${escape(source.content)}</div></details>`).join("") : `<div class="hint">${studioHtml("cover_or_editorial_page")}</div>`}`
      : `<label class="field" for="copy-title">${studioHtml("post_title")}</label><input id="copy-title" maxlength="40" value="${escape(draft.title)}"><div class="hint">${studioHtml("alternatives")} ${draft.alternatives.map(escape).join(" / ")}</div><label class="field" for="copy-body">${studioHtml("body")}</label><textarea id="copy-body" rows="10" maxlength="1500">${escape(draft.body)}</textarea><label class="field" for="copy-tags">${studioHtml("topics_separated_by_spaces")}</label><input id="copy-tags" value="${escape(draft.tags.map((tag) => "#" + tag).join(" "))}">`;
}

function deliveryScreen() {
  const draft = state.project.draft;
  const cover = state.previews[0];
  return `<div class="delivery-layout"><aside class="panel delivery-summary" aria-label="${studioHtml("project_summary")}"><h2>${studioHtml("project_summary")}</h2><div class="summary-content"><div class="summary-cover">${cover ? `<img src="${cover.dataUrl}" alt="${studioHtml("project_cover_preview")}">` : `<div class="summary-placeholder" role="status">${studioHtml(state.error?"cover_preview_unavailable":"loading_cover")}</div>`}<span>${studioHtml("pages_count_publish_in_this_order",{count:draft.slides.length})}</span></div><div class="summary-copy"><h3>${escape(draft.title)}</h3><p class="summary-excerpt">${escape(draft.body)}</p><div class="summary-tags">${draft.tags.map((tag) => `<span>#${escape(tag.replace(/^#+/, ""))}</span>`).join("")}</div><div class="delivery-copy-actions"><button id="edit-delivery-copy" class="subtle small" ${state.busy ? "disabled" : ""}>${studioHtml("edit_post_copy_2")}</button><button id="copy-text" class="subtle small">${studioHtml("copy_text")}</button></div></div></div></aside>${deliveryActions(state.project)}</div>`;
}
async function goToStep(step) {
  if (state.busy || running() || collecting() || step === state.step || !state.project) return;
  return perform(async () => {
    if (step === 1 && !state.project.outline) throw new Error(studioText("create_an_outline_first"));

    if (step >= 2 && !state.project.draft) throw new Error(studioText("generate_a_design_before_editing_or_publishing"));
    if (step === 3 && running()) throw new Error(studioText("wait_for_generation_to_finish_before_publishing_or"));
    if (state.step === 2) await commitEdits();
    else if(state.step===1&&state.project.outline&&!running())await persistOutline();
    else if (state.step === 0 && !xhsRunning()) await persistCreationIdea();
    // Rendering validates page length and assets; it does not upload or publish.
    if (step === 3 && !xhsRunning()) await refreshPreviews(true);
    else if (step === 2 && !usesCanvasEditor() && !state.previews.length) await refreshPreviews();
    if (step === 2 && state.tab === "design" && !xhsRunning()) await loadDesignOptions();
    state.entryMode='project';state.entryTask=null;state.entryRequest={workId:state.project.id,step:['idea','outline','canvas','export'][step]};
    state.workspace=null;
    state.step = step;
    window.scrollTo(0, 0);
  });
}
let inlineCanvas = null, inlineCanvasMount = null, inlineCanvasHost = null, inlineCanvasProjectId = null;
function placePreviewBack() {
  const back = document.querySelector('.back-preview');
  if (!back) return;
  back.textContent = '‹';
  back.setAttribute('aria-label', studioText("shared.zuru_ck_zur_vorschau"));
  back.title = studioText("shared.zuru_ck_zur_vorschau");
  const heading = root.querySelector('.workspace-heading');
  if (heading) { heading.classList.add('has-preview-back'); heading.prepend(back); }
}
function render() {
  if (!state.init) return;
  if(window.mutyRemote?.browserMode && !restoringView && new URL(location.href).searchParams.get('view')!=='settings' && window.mutyRemote?.account?.user() && !window.mutyRemote.account.workspace.has(state.project?.id) && !state.workspace && !['waiting','error'].includes(state.entryMode)){
    const target=new URL(location.href);
    if(state.project){
      target.searchParams.delete('view');target.searchParams.delete('tab');
      target.searchParams.set('work',state.project.id);
      target.searchParams.set('step',running()?'auto':['idea','outline','canvas','export'][state.step]||'auto');
    }else{target.searchParams.delete('work');target.searchParams.delete('step');}
    if(target.href!==location.href)history.replaceState(null,'',target.href);
  }
  const keepCanvas = !['progress','waiting','error'].includes(state.entryMode) && !state.workspace && state.step === 2 && state.project?.id === inlineCanvasProjectId && inlineCanvasHost?.isConnected;
  if (keepCanvas) {
    if (inlineCanvas) {
      inlineCanvas.externalBusy = xhsRunning() || state.busy;
      inlineCanvas.setJobUI(inlineCanvas.lockedJob());
      if (state.error) { inlineCanvas.error(state.errorDetail || state.error); state.error = ''; state.errorDetail = null; }
    }
    const heading = document.querySelector('#workflow-heading');
    if (heading && !heading.querySelector('.project-rename[open]')) {
      heading.innerHTML = projectHeading();
      bindStepNavigation();
    }
    return;
  }
  if (inlineCanvas || inlineCanvasMount) {
    inlineCanvas?.dispose().catch(() => {});
    inlineCanvas = null; inlineCanvasMount = null; inlineCanvasHost = null; inlineCanvasProjectId = null;
  }
  const project = state.project;
  const websiteHome = window.mutyRemote?.browserMode && !state.workspace && !project;
  const earlyInput=root.querySelector('#home-first-paint textarea');
  const restoreFocus=earlyInput && document.activeElement===earlyInput;
  if(earlyInput && !project && !state.workspace)state.idea=earlyInput.value;
  root.innerHTML = `<div class="shell ${state.sidebarCollapsed ? "sidebar-collapsed" : ""}">${sidebar()}<main class="main ${!state.workspace && state.project && state.step === 2 ? "editing-stage" : ""}"><header class="topbar"><span class="crumb">${studioHtml("workspace")} ${project ? studioText("design") : studioText("create_3")}</span><span class="badge">${window.mutyRemote?'Muty Design':studioHtml("codex_plugin_local_storage")}</span></header><div class="mobile-language${websiteHome?' home-actions':''}">${window.mutyRemote?.browserMode?`<button class="mobile-create-toggle" popovertarget="creation-modes" aria-label="${studioHtml("choose_creation_mode")}">${sidebarIcon('create')}${studioHtml("choose_creation_mode")} ⌄</button>`:''}${remoteAccountButton('mobile-account')}${workspaceSettingsButton()}${websiteHome?codexLauncher()+githubLink():''}</div><div id="workflow-heading">${!state.workspace && project ? projectHeading() : ""}</div>${state.error ? `<div class="error-banner" role="alert">${studioHtml(state.error)}</div>` : ""}${jobBanner()}<div id="attachment-processing-status">${attachmentProcessingBanner()}</div>${jobFailureBanner()}${['waiting','error'].includes(state.entryMode)?studioOpeningScreen():state.entryMode==='progress'?studioProgressScreen():state.workspace==='works'?worksScreen():state.workspace==='templates'?galleryScreen():!project || state.step === 0 ? creationScreen() : state.step === 1 ? (project.outline?outlineScreen():running()?outlineLoadingScreen():creationScreen()) : state.step === 2 ? editorScreen() : deliveryScreen()}</main></div>`;
  if(earlyInput && !project && !state.workspace){
    const input=root.querySelector('#creation-idea');
    if(input){
      input.replaceWith(earlyInput);
      earlyInput.id=input.id;
      if(restoreFocus)earlyInput.focus({preventScroll:true});
    }
  }
  bind();
  if(websiteHome)on("use-codex","click",showCodexChoice);
  if(window.mutyRemote?.browserMode && !state.workspace && !['waiting','error','progress'].includes(state.entryMode)
    && new URLSearchParams(location.search).get('view')!=='settings'){
    const stage=state.step===1&&!project?.outline&&!running()?0:state.step;
    const path=project ? ['/create/idea','/create/outline','/create/canvas','/create/export'][stage] : '/';
    window.mutyRemote.account?.reportPageView?.(path);
  }
  placePreviewBack();
  if (usesCanvasEditor()) {
    if (!state.workspace && state.step === 2 && project?.draft) void mountInlineCanvas();

  }
  if (project?.draft && state.step === 2 && document.querySelector("#apply-edit")) {
    const button = document.createElement("button");
    button.id = "regenerate-slide";
    button.textContent = studioText("rewrite_current_page");
    button.disabled = state.busy || running() || xhsRunning();
    document.querySelector("#apply-edit").before(button);
    button.onclick = () =>
      perform(async () => {
        await commitEdits();
        setProject(
          await api("regenerate_slide", {
            id: state.project.id,
            revision: state.project.revision,
            slideIndex: state.slide,
          }),
        );
      });
  }
  if (state.designCompare && document.querySelector("#design-comparison")) document.querySelector("#design-comparison").showModal();
  if (state.busy || running() || xhsRunning())
    document
      .querySelectorAll("main input, main textarea, main select")
      .forEach((el) => { if (!el.closest(".canvas-inline")) el.disabled = true; });
}
function refreshCollection() {
  refreshCreationAttachments();const progress=document.querySelector('#attachment-processing-status');if(progress)progress.innerHTML=attachmentProcessingBanner();
  const heading = document.querySelector("#workflow-heading");
  if (heading) {
    if (!heading.querySelector('.project-rename[open]')) heading.innerHTML = state.project ? projectHeading() : "";
    bindStepNavigation();
  }
}
function enqueueMaterials(items) {
  if (state.busy || running() || xhsRunning()) { toast(studioText("wait_for_the_current_task_to_finish_before_2")); return; }
  if (items.every(item => !item.action)) return stageCreationItems(items);
  for (const item of items) state.imports.push({ ...item, id: studioObjectId(), status: "queued", error: "" });
  refreshCollection();
  void processMaterialQueue();
}
let processingMaterials = false;
async function processMaterialQueue() {
  if (processingMaterials) return;
  processingMaterials = true;
  let updated = false;
  try {
    let item;
    while ((item = state.imports.find((entry) => entry.status === "queued"))) {
      item.status = "reading"; refreshCollection();
      try {
        const args = item.args;
        const previousCount = activeSources().length;
        const action = item.action || (state.project ? "add_sources" : "import");
        const project = await api(action, {
          ...args,
          ...(state.project ? { id: state.project.id, revision: state.project.revision } : {}),
        });
        state.project = project;
        item.status = "done";
        updated = true;
        if (action !== "remove_sources" && activeSources().length === previousCount) toast(studioText("this_source_is_already_attached"));
      } catch (error) {
        item.status = "failed"; item.error = error.message;
        if(error.code==='DEPENDENCY_CANCELLED'){
          for(const queued of state.imports.filter(x=>x.status==='queued'))queued.status=queued.stageId?'attached':'failed';
          break;
        }
      }
      refreshCollection();
    }
  } finally {
    processingMaterials = false;
    refreshCollection();
  }
  if (updated) {
    try {
      await refreshList();
      const sidebarEl = document.querySelector(".sidebar");
      if (sidebarEl) { sidebarEl.outerHTML = sidebar(); bindProjectNavigation(); bindWorkspace(); }
    } catch (error) { toast(error.message); }
  }
}
async function receiveDroppedFiles(item) {
  const files = item.files;
  const { uploadId } = await api("upload_begin", { files: files.map(({ path, file }) => ({ path, size: file.size })) });
  try {
    for (const { path, file } of files) {
      for (let offset = 0; offset < file.size; offset += 512 * 1024) {
        const bytes = new Uint8Array(await file.slice(offset, offset + 512 * 1024).arrayBuffer());
        let binary = "";
        for (let index = 0; index < bytes.length; index += 16384) binary += String.fromCharCode(...bytes.subarray(index, index + 16384));
        await api("upload_chunk", { uploadId, path, offset, data: btoa(binary) });
      }
    }
    return (await api("upload_finish", { uploadId })).paths;
  } catch (error) { await api("upload_cancel", { uploadId }).catch(() => {}); throw error; }
}
function queueBrowserFiles(entries) {
  const groups = new Map();
  for (const entry of entries) {
    const key = entry.path.includes("/") ? entry.path.split("/")[0] : entry.path;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry);
  }
  enqueueMaterials([...groups].map(([label, files]) => ({ label, files, kind: "local", args: {} })));
}
async function droppedEntries(transfer) {
  const result = [];
  async function visit(entry, prefix = "") {
    const name = `${prefix}${entry.name}`;
    if (entry.name.startsWith(".")) return;
    if (result.length >= 500) throw new Error(studioText("drag_up_to_500_files_at_a_time"));
    if (entry.isFile) result.push({ path: name, file: await new Promise((resolve, reject) => entry.file(resolve, reject)) });
    else if (entry.isDirectory) {
      const reader = entry.createReader();
      let children;
      while ((children = await new Promise((resolve, reject) => reader.readEntries(resolve, reject))).length) {
        for (const child of children) await visit(child, `${name}/`);
      }
    }
  }
  const items = Array.from(transfer.items || []);
  const entries = items.map((item) => item.webkitGetAsEntry?.()).filter(Boolean);
  if (entries.length) for (const entry of entries) await visit(entry);
  else for (const file of Array.from(transfer.files || [])) result.push({ path: file.webkitRelativePath || file.name, file });
  return result;
}
function bindAttachmentDrop() {
  on("drop-file-input", "change", (event) => {
    queueBrowserFiles(Array.from(event.target.files, file => ({ path: file.webkitRelativePath || file.name, file })));
    event.target.value = "";
  });
  const zone = document.querySelector(".materials-panel");
  zone?.addEventListener("dragover", (event) => { if (!event.dataTransfer.types.includes("Files")) return; event.preventDefault(); zone.classList.add("dragging"); });
  zone?.addEventListener("dragleave", (event) => { if (!zone.contains(event.relatedTarget)) zone.classList.remove("dragging"); });
  zone?.addEventListener("drop", async (event) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault(); zone.classList.remove("dragging");
    try {
      const files = await droppedEntries(event.dataTransfer);
      if (files.length) queueBrowserFiles(files);
    } catch (error) { toast(error.message); }
  });
}
function bindStepNavigation() {

  document.querySelectorAll("[data-step]").forEach((el) => { el.onclick = () => goToStep(Number(el.dataset.step)); });
  const saveName = document.querySelector('#save-project-name');
  if (saveName) {
    const details=document.querySelector('.project-rename'),input=document.querySelector('#rename-name');
    {
      details.ontoggle=()=>{if(details.open){input.focus();input.select();}};
      input.onkeydown=event=>{if(event.isComposing)return;if(event.key==='Escape'){event.preventDefault();input.value=state.project.name;details.removeAttribute('open');}if(event.key==='Enter'){event.preventDefault();saveName.click();}};
      input.onblur=()=>{if(details.open)saveName.click();};
    }
    saveName.disabled = state.busy || collecting() || running() || xhsRunning();
    saveName.onclick = () => {
      if (saveName.disabled) return;
      const name = document.querySelector('#rename-name').value.trim();
      if (!name) { toast(studioText("enter_a_project_name")); return; }
      if(name===state.project.name){document.querySelector('.project-rename')?.removeAttribute('open');return;}
      perform(async () => { await persistConfig({ name }); await refreshList(); document.querySelector(".project-rename")?.removeAttribute("open"); });
    };
  }
}
function confirmOutlineRebuild() {
  return projectActionDialog({
    title: studioText("rebuild_design"),
    message: studioText("rebuild_all_pages_from_this_outline_for_small"),
    confirmLabel: studioText("rebuild_design"),
  });
}
function projectActionDialog({title,message,name,confirmLabel=studioText("save"),danger=false}){
 return new Promise(resolve=>{const d=document.createElement('dialog');d.className='project-action-dialog';d.setAttribute('aria-label',title);d.innerHTML=`<form><h3>${escape(title)}</h3>${message?`<p>${escape(message)}</p>`:''}${name!==undefined?`<label>${studioHtml("project_name")}<input maxlength="120" required value="${escape(name)}"></label>`:''}<footer><button type="button" data-cancel>${studioHtml("cancel")}</button><button type="submit" class="${danger?'danger':'primary'}">${escape(confirmLabel)}</button></footer></form>`;document.body.append(d);let result=null;d.querySelector('[data-cancel]').onclick=()=>d.close();d.querySelector('form').onsubmit=e=>{e.preventDefault();const input=d.querySelector('input');if(input&&!input.value.trim()){input.focus();return;}result=input?input.value.trim():true;d.close();};d.addEventListener('close',()=>{d.remove();resolve(result);},{once:true});d.showModal();const input=d.querySelector('input');if(input){input.focus();input.select();}else d.querySelector('[data-cancel]').focus();});
}
async function renameManagedProject(id){
 const item=state.init.projects.find(p=>p.id===id);if(!item)return;const name=await projectActionDialog({title:studioText("rename_project"),name:item.name});if(name===null||!name.trim())return;
 if(id===state.project?.id)await commitEdits();const project=await api('project_rename',{id,name:name.trim()});if(id===state.project?.id){setProject(project);if(inlineCanvas)inlineCanvas.project=project;}await refreshList();updateProjectSidebar();render();
}
function updateProjectSidebar(){const side=document.querySelector('.sidebar');if(side){side.outerHTML=sidebar();bindProjectNavigation();bindWorkspaceSettings();}}
async function deleteManagedProjects(ids){
 if(collecting()||state.busy)throw Error(studioText("wait_for_the_current_action_to_finish"));if(!await projectActionDialog({title:studioText("delete_project_permanently"),message:`${studioText("permanently_delete_count_project_s_including_artwork_and",{count:ids.length})}`,confirmLabel:studioText("permanently_delete"),danger:true}))return;
 let failure;for(const id of ids){try{if(id===state.project?.id)await commitEdits();await api('project_delete',{id,confirmPermanent:true});if(id===state.project?.id){state.project=null;state.step=0;state.dirty=false;state.previews=[];}}catch(error){failure=error;break;}}
 await refreshList();if(state.workspace==='works'||!state.project)render();else updateProjectSidebar();if(failure)throw failure;
}
async function openProjectManager(){
 const d=document.createElement('dialog');d.className='project-manager';d.innerHTML=`<header><strong>${studioHtml("manage_projects")}</strong><button data-close aria-label="${studioHtml("close_project_management")}">×</button></header><div class="pm-tools">${searchField(`<input type="search" placeholder="${studioHtml("search_by_project_name")}" aria-label="${studioHtml("search_by_project_name")}">`)}<select aria-label="${studioHtml("sort_projects")}"><option value="updated">${studioHtml("recently_updated")}</option><option value="name">${studioHtml("name_2")}</option></select><button data-batch>${studioHtml("permanently_delete")}</button></div><p data-message role="status"></p><div data-list></div>`;document.body.append(d);d.querySelector('[data-close]').onclick=()=>d.close();d.addEventListener('close',()=>d.remove());d.showModal();let items=[],busy=false;
 const draw=()=>{const trash=false,q=d.querySelector('input').value.trim().toLowerCase();d.querySelector('[data-batch]').hidden=trash;const filtered=items.filter(p=>p.name.toLowerCase().includes(q));if(d.querySelector('select').value==='name')filtered.sort((a,b)=>a.name.localeCompare(b.name,'zh-CN'));d.querySelector('[data-list]').innerHTML=filtered.length?filtered.map(p=>`<article><input type="checkbox" data-pick="${p.id}" aria-label="${studioHtml("select_name",{name:p.name})}" ${trash?'hidden':''}><div><strong>${escape(p.name)}</strong><small>${trash?studioText("deleted"):studioText("updated")} ${escape((p.deletedAt||p.updatedAt||'').slice(0,10))}</small></div>${trash?`<button data-restore="${p.id}">${studioHtml("restore")}</button>`:`<button data-rename="${p.id}">${studioHtml("rename")}</button><button data-delete="${p.id}">${studioHtml("permanently_delete")}</button>`}</article>`).join(''):'<div class="pm-empty">'+(trash?studioText("trash_is_empty"):studioText("no_matching_projects"))+'</div>';};
 const reload=async()=>{items=listedWorks(await api('list'));draw();};
 const run=async fn=>{if(busy)return;busy=true;try{await fn();await refreshList();updateProjectSidebar();await reload();d.querySelector('[data-message]').textContent=studioText("done_2");}catch(e){d.querySelector('[data-message]').textContent=studioText(e.message);}finally{busy=false;}};
 d.querySelector('input').oninput=draw;d.querySelector('select').onchange=()=>run(reload);d.querySelector('[data-batch]').onclick=()=>{const ids=[...d.querySelectorAll('[data-pick]:checked')].map(b=>b.dataset.pick);if(ids.length)run(()=>deleteManagedProjects(ids));};d.querySelector('[data-list]').onclick=e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.rename)run(()=>renameManagedProject(b.dataset.rename));if(b.dataset.delete)run(()=>deleteManagedProjects([b.dataset.delete]));if(b.dataset.restore)run(()=>api('project_restore',{id:b.dataset.restore}));};await reload();
}
function closeProjectMenus(except=null){document.querySelectorAll('.project-menu[open]').forEach(menu=>{if(menu!==except)menu.removeAttribute('open');});}
function bindProjectMenuDismissal(){
 if(state.projectMenusBound)return;state.projectMenusBound=true;
 document.addEventListener('pointerdown',event=>{closeProjectMenus(event.target.closest?.('.project-menu'));});
 document.addEventListener('click',event=>{if(event.target.closest?.('[data-project-rename],[data-project-delete]'))closeProjectMenus();});
 document.addEventListener('toggle',event=>{if(event.target.matches?.('.project-menu')&&event.target.open)closeProjectMenus(event.target);},true);
 document.addEventListener('keydown',event=>{if(event.key!=='Escape')return;const menu=document.querySelector('.project-menu[open]');if(menu){event.preventDefault();closeProjectMenus();menu.querySelector('summary')?.focus();}});
}
async function shareWork(id){
  closeProjectMenus();
  const dialog=document.createElement('dialog');
  dialog.className='reference-dialog';
  dialog.style.cssText='width:min(490px,92vw);padding:24px;border-radius:20px';
  dialog.innerHTML=`<h2>${studioHtml("share_work")}</h2><p style="line-height:1.6">${studioHtml("share_notice")}</p>
    <input readonly hidden style="width:100%;padding:12px" aria-label="${studioHtml("share_work")}">
    <div style="margin-top:16px;display:flex;gap:10px;flex-wrap:wrap"><button data-close>${studioHtml("close")}</button>
    <button data-revoke hidden>${studioHtml("share_stop")}</button><button data-main class="primary" disabled>…</button></div>`;
  const input=dialog.querySelector('input'),main=dialog.querySelector('[data-main]'),stop=dialog.querySelector('[data-revoke]');
  dialog.querySelector('[data-close]').onclick=()=>dialog.close();
  document.body.append(dialog);dialog.onclose=()=>dialog.remove();dialog.showModal();
  const update=async action=>{
    stop.disabled=main.disabled=true;main.textContent='…';
    try{
      const {url}=await api(action,{id});
      input.hidden=stop.hidden=!url;input.value=url||'';
      main.textContent=studioText(url?'share_copy_link':'share_publish_link');
      if(url)input.select();
    }catch(e){dialog.close();toast(e.message);}
    finally{stop.disabled=main.disabled=false;}
  };
  stop.onclick=()=>update('share_revoke');
  main.onclick=async()=>{
    if(!input.value)return update('share_publish');
    input.select();
    try{await navigator.clipboard.writeText(input.value);main.textContent=studioText('copy_copied_to_clipboard');}catch{input.focus();input.select();}
  };
  await update('share_status');
}
function bindProjectNavigation() {
  document.querySelectorAll('[data-share-work]').forEach(b=>b.onclick=()=>shareWork(b.dataset.shareWork));
  bindProjectMenuDismissal();
  on('manage-projects','click',()=>openProjectManager().catch(e=>toast(e.message)));
  document.querySelectorAll('[data-project-rename]').forEach(b=>b.onclick=()=>renameManagedProject(b.dataset.projectRename).catch(e=>toast(e.message)));
  document.querySelectorAll('[data-project-delete]').forEach(b=>b.onclick=()=>deleteManagedProjects([b.dataset.projectDelete]).catch(e=>toast(e.message)));

  const toggle=document.getElementById("toggle-sidebar");
  if(toggle)toggle.onclick=toggleSidebar;
  document.querySelectorAll("[data-open]").forEach((el) => { el.onclick = () => {
    if(state.voiceActive){toast(studioText("finish_or_cancel_dictation_first"));return;}
    if (collecting()) { toast(studioText("wait_until_the_sources_are_read_before_switching")); return; }
    // Keep loaded covers mounted while the destination is fetched.
    perform(async () => {
      await persistCreationIdea();
      if(state.step===1&&state.project?.outline&&state.outlineEditing)await persistOutline();
      if (state.project?.draft && (state.dirty || inlineCanvas)) await commitEdits();
      await applyStudioEntry({workId:el.dataset.open,step:'auto'},{pushHistory:true});
      state.tab = state.init.designCatalog ? "design" : "page";
      state.previews = []; state.slide = 0;
      if(state.entryMode!=='progress')await refreshPreviews();
    }, {renderOnStart:false});
  }; });
}
function on(id, event, handler) {
  document.getElementById(id)?.addEventListener(event, handler);
}
async function persistConfig(extra = {}) {
  if (inlineCanvas && inlineCanvas.project.id === state.project?.id) await commitEdits();
  const project = await api("configure", {
    id: state.project.id,
    revision: state.project.revision,
    name: state.project.name,
    audience:
      document.querySelector("#audience")?.value ?? state.project.audience,
    brief: document.querySelector("#brief")?.value ?? state.project.brief,
    topic: document.querySelector("#topic")?.value ?? state.project.topic,
    topicSourceIds: state.project.topicSourceIds || [],
    ...extra,
  });
  if (inlineCanvas?.project.id === project.id) inlineCanvas.project = structuredClone(project);
  setProject(project);
}
async function commitEdits(label = studioText("edit_text_and_page_order")) {
  if (inlineCanvasMount) await inlineCanvasMount;
  if (inlineCanvas && inlineCanvas.project.id === state.project?.id) {
    if (inlineCanvas.pendingGeneration) throw new Error(studioText("wait_for_the_generation_request_to_submit_before"));
    await inlineCanvas.flush(); state.slide = inlineCanvas.index; setProject(structuredClone(inlineCanvas.project)); return;
  }
  if (state.dirty)
    setProject(
      await api("edit", {
        id: state.project.id,
        revision: state.project.revision,
        draft: state.project.draft,
        label,
      }),
    );
}
function bind() {
  on('dismiss-job-error','click',event=>{
    dismissedJobErrors.add(state.project.job.id);
    event.currentTarget.closest('.job-error-notice').remove();
  });
  on('resume-codex-job','click',()=>window.mutyRemote.handoff(state.project.id,state.project.job.id).catch(error=>toast(error.message)));
  bindStudioOpening();
  bindCreation();
  bindWorkspace();
  bindWorkPreviews();
  bindOutline();
  bindProjectNavigation();
  bindStepNavigation();
  on("supplement-sources", "click", () => goToStep(0));
  on("to-delivery", "click", () => goToStep(3));
  on("retry-generation", "click", () => perform(async () => {
    const previous = state.project.job;
    const rebuild=previous.type==='outline-render' && !!state.project.draft?.slides.some(s=>s.canvas);
    if(rebuild && !await confirmOutlineRebuild()) return;
    if (state.step === 2) await commitEdits(); else if(state.step===1&&state.project.outline)await persistOutline();else if (state.step < 2) await persistConfig();
    const result = await api(previous.type === "slide" ? "regenerate_slide" : previous.type==='outline'?'outline_generate':previous.type==='outline-render'?'outline_render':previous.type==='outline-revise'?'outline_revise':"outline_generate", {
      id: state.project.id, revision: state.project.revision, slideIndex: previous.slideIndex,
      instruction: previous.instruction,rebuild,
    });
    setProject(result);
  }));
  on("cancel-job", "click", () => perform(async () => {
    const id = state.project.id;
    const project = await api("cancel", { id, jobId: state.project.job?.id });
    if (state.project?.id !== id) return;
    setProject(project);
    if (state.entryMode === 'progress' && project.job?.status === 'cancelled') {
      await applyStudioEntry({workId:id, step:'auto'});
    }
  }));
  document.querySelectorAll("[data-slide]").forEach(
    (el) =>
      (el.onclick = () => {
        state.slide = Number(el.dataset.slide);
        render();
      }),
  );
  document.querySelectorAll("[data-tab]").forEach(
    (el) =>
      (el.onclick = () => {
        if (state.busy || running() || xhsRunning()) return;
        state.tab = el.dataset.tab;
        if (state.tab === "design") perform(loadDesignOptions); else render();
      }),
  );
  for (const [id, field] of [
    ["slide-title", "title"],
    ["slide-body", "body"],
    ["slide-note", "note"],
    ["slide-image", "imageSourceId"],
  ])
    on(id, "input", (event) => {
      state.project.draft.slides[state.slide][field] =
        event.target.value || (field === "imageSourceId" ? null : "");
      state.dirty = true;
      state.designOptions = null;
      state.localRedo = null;
      refreshEditStatus();
    });
  for (const [id, field] of [
    ["copy-title", "title"],
    ["copy-body", "body"],
    ["copy-tags", "tags"],
  ])
    on(id, "input", (event) => {
      state.project.draft[field] =
        field === "tags"
          ? event.target.value
              .split(/\s+/)
              .map((tag) => tag.replace(/^#+/, ""))
              .filter(Boolean)
          : event.target.value;
      state.dirty = true;
      state.designOptions = null;
      state.localRedo = null;
      refreshEditStatus();
    });
  for (const [id, shift] of [
    ["move-up", -1],
    ["move-down", 1],
  ])
    on(id, "click", () => {
      const slides = state.project.draft.slides;
      const index = state.slide;
      [slides[index], slides[index + shift]] = [
        slides[index + shift],
        slides[index],
      ];
      [state.previews[index], state.previews[index + shift]] = [
        state.previews[index + shift],
        state.previews[index],
      ];
      state.previews.forEach((item, i) => (item.index = i));
      state.slide += shift;
      state.dirty = true;
      state.designOptions = null;
      state.localRedo = null;
      render();
    });
  on("apply-edit", "click", () =>
    perform(async () => {
      await commitEdits();
      await refreshPreviews();
      toast(studioText("changes_applied"));
    }),
  );
  bindDesign();
  bindDelivery();
}
function refreshEditStatus() {
  const undo = document.querySelector('#undo-edit'), redo = document.querySelector('#redo-edit');
  if (undo) undo.disabled = state.busy || running() || xhsRunning() || (!state.dirty && !state.project.editHistory?.canUndo);
  if (redo) redo.disabled = state.busy || running() || xhsRunning() || (!state.localRedo && (state.dirty || !state.project.editHistory?.canRedo));
  const status = document.querySelector('#edit-status');
  if (status) status.textContent = state.dirty ? studioText("unapplied_text_edits") : studioText("preview_up_to_date");
  const restore = document.querySelector('#restore-design');
  if (restore) restore.disabled = state.busy || running() || xhsRunning() || (!state.dirty && !state.project.editHistory?.canRestore);
}
async function updateVisual(change, label) {
  const next = structuredClone(state.project.draft);
  change(next);
  // Only replace the editor state after the server has validated every page.
  const result = await api('edit', { id: state.project.id, revision: state.project.revision, draft: next, label });
  setProject(result);
  state.designOptions = null;
  await refreshPreviews();
  toast(studioText("label_saved",{label}));
}
function patchPageDesign(patch, label) {
  return updateVisual((draft) => {
    const slide = draft.slides[state.slide];
    slide.design = { ...slide.design, ...patch };
  }, label);
}
async function backgroundFileData(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error(studioText("choose_a_jpg_png_or_webp_image_2"));
  if (file.size > 20 * 1024 * 1024) throw new Error(studioText("resize_the_image_to_under_20_mb_and"));
  const bitmap = await createImageBitmap(file);
  try {
    const ratio = Math.min(1, 1600 / bitmap.width, 2134 / bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
    const context = canvas.getContext('2d');
    context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL('image/jpeg', 0.88).split(',')[1];
    if (data.length > 4 * 1024 * 1024) throw new Error(studioText("choose_a_smaller_image_the_compressed_file_is"));
    return data;
  } finally { bitmap.close(); }
}
function bindDesign() {
  on('compare-designs', 'click', () => perform(async () => { await loadDesignOptions(); state.designCompare = true; }));
  on('close-design-comparison', 'click', () => { state.designCompare = false; render(); });
  on('design-comparison', 'cancel', (event) => { event.preventDefault(); state.designCompare = false; render(); });
  // Host pages also use data-theme (for example <html data-theme="light">).
  // Only our design controls own this action; clicks elsewhere must stay local.
  root.querySelectorAll('.theme-option[data-theme], #design-comparison .comparison-card[data-theme]').forEach((el) => {
    el.onclick = () => {
      const theme = state.init?.designCatalog?.themes?.find((item) => item.id === el.dataset.theme);
      if (!theme) return;
      state.designCompare = false;
      return perform(() => updateVisual((draft) => {
        draft.design = { ...draft.design, theme: theme.id };
      }, studioText("switch_to_name", { name: studioText(theme.name) })));
    };
  });
  on('classic-theme', 'click', () => perform(() => updateVisual((draft) => { draft.design = { ...draft.design, theme: 'classic' }; }, studioText("use_classic_cards"))));
  document.querySelectorAll('[data-palette]').forEach((el) => { el.onclick = () => perform(() => updateVisual((draft) => {
    draft.design = { theme: 'classic', ...draft.design, palette: el.dataset.palette };
  }, studioText("update_project_colors"))); });
  on('design-font', 'change', (event) => {
    const font = event.target.value;
    perform(() => updateVisual((draft) => {
      draft.design = { theme: 'classic', ...draft.design };
      if (font) draft.design.font = font; else delete draft.design.font;
    }, studioText("update_title_font")));
  });
  on('refresh-designs', 'click', () => perform(async () => { state.designOptions = null; await loadDesignOptions(); }));
  on('edit-canvas-text', 'click', () => { state.tab = 'page'; render(); document.querySelector('#slide-title')?.focus(); });
  on('page-layout', 'change', (event) => {
    const layout = event.target.value;
    perform(() => patchPageDesign({ layout }, studioText("update_page_layout")));
  });
  on('page-background', 'change', (event) => {
    const background = event.target.value;
    if (background === 'image' && !state.project.designAssets?.length) {
      event.target.value = state.project.draft.slides[state.slide].design?.background || 'theme';
      document.querySelector('#background-file').click();
      return;
    }
    const backgroundAssetId = state.project.draft.slides[state.slide].design?.backgroundAssetId || state.project.designAssets?.[0]?.id;
    const patch = { background, ...(background === 'image' ? { backgroundAssetId } : {}) };
    perform(() => patchPageDesign(patch, studioText("update_page_background")));
  });
  on('background-color', 'change', (event) => {
    const backgroundColor = event.target.value;
    perform(() => patchPageDesign({ backgroundColor }, studioText("update_background_color")));
  });
  on('background-asset', 'change', (event) => {
    if (!event.target.value) return;
    const backgroundAssetId = event.target.value;
    perform(() => patchPageDesign({ background: 'image', backgroundAssetId }, studioText("replace_background_image")));
  });
  on('upload-background', 'click', () => document.querySelector('#background-file').click());
  on('background-file', 'change', (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    perform(async () => {
      const data = await backgroundFileData(file);
      const draft = structuredClone(state.project.draft), dirty = state.dirty;
      const result = await api('background_upload', { id: state.project.id, revision: state.project.revision, name: file.name, data });
      setProject(result.project);
      state.project.draft = draft; state.dirty = dirty;
      await patchPageDesign({ background: 'image', backgroundAssetId: result.asset.id }, studioText("upload_and_apply_background"));
    });
  });
  on('undo-edit', 'click', () => perform(async () => {
    if (state.dirty) {
      const redo = structuredClone(state.project.draft);
      state.project.draft = structuredClone(state.savedDraft);
      state.dirty = false; state.localRedo = redo; state.designOptions = null;
    } else setProject(await api('undo_edit', { id: state.project.id, revision: state.project.revision }));
    state.designOptions = null;
    await refreshPreviews();
    toast(studioText("undone"));
  }));
  on('redo-edit', 'click', () => perform(async () => {
    if (state.localRedo) {
      const redo = state.localRedo;
      state.localRedo = null; state.project.draft = redo; state.dirty = true;
      await commitEdits();
    } else setProject(await api('redo_edit', { id: state.project.id, revision: state.project.revision }));
    state.designOptions = null;
    await refreshPreviews();
    toast(studioText("redone"));
  }));
  on('restore-design', 'click', () => perform(async () => {
    await commitEdits();
    setProject(await api('restore_design', { id: state.project.id, revision: state.project.revision }));
    state.designOptions = null;
    await refreshPreviews();
    toast(studioText("original_restored_undo_to_go_back"));
  }));
  refreshEditStatus();
}

function bindDelivery() {
  on('save-cloud-work','click',()=>perform(async()=>{
    const saved=await api('save_guest_work',{id:state.project.id});
    setProject(saved);await refreshList();toast(studioText("saved_to_my_projects"));
  }));
  on('edit-delivery-copy','click',()=>{
    const dialog=document.createElement('dialog');dialog.className='project-action-dialog delivery-copy-dialog';dialog.innerHTML=`<form><h3>${studioHtml("edit_post_copy_2")}</h3><label>${studioHtml("title")}<input name="title" maxlength="40" value="${escape(state.project.draft.title)}"></label><label>${studioHtml("body")}<textarea name="body" rows="8" maxlength="1500">${escape(state.project.draft.body)}</textarea></label><label>${studioHtml("topics")}<input name="tags" value="${escape(state.project.draft.tags.join(' '))}"></label><footer><button type="button" data-cancel>${studioHtml("cancel")}</button><button class="primary" type="submit">${studioHtml("save")}</button></footer></form>`;document.body.append(dialog);dialog.querySelector('[data-cancel]').onclick=()=>dialog.close();dialog.onclose=()=>dialog.remove();dialog.querySelector('form').onsubmit=event=>{event.preventDefault();const form=event.currentTarget,draft=structuredClone(state.project.draft);draft.title=form.elements.title.value;draft.body=form.elements.body.value;draft.tags=form.elements.tags.value.split(/\s+/).map(t=>t.replace(/^#+/,'')).filter(Boolean);void perform(async()=>{setProject(await api('edit',{id:state.project.id,revision:state.project.revision,draft}));dialog.close();});};dialog.showModal();
  });
  on("save", "click", () =>
    perform(async () => {
      await commitEdits();
      setProject(
        await api("save", {
          id: state.project.id,
          revision: state.project.revision,
        }),
      );
      await refreshPreviews();
      await refreshList();
      toast(studioText("images_and_copy_saved_on_this_device"));
    }),
  );
  on("save-pdf", "click", () => perform(async () => {
    await commitEdits();
    setProject(await api("save_pdf", { id: state.project.id, revision: state.project.revision }));
    toast(studioText("pdf_saved_to_this_device"));
  }));
  on("reveal-pdf", "click", () => perform(async () => {
    await api("reveal", { id: state.project.id, format: "pdf" });
  }));
  on("save-pptx", "click", () => perform(async () => {
    await commitEdits();
    setProject(await api("save_pptx", { id: state.project.id, revision: state.project.revision }));
    toast(studioText("powerpoint_saved_to_this_device"));
  }));
  on("reveal-pptx", "click", () => perform(async () => {
    await api("reveal", { id: state.project.id, format: "pptx" });
  }));
  on("copy-text", "click", async () => {
    const draft = state.project.draft;
    const text = `${draft.title}\n\n${draft.body}\n\n${draft.tags.map((tag) => "#" + tag).join(" ")}`;
    try {
      await navigator.clipboard.writeText(text);
      toast(studioText("copy_copied_to_clipboard"));
    } catch {
      toast(studioText("couldn_t_copy_automatically_select_the_text_and"));
    }
  });
  on("reveal", "click", () =>
    perform(async () => {
      await api("reveal", { id: state.project.id });
    }),
  );
}
const studioStepNumber=step=>({idea:0,outline:1,canvas:2,export:3})[step]??1;
let pendingStudioEntry=null,studioOpenVersion=0;
function showStudioOpenError(error){
  state.entryMode='error';
  state.entryUnavailable=!!(window.mutyRemote?.account && state.entryRequest?.workId && error.status===404);
  state.error=state.entryUnavailable?'':error.message;
  render();
}
function queueStudioEntry(entry) {
  pendingStudioEntry=entry;
  if(state.init) void applyStudioEntry(entry).catch(showStudioOpenError);
}
async function restoreWorkspaceUrl(query){
  const returnedFromSettings=settingsReturnUrl===location.href;
  settingsReturnUrl=null;
  if(returnedFromSettings)return;
  const view=query.get('view'),tab=query.get('tab');
  const workId=query.get('work'),taskId=query.get('task');
  restoringView=true;
  try{
    const settingsWasOpen=Boolean(closeWorkspaceSettings);
    closeWorkspaceSettings?.();
    if(settingsWasOpen){
      await Promise.resolve();
      const sameWorkspace=!!view&&view===state.workspace&&(view!=='templates'||tab===state.galleryTab);
      const currentId=state.project?.id;
      const guest=!workId&&window.mutyRemote.account.workspace.has(currentId);
      const sameProject=!state.workspace&&!view&&(guest||(workId||null)===(currentId||null));
      if(view!=='settings'&&(sameWorkspace||sameProject))return;
    }
    const workspace=view==='settings'?query.get('from'):view;
    if(['templates','works'].includes(workspace)){
      const galleryTab=view==='settings'?query.get('fromTab'):tab;
      state.galleryTab=['recommended','mine','favorites'].includes(galleryTab)?galleryTab:'recommended';
      await navigateWorkspace(workspace,{fromUrl:true});
    }else if(workId||taskId||query.has('new')){
      if(state.step===2&&inlineCanvas)await commitEdits();
      if(state.step===1&&state.project?.outline&&state.outlineEditing)await persistOutline();
      await applyStudioEntry({workId:workId||undefined,taskId:taskId||undefined,step:query.get('step')||'auto',newWork:query.has('new')});
    }else await navigateWorkspace('create',{fromUrl:true});
    if(view==='settings')void openWorkspaceSettings({section:tab||'general'}).catch(error=>toast(error.message));
  }finally{restoringView=false;}
}
async function openSharedCopy(token){
  const dialog=document.createElement('dialog');
  dialog.className='project-action-dialog';
  dialog.innerHTML=`<form method="dialog"><h3>${studioHtml('share_make_copy')}</h3>
    <p role="status"></p><progress style="width:100%;accent-color:#e52556"></progress>
    <footer><button hidden>${studioHtml('close')}</button></footer></form>`;
  const status=dialog.querySelector('p'),close=dialog.querySelector('button');
  dialog.oncancel=e=>{if(close.hidden)e.preventDefault();};
  dialog.onclose=()=>dialog.remove();
  let project;
  try{
    await window.mutyRemote.account.workspace.require('account');
    document.body.append(dialog);
    status.textContent=studioText('share_copy_pending');
    dialog.showModal();
    project=await api('share_copy',{token});
    history.replaceState(null,'','/?work='+project.id+'&step=canvas');
    status.textContent=studioText('opening_project');
    await applyStudioEntry({workId:project.id,step:'canvas'},{copiedProject:project});
    dialog.close();
    void refreshList().catch(()=>{});
  }catch(error){
    if(error.code==='AUTH_CANCELLED')return;
    if(!dialog.open){document.body.append(dialog);dialog.showModal();}
    dialog.querySelector('progress').hidden=true;
    status.textContent=(project?studioText('share_copy_saved'):studioText('share_copy_check'))+' '+error.message;
    close.hidden=false;
    close.focus();
  }
}

async function applyStudioEntry(request,{pushHistory=false,copiedProject}={}) {
  const version=++studioOpenVersion;
  state.entryUnavailable=false;
  if(request.view==='error'){state.entryMode='error';state.error=request.error||studioText("couldn_t_open_project_2");state.entryRequest=request;render();return;}
  const requestedStep=request.requestedStep||(request.view==='progress'?'auto':request.step)||'auto';
  state.entryRequest={...request,step:requestedStep};
  const {project:openedProject,...entry}=copiedProject&&copiedProject.id===request.workId
    ? {project:copiedProject,workId:copiedProject.id,view:'project',step:'canvas'}
    : await api('studio_open',{...request,step:requestedStep,...(window.mutyRemote&&request.workId?{includeProject:true}:{})});
  if(version!==studioOpenVersion)return;
  state.entryRequest={...request,...entry,step:entry.requestedStep||request.step||'auto'};
  state.error='';state.workspace=null;state.entryTask=entry.task||null;
  state.idea=null;state.ideaPages=null;state.ideaRatio=null;state.referenceTemplate=null;state.referenceTemplateName='';
  state.progressPreviews=[];
  if(!entry.workId){state.project=null;state.step=0;state.entryMode=entry.view;if(entry.view==='works')state.workspace='works';render();return;}
  const project=openedProject??await api('get',{id:entry.workId});
  if(version!==studioOpenVersion)return;
  if(pushHistory&&window.mutyRemote?.browserMode&&!window.mutyRemote.account.workspace.has(project.id)){
    const url=new URL(location.href);
    for(const key of ['view','tab','from','fromTab','task','new'])url.searchParams.delete(key);
    url.searchParams.set('work',project.id);
    url.searchParams.set('step',entry.step||'auto');
    if(url.href!==location.href)history.pushState(null,'',url.href);
  }
  const destination=entry;
  setProject(project,studioStepNumber(destination.step));state.entryMode=destination.view;state.slide=0;state.previews=[];
  render();
  if(state.entryMode==='progress')await refreshStudioProgress();
  if(destination.step==='export'&&project.draft){
    const current=()=>version===studioOpenVersion && state.project?.id===project.id &&
      state.project.revision===project.revision && state.step===3 && !state.workspace;
    try{
      const {images}=await api('preview',{id:project.id});
      if(!current())return;
      state.previews=images;
    }catch(error){
      if(!current())return;
      state.error=error.message;
    }
    render();
  }
}
async function refreshStudioProgress() {
  const id=state.project?.id;if(!id)return;
  try{const data=await api('studio_progress',{id});if(state.project?.id===id&&state.entryMode==='progress'){state.progressPreviews=data.pages||[];render();}}catch{}
}
function studioOpeningScreen() {
  if(state.entryMode==='error'&&state.entryUnavailable)return `<section class="panel studio-open-error" role="alert">
    <h2>${studioHtml("couldn_t_open_project")}</h2>
    <p>${studioHtml("this_project_may_belong_to_another_account_or")}</p>
    <button id="studio-switch-account" class="primary">${studioHtml("switch_account")}</button>
    <button id="studio-open-works">${studioHtml("my_projects")}</button>
  </section>`;
  return state.entryMode==='error'?`<section class="panel studio-open-error" role="alert"><h2>${studioHtml("couldn_t_open_project")}</h2><p>${studioHtml("try_opening_again_or_choose_a_project_from")}</p><button id="retry-studio-entry" class="primary">${studioHtml("reopen_project")}</button><button id="studio-open-works">${studioHtml("my_projects")}</button></section>`:`<section class="initial-loading" role="status">${studioHtml("opening_project")}</section>`;
}
function studioProgressScreen() {
  const project=state.project,task=state.entryTask,p=project?.job?.progress||{},active=running()||task?.status==='running';

  const count=p.totalPages||project?.outline?.pages?.length||project?.creation?.pageCount||task?.pageCount||(project?.creation?.pageCount===null?0:3);
  return `<section class="studio-project-progress"><header><h2>${active?studioText("creating_your_design"):project?.outline?studioText("outline_ready"):studioText("continue_project")}</h2><p>${escape(studioText(task?.error)||(!running()&&task?.status==='running'?studioText("preparing_next_stage"):p.phase==='waiting'?studioText("generating"):studioProgressText(p.message,p.phase,p.messageValues))||studioText("your_brief_is_saved_progress_will_appear_here"))}</p></header><div class="studio-progress-pages">${Array.from({length:count},(_,i)=>{const image=state.progressPreviews.find(p=>p.index===i),status=p.pageStates?.[i];return `<figure data-progress-page="${i}"><div>${image?`<img src="${image.dataUrl}" alt="${studioHtml("completed_page_page",{page:i+1})}">`:`<span>${studioHtml("finished_pages_will_appear_here")}</span>`}</div><figcaption>${studioHtml("page_page_3",{page:i+1})} · ${image?studioText("complete_2"):status?.phase==='images'?studioText("creating_artwork"):status?.phase==='completed'?studioText("loading_preview"):status?.phase==='layout'||status?.phase==='measuring'?studioText("designing_2"):studioText("queued")}</figcaption></figure>`;}).join('')}</div>${!active?`<div class="actions">${project?.outline?`<button id="studio-progress-outline" class="primary">${studioHtml("view_outline")}</button>`:''}<button id="studio-progress-idea">${studioHtml("view_saved_brief")}</button></div>`:''}</section>`;
}
function bindStudioOpening() {
  on('studio-switch-account','click',async()=>{
    try{await window.mutyRemote.account.signOut({work:state.entryRequest.workId,step:state.entryRequest.step});}
    catch(error){toast(studioErrorMessage(error));}
  });
  on('retry-studio-entry','click',()=>{const {view,error,...request}=state.entryRequest;return applyStudioEntry(request).catch(showStudioOpenError);});
  on('studio-open-works','click',()=>{state.entryMode='project';state.entryTask=null;state.project=null;state.workspace='works';state.error='';render();});
  on('studio-progress-outline','click',()=>applyStudioEntry({workId:state.project.id,step:'outline'}));
  on('studio-progress-idea','click',()=>applyStudioEntry({workId:state.project.id,step:'idea'}));
}
async function boot() {
  try {
    if (!isLocal && !cardHost && !window.mutyRemote) {
      await rpc("ui/initialize", {
        appInfo: { name: "content-studio", version: "0.1.2" },
        appCapabilities: {},
        protocolVersion: "2026-01-26",
      });
      parent.postMessage(
        { jsonrpc: "2.0", method: "ui/notifications/initialized", params: {} },
        "*",
      );
    }
    state.init = await api("init");
    state.homeProjectsPending=Boolean(window.mutyRemote?.deferProjects);
    state.projectsPartial=state.homeProjectsPending;
    if(window.mutyRemote?.account)window.addEventListener('muty-account-change',()=>{
      for(const button of root.querySelectorAll('[data-remote-account]')){
        const id=button.id;
        button.outerHTML=remoteAccountButton(id);
      }
      bindAccountButtons();
      void window.mutyMembership?.summary().catch(()=>{});
      if(!state.workspace&&state.step===0&&window.mutyRemote.account.user())void loadHomeProjects();
      else void refreshList().catch(()=>{});
    });
    window.addEventListener('resize',closeAccountPopup);
    window.addEventListener('muty-membership-change',()=>{
      bindAccountButtons();
      void refreshCreationModel().catch(()=>{});
    });
    void window.mutyMembership?.summary().catch(()=>{});
    if(!state.init||!Array.isArray(state.init.projects))throw Error(studioText("the_project_list_is_incomplete_reopen_the_studio"));
    state.init.projects=state.init.projects.filter(p=>p?.id&&typeof p.name==='string');
    const query=new URLSearchParams(location.search);
    const initialTemplate=query.get('template'),remixToken=hash.get('remix');
    const requested=query.has('work')||query.has('task')||query.has('new')?{workId:query.get('work')||undefined,taskId:query.get('task')||undefined,step:query.get('step')||'auto',newWork:query.get('new')==='1'}:null;
    const earlyInput=root.querySelector('#home-first-paint textarea');
    if(earlyInput?.dataset.composing)await new Promise(done=>earlyInput.addEventListener('compositionend',done,{once:true}));
    if(window.mutyRemote?.browserMode&&['works','templates','settings'].includes(query.get('view')))await restoreWorkspaceUrl(query);
    else await applyStudioEntry(pendingStudioEntry||cardHost?.entry||requested||{});
    if(window.mutyRemote?.browserMode&&!requested&&!query.has('view')){
      if(/^cloud-tpl-[a-f0-9-]{36}$/.test(initialTemplate||'')){
        try{
          const guest=await api('guest_new',{templateId:initialTemplate});
          await applyStudioEntry({workId:guest.id,step:'canvas'});
        }catch(e){toast(e.message);}
      }else if(/^[a-f0-9-]{36}$/.test(remixToken||'')){
        const ok=await projectActionDialog({title:studioText('share_make_copy'),message:studioText('share_confirm'),confirmLabel:studioText('share_make_copy')});
        if(ok)await openSharedCopy(remixToken);
      }
      try{
        const restored=JSON.parse(sessionStorage.getItem(aiSetupDraftKey));
        sessionStorage.removeItem(aiSetupDraftKey);
        if(restored&&!state.idea){
          state.idea=restored.idea;state.ideaRatio=restored.ratio;state.ideaPages=restored.pages;render();
        }
      }catch{}
    }
    if(window.mutyRemote?.browserMode)window.addEventListener('popstate',()=>{
      void restoreWorkspaceUrl(new URLSearchParams(location.search)).catch(error=>toast(error.message));
    });
    if (cardHost) cardHost.navigate = async entry => {
      if (!state.workspace && entry.workId && entry.workId === state.project?.id && entry.step !== 'auto') {
        await goToStep(studioStepNumber(entry.step));
        return;
      }
      await persistCreationIdea();
      if (state.step === 2) await commitEdits();
      if (state.step === 1 && state.outlineEditing) await persistOutline();
      await applyStudioEntry(entry);
    };

    if(state.homeProjectsPending)requestAnimationFrame(()=>setTimeout(()=>{
      if(state.homeProjectsPending&&!homeProjectLoad)void loadHomeProjects();
    },0));
    let jobPollPending = false;
    setInterval(async () => {
      if ((!running() && !xhsRunning() && state.entryTask?.status!=="running") || state.busy || jobPollPending || inlineCanvas?.project.job?.status === "running") return;
      jobPollPending = true;
      const projectId = state.project?.id;
      try {
        if(state.entryTask?.status==='running') {
          const task=await api('creation_task_status',{taskId:state.entryTask.id});state.entryTask=task;
          if(!projectId&&task.projectId){await applyStudioEntry({...state.entryRequest,workId:task.projectId});return;}
        }
        if(!projectId){render();return;}
        const project = await api("get", { id: projectId });
        if (state.project?.id !== projectId) return;
        const generationWasRunning = running();
        const wasDraft = generationWasRunning &&
          (project.job?.type === "draft" || project.job?.type === "slide" || project.job?.type === "canvas" || project.job?.type === "outline-render");
        if(state.outlineEditing&&!generationWasRunning&&!running())return;
        setProject(project);
        if(state.entryMode==='progress') {
          const destination=await api('studio_open',{workId:projectId,taskId:state.entryTask?.id,step:state.entryRequest.step||'auto'});
          state.entryMode=destination.view;state.step=studioStepNumber(destination.step);
          if(state.entryMode==='progress')await refreshStudioProgress();
        }
        if (generationWasRunning && !running() && project.job?.status === "completed") {
          if(project.job.type==='outline'&&state.step===1&&project.outline&&!project.draft?.slides.some(s=>s.canvas)&&window.mutyRemote?.outlinePreference?.enabled()){
            const next=await api('outline_render',{id:projectId,revision:project.revision});
            if(state.project?.id===projectId){setProject(next,1);render();}
            return;
          }
          const finishedOutlineDesign = project.job.type === 'outline-render' && state.step === 1;
          if (wasDraft && (finishedOutlineDesign || ['auto','canvas'].includes(state.entryRequest.step)) && state.entryTask?.status !== 'running') {
            if (finishedOutlineDesign) {
              state.entryMode = 'project';
              state.entryRequest = {workId: projectId, step: 'canvas'};
            }
            state.step = 2;
            if (state.init.designCatalog) state.tab = "design";
            if (project.job.type === "draft") state.slide = 0;
            await refreshPreviews();
          }
          await refreshList();
        }
        render();
      } catch (error) {
        state.error = error.message;
        render();
      } finally { jobPollPending = false; }
    }, 2500);
  } catch (error) {
    if(state.init)showStudioOpenError(error);
    else root.innerHTML = `<section class="initial-loading" role="alert"><p>${studioHtml(error.message)}</p><button id="retry-studio-boot">${studioHtml("reopen_studio")}</button></section>`;
    on('retry-studio-boot','click',()=>boot());
  }
}
boot();

async function mountInlineCanvas() {
  const host = document.querySelector('#canvas-editor-host'), project = state.project;
  if (!host || inlineCanvasMount || inlineCanvas) return;
  inlineCanvasHost = host; inlineCanvasProjectId = project.id;
  const current = () => state.step === 2 && state.project?.id === project.id && inlineCanvasHost === host;
  const mount = (async () => {
    try {
      let prepared = project;
      if (!project.draft.slides.every((slide) => slide.canvas)) {
        if (running() || xhsRunning()) { host.innerHTML = `<div class="initial-loading">${studioHtml("you_can_edit_when_the_current_task_finishes")}</div>`; inlineCanvasProjectId = null; return; }
        prepared = await api('canvas_enable', { id: project.id, revision: project.revision });
      }
      await window.mutyRemote?.ensureCanvas();
      if (!current()) return;
      setProject(prepared);
      const editor = await CanvasStudio.mount({ project: prepared, api, host, index: state.slide, templates: state.init.canvasSupport.templates,
        onNavigate: goToStep,
        onOpen: async workId => { await applyStudioEntry({workId,step:'canvas'}); await refreshList(); updateProjectSidebar(); },
        onUpdate: (next) => { if (current()) { setProject(structuredClone(next)); state.slide = inlineCanvas?.index || 0; } },
      });
      if (!current()) { await editor.dispose(); return; }
      inlineCanvas = editor;
      // Opening a saved work may finish before its images load. Sync the mounted
      // editor with the current navigation state instead of the state at startup.
      render();
    } catch (error) {
      if (current()) { host.innerHTML = `<div class="error-banner" role="alert">${escape(studioErrorMessage(error, studioText("couldn_t_open_the_editor_try_again")))}<button id="retry-canvas">${studioHtml("reopen_editor")}</button></div>`; on('retry-canvas', 'click', () => { inlineCanvasMount = null; void mountInlineCanvas(); }); }
    }
  })();
  inlineCanvasMount = mount;
  try { await mount; } finally { if (inlineCanvasMount === mount) inlineCanvasMount = null; }
}
