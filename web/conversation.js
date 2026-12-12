const card=document.querySelector('#card');
const cardStyles=document.head.querySelector('style');
const state={request:null,data:null,index:0,error:'',previewError:'',opening:false,step:'auto'};
const pending=new Map();let openExpandedView=false,hostModes=[],editorVisible=false,editorRoot,editorStyles;
let rpcId=0,version=0,pollTimer,refreshBusy=false,initialized=false;
const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
function rpc(method,params){return new Promise((resolve,reject)=>{const id=++rpcId,timer=setTimeout(()=>{pending.delete(id);reject(Error(studioText("connection_lost_try_again")));},20000);pending.set(id,{resolve,reject,timer});parent.postMessage({jsonrpc:'2.0',id,method,params},'*');});}
function toolData(result){if(result?.isError)throw Error(result.content?.find(c=>c.type==='text')?.text||studioText("couldn_t_load_progress"));if(result?.structuredContent)return result.structuredContent.data??result.structuredContent;for(const c of result?.content||[])if(c.type==='text'){try{return JSON.parse(c.text);}catch{}}throw Error(studioText("the_project_data_is_incomplete"));}
async function action(name,args){return toolData(await rpc('tools/call',{name:'studio_action',arguments:{action:name,args}}));}
function requestFrom(params){
  const structured=params?.structuredContent||params?.toolOutput;
  const data=structured?.data??structured;
  if(data?.entry)return {...data.entry,step:data.entry.requestedStep||data.entry.step||'auto'};
  if(data?.workId||data?.projectId||data?.id&&data?.phase)return {workId:data.workId||data.projectId,taskId:data.phase?data.id:undefined,step:'auto'};
  const url=data?.url||(params?.content||[]).find(c=>c.type==='text')?.text?.match(/http:\/\/(?:127\.0\.0\.1|localhost):\d+\/[^\s]*/)?.[0];
  if(url){try{const u=new URL(url);return {workId:u.searchParams.get('work')||undefined,taskId:u.searchParams.get('task')||undefined,step:u.searchParams.get('step')||'auto',newWork:u.searchParams.get('new')==='1'};}catch{}}
  for(const c of params?.content||[])if(c.type==='text'){try{const value=JSON.parse(c.text);const request=requestFrom({structuredContent:value});if(request)return request;}catch{}}
  const args=params?.arguments;if(args&&typeof args==='object'&&(args.workId||args.taskId||args.newWork||args.step||!Object.keys(args).length))return args;
  return null;
}
window.addEventListener('message',event=>{
  if(event.source!==parent||event.data?.jsonrpc!=='2.0')return;
  const m=event.data;
  if(m.method==='ui/notifications/tool-input'||m.method==='ui/notifications/tool-result'){
    const request=requestFrom(m.params);
    if(request){state.request=request;state.step=request.step||'auto';state.error='';version++;state.data=null;state.index=0;render();if(initialized)void refresh();}
    else if(m.params?.isError){state.error=m.params.content?.find(c=>c.type==='text')?.text||studioText("couldn_t_open_this_project");render();}
    return;
  }
  if(m.method==='ui/notifications/host-context-changed'){
    if(m.params.availableDisplayModes)hostModes=m.params.availableDisplayModes;
    if(m.params.displayMode==='fullscreen'&&!editorVisible&&!state.opening){
      openExpandedView=true;
      if(state.data?.editorReady)void openEditor();
    }
    if(m.params.displayMode==='inline'){
      openExpandedView=false;
      if(editorVisible&&editorFullscreen)showPreview();
    }
    return;
  }
  const entry=pending.get(m.id);if(!entry)return;clearTimeout(entry.timer);pending.delete(m.id);m.error?entry.reject(Error(m.error.message)):entry.resolve(m.result);
});
document.addEventListener(studioLanguageEvent, () => {
  document.title = studioText("muty_design_creation_progress");
  card.setAttribute('aria-label', document.title);
  const back = editorRoot?.querySelector('.back-preview');
  if (back) {
    back.textContent = studioText("back_to_preview");
    editorRoot.querySelector('#app').setAttribute('aria-label', studioText("muty_design_studio"));
  }
  render();
});

function render(){
  const openLanguageMenu=card.querySelector('.studio-language-menu:popover-open');
  if(openLanguageMenu){openLanguageMenu.ontoggle=event=>{if(event.newState==='closed'&&openLanguageMenu.isConnected)render();};return;}
  const d=state.data,images=d?.pages||[],current=images.find(p=>p.index===state.index)||images[0];
  if(current)state.index=current.index;
  const failed=['failed','cancelled','interrupted'].includes(d?.status);
  const ready=d?.editorReady===true;
  const destination=state.step==='outline'?studioText("edit_outline"):state.step==='export'?studioText("open_export"):studioText("edit");
  const editButton=ready&&current?`<button type="button" class="edit" data-edit disabled aria-label="${destination}">${state.opening?studioText("opening"):destination}</button>`:'';
  const progressTitle=studioText("muty_design_creation_progress");
  document.title=progressTitle;
  card.setAttribute('aria-label',progressTitle);
  card.innerHTML=`<header><span class="brand" aria-hidden="true">M</span><div><h1>${escape(d?.title||'Muty Design')}</h1><p class="status" role="status">${escape(studioProgressText(d?.previewPending&&!failed?"complete":d?.message,d?.phase,d?.messageValues)||(initialized?studioText("waiting_for_progress"):studioText("connecting")))}</p></div>${studioLanguageButton()}</header>
    ${d?.workId?studioCreationProgressMarkup({stage:d.creationStage,running:d.status==='running',completedPages:d.completedPages,pageCount:d.progressPageCount}):''}
    ${d?.previewPending?`<p class="hint" role="status">${studioHtml("preparing_the_preview")}</p>`:''}
    ${d?.pageStates?.length?`<div class="page-states">${d.pageStates.map((p,i)=>`<span>${studioHtml("page_page",{page:i+1})} · ${escape(({queued:studioText("queued"),layout:studioText("designing"),measuring:studioText("fitting_text"),images:studioText("image_generation"),completed:studioText("complete_2"),failed:studioText("generation_failed")})[p.phase]||studioText("queued"))}</span>`).join('')}</div>`:''}
    ${images.length?`<figure class="preview" tabindex="0" aria-label="${studioHtml("preview_use_the_left_and_right_arrow_keys")}">${editButton}<img src="${escape(current.dataUrl)}" alt="${studioHtml("preview_of_page_page",{page:current.index+1})}"><figcaption><div class="carousel-nav"><button data-prev aria-label="${studioHtml("previous_page")}" ${images.length<2?'disabled':''}>‹</button><span>${current.index+1} / ${d.pageCount||images.length}</span><button data-next aria-label="${studioHtml("next_page")}" ${images.length<2?'disabled':''}>›</button></div><div class="dots">${images.map(p=>`<button data-page="${p.index}" aria-label="${studioHtml("view_page_page",{page:p.index+1})}" aria-current="${p.index===current.index}"></button>`).join('')}</div></figcaption></figure>`:''}
    ${state.error||d?.error?`<p class="error" role="alert">${escape(studioText(state.error||d.error))}</p>`:''}
    ${state.previewError?`<p class="hint">${escape(studioText(state.previewError))}</p>`:''}
    <div class="actions">${state.request?.newWork||d?.status==='idle'&&!d.workId||d?.outlineReady&&d?.status==='idle'&&state.step==='outline'||ready&&!current?`<button data-workbench>${(ready?destination:studioHtml("open_studio"))}</button>`:''}${state.error||state.previewError||failed?`<button data-retry>${studioHtml("refresh_progress")}</button>`:''}</div>`;
  const languageButton=card.querySelector('.studio-language');
  bindStudioLanguagePicker(languageButton,language=>{
    setStudioLanguage(language);
    card.querySelector('.studio-language')?.focus();
  });
  const edit=card.querySelector('[data-edit]'),image=card.querySelector('.preview img');
  if(edit){
    const reveal=()=>{if(image.naturalWidth){edit.disabled=state.opening;edit.style.visibility='visible';}};
    edit.style.visibility='hidden';
    if(image.complete)reveal();else image.addEventListener('load',reveal,{once:true});
  }
  card.querySelector('[data-workbench]')?.addEventListener('click',openEditor);
  card.querySelector('[data-prev]')?.addEventListener('click',()=>move(-1));card.querySelector('[data-next]')?.addEventListener('click',()=>move(1));
  card.querySelectorAll('[data-page]').forEach(button=>button.onclick=()=>{state.index=Number(button.dataset.page);render();});
  const preview=card.querySelector('.preview');let touchX;
  if(preview){preview.onkeydown=e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();move(e.key==='ArrowLeft'?-1:1);card.querySelector('.preview')?.focus();}};preview.addEventListener('touchstart',e=>{touchX=e.changedTouches[0].clientX;},{passive:true});preview.addEventListener('touchend',e=>{const delta=e.changedTouches[0].clientX-touchX;if(Math.abs(delta)>45)move(delta>0?-1:1);},{passive:true});}
  card.querySelector('[data-edit]')?.addEventListener('click',openEditor);card.querySelector('[data-retry]')?.addEventListener('click',()=>void refresh({retryPreview:true}));
}
function move(delta){const pages=state.data?.pages||[];if(pages.length<2)return;const i=pages.findIndex(p=>p.index===state.index);state.index=pages[(i+delta+pages.length)%pages.length].index;render();}
let editorFullscreen=false;
function showPreview(){
  editorVisible=false;
  editorFullscreen=false;
  if(editorRoot)editorRoot.hidden=true;
  if(editorStyles)editorStyles.disabled=true;
  cardStyles.disabled=false;
  card.hidden=false;
  card.querySelector('[data-edit]')?.focus();
  void refresh();
}
async function openEditor(){
  if(state.opening)return;
  const entry=state.data?.workId?{workId:state.data.workId,step:state.step==='auto'?'canvas':state.step}:state.request||{};
  state.opening=true;state.error='';render();
  try{
    const alreadyExpanded=openExpandedView;openExpandedView=false;
    const maximize=!alreadyExpanded&&hostModes.includes('fullscreen')?rpc('ui/request-display-mode',{mode:'fullscreen'}).catch(()=>null):null;
    if(!editorRoot){
      const assets=await action('studio_editor_assets',{});
      editorRoot=document.createElement('section');editorRoot.className='studio-editor-root';
      editorRoot.innerHTML=`<button type="button" class="back-preview">${studioHtml("back_to_preview")}</button><div id="app" role="region" aria-label="${studioHtml("muty_design_studio")}"></div><div id="toast" role="status" aria-live="polite"></div>`;
      editorRoot.querySelector('.back-preview').onclick=()=>{
        if(editorFullscreen)void rpc('ui/request-display-mode',{mode:'inline'}).catch(()=>{});
        showPreview();
      };
      document.body.append(editorRoot);
      editorStyles=document.createElement('style');editorStyles.textContent=assets.css;document.head.append(editorStyles);
      window.mutyStudioHost={entry,rpc};
      for(const [type,code] of [['text/javascript',assets.fabric],['module',assets.module]]){
        const script=document.createElement('script');script.type=type;script.textContent=code;
        script.nonce=document.querySelector('script[nonce]')?.nonce||'';
        document.body.append(script);
      }
    }else{
      editorStyles.disabled=false;editorRoot.hidden=false;
      await window.mutyStudioHost.navigate?.(entry);
    }
    editorVisible=true;card.hidden=true;cardStyles.disabled=true;
    const mode=await maximize;
    if(editorVisible)editorFullscreen=alreadyExpanded||mode?.mode==='fullscreen';
  }catch(error){state.error=error.message;}finally{state.opening=false;render();}
}
async function refresh({retryPreview=false}={}){
  clearTimeout(pollTimer);if(refreshBusy||editorVisible)return;refreshBusy=true;const currentVersion=version;
  try{
    const d=await action('studio_status',{...state.request,...(retryPreview?{retryPreview:true}:{})});
    if(version!==currentVersion)return;
    const changed=JSON.stringify(state.data)!==JSON.stringify(d)||!!state.error;
    state.data=d;state.error='';state.previewError=d.previewError||'';
    // Pin the card to this work, even if a different conversation starts another work.
    if(d.workId)state.request={...state.request,workId:d.workId};
    if(d.taskId)state.request={...state.request,taskId:d.taskId};
    if(changed)render();
    if(openExpandedView&&!editorVisible&&!state.opening&&(d.editorReady||state.request?.newWork))void openEditor();
  }catch(error){if(version===currentVersion){state.error=error.message;render();}}
  finally{refreshBusy=false;if(!editorVisible)pollTimer=setTimeout(refresh,version!==currentVersion?0:state.data?.status==='running'||state.data?.previewPending?1500:5000);}
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&initialized)void refresh();});
window.addEventListener('pagehide',()=>clearTimeout(pollTimer));
new ResizeObserver(()=>parent.postMessage({jsonrpc:'2.0',method:'ui/notifications/size-changed',params:{height:editorVisible?760:Math.ceil(document.body.getBoundingClientRect().height)+16}},'*')).observe(document.body);
document.title = studioText("muty_design_creation_progress");
card.setAttribute('aria-label', document.title);
try{const host=await rpc('ui/initialize',{appInfo:{name:'content-studio-progress',version:'0.2.0-rc.5'},appCapabilities:{availableDisplayModes:['inline','fullscreen']},protocolVersion:'2026-01-26'});applyStudioHostLocale(host?.hostContext?.locale);hostModes=host?.hostContext?.availableDisplayModes||[];openExpandedView=host?.hostContext?.displayMode==='fullscreen';initialized=true;parent.postMessage({jsonrpc:'2.0',method:'ui/notifications/initialized',params:{}},'*');render();if(state.request)void refresh();}catch(error){state.error=error.message;render();}
