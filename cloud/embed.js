import {createMembershipService} from './membership-client.js';
import {workbenchUrl} from './public-address.js';
import {t,setStudioLanguage} from './browser-i18n.js';
import {applyStudioHostLocale,studioLanguageEvent,studioLanguageButton,bindStudioLanguagePicker,
  studioCreationProgressMarkup} from './locale-runtime.js';
import {App} from './mcp-app.js';
import {createStudioRenderer, startStudio} from './studio-browser.js';

const app = new App({name:'Muty Design',version:'0.2.0'}, {availableDisplayModes:['inline','fullscreen']});
const card = document.querySelector('#card');
const cardStyles = document.querySelector('#card-styles');
const workbench = document.querySelector('#workbench');
const connection = {email:null,user:null,openLink:async url=>{const result=await app.openLink({url});if(result?.isError)throw Error(t("could_not_open_the_link_try_again"));}};
const account={
  user:()=>connection.user,
  require:async()=>!!connection.user,
  workspace:{has:()=>false,require:async()=>!!connection.user},
  async updateDisplayName(name){
    connection.user=await remote('account_profile',{name});
    window.dispatchEvent(new Event('muty-account-change'));
  },
  connectionHint:'manage_the_muty_design_connection_in_codex_plugin',
};
window.mutyMembership=createMembershipService({user:account.user,request:remote,url:workbenchUrl+'?view=membership',features:()=>connection.features,login:account.require});
const previewRenderer = createStudioRenderer(remote, {stillOnly:true});
let entry, browserUrl, title, work, index = 0, loadVersion = 0, renderVersion = 0;
let mode = 'inline', opening = false, editor, editorStyles, editorEntry;
let requestError = '', showBrowserFallback = false, creationStage = null, creating = false;
let missingArtworkPages = [];
const images = new Map();

async function remote(action,payload={},signal){
  const result = await app.callServerTool({name:'workbench_action',arguments:{action,payload}},{signal,timeout:180000});
  if (result.isError) throw Object.assign(Error(result.content?.[0]?.text || t("couldn_t_open_this_project")),{status:result._meta?.status});
  if (action==='studio' && payload.action==='init') {
    connection.features=result._meta.data?.features;
    connection.email=result._meta.connectedEmail||null;
    connection.user=result._meta.connectedUser||(connection.email?{email:connection.email}:null);
  }
  return result._meta.data;
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}
function button(text, onClick, className) {
  const node = element('button', className, text);
  node.type = 'button';
  node.onclick = onClick;
  return node;
}

function renderCard() {
  const openMenu=card.querySelector('.studio-language-menu:popover-open');
  if (openMenu) {
    openMenu.ontoggle=event=>{if(event.newState==='closed'&&openMenu.isConnected)renderCard();};
    return;
  }
  const version = ++renderVersion;
  const header = element('header');
  const brand = element('img','brand');
  brand.src = new URL('./muty-logo.png',import.meta.url).href;
  brand.width = brand.height = 24;
  brand.alt = '';
  const heading = element('div');
  heading.append(element('h1','',work?.title||title||'Muty Design'));
  header.append(brand,heading);
  card.replaceChildren(header);
  header.insertAdjacentHTML('beforeend',studioLanguageButton());
  bindStudioLanguagePicker(header.querySelector('.studio-language'),language=>{
    setStudioLanguage(language);
    card.querySelector('.studio-language')?.focus();
  });
  if (creationStage!==null) {
    card.insertAdjacentHTML('beforeend',studioCreationProgressMarkup({stage:creationStage,running:creating}));
    if (creating) {
      const status=element('p','status',t(creationStage==='organize'?'planning_pages':'designing_pages'));
      status.setAttribute('role','status');
      heading.append(status);
    }
  }

  if (missingArtworkPages.length) {
    const list=new Intl.ListFormat(document.documentElement.lang).format(missingArtworkPages.map(String));
    const notice=element('p','hint',t('saved_with_missing_artwork',{pages:list}));
    notice.setAttribute('role','status');
    card.append(notice);
  }
  const pages = work?.document.pages||[];
  const edit = button(t(opening?"opening":entry?.workId?"edit":"open_studio"),openEditor,'edit');
  edit.disabled = opening;
  if (pages.length) {
    const figure = element('figure','preview');
    figure.tabIndex = 0;
    figure.setAttribute('aria-label',t("preview_use_the_left_and_right_arrow_keys"));
    edit.classList.add('preview-edit');
    header.append(edit);
    const image = element('img');
    image.alt = t("preview_of_page_page_2",{page:index+1});
    image.hidden = true;
    const status = element('p','status',t("preparing_the_preview"));
    status.setAttribute('role','status');
    // Keep the preview's geometry while a new page is rendered or decoded.
    // Otherwise the host receives the loading text's much smaller height.
    const stage = element('div','preview-stage');
    const editPreview = button('',openEditor,'preview-edit-surface');
    editPreview.setAttribute('aria-label',`${t("edit")} · ${image.alt}`);
    editPreview.disabled = true;
    editPreview.append(image);
    stage.append(editPreview,status);
    figure.append(stage);
    if (pages.length>1) {
      const nav = element('figcaption','carousel-nav');
      const previous = button('‹',()=>move(-1));
      const next = button('›',()=>move(1));
      previous.setAttribute('aria-label',t("previous_page"));next.setAttribute('aria-label',t("next_page"));
      nav.append(previous,element('span','',`${index+1} / ${pages.length}`),next);
      figure.append(nav);
      figure.onkeydown=event=>{
        if (event.key!=='ArrowLeft'&&event.key!=='ArrowRight') return;
        event.preventDefault();
        move(event.key==='ArrowLeft'?-1:1);
        card.querySelector('.preview')?.focus();
      };
    }
    card.append(figure);
    const pageIndex = index, page = pages[pageIndex];
    if (!images.has(pageIndex)) images.set(pageIndex,previewRenderer.render(page,Math.min(page.width,720)));
    const pending = images.get(pageIndex);
    void pending.then(url=>{
      if (version!==renderVersion) return;
      image.src=url;image.hidden=false;editPreview.disabled=opening;status.remove();
    }).catch(()=>{
      if (images.get(pageIndex)===pending) images.delete(pageIndex);
      if (version===renderVersion) status.textContent=t("couldn_t_open_this_project");
    });
  } else if (entry&&!creating) {
    const actions = element('div','actions');
    actions.append(edit);
    if (entry.workId&&!requestError) heading.append(element('p','status',t("preparing_the_preview")));
    card.append(actions);
  }
  if (requestError) {
    const error = element('p','error',requestError);
    error.setAttribute('role','alert');card.append(error);
  }
  if (showBrowserFallback&&browserUrl) {
    const link = element('a','hint',t("open_in_browser"));
    link.href=browserUrl;link.target='_blank';link.rel='noopener';
    card.append(link);
  }
}
function move(delta) {
  const count=work.document.pages.length;
  index=(index+delta+count)%count;renderCard();
}
async function loadPreview() {
  const version = ++loadVersion;
  if (!entry?.workId) return;
  try {
    const result = await remote('work_preview',{workId:entry.workId});
    if (version!==loadVersion) return;
    if (result.revision!==work?.revision||result.id!==work?.id) images.clear();
    work = result;
    index = Math.min(index,Math.max(0,work.document.pages.length-1));
  } catch(error) {
    if (version!==loadVersion) return;
    requestError = error.message;
  }
  if (!card.hidden) renderCard();
}

async function startEditor() {
  if (!entry) return;
  card.hidden=true;cardStyles.disabled=true;workbench.hidden=false;
  if (!editor) {
    editorEntry=entry;
    if(app.getHostCapabilities()?.sampling){
      connection.sampleOutline=async (_settings,prompt,{system,signal})=>{
        const result=await app.createSamplingMessage({
          messages:[{role:'user',content:{type:'text',text:prompt}}],
          systemPrompt:system,maxTokens:8192,
        },{signal,timeout:180000});
        const content=result.content;
        if(content?.type!=='text')throw Error(t("the_model_returned_no_usable_result_try_again"));
        return JSON.parse(content.text.trim().replace(/^```(?:json)?\s*|\s*```$/gi,''));
      };
    }
    editor=startStudio(remote,null,entry,async prompt=>{
      if (!app.getHostCapabilities()?.message) return false;
      const response=await app.sendMessage({role:'user',content:[{type:'text',text:prompt}]});
      return !response?.isError;
    },app.getHostCapabilities()?.downloadFile?params=>app.downloadFile(params):undefined,account,connection)
      .then(styles=>{editorStyles=styles;styles.disabled=mode!=='fullscreen';})
      .catch(error=>{editor=null;throw error;});
  }
  if (editorStyles) editorStyles.disabled=false;
  await editor;
  if (entry!==editorEntry&&mode==='fullscreen') {
    editorEntry=entry;
    await window.mutyStudioHost?.navigate?.(entry);
  }
}
async function openEditor(){
  if (opening||!entry) return;
  opening=true;requestError='';showBrowserFallback=false;renderCard();
  try {
    if (mode!=='fullscreen') {
      const result=await app.requestDisplayMode({mode:'fullscreen'});
      if (result.mode!=='fullscreen') throw Error(t("this_client_couldn_t_open_the_editor_in"));
      mode=result.mode;
    }
    await startEditor();
  } catch(error) {
    if (mode==='fullscreen') await app.requestDisplayMode({mode:'inline'}).catch(()=>{});
    mode='inline';
    showPreview(false);
    requestError=error.message;
    showBrowserFallback=true;
  } finally {
    opening=false;
    if (!card.hidden) renderCard();
  }
}
function showPreview(refresh = true) {
  workbench.hidden=true;
  if (editorStyles) editorStyles.disabled=true;
  cardStyles.disabled=false;card.hidden=false;
  renderCard();
  if (refresh) void loadPreview();
}
app.onhostcontextchanged = context=>{
  if (!context.displayMode) return;
  mode=context.displayMode;
  if (mode==='fullscreen') {
    if (!opening&&entry) void openEditor();
  } else if (mode==='inline') showPreview();
};
function showCreationInput({arguments:args},stage) {
  if ((stage==='organize'&&creating) || (!args?.designPlan&&!args?.prompt)) return;
  loadVersion++;
  work=null;entry=null;index=0;images.clear();
  title=typeof args.designPlan?.title==='string'?args.designPlan.title:
    typeof args.prompt==='string'?args.prompt.trim().slice(0,100):null;
  requestError='';showBrowserFallback=false;
  creating=true;creationStage=stage;missingArtworkPages=[];
  if (!card.hidden) renderCard();
}
app.ontoolinputpartial=params=>showCreationInput(params,'organize');
app.ontoolinput=params=>showCreationInput(params,'design');
app.ontoolcancelled=()=>{
  if (!creating) return;
  creating=false;
  requestError=t('request_cancelled');
  if (!card.hidden) renderCard();
};
document.addEventListener(studioLanguageEvent,()=>{if (!card.hidden) renderCard();});
app.ontoolresult = result=>{
  creating=false;
  if (result.isError) {
    requestError=result.content?.[0]?.text||t("couldn_t_open_this_project");renderCard();return;
  }
  const data=result.structuredContent||{};
  missingArtworkPages=[...new Set((data.unfilledIllustrations??[]).map(slot=>slot.page)
    .filter(page=>Number.isInteger(page)&&page>0))].sort((a,b)=>a-b);
  // The creation tool returns a work ID only after saving the editable pages.
  creationStage=data.creation&&data.workId?(missingArtworkPages.length?'design':'complete'):null;
  const nextEntry=data.entry||{workId:data.workId,step:'canvas'};
  if (nextEntry.workId!==entry?.workId) {work=null;index=0;images.clear();}
  entry=nextEntry;
  title=data.title;
  browserUrl=result._meta?.browserUrl ?? data.url;
  requestError='';showBrowserFallback=false;
  if (mode==='fullscreen') {
    void openEditor();
  } else {
    renderCard();
    void loadPreview();
  }
};
document.addEventListener('click',event=>{
  const link=event.target.closest?.('a[target="_blank"]');
  if (link&&app.getHostCapabilities()?.openLinks&&new URL(link.href).protocol==='https:') {
    event.preventDefault();
    void app.openLink({url:link.href});
  }
});
await app.connect();
applyStudioHostLocale(app.getHostContext()?.locale);
mode=app.getHostContext()?.displayMode||mode;
