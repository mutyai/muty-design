// Keep public covers independent from expensive private canvas renders.
function templateQueue(limit){
  let running=0;
  const waiting=[];
  function pump(){
    while(running<limit&&waiting.length){
      const {run,resolve,reject}=waiting.shift();
      running++;
      Promise.resolve().then(run).then(resolve,reject).finally(()=>{running--;pump();});
    }
  }
  return run=>new Promise((resolve,reject)=>{waiting.push({run,resolve,reject});pump();});
}
const publicCovers=templateQueue(6),personalCovers=templateQueue(2),savedPages=templateQueue(1),previewWrites=templateQueue(2);
function scheduleCover(item,run){
  return (item.origin==='cloud'||item.variants[0]?.previewImage?publicCovers:personalCovers)(run);
}
async function referencePages(items,alive,run){
  let cursor=0,failure;
  async function worker(){
    while(!failure&&alive()&&cursor<items.length){
      const index=cursor++;
      try{await run(items[index],index);}catch(error){failure=error;}
    }
  }
  await Promise.all(Array.from({length:Math.min(4,items.length)},worker));
  if(failure)throw failure;
}
const templateImages=new Map();
async function templateImageSource(item,variant,call,render){
  if(variant.previewImage)return variant.previewImage;
  const version=item.previewVersion;
  const key=JSON.stringify([item.id,version,variant.id]);
  if(version&&templateImages.has(key))return templateImages.get(key);
  const task=(async()=>{
    const args={templateId:item.id,variantId:variant.id};
    const result=await call('template_thumbnail',{...args,preferPreview:!!version,
      ...(version?{previewIndex:item.variants.indexOf(variant)}:{})});
    if(result.previewImage)return result.previewImage;
    if(!version)return render(result.page);
    const previewImage=await galleryCanvasImage(result.page,true);
    if(/^data:image\/(webp|png);/.test(previewImage)&&previewImage.length<=3200000){
      // Persistence is best effort. A failed upload must not block preview or editing.
      void previewWrites(()=>call('template_preview_put',{...args,previewVersion:version,previewImage})).catch(()=>{});
    }
    return previewImage;
  })();
  if(version){
    templateImages.set(key,task);
    if(templateImages.size>80)templateImages.delete(templateImages.keys().next().value);
    task.catch(()=>{if(templateImages.get(key)===task)templateImages.delete(key);});
  }
  return task;
}
function backfillTemplates(items,alive){
  // Only walk the user's own library while it is open, never the public feed.
  setTimeout(()=>{
    if(!alive())return;
    for(const item of items)prepareSavedTemplate(item,alive);
  },1500);
}
function prepareSavedTemplate(item,alive=()=>true){
  if(!item?.previewVersion)return;
  for(const v of item.variants)if(!v.previewReady){
    void savedPages(()=>alive()&&templateImageSource(item,v,api,galleryCanvasImage)).catch(()=>{});
  }
}

function templateRatioPicker(id,ratio) {
 const option=(value,label)=>`<option value="${value}" ${ratio===value?'selected':''}>${label}</option>`;
 const presets=Object.keys(CANVAS_RATIOS);
 return `<select id="${id}" aria-label="${studioHtml("canvas_ratio")}">
   ${option('all',studioHtml("all_ratios"))}
   ${presets.map(value=>option(value,value)).join('')}
   ${option('social',studioHtml("choose_by_platform"))}
 </select>`;
}

function bindTemplateRatioFilter(select,apply) {
  let selected=select.value;
  const update=value=>{selected=value;select.value=value;apply(value);};
  select.onchange=()=>{
    if(select.value!=='social'){update(select.value);return;}
    select.value=selected;
    openHomeFormats('social',{onSelect:update});
  };
}

function templatePageFilterOptions(selected='all') {
  const pageLabel=count=>studioHtml(Number(count)===1?"message_1_page":"count_pages",{count});
  const option=(value,label,hidden=false)=>`<option value="${value}" ${String(selected)===String(value)?'selected':''} ${hidden?'hidden':''}>${label}</option>`;
  return option('all',studioHtml("any_pages"))
    +Array.from({length:PAGE_COUNT_PRESET_LIMIT},(_,i)=>option(i+1,pageLabel(i+1))).join('')
    +(Number(selected)>PAGE_COUNT_PRESET_LIMIT?option(Number(selected),pageLabel(selected),true):'')
    +option('custom',studioHtml("custom_page_count"));
}

function templatePageFilter(id,selected,label="template_page_count") {
  return `<select id="${id}" aria-label="${studioHtml(label)}">${templatePageFilterOptions(selected??'all')}</select>`;
}

function bindTemplatePageFilter(select,apply) {
  let selected=select.value;
  const update=value=>{selected=String(value);select.innerHTML=templatePageFilterOptions(selected);apply(selected);};
  select.onchange=()=>{
    if(select.value!=='custom'){update(select.value);return;}
    select.value=selected;
    openCustomPageCount(select,{max:MAX_CANVAS_PAGES,label:studioText("template_page_count"),apply:update});
  };
}

function searchClearButton(hasValue=false) {
  const label=studioHtml("clear_search");
  return `<button type="button" class="search-clear" aria-label="${label}" ${hasValue?'':'hidden'}><svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8m0-8-8 8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></button>`;
}

function searchField(input,hasValue=false) {
  return `<span class="search-field" data-clearable-search>${input}${searchClearButton(hasValue)}</span>`;
}

function syncSearchClear(input) {
  const field=input.closest('[data-clearable-search]');
  if(field)field.querySelector('.search-clear').hidden=!input.value;
}

document.addEventListener('input',event=>{
  if(event.target.matches('[data-clearable-search] input, [data-clearable-search] textarea'))syncSearchClear(event.target);
});

document.addEventListener('click',event=>{
  const button=event.target.closest('.search-clear');
  if(!button)return;
  const input=button.closest('[data-clearable-search]').querySelector('input, textarea');
  input.value='';
  input.focus();
  input.dispatchEvent(new Event('input',{bubbles:true}));
  input.dispatchEvent(new Event('search-cleared',{bubbles:true}));
  input.closest('form')?.requestSubmit();
});

// The library uses the same canvas document and renderer as the main editor.
class CanvasTemplateLibrary {
  constructor(editor){this.e=editor;this.panel=editor.el('design-panel');this.tab='recommended';this.pageCount='all';this.ratioFilter='all';this.query='';this.items=[];this.epoch=0;this.thumbnails=new Map();this.dialogs=new Set();this.start();}
  esc(value){return this.e.esc(value);}
  async call(action,args={}){return this.e.api(action,{id:this.e.project.id,...args});}
  findItem(id) {
    return this.items?.find(item => item.id === id) || this.aiItems?.find(item => item.id === id);
  }
  start(){
    this.panel.dataset.noCanvasShortcuts='';this.lastPage=this.e.index;
    this.panel.innerHTML=`<div class="tpl-search"><textarea data-tpl="query" rows="2" maxlength="2000" aria-label="${studioHtml("describe_your_template")}" placeholder="${studioHtml("search_templates_or_describe_a_style_such_as")}"></textarea><div class="row"><button data-tpl="ai" class="tpl-ai-button">${studioHtml("create_with_ai_2")}</button><button data-tpl="search" class="primary">${studioHtml("search_templates")}</button></div></div><div class="tpl-tabs" role="tablist" aria-label="${studioHtml("template_source")}">${[['recommended','for_you'],['mine','my_templates'],['favorites','favorites','star'],['recent','recent','clock']].map(([id,label,icon])=>`<button type="button" data-tpl-tab="${id}" role="tab" aria-selected="${id===this.tab}">${icon?CanvasTools.icon(icon):''}${studioHtml(label)}</button>`).join('')}</div><div class="tpl-filter"><div class="tpl-page-filter"><select data-tpl="page-count" aria-label="${studioHtml("template_page_count")}"><option value="all">${studioHtml("any_pages")}</option>${Array.from({length:PAGE_COUNT_PRESET_LIMIT},(_,i)=>i+1).map(n=>`<option value="${n}">${studioHtml(n===1?"message_1_page":"count_pages",{count:n})}</option>`).join('')}<option value="custom">${studioHtml("custom")}</option></select><form data-tpl="custom-pages" class="tpl-custom-pages" hidden><label>${studioHtml("custom_page_count")}<input data-tpl="custom-page-input" aria-label="${studioHtml("custom_page_count")}" inputmode="numeric" autocomplete="off" placeholder="${studioHtml("e_g_7")}"></label><p data-tpl="page-error" role="alert" hidden>${studioHtml("enter_a_positive_whole_number")}</p><div><button type="button" data-tpl="cancel-pages">${studioHtml("cancel")}</button><button type="submit" class="primary">${studioHtml("ok")}</button></div></form></div></div><div data-tpl="ai-status" class="tpl-ai-status" hidden></div><div data-tpl="ai-results" class="tpl-grid" hidden></div><div data-tpl="load-error" class="tpl-load-error" hidden><span data-tpl="load-message" role="alert"></span><button type="button" data-tpl="retry-list">${studioHtml("retry")}</button></div><div data-tpl="results" class="tpl-grid" aria-live="polite"></div><div class="tpl-manage"><button data-tpl="import" class="cs-full tpl-add-trigger">${CanvasTools.icon("plus")}<span>${studioHtml("add_template")}</span></button><p>${studioHtml("reuse_templates_across_projects_images_text_and_decorations")}</p></div>`;
    const filters=this.panel.querySelector('.tpl-filter');
    filters.insertAdjacentHTML('beforeend',templateRatioPicker('canvas-template-ratio-filter',this.ratioFilter));
    filters.querySelector('#canvas-template-ratio-filter').dataset.tpl='ratio-filter';
    const status=this.panel.querySelector('[data-tpl="ai-status"]');status.setAttribute('role','status');status.setAttribute('aria-live','polite');this.panel.querySelector('.tpl-search').append(status);
    const el=id=>this.panel.querySelector(`[data-tpl="${id}"]`);this.el=el;
    const reference=document.createElement('div');reference.className='tpl-reference';reference.innerHTML=`<button type="button" data-tpl="attach-reference" aria-label="${studioHtml("add_reference_file")}" title="${studioHtml("add_reference_file_up_to_20_mb")}">＋</button><span data-reference-name></span><button type="button" data-tpl="remove-reference" hidden>${studioHtml("remove")}</button><input type="file" data-tpl="reference-file" hidden>`;
    const composer=document.createElement('div');composer.className='tpl-composer';composer.dataset.clearableSearch='';const input=this.panel.querySelector('.tpl-search textarea');input.before(composer);composer.append(input,reference);composer.insertAdjacentHTML('beforeend',searchClearButton());composer.append(el('search'));
    input.addEventListener('search-cleared',()=>el('search').click());
    const modes=document.createElement('div');modes.className='tpl-compose-modes';modes.setAttribute('role','group');modes.setAttribute('aria-label',studioText("find_or_create_a_template"));modes.innerHTML=`<button type="button" data-tpl="mode-search" aria-pressed="true">${studioHtml("browse_templates_2")}</button><button type="button" data-tpl="mode-create" aria-pressed="false">${studioHtml("create_with_ai")}</button>`;composer.before(modes);

    const assist=document.createElement('small');assist.className='tpl-reference-help';assist.textContent='';assist.hidden=true;reference.append(assist);
    this.composerValues={search:'',create:''};
    this.setComposerMode=mode=>{if(this.composerMode)this.composerValues[this.composerMode]=input.value;this.composerMode=mode;input.value=this.composerValues[mode];syncSearchClear(input);const create=mode==='create';composer.dataset.mode=mode;reference.hidden=!create;el('ai').hidden=!create;el('search').hidden=create;el('ai').textContent=studioText("generate_template");el('search').innerHTML=CanvasTools.icon('search');el('search').setAttribute('aria-label',studioText("search_templates"));el('search').title=studioText("search_templates");input.placeholder=create?studioText("describe_a_style_such_as_warm_yellow_or"):studioText("search_by_name_or_style");input.setAttribute('aria-label',create?studioText("describe_the_template_style"):studioText("search_templates"));el('mode-search').setAttribute('aria-pressed',String(!create));el('mode-create').setAttribute('aria-pressed',String(create));};
    this.setComposerMode('search');
    input.addEventListener('keydown',event=>{if(event.isComposing)return;if(event.key==='Enter'&&(this.composerMode==='search'&&!event.shiftKey||this.composerMode==='create'&&(event.metaKey||event.ctrlKey))){event.preventDefault();el(this.composerMode==='create'?'ai':'search').click();}});
    el('reference-file').onchange=async()=>{const file=el('reference-file').files[0];el('reference-file').value='';if(!file)return;const status=el('ai-status');if(file.size>20*1024*1024){status.hidden=false;status.textContent=studioText("choose_a_reference_file_under_20_mb");return;}const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=reject;reader.readAsDataURL(file);});this.referenceImage={name:file.name,data};reference.querySelector('[data-reference-name]').textContent=file.name;el('remove-reference').hidden=false;};
    this.panel.onclick=event=>{const button=event.target.closest('button');if(!button)return;const action=button.dataset.tpl;if(button.dataset.tplTab){this.tab=button.dataset.tplTab;this.refresh().catch(e=>this.e.error(e));return;}const run=async()=>{
      if(action==='mode-search'||action==='mode-create'){this.setComposerMode(action==='mode-create'?'create':'search');return;}
      if(action==='attach-reference')el('reference-file').click();
      if(action==='remove-reference'){this.referenceImage=null;reference.querySelector('[data-reference-name]').textContent='';el('remove-reference').hidden=true;}

      if(action==='cancel-pages')this.closePageFilter();
      if(action==='retry-list')await this.refresh({refreshCloud:true});
      if(action==='clear-pages'){this.pageCount='all';this.closePageFilter();await this.refresh();}
      if(action==='search'){this.query=el('query').value;await this.refresh({refreshCloud:true});}
      if(action==='ai')await this.generate();
      if(action==='import')this.openImport();
      if(button.dataset.tplOpen)await this.preview(button.dataset.tplOpen);
      if(button.dataset.tplDetails)await this.preview(button.dataset.tplDetails);
      if(button.dataset.tplDelete){
        const item=this.findItem(button.dataset.tplDelete);
        if(item && await deletePersonalTemplate(item))await this.refresh();
      }
      if(button.dataset.tplFavorite){const favorite=button.getAttribute('aria-pressed')!=='true';await this.call('template_preference',{templateId:button.dataset.tplFavorite,favorite});button.setAttribute('aria-pressed',String(favorite));button.textContent=favorite?'★':'☆';await this.refresh();}
      if(button.dataset.tplCandidate&&!button.dataset.tplOpen)await this.previewCandidate(Number(button.dataset.tplCandidate)-1);
    };run().catch(error=>this.e.error(error));};
    this.panel.addEventListener('keydown',event=>{if(event.target.getAttribute('role')!=='tab'||!['ArrowLeft','ArrowRight'].includes(event.key))return;event.preventDefault();const tabs=[...this.panel.querySelectorAll('[role=tab]')],i=tabs.indexOf(event.target),next=tabs[(i+(event.key==='ArrowRight'?1:tabs.length-1))%tabs.length];next.focus();next.click();});
    bindTemplateRatioFilter(el('ratio-filter'),value=>{this.ratioFilter=value;this.refresh().catch(e=>this.e.error(e));});
    el('page-count').onchange=()=>{
      if(el('page-count').value==='custom'){el('custom-pages').hidden=false;el('custom-page-input').value=this.pageCount==='all'?'':String(this.pageCount);el('page-error').hidden=true;el('custom-page-input').focus();el('custom-page-input').select();return;}
      this.pageCount=el('page-count').value==='all'?'all':Number(el('page-count').value);this.closePageFilter();this.refresh().catch(e=>this.e.error(e));
    };
    el('custom-pages').onsubmit=event=>{event.preventDefault();const value=el('custom-page-input').value.trim();if(!/^[1-9]\d*$/.test(value)||!Number.isSafeInteger(Number(value))){el('page-error').hidden=false;el('custom-page-input').setAttribute('aria-invalid','true');el('custom-page-input').focus();return;}el('custom-page-input').removeAttribute('aria-invalid');this.pageCount=Number(value);this.closePageFilter();el('page-count').focus();this.refresh().catch(e=>this.e.error(e));};
    el('custom-pages').onkeydown=event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();this.closePageFilter();el('page-count').focus();}};
    this.onPageFilterOutside=event=>{if(!this.panel.querySelector('.tpl-page-filter')?.contains(event.target))this.closePageFilter();};document.addEventListener('pointerdown',this.onPageFilterOutside);
    this.aiStorageKey='content-studio-template-ai:'+this.e.project.id;
    try{const id=sessionStorage.getItem(this.aiStorageKey);if(id){this.aiJob={id};this.pollAI({restoring:true}).catch(()=>{sessionStorage.removeItem(this.aiStorageKey);});}}catch{}
  }
  closePageFilter(){
    this.el('custom-pages').hidden=true;const custom=this.el('page-count').querySelector('[value="custom"]');custom.textContent=this.pageCount!=='all'&&this.pageCount>PAGE_COUNT_PRESET_LIMIT?studioText("count_pages",{count:this.pageCount}):studioText("custom");this.el('page-count').value=this.pageCount==='all'?'all':this.pageCount<=PAGE_COUNT_PRESET_LIMIT?String(this.pageCount):'custom';
  }
  async refresh({refreshCloud=false}={}){
    if (this.e.closed) return;
    this.panel.querySelectorAll('[data-tpl-tab]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.tplTab===this.tab)));
    CanvasTools.revealTab(this.panel.querySelector('[data-tpl-tab][aria-selected=true]'));
    syncSearchClear(this.el('query'));
    const epoch = ++this.epoch, results = this.el('results'), notice = this.el('load-error');
    const current = () => !this.e.closed && epoch === this.epoch;
    results.setAttribute('aria-busy', 'true');
    notice.hidden = true;
    this.stopCarousel();
    this.thumbnailObserver?.disconnect();
    let result;
    try {
      result = await this.call('template_list', { query:this.query, tab:this.tab, pageCount:this.pageCount, refreshCloud });
      if (!Array.isArray(result?.templates)) throw new TypeError('Invalid template catalogue');
    } catch (error) {
      if (current()) {
        this.el('load-message').textContent = studioErrorMessage(error, studioText("couldn_t_load_templates_try_again"));
        notice.hidden = false;
      }
      return;
    } finally {
      if (current()) results.setAttribute('aria-busy', 'false');
    }
    if (!current()) return;
    const templates=result.templates.filter(t=>t?.id&&Array.isArray(t.variants)&&t.variants.length&&t.variants.every(v=>v?.id)&&(this.pageCount==='all'||t.variants.length===this.pageCount)&&(this.ratioFilter==='all'||t.ratio===this.ratioFilter)&&!(this.tab==='recommended'&&this.aiItems?.some(a=>a.id===t.id)));this.el('ai-results').hidden=this.tab!=='recommended'||!this.aiItems?.length;
    this.items=templates;if(this.aiItems)this.bindCarousels(this.aiItems,epoch);
    this.el('results').innerHTML=templates.length?templates.map(t=>`<article class="tpl-card" data-template-shape="${templateCardLayout(t).shape}"><button class="tpl-card-preview" style="--template-ratio:${templateCardLayout(t).aspect}" data-tpl-open="${t.id}" aria-label="${studioText("apply_template")} ${this.esc(t.name)}"><span class="tpl-thumb" data-tpl-thumb="${t.id}"></span><span class="tpl-badge" aria-hidden="true">${studioHtml("page_page_total",{page:1,total:t.variants.length})}</span></button><div class="tpl-card-meta"><button data-tpl-open="${t.id}" class="tpl-card-name">${this.esc(t.name)}</button><button data-tpl-details="${t.id}" aria-label="${studioHtml("details_for_name",{name:t.name})}" title="${studioHtml("details_and_more")}">⋯</button><button data-tpl-favorite="${t.id}" aria-label="${studioHtml("favorite_name",{name:t.name})}" aria-pressed="${!!t.favorite}" title="${studioHtml("favorites")}">${t.favorite?'★':'☆'}</button>${this.tab==='mine'?'<button data-tpl-delete="'+t.id+'" aria-label="'+studioHtml("delete_template_name",{name:t.name})+'" title="'+studioHtml("delete_template")+'">'+CanvasTools.icon('trash')+'</button>':''}</div></article>`).join(''):`<div class="tpl-empty">${this.pageCount==='all'?studioText("no_templates_found_try_another_search_or_create"):`${studioHtml("no_templates_with_count_pages",{count:this.pageCount})}<br><button data-tpl="clear-pages">${studioHtml("show_all_page_counts")}</button>`}</div>`;
    this.bindCarousels(templates,epoch);
    // Only render cards near the viewport. A growing library must not mount every canvas at once.
    const scheduled=new Set();
    const alive=()=>!this.e.closed&&epoch===this.epoch;
    if(this.tab==='mine')backfillTemplates(templates,()=>alive()&&this.panel.isConnected&&!this.panel.hidden);
    const schedule=item=>{
      if(scheduled.has(item.id))return;
      scheduled.add(item.id);
      void scheduleCover(item,()=>alive()&&this.renderThumbnail(item,epoch));
    };
    if(typeof IntersectionObserver==='function'){
      this.thumbnailObserver=new IntersectionObserver(entries=>{if(!alive())return;for(const entry of entries)if(entry.isIntersecting){this.thumbnailObserver.unobserve(entry.target);const item=templates.find(t=>t.id===entry.target.dataset.tplThumb);if(item)schedule(item);}},{root:this.panel.closest('.cs-left'),rootMargin:'240px 0px'});
      this.panel.querySelectorAll('[data-tpl-thumb]').forEach(host=>this.thumbnailObserver.observe(host));
    }else templates.forEach(schedule);
  }
  stopCarousel(){clearTimeout(this.carouselTimer);this.carousel=null;}
  bindCarousels(items,epoch){
    for(const item of items){
      const button=this.panel.querySelector(`.tpl-card-preview[data-tpl-open="${item.id}"]`);
      if(!button)continue;
      const direction=event=>event.clientX<button.getBoundingClientRect().left+button.getBoundingClientRect().width/2?-1:1;
      button.onpointerenter=event=>{if(event.pointerType==='touch')return;this.stopCarousel();this.carousel={button,item,epoch,direction:direction(event)};if(item.variants.length>1)this.carouselTimer=setTimeout(()=>this.advanceCarousel(),550);};
      button.onpointermove=event=>{if(this.carousel?.button===button)this.carousel.direction=direction(event);};
      button.onpointerleave=()=>{if(this.carousel?.button===button)this.stopCarousel();};
      button.onpointerdown=()=>this.stopCarousel();
    }
    if(!this.onCarouselVisibility){this.onCarouselVisibility=()=>{if(document.hidden)this.stopCarousel();};document.addEventListener('visibilitychange',this.onCarouselVisibility);}
  }
  async advanceCarousel(){
    const active=this.carousel;if(!active||this.e.closed||active.epoch!==this.epoch||!active.button.isConnected)return this.stopCarousel();
    const host=active.button.querySelector('.tpl-thumb'),count=active.item.variants.length;
    const index=((Number(host.dataset.previewIndex)||0)+active.direction+count)%count;
    await this.renderThumbnail(active.item,active.epoch,index,active);
    if(this.carousel===active)this.carouselTimer=setTimeout(()=>this.advanceCarousel(),950);
  }
  async renderThumbnail(item,epoch,index,carousel){
    const host=this.panel.querySelector(`[data-tpl-thumb="${item.id}"]`);if(!host)return;
    // An initial lazy render must never overwrite a newer carousel frame.
    if(index===undefined&&host.dataset.renderRequest)return;
    index??=0;
    const request=String(Number(host.dataset.renderRequest||0)+1);host.dataset.renderRequest=request;
    const alive=()=>!this.e.closed&&epoch===this.epoch&&host.isConnected&&host.dataset.renderRequest===request&&(!carousel||this.carousel===carousel);
    try{
      const variantId=item.variants[index].id;
      const signature=JSON.stringify([item.id,item.previewVersion,item.version,item.updatedAt,variantId,item.variants[index].previewImage]);let src=this.thumbnails.get(signature);
      if(!src){src=await templateImageSource(item,item.variants[index],this.call.bind(this),page=>this.thumbnail(page));if(!alive())return;this.thumbnails.set(signature,src);while(this.thumbnails.size>80)this.thumbnails.delete(this.thumbnails.keys().next().value);}
      if(!alive())return;const img=document.createElement('img');img.src=src;img.alt=studioText("name_preview_page_total",{name:item.name,page:index+1,total:item.variants.length});host.replaceChildren(img);host.dataset.previewIndex=String(index);
      const button=host.closest('button');button.querySelector('.tpl-badge').textContent=studioText("page_page_total",{page:index+1,total:item.variants.length});
    }catch(error){if(alive()&&!host.querySelector('img'))host.textContent=studioText("preview_unavailable_2");}
  }
  async thumbnail(page,width=240){
    const el=document.createElement('canvas'),canvas=new fabric.StaticCanvas(el,{width:width*2,height:Math.round(width*2*page.canvas.height/page.canvas.width),enableRetinaScaling:false});
    try{await this.e.runtime.load(canvas,page.canvas,ref=>{const asset=page.assets?.[JSON.stringify(ref)];return asset?Promise.resolve(asset):this.e.resolve(ref);});const nodes=this.e.tools.walk(canvas.getObjects());for(const slot of page.slots||[]){const o=nodes.find(o=>o.id===slot.objectId);if(typeof o?.text==='string'){const min=slot.minFontSize||(slot.field==='title'?36:slot.field==='body'?24:16);const orphan=()=>o.textLines.some((line,i)=>o._styleMap?.[i]?.offset>0&&/^[\uff0c\u3002\uff01\uff1f\u3001\uff1b\uff1a\uff09\u300b\u3011\u3009\u300d\u300f…,.!?;:)\]}]+$/.test(line.trim()));while((o.height>slot.height+1||orphan())&&o.fontSize>min){const next=Math.max(min,o.fontSize-1),ratio=next/o.fontSize;for(const row of Object.values(o.styles))for(const style of Object.values(row))if(style.fontSize)style.fontSize*=ratio;o.set('fontSize',next);o.initDimensions();}}}canvas.setZoom(width*2/page.canvas.width);canvas.renderAll();return canvas.toDataURL({format:'png'});}finally{await canvas.dispose();}
  }
  modal(title,className=''){
    const d=document.createElement('dialog');d.className='tpl-dialog '+className;d.setAttribute('aria-label',title);d.innerHTML=`<header><div><strong>${this.esc(title)}</strong><p data-tpl-dialog-subtitle></p></div><button data-tpl-close aria-label="${studioHtml("close_name",{name:title})}">×</button></header><div data-tpl-dialog-body></div><footer data-tpl-dialog-footer></footer>`;
    d.querySelector('[data-tpl-close]').onclick=()=>d.close();d.addEventListener('close',()=>{this.dialogs.delete(d);d.remove();});this.e.dialog.append(d);this.dialogs.add(d);d.showModal();return d;
  }
  async preview(templateId,{reflow=false}={}){
    if(this.e.lockedJob()||this.e.tools.crop)return;
    const item=reflow?null:this.findItem(templateId);
    if(!reflow&&!item)throw Error(studioText("this_template_is_unavailable_refresh_the_library_and"));
    const d=this.modal(studioText(reflow?"reflow_for_this_ratio":"apply_template"),'tpl-restyle');
    d.querySelector('[data-tpl-dialog-subtitle]').textContent=reflow
      ? canvasRatio(this.e.project.draft.slides[this.e.index].canvas) : item.name;
    const target=this.e.project.draft.slides[this.e.index].canvas;
    const distant=!!item?.ratio&&!canReuseCanvasRatio(canvasDimensions(item.ratio),target);
    const generateLabel=studioText(reflow?"start_reflow":distant?"reflow_for_this_ratio":"redesign_in_this_style");
    const body=d.querySelector('[data-tpl-dialog-body]'),footer=d.querySelector('footer');
    body.innerHTML=`<div class="tpl-restyle-controls"><label>${studioHtml(reflow?"reflow_scope":"apply_to")} <select><option value="deck">${studioHtml("entire_work")}</option><option value="page">${studioHtml("current_page_only")}</option></select></label></div><div role="status" class="tpl-restyle-status"></div><progress hidden></progress><div class="tpl-preview-pages" data-tpl-pages></div>`;
    footer.innerHTML=`<button data-rename>${studioHtml("edit_name_and_tags")}</button>${reflow?`<button data-save-copy hidden>${studioHtml("save_as_new_work")}</button>`:''}<button class="primary" data-generate disabled>${generateLabel}</button>`;
    const rename=footer.querySelector('[data-rename]');rename.hidden=reflow||['builtin','cloud','ai'].includes(item.origin);if(!reflow)rename.onclick=()=>this.renameDialog(item);
    const apply=footer.querySelector('[data-generate]'),scope=body.querySelector('select'),status=body.querySelector('[role=status]'),progress=body.querySelector('progress'),gallery=body.querySelector('[data-tpl-pages]');
    const copy=footer.querySelector('[data-save-copy]');
    let jobId,draft,revision,saving=false;
    if(copy)copy.onclick=async()=>{
      if(saving||!draft)return;
      saving=true;copy.disabled=true;apply.disabled=true;d.querySelector('[data-tpl-close]').disabled=true;
      try{
        const saved=await this.call('canvas_reflow_copy',{revision,jobId,draft});
        d.close();await this.e.onOpen?.(saved.id);
      }catch(error){if(d.open)this.showError(d,error);else this.e.error(error);}
      finally{
        saving=false;
        if(d.open){copy.disabled=false;apply.disabled=false;d.querySelector('[data-tpl-close]').disabled=false;}
      }
    };
    const references=[];
    const remote=Boolean(window.mutyRemote);
    let referencesReady=false;
    const resumeKey='muty:preview:'+JSON.stringify([this.e.project.id,templateId]);
    const remember=id=>{
      if(!remote||reflow)return;
      try{if(id)sessionStorage.setItem(resumeKey,id);else sessionStorage.removeItem(resumeKey);}catch{}
    };
    const discard=()=>{if(jobId){remember(null);this.call('template_restyle_discard',{jobId}).catch(()=>{});jobId=null;}};
    d.addEventListener('close',discard,{once:true});
    d.addEventListener('cancel',event=>{if(saving)event.preventDefault();});
    function setBusy(value){scope.disabled=value;apply.disabled=value;rename.disabled=value;}
    const load=async()=>{
      apply.disabled=true;
      body.querySelector('[data-tpl-dialog-error]')?.remove();
      try{
        const alive=()=>d.open&&!this.e.closed;
        gallery.replaceChildren();
        references.length=0;
        let completed=0;
        status.textContent=studioText("preparing_the_preview");
        const check=remote?this.call('template_restyle_check',{templateId}):Promise.resolve();
        const pages=referencePages(item.variants,alive,async(variant,index)=>{
          const figure=document.createElement('figure'),caption=document.createElement('figcaption');
          figure.dataset.page=String(index);
          const label=studioText("reference_page_page",{page:index+1});
          caption.textContent=label;
          try{
            const img=new Image();
            img.alt=label;
            img.src=await templateImageSource(item,variant,this.call.bind(this),page=>this.thumbnail(page,320));
            if(!alive())return;
            await img.decode();
            if(!alive())return;
            if(!remote){
              const canvas=document.createElement('canvas');
              canvas.width=480;canvas.height=640;
              const context=canvas.getContext('2d');
              context.fillStyle='#fff';context.fillRect(0,0,480,640);
              const scale=Math.min(480/img.naturalWidth,640/img.naturalHeight);
              const width=img.naturalWidth*scale,height=img.naturalHeight*scale;
              context.drawImage(img,(480-width)/2,(640-height)/2,width,height);
              references[index]=canvas.toDataURL('image/jpeg',.85);
            }
            figure.append(img);
          }catch(error){
            if(!alive())return;
            if(!remote)throw error;
            const placeholder=document.createElement('div');
            placeholder.className='tpl-restyle-preview-missing';
            placeholder.textContent=studioText("preview_unavailable_2");
            figure.append(placeholder);
          }
          figure.append(caption);
          gallery.insertBefore(figure,[...gallery.children].find(el=>Number(el.dataset.page)>index)||null);
          status.textContent=studioText("reading_reference_template_page_total",{page:++completed,total:item.variants.length});
        });
        const results=await Promise.allSettled([check,pages]);
        if(!alive())return;
        for(const result of results)if(result.status==='rejected')throw result.reason;
        referencesReady=true;
        status.textContent='';
        apply.textContent=generateLabel;
        apply.disabled=false;
      }catch(error){
        if(!d.open)return;
        status.textContent='';
        this.showError(d,error,studioText("couldn_t_preview_the_template_try_again"));
        apply.textContent=studioText("retry_preview");
        apply.disabled=false;
      }
    };
    apply.onclick=async()=>{
      if(saving)return;
      if(!reflow&&!referencesReady)return load();
      status.classList.remove('tpl-reflow-help');
      setBusy(true);
      body.querySelector('[data-tpl-dialog-error]')?.remove();
      try{
        if(draft){
          saving=true;d.querySelector('[data-tpl-close]').disabled=true;
          status.textContent=studioText("saving_2");
          const saved=await this.call('edit',{revision,draft,restyleJobId:jobId,label:studioText(reflow?"reflow_for_this_ratio":"apply_template")});
          await this.adopt(saved);d.close();
          if(!reflow)this.call('template_preference',{templateId,recent:true}).catch(()=>{});
          return;
        }
        this.e.canvas.getActiveObject()?.exitEditing?.();
        await this.e.flush();
        if(!d.open)return;
        revision=this.e.project.revision;
        const baseline=structuredClone(this.e.project.draft);
        progress.hidden=false;progress.removeAttribute('value');
        status.textContent=studioText("preparing_the_redesign");
        const args={revision,scope:scope.value,slideIndex:this.e.index};
        if(remote&&!reflow){
          try{args.resumeJobId=jobId||sessionStorage.getItem(resumeKey)||undefined;}catch{}
        }
        const job=reflow?await this.call('canvas_reflow_start',args):
          await this.call('template_restyle_start',{...args,templateId,...(!remote?{references}:{})});
        jobId=job.jobId;remember(jobId);
        if(job.total){progress.max=job.total;progress.value=0;}
        if(!d.open){discard();return;}
        const started=Date.now(),figures=new Map();
        while(d.open){
          const result=await this.call('template_restyle_status',{jobId,seen:[...figures.keys()]});
          if(!d.open)return;
          if(result.pages?.length){
            for(const original of result.pages){
              const page=structuredClone(original);
              this.fitRestyledText(page);
              baseline.slides[page.slideIndex].canvas=page.canvas;
              delete baseline.slides[page.slideIndex].templateContent;
              const img=document.createElement('img');
              img.alt=studioText("page_page_3",{page:page.slideIndex+1});img.src=await this.thumbnail(page,320);
              if(!d.open)return;
              const figure=document.createElement('figure'),caption=document.createElement('figcaption');
              caption.textContent=reflow?img.alt:page.referencePage?studioText("page_page_reference_layout_ref",{page:page.slideIndex+1,ref:page.referencePage}):studioText("page_page_custom_layout_in_the_shared_style",{page:page.slideIndex+1});
              figure.append(img,caption);figures.set(page.slideIndex,figure);
            }
            gallery.replaceChildren(...[...figures].sort(([a],[b])=>a-b).map(([,figure])=>figure));
          }
          if(result.state==='failed')throw Error(result.error);
          progress.max=result.total;
          progress.value=result.completed;
          if(result.state==='paused'){
            status.textContent=studioText("the_ai_service_is_rate_limiting_requests_done",{done:result.completed,total:result.total});
            apply.disabled=false;apply.textContent=studioText("resume_generation");return;
          }
          if(result.state==='ready'){
            remember(null);
            status.textContent=studioText("preparing_the_preview");
            if(!reflow&&!result.pages.some(page=>Object.keys(page.assets||{}).length))discard();
            if(copy)copy.hidden=false;
            draft=baseline;apply.textContent=studioText("use_new_design");apply.disabled=false;
            status.textContent=studioText(reflow?"preview_ready_apply_to_this_work_or_save":"preview_ready_confirm_to_save_this_design_to");
            return;
          }
          status.textContent=result.retryAt?studioText("ai_rate_limit_reached_retrying_in_seconds_s",{seconds:Math.max(0,Math.ceil((result.retryAt-Date.now())/1000)),done:result.completed,total:result.total}):result.phase==='validating'?studioText("preparing_the_preview"):result.phase==='matching'?studioText("identifying_the_shared_style_and_matching_layouts_to"):studioText("designing_page_page_done_total_complete_seconds_s",{page:result.page||1,done:result.completed,total:result.total,seconds:Math.floor((Date.now()-started)/1000)});
          await new Promise(resolve=>setTimeout(resolve,800));
        }
      }catch(error){
        if(!draft&&reflow)discard();
        if(d.open){this.showError(d,error);progress.hidden=true;status.textContent='';setBusy(false);scope.disabled=!!draft;apply.textContent=studioText(draft?"use_new_design":"retry");}
      }finally{saving=false;if(d.open)d.querySelector('[data-tpl-close]').disabled=false;}
    };
    if(reflow){
      apply.disabled=false;
      status.classList.add('tpl-reflow-help');
      status.textContent=studioText("keep_the_original_style_text_and_images_while");
    }else await load();
  }
  fitRestyledText(page){
    for(const node of page.canvas.objects){
      const height=page.heights[node.id];
      if(!height)continue;
      const {text,type,styles,...options}=node;
      const measure=new fabric.Textbox(text,{...options,styles:fabric.util.stylesFromArray(styles||[],text)});
      try{
        // Respect manual breaks and limit optical adjustments to 20 percent.
        const orphan=()=>measure.fontSize>node.fontSize*.8&&measure.textLines.some((line,i)=>
          measure._styleMap?.[i]?.offset>0&&(
            /^[\uff0c\u3002\uff01\uff1f\u3001\uff1b\uff1a\uff09\u300b\u3011…,.!?;:)]/.test(line.trim())||
            (node.binding==='title'&&i===measure.textLines.length-1&&Array.from(line.trim()).length===1)
          ));
        while((measure.height>height+1||orphan())&&measure.fontSize>12){
          const size=Math.max(12,Math.floor(measure.fontSize*Math.min(.96,height/measure.height)));
          const factor=size/measure.fontSize;
          node.styles=styles?.map((run,i)=>run.style.fontSize?{...run,style:{...run.style,fontSize:Math.max(8,(node.styles[i].style.fontSize)*factor)}}:run)||[];
          measure.set({fontSize:size,styles:fabric.util.stylesFromArray(node.styles,text)});
          measure.initDimensions();
        }
        if(measure.height>height+1)throw Error(studioText("the_text_needs_more_space_please_retry_the"));
        node.height=measure.height;node.fontSize=measure.fontSize;
      }finally{measure.dispose();}
    }
  }
  async previewPages(host,pages,warnings=[],adaptation,current=()=>true,onPage){
    const warning=host.querySelector('[data-tpl-warnings]');if(warning){warning.classList.toggle('tpl-adapted',!!adaptation&&!warnings.some(w=>w.severity==='error'));warning.hidden=!warnings.length&&!adaptation;warning.textContent=(adaptation?`${studioText("original_layers_kept_pages_fitted_count",{count:adaptation.reflowedPages})}${adaptation.addedPages?studioText("pages_old_count",{old:adaptation.originalPageCount,count:adaptation.pageCount}):''}${studioText('template_summary_separator')}${adaptation.condensedPages?studioText("body_copy_condensed_switch_to_keep_full_text"):studioText("full_text_kept")}${studioText('punctuation')}`:'')+warnings.map(w=>(w.slideIndex!==undefined?studioText("page_page_4",{page:w.slideIndex+1}):'')+studioText(w.message||w,w.messageValues)).join(studioText('template_warning_separator'));}
    const root=host.querySelector('[data-tpl-pages]');root.replaceChildren();
    for(const [index,page] of pages.entries()){if(!current())return;const item=document.createElement('figure'),img=document.createElement('img');img.alt=`${studioText("page_page_3",{page:(page.slideIndex||0)+1})} ${studioText(page.variantName||'')}${studioHtml("preview_2")}`;item.append(img);const caption=document.createElement('figcaption');caption.textContent=`${studioText("page_page_3",{page:(page.slideIndex||0)+1})} · ${page.variantName||studioText("editable_design")}`;item.append(caption);root.append(item);const src=await this.thumbnail(page,300);if(!root.isConnected||!current())return;img.src=src;onPage?.(index+1,pages.length);}
  }
  showError(dialog,error,fallback=studioText("couldn_t_complete_the_template_action_try_again")){let alert=dialog.querySelector('[data-tpl-dialog-error]');if(!alert){alert=document.createElement('div');alert.dataset.tplDialogError='';alert.className='tpl-warnings';alert.setAttribute('role','alert');dialog.querySelector('[data-tpl-dialog-body]').prepend(alert);}alert.textContent=studioErrorMessage(error,fallback);alert.scrollIntoView({block:'nearest'});}
  async adopt(project){
    this.e.checkpoint();clearTimeout(this.e.saveTimer);this.e.project=project;this.e.dirty=false;this.e.generation++;this.e.savedGeneration=this.e.generation;
    await this.e.loadPage();this.e.checkpoint();this.e.onUpdate?.(project);
  }
  textNodes(slides){
    const result=[];for(const [index,slide] of slides.entries()){
      const visit=(nodes,parent)=>{for(const o of nodes){if(typeof o.text==='string'||o.type==='Image'){
        const bottom=parent?parent.height/2:slide.canvas.height*.925,obstacles=nodes.filter(n=>n!==o&&(typeof n.text==='string'||n.type==='Image')&&n.top>o.top+1&&n.left<o.left+o.width*(o.scaleX||1)&&n.left+n.width*(n.scaleX||1)>o.left);
        const limit=Math.min(bottom,...obstacles.map(n=>n.top-28));result.push({o,index,available:Math.max(o.height,limit-o.top)});
      }if(o.objects)visit(o.objects,o);}};visit(slide.canvas.objects,null);
    }return result;
  }
  slotEditor(slides){
    return '<div class="tpl-slot-list">'+this.textNodes(slides).map(({o,index,available})=>{
      const field=o.type==='Image'?(o.role==='background'?'':'image'):o.binding||(['title','body'].includes(o.role)?o.role:'');const options=o.type==='Image'?[['',studioText("fixed_image")],['image',studioText("replaceable_image")]]:[['',studioText("fixed_text")],['title',studioText("title")],['body',studioText("body")],['note',studioText("note")],['kicker',studioText("section")],['footer',studioText("signature")],['pageNumber',studioText("page_number")]];
      const height=field==='body'?Math.max(o.height,Math.min(700,available)):o.height;
      return `<div class="tpl-slot-row"><span title="${this.esc(o.text||o.name)}">${slides.length>1?studioHtml("page_page_4",{page:index+1}):''}${this.esc((o.name||o.text||studioText("image")).slice(0,20))}</span><select data-tpl-slot="${o.id}" aria-label="${studioHtml("content_slot_for_name",{name:o.name||studioText("element")})}">${options.map(([value,label])=>`<option value="${value}" ${field===value?'selected':''}>${label}</option>`).join('')}</select>${o.type==='Image'?'':`<label title="${studioHtml("available_text_height_font_size_adjusts_if_needed")}">${studioHtml("height")}<input data-tpl-height="${o.id}" type="number" min="16" max="${slides[index].canvas.height}" value="${Math.ceil(height)}" aria-label="${studioHtml("available_height_for_name",{name:o.name||studioText("element")})}"></label>`}</div>`;
    }).join('')+'</div>';
  }
  mappings(host){return Object.fromEntries([...host.querySelectorAll('[data-tpl-slot]')].map(el=>[el.dataset.tplSlot,{field:el.value,height:Number(host.querySelector(`[data-tpl-height="${el.dataset.tplSlot}"]`)?.value)||undefined}]));}
  async saveDialog(){
    if(this.e.lockedJob() || this.openingSave || this.saveModal?.open)return;
    this.openingSave=true;
    try{
      await this.e.flush();
      if(this.e.closed)return;
      const d=this.saveModal=this.modal(studioText("save_as_template"),'tpl-save-dialog');
      const body=d.querySelector('[data-tpl-dialog-body]');
      const project=this.e.project, slideIndex=this.e.index, slides=project.draft.slides;
      let selectedScope='deck';
      const defaultName=scope=>`${project.name} ${studioText(scope==='deck'?"set":"single_page")}`.slice(0,80);
      body.innerHTML=`<div class="tpl-form">
        <label>${studioHtml("save_scope")}<select data-tpl-save-scope><option value="deck" selected>${studioHtml("entire_set_count",{count:slides.length})}</option><option value="page">${studioHtml("current_page_only")}</option></select></label>
        <label>${studioHtml("template_name")}<input data-tpl-name maxlength="80" value="${this.esc(defaultName(selectedScope))}"></label>
        <label>${studioHtml("tags")}<input data-tpl-tags placeholder="${studioHtml("e_g_travel_photography_education")}" maxlength="300"></label>
        <label>${studioHtml("description")}<input data-tpl-description maxlength="250" placeholder="${studioHtml("what_is_this_template_for")}"></label>
      </div><h3>${studioHtml("replaceable_content")}</h3><p class="cs-help">${studioHtml("when_applied_this_template_uses_the_new_project")}</p><div data-tpl-save-slots></div>`;
      const scope=body.querySelector('[data-tpl-save-scope]');
      const name=body.querySelector('[data-tpl-name]');
      const slots=body.querySelector('[data-tpl-save-slots]');
      const mappings=new Map();
      const renderSlots=()=>{
        slots.innerHTML=this.slotEditor(selectedScope==='deck'?slides:[slides[slideIndex]]);
        const saved=mappings.get(selectedScope);
        if(!saved)return;
        for(const select of slots.querySelectorAll('[data-tpl-slot]')){
          const mapping=saved[select.dataset.tplSlot];
          if(!mapping)continue;
          select.value=mapping.field;
          const height=slots.querySelector(`[data-tpl-height="${select.dataset.tplSlot}"]`);
          if(height&&mapping.height!==undefined)height.value=mapping.height;
        }
      };
      renderSlots();
      scope.onchange=()=>{
        mappings.set(selectedScope,this.mappings(slots));
        if(name.value===defaultName(selectedScope))name.value=defaultName(scope.value);
        selectedScope=scope.value;
        renderSlots();
      };

      d.querySelector('footer').innerHTML=`<button data-tpl-save-cancel type="button">${studioHtml("cancel")}</button><button data-tpl-save type="button" class="primary">${studioHtml("save_to_my_templates")}</button>`;
      const cancel=d.querySelector('[data-tpl-save-cancel]'), save=d.querySelector('[data-tpl-save]');
      cancel.onclick=()=>d.close();
      d.addEventListener('cancel',event=>{if(save.disabled)event.preventDefault();});
      save.onclick=async()=>{
        const controls=d.querySelectorAll('button,input,select');
        controls.forEach(control=>control.disabled=true);
        save.textContent=studioText("saving_2");
        try{
          const result=await this.call('template_save',{
            revision:project.revision,slideIndex,scope:selectedScope,name:name.value,
            tags:body.querySelector('[data-tpl-tags]').value,
            description:body.querySelector('[data-tpl-description]').value,
            slotMappings:this.mappings(slots)
          });
          if(this.e.closed)return;
          d.close();
          this.tab='mine';

          this.pageCount='all';
          this.query='';
          this.setComposerMode('search');
          this.el('query').value='';
          this.closePageFilter();
          toast(studioText("saved_to_my_templates")+result.name);
          this.e.tools.openPanel('design',true);
        }catch(error){
          if(!d.isConnected)return;
          this.showError(d,error);
          controls.forEach(control=>control.disabled=false);
          save.textContent=studioText("save_to_my_templates");
        }
      };
      name.focus();
      name.select();
    }finally{this.openingSave=false;}
  }
  renameDialog(item){const d=this.modal(studioText("edit_template_details")),body=d.querySelector('[data-tpl-dialog-body]');body.innerHTML=`<label>${studioHtml("name")}<input data-tpl-name value="${this.esc(item.name)}" maxlength="80"></label><label>${studioHtml("tags")}<input data-tpl-tags value="${this.esc((item.tags||[]).join(' '))}"></label><label>${studioHtml("description")}<input data-tpl-description value="${this.esc(item.description)}" maxlength="250"></label>`;d.querySelector('footer').innerHTML=`<button class="primary">${studioHtml("save_details")}</button>`;d.querySelector('footer button').onclick=async()=>{try{await this.call('template_update',{templateId:item.id,name:body.querySelector('[data-tpl-name]').value,tags:body.querySelector('[data-tpl-tags]').value,description:body.querySelector('[data-tpl-description]').value});d.close();await this.refresh();}catch(e){this.showError(d,e);}};}
  async showImportedTemplates(){
    this.tab='mine';this.query='';this.pageCount='all';this.ratioFilter='all';
    this.el('query').value='';
    await this.refresh();
  }
  openImport(onSaved=()=>this.showImportedTemplates()){
    if(this.e.lockedJob())return;
    const d=this.modal(studioText("add_template"),'tpl-add-template');
    const body=d.querySelector('[data-tpl-dialog-body]');
    const option=(kind,icon,label,detail)=>`<button type="button" data-from-${kind} class="tpl-add-option">
      <span class="tpl-add-icon" aria-hidden="true">${CanvasTools.icon(icon)}</span>
      <span class="tpl-add-copy"><strong>${studioHtml(label)}</strong><small>${studioHtml(detail)}</small></span>
      <svg class="tpl-add-chevron" aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="m6 4 4 4-4 4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>`;
    body.innerHTML=`<div class="tpl-add-choices">
      ${option('pptx','upload','import_pptx_template','import_editable_pages_from_a_presentation')}
      ${option('image','image','create_template_from_image','upload_1_10_png_or_jpeg_images_one')}
      </div>
      <input type="file" accept=".pptx" data-pptx hidden>
      <input type="file" accept="image/png,image/jpeg" data-image multiple hidden>`;
    for(const [kind,run] of [['pptx',files=>this.importPptx(files[0],onSaved)],['image',files=>this.importImages(files,onSaved)]]){
      const input=body.querySelector('[data-'+kind+']'),button=body.querySelector('[data-from-'+kind+']');
      button.onclick=()=>input.click();
      input.onchange=async()=>{
        const files=[...input.files],file=files[0];input.value='';
        if(!file)return;
        body.querySelector('[data-tpl-dialog-error]')?.remove();
        if(kind==='pptx'&&(!/\.pptx$/i.test(file.name)||file.size>12*1024*1024)){
          this.showError(d,studioText("choose_a_pptx_file_under_12_mb"));return;
        }
        if(kind==='image'&&files.length>MAX_TEMPLATE_REFERENCE_IMAGES){
          this.showError(d,studioText("choose_up_to_count_images",{count:MAX_TEMPLATE_REFERENCE_IMAGES}));return;
        }
        if(kind==='image'&&files.some(f=>!['image/png','image/jpeg'].includes(f.type)||f.size>20*1024*1024)){
          this.showError(d,studioText("use_png_or_jpeg_files_up_to_20"));return;
        }
        d.close();
        try{await run(files);}catch(error){this.e.error(error);}
      };
    }
  }
  async importImages(files,onSaved){
    const d=this.modal(studioText("create_template_from_image"),'tpl-restyle');
    const body=d.querySelector('[data-tpl-dialog-body]'),footer=d.querySelector('footer');
    const title=files[0].name.replace(/\.[^.]+$/,'').slice(0,80);
    let image;
    try{image=await createImageBitmap(files[0]);}
    catch{this.showError(d,studioText("could_not_read_this_image_choose_another_file"));return;}
    const sourceRatio=image.width/image.height;image.close();
    const near=Object.entries(CANVAS_RATIOS).sort(([,a],[,b])=>Math.abs(Math.log(sourceRatio/(a[0]/a[1])))-Math.abs(Math.log(sourceRatio/(b[0]/b[1]))))[0][0];
    if(!d.open)return;
    body.innerHTML=`<div class="tpl-form">
      <label>${studioHtml("template_name")}<input maxlength="80" data-image-name value="${this.esc(title)}"></label>
      <label>${studioHtml("canvas_ratio")}<select data-image-ratio>${Object.keys(CANVAS_RATIOS).map(r=>`<option ${near===r?'selected':''}>${r}</option>`).join('')}</select></label>
      </div><details class="tpl-image-order"><summary>${studioHtml("count_images_generated_in_list_order",{count:files.length})}</summary><ol>${files.map(file=>`<li>${this.esc(file.name)}</li>`).join('')}</ol></details>
      <p class="tpl-restyle-status" role="status"></p><div class="tpl-preview-pages" data-tpl-pages hidden></div>`;
    const name=body.querySelector('[data-image-name]'),ratio=body.querySelector('[data-image-ratio]'),status=body.querySelector('[role=status]');
    const pages=body.querySelector('[data-tpl-pages]');
    footer.innerHTML=`<button type="button" class="primary">${studioHtml("generate_preview")}</button>`;
    const button=footer.querySelector('button'),close=d.querySelector('[data-tpl-close]');
    let job,ready=false,saved=false;
    d.addEventListener('close',()=>{if(job&&!saved)void this.call('template_image_cancel',{jobId:job.id}).catch(()=>{});},{once:true});
    d.addEventListener('cancel',event=>{if(ready&&button.disabled)event.preventDefault();});
    button.onclick=async()=>{
      button.disabled=true;
      body.querySelector('[data-tpl-dialog-error]')?.remove();
      if(ready){
        close.disabled=true;
        try{
          await this.call('template_image_save',{jobId:job.id,name:name.value});
          saved=true;d.close();await onSaved();
        }catch(error){if(d.open)this.showError(d,error);else this.e.error(error);}
        finally{button.disabled=false;close.disabled=false;}
        return;
      }
      let completed=false;
      ratio.disabled=true;status.textContent=studioText("creating_an_editable_template");
      try{
        const inputs={ratio:ratio.value,label:name.value};
        if(window.mutyRemote){
          inputs.files=files;
          inputs.onProgress=(count,total)=>{status.textContent=studioText("uploading_references_count_total",{count,total});};
        }else{
          inputs.images=[];
          for(const file of files){
            const bitmap=await createImageBitmap(file);
            const canvas=document.createElement('canvas');
            try{
              const scale=Math.min(1,1400/Math.max(bitmap.width,bitmap.height));
              canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
              const context=canvas.getContext('2d');
              context.drawImage(bitmap,0,0,canvas.width,canvas.height);
              let encoded=canvas.toDataURL('image/png');
              if(encoded.length>1800000){
                context.globalCompositeOperation='destination-over';
                context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);
                encoded=canvas.toDataURL('image/jpeg',.9);
              }
              inputs.images.push(encoded.split(',')[1]);
            }finally{bitmap.close();}
          }
        }
        if(!d.open)return;
        job=await this.call('template_image_start',inputs);
        status.textContent=studioText("creating_an_editable_template");
        if(!d.open){void this.call('template_image_cancel',{jobId:job.id}).catch(()=>{});return;}
        const deadline=Date.now()+25*60*1000;
        while(d.open&&Date.now()<deadline){
          const result=await this.call('template_image_status',{jobId:job.id});
          if(!d.open)return;
          if(result.status==='completed'){
            await this.previewPages(body,result.pages??[result.page],[],undefined,()=>d.open);
            if(!d.open)return;
            pages.hidden=false;
            ready=completed=true;button.textContent=studioText("save_to_my_templates");
            return;
          }
          if(result.status!=='running')throw Error(result.error||studioText("couldn_t_generate_a_template_try_again"));
          if(result.completed)status.textContent=studioText("generated_count_total_pages",{count:result.completed,total:files.length});
          await new Promise(resolve=>setTimeout(resolve,1500));
        }
        if(d.open)throw Error(studioText("couldn_t_generate_a_template_try_again"));
      }catch(error){if(d.open)this.showError(d,error,studioText("couldn_t_generate_a_template_try_again"));}
      finally{
        if(!completed&&job)void this.call('template_image_cancel',{jobId:job.id}).catch(()=>{});
        status.textContent='';button.disabled=false;ratio.disabled=ready;
      }
    };
  }
  async startAI(){
    if(this.e.lockedJob())return;const prompt=this.el('query').value.trim()||(this.referenceImage?studioText("create_a_template_using_the_visual_style_of"):'');if(!prompt){const status=this.el('ai-status');status.hidden=false;status.dataset.state='failed';status.textContent=studioText("describe_a_style_or_add_a_reference_file");this.el('query').focus();return;}
    if(this.startingAI||this.aiJob?.status==='running')return;this.startingAI=true;this.el('ai').disabled=true;
    const status=this.el('ai-status');status.hidden=false;status.dataset.state='running';const message=document.createElement('div');message.textContent=studioText("preparing_template_generation");status.replaceChildren(message);
    try{await this.e.flush();const job=await this.call('template_ai_start',{revision:this.e.project.revision,prompt,referenceFiles:this.referenceImage?[this.referenceImage]:[],slideIndex:this.e.index});this.aiJob=job;this.pendingAITrialJob=job.id;try{sessionStorage.setItem(this.aiStorageKey,job.id);}catch{}this.el('ai-results').hidden=true;await this.pollAI();}
    catch(error){status.dataset.state='failed';message.textContent=studioErrorMessage(error,studioText("couldn_t_generate_a_template_try_again"));status.replaceChildren(message);}
    finally{this.startingAI=false;this.el('ai').disabled=this.aiJob?.status==='running';}
  }
  async pollAI({restoring=false}={}){
    clearTimeout(this.aiTimer);if(this.e.closed||!this.aiJob)return;
    const job=await this.call('template_ai_status',{jobId:this.aiJob.id});if(this.e.closed)return;this.aiJob=job;
    clearTimeout(this.aiStatusTimer);
    const status=this.el('ai-status');
    if(job.status!=='running'){try{sessionStorage.removeItem(this.aiStorageKey);}catch{}}
    if(restoring&&['cancelled','failed'].includes(job.status)){status.hidden=true;this.el('ai').disabled=false;return;}
    status.hidden=false;status.dataset.state=job.status;status.replaceChildren();const message=document.createElement('div');message.textContent=studioText(job.message);status.append(message);this.el('ai').disabled=job.status==='running';
    if(job.status==='running'){const stop=document.createElement('button');stop.className='tpl-stop-generation';stop.textContent='■';stop.setAttribute('aria-label',studioText("stop_generating"));stop.title=studioText("stop_generating");stop.onclick=async()=>{try{this.aiJob=await this.call('template_ai_cancel',{jobId:job.id});await this.pollAI();}catch(e){this.e.error(e);}};status.append(stop);this.aiTimer=setTimeout(()=>this.pollAI().catch(e=>this.e.error(e)),1800);return;}
    if(job.status==='cancelled'){this.aiStatusTimer=setTimeout(()=>{if(!this.e.closed)status.hidden=true;},3000);return;}
    if(job.status==='failed'){const dismiss=document.createElement('button');dismiss.textContent=studioText("close");dismiss.onclick=()=>{status.hidden=true;};status.append(dismiss);return;}
    if(job.status==='completed'){
      const root=this.el('ai-results');root.hidden=this.tab!=='recommended';
      const saved=[];for(let i=0;i<job.candidates.length;i++){const item=job.savedTemplates?.[i]?{id:job.savedTemplates[i]}:await this.call('template_ai_save',{jobId:job.id,candidateIndex:i});saved.push(item);}
      const mine=await this.call('template_list',{tab:'mine'});
      this.aiItems=saved.map(item=>mine.templates.find(t=>t.id===item.id)).filter(Boolean);
      root.innerHTML=this.aiItems.map((c,i)=>`<article class="tpl-card tpl-card-candidate" data-template-shape="${templateCardLayout(c).shape}"><button class="tpl-card-preview" style="--template-ratio:${templateCardLayout(c).aspect}" data-tpl-open="${c.id}" data-tpl-candidate="${i+1}" aria-label="${studioHtml("preview_ai_template_index",{index:i+1})}"><span class="tpl-thumb" data-tpl-thumb="${c.id}"></span><span class="tpl-badge" aria-hidden="true">${studioHtml("page_page_total",{page:1,total:c.variants.length})}</span></button><div class="tpl-card-meta"><button class="tpl-card-name" data-tpl-open="${c.id}" data-tpl-candidate="${i+1}">${this.esc(c.name)}</button><button data-tpl-details="${c.id}" aria-label="${studioHtml("details_for_name",{name:c.name})}" title="${studioHtml("details_and_more")}">⋯</button><button data-tpl-favorite="${c.id}" aria-label="${studioHtml("favorite_name",{name:c.name})}" aria-pressed="${!!c.favorite}" title="${studioHtml("favorites")}">${c.favorite?'★':'☆'}</button></div></article>`).join('');
      this.bindCarousels(this.aiItems,this.epoch);
      for(const item of this.aiItems)await this.renderThumbnail(item,this.epoch,0);
      if(this.pendingAITrialJob===job.id&&!this.e.closed){this.pendingAITrialJob=null;if(this.aiItems[0])await this.preview(this.aiItems[0].id);}
    }
  }
  async previewCandidate(candidateIndex){
    const item=this.aiItems?.[candidateIndex];if(item)await this.preview(item.id);
  }

  async importPptx(file,onSaved){
    const d=this.modal(studioText("import_pptx_template"));
    const body=d.querySelector('[data-tpl-dialog-body]'),footer=d.querySelector('footer');
    const close=d.querySelector('[data-tpl-close]');
    footer.innerHTML='<div class="tpl-import-progress" hidden><span role="status"></span><progress></progress></div>';
    const progress=footer.firstElementChild,message=progress.querySelector('span'),bar=progress.querySelector('progress');
    const labels={
      read:"preparing_a_preview_of_text_images_and_groups",
      upload:"uploading_pptx",
      convert:"converting_pptx",
      prepare:"preparing_the_preview",
      pages:"rendering_previews_count_total",
      images:"uploading_template_images_count_total",
      save:"saving_template",
    };
    function update(stage,count,total){
      const label=studioText(labels[stage],{count,total});
      progress.hidden=false;
      message.textContent=label;
      bar.setAttribute('aria-label',label);
      if(total){bar.max=total;bar.value=count;}else bar.removeAttribute('value');
    }
    let preview;
    update('read');
    try{
      const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(Error(studioText("couldn_t_read_file")));reader.readAsDataURL(file);});
      if(!d.open)return;
      preview=await this.call('template_pptx_preview',{name:file.name,data,onProgress:update});
      if(!d.open)return;
      d.querySelector('[data-tpl-dialog-subtitle]').textContent=studioText("pages_pages_text_boxes_texts_images_images_groups",preview.report);
      body.innerHTML=`<div class="tpl-form"><label>${studioHtml("template_name")}<input data-tpl-name maxlength="80" value="${this.esc(preview.name)}"></label><label>${studioHtml("tags")}<input data-tpl-tags value="${studioHtml("pptx_import")}"></label></div><div class="tpl-preview-pages" data-tpl-pages></div><h3>${studioHtml("check_title_body_and_image_placeholders")}</h3>${this.slotEditor(preview.pages.map(p=>({canvas:p.canvas})))}`;
      const warnings=preview.warnings||[];
      if(warnings.length){
        const details=document.createElement('details');
        details.className='tpl-import-details';
        const summary=document.createElement('summary'),list=document.createElement('ul');
        summary.textContent=studioText("some_elements_may_differ_from_the_original_conversion",{count:warnings.length});
        for(const warning of warnings){
          const item=document.createElement('li');
          item.textContent=(warning.slideIndex===undefined?'':studioText("page_page_4",{page:warning.slideIndex+1}))+studioText(warning.message||warning,warning.messageValues);
          list.append(item);
        }
        details.append(summary,list);
        body.querySelector('[data-tpl-pages]').before(details);
      }
      update('pages',0,preview.pages.length);
      await this.previewPages(body,preview.pages,[],undefined,()=>d.open,(count,total)=>update('pages',count,total));
    }catch(error){
      if(d.open)this.showError(d,error,studioText("couldn_t_read_this_pptx_choose_another_file"));
      return;
    }finally{progress.hidden=true;}
    if(!d.open)return;
    footer.insertAdjacentHTML('beforeend',`<span>${studioHtml("import_into_the_template_library_and_keep_the")}</span><button class="primary">${studioHtml("import_to_library")}</button>`);
    const hint=footer.querySelector(':scope > span'),button=footer.querySelector('button');
    d.addEventListener('cancel',event=>{if(button.disabled)event.preventDefault();});
    button.onclick=async()=>{
      button.disabled=true;close.disabled=true;hint.hidden=true;
      body.querySelector('[data-tpl-dialog-error]')?.remove();
      update('save');
      try{
        await this.call('template_pptx_import',{importId:preview.importId,name:body.querySelector('[data-tpl-name]').value,tags:body.querySelector('[data-tpl-tags]').value,slotMappings:this.mappings(body),onProgress:update});
      }catch(error){
        this.showError(d,error);
        return;
      }finally{
        button.disabled=false;close.disabled=false;hint.hidden=false;progress.hidden=true;
      }
      d.close();await onSaved().catch(error=>this.e.error(error));
    };
  }

  async generate(){await this.startAI();}
  pageChanged(){this.stopCarousel();}
  dispose(){clearTimeout(this.aiStatusTimer);if(this.onPageFilterOutside)document.removeEventListener('pointerdown',this.onPageFilterOutside);this.stopCarousel();if(this.onCarouselVisibility)document.removeEventListener('visibilitychange',this.onCarouselVisibility);this.epoch++;this.thumbnailObserver?.disconnect();clearTimeout(this.aiTimer);clearTimeout(this.pageTimer);for(const d of this.dialogs)d.close();this.dialogs.clear();this.thumbnails.clear();}
}
