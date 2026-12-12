const ratioReflowTipKey = 'muty-design:hide-ratio-reflow-tip';

function studioObjectId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}

function studioErrorMessage(error, fallback) {
  const value = typeof error === 'string' ? error : error?.message;
  const message = typeof value === 'string' ? value.trim() : '';
  if (/Transport send error|HTTP request failed|error sending request for url|Failed to fetch|Load failed/i.test(message)) {
    console.error('[Muty Design connection]', error);
    return fallback || studioText("connection_interrupted_try_again");
  }
  if (!message || /(?:\b(?:TypeError|ReferenceError|SyntaxError|RangeError)\b|Cannot read propert|Cannot (?:set|destructure)|is not (?:a function|defined|iterable)|MCP error -\d+|Unexpected (?:token|end))/i.test(message)) {
    console.error('[Muty Design]', fallback, error);
    return fallback || studioText("couldn_t_complete_this_action_try_again");
  }
  return studioText(message);
}

// Third-step canvas. The host remains mounted across workbench status updates and Chinese IME input.
class CanvasStudio {
  static async mount({ project, api, onNavigate, onUpdate, onOpen, templates, host, index = 0 }) {
    const editor = new CanvasStudio(project, api, onNavigate, templates, host, onUpdate, index);
    editor.onOpen = onOpen;
    try { await editor.start(); return editor; }
    catch (error) {
      editor.closed = true; clearTimeout(editor.saveTimer); clearTimeout(editor.jobTimer); clearTimeout(editor.errorTimer); editor.resizeObserver?.disconnect(); editor.stopDisplayWatching(); editor.templateLibrary?.dispose(); editor.shortcuts?.dispose(); editor.tools?.dispose();
      window.removeEventListener('beforeunload', editor.onBeforeUnload); editor.runtime?.stopMotion(editor.canvas); await editor.canvas?.dispose(); editor.dialog?.remove(); throw error;
    }
  }
  constructor(project, api, onNavigate, templates, host, onUpdate, index) {
    this.project = structuredClone(project); this.api = api; this.onNavigate = onNavigate; this.templates = templates; this.host = host; this.onUpdate = onUpdate;
    this.index = Math.min(index, project.draft.slides.length - 1); this.runtime = createCanvasRuntime(window.fabric); this.assets = new Map(); this.pastedImages = new Map();
    this.history = []; this.future = []; this.dirty = false; this.loading = false; this.closed = false;
    this.generation = 0; this.savedGeneration = 0; this.queue = Promise.resolve();
  }
  el(id) { return this.dialog.querySelector('[data-cs="' + id + '"]'); }
  esc(value) { return String(value ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
  async start() {
    this.dialog = document.createElement('section'); this.dialog.className = 'canvas-studio canvas-inline'; this.dialog.setAttribute('aria-label', studioText("design_editor"));
    this.dialog.innerHTML = `<header class="cs-header"><div class="row"><strong>${studioHtml("design_editor_2")}</strong><button data-cs="undo" title="${studioHtml("undo_ctrl_z")}">↶</button><button data-cs="redo" title="${studioHtml("redo_shift_ctrl_z")}">↷</button></div><div class="row">${ratioPicker("canvas-ratio", 'data-cs="ratio"', canvasRatio(this.project.draft.slides[this.index].canvas))}<div class="cs-reflow-anchor"><button data-cs="reflow" class="cs-icon-button" type="button" title="${studioHtml("reflow_for_this_ratio")}" aria-label="${studioHtml("reflow_for_this_ratio")}">${CanvasTools.icon("reflow")}</button>
        <div class="cs-reflow-tip" data-cs="reflow-tip" hidden>
          <p aria-live="polite">${studioHtml("layout_feels_off_use_the_button_above_to")}</p>
          <button class="cs-reflow-dismiss" data-cs="reflow-dismiss" type="button" aria-label="${studioHtml("dismiss")}">×</button>
          <button class="cs-reflow-opt-out" data-cs="reflow-opt-out" type="button">${studioHtml("don_t_show_again")}</button>
        </div>
      </div><button data-cs="close" class="primary">${studioHtml("publish_export")}</button></div></header>
      <div class="cs-workspace"><div class="cs-notice-row" data-cs="error" hidden><div class="cs-error">
        <span class="cs-error-icon" aria-hidden="true">!</span><span data-cs="error-message" role="alert"></span>
        <button data-cs="error-retry" type="button" hidden>${studioHtml("retry_save")}</button>
        <button data-cs="error-dismiss" type="button" aria-label="${studioHtml("dismiss")}" title="${studioHtml("dismiss")}">×</button>
      </div></div>
      <nav class="cs-rail" aria-label="${studioHtml("design_tools")}"><button data-cs="tab-design" data-panel="design" aria-expanded="false">▧<span>${studioHtml("templates")}</span></button><button data-panel="assets">◇<span>${studioHtml("assets")}</span></button><button data-cs="add-text">T<span>${studioHtml("text")}</span></button><button data-cs="upload">↥<span>${studioHtml("upload")}</span></button><button data-panel="ai">✦<span>${studioHtml("ai_design")}</span></button><button data-cs="tab-layers" data-panel="layers">▤<span>${studioHtml("layers")}</span></button><button data-panel="position" title="${studioHtml("arrange_and_position_2")}">⌖<span>${studioHtml("arrange")}</span></button><input data-cs="file" type="file" accept="image/png,image/jpeg,image/webp" hidden></nav>
      <aside class="cs-left" data-cs="drawer" hidden><div class="cs-drawer-heading"><strong data-cs="panel-title">${studioHtml("design_templates")}</strong><button data-cs="drawer-close" aria-label="${studioHtml("close_tools")}">×</button></div>
      <section data-cs="design-panel" hidden><p class="cs-help">${studioHtml("all_elements_remain_editable_after_applying_a_template")}</p><div class="cs-templates">${this.templates.map((t) => `<button data-template="${t.id}" class="cs-template cs-template-${t.id}"><span class="cs-template-visual">FIELDNOTES<br>${studioHtml("highlights")}</span><strong>${this.esc(t.name)}</strong><small>${this.esc(t.description)}</small></button>`).join('')}</div></section>
      <section data-cs="assets-panel" hidden><div class="cs-asset-filters"><div class="cs-asset-search">${CanvasTools.icon("search")}${searchField(`<input data-cs="asset-search" type="search" placeholder="${studioHtml("search_assets")}" aria-label="${studioHtml("search_assets")}">`)}</div><nav data-cs="asset-category" class="cs-asset-categories" aria-label="${studioHtml("assets.categories")}"></nav></div><div data-cs="basic-shapes"><p class="cs-label">${studioHtml("basic_shapes")}</p><div class="cs-asset-shapes"><button data-cs="add-rect">${studioHtml("rectangle")}</button><button data-cs="add-circle">${studioHtml("circle")}</button><button data-cs="add-path">${studioHtml("brushstroke")}</button><button data-command="add-label">${studioHtml("text_label")}</button><button data-command="add-line">${studioHtml("line")}</button><button data-command="add-arrow">${studioHtml("arrow")}</button></div></div><p class="cs-label" data-cs="asset-heading">${studioHtml("project_images")}</p><div data-cs="asset-list" class="cs-asset-grid"></div><div data-cs="asset-more" class="cs-asset-more" role="status" hidden></div></section>
      <section data-cs="ai-panel" hidden><p class="cs-help">${studioHtml("describe_the_design_you_want_all_text_stays")}</p><textarea data-cs="prompt" rows="4" maxlength="2000" placeholder="${studioHtml("e_g_keep_the_editorial_look_and_add")}"></textarea><label class="cs-check"><input type="checkbox" data-cs="generate-image" checked>${studioHtml("generate_an_ai_background")}</label><button data-cs="rewrite" class="cs-full">${studioHtml("rewrite_page_text")}</button><button data-cs="ai-design" class="primary cs-full">${studioHtml("redesign_page")}</button><button data-cs="ai-background" class="cs-full">${studioHtml("generate_background_only")}</button><button data-cs="background-upload" class="cs-full">${studioHtml("upload_a_background")}</button><p class="cs-label">${studioHtml("selected_elements")}</p><textarea data-cs="selection-prompt" rows="3" maxlength="2000" placeholder="${studioHtml("e_g_shorten_to_two_lines_and_keep")}"></textarea><button data-command="ai-selection" class="primary cs-full">${studioHtml("rewrite_selected_text")}</button><div data-cs="ai-proposal" hidden></div></section>
      <section data-cs="layers-panel" hidden><div class="row"><button data-layer-filter="all" class="active">${studioHtml("all")}</button><button data-layer-filter="overlap">${studioHtml("overlapping")}</button><button data-command="exit-group" hidden data-cs="exit-group">${studioHtml("exit_group")}</button></div><p class="cs-help">${studioHtml("drag_rows_to_reorder_expand_a_group_to")}</p><div data-cs="layers"></div></section>
      <section data-cs="position-panel" hidden><div data-cs="inspector"></div></section>
      <section data-cs="fonts-panel" hidden>${searchField(`<input type="search" data-cs="font-search" placeholder="${studioHtml("search_by_font_name")}" aria-label="${studioHtml("search_fonts")}">`)}<div data-cs="font-list"></div></section>
      <section data-cs="effects-panel" hidden><div data-cs="effects"></div></section>
</aside>
      <main class="cs-stage"><div data-cs="context-dock" class="cs-context-dock" hidden><div class="cs-toolbar" data-cs="context" role="toolbar" aria-label="${studioHtml("tools_for_selected_elements")}"></div></div><div data-cs="popover" class="cs-popover" hidden></div><div class="cs-group-crumb" data-cs="group-crumb" hidden></div><div class="cs-canvas-wrap" data-cs="canvas-wrap"><canvas data-cs="canvas"></canvas><svg data-cs="guides" class="cs-guides"></svg><svg data-cs="selection-outline" class="cs-guides cs-selection-outline" aria-hidden="true"></svg></div><div data-cs="floating" class="cs-floating" hidden></div><div data-cs="crop-bar" class="cs-crop-bar" hidden></div><div data-cs="overview" class="cs-overview" hidden></div><div class="cs-page-strip" data-cs="page-strip" aria-label="${studioHtml("pages")}"></div><footer class="cs-pages"><div class="row"><button data-cs="prev">‹</button><span data-cs="page-label"></span><button data-cs="next">›</button><button data-cs="add-page">${studioHtml("page_2")}</button><button data-cs="duplicate-page" title="${studioHtml("duplicate_page")}">${studioHtml("duplicate_page_2")}</button><button data-cs="delete-page">${studioHtml("delete_page")}</button><button data-cs="page-earlier">${studioHtml("move_earlier")}</button><button data-cs="page-later">${studioHtml("move_later")}</button></div><div class="row"><button data-cs="save-template" class="cs-icon-button" type="button" title="${studioHtml("save_as_template")}" aria-label="${studioHtml("save_as_template")}">${CanvasTools.icon('save')}</button><button type="button" class="cs-icon-button" data-command="page-settings" aria-expanded="false" title="${studioHtml("page_background")}" aria-label="${studioHtml("page_background")}">${CanvasTools.icon('paint')}</button><button type="button" class="cs-icon-button" data-cs="motion-preview" data-command="motion-preview" aria-disabled="true" title="${studioHtml("preview_motion")}" aria-label="${studioHtml("preview_motion")}">${CanvasTools.icon('play')}</button><button data-command="overview">${studioHtml("overview")}</button><select data-cs="zoom" aria-label="${studioHtml("canvas_zoom")}" title="${studioHtml("fit_to_window")}" data-fit-title="${studioHtml("fit_to_window")}"><option value="fit">${studioHtml("fit")}</option><option value="0.2">20%</option><option value="0.35">35%</option><option value="0.5">50%</option><option value="0.75">75%</option><option value="1">100%</option></select><button data-command="shortcuts-help" class="cs-shortcuts-trigger" title="${studioHtml("shortcuts")}" aria-label="${studioHtml("canvas_shortcuts")}">?</button></div></footer></main></div>
      <div class="cs-menu" data-cs="menu" hidden></div><div class="cs-job" data-cs="job" hidden><strong data-cs="job-status"></strong><button data-cs="cancel-job">${studioHtml("stop_generating")}</button></div>`;
    this.host.replaceChildren(this.dialog);
    const back = document.querySelector('.back-preview');
    if (back) {
      back.textContent = '‹'; back.title = studioText("shared.zuru_ck_zur_vorschau"); back.setAttribute('aria-label', studioText("shared.zuru_ck_zur_vorschau"));
      this.previewBack = back; this.previewBackParent = back.parentElement;
      this.dialog.querySelector('.cs-header > .row').prepend(back);
    }
    this.canvas = new fabric.Canvas(this.el('canvas'), { width: 1080, height: 1440, preserveObjectStacking: true, enableRetinaScaling: true, selection: true, targetFindTolerance:3, selectionFullyContained:false, selectionColor:"rgba(255,49,88,.08)", selectionBorderColor:"#dc718b" });
    // Density belongs to the display, never the saved design or fixed-size PNG export.
    this.canvas.getRetinaScaling = () => Math.max(2, window.devicePixelRatio || 1);
    this.el('prompt').value = this.project.draft.slides[this.index].canvas.designPrompt || this.project.topic || (this.project.draft.title === studioText("new_design") ? '' : this.project.draft.title);
    this.onBeforeUnload = (event) => { if (this.dirty || this.saving) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', this.onBeforeUnload);
    this.tools = new CanvasTools(this);
    this.canvas.on('object:modified', (event) => { if (this.tools.crop) this.tools.cropBounds(); else { this.tools.normalizeText(event.target); this.changed(); } });
    this.canvas.on('text:changed', () => this.changed(false));
    this.canvas.on('text:editing:exited', () => this.changed());
    ['selection:created','selection:updated','selection:cleared'].forEach((event) => this.canvas.on(event, () => { if (!this.loading) this.inspector(); }));
    // An early click must not edit a scene that is still being restored.
    this.dialog.inert = true;
    this.bind(); this.tools.connect(); this.shortcuts = new CanvasShortcuts(this);
    await this.loadPage();
    this.history = [this.snapshot()];
    this.templateLibrary=new CanvasTemplateLibrary(this);
    this.resizeObserver = new ResizeObserver(() => this.zoom()); this.resizeObserver.observe(this.el('canvas-wrap'));
    this.onDisplayResize = () => {this.updateViewportHeight();this.zoom();}; window.addEventListener('resize', this.onDisplayResize);
    window.visualViewport?.addEventListener('resize',this.onDisplayResize);
    this.updateViewportHeight();this.zoom();
    this.watchPixelRatio();
    // Some desktop WebViews change DPR without emitting resize or resolution-query events.
    this.densityTimer=setInterval(() => { if (!this.closed && this.displayDensity !== this.canvas.getRetinaScaling()) this.zoom(); }, 500);
    this.dialog.inert = false;
    if (!this.canvas.getObjects().length) this.el('canvas-wrap').focus({preventScroll:true});
    void this.tools.loadFonts();
    if(window.mutyRemote)this.imageHistoryTimer=setInterval(()=>{
      void this.keepImageHistory().catch(error=>console.warn('Could not renew image history',error));
    },60*60*1000);
    if (this.project.job?.status === 'running') this.pollJob();
  }
  bind() {
    const click = (id, handler) => { const button=this.el(id); if(button) button.onclick=()=>Promise.resolve().then(handler).catch(error=>this.error(error)); };
    click('close', async () => { await this.flush(); await this.onNavigate(3); });
    const save = () => this.saveDesign().catch(error => this.error(error, { save: true }));
    click('error-retry', save);
    click('save-template', () => this.templateLibrary.saveDialog());
    this.el('error-dismiss').onclick = (event) => {
      event.preventDefault(); event.stopPropagation();
      this.dismissError();
    };
    click('undo', () => this.undo()); click('redo', () => this.redo());
    const pageHeight=()=>this.project.draft.slides[this.index].canvas.height;
    click('add-text', () => this.add(new fabric.Textbox(studioText("double_click_to_edit_text"), { left: 160, top: Math.min(400,pageHeight()*.3), width: 750, fontSize: 64, fontFamily: window.mutyRemote?.defaultFont || 'PingFang SC', fill: this.project.draft.slides[this.index].canvas.templateId === 'photo' ? '#ffffff' : '#273e31', textBackgroundColor: 'transparent', splitByGrapheme: true })));
    click('add-rect', () => this.add(new fabric.Rect({ left: 180, top: Math.min(550,pageHeight()*.35), width: 600, height: 200, fill: '#f5dc81', rx: 12, ry: 12 })));
    click('add-circle', () => this.add(new fabric.Circle({ left: 280, top: Math.min(500,pageHeight()*.25), radius: Math.min(160,pageHeight()*.24), fill: '#ea967d' })));
    click('add-path', () => this.add(new fabric.Path('M 0 30 Q 170 110 430 0', { left: 200, top: 650, fill: 'transparent', stroke: '#f4d574', strokeWidth: 9, strokeUniform: true })));
    click('delete', () => this.remove()); click('duplicate', () => this.duplicate());
    click('group', () => this.group()); click('ungroup', () => this.ungroup());
    click('upload', () => { this.uploadAsBackground = false; this.el('file').click(); });
    click('background-upload', () => { this.uploadAsBackground = true; this.el('file').click(); });
    this.el('file').onchange = async (event) => { try { if (event.target.files[0]) await this.upload(event.target.files[0], this.uploadAsBackground); } catch (error) { this.error(error); } finally { event.target.value = ''; } };
    click('page-earlier', () => this.movePage(-1)); click('page-later', () => this.movePage(1));
    click('prev', () => this.page(this.index - 1)); click('next', () => this.page(this.index + 1));
    click('add-page', () => this.addPage(false)); click('duplicate-page', () => this.addPage(true)); click('delete-page', () => this.deletePage());
    click('rewrite', () => this.rewrite()); click('ai-design', () => { this.templateLibrary.el('query').value=this.el('prompt').value;this.tools.openPanel('design',true);return this.templateLibrary.startAI(); }); click('ai-background', () => this.generate(true));
    click('cancel-job', async () => { this.project = await this.api('cancel', { id: this.project.id, jobId: this.project.job?.id }); this.onUpdate?.(this.project); this.finishJob(); });
    this.el('zoom').onchange = () => this.zoom();
    click('reflow', () => {
      this.el('reflow-tip').hidden = true;
      return this.templateLibrary?.preview(null,{reflow:true});
    });
    const dismissReflowTip = () => {
      this.el('reflow-tip').hidden = true;
      this.el('reflow').focus();
    };
    click('reflow-dismiss', dismissReflowTip);
    click('reflow-opt-out', () => {
      this.hideRatioReflowTip = true;
      try { localStorage.setItem(ratioReflowTipKey, 'true'); } catch {}
      dismissReflowTip();
    });
    bindOptionPicker(this.el('ratio'));
    this.el('ratio').onchange = event => {
      this.changeRatio(event.target.value).catch(error => this.error(error));
    };
    this.dialog.querySelectorAll('[data-template]').forEach((button) => button.onclick = () => this.applyTemplate(button.dataset.template).catch((error) => this.error(error)));

  }
  async resolve(ref) {
    const local = this.pastedImages.get(ref?.id);
    if (local) return local.image;
    const key = JSON.stringify(ref);
    if (!this.assets.has(key)) this.assets.set(key, this.api('canvas_asset', { id: this.project.id, assetRef: ref }).catch((error) => { this.assets.delete(key); throw error; }));
    return this.assets.get(key);
  }
  *pastedObjects(draft) {
    const stack=draft.slides.flatMap(slide=>slide.canvas?.objects||[]);
    while(stack.length){
      const object=stack.pop();
      if(this.pastedImages.has(object.assetRef?.id))yield object;
      if(object.objects)stack.push(...object.objects);
    }
  }
  async persistPastedImages(draft) {
    for(const object of this.pastedObjects(draft)){
      const entry=this.pastedImages.get(object.assetRef.id);
      if(!entry.ref){
        const {asset,project}=await this.api('background_upload',{id:this.project.id,revision:this.project.revision,name:entry.name,data:entry.image.dataUrl.split(',')[1]});
        this.project.revision=project.revision;
        if(project.sources)this.project.sources=project.sources;
        this.project.designAssets=project.designAssets;
        entry.ref=asset.ref||{kind:'design',id:asset.id};
        this.assets.set(JSON.stringify(entry.ref),entry.image);
        const localId=object.assetRef.id;
        for(const node of this.tools.walk()){
          if(node.assetRef?.id===localId)node.assetRef=entry.ref;
        }
        // Preserve undo boundaries when a local preview acquires its permanent reference.
        const before=JSON.stringify(object.assetRef),after=JSON.stringify(entry.ref);
        for(const stack of [this.history,this.future]){
          for(let i=0;i<stack.length;i++){
            if(!stack[i].includes(before))continue;
            const previous=stack[i];
            stack[i]=previous.replaceAll(before,after);
            this.historyPageIndices?.set(stack[i],this.historyPageIndices.get(previous));
          }
        }
      }
      object.assetRef=entry.ref;
    }
  }
  capture() {
    if (this.loading || this.tools?.crop) return;
    const slide = this.project.draft.slides[this.index];
    slide.canvas = this.runtime.serialize(this.canvas, slide.canvas);
    for(const object of this.pastedObjects(this.project.draft)){
      const ref=this.pastedImages.get(object.assetRef.id).ref;
      if(ref)object.assetRef=ref;
    }
    const walk = (objects) => objects.flatMap((object) => [object, ...(object.objects ? walk(object.objects) : [])]);
    const objects = walk(slide.canvas.objects);
    for (const field of ['title', 'body', 'note']) {
      const nodes = objects.filter((object) => object.binding === field && typeof object.text === 'string');
      if (nodes.length) slide[field] = nodes.map((object) => object.text).join(nodes.every(o=>o.bindingJoin==='concat')?'':'\n');
    }
  }
  snapshot() { this.capture(); return JSON.stringify(this.project.draft); }
  changed(checkpoint = true) {
    if (this.loading || this.closed || this.tools?.crop) return;
    if(JSON.stringify(this.runtime.serialize(this.canvas,this.project.draft.slides[this.index].canvas))!==JSON.stringify(this.project.draft.slides[this.index].canvas))this.project.draft.slides[this.index].manualDesign=true;
    this.capture(); this.generation++; this.dirty = true;
    if (checkpoint) this.checkpoint();
    clearTimeout(this.saveTimer); this.saveTimer = setTimeout(() => this.autoSave().catch(error=>this.error(error, { save: true })), this.pastedObjects(this.project.draft).next().done ? 1300 : 12000);
    this.layers(); this.pageStrip(); if (checkpoint) this.inspector();
  }
  checkpoint() {
    const value = this.snapshot();
    this.historyPageIndices||=new Map();this.historyPageIndices.set(value,this.index);
    if(this.historyPageIndices.size>80)for(const key of this.historyPageIndices.keys())if(!this.history.includes(key)&&!this.future.includes(key))this.historyPageIndices.delete(key);
    if (this.history.at(-1) !== value) { this.history.push(value); if (this.history.length > 40) this.history.shift(); this.future = []; }
    this.historyButtons();
  }
  async autoSave(){
    if(this.closed||this.failedSaveGeneration===this.generation)return;
    this.checkpoint();await this.flush();
  }
  historyButtons() { this.el('undo').disabled = this.history.length <= 1 && !this.project.editHistory?.canUndo; this.el('redo').disabled = !this.future.length && !this.project.editHistory?.canRedo; }
  runHistory(method){clearTimeout(this.saveTimer);const next=(this.historyQueue||Promise.resolve()).catch(()=>{}).then(async()=>{if(this.closed)return;this.historyBusy=true;try{return await this[method]();}finally{this.historyBusy=false;}});this.historyQueue=next;return next;}
  undo(){return this.runHistory('undoNow');}
  redo(){return this.runHistory('redoNow');}
  async undoNow() {
    clearTimeout(this.saveTimer);
    if (this.lockedJob()) return;
    this.checkpoint(); if (this.history.length < 2) return this.savedHistory("undo_edit");
    const undone=this.history.pop();this.future.push(undone);
    const before=JSON.parse(this.history.at(-1)),after=JSON.parse(undone);
    const signature=d=>d.slides.map(s=>s.id||s.canvas?.objects?.[0]?.id||s.title||'');
    const oldOrder=signature(before),newOrder=signature(after);
    const reordered=oldOrder.join('|')!==newOrder.join('|')&&[...oldOrder].sort().join('|')===[...newOrder].sort().join('|');
    const editIndex=before.slides.length===after.slides.length&&!reordered?this.historyPageIndices?.get(undone):undefined;
    this.project.draft = before;
    this.index = Math.min(editIndex??this.historyPageIndices?.get(this.history.at(-1))??this.index, this.project.draft.slides.length - 1); await this.loadPage(); this.history[this.history.length-1]=this.snapshot();this.historyPageIndices?.set(this.history.at(-1),this.index);this.changed(false); this.historyButtons();
  }
  async redoNow() {
    clearTimeout(this.saveTimer);
    if (this.lockedJob()) return;
    if (!this.future.length) return this.savedHistory('redo_edit');
    const value = this.future.pop(); this.history.push(value); this.project.draft = JSON.parse(value);
    this.index = Math.min(this.historyPageIndices?.get(this.history.at(-1))??this.index, this.project.draft.slides.length - 1); await this.loadPage(); this.history[this.history.length-1]=this.snapshot();this.historyPageIndices?.set(this.history.at(-1),this.index);this.changed(false); this.historyButtons();
  }
  async savedHistory(action) {
    const available = action === 'undo_edit' ? this.project.editHistory?.canUndo : this.project.editHistory?.canRedo;
    if (!available) return;
    await this.flush(); this.project = await this.api(action, { id: this.project.id, revision: this.project.revision });
    this.index = Math.min(this.index, this.project.draft.slides.length - 1); await this.loadPage(); this.history = [this.snapshot()]; this.future = []; this.historyButtons();
    this.onUpdate?.(this.project);
  }
  async changeRatio(ratio) {
    const selected = this.el('ratio');
    const current = canvasRatio(this.project.draft.slides[this.index].canvas);
    if (this.lockedJob() || this.loading || this.ratioChanging || this.tools?.crop || current === ratio) {
      setPickerValue(selected,current);
      return;
    }
    this.ratioChanging = true;
    this.setJobUI(true);
    try {
      this.canvas.getActiveObject()?.exitEditing?.();
      this.checkpoint();
      await this.flush();
      const updated = await this.api('canvas_change_ratio', {
        id: this.project.id, revision: this.project.revision, ratio,
      });
      await this.templateLibrary.adopt(updated);
    } finally {
      this.ratioChanging = false;
      setPickerValue(selected,canvasRatio(this.project.draft.slides[this.index].canvas));
      if (!this.closed) this.setJobUI(this.lockedJob());
    }
    if (!this.closed && canvasRatio(this.project.draft.slides[this.index].canvas) !== current) {
      let optedOut = this.hideRatioReflowTip;
      try { optedOut ||= localStorage.getItem(ratioReflowTipKey) === 'true'; } catch {}
      if (!optedOut) this.el('reflow-tip').hidden = false;
    }
    if (this.templateLibrary?.panel && !this.templateLibrary.panel.hidden) {
      void this.templateLibrary.refresh().catch(error => this.error(error));
    }
  }
  async loadPage() {
    this.sceneVersion=(this.sceneVersion||0)+1;
    this.tools?.leaveGroup();
    this.loading = true;
    try {
      await this.runtime.load(this.canvas, this.project.draft.slides[this.index].canvas, (ref) => this.resolve(ref));
      this.el('page-label').textContent = `${studioText("page_page_count",{page:this.index+1,count:this.project.draft.slides.length})}`;
      this.el('prev').disabled = this.index === 0; this.el('next').disabled = this.index === this.project.draft.slides.length - 1;
      this.el('page-earlier').disabled = this.index === 0; this.el('page-later').disabled = this.index === this.project.draft.slides.length - 1;
      this.el('delete-page').disabled = this.project.draft.slides.length <= 1;
      this.el('add-page').disabled = this.el('duplicate-page').disabled = this.project.draft.slides.length >= MAX_CANVAS_PAGES;
      this.dialog.querySelectorAll('[data-template]').forEach((b) => b.classList.toggle('active', b.dataset.template === this.project.draft.slides[this.index].canvas.templateId));
    } finally { this.loading = false; }
    setPickerValue(this.el('ratio'),canvasRatio(this.project.draft.slides[this.index].canvas));
    this.updatePageBindings(); this.pageStrip(); this.layers(); this.inspector(); this.zoom(); this.historyButtons();this.templateLibrary?.pageChanged();
  }
  pageStrip() { this.tools?.pageStrip(); }
  updatePageBindings() {
    const update = (objects) => objects.forEach((o) => { if (o.binding === 'pageNumber') o.set('text', `${String(this.index + 1).padStart(2, '0')} / ${String(this.project.draft.slides.length).padStart(2, '0')}`); if (o.getObjects) update(o.getObjects()); });
    update(this.canvas.getObjects()); this.canvas.requestRenderAll();
  }
  updateViewportHeight() {
    const main=this.host.closest('main.editing-stage');
    main?.style.setProperty('--studio-viewport-height',`${window.visualViewport?.height||window.innerHeight}px`);
  }
  zoom() {
    if (this.closed) return;
    const box = this.el('canvas-wrap'), zoomPicker = this.el('zoom'), selected = zoomPicker.value;
    zoomPicker.title = selected === 'fit' ? zoomPicker.dataset.fitTitle : `${zoomPicker.getAttribute('aria-label')} · ${zoomPicker.selectedOptions[0].label}`;
    const doc = this.project.draft.slides[this.index].canvas;
    const size = canvasDimensions(canvasRatio(doc));
    const spacing=getComputedStyle(box), horizontal=parseFloat(spacing.paddingLeft)+parseFloat(spacing.paddingRight), vertical=parseFloat(spacing.paddingTop)+parseFloat(spacing.paddingBottom);
    const requested = selected === 'fit' ? Math.min((box.clientWidth-horizontal)/size.width,(box.clientHeight-vertical)/size.height) : Number(selected);
    // Quantize zoom so both dimensions are whole CSS pixels.
    const [ratioWidth, ratioHeight] = canvasRatio(doc).split(':').map(Number);
    const unitScale = size.width / ratioWidth;
    const units = Math.max(1, Math.floor(requested * unitScale + 1e-7));
    const zoom = units / unitScale, width = units * ratioWidth, height = units * ratioHeight;
    const density = this.canvas.getRetinaScaling();
    if (this.canvas.width !== width || this.canvas.height !== height || this.displayDensity !== density) {
      this.canvas.setDimensions({ width, height }); this.displayDensity = density;
    }
    this.canvas.setZoom(zoom); this.canvas.requestRenderAll();
    cancelAnimationFrame(this.alignDisplayFrame);
    this.alignDisplayFrame = requestAnimationFrame(() => {
      if (this.closed) return;
      const wrapper=this.canvas.wrapperEl; wrapper.style.transform='';
      const rect=wrapper.getBoundingClientRect(), x=Math.round(rect.left*density)/density-rect.left, y=Math.round(rect.top*density)/density-rect.top;
      wrapper.style.transform=`translate(${x}px, ${y}px)`; this.canvas.calcOffset(); this.tools?.floating(); this.tools?.positionPopover?.();
    });
  }
  watchPixelRatio() {
    this.displayQuery?.removeEventListener('change', this.onDensityChange);
    this.displayQuery=window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    this.onDensityChange=() => { this.watchPixelRatio(); this.zoom(); };
    this.displayQuery.addEventListener('change', this.onDensityChange, {once:true});
  }
  stopDisplayWatching() {
    clearInterval(this.densityTimer);
    if (this.onDisplayResize) {window.removeEventListener('resize', this.onDisplayResize);window.visualViewport?.removeEventListener('resize',this.onDisplayResize);}
    this.displayQuery?.removeEventListener('change', this.onDensityChange); cancelAnimationFrame(this.alignDisplayFrame);
  }
  async flush() {
    if (this.tools?.crop) throw new Error(studioText("finish_or_cancel_the_crop_first"));
    clearTimeout(this.saveTimer); this.capture();
    const operation = async () => {
      if(!this.dirty||this.closed||this.project.job?.status==='running')return;
      this.saving=true;
      try{
        let failures=0;
        while(this.dirty&&!this.closed&&this.project.job?.status!=='running'){
          const generation=this.generation;
          const draft=structuredClone(this.project.draft);
          let saved;
          try{
            await this.persistPastedImages(draft);
            if(generation!==this.generation)continue;
            this.capture();
            if(window.mutyRemote)await this.keepImageHistory();
            saved=await this.api('edit',{id:this.project.id,revision:this.project.revision,draft,label:studioText("edit_canvas")});
          }catch(error){
            if(this.closed)return;
            if(error.code==='AUTH_CANCELLED'){this.failedSaveGeneration=this.generation;throw error;}
            if(++failures>=3){
              this.failedSaveGeneration=this.generation;
              throw error;
            }
            await new Promise(resolve=>setTimeout(resolve,failures*400));
            continue;
          }
          failures=0;
          this.failedSaveGeneration=undefined;
          this.project.revision=saved.revision;
          this.project.editHistory=saved.editHistory;
          this.savedGeneration=generation;
          if(generation===this.generation)this.dirty=false;
          this.onUpdate?.(this.project);
          this.historyButtons();
          if(!this.el('error-retry').hidden)this.dismissError();
        }
      }finally{
        this.saving=false;
      }
    };
    const next=this.queue.catch(()=>{}).then(operation);
    this.queue=next;
    await next;
  }
  async saveDesign(){await this.flush();}
  async prepareEdit(){await this.flush();}
  async keepImageHistory({release=false}={}){
    if(this.closed&&!release)return;
    const tracked=new Set(this.project.sources?.filter(source=>source.imageEdit===true).map(source=>source.id));
    const assetIds=new Set();
    if(tracked.size&&!release){
      for(const snapshot of [...this.history,...this.future]){
        for(const [,id] of snapshot.matchAll(/"sourceId":"([a-f0-9]{64})"/g)){
          if(tracked.has(id))assetIds.add(id);
        }
      }
    }
    if(!this.imageHistorySession&&!assetIds.size)return;
    this.imageHistorySession ||= studioObjectId();
    const params={sessionId:this.imageHistorySession,assetIds:[...assetIds]};
    // A closing editor must release its lease after its last renewal.
    this.imageHistoryQueue=(this.imageHistoryQueue||Promise.resolve()).catch(()=>{}).then(
      ()=>this.api('editor_image_history',params));
    await this.imageHistoryQueue;
  }
  dismissError() {
    clearTimeout(this.errorTimer);
    const notice = this.el('error');
    notice.hidden = true;
    this.el('error-message').textContent = '';
    this.el('error-retry').hidden = true;
  }
  error(error, { save = false } = {}) {
    if (this.closed) return;
    const notice = this.el('error');
    const retry = this.el('error-retry');
    console.error('[Muty Design editor]', error);
    // Keep a pending save failure actionable while other operations run.
    if (!notice.hidden && !retry.hidden) return;
    const message = studioErrorMessage(error, save ? studioText("couldn_t_save_try_again") : undefined);
    clearTimeout(this.errorTimer);
    retry.hidden = !save;
    this.el('error-message').textContent = message;
    notice.hidden = false;
    if (!save) this.errorTimer = setTimeout(() => this.dismissError(), 6500);
  }
  async dispose() {
    this.closed = true; clearTimeout(this.saveTimer); clearTimeout(this.jobTimer); this.resizeObserver?.disconnect(); this.stopDisplayWatching(); this.templateLibrary?.dispose(); this.shortcuts?.dispose(); this.tools?.dispose();
    clearTimeout(this.errorTimer);
    clearInterval(this.imageHistoryTimer);
    if(this.imageHistorySession)void this.keepImageHistory({release:true}).catch(error=>console.warn('Could not release image history',error));
    window.removeEventListener('beforeunload', this.onBeforeUnload);
    if (this.previewBack && this.previewBackParent) this.previewBackParent.prepend(this.previewBack);
    this.runtime?.stopMotion(this.canvas);
    await this.canvas?.dispose();
    this.dialog.remove();
  }
  lockedJob() { return this.externalBusy || this.ratioChanging || this.pendingGeneration || this.project.job?.status === 'running'; }
  add(object) {
    if (this.lockedJob()) return;
    this.runtime.configure(object);
    object.set({ id: studioObjectId(), name: object.name || object.text || studioText("decoration"), role: object.text ? 'body' : 'decoration', originX: 'left', originY: 'top' });
    this.canvas.add(object); this.canvas.setActiveObject(object); this.canvas.requestRenderAll(); this.changed();
  }
  remove() {
    if (this.lockedJob()) return;
    const selected = this.canvas.getActiveObjects().filter((o) => !this.runtime.layoutProtected(o));
    if(!selected.length)return;this.checkpoint();
    this.canvas.discardActiveObject(); this.canvas.remove(...selected); this.canvas.requestRenderAll(); this.changed();
  }
  async playInsertedMotion(objects) {
    const pending=[];
    const visit=object=>{
      if(object instanceof fabric.FabricImage&&object.assetRef)pending.push(
        this.resolve(object.assetRef).then(asset=>{
          if(!this.closed&&object.canvas===this.canvas)return this.runtime.attachMotion(this.canvas,object,asset);
        }));
      object.getObjects?.().forEach(visit);
    };
    objects.forEach(visit);
    await Promise.all(pending);
  }
  async duplicate() {
    if (this.lockedJob()) return;
    const active = this.canvas.getActiveObject(); if (!active) return;
    const clone = await active.clone(this.runtime.props); if(this.closed) return;
    const renew = (o) => { o.id = studioObjectId(); delete o.binding; o.set({locked:false,layoutLocked:false,lockMovementX:false,lockMovementY:false,lockScalingX:false,lockScalingY:false,lockRotation:false,hasControls:true}); o.getObjects?.().forEach(renew); }; renew(clone);
    if (active.type === 'activeselection' || active instanceof fabric.ActiveSelection) {
      this.canvas.discardActiveObject(); clone.canvas = this.canvas;
      clone.getObjects().forEach((o) => { const matrix = o.calcTransformMatrix(); fabric.util.applyTransformToObject(o, matrix); o.group = undefined; this.runtime.configure(o); o.set({ left: o.left + 30, top: o.top + 30 }); this.canvas.add(o); });
      await this.playInsertedMotion(clone.getObjects());
      this.canvas.requestRenderAll(); this.changed();
    } else {
      const parent=active.group;
      if (parent) fabric.util.applyTransformToObject(clone,active.calcTransformMatrix());
      clone.set({ left: clone.left + 30, top: clone.top + 30 });
      (parent || this.canvas).add(clone); this.runtime.configure(clone); this.canvas.setActiveObject(clone); await this.playInsertedMotion([clone]); this.canvas.requestRenderAll(); this.changed();
    }
  }
  group() {
    if (this.lockedJob()) return;
    const objects = this.canvas.getActiveObjects(); if (objects.length < 2 || objects.some(this.runtime.layoutProtected)) return;
    if (objects.some(o=>o.group && !(o.group instanceof fabric.ActiveSelection))) return;
    const stack=this.canvas.getObjects(); objects.sort((a,b)=>stack.indexOf(a)-stack.indexOf(b));
    const index=stack.indexOf(objects.at(-1))-objects.length+1;
    this.canvas.discardActiveObject(); this.canvas.remove(...objects);
    const group = new fabric.Group(objects, { id: studioObjectId(), name: studioText("group"), role: 'decoration', subTargetCheck: true, layoutManager: new fabric.LayoutManager(new fabric.FixedLayout()) });
    this.runtime.configure(group); this.canvas.insertAt(index,group); this.canvas.setActiveObject(group); this.canvas.requestRenderAll(); this.changed();
  }
  ungroup() {
    if (this.lockedJob()) return;
    const group = this.canvas.getActiveObject(); if (!(group instanceof fabric.Group) || group instanceof fabric.ActiveSelection || this.runtime.layoutProtected(group)) return;
    const parent=group.group||this.canvas,index=parent.getObjects().indexOf(group);
    this.canvas.discardActiveObject();
    const children = group.removeAll(); parent.remove(group); parent.insertAt(index,...children);
    this.canvas.setActiveObject(parent===this.canvas?new fabric.ActiveSelection(children, { canvas: this.canvas }):parent); this.canvas.requestRenderAll(); this.changed();
  }
  async page(index) { if (this.lockedJob() || index < 0 || index >= this.project.draft.slides.length) return; this.checkpoint(); this.index = index; await this.loadPage(); }
  async movePage(delta) {
    const to = this.index + delta; if (this.lockedJob() || to < 0 || to >= this.project.draft.slides.length) return;
    this.checkpoint(); const slides = this.project.draft.slides; [slides[this.index], slides[to]] = [slides[to], slides[this.index]]; this.index = to; await this.loadPage(); this.changed();
  }
  async addPage(duplicate) {
    if (this.lockedJob() || this.project.draft.slides.length >= MAX_CANVAS_PAGES) return;
    this.checkpoint(); const source = structuredClone(this.project.draft.slides[this.index]);
    delete source.templateContent;source.manualPage=true;
    if (duplicate) { const renew = (nodes) => nodes.forEach(o=>{o.id=studioObjectId(); if(o.objects) renew(o.objects);}); renew(source.canvas.objects); }
    if (!duplicate) { delete source.templateContent;source.title = studioText("new_page"); source.body = ''; source.note = ''; source.sourceIds = []; source.imageSourceId = null; source.canvas = { version: 1, width: source.canvas.width || 1080, height: source.canvas.height || 1440, background: '#f8f5ed', templateId: '', backgroundPrompt: '', objects: [] }; }
    this.project.draft.slides.splice(++this.index, 0, source); await this.loadPage(); this.changed();
  }
  async deletePage() { if (this.lockedJob() || this.project.draft.slides.length <= 1) return; this.checkpoint();this.project.draft.slides.splice(this.index, 1); this.index = Math.min(this.index, this.project.draft.slides.length - 1); await this.loadPage(); this.changed(); }
  async applyTemplate(templateId) {
    if (this.lockedJob()) return;
    await this.flush();
    // Ask the local backend for canonical template geometry, retaining current editable text.
    const draft = structuredClone(this.project.draft), slide = draft.slides[this.index];
    const texts = this.canvas.getObjects().filter((o) => o.text);
    const title = texts.find((o) => o.role === 'title')?.text || slide.title;
    const body = texts.find((o) => o.role === 'body')?.text || slide.body;
    const result = await this.api('canvas_template', { id: this.project.id, templateId, title, body, slideIndex: this.index });
    slide.canvas = result.canvas; this.project.draft = draft; await this.loadPage(); this.changed();
  }
  async upload(file, background, stageLocally=false) {
    if (this.lockedJob()) return;
    if (!['image/png','image/jpeg','image/webp'].includes(file.type)) throw new Error(studioText("choose_a_jpg_png_or_webp_image"));
    const scene=this.sceneVersion;
    if(!stageLocally)await this.prepareEdit();
    const bitmap = await createImageBitmap(file);
    const surface = document.createElement('canvas'), ratio = Math.min(1, 1500 / bitmap.width, 2000 / bitmap.height);
    surface.width = Math.round(bitmap.width * ratio); surface.height = Math.round(bitmap.height * ratio); surface.getContext('2d').drawImage(bitmap, 0, 0, surface.width, surface.height); bitmap.close();
    let dataUrl = surface.toDataURL('image/png');
    if (dataUrl.length > 3.8 * 1024 * 1024) throw new Error(studioText("compress_the_image_to_3_mb_and_try"));
    let ref,image;
    if(stageLocally){
      const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(dataUrl));
      const id='paste-'+Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
      if(!this.pastedImages.has(id))this.pastedImages.set(id,{name:file.name,image:{dataUrl,width:surface.width,height:surface.height}});
      const entry=this.pastedImages.get(id);
      ref=entry.ref||{kind:'design',id};
      image=entry.image;
    }else{
      const {asset,project}=await this.api('background_upload',{id:this.project.id,revision:this.project.revision,name:file.name,data:dataUrl.split(',')[1]});
      this.project.revision=project.revision; this.project.designAssets=project.designAssets;
      ref=asset.ref||{kind:'design',id:asset.id}; image=await this.resolve(ref);
    }
    const object = await fabric.FabricImage.fromURL(image.dataUrl);
    if (stageLocally && (this.closed || this.sceneVersion!==scene))return;
    if (!stageLocally && this.tools.replaceId) { await this.tools.replaceImage(ref,image); return; }
    const {width,height} = this.project.draft.slides[this.index].canvas;
    const scale = background ? Math.max(width / image.width, height / image.height) : Math.min(750 / image.width, 750 / image.height, 1);
    object.set({ id: studioObjectId(), name: file.name, assetRef: ref, role: background ? 'background' : 'decoration', locked: background, left: (width - image.width * scale) / 2, top: (height - image.height * scale) / 2, originX: 'left', originY: 'top', scaleX: scale, scaleY: scale });
    if (background) { this.canvas.getObjects().filter((o) => o instanceof fabric.FabricImage && o.role === 'background').forEach((o) => this.canvas.remove(o)); object.set({lockMovementX:true,lockMovementY:true,lockScalingX:true,lockScalingY:true,lockRotation:true,hasControls:false}); this.canvas.insertAt(0, object); }
    else { this.canvas.add(object); this.canvas.setActiveObject(object); }
    this.canvas.requestRenderAll(); this.changed();
  }
  layers() {
    this.tools?.layers();
  }
  syncSelectionAppearance() {
    const color=getComputedStyle(this.el('canvas')).getPropertyValue('--muty-selection-color').trim()||'#ff3158';
    this.canvas.selectionBorderColor=color;
    this.canvas.selectionColor=`color-mix(in srgb, ${color} 14%, transparent)`;
    this.canvas.getActiveObject()?.set({borderColor:color,cornerStrokeColor:color});
    this.canvas.requestRenderAll();
  }
  inspector() { this.syncSelectionAppearance();this.tools?.inspector(); }
  setJobUI(active) {
    // Navigation/saving can disable editing without displaying a generation banner.
    const generating=!!active&&(!!this.pendingGeneration||this.project.job?.status==='running');
    this.el('job').hidden = !generating;
    this.el('close').disabled = !!active;
    this.el('job-status').textContent = generating ? (this.pendingGeneration ? studioText("submitting_design_request") : studioProgressText(this.project.job?.progress?.message, this.project.job?.progress?.phase, this.project.job?.progress?.messageValues) || studioText("generating")) : '';
    this.el('cancel-job').disabled = !!this.pendingGeneration;
    this.canvas.selection = !active; this.canvas.skipTargetFind = active;
    this.el('drawer').inert = active; this.el('context').inert = active; this.el('floating').inert = active; this.el('inspector').inert = active; this.el('layers-panel').inert = active;
    this.el('ratio').disabled = active;
    this.el('reflow').disabled = active;
    for (const button of this.dialog.querySelectorAll('.cs-toolbar button,.cs-pages button,.cs-page-strip button')) button.disabled = active;
    if (!active) { this.historyButtons(); this.el('prev').disabled = this.index === 0; this.el('next').disabled = this.index === this.project.draft.slides.length - 1; this.el('page-earlier').disabled = this.index === 0; this.el('page-later').disabled = this.index === this.project.draft.slides.length - 1; this.el('delete-page').disabled = this.project.draft.slides.length <= 1; }
  }
  async rewrite() {
    if (this.lockedJob()) return;
    this.pendingGeneration = true; this.setJobUI(true);
    try {
      await this.flush();
      this.project = await this.api('regenerate_slide', { id: this.project.id, revision: this.project.revision, slideIndex: this.index });
      this.onUpdate?.(this.project); this.pollJob();
    } catch (error) { this.setJobUI(false); throw error; }
    finally { this.pendingGeneration = false; }
  }
  async generate(backgroundOnly) {
    if (this.lockedJob()) return;
    const prompt = this.el('prompt').value.trim(); if (!prompt) throw new Error(studioText("describe_the_design_and_style_you_want"));
    this.pendingGeneration = true; this.setJobUI(true);
    try {
      await this.flush(); this.canvas.discardActiveObject();
      this.project = await this.api('canvas_generate', { id:this.project.id, revision:this.project.revision, prompt, slideIndex:this.index, templateId:'magazine', backgroundOnly, generateImage:backgroundOnly || this.el('generate-image').checked });
      this.onUpdate?.(this.project); this.pollJob();
    } catch (error) { this.setJobUI(false); throw error; }
    finally { this.pendingGeneration = false; }
  }

  async pollJob() {
    if (this.closed) return; this.setJobUI(true);
    try {
      const project = await this.api('get', { id:this.project.id });
      if (this.closed) return; this.project = project; this.onUpdate?.(this.project);
      if (project.job?.status !== 'running') {
        this.finishJob();
        if (project.job?.status === 'completed') { await this.loadPage(); this.checkpoint(); }
        else if (project.job?.status === 'failed') this.error(new Error(project.job.error));
        return;
      }
    } catch (error) { this.error(error); }
    this.jobTimer = setTimeout(() => this.pollJob(), 2500);
  }
  finishJob() { clearTimeout(this.jobTimer); this.setJobUI(false); }
}
