function studioLayerName(name) {
  if (!name) return studioText("element");
  return ["hand_drawn_highlighter", "hand_drawn_notebook_border", "binder_ring", "translucent_tape", "canvas_card_background", "page_title"].includes(name)
    ? studioText(name) : name;
}

// Canvas interactions share commands across the contextual toolbar, menus and keyboard.
class CanvasTools {
  static icon(name) {
    const paths={
      'social-post':'<path d="M18 8h2a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-2l-3 2v-2h-3"/><path d="M5 3h11a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H8l-4 3v-3a2 2 0 0 1-1-2V5a2 2 0 0 1 2-2Z" fill="currentColor" stroke="none"/><path d="M7 8h7m-7 4h4" stroke="var(--shortcut-paper,white)"/>',
      presentation:'<path d="M2 4h20v2H2zm2 3h16v10H4z" fill="currentColor" stroke="none"/><path d="M12 17v4m-3 0h6"/><path d="m7 13 3-3 3 2 3-3" stroke="var(--shortcut-paper,white)"/>',
      video:'<rect x="2" y="5" width="15" height="14" rx="3" fill="currentColor" stroke="none"/><path d="m18 10 4-3v10l-4-3z" fill="currentColor" stroke="none"/><path d="m8 9 5 3-5 3z" fill="var(--shortcut-paper,white)" stroke="none"/>',
      printer:'<path d="M7 8V3h10v5M6 17H3V9h18v8h-3" fill="currentColor"/><path d="M6 14h12v7H6z" fill="var(--shortcut-paper,white)"/><path d="M9 18h6"/>',
      strike:'<path d="M16.5 6.5c-.8-1.1-2.6-1.8-4.6-1.8-2.7 0-4.5 1.2-4.5 3.2 0 4.6 9.3 2.3 9.3 7.3 0 2.4-2 4.1-4.9 4.1-2.4 0-4.1-.8-5.2-2.1M4 12h16"/>',
      search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
      reflow:'<path d="M20 8a8 8 0 0 0-14-1L4 9m0-5v5h5m-5 7a8 8 0 0 0 14 1l2-2m0 5v-5h-5"/><path d="M9 12h6"/>',
      save:'<path d="M5 3h12l4 4v14H3V3h2Z"/><path d="M7 3v6h10V3M7 21v-8h10v8"/>',
      copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h4"/>',
      lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>',
      unlock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 7.5-2m-3.5 10v2"/>',
      trash:'<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>',
      more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
      group:'<rect x="5" y="5" width="14" height="14" rx="1" stroke-dasharray="2 3"/><path d="M3 3h4v4H3zm14 0h4v4h-4zM3 17h4v4H3zm14 0h4v4h-4z"/>',
      ungroup:'<rect x="3" y="3" width="9" height="9" rx="1"/><rect x="12" y="12" width="9" height="9" rx="1"/>',
      opacity:'<path d="M12 3a9 9 0 1 0 0 18V3Z" fill="currentColor" opacity=".18"/><circle cx="12" cy="12" r="9"/><path d="M12 3v18"/>',
      spacing:'<path d="M8 5h13M8 12h13M8 19h13M3 3v18m-2-2 2 2 2-2M1 5l2-2 2 2"/>',
      align:'<path d="M3 5h18M3 10h12M3 15h18M3 20h12"/>',
      paint:'<path d="m4 17 4 3 9-12-4-3Zm9-12 2-3 5 4-3 3M4 17l-1 5 5-2"/>',
      font:'<path d="M4 5h16M12 5v15M8 20h8M4 5v3m16-3v3"/>',
      effects:'<path d="m12 3 2.3 6.7L21 12l-6.7 2.3L12 21l-2.3-6.7L3 12l6.7-2.3ZM20 2v4m-2-2h4"/>',
      position:'<path d="M3 3v18h18M7 7h10v10H7zM12 1v4m11 7h-4"/>',
      star:'<path d="m12 3 2.8 5.8 6.4.9-4.6 4.5 1.1 6.4-5.7-3-5.7 3 1.1-6.4-4.6-4.5 6.4-.9Z"/>',
      play:'<circle cx="12" cy="12" r="9"/><path d="m10 8 6 4-6 4z" fill="currentColor" stroke="none"/>',
      clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
      template:'<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M9 3v18"/>',
      layers:'<path d="m12 3 10 5-10 5L2 8Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
      image:'<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.5"/><path d="m3 17 5-5 4 4 4-6 5 7"/>',
      text:'<path d="M4 4h16M12 4v17M8 21h8M4 4v4m16-4v4"/>',
      upload:'<path d="M12 16V3m-5 5 5-5 5 5M4 15v6h16v-6"/>',
      undo:'<path d="m8 4-5 5 5 5M3 9h11a6 6 0 0 1 0 12h-3"/>',
      redo:'<path d="m16 4 5 5-5 5m5-5H10a6 6 0 0 0 0 12h3"/>',
      page:'<path d="M6 3h8l4 4v14H6zM14 3v5h4"/>',
      settings:'<path d="M3 6h18M3 12h18M3 18h18M8 3v6m8 0v6M7 15v6"/>',
      grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
      plus:'<path d="M12 5v14M5 12h14"/>',
      left:'<path d="m14 6-6 6 6 6"/>',
      right:'<path d="m10 6 6 6-6 6"/>',
      up:'<path d="m6 15 6-6 6 6"/>',
      down:'<path d="m6 9 6 6 6-6"/>',
    };
    return `<svg viewBox="0 0 24 24" class="cs-icon" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${paths[name]||paths.more}</svg>`;
  }
  static revealTab(button) {
    const row=button?.parentElement;
    if(!row||row.scrollWidth<=row.clientWidth)return;
    const {left,right}=button.getBoundingClientRect();
    const start=row.getBoundingClientRect().left+row.clientLeft;
    const end=start+row.clientWidth;
    if(left<start)row.scrollLeft+=left-start;
    else if(right>end)row.scrollLeft+=right-end;
  }
  constructor(editor) {
    this.e=editor; this.panel=null; this.expanded=new Set(); this.thumbnails=new Map();this.overviewThumbnails=new Map(); this.layerFilter='all'; this.range=null; this.scope='selection';
  }
  el(id) { return this.e.el(id); }
  esc(v) { return this.e.esc(v); }
  get canvas() { return this.e.canvas; }
  get active() { return this.canvas.getActiveObject(); }
  get objects() { return this.canvas.getActiveObjects(); }
  walk(nodes=this.canvas.getObjects()) { return nodes.flatMap(o=>[o,...(o.getObjects ? this.walk(o.getObjects()) : [])]); }
  find(id) { return this.walk().find(o=>o.id===id); }
  button(cmd,label,extra='') { return `<button data-command="${cmd}" ${extra}>${label}</button>`; }
  actionButton(cmd,icon,label,extra='') {return this.button(cmd,CanvasTools.icon(icon),`class="cs-icon-button" aria-label="${label}" title="${label}" ${extra}`);}
  connect() {
    this.polishChrome();
    this.overviewRefresh=()=>{if(!this.el('overview').hidden){clearTimeout(this.thumbTimer);this.thumbTimer=setTimeout(()=>this.updateThumbnails().catch(e=>this.e.error(e)),160);}};this.overviewResize=new ResizeObserver(this.overviewRefresh);this.overviewResize.observe(this.el('overview'));window.addEventListener('resize',this.overviewRefresh);
    this.e.dialog.addEventListener('click',event=>{
      const button=event.target.closest('[data-panel],[data-command],[data-layer-filter]'); if(!button) return;
      Promise.resolve().then(async()=>{
        if(button.dataset.panel) this.openPanel(button.dataset.panel);
        if(button.dataset.layerFilter) {this.layerFilter=button.dataset.layerFilter;this.layers();}
        if(button.dataset.command) await this.run(button.dataset.command,button);
      }).catch(error=>this.e.error(error));
    });
    this.el('drawer-close').onclick=()=>this.openPanel(null);
    this.el('asset-search').oninput=()=>this.assets();
    this.el('font-search').oninput=()=>this.fonts();
    this.e.dialog.addEventListener('pointerdown',event=>{
      if(event.target.closest('.cs-toolbar,.cs-floating,.cs-menu,.cs-popover') && event.target.closest('button')) event.preventDefault();
    });
    this.canvas.on('text:selection:changed',({target})=>{this.range={id:target.id,start:target.selectionStart,end:target.selectionEnd};this.inspector();});
    this.canvas.on('text:editing:exited',()=>{this.range=null;this.inspector();});
    this.canvas.on('mouse:down',({target,e})=>{
      if(this.crop) return;
      if(this.paintStyle && target && !target.locked) {this.applyPaint(target);return;}
      if(e.button===2) {this.showMenu(e,target);return;}
      this.el('menu').hidden=true;
    });
    this.canvas.on('mouse:move',({target,e})=>{
      if(this.crop||this.active?.isEditing||this.transforming||e.buttons)return;
      this.previewSelection(target===this.active||target?.locked?null:target);
    });
    this.canvas.on('mouse:out',()=>this.previewSelection(null));
    this.canvas.on('mouse:dblclick',({target,subTargets})=>{
      if(this.crop) return;
      if(target instanceof fabric.FabricImage && !target.locked && target===this.active) {
        this.startCrop().catch(error=>this.e.error(error));
      } else if(target instanceof fabric.Group && !(target instanceof fabric.ActiveSelection)) {
        this.enterGroup(target,subTargets?.[0]);
      }
    });
    this.canvas.on('object:moving',event=>{this.transforming=true;if(this.crop)this.cropBounds();else this.snap(event.target);this.floating();});
    for(const event of ['object:scaling','object:resizing']) this.canvas.on(event,()=>{this.transforming=true;this.previewSelection(null);this.floating();});
    this.canvas.on('object:rotating',()=>{this.transforming=true;this.floating();});
    this.canvas.on('mouse:up',()=>{this.transforming=false;this.el('guides').innerHTML='';this.floating();});
    this.canvas.on('after:render',()=>{this.floating();this.paintSelectionOutline();});
    this.canvas.fireRightClick=true;this.canvas.stopContextMenu=true;
    this.bindMarquee();
    this.el('canvas-wrap').addEventListener('contextmenu',event=>event.preventDefault());
    this.el('canvas-wrap').addEventListener('scroll',()=>{this.floating();this.paintSelectionOutline();});
    this.el('canvas-wrap').addEventListener('pointerdown',event=>{
      if(event.button!==0||event.target!==this.el('canvas-wrap'))return;
      if(event.offsetX>=event.currentTarget.clientWidth||event.offsetY>=event.currentTarget.clientHeight)return;
      this.clearSelection();
    });
    this.el('upload').addEventListener('click',()=>{this.replaceId=null;});
    this.onOutside=event=>{
      if(!this.el('menu').contains(event.target)&&!event.target.closest('[data-command=more]'))this.el('menu').hidden=true;
      if(!this.el('popover').contains(event.target)&&!this.popoverTrigger?.contains(event.target))this.closePopover();
    };
    document.addEventListener('pointerdown',this.onOutside);
    this.openPanel(null,true);
  }
  polishChrome() {
    const railIcons={design:'template',assets:'image',ai:'effects',layers:'layers',position:'position'};
    this.e.dialog.querySelectorAll('.cs-rail button').forEach(button=>{
      const label=button.querySelector('span').textContent,icon=railIcons[button.dataset.panel]||(button.dataset.cs==='add-text'?'text':'upload');
      button.innerHTML=CanvasTools.icon(icon)+`<span>${label}</span>`;button.setAttribute('aria-label',label);button.title=label;
    });
    for(const [key,icon,label] of [['undo','undo',studioText("undo_2")],['redo','redo',studioText("redo_2")],['prev','left',studioText("previous_page")],['next','right',studioText("next_page")],['duplicate-page','copy',studioText("duplicate_current_page")],['delete-page','trash',studioText("delete_current_page")],['page-earlier','up',studioText("move_page_earlier")],['page-later','down',studioText("move_page_later")]]){
      const button=this.el(key);button.innerHTML=CanvasTools.icon(icon);button.setAttribute('aria-label',label);button.title=label;button.classList.add('cs-icon-button');
    }
    this.el('add-page').innerHTML=CanvasTools.icon('plus')+`<span>${studioHtml("add_page")}</span>`;
    const overview=this.e.dialog.querySelector('.cs-pages [data-command=overview]');overview.innerHTML=CanvasTools.icon('grid');overview.title=studioText("all_pages");overview.setAttribute('aria-label',studioText("all_pages"));overview.classList.add('cs-icon-button');
  }
  isPageBackground(object) {
    if(object.role==='background')return true;
    // Older imported templates may not carry a background role. Recognize only
    // the bottom full-page non-text layer, leaving ordinary photos selectable.
    if(object!==this.canvas.getObjects()[0]||typeof object.text==='string')return false;
    const bounds=object.getBoundingRect?.();if(!bounds)return false;
    const doc=this.e.project?.draft?.slides[this.e.index]?.canvas,w=doc?.width||1080,h=doc?.height||1440;
    return bounds.left<=w*.02&&bounds.top<=h*.02&&bounds.left+bounds.width>=w*.98&&bounds.top+bounds.height>=h*.98;
  }
  selectionScope() {
    return (this.entered?.getObjects()||this.canvas.getObjects()).filter(o=>o.visible&&o.selectable&&!o.locked&&!this.isPageBackground(o));
  }
  targetsAt(event) {
    const point=this.canvas.getScenePoint(event);
    return this.selectionScope().slice().reverse().filter(o=>this.canvas.searchPossibleTargets([o],point).target);
  }
  selectCanvasObject(object) {
    if(!object)return;
    this.previewSelection(null);
    this.canvas.setActiveObject(object);
    this.canvas.requestRenderAll();
    this.inspector();
  }
  stepSelection(reverse) {
    const objects=this.selectionScope();
    const current=objects.indexOf(this.active);
    const next=current<0?(reverse?objects.at(-1):objects[0]):objects[current+(reverse?-1:1)];
    if(!next)return false;
    this.selectCanvasObject(next);
    return true;
  }
  previewSelection(target) {
    if(this.hoverTarget===target)return;
    this.hoverTarget=target;
    this.paintSelectionOutline();
  }
  paintSelectionOutline() {
    const svg=this.el('selection-outline');
    if(!svg)return;
    if(this.hoverTarget&&!this.canvas.contains(this.hoverTarget,true))this.hoverTarget=null;
    if(this.crop||this.transforming||!this.entered&&!this.hoverTarget){if(svg.firstChild)svg.replaceChildren();return;}
    const {width,height}=this.e.project.draft.slides[this.e.index].canvas;
    const canvas=this.canvas.upperCanvasEl.getBoundingClientRect(),wrap=this.el('canvas-wrap'),host=wrap.getBoundingClientRect();
    const frame=`left:${canvas.left-host.left+wrap.scrollLeft}px;top:${canvas.top-host.top+wrap.scrollTop}px;width:${canvas.width}px;height:${canvas.height}px`;
    const viewBox=`0 0 ${width} ${height}`;
    if(svg.getAttribute('viewBox')!==viewBox)svg.setAttribute('viewBox',viewBox);
    if(this.outlineFrame!==frame){svg.style.cssText=frame;this.outlineFrame=frame;}
    const outline=(object,className)=>object?.visible?`<polygon class="${className}" points="${object.getCoords().map(p=>p.x+','+p.y).join(' ')}"/>`:'';
    const markup=outline(this.entered,'cs-parent-outline')+outline(this.hoverTarget,'cs-hover-outline');
    if(!svg.firstChild||this.outlineMarkup!==markup){svg.innerHTML=markup;this.outlineMarkup=markup;}
  }
  bindMarquee() {
    const wrap=this.el('canvas-wrap');
    this.marqueeDown=event=>{
      if(event.button!==0||this.crop||this.e.loading||this.e.lockedJob()||this.paintStyle||this.canvas.isDrawingMode)return;
      if(event.target!==wrap&&event.target!==this.canvas.upperCanvasEl)return;
      // Fabric returns hit information, not the object itself. Preserve native object/control events.
      const hit=event.target===this.canvas.upperCanvasEl?this.canvas.findTarget(event):null;
      const target=hit?.target||hit?.currentContainer;
      const active=hit?this.active:null;
      if(active?.isEditing||active?.findControl(this.canvas.getViewportPoint(event),event.pointerType==='touch'))return;
      const cycle=(event.metaKey||event.ctrlKey)&&event.target===this.canvas.upperCanvasEl;
      const child=target===active&&target instanceof fabric.Group&&!(target instanceof fabric.ActiveSelection)
        ? (hit.currentSubTargets||hit.subTargets)?.[0] : null;
      if(cycle||child&&!child.locked&&!target.locked) {
        const candidates=cycle?this.targetsAt(event):[];
        if(cycle&&!candidates.length)return;
        event.preventDefault();event.stopImmediatePropagation();
        wrap.focus({preventScroll:true});
        if(cycle)this.selectCanvasObject(candidates[(candidates.indexOf(this.active)+1)%candidates.length]);
        else this.enterGroup(target,child);
        return;
      }
      if(target&&!target.locked&&(!this.isPageBackground(target)||this.canvas.getActiveObject()===target))return;
      event.preventDefault();event.stopImmediatePropagation();
      const start={x:event.clientX,y:event.clientY},prior=event.shiftKey?this.canvas.getActiveObjects().slice():[];
      const box=document.createElement('div');box.className='cs-marquee';document.body.append(box);
      const move=e=>{box.style.left=Math.min(start.x,e.clientX)+'px';box.style.top=Math.min(start.y,e.clientY)+'px';box.style.width=Math.abs(e.clientX-start.x)+'px';box.style.height=Math.abs(e.clientY-start.y)+'px';};
      const cleanup=()=>{box.remove();document.removeEventListener('pointermove',move,true);document.removeEventListener('pointerup',up,true);document.removeEventListener('pointercancel',cancel,true);this.cancelMarquee=null;};
      const cancel=()=>cleanup();
      const up=e=>{
        cleanup();if(Math.hypot(e.clientX-start.x,e.clientY-start.y)<4){
          const point=this.canvas.getScenePoint(e),background=(event.target===this.canvas.upperCanvasEl)?this.canvas.getObjects().find(o=>this.isPageBackground(o)&&o.containsPoint(point)):null;if(background){this.canvas.setActiveObject(background);this.canvas.requestRenderAll();this.inspector();}else this.clearSelection();return;
        }
        const a=this.canvas.getScenePoint({clientX:start.x,clientY:start.y}),b=this.canvas.getScenePoint(e);
        const tl=new fabric.Point(Math.min(a.x,b.x),Math.min(a.y,b.y)),br=new fabric.Point(Math.max(a.x,b.x),Math.max(a.y,b.y));
        this.canvas.discardActiveObject();
        const objects=this.canvas.getObjects().filter(o=>o.visible&&o.selectable&&!o.locked&&!this.isPageBackground(o)&&(o.intersectsWithRect(tl,br)||o.isContainedWithinRect(tl,br)));
        const selected=[...new Set([...prior,...objects])].filter(o=>!o.locked&&!this.isPageBackground(o));
        if(selected.length)this.canvas.setActiveObject(selected.length===1?selected[0]:new fabric.ActiveSelection(selected,{canvas:this.canvas}));
        this.canvas.requestRenderAll();this.inspector();
      };
      this.cancelMarquee=cleanup;document.addEventListener('pointermove',move,true);document.addEventListener('pointerup',up,true);document.addEventListener('pointercancel',cancel,true);move(event);
    };
    wrap.addEventListener('pointerdown',this.marqueeDown,true);
  }
  clearSelection() {
    if(this.crop||this.e.lockedJob())return;
    this.previewSelection(null);
    const active=this.active;if(active?.isEditing)active.exitEditing();
    this.closePopover();this.el('menu').hidden=true;this.range=null;this.paintStyle=false;
    if(this.entered)this.leaveGroup();else this.canvas.discardActiveObject();
    this.canvas.requestRenderAll();this.inspector();
  }
  closePopover() {
    if(this.popoverKind==='flip' && this.el('popover').contains(document.activeElement)){
      this.popoverTrigger?.focus({preventScroll:true});
    }
    this.el('popover').hidden=true;this.popoverKind=null;this.popoverTrigger=null;
    this.e.dialog.querySelectorAll('[aria-expanded][data-command]').forEach(b=>b.setAttribute('aria-expanded','false'));
  }
  showPopover(kind,trigger) {
    if(this.popoverKind===kind&&!this.el('popover').hidden){this.closePopover();return;}
    this.closePopover();const o=this.active,root=this.el('popover');
    if(kind!=='page-settings'&&!o)return;
    const prop=key=>this.selectedStyle(key);
    const titles={opacity:studioText("opacity"),spacing:studioText("text_spacing"),'text-align':studioText("text_alignment"),'page-settings':studioText("page_background"),motion:studioText("element_timing")};
    let html='';
    if(kind==='opacity')html=`<div class="cs-opacity-row"><input type="range" min="0" max="100" step="1" value="${Math.round((prop('opacity')??1)*100)}" aria-label="${studioHtml("opacity_slider")}" data-cs="opacity-slider">${this.number('opacity',studioText("opacity"),prop('opacity'),0,1,.01)}</div>`;
    if(kind==='spacing')html=`<div class="cs-grid">${this.number('charSpacing',studioText("letter_spacing"),prop('charSpacing'),-200,1500)}${this.number('lineHeight',studioText("line_height"),prop('lineHeight'),.5,4,.05)}</div>`;
    if(kind==='text-align')html=`<div class="cs-align-options">${[['left',studioText("align_left")],['center',studioText("center")],['right',studioText("align_right")],['justify',studioText("justify")]].map(([v,l])=>`<button data-text-align="${v}" class="${prop('textAlign')===v?'active':''}" aria-pressed="${prop('textAlign')===v}">${l}</button>`).join('')}</div>`;
    if(kind==='page-settings')html=`<label class="cs-page-color">${studioHtml("background")}<input type="color" data-property="background" aria-label="${studioHtml("canvas_background")}" value="${this.color(this.canvas.backgroundColor,'#f8f5ed')}"></label>`;
    if(kind==='motion'){
      const field=(name,label,value)=>`<label>${studioHtml(label)}<input data-cs="${name}" type="number" min="0" max="10" step=".1" value="${value}"></label>`;
      html=`<p class="cs-help">${studioHtml("applies_to_motion_previews_and_webp_exports")}</p><div class="cs-grid">${field('motion-start','show_at_s',(o.motionStartMs??0)/1000)}${field('motion-end','hide_at_s',(o.motionEndMs??5000)/1000)}</div><div class="row cs-motion-actions">${this.button('motion-apply',studioHtml("apply_2"),'class="primary"')}${this.button('motion-preview',studioHtml("preview_motion"))}${o.motionEndMs?this.button('motion-clear',studioHtml("clear_timing")):''}</div>`;
      this.motionTarget=o.id;
    }
    if(kind==='flip'){
      html=`<div class="cs-flip-options" role="group" aria-label="${studioHtml("flip")}">
        ${this.button('flip-x',studioHtml("flip_horizontal"),`aria-pressed="${o.flipX}"`)}
        ${this.button('flip-y',studioHtml("flip_vertical"),`aria-pressed="${o.flipY}"`)}
      </div>`;
    }
    root.classList.toggle('cs-align-menu',kind==='text-align');
    root.classList.toggle('cs-flip-menu',kind==='flip');
    root.innerHTML=kind==='flip'?html:`<div class="cs-popover-heading"><strong>${titles[kind]}</strong><button data-command="close-popover" aria-label="${studioHtml("close_popup")}">×</button></div>${html}`;
    root.hidden=false;this.popoverKind=kind;this.popoverTrigger=trigger;trigger?.setAttribute('aria-expanded','true');
    this.bindProperties(root);
    const slider=root.querySelector('[data-cs=opacity-slider]');if(slider){slider.oninput=()=>{this.applyProperty('opacity',Number(slider.value)/100);root.querySelector('[data-property=opacity]').value=Number(slider.value)/100;};slider.onchange=()=>this.e.checkpoint();}
    if(slider){const number=root.querySelector('[data-property=opacity]'),apply=number.oninput;number.oninput=()=>{apply();if(number.value!==''&&number.validity.valid)slider.value=Math.round(Number(number.value)*100);};}
    root.querySelectorAll('[data-text-align]').forEach(b=>b.onclick=()=>{this.applyProperty('textAlign',b.dataset.textAlign);this.e.checkpoint();this.closePopover();this.inspector();});
    this.positionPopover();
    if(kind==='flip' && document.activeElement===trigger)root.querySelector('button').focus({preventScroll:true});
  }
  positionPopover() {
    const root=this.el('popover');if(root.hidden)return;
    const stage=this.e.dialog.querySelector('.cs-stage').getBoundingClientRect(),anchor=this.popoverTrigger?.getBoundingClientRect()||stage,viewport=this.el('canvas-wrap').getBoundingClientRect(),dock=this.el('context-dock');
    const width=root.offsetWidth,height=root.offsetHeight,minY=dock.hidden?12:dock.offsetTop+dock.offsetHeight+10,maxY=viewport.bottom-stage.top-height-12;
    let x=Math.max(12,Math.min(stage.width-width-12,anchor.left-stage.left)),y=Math.max(12,Math.min(maxY,anchor.bottom-stage.top+9));
    if(this.popoverKind==='page-settings'){root.style.left=x+'px';root.style.top=Math.max(12,anchor.top-stage.top-height-8)+'px';return;}
    if(['text-align','flip'].includes(this.popoverKind)){root.style.left=x+'px';root.style.top=Math.min(stage.height-height-8,anchor.bottom-stage.top+5)+'px';return;}
    if(this.active){
      const r=this.active.getBoundingRect(),c=this.canvas.upperCanvasEl.getBoundingClientRect(),z=this.canvas.getZoom();
      const selection={left:c.left-stage.left+r.left*z,top:c.top-stage.top+r.top*z,right:c.left-stage.left+(r.left+r.width)*z,bottom:c.top-stage.top+(r.top+r.height)*z};
      const overlaps=(px,py)=>px<selection.right&&px+width>selection.left&&py<selection.bottom&&py+height>selection.top;
      if(overlaps(x,y)){
        const candidates=[{x:selection.right+12,y},{x:selection.left-width-12,y},{x,y:selection.bottom+12},{x,y:selection.top-height-12}];
        const free=candidates.filter(p=>p.x>=12&&p.x+width<=stage.width-12&&p.y>=minY&&p.y<=maxY&&!overlaps(p.x,p.y));
        free.sort((a,b)=>Math.hypot(a.x-x,a.y-y)-Math.hypot(b.x-x,b.y-y));if(free.length)({x,y}=free[0]);
      }
    }
    root.style.left=x+'px';root.style.top=y+'px';
  }
  dispose() {this.cancelMarquee?.();this.el('canvas-wrap').removeEventListener('pointerdown',this.marqueeDown,true);window.removeEventListener('resize',this.overviewRefresh);this.overviewResize?.disconnect();this.thumbEpoch=(this.thumbEpoch||0)+1;clearTimeout(this.thumbTimer);document.removeEventListener('pointerdown',this.onOutside);for(const entry of this.thumbnails.values())entry.canvas?.dispose();}
  openPanel(name,force=false) {
    if(this.crop) return;
    if(!force && this.panel===name) name=null;
    if(name==='layers'&&this.panel!=='layers')this.revealedLayer=null;
    this.previewSelection(null);
    if(this.panel==='assets'&&name!=='assets'){this.replaceId=null;this.assetObserver?.disconnect();this.assetEpoch++;}
    this.panel=name;this.el('drawer').hidden=!name;this.el('drawer').scrollTop=0;
    for(const key of ['design','assets','ai','layers','position','effects','fonts']) this.el(key+'-panel').hidden=key!==name;
    const titles={design:studioText("apply_template"),assets:this.replaceId?studioText("replace_image"):studioText("assets"),ai:studioText("ai_design"),layers:studioText("layers"),position:studioText("arrange_and_position"),effects:studioText("styles_effects"),fonts:studioText("fonts")};
    this.el('panel-title').textContent=titles[name]||'';
    this.e.dialog.querySelectorAll('[data-panel]').forEach(button=>{
      const expanded=button.dataset.panel===name;
      button.classList.toggle('active',expanded);
      button.setAttribute('aria-expanded',String(expanded));
    });
    if(name==='design') this.e.templateLibrary?.refresh({refreshCloud:true}).catch(error=>this.e.error(error));
    if(name==='assets') this.assets();
    if(name==='effects') this.effects();
    if(name==='fonts') this.fonts();
    this.inspector();this.e.zoom();
  }
  selectedStyle(key) {
    const o=this.active,r=this.range;
    if(o?.text!==undefined && r?.id===o.id && r.end>r.start) {
      const values=o.getSelectionStyles(r.start,r.end,true).map(s=>s[key]??o[key]);
      return values.every(v=>JSON.stringify(v)===JSON.stringify(values[0]))?values[0]:undefined;
    }
    const values=this.objects.map(o=>key==='displayWidth'?o.getScaledWidth():key==='displayHeight'?o.getScaledHeight():o[key]);
    return values.every(v=>JSON.stringify(v)===JSON.stringify(values[0]))?values[0]:undefined;
  }
  color(v,fallback='#263d31') {return /^#[0-9a-f]{6}$/i.test(v)?v:fallback;}
  number(key,label,value,min,max,step=1) {
    const val=Number.isFinite(value)?Math.round(value*100)/100:'';
    return `<label>${label}<input type="number" aria-label="${label}" data-property="${key}" value="${val}" placeholder="—" min="${min}" max="${max}" step="${step}"></label>`;
  }
  inspector() {
    if(this.crop) return;
    const preview=this.el('motion-preview');
    if(preview){
      preview.hidden=!window.mutyRemote?.mediaEditor;
      const hasMotion=Boolean(this.e.runtime.motionDuration(this.canvas));
      preview.setAttribute('aria-disabled',String(!hasMotion));
      preview.title=studioText(hasMotion?"preview_motion":"this_page_has_no_motion_to_preview");
    }
    const o=this.active,objects=this.objects,locked=objects.some(this.e.runtime.layoutProtected),text=objects.length>0&&objects.every(o=>typeof o.text==='string'),image=o instanceof fabric.FabricImage;
    if(o){
      this.e.runtime.styleControls(o);
      if(o instanceof fabric.ActiveSelection)this.e.runtime.configure(o);
      o.setCoords();
    }
    this.el('context-dock').hidden=!o;
    this.e.dialog.querySelector('.cs-stage').classList.toggle('cs-has-selection',!!o);
    this.el('canvas-wrap').classList.toggle('cs-background-selected',!!o&&this.isPageBackground(o));
    const prop=key=>this.selectedStyle(key);
    const color=(key,label)=>`<label class="cs-color" title="${label}"><span>${label}</span><input type="color" aria-label="${label}" data-property="${key}" value="${this.color(prop(key))}"></label>`;
    const style=(key,label,on)=>`<button data-format="${key}" class="${on?'active':''}" aria-label="${({fontWeight:studioText("bold"),fontStyle:studioText("italic"),underline:studioText("underline"),linethrough:studioText("strikethrough")})[key]}" title="${({fontWeight:studioText("bold"),fontStyle:studioText("italic"),underline:studioText("underline"),linethrough:studioText("strikethrough")})[key]}" aria-pressed="${!!on}">${label}</button>`;
    let html=o?`<span class="cs-selection-kind">${objects.length>1?studioHtml("selected_elements_count",{count:objects.length}):o instanceof fabric.Group?studioText("group"):text?studioText("text"):image?studioText("image"):studioText("shape")}</span>`:'';
    const expandable='aria-expanded="false"';
    const media=window.mutyRemote?.mediaEditor && objects.length===1 && o?.visible;
    const timing=media && !locked && !this.isPageBackground(o)
      ? this.actionButton('motion','clock',studioHtml("element_timing"),expandable)
      : '';
    if(!image)html+=timing;
    if(text) html+=`<select data-property="fontFamily" aria-label="${studioHtml("fonts")}"><option value="" ${prop('fontFamily')===undefined?'selected':''} disabled>${studioHtml("mixed_fonts")}</option>${this.fontOptions(prop('fontFamily'))}</select>${this.actionButton('fonts','font',studioText("font_library"))}<div class="cs-font-stepper">${this.button('font-smaller','−',`aria-label="${studioHtml("decrease_font_size")}" title="${studioHtml("decrease_font_size")}"`)}${this.number('fontSize',studioText("font_size"),prop('fontSize'),8,500)}${this.button('font-larger','+',`aria-label="${studioHtml("increase_font_size")}" title="${studioHtml("increase_font_size")}"`)}</div>${color('fill',studioText("text_color"))}${style('fontWeight','B',prop('fontWeight')==='bold'||prop('fontWeight')>=600)}${style('fontStyle','I',prop('fontStyle')==='italic')}${style('underline','U',prop('underline'))}${style('linethrough',CanvasTools.icon('strike'),prop('linethrough'))}${this.actionButton('text-align','align',studioText("text_alignment"),'aria-expanded="false"')}${this.actionButton('spacing','spacing',studioText("text_spacing"),'aria-expanded="false"')}${this.button('effects',studioText("effects"))}`;
    else if(image) {
      if(media && !o.locked && o.assetRef){
        html+=this.button('image-cutout',studioHtml("ai_background_removal"));
        html+=this.button('image-erase',studioHtml("eraser"));
      }
      html+=timing;
      html+=this.button('flip',studioHtml("flip")+CanvasTools.icon('down'),`${expandable} ${o.locked?'disabled':''}`);
      html+=this.button('crop',studioHtml("crop"))+this.button('replace',studioHtml("replace"))
        +this.button('effects',studioHtml("adjust"))+this.button('set-background',studioHtml("set_as_background"));
    }
    else if(o && !(o instanceof fabric.Group) && objects.length===1) html+=color(o instanceof fabric.Path || o instanceof fabric.Line?'stroke':'fill',studioText("fill_2"))+this.button('effects',studioText("border_style"));
    if(o) html+=`<span class="cs-toolbar-divider"></span>${this.actionButton('opacity','opacity',studioText("opacity"),'aria-expanded="false"')}${this.button('position',studioText("position"))}${this.actionButton('more','more',studioText("more_actions"))}`;
    const context=this.el('context');
    if(!context.contains(document.activeElement)&&!this.el('popover').contains(document.activeElement)) {context.innerHTML=html;this.bindProperties(context);context.querySelectorAll('[data-property],[data-format]').forEach(b=>{if(locked)b.disabled=true;});}
    const panel=this.el('inspector');
    if(!panel.contains(document.activeElement)) {
      panel.innerHTML=o?`<label>${studioHtml("layer_name")}<input data-property="name" value="${this.esc(prop('name')||'')}" placeholder="—" maxlength="80"></label><p class="cs-label">${objects.length>1?studioText("align_assets"):studioText("align_to_page")}</p><select data-cs="align-scope" aria-label="${studioHtml("align_to")}"><option value="selection" ${this.scope==='selection'?'selected':''}>${objects.length>1?studioText("selection_bounds"):studioText("page")}</option><option value="page" ${this.scope==='page'?'selected':''}>${studioHtml("page")}</option></select><div class="cs-align-grid">${[['top',studioText("top")],['left',studioText("left")],['middle',studioText("center_vertically")],['center',studioText("center_horizontally")],['bottom',studioText("bottom")],['right',studioText("right")]].map(([v,l])=>this.button('align-'+v,l)).join('')}</div><p class="cs-label">${studioHtml("distribute")}</p><div class="row">${this.button('distribute-x',studioText("distribute_horizontally"),objects.length<3?'disabled':'')}${this.button('distribute-y',studioText("distribute_vertically"),objects.length<3?'disabled':'')}</div><p class="cs-label">${studioHtml("layer_order")}</p><div class="cs-align-grid">${[['up',studioText("move_earlier")],['down',studioText("move_later")],['front',studioText("bring_to_front")],['back',studioText("send_to_back")]].map(([v,l])=>this.button('arrange-'+v,l)).join('')}</div><p class="cs-label">${o.group && !(o.group instanceof fabric.ActiveSelection)?studioText("position_in_group"):studioText("exact_position")}</p><div class="cs-grid">${this.number('left','X',prop('left'),-10000,10000)}${this.number('top','Y',prop('top'),-10000,10000)}${this.number('displayWidth',studioText("width"),prop('displayWidth'),1,10000)}${this.number('displayHeight',studioText("height"),prop('displayHeight'),1,10000)}${this.number('angle',studioText("rotation"),prop('angle'),-3600,3600)}</div><label class="cs-check"><input type="checkbox" data-cs="ratio" ${this.ratio?'checked':''}>${studioHtml("lock_aspect_ratio")}</label><div class="row">${this.button('lock',locked?studioText("unlock"):studioText("lock"))}${this.button('group',studioText("group"),`data-cs="group" ${objects.length<2?'disabled':''}`)}${this.button('ungroup',studioText("ungroup"),`data-cs="ungroup" ${!(o instanceof fabric.Group)||o instanceof fabric.ActiveSelection?'disabled':''}`)}</div>${this.fontSwap?`<button data-command="replace-font-all" class="cs-full">${studioHtml("replace_all_pages")} ${this.esc(this.fontSwap.from)} → ${this.esc(this.fontSwap.to)}</button>`:''}<p class="cs-help">${studioHtml("shift_click_to_select_multiple_elements_use_arrow")}</p>`:`<p class="cs-help">${studioHtml("select_an_element_to_adjust_its_position_alignment")}</p>`;
      if(o&&!o.locked&&objects.length===1&&typeof o.text==='string'){
        panel.insertAdjacentHTML('beforeend',this.button('lock-layout',studioHtml(o.layoutLocked?"unlock_layout":"lock_layout_allow_text_edits"),'class="cs-full"'));
      }
      this.bindProperties(panel);
      const scope=panel.querySelector('[data-cs=align-scope]');if(scope)scope.onchange=()=>this.scope=scope.value;
      const ratio=panel.querySelector('[data-cs=ratio]');if(ratio)ratio.onchange=()=>this.ratio=ratio.checked;
      if(locked)panel.querySelectorAll('[data-property]').forEach(i=>i.disabled=true);
    }
    this.floating();this.layers();
    if(this.panel==='effects') this.effects();
  }
  bindProperties(root) {
    root.querySelectorAll('[data-property]').forEach(input=>{
      if(input.dataset.property==='fontFamily'){
        input.onchange=()=>{
          const family=input.value;
          input.value=this.selectedStyle('fontFamily')??'';
          void this.chooseFont(family).then(()=>{
            input.value=this.selectedStyle('fontFamily')??'';
          }).catch(error=>this.e.error(error));
        };
        return;
      }
      input.onfocus=()=>{if(['fill','stroke'].includes(input.dataset.property))this.colorOrigins=new Map(this.objects.map(o=>[o.id+':'+input.dataset.property,o[input.dataset.property]]));};
      input.oninput=()=>{
        if(input.type==='number' && (input.value===''||!input.validity.valid)) return;
        const v=input.type==='number'?Number(input.value):input.value;
        this.applyProperty(input.dataset.property,v);
      };
      input.onchange=()=>{this.e.checkpoint();this.inspector();};
      input.onblur=()=>{if(!this.e.closed) {this.e.checkpoint();setTimeout(()=>{if(!this.e.closed)this.inspector();},0);}};
    });
    root.querySelectorAll('[data-format]').forEach(b=>b.onclick=()=>{
      const k=b.dataset.format,v=this.selectedStyle(k);
      this.applyProperty(k,k==='fontWeight'?(v==='bold'||v>=600?'normal':'bold'):k==='fontStyle'?(v==='italic'?'normal':'italic'):!v);
      this.e.checkpoint();this.inspector();
    });
  }
  async chooseFont(family) {
    this.applyProperty('fontFamily',family);
    this.e.checkpoint();this.inspector();
    if(this.panel==='fonts')this.fonts();
  }
  applyProperty(key,value) {
    if(this.e.lockedJob()||this.crop) return;
    if(key==='background') {this.canvas.backgroundColor=value;this.canvas.requestRenderAll();this.e.changed(false);return;}
    if(this.objects.some(this.e.runtime.layoutProtected))return;
    this.colorOrigins ||= new Map();
    for(const o of this.objects) {
      if(['fill','stroke'].includes(key)&&!this.colorOrigins.has(o.id+':'+key))this.colorOrigins.set(o.id+':'+key,o[key]);
      if(key==='displayWidth'||key==='displayHeight') {
        const axis=key==='displayWidth'?'X':'Y',size=key==='displayWidth'?o.getScaledWidth():o.getScaledHeight(),factor=Math.max(1,value)/size;
        if(typeof o.text==='string' && axis==='X' && !this.ratio){o.set('width',Math.max(1,value)/o.scaleX);o.initDimensions();}
        else {o.set('scale'+axis,o['scale'+axis]*factor);if(this.ratio||typeof o.text==='string')o.set('scale'+(axis==='X'?'Y':'X'),o['scale'+(axis==='X'?'Y':'X')]*factor);this.normalizeText(o);}
      } else if(typeof o.text==='string' && ['fontSize','fontFamily','fontWeight','fontStyle','fill','underline','linethrough'].includes(key)) {
        const r=this.range,from=o[key];
        if(r?.id===o.id && r.end>r.start) o.setSelectionStyles({[key]:value},r.start,r.end);
        else {o.set(key,value);for(const line of Object.values(o.styles||{}))for(const style of Object.values(line))delete style[key];}
        if(key==='fontFamily' && from!==value)this.fontSwap={from,to:value};
        o.initDimensions();o.set('dirty',true);
      } else o.set(key,value);
      if(['fill','stroke'].includes(key) && /^#[0-9a-f]{6}$/i.test(value)) {const from=this.colorOrigins?.get(o.id+':'+key);if(from&&from!==value)this.colorSwap={from,to:value};}
      this.e.runtime.updateCachePolicy(o);o.setCoords();
    }
    this.canvas.requestRenderAll();this.e.changed(false);
  }
  normalizeText(o) {
    if(typeof o?.text!=='string'||o.locked) return;
    const sx=o.scaleX,sy=o.scaleY;
    if(Math.abs(sx-1)<.001 && Math.abs(sy-1)<.001)return;
    // Corner handles scale glyphs uniformly; side handles use Fabric's changeWidth.
    if(Math.abs(sx-sy)<.015) {
      const factor=(sx+sy)/2,newSize=o.fontSize*factor;
      if(newSize<8||newSize>500)return;
      for(const line of Object.values(o.styles||{}))for(const style of Object.values(line))if(style.fontSize)style.fontSize*=factor;
      o.set({fontSize:newSize,width:o.width*factor,scaleX:1,scaleY:1});o.initDimensions();o.setCoords();
    }
  }
  floating() {
    const bar=this.el('floating'),o=this.active;
    if(!o||o.isEditing||this.transforming||this.crop||this.e.lockedJob()){bar.hidden=true;return;}
    const group=o instanceof fabric.Group && !(o instanceof fabric.ActiveSelection),multi=this.objects.length>1;
    const signature=[o.id,multi,group,o.locked,o.layoutLocked,!!this.entered].join(':');
    if(bar.dataset.signature!==signature){
      bar.dataset.signature=signature;
      bar.innerHTML=(multi?this.actionButton('group','group',studioText("group"),'data-cs="group"'):group?this.actionButton('ungroup','ungroup',studioText("ungroup"),'data-cs="ungroup"'):'')+this.actionButton('duplicate','copy',studioText("duplicate_element"),'data-cs="duplicate"')+this.actionButton('lock',o.locked||o.layoutLocked?'unlock':'lock',o.locked||o.layoutLocked?studioText("unlock"):studioText("lock"))+this.actionButton('delete','trash',studioText("delete_element"),`data-cs="delete" ${this.objects.some(this.e.runtime.layoutProtected)?'disabled':''}`)+this.actionButton('more','more',studioText("more_actions"));
    }
    bar.hidden=false;
    const stage=this.e.dialog.querySelector('.cs-stage').getBoundingClientRect(),viewport=this.el('canvas-wrap').getBoundingClientRect(),rect=o.getBoundingRect(),zoom=this.canvas.getZoom(),canvasRect=this.canvas.upperCanvasEl.getBoundingClientRect();
    const x=canvasRect.left-stage.left+(rect.left+rect.width/2)*zoom,top=canvasRect.top-stage.top+rect.top*zoom,bottom=top+rect.height*zoom;
    const dock=this.el('context-dock'),minimum=dock.hidden?12:dock.offsetTop+dock.offsetHeight+10,maximum=viewport.bottom-stage.top-bar.offsetHeight-12;
    let y=top-bar.offsetHeight-12;if(y<minimum)y=bottom+12;
    bar.style.left=Math.max(12,Math.min(stage.width-bar.offsetWidth-12,x-bar.offsetWidth/2))+'px';bar.style.top=Math.max(minimum,Math.min(maximum,y))+'px';
    const size=this.e.project.draft.slides[this.e.index].canvas;
    const outside=rect.left<0||rect.top<0||rect.left+rect.width>size.width||rect.top+rect.height>size.height;
    bar.classList.toggle('cs-overflow',outside);bar.title=outside?studioText("anything_outside_the_page_will_be_cropped_when"):'';
  }
  showMenu(event,target=this.active) {
    if(this.crop)return;
    if(target && !this.objects.includes(target)) this.canvas.setActiveObject(target);
    const menu=this.el('menu'),outer=this.e.dialog.getBoundingClientRect();
    menu.innerHTML=this.button('duplicate',studioText("duplicate_d"))+this.button('paint-copy',studioText("copy_style_c"))+this.button('paint-paste',studioText("paste_style_v"),!this.styleClipboard?'disabled':'')+this.button('group',studioText("group_g"),this.objects.length<2?'disabled':'')+this.button('ungroup',studioText("ungroup_g"))+this.button('arrange-front',studioText("bring_to_front"))+this.button('arrange-back',studioText("send_to_back"))+this.button('position',studioText("arrange_and_position_2"))+this.button('lock',this.active?.locked?studioText("unlock"):studioText("lock"))+this.button('delete',studioText("delete_delete"));
    if(this.objects.length)menu.innerHTML+=this.button('export-selection',studioHtml("download_selected_elements"));
    if(this.objects.length===1&&typeof this.active?.text==='string'&&!this.active.locked) {
      menu.innerHTML+=this.button('lock-layout',studioHtml(this.active.layoutLocked?"unlock_layout":"lock_layout_allow_text_edits"));
    }
    const candidates=event.button===2?this.targetsAt(event):[];
    if(candidates.length>1) {
      const label=document.createElement('p');label.className='cs-menu-label';label.textContent=studioText("layers_at_this_point");menu.append(label);
      for(const layer of candidates){
        const option=document.createElement('button');
        option.type='button';option.textContent=(layer.text||studioLayerName(layer.name)).replace(/\s+/g,' ').slice(0,60);
        option.title=option.textContent;
        option.onpointerenter=()=>this.previewSelection(layer);
        option.onpointerleave=()=>this.previewSelection(null);
        option.onclick=()=>{menu.hidden=true;this.selectCanvasObject(layer);};
        menu.append(option);
      }
    }
    menu.hidden=false;
    menu.style.maxHeight=Math.max(100,outer.height-16)+'px';
    menu.style.left=Math.max(0,Math.min(outer.width-menu.offsetWidth,event.clientX-outer.left))+'px';
    menu.style.top=Math.max(0,Math.min(outer.height-menu.offsetHeight,event.clientY-outer.top))+'px';
  }
  async run(command,button) {
    if(command==='crop-cancel')return this.finishCrop(false);
    if(command==='crop-done')return this.finishCrop(true);
    if(this.crop||this.e.lockedJob())return;
    this.el('menu').hidden=true;
    const o=this.active;
    if(command==='close-popover'){this.closePopover();return;}
    if(['opacity','spacing','text-align','page-settings','flip','motion'].includes(command)){this.showPopover(command,button);return;}
    if(['position','effects','fonts'].includes(command)){this.closePopover();this.openPanel(command,true);return;}
    if(command==='font-smaller'||command==='font-larger'){this.applyProperty('fontSize',Math.max(8,Math.min(500,(this.selectedStyle('fontSize')||48)+(command==='font-larger'?1:-1))));this.e.checkpoint();this.inspector();return;}
    if(command==='more'){const r=button.getBoundingClientRect();this.showMenu({clientX:r.left,clientY:r.bottom});return;}
    if(command.startsWith('align-'))return this.align(command.slice(6));
    if(command.startsWith('distribute-'))return this.distribute(command.slice(11));
    if(command.startsWith('arrange-'))return this.arrange(command.slice(8));
    if(command==='group')return this.e.group();
    if(command==='ungroup')return this.e.ungroup();
    if(command==='duplicate')return this.e.duplicate();
    if(command==='delete')return this.remove();
    if(command==='lock-layout'&&o&&!o.locked&&typeof o.text==='string'){
      o.layoutLocked=!o.layoutLocked;this.refreshLocks();return;
    }
    if(command==='lock'){
      const unlock=this.objects.every(item=>item.locked||item.layoutLocked);
      for(const item of this.objects){item.locked=!unlock;item.layoutLocked=false;}
      this.refreshLocks();return;
    }
    if(command==='export-selection')return this.downloadSelection();
    if(command==='image-cutout'||command==='image-erase')return this.editImagePixels(command);
    if(command==='motion-apply'||command==='motion-clear')return this.setElementTiming(o,command==='motion-clear');
    if(command==='motion-preview'){
      if(button.getAttribute('aria-disabled')==='true')return;
      this.e.capture();
      this.closePopover();
      button.disabled=true;
      try{await this.e.api('canvas_motion_preview',{canvas:this.e.project.draft.slides[this.e.index].canvas});}
      finally{button.disabled=false;}
      return;
    }

    if(command==='flip-x'||command==='flip-y'){
      this.closePopover();
      if(o instanceof fabric.FabricImage&&!o.locked){
        o.toggle(command==='flip-x'?'flipX':'flipY');this.canvas.requestRenderAll();this.e.changed();
      }
      return;
    }
    if(command==='replace'){if(o instanceof fabric.FabricImage&&!o.locked){this.replaceId=o.id;this.openPanel('assets',true);}return;}
    if(command==='replace-upload'){this.e.uploadAsBackground=false;this.el('file').click();return;}
    if(command==='crop')return this.startCrop();
    if(command==='set-background')return this.setBackground();
    if(command==='exit-group')return this.leaveGroup(true);
    if(command==='overview'){this.el('overview').hidden=!this.el('overview').hidden;this.pageStrip();return;}
    if(command==='paint-copy'){if(o){this.styleClipboard={};for(const k of ['fill','stroke','strokeWidth','strokeDashArray','shadow','opacity','fontFamily','fontSize','fontWeight','fontStyle','textAlign','lineHeight','charSpacing','underline','linethrough','textBackgroundColor','rx','ry','cornerRadius'])if(o[k]!==undefined)this.styleClipboard[k]=o[k]?.toObject?o[k].toObject():structuredClone(o[k]);this.paintStyle=true;this.inspector();}return;}
    if(command==='paint-paste'){if(o)this.applyPaint(o);return;}
    if(command==='replace-font-all')return this.replaceFontAll();
    if(command==='refresh-fonts')return this.loadFonts(true);
    if(command==='replace-color-all')return this.replaceColorAll();
    if(command==='add-line')return this.e.add(new fabric.Line([0,0,550,0],{left:200,top:650,stroke:'#b85234',strokeWidth:5,strokeUniform:true}));
    if(command==='add-arrow')return this.e.add(new fabric.Path('M 0 20 L 500 20 M 460 0 L 500 20 L 460 40',{left:200,top:650,fill:'transparent',stroke:'#b85234',strokeWidth:6,strokeUniform:true}));
    if(command==='add-label')return this.addLabel();
    if(command==='ai-selection')return this.proposeText();
    if(command==='ai-accept')return this.acceptProposal();
    if(command==='ai-reject'){this.proposal=null;this.el('ai-proposal').hidden=true;return;}
    if(command==='ai-image')return this.generateSelectedImage();
  }
  setElementTiming(object,clear) {
    if(!object||object.id!==this.motionTarget||object.locked||object.layoutLocked)return;
    if(clear){
      delete object.motionStartMs;
      delete object.motionEndMs;
    }else{
      const start=this.el('motion-start'),end=this.el('motion-end');
      const from=Math.round(start.valueAsNumber*1000),to=Math.round(end.valueAsNumber*1000);
      if(!start.validity.valid||!end.validity.valid||!(from>=0&&from<to&&to<=10000))
        throw new Error(studioText("enter_times_between_0_and_10_seconds_the"));
      object.set({motionStartMs:from,motionEndMs:to});
    }
    this.closePopover();
    this.e.changed();
  }
  async editImagePixels(command) {
    const image=this.active;
    if(!(image instanceof fabric.FabricImage)||image.locked||!image.assetRef||this.imageEditPending)return;
    const ref=image.assetRef,scene=this.e.sceneVersion;
    const current=()=>!this.e.closed&&this.e.sceneVersion===scene&&this.find(image.id)===image&&!image.locked&&image.assetRef===ref;
    const erase=command==='image-erase';
    this.imageEditPending=true;
    try{
      const source=await this.e.resolve(ref);
      if(!current())return;
      const data=await this.e.api(erase?'canvas_erase':'canvas_cutout',{source:source.dataUrl});
      if(!data||!current())return;
      await this.e.prepareEdit();
      if(!current()||this.e.lockedJob())return;
      this.e.externalBusy=true;
      this.e.setJobUI(true);
      try{
        const {asset,project}=await this.e.api('background_upload',{
          id:this.e.project.id,revision:this.e.project.revision,name:studioText(erase?"erased_image":"cutout")+'.png',data:data.split(',')[1],
          imageEdit:true,
        });
        this.e.project.revision=project.revision;
        this.e.project.sources=project.sources;
        this.e.project.designAssets=project.designAssets;
        if(!current())return;
        const resultRef=asset.ref||{kind:'design',id:asset.id};
        const replacement=await this.e.resolve(resultRef);
        if(!current())return;
        const sx=replacement.width/source.width,sy=replacement.height/source.height;
        const geometry={
          width:image.width*sx,height:image.height*sy,cropX:image.cropX*sx,cropY:image.cropY*sy,
          scaleX:image.scaleX/sx,scaleY:image.scaleY/sy,assetRef:resultRef,
          cornerRadius:(image.cornerRadius||0)*sx,strokeWidth:image.strokeWidth*(image.strokeUniform?1:sx),
        };
        await this.e.runtime.attachMotion(this.canvas,image,{});
        if(!current())return;
        await image.setSrc(replacement.dataUrl);
        image.set(geometry);
        this.e.runtime.roundImage(image);
        image.setCoords();
        this.canvas.requestRenderAll();
        this.e.changed();
      }finally{
        this.e.externalBusy=false;
        if(!this.e.closed){this.e.setJobUI(this.e.lockedJob());this.inspector();}
      }
    }finally{this.imageEditPending=false;}
  }
  refreshLocks() {
    if(this.el('inspector').contains(document.activeElement)) this.el('canvas-wrap').focus({preventScroll:true});
    this.canvas.getObjects().forEach(this.e.runtime.configure);
    for(let group=this.entered;group;group=group.group) group.set({subTargetCheck:true,interactive:true});
    this.canvas.requestRenderAll();
    this.e.changed();
  }
  async downloadSelection() {
    const selected=new Set(this.objects);
    const originals=this.walk().filter(o=>selected.has(o)&&o.visible);
    if(!originals.length)return;
    const copies=await Promise.all(originals.map(async object=>{
      const matrix=object.calcTransformMatrix(),opacity=object.getObjectOpacity();
      const copy=await object.clone(this.e.runtime.props);
      fabric.util.applyTransformToObject(copy,matrix);
      copy.set({opacity});
      copy.setCoords();
      return copy;
    }));
    const bounds=copies.map(copy=>copy.getBoundingRect());
    const left=Math.floor(Math.min(...bounds.map(r=>r.left)));
    const top=Math.floor(Math.min(...bounds.map(r=>r.top)));
    const width=Math.ceil(Math.max(...bounds.map(r=>r.left+r.width))-left);
    const height=Math.ceil(Math.max(...bounds.map(r=>r.top+r.height))-top);
    const pad=16+Math.ceil(Math.max(0,...copies.map(o=>o.shadow?(o.shadow.blur*2+Math.max(Math.abs(o.shadow.offsetX),Math.abs(o.shadow.offsetY)))*Math.max(o.scaleX,o.scaleY):0)));
    const ratio=Math.min(1,4096/Math.max(width+2*pad,height+2*pad));
    const output=new fabric.StaticCanvas(document.createElement('canvas'),{
      width:Math.max(1,Math.ceil((width+2*pad)*ratio)),height:Math.max(1,Math.ceil((height+2*pad)*ratio)),
      enableRetinaScaling:false,renderOnAddRemove:false,viewportTransform:[ratio,0,0,ratio,(pad-left)*ratio,(pad-top)*ratio],
    });
    try{
      output.add(...copies);
      output.renderAll();
      const png=output.getElement().toDataURL('image/png');
      const name=(this.e.project.name||'Muty Design').replace(/[\\/:*?"<>|]/g,'_')+' - '+studioText("selection")+'.png';
      if(window.mutyRemote?.hostDownload){
        const result=await window.mutyRemote.hostDownload({contents:[{type:'resource',resource:{
          uri:'file:///'+encodeURIComponent(name),mimeType:'image/png',blob:png.split(',')[1],
        }}]});
        if(result?.isError)throw new Error(studioText("download_cancelled"));
      }else{
        const link=document.createElement('a');link.download=name;link.href=png;link.click();
      }
    }finally{await output.dispose();}
  }
  remove() {
    if(this.objects.some(this.e.runtime.layoutProtected))return;
    const o=this.active;
    if(o?.group && !(o.group instanceof fabric.ActiveSelection)){
      this.e.checkpoint();
      const group=o.group;
      this.canvas.discardActiveObject();
      group.remove(o);
      if(!group.size()){
        if(this.entered===group)this.leaveGroup();
        if(group.group)group.group.remove(group);else this.canvas.remove(group);
      }
      this.canvas.requestRenderAll();
      this.e.changed();
      return;
    }
    this.e.remove();
  }
  independent() {const selected=this.objects.slice();if(this.active instanceof fabric.ActiveSelection)this.canvas.discardActiveObject();return selected;}
  reselect(items) {this.canvas.setActiveObject(items.length===1?items[0]:new fabric.ActiveSelection(items,{canvas:this.canvas}));this.canvas.requestRenderAll();this.e.changed();}
  moveScene(o,dx,dy) {
    if(o.group && !(o.group instanceof fabric.ActiveSelection)) {const m=fabric.util.invertTransform(o.group.calcTransformMatrix());const p=new fabric.Point(dx,dy).transform(m,true);dx=p.x;dy=p.y;}
    o.set({left:o.left+dx,top:o.top+dy});o.setCoords();
  }
  align(direction) {
    if(!this.active||this.objects.some(this.e.runtime.layoutProtected))return;
    const items=this.independent(),bounds=items.map(o=>o.getBoundingRect()),page=items.length===1||this.scope==='page';
    const size=this.e.project.draft.slides[this.e.index].canvas;
    const left=page?0:Math.min(...bounds.map(r=>r.left)),top=page?0:Math.min(...bounds.map(r=>r.top)),right=page?size.width:Math.max(...bounds.map(r=>r.left+r.width)),bottom=page?size.height:Math.max(...bounds.map(r=>r.top+r.height));
    items.forEach((o,i)=>{const r=bounds[i];let dx=0,dy=0;if(direction==='left')dx=left-r.left;if(direction==='right')dx=right-r.left-r.width;if(direction==='center')dx=(left+right-r.width)/2-r.left;if(direction==='top')dy=top-r.top;if(direction==='bottom')dy=bottom-r.top-r.height;if(direction==='middle')dy=(top+bottom-r.height)/2-r.top;this.moveScene(o,dx,dy);});
    this.reselect(items);
  }
  distribute(axis) {
    if(this.objects.length<3||this.objects.some(this.e.runtime.layoutProtected))return;
    const pos=axis==='x'?'left':'top',size=axis==='x'?'width':'height',items=this.independent().sort((a,b)=>a.getBoundingRect()[pos]-b.getBoundingRect()[pos]),bounds=items.map(o=>o.getBoundingRect()),start=bounds[0][pos],end=bounds.at(-1)[pos]+bounds.at(-1)[size],gap=(end-start-bounds.reduce((n,r)=>n+r[size],0))/(items.length-1);
    let cursor=start;items.forEach((o,i)=>{this.moveScene(o,axis==='x'?cursor-bounds[i][pos]:0,axis==='y'?cursor-bounds[i][pos]:0);cursor+=bounds[i][size]+gap;});this.reselect(items);
  }
  arrange(direction) {
    if(!this.active||this.objects.some(this.e.runtime.layoutProtected))return;
    const selected=this.independent();const items=['up','front'].includes(direction)?selected.slice().reverse():selected;
    for(const o of items){const parent=o.group||this.canvas;({up:()=>parent.bringObjectForward(o),down:()=>parent.sendObjectBackwards(o),front:()=>parent.bringObjectToFront(o),back:()=>parent.sendObjectToBack(o)})[direction]();}this.reselect(selected);
  }
  snap(o) {
    if(!o||o.locked||o.group)return;
    const r=o.getBoundingRect(),threshold=5/this.canvas.getZoom(),lines=[];
    const others=this.canvas.getObjects().filter(x=>x!==o&&x.visible&&!this.objects.includes(x));
    const {width,height}=this.e.project.draft.slides[this.e.index].canvas;
    const xs=[0,width/2,width],ys=[0,height/2,height];for(const item of others){const b=item.getBoundingRect();xs.push(b.left,b.left+b.width/2,b.left+b.width);ys.push(b.top,b.top+b.height/2,b.top+b.height);}
    const nearest=(sources,targets)=>{let best=null;for(const a of sources)for(const b of targets)if(Math.abs(a-b)<threshold&&(!best||Math.abs(a-b)<Math.abs(best.delta)))best={delta:b-a,line:b};return best;};
    const x=nearest([r.left,r.left+r.width/2,r.left+r.width],xs),y=nearest([r.top,r.top+r.height/2,r.top+r.height],ys);
    if(x){o.left+=x.delta;lines.push(`<line x1="${x.line}" x2="${x.line}" y1="0" y2="${height}"/>`);}if(y){o.top+=y.delta;lines.push(`<line x1="0" x2="${width}" y1="${y.line}" y2="${y.line}"/>`);}o.setCoords();
    const svg=this.el('guides'),rect=this.canvas.upperCanvasEl.getBoundingClientRect(),host=this.el('canvas-wrap').getBoundingClientRect();svg.setAttribute('viewBox',`0 0 ${width} ${height}`);svg.style.cssText=`left:${rect.left-host.left+this.el('canvas-wrap').scrollLeft}px;top:${rect.top-host.top+this.el('canvas-wrap').scrollTop}px;width:${rect.width}px;height:${rect.height}px`;svg.innerHTML=lines.join('');
  }
  layers() {
    if(this.crop)return;
    this.e.dialog.querySelectorAll('[data-layer-filter]').forEach(button=>button.classList.toggle('active',button.dataset.layerFilter===this.layerFilter));
    const root=this.el('layers');if(!root)return;
    const selected=this.objects,activeBounds=this.active?.getBoundingRect();
    const overlaps=o=>{if(this.layerFilter!=='overlap'||!activeBounds)return true;const r=o.getBoundingRect();return r.left<activeBounds.left+activeBounds.width&&r.left+r.width>activeBounds.left&&r.top<activeBounds.top+activeBounds.height&&r.top+r.height>activeBounds.top;};
    const rows=(nodes,depth=0)=>nodes.slice().reverse().filter(overlaps).map(o=>{
      const group=o instanceof fabric.Group,open=this.expanded.has(o.id),label=(o.text||studioLayerName(o.name)).replace(/\s+/g,' '),thumb=o instanceof fabric.FabricImage?`<img src="${o.getSrc(true)}" alt="">`:o.text?'<span>T</span>':`<span style="background:${this.color(o.fill,'#e7d6b5')}">${group?'▦':'◇'}</span>`;
      return `<div class="cs-layer ${selected.includes(o)?'active':''}" data-layer-id="${o.id}" draggable="true" style="--depth:${depth}" role="treeitem" aria-selected="${selected.includes(o)}" ${group?`aria-expanded="${open}"`:''}><button data-expand="${o.id}" ${group?'':'disabled'} aria-label="${studioHtml(open?"collapse_layer":"expand_layer")}">${group?(open?'⌄':'›'):'·'}</button><button data-select="${o.id}" aria-label="${o instanceof fabric.Group?'▦':o.text?'T':o instanceof fabric.FabricImage?'▧':'◯'}  ${this.esc(label)}" title="${this.esc(label)}">${thumb}<span class="cs-layer-label">${this.esc(label)}</span></button><button data-visible="${o.id}" aria-label="${studioHtml("toggle_visibility")}">${o.visible?'◉':'○'}</button><button data-lock="${o.id}" aria-label="${studioHtml("toggle_lock")}">${o.locked||o.layoutLocked?'▣':'◇'}</button></div>${group&&open?`<div role="group">${rows(o.getObjects(),depth+1)}</div>`:''}`;
    }).join('');
    root.setAttribute('role','tree');root.innerHTML=rows(this.canvas.getObjects());
    this.el('exit-group').hidden=!this.entered;
    if(!this.el('layers-panel').hidden && this.revealedLayer!==this.active?.id) {
      const row=root.querySelector('.cs-layer.active'),drawer=this.el('drawer');
      if(row){
        const bounds=row.getBoundingClientRect(),viewport=drawer.getBoundingClientRect();
        if(bounds.bottom>viewport.bottom)drawer.scrollTop+=bounds.bottom-viewport.bottom;
        else if(bounds.top<viewport.top)drawer.scrollTop+=bounds.top-viewport.top;
      }
      this.revealedLayer=this.active?.id;
    }
    root.querySelectorAll('button').forEach(b=>b.onclick=event=>{
      if(this.e.lockedJob())return;const id=b.dataset.select||b.dataset.visible||b.dataset.lock||b.dataset.expand,o=this.find(id);if(!o)return;
      if(b.dataset.expand){this.expanded.has(id)?this.expanded.delete(id):this.expanded.add(id);this.layers();return;}
      if(b.dataset.select){if(o.group && !(o.group instanceof fabric.ActiveSelection))this.enterGroup(o.group,o);else {this.leaveGroup();if(event.shiftKey&&this.active&&this.active!==o&&!o.locked){const selected=this.objects.slice();if(this.active instanceof fabric.ActiveSelection)this.canvas.discardActiveObject();if(selected.includes(o))selected.splice(selected.indexOf(o),1);else selected.push(o);this.canvas.setActiveObject(selected.length===1?selected[0]:new fabric.ActiveSelection(selected,{canvas:this.canvas}));}else this.canvas.setActiveObject(o);}this.canvas.requestRenderAll();this.inspector();return;}
      if(b.dataset.visible)o.visible=!o.visible;
      if(b.dataset.lock){o.locked=!(o.locked||o.layoutLocked);o.layoutLocked=false;this.refreshLocks();return;}
      this.canvas.requestRenderAll();this.e.changed();
    });
    root.querySelectorAll('[draggable]').forEach(row=>{
      row.onpointerenter=()=>this.previewSelection(this.find(row.dataset.layerId));
      row.onpointerleave=()=>this.previewSelection(null);
      row.ondragstart=event=>{this.dragLayer=row.dataset.layerId;event.dataTransfer.setData('text/plain',this.dragLayer);};
      row.ondragover=event=>{event.preventDefault();row.classList.add('cs-drop-target');};row.ondragleave=()=>row.classList.remove('cs-drop-target');
      row.ondrop=event=>{event.preventDefault();if(this.e.lockedJob()||event.dataTransfer.getData('text/plain')!==this.dragLayer)return;if(this.active instanceof fabric.ActiveSelection)this.independent();const source=this.find(this.dragLayer),target=this.find(row.dataset.layerId);if(!source||!target||source===target||this.e.runtime.layoutProtected(source)||target.locked||source.group!==target.group)return;const parent=target.group||this.canvas,index=parent.getObjects().indexOf(target);parent.moveObjectTo(source,index);this.canvas.requestRenderAll();this.e.changed();};
    });
  }
  enterGroup(group,child) {
    if(group.locked)return;
    this.previewSelection(null);
    this.leaveGroup();this.entered=group;
    let parent=group;while(parent){parent.set({subTargetCheck:true,interactive:true});parent=parent.group;}
    this.expanded.add(group.id);this.el('group-crumb').hidden=false;this.el('group-crumb').innerHTML=this.button('exit-group',studioText("back_to_page"))+`<span>${studioHtml("editing")}${this.esc(group.name||studioText("group"))}</span>`;
    if(child)this.canvas.setActiveObject(child);else this.canvas.discardActiveObject();this.canvas.requestRenderAll();this.layers();this.inspector();
  }
  leaveGroup(select=false) {
    if(!this.entered)return;const group=this.entered;let parent=group;while(parent){parent.interactive=false;parent=parent.group;}this.entered=null;this.el('group-crumb').hidden=true;if(select)this.canvas.setActiveObject(group);else this.canvas.discardActiveObject();this.canvas.requestRenderAll();
  }
  pageStrip() {
    if(this.crop)return;
    clearTimeout(this.thumbTimer);this.thumbTimer=setTimeout(()=>this.updateThumbnails().catch(e=>this.e.error(e)),160);
    const markup=(cache)=>this.e.project.draft.slides.map((slide,index)=>{const entry=cache.get(index)||this.thumbnails.get(index);return `<button data-page-index="${index}" draggable="true" class="${index===this.e.index?'active':''}" aria-label="${studioHtml("edit_page_page",{page:index+1})}"><img alt="${studioHtml("preview_of_page_page_3",{page:index+1})}" ${entry?.url?`src="${entry.url}"`:''}><span>${String(index+1).padStart(2,'0')} · ${this.esc(slide.title.slice(0,16)||studioText("blank_page"))}</span></button>`;}).join('');
    const stripFocused=this.el('page-strip').contains(document.activeElement);
    this.el('page-strip').innerHTML=markup(this.thumbnails);this.el('overview').innerHTML=`<div class="cs-overview-heading"><strong>${studioHtml("all_pages_count",{count:this.e.project.draft.slides.length})}</strong>${this.button('overview',studioText("back_to_editor_2"))}</div><div class="cs-overview-grid">${markup(this.overviewThumbnails)}</div>`;
    if(stripFocused)this.el('page-strip').querySelector(`[data-page-index="${this.e.index}"]`)?.focus({preventScroll:true});
    for(const root of [this.el('page-strip'),this.el('overview')])root.querySelectorAll('[data-page-index]').forEach(button=>{
      button.onclick=()=>{this.el('overview').hidden=true;this.e.page(Number(button.dataset.pageIndex)).catch(e=>this.e.error(e));};
      button.ondragstart=event=>{this.dragPage=Number(button.dataset.pageIndex);event.dataTransfer.setData('text/plain','page:'+this.dragPage);};button.ondragover=event=>event.preventDefault();button.ondrop=async event=>{event.preventDefault();if(this.e.lockedJob()||event.dataTransfer.getData('text/plain')!=='page:'+this.dragPage)return;const from=this.dragPage,to=Number(button.dataset.pageIndex);if(!Number.isInteger(from)||from===to)return;this.e.checkpoint();const pages=this.e.project.draft.slides,selected=pages[this.e.index];pages.splice(to,0,pages.splice(from,1)[0]);this.e.index=pages.indexOf(selected);await this.e.loadPage();this.e.changed();};
    });
  }
  thumbnailWidth(root,minimum){
    const width=root.querySelector('img')?.getBoundingClientRect().width||minimum;
    const pixels=Math.ceil(width*(window.devicePixelRatio||1)/64)*64;
    return Math.min(1080,Math.max(minimum,pixels));
  }
  async updateThumbnails() {
    if(this.e.closed||this.crop)return;const epoch=this.thumbEpoch=(this.thumbEpoch||0)+1;
    const targets=[{root:this.el('page-strip'),cache:this.thumbnails,width:this.thumbnailWidth(this.el('page-strip'),108)}];
    if(!this.el('overview').hidden)targets.unshift({root:this.el('overview'),cache:this.overviewThumbnails,width:this.thumbnailWidth(this.el('overview'),384)});
    for(const {root,cache,width}of targets)for(const [index,slide] of this.e.project.draft.slides.entries()) {
      if(this.e.closed||this.crop||epoch!==this.thumbEpoch)return;
      const signature=JSON.stringify(slide.canvas),old=cache.get(index);if(old?.signature===signature&&old.width>=width)continue;
      const element=document.createElement('canvas'),canvas=new fabric.StaticCanvas(element,{width,height:Math.round(width*slide.canvas.height/slide.canvas.width),enableRetinaScaling:false});
      try {await this.e.runtime.load(canvas,slide.canvas,ref=>this.e.resolve(ref));if(this.e.closed||this.crop||epoch!==this.thumbEpoch)return;const scale=width/slide.canvas.width;canvas.setViewportTransform([scale,0,0,scale,0,0]);canvas.renderAll();const url=canvas.toDataURL({format:'png'});cache.set(index,{signature,width,url});const img=root.querySelector(`[data-page-index="${index}"] img`);if(img)img.src=url;}
      finally {await canvas.dispose();}
    }
    for(const cache of [this.thumbnails,this.overviewThumbnails])for(const index of cache.keys())if(index>=this.e.project.draft.slides.length)cache.delete(index);
  }
  async assets() {
    this.assetObserver?.disconnect();
    this.el('asset-more').hidden=true;
    const category=this.assetCategory||'project';
    const tabs=this.el('asset-category');
    if(!tabs.children.length){
      for(const value of ['project','illustrations','photos','motion','shape']){
        const button=document.createElement('button');
        button.type='button';button.dataset.category=value;
        button.textContent=studioText(value);
        button.onclick=()=>{
          this.assetCategory=value;
          this.e.dialog.querySelector('.cs-left').scrollTop=0;
          void this.assets();
        };
        tabs.append(button);
      }
    }
    for(const button of tabs.children)button.setAttribute('aria-pressed',String(button.dataset.category===category));
    CanvasTools.revealTab(tabs.querySelector('[aria-pressed=true]'));
    this.el('basic-shapes').hidden=category!=='project';
    if(category!=='project')return this.personalAssets(category);
    const query=this.el('asset-search').value.trim().toLowerCase(),list=this.el('asset-list');const entries=[];
    for(const asset of this.e.project.designAssets||[])entries.push({name:asset.name||studioText("design_image"),ref:{kind:'design',id:asset.id}});
    const used=new Set(this.walk().map(object=>object.assetRef?.sourceId));
    const visit=objects=>{for(const object of objects){if(object.assetRef?.sourceId)used.add(object.assetRef.sourceId);if(object.objects)visit(object.objects);}};
    for(const slide of this.e.project.draft?.slides||[])visit(slide.canvas?.objects||[]);
    for(const source of this.e.project.sources||[]){
      if(source.imageEdit&&!used.has(source.id))continue;
      for(const index of source.images||[])entries.push({name:source.title+' · '+(index+1),attribution:source.attribution,ref:{kind:'source',sourceId:source.id,imageIndex:index}});
    }
    const filtered=entries.filter(x=>x.name.toLowerCase().includes(query));this.el('asset-heading').textContent=this.replaceId?studioText("choose_replacement_image"):studioText("project_images");
    list.innerHTML=(this.replaceId?this.button('replace-upload',studioText("replace_from_file")):'')+(filtered.length?filtered.map((item,i)=>{
      const card=`<button data-asset="${i}" title="${this.esc(item.name)}"><img alt="${this.esc(item.name)}"><span>${this.esc(item.name)}</span></button>`;
      return item.attribution?`<div>${card}<details><summary>${studioHtml("asset_details")}</summary><small style="overflow-wrap:anywhere">${this.esc(item.attribution)}</small></details></div>`:card;
    }).join(''):`<p class="cs-help">${studioHtml("no_matching_images_upload_or_generate_one_with")}</p>`);
    const epoch=this.assetEpoch=(this.assetEpoch||0)+1;
    for(const [i,item] of filtered.entries()) {
      try {const image=await this.e.resolve(item.ref);if(epoch!==this.assetEpoch||this.e.closed)return;const button=list.querySelector(`[data-asset="${i}"]`);button.querySelector('img').src=image.dataUrl;button.onclick=()=>this.insertAsset(item,image).catch(e=>this.e.error(e));}catch(error){if(epoch===this.assetEpoch)this.e.error(error);}
    }
  }
  async personalAssets(category) {
    const list=this.el('asset-list'),sentinel=this.el('asset-more');
    const epoch=this.assetEpoch=(this.assetEpoch||0)+1;
    const current=()=>!this.e.closed&&this.assetEpoch===epoch;
    const query=this.el('asset-search').value;
    this.el('asset-heading').textContent=studioText("my_asset_library");
    list.replaceChildren();
    let offset=0,loading=false;
    const appendCard=item=>{
      const card=document.createElement('div'),button=document.createElement('button');
      const image=new Image(),label=document.createElement('span');
      image.alt='';label.textContent=item.displayName||item.name;
      button.type='button';button.title=label.textContent;button.append(image,label);
      card.append(button);list.append(card);
      void this.e.api('personal_asset_preview',{assetId:item.id}).then(preview=>{if(current())image.src=preview.dataUrl;}).catch(()=>{});
      button.onclick=async()=>{
        if(this.personalAssetInserting||this.e.lockedJob()||this.crop)return;
        this.personalAssetInserting=true;
        button.disabled=true;
        button.setAttribute('aria-busy','true');
        const caption=label.textContent;
        label.textContent=studioText("inserting");
        const page=this.e.index;
        try{
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
          await this.e.prepareEdit();
          if(!current()||this.e.index!==page)return;
          const project=this.e.project;
          const result=await this.e.api('personal_asset_insert',{id:project.id,revision:project.revision,assetId:item.id});
          if(this.e.closed||this.e.project.id!==project.id)return;
          this.e.project=result.project;
          this.e.onUpdate?.(result.project);
          if(this.e.index!==page)return;
          const ref={kind:'design',id:result.asset.id};
          this.e.assets.delete(JSON.stringify(ref));
          const object=await this.insertAsset({name:item.name,ref},result.still);
          if(object&&result.asset.animated){
            void this.e.resolve(ref).then(asset=>{
              if(!this.e.closed&&this.find(object.id)===object&&object.assetRef?.id===ref.id)
                return this.e.runtime.attachMotion(this.canvas,object,asset);
            }).catch(error=>this.e.error(error));
          }
        }catch(error){this.e.error(error);}
        finally{
          this.personalAssetInserting=false;
          button.disabled=false;
          button.removeAttribute('aria-busy');
          label.textContent=caption;
        }
      };
    }
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting))void load();
    },{root:this.e.dialog.querySelector('.cs-left'),rootMargin:'0px 0px 160px'});
    this.assetObserver=observer;
    const load=async()=>{
      if(loading||!current())return;
      loading=true;observer.unobserve(sentinel);
      sentinel.hidden=false;sentinel.textContent=studioText("loading_assets");
      try{
        const result=await this.e.api('personal_assets_list',{category,offset,query});
        if(!current())return;
        for(const item of result.items)appendCard(item);
        offset+=result.items.length;
        sentinel.textContent=offset?'':studioText("no_matching_assets");
        sentinel.hidden=offset>0&&offset>=result.total;
        if(offset<result.total)observer.observe(sentinel);
      }catch(error){
        if(!current())return;
        const retry=document.createElement('button');
        retry.textContent=studioText("retry");retry.onclick=()=>void load();
        sentinel.replaceChildren(document.createTextNode(studioText("couldn_t_load_assets")+' '),retry);
      }finally{loading=false;}
    };
    await load();
  }
  async insertAsset(item,image) {
    if(this.e.lockedJob())return;
    if(this.replaceId)return this.replaceImage(item.ref,image);
    const o=await fabric.FabricImage.fromURL(image.dataUrl),scale=Math.min(750/image.width,900/image.height,1);o.set({left:160,top:250,scaleX:scale,scaleY:scale,assetRef:item.ref});this.e.add(o);o.name=item.name;await this.e.runtime.attachMotion(this.canvas,o,image);this.e.changed();return o;
  }
  async replaceImage(ref,image) {
    const o=this.find(this.replaceId);if(!(o instanceof fabric.FabricImage)||o.locked){this.replaceId=null;throw new Error(studioText("select_an_unlocked_image_to_replace"));}
    const fw=o.width,fh=o.height,oldRatio=fw/fh;let w=image.width,h=image.height;if(w/h>oldRatio)w=h*oldRatio;else h=w/oldRatio;
    const pageIndex=this.e.index;await o.setSrc(image.dataUrl);if(this.e.closed||this.e.index!==pageIndex||this.find(o.id)!==o)return;o.set({assetRef:ref,width:w,height:h,cropX:(image.width-w)/2,cropY:(image.height-h)/2,scaleX:o.scaleX*fw/w,scaleY:o.scaleY*fh/h,cornerRadius:(o.cornerRadius||0)*w/fw,strokeWidth:o.strokeUniform?o.strokeWidth:o.strokeWidth*w/fw});this.e.runtime.roundImage(o);await this.e.runtime.attachMotion(this.canvas,o,image);o.setCoords();this.replaceId=null;this.canvas.setActiveObject(o);this.canvas.requestRenderAll();this.e.changed();this.openPanel('assets',true);return o;
  }
  setBackground() {
    const o=this.active;if(!(o instanceof fabric.FabricImage)||o.locked||o.group)return;
    const {width,height}=this.e.project.draft.slides[this.e.index].canvas;
    const w=o.getOriginalSize().width,h=o.getOriginalSize().height,scale=Math.max(width/w,height/h);o.set({width:w,height:h,cropX:0,cropY:0,scaleX:scale,scaleY:scale,left:(width-w*scale)/2,top:(height-h*scale)/2,angle:0,role:'background',locked:true,cornerRadius:0});this.e.runtime.configure(o);this.canvas.sendObjectToBack(o);this.canvas.discardActiveObject();this.canvas.requestRenderAll();this.e.changed();
  }
  addLabel() {
    const bg=new fabric.Rect({width:450,height:150,fill:'#f5dc81',rx:24,ry:24,id:studioObjectId(),name:studioText("label_background")}),text=new fabric.Textbox(studioText("double_click_to_edit_label"),{left:24,top:40,width:402,fontSize:50,textAlign:'center',fontFamily:window.mutyRemote?.defaultFont||'PingFang SC',fill:'#263d31',splitByGrapheme:true,id:studioObjectId(),name:studioText("label_text")});
    this.e.add(new fabric.Group([bg,text],{left:180,top:600,name:studioText("text_label_2"),subTargetCheck:true,layoutManager:new fabric.LayoutManager(new fabric.FixedLayout())}));
  }
  applyPaint(target) {
    if(!this.styleClipboard||this.e.runtime.layoutProtected(target))return;
    const p=structuredClone(this.styleClipboard);if(p.fill&&typeof p.fill==='object')p.fill=new fabric.Gradient(p.fill);if(p.shadow)p.shadow=new fabric.Shadow(p.shadow);
    if(typeof target.text!=='string')for(const k of ['fontFamily','fontSize','fontWeight','fontStyle','textAlign','lineHeight','charSpacing','underline','linethrough','textBackgroundColor'])delete p[k];
    target.set(p);this.e.runtime.updateCachePolicy(target);target.initDimensions?.();this.e.runtime.roundImage instanceof Function && target instanceof fabric.FabricImage && this.e.runtime.roundImage(target);target.setCoords();this.paintStyle=false;this.canvas.requestRenderAll();this.e.changed();
  }
  async replaceFontAll() {
    const swap=this.fontSwap;if(!swap)return;this.e.capture();
    for(const slide of this.e.project.draft.slides){const walk=nodes=>nodes.forEach(o=>{if(o.locked||o.layoutLocked)return;if(o.fontFamily===swap.from)o.fontFamily=swap.to;for(const r of o.styles||[])if(r.style.fontFamily===swap.from)r.style.fontFamily=swap.to;if(o.objects)walk(o.objects);});walk(slide.canvas.objects);}
    await this.e.loadPage();this.fontSwap=null;this.e.changed();
  }
  fontOptions(current) {
    const fonts=this.availableFonts();
    const option=({family,label})=>`<option value="${this.esc(family)}" ${current===family?'selected':''}>${this.esc(label)}</option>`;
    const selected=current&&!fonts.some(font=>font.family===current)
      ? `<option value="${this.esc(current)}" selected disabled>${this.esc(current)}</option>` : '';
    if(!fonts.some(font=>font.language))return selected+fonts.map(option).join('');
    const labels={english:"latin_fonts",chinese:"chinese_fonts",japanese:"japanese_fonts",other:"other_languages"};
    const groups=Object.entries(labels).map(([language,label])=>{
      const options=fonts.filter(font=>font.language===language).map(option).join('');
      return options ? `<optgroup label="${studioHtml(label)}">${options}</optgroup>` : '';
    }).join('');
    return selected+fonts.filter(font=>!font.language).map(option).join('')+groups;
  }
  availableFonts(){
    const deviceDefault=window.mutyRemote?.defaultFont;
    if(deviceDefault)return [{family:deviceDefault,label:studioText("system_default")},...(this.fontCatalog||[])];
    return this.fontCatalog||[{family:'PingFang SC',label:studioText("pingfang")},{family:'Songti SC',label:studioText("songti")},{family:'STKaiti',label:studioText("kaiti")},{family:'Arial',label:'Arial'},{family:'Georgia',label:'Georgia'}];
  }
  applyFontCatalog({fonts,warning}) {
    this.fontCatalog=fonts.map(font=>({...font,label:studioText(font.label)}));
    this.fontWarning=studioText(warning);
    const select=this.el('context').querySelector('select[data-property="fontFamily"]');
    if(select){
      const apply=()=>{
        const current=this.selectedStyle('fontFamily');
        select.innerHTML=`<option value="" ${current===undefined?'selected':''} disabled>${studioHtml("mixed_fonts")}</option>`+this.fontOptions(current);
      };
      if(select===document.activeElement)select.addEventListener('blur',apply,{once:true});
      else apply();
    }
  }
  async loadFonts(refresh=false){
    if(this.loadingFonts||this.e.closed)return;
    this.loadingFonts=true;
    if(this.panel==='fonts')this.fonts();
    const start=performance.now();
    try{
      if(window.mutyRemote&&!refresh){
        const priority=await this.e.api('canvas_fonts',{priorityOnly:true});
        if(this.e.closed)return;
        this.applyFontCatalog(priority);
        this.e.dialog.dataset.fontPriorityMs=Math.round(performance.now()-start);
        if(this.panel==='fonts')this.fonts();
      }
      const result=await this.e.api('canvas_fonts',{refresh});
      if(this.e.closed)return;
      this.applyFontCatalog(result);
      this.e.dialog.dataset.fontScanMs=Math.round(performance.now()-start);
    }catch{
      this.fontWarning=studioText("couldn_t_load_system_fonts_refresh_to_try");
    }finally{
      this.loadingFonts=false;
      if(!this.e.closed&&this.panel==='fonts')this.fonts();
    }
  }
  fonts() {
    const query=this.el('font-search').value.trim().toLowerCase();
    const fonts=this.availableFonts(),used=new Set(this.walk().map(o=>o.fontFamily).filter(Boolean)),list=this.el('font-list');
    const western=['\u6cd5\u8bed','\u6cd5\u6587','french','français','\u5fb7\u8bed','\u5fb7\u6587','german','deutsch','\u897f\u73ed\u7259\u8bed','\u897f\u8bed','spanish','español'];
    const japanese=['\u65e5\u8bed','\u65e5\u6587','\u65e5\u6587\u5b57\u4f53','japanese','\u65e5\u672c\u8a9e'];
    const filtered=fonts.filter(font=>{
      if(western.includes(query))return font.westernEuropean===true;
      if(japanese.includes(query))return font.language==='japanese';
      return (font.family+' '+font.label).toLowerCase().includes(query);
    });
    list.innerHTML=`<div class="row"><p class="cs-label">${this.loadingFonts?studioText("loading_system_fonts"):`${studioHtml("system_fonts_count",{count:fonts.length})}`}</p>${this.button('refresh-fonts',studioText("refresh"),this.loadingFonts?'disabled':'')}</div>`+(this.fontWarning?`<p class="cs-help" role="status">${this.esc(this.fontWarning)}</p>`:'')+filtered.map(({family,label})=>`<button class="cs-font-choice ${this.selectedStyle('fontFamily')===family?'active':''}" data-font="${this.esc(family)}"><strong>${this.esc(label)}</strong><span>${studioHtml("design_sample_aa_123")}</span><small>${this.esc(family)}${used.has(family)?(' '+studioHtml("in_use_on_this_page")):''}</small></button>`).join('')+(!filtered.length?`<p class="cs-help">${studioHtml("no_matching_fonts")}</p>`:'')+(this.fontSwap?`<button data-command="replace-font-all" class="cs-full">${studioHtml("replace_all_pages")} ${this.esc(this.fontSwap.from)} → ${this.esc(this.fontSwap.to)}</button>`:'')+`<p class="cs-help">${studioHtml(window.mutyRemote?"fonts_come_from_this_device_on_another_device":"refresh_after_adding_fonts_missing_characters_use_a")}</p>`;
    list.querySelectorAll('[data-font]').forEach(button=>{button.style.fontFamily=button.dataset.font===window.mutyRemote?.defaultFont?button.dataset.font:JSON.stringify(button.dataset.font);button.onclick=()=>void this.chooseFont(button.dataset.font).catch(error=>this.e.error(error));});
  }
  async replaceColorAll() {
    const swap=this.colorSwap;if(!swap)return;this.e.capture();
    const change=o=>{if(o.locked||o.layoutLocked)return;for(const k of ['fill','stroke','textBackgroundColor'])if(o[k]===swap.from)o[k]=swap.to;if(o.fill?.colorStops)for(const stop of o.fill.colorStops)if(stop.color===swap.from)stop.color=swap.to;for(const r of o.styles||[])for(const k of ['fill','textBackgroundColor'])if(r.style[k]===swap.from)r.style[k]=swap.to;if(o.objects)o.objects.forEach(change);};
    for(const slide of this.e.project.draft.slides){if(slide.canvas.background===swap.from)slide.canvas.background=swap.to;slide.canvas.objects.forEach(change);}
    this.colorSwap=null;this.colorOrigins?.clear();await this.e.loadPage();this.e.changed();
  }
  effects() {
    const root=this.el('effects'),o=this.active;if(root.contains(document.activeElement))return;
    if(!o||this.objects.length!==1){root.innerHTML=`<p class="cs-help">${studioHtml("select_text_a_shape_or_an_image_to")}</p>`;return;}
    const text=typeof o.text==='string',image=o instanceof fabric.FabricImage;
    const num=(key,label,value,min,max,step=1)=>this.number(key,label,value,min,max,step);
    const col=(key,label,value)=>`<label>${label}<input type="color" data-property="${key}" value="${this.color(value)}"></label>`;
    let html='';
    if(text) html=`<p class="cs-label">${studioHtml("text_spacing")}</p><div class="cs-grid">${num('charSpacing',studioText("letter_spacing"),o.charSpacing,-200,1500)}${num('lineHeight',studioText("line_height"),o.lineHeight,.5,4,.05)}</div><p class="cs-label">${studioHtml("text_effects")}</p><div class="cs-effect-presets">${[['none',studioText("none")],['outline',studioText("outline_2")],['shadow',studioText("shadow")],['background',studioText("background_2")],['glow',studioText("glow")]].map(([v,l])=>`<button data-effect="${v}"><span aria-hidden="true">Aa</span>${l}</button>`).join('')}</div><div class="cs-grid">${col('stroke',studioText("outline_color"),o.stroke)}${num('strokeWidth',studioText("outline_width"),o.strokeWidth,0,100)}${col('textBackgroundColor',studioText("text_background"),o.textBackgroundColor)}</div><p class="cs-label">${studioHtml("shadow")}</p><div class="cs-grid">${num('shadowBlur',studioText("blur"),o.shadow?.blur||0,0,100)}${num('shadowX',studioText("horizontal_offset"),o.shadow?.offsetX||0,-200,200)}${num('shadowY',studioText("vertical_offset"),o.shadow?.offsetY||0,-200,200)}${col('shadowColor',studioText("shadow_color"),o.shadow?.color||'#000000')}</div>`;
    else if(image) {
      const filter=(name,key)=>o.filters.find(f=>f.type===name)?.[key]||0;
      html=`<p class="cs-label">${studioHtml("image_adjustments")}</p>${[['brightness',studioText("brightness"),'Brightness'],['contrast',studioText("contrast"),'Contrast'],['saturation',studioText("saturation"),'Saturation']].map(([key,label,type])=>`<label>${label}<input type="range" data-adjust="${key}" aria-label="${label}" min="-1" max="1" step=".01" value="${filter(type,key)}"><output data-output="${key}">${Math.round(filter(type,key)*100)}</output></label>`).join('')}<p class="cs-label">${studioHtml("filters")}</p><div class="cs-effect-presets">${[['none',studioText("original")],['Grayscale',studioText("black_white")],['Sepia',studioText("vintage")]].map(([v,l])=>`<button data-filter="${v}" class="${(v==='none'&&!o.filters.some(f=>['Grayscale','Sepia'].includes(f.type)))||o.filters.some(f=>f.type===v)?'active':''}">${l}</button>`).join('')}</div>${this.button('reset-image',studioText("reset_adjustments"))}<p class="cs-label">${studioHtml("appearance")}</p>${num('cornerRadius',studioText("corner_radius"),o.cornerRadius||0,0,1000)}${this.button('crop',studioText("crop"))}${window.mutyRemote?.mediaEditor?this.button('image-cutout',studioHtml("ai_background_removal")):''}${this.button('replace',studioText("replace_image"))}${this.button('ai-image',studioText("generate_replacement"))}`;
    } else if(!(o instanceof fabric.Group)) html=`<p class="cs-label">${studioHtml("fill")}</p>${col('fill',studioText("fill_color"),o.fill)}<div class="cs-grid"><label>${studioHtml("gradient_start")}<input type="color" data-gradient="start" value="${o.fill?.colorStops?.[0]?.color||'#f5dc81'}"></label><label>${studioHtml("gradient_end")}<input type="color" data-gradient="end" value="${o.fill?.colorStops?.at(-1)?.color||'#ea967d'}"></label></div><div class="row"><button data-gradient-direction="horizontal">${studioHtml("horizontal_gradient")}</button><button data-gradient-direction="vertical">${studioHtml("vertical_gradient")}</button></div>${o instanceof fabric.Rect?num('rounding',studioText("corner_radius"),o.rx,0,1000):''}`;
    if(!text && !(o instanceof fabric.Group))html+=`<p class="cs-label">${studioHtml("border")}</p><div class="cs-grid">${col('stroke',studioText("border_color"),o.stroke)}${num('strokeWidth',studioText("border_width"),o.strokeWidth,0,100)}</div><select data-cs="dash" aria-label="${studioHtml("border_style_2")}"><option value="solid">${studioHtml("solid")}</option><option value="dash" ${o.strokeDashArray?.[0]>4?'selected':''}>${studioHtml("dashed")}</option><option value="dot" ${o.strokeDashArray?.[0]<=4?'selected':''}>${studioHtml("dotted")}</option></select>`;
    const colors=[...new Set(this.walk().flatMap(x=>[x.fill,x.stroke]).filter(x=>/^#[0-9a-f]{6}$/i.test(x)))];
    html+=`<p class="cs-label">${studioHtml("design_colors")}</p><div class="cs-swatches">${colors.map(c=>`<button data-swatch="${c}" style="background:${c}" aria-label="${studioHtml("use_color_color",{color:c})}"></button>`).join('')}</div>`;
    if(this.colorSwap)html+=`<button data-command="replace-color-all" class="cs-full">${studioHtml("replace_all_pages")} ${this.esc(this.colorSwap.from)} → ${this.esc(this.colorSwap.to)}</button>`;
    root.innerHTML=html;this.bindProperties(root);
    root.querySelectorAll('[data-property^="shadow"]').forEach(input=>input.oninput=()=>{
      if(o.locked||input.value===''||!input.validity.valid)return;
      const keys={shadowBlur:'blur',shadowX:'offsetX',shadowY:'offsetY',shadowColor:'color'};o.set('shadow',new fabric.Shadow({...o.shadow?.toObject(),[keys[input.dataset.property]]:input.type==='number'?Number(input.value):input.value}));this.e.runtime.updateCachePolicy(o);this.canvas.requestRenderAll();this.e.changed(false);
    });
    const rounding=root.querySelector('[data-property=rounding]');if(rounding)rounding.oninput=()=>{if(o.locked||!rounding.validity.valid||!rounding.value)return;o.set({rx:Number(rounding.value),ry:Number(rounding.value)});this.canvas.requestRenderAll();this.e.changed(false);};
    const radius=root.querySelector('[data-property=cornerRadius]');if(radius)radius.oninput=()=>{if(o.locked||!radius.validity.valid||!radius.value)return;o.cornerRadius=Number(radius.value);this.e.runtime.roundImage(o);this.canvas.requestRenderAll();this.e.changed(false);};
    root.querySelectorAll('[data-effect]').forEach(b=>b.onclick=()=>{
      if(o.locked)return;const type=b.dataset.effect;o.set({stroke:null,strokeWidth:0,shadow:null,textBackgroundColor:'transparent'});
      if(type==='outline')o.set({stroke:'#b85234',strokeWidth:3,paintFirst:'stroke'});
      if(type==='shadow')o.set('shadow',new fabric.Shadow({color:'#00000055',blur:12,offsetX:7,offsetY:7}));
      if(type==='background')o.set('textBackgroundColor','#f5dc81');
      if(type==='glow')o.set('shadow',new fabric.Shadow({color:'#a877ed',blur:24,offsetX:0,offsetY:0}));
      this.e.runtime.updateCachePolicy(o);this.canvas.requestRenderAll();this.e.changed();this.effects();
    });
    const applyFilter=()=>{o.applyFilters();o.dirty=true;this.canvas.requestRenderAll();this.e.changed(false);};
    root.querySelectorAll('[data-adjust]').forEach(input=>{
      input.oninput=()=>{if(o.locked)return;const key=input.dataset.adjust,type=key[0].toUpperCase()+key.slice(1),value=Number(input.value);o.filters=o.filters.filter(f=>f.type!==type);if(value)o.filters.push(new fabric.filters[type]({[key]:value}));root.querySelector(`[data-output="${key}"]`).value=Math.round(value*100);applyFilter();};input.onchange=()=>this.e.checkpoint();
    });
    root.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{if(o.locked)return;o.filters=o.filters.filter(f=>!['Grayscale','Sepia'].includes(f.type));if(b.dataset.filter!=='none')o.filters.push(new fabric.filters[b.dataset.filter]());applyFilter();this.e.checkpoint();this.effects();});
    const reset=root.querySelector('[data-command=reset-image]');if(reset)reset.onclick=()=>{if(o.locked)return;o.filters=[];applyFilter();this.e.checkpoint();this.effects();};
    root.querySelectorAll('[data-gradient-direction]').forEach(b=>b.onclick=()=>{if(o.locked)return;const vertical=b.dataset.gradientDirection==='vertical';o.set('fill',new fabric.Gradient({type:'linear',gradientUnits:'percentage',coords:{x1:0,y1:0,x2:vertical?0:1,y2:vertical?1:0},colorStops:[{offset:0,color:root.querySelector('[data-gradient=start]').value},{offset:1,color:root.querySelector('[data-gradient=end]').value}]}));this.canvas.requestRenderAll();this.e.changed();});
    const dash=root.querySelector('[data-cs=dash]');if(dash)dash.onchange=()=>{if(o.locked)return;o.set({strokeDashArray:dash.value==='solid'?null:dash.value==='dash'?[12,8]:[3,6],stroke:o.stroke||'#263d31',strokeWidth:o.strokeWidth||3});this.canvas.requestRenderAll();this.e.changed();};
    root.querySelectorAll('[data-swatch]').forEach(b=>b.onclick=()=>{const key=o instanceof fabric.Path||o instanceof fabric.Line?'stroke':'fill';if(image)return;this.applyProperty(key,b.dataset.swatch);this.e.checkpoint();this.inspector();});
    if(this.e.runtime.layoutProtected(o))root.querySelectorAll('input,select,button').forEach(i=>i.disabled=true);
  }
  async startCrop() {
    const o=this.active;if(!(o instanceof fabric.FabricImage)||o.locked||this.cropOpening||this.crop)return;
    const parentId=o.group?.id;
    this.cropOpening=true;
    try{
      await this.e.prepareEdit();if(this.e.closed||this.active!==o||o.locked)return;this.e.checkpoint();
      const before=structuredClone(this.e.project.draft.slides[this.e.index].canvas),id=o.id,original=o.getOriginalSize(),scale=Math.min((before.width-200)/original.width,(before.height-320)/original.height),left=(before.width-original.width*scale)/2,top=(before.height-original.height*scale)/2;
      const image=await fabric.FabricImage.fromURL(o.getSrc(true));
      if(this.e.closed||this.active!==o||o.locked)return;
      // The preview and crop rectangle both use the top-left of the original image.
      image.set({left,top,originX:'left',originY:'top',scaleX:scale,scaleY:scale,selectable:false,evented:false,opacity:.65});
      const rect=new fabric.Rect({left:left+o.cropX*scale,top:top+o.cropY*scale,width:o.width*scale,height:o.height*scale,fill:'rgba(255,255,255,0.12)',stroke:'#8b5cf6',strokeWidth:2/this.canvas.getZoom(),strokeUniform:true,cornerColor:'#8b5cf6',transparentCorners:false,lockRotation:true,hasRotatingPoint:false,originX:'left',originY:'top'});rect.setControlsVisibility({mtr:false});
      this.crop={id,parentId,before,image,rect,left,top,scale,width:original.width,height:original.height};
      if(this.entered)this.leaveGroup();
      this.canvas.discardActiveObject();this.canvas.clear();this.canvas.backgroundColor='#dce4df';this.canvas.add(image,rect);this.canvas.setActiveObject(rect);this.canvas.requestRenderAll();
      this.el('context-dock').hidden=false;this.el('context').innerHTML=`<strong>${studioHtml("crop_image")}</strong><span class="cs-toolbar-hint">${studioHtml("drag_to_reposition_or_resize_press_esc_to")}</span>`;
      this.el('drawer').inert=true;this.el('page-strip').inert=true;this.e.dialog.querySelector('.cs-rail').inert=true;this.e.dialog.querySelector('.cs-pages').inert=true;for(const key of ['close','undo','redo'])this.el(key).disabled=true;this.el('floating').hidden=true;this.el('crop-bar').hidden=false;
      this.el('crop-bar').innerHTML=`<label>${studioHtml("ratio")}<select data-cs="crop-ratio"><option value="free">${studioHtml("free")}</option><option value="1">1:1</option><option value="0.75">3:4</option><option value="1.333333">4:3</option><option value="original">${studioHtml("original_ratio")}</option></select></label><span data-cs="crop-size"></span>${this.button('crop-cancel',studioText("cancel"))}${this.button('crop-done',studioText("done"),'class="primary"')}`;
      this.el('crop-ratio').onchange=()=>{const value=this.el('crop-ratio').value;if(value!=='free'){const ratio=value==='original'?original.width/original.height:Number(value),w=Math.min(rect.getScaledWidth(),original.width*scale,original.height*scale*ratio);rect.set({width:w,height:w/ratio,scaleX:1,scaleY:1});}this.cropBounds();};
      this.el('overview').hidden=true;this.e.dialog.classList.add('cs-is-cropping');this.cropBounds();
    }finally{this.cropOpening=false;}
  }
  cropBounds() {
    const c=this.crop;if(!c)return;const r=c.rect;
    let w=Math.min(c.width*c.scale,Math.max(10,r.width*r.scaleX)),h=Math.min(c.height*c.scale,Math.max(10,r.height*r.scaleY));
    const ratio=this.el('crop-ratio')?.value;
    if(ratio&&ratio!=='free'){const n=ratio==='original'?c.width/c.height:Number(ratio);h=w/n;if(h>c.height*c.scale){h=c.height*c.scale;w=h*n;}}
    r.set({width:w,height:h,scaleX:1,scaleY:1,left:Math.max(c.left,Math.min(c.left+c.width*c.scale-w,r.left)),top:Math.max(c.top,Math.min(c.top+c.height*c.scale-h,r.top))});r.setCoords();this.canvas.requestRenderAll();this.el('crop-size').textContent=`${Math.round(w/c.scale)} × ${Math.round(h/c.scale)} px`;
  }
  async finishCrop(commit) {
    const c=this.crop;if(!c)return;this.cropBounds();const region={cropX:(c.rect.left-c.left)/c.scale,cropY:(c.rect.top-c.top)/c.scale,width:c.rect.width/c.scale,height:c.rect.height/c.scale};
    this.crop=null;this.e.loading=true;
    try {
      await this.e.runtime.load(this.canvas,c.before,ref=>this.e.resolve(ref));
      const image=this.find(c.id);
      if(commit){image.set(region);this.e.runtime.roundImage(image);image.setCoords();}
      const parent=c.parentId&&this.find(c.parentId);
      if(parent)this.enterGroup(parent,image);
      else this.canvas.setActiveObject(image);
    }
    finally {this.e.loading=false;this.el('drawer').inert=false;this.el('page-strip').inert=false;this.e.dialog.querySelector('.cs-rail').inert=false;this.e.dialog.querySelector('.cs-pages').inert=false;this.el('close').disabled=false;this.e.historyButtons();this.el('crop-bar').hidden=true;this.e.dialog.classList.remove('cs-is-cropping');}
    if(commit)this.e.changed();else {this.canvas.requestRenderAll();this.inspector();}
  }
  async proposeText() {
    const o=this.active,prompt=this.el('selection-prompt').value.trim();if(!o||typeof o.text!=='string'||this.objects.length!==1||o.locked)throw new Error(studioText("select_an_editable_text_element"));if(!prompt)throw new Error(studioText("enter_your_rewrite_instructions"));if(this.aiPending)return;
    await this.e.prepareEdit();const before=o.text;this.aiPending=true;const button=this.el('ai-panel').querySelector('[data-command=ai-selection]');button.disabled=true;button.textContent=studioText("preparing_a_rewrite");
    try {const result=await this.e.api('canvas_text_proposal',{id:this.e.project.id,revision:this.e.project.revision,slideIndex:this.e.index,objectId:o.id,prompt});if(this.e.closed)return;this.proposal={id:o.id,index:this.e.index,before,text:result.text};const panel=this.el('ai-proposal');panel.hidden=false;panel.innerHTML=`<p class="cs-label">${studioHtml("rewrite_preview")}</p><p class="cs-proposal-before">${this.esc(before)}</p><p class="cs-proposal-after">${this.esc(result.text)}</p>${this.button('ai-accept',studioText("apply_rewrite"),'class="primary"')}${this.button('ai-reject',studioText("discard"))}`;}
    finally {this.aiPending=false;if(!this.e.closed){button.disabled=false;button.textContent=studioText("rewrite_selected_text");}}
  }
  acceptProposal() {
    const p=this.proposal,o=p&&this.find(p.id);if(!p||!o||this.e.index!==p.index||o.text!==p.before||o.locked)throw new Error(studioText("the_text_changed_generate_a_new_suggestion"));
    o.set({text:p.text,styles:{}});o.initDimensions();o.setCoords();this.canvas.requestRenderAll();this.e.changed();this.proposal=null;this.el('ai-proposal').hidden=true;
  }
  async generateSelectedImage() {
    const o=this.active;if(!(o instanceof fabric.FabricImage)||o.locked)throw new Error(studioText("select_an_editable_image"));const prompt=this.el('prompt').value.trim()||this.el('selection-prompt').value.trim();if(!prompt){this.openPanel('ai',true);throw new Error(studioText("describe_the_replacement_image_you_want"));}
    await this.e.prepareEdit();this.e.pendingGeneration=true;this.e.setJobUI(true);
    try {this.e.project=await this.e.api('canvas_generate',{id:this.e.project.id,revision:this.e.project.revision,prompt,slideIndex:this.e.index,targetImageId:o.id,generateImage:true});this.e.onUpdate?.(this.e.project);this.e.pollJob();}
    catch(error){this.e.setJobUI(false);throw error;}finally{this.e.pendingGeneration=false;}
  }
}
