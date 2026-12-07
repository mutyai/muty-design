// One keyboard owner per mounted editor. Fabric's text textarea lives outside the editor DOM.
class CanvasShortcuts {
  constructor(editor) {
    this.e=editor;this.tools=editor.tools;this.canvas=editor.canvas;this.armed=false;this.pending=Promise.resolve();
    this.listen=(target,type,handler,capture=false)=>{target.addEventListener(type,handler,capture);this.listeners.push(()=>target.removeEventListener(type,handler,capture));};
    this.listeners=[];
    const wrap=editor.el('canvas-wrap');wrap.tabIndex=0;wrap.setAttribute('aria-label',studioText("design_canvas"));
    this.listen(document,'pointerdown',event=>{
      this.finishNudge();this.armed=this.inside(event.target);
      if(event.target===this.canvas.upperCanvasEl||event.target===wrap||event.target.closest?.('[data-cs=layers] [data-select]')) {
        if(event.target.closest?.('[data-select]'))event.preventDefault();
        wrap.focus({preventScroll:true});
      }
    },true);
    this.listen(wrap,'dragover',event=>{
      if(event.dataTransfer.types.includes('Files'))event.preventDefault();
    });
    this.listen(wrap,'drop',event=>{
      if(!event.dataTransfer.files.length)return;
      event.preventDefault();
      if(!this.busy())this.insertFiles(event,[...event.dataTransfer.files]);
    });
    this.listen(document,'focusin',event=>{this.armed=this.inside(event.target);},true);
    this.listen(document,'compositionstart',event=>{if(this.inside(event.target))this.composing=true;},true);
    this.listen(document,'compositionend',()=>{this.composing=false;},true);
    this.listen(document,'keydown',event=>this.key(event),true);
    const strip=editor.el('page-strip');strip.tabIndex=0;
    this.listen(strip,'pointerenter',()=>{this.pageStripHovered=true;});
    this.listen(strip,'pointerleave',()=>{this.pageStripHovered=false;});
    this.listen(document,'keyup',event=>{if(event.key.startsWith('Arrow'))this.finishNudge();},true);
    this.listen(window,'blur',()=>{this.finishNudge();this.armed=false;this.composing=false;this.pageStripHovered=false;});
    for(const type of ['copy','cut','paste'])this.listen(document,type,event=>this.clipboard(event),true);
    this.helpButton=editor.dialog.querySelector('[data-command=shortcuts-help]');
    this.helpButton.onclick=()=>this.help();
  }
  inside(target) {return this.e.dialog.contains(target)||target===this.canvas.getActiveObject()?.hiddenTextarea;}
  scoped(event) {return !this.e.closed&&(this.inside(event.target)||(event.target===document.body&&this.armed));}
  input(target) {return !!target.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role=textbox]');}
  busy() {return this.e.loading||this.e.lockedJob()||this.tools.crop||this.helpDialog?.open||!!this.e.dialog.querySelector('.tpl-dialog[open]');}
  consume(event,action) {
    event.preventDefault();event.stopPropagation();
    if(action)this.pending=this.pending.then(()=>{if(!this.e.closed)return action();}).catch(error=>this.e.error(error));
  }
  finishNudge() {if(this.nudging){this.nudging=false;if(!this.e.closed){this.e.checkpoint();this.e.inspector();}}}
  format(key) {
    const property={b:'fontWeight',i:'fontStyle',u:'underline'}[key],value=this.tools.selectedStyle(property);
    this.tools.applyProperty(property,property==='fontWeight'?(value==='bold'||value>=600?'normal':'bold'):property==='fontStyle'?(value==='italic'?'normal':'italic'):!value);
    this.e.checkpoint();this.e.inspector();
  }
  escape(event) {
    const t=this.tools;
    if(this.helpDialog?.open){this.consume(event);this.helpDialog.close();return;}
    const modal=this.e.dialog.querySelector('.tpl-dialog[open]');if(modal){this.consume(event);modal.close();return;}
    if(!this.e.el('menu').hidden){this.consume(event);this.e.el('menu').hidden=true;return;}
    if(!this.e.el('popover').hidden){this.consume(event);t.closePopover();return;}
    if(t.crop){this.consume(event,()=>t.finishCrop(false));return;}
    if(t.paintStyle){this.consume(event);t.paintStyle=false;return;}
    const active=this.canvas.getActiveObject();
    if(active?.isEditing){this.consume(event);active.exitEditing();this.e.el('canvas-wrap').focus({preventScroll:true});return;}
    if(this.input(event.target))return;
    if(t.entered){this.consume(event);t.leaveGroup(true);return;}
    if(active){this.consume(event);t.clearSelection();}
  }
  focusPage() {
    const strip=this.e.el('page-strip'),button=strip.querySelector(`[data-page-index="${this.e.index}"]`);
    (button||strip).focus({preventScroll:true});button?.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  pageAction(event,action) {
    this.finishNudge();this.consume(event,async()=>{await action();if(!this.e.closed)this.focusPage();});
  }
  key(event) {
    const strip=this.e.el('page-strip'),stripFocused=strip.contains(event.target);
    if(!this.e.closed&&!event.defaultPrevented&&!event.isComposing&&event.keyCode!==229&&!this.composing&&
      ['ArrowLeft','ArrowRight'].includes(event.key)&&!event.metaKey&&!event.ctrlKey&&!event.altKey&&!event.shiftKey&&
      (stripFocused||this.pageStripHovered)&&!this.input(event.target)&&!this.canvas.getActiveObject()?.isEditing){
      if(this.busy())return;
      this.finishNudge();
      this.consume(event,async()=>{
        if(this.busy())return;
        const next=Math.max(0,Math.min(this.e.project.draft.slides.length-1,this.e.index+(event.key==='ArrowLeft'?-1:1)));
        if(next!==this.e.index)await this.e.page(next);
        if(this.e.closed)return;
        const button=strip.querySelector(`[data-page-index="${this.e.index}"]`);
        button?.scrollIntoView({block:'nearest',inline:'nearest'});
        if(stripFocused&&(document.activeElement===document.body||strip.contains(document.activeElement)))button?.focus({preventScroll:true});
      });return;
    }
    if(!this.scoped(event)||event.isComposing||event.keyCode===229||this.composing||event.defaultPrevented)return;
    const key=event.key.toLowerCase(),cmd=event.metaKey||event.ctrlKey,active=this.canvas.getActiveObject();
    if(event.key==='Escape'){this.finishNudge();this.escape(event);return;}
    if(this.helpDialog?.open||this.e.dialog.querySelector('.tpl-dialog[open]'))return;
    if(cmd&&key==='s'){this.finishNudge();this.consume(event,()=>this.e.saveDesign());return;}
    if(event.target.closest?.('[data-no-canvas-shortcuts]'))return;
    // Native caret movement, selection, copy/paste and undo remain owned by real text controls.
    if(active?.isEditing&&event.target===active.hiddenTextarea){
      if(!this.busy()&&cmd&&!event.altKey&&['b','i','u'].includes(key)){this.consume(event);this.format(key);}return;
    }
    if(this.input(event.target))return;
    if(!cmd&&!event.altKey&&key==='?'){this.consume(event);this.help();return;}
    const arrow=event.key.startsWith('Arrow');if(!arrow)this.finishNudge();
    if(this.busy()&&!(this.e.historyBusy&&cmd&&!event.altKey&&(key==='z'||key==='y'&&!event.metaKey)))return;
    // Page commands require actual focus in the thumbnail strip. Hover alone
    // only navigates; it must never delete a page while editing canvas objects.
    if(stripFocused){
      if((key==='delete'||key==='backspace')&&!cmd&&!event.altKey&&!event.shiftKey){
        if(event.repeat)this.consume(event);else this.pageAction(event,()=>this.e.deletePage());return;
      }
      if(cmd&&!event.altKey&&(key==='z'||key==='y'&&!event.metaKey)){
        this.pageAction(event,()=>key==='y'||event.shiftKey?this.e.redo():this.e.undo());return;
      }
      if(cmd&&!event.altKey&&!event.shiftKey&&['c','d'].includes(key)){
        if(event.repeat)this.consume(event);else this.pageAction(event,()=>this.e.addPage(true));return;
      }
      if(cmd&&!event.altKey&&!event.shiftKey&&event.key==='Enter'){
        if(event.repeat)this.consume(event);else this.pageAction(event,()=>this.e.addPage(false));return;
      }
      if(!cmd&&event.altKey&&event.shiftKey&&['ArrowLeft','ArrowRight'].includes(event.key)){
        this.pageAction(event,()=>this.e.movePage(event.key==='ArrowLeft'?-1:1));return;
      }
      if(!cmd&&!event.altKey&&!event.shiftKey&&['Home','End','PageUp','PageDown'].includes(event.key)){
        this.pageAction(event,()=>this.e.page(key==='home'?0:key==='end'?this.e.project.draft.slides.length-1:Math.max(0,Math.min(this.e.project.draft.slides.length-1,this.e.index+(key==='pageup'?-1:1)))));return;
      }
      // Do not format, group or delete a previously selected canvas element.
      return;
    }
    if(!cmd&&!event.altKey&&!event.shiftKey && event.target===this.e.el('canvas-wrap')){
      const tool={t:'add-text',r:'add-rect',o:'add-circle'}[key];
      if(tool){
        this.consume(event);
        if(!event.repeat)this.e.el(tool).click();
        return;
      }
      if(key==='0'||key==='1'){
        this.consume(event);this.e.el('zoom').value=key==='0'?'fit':'1';this.e.zoom();return;
      }
    }
    if(cmd&&!event.altKey) {
      if(key==='z'||(key==='y'&&!event.metaKey)){this.consume(event,()=>key==='y'||event.shiftKey?this.e.redo():this.e.undo());return;}
      if(key==='d'){if(!event.repeat)this.consume(event,()=>this.e.duplicate());else this.consume(event);return;}
      if(key==='g'){this.consume(event,()=>this.tools.run(event.shiftKey?'ungroup':'group'));return;}
      if(key==='a'){
        this.consume(event);this.tools.leaveGroup();this.canvas.discardActiveObject();
        const objects=this.canvas.getObjects().filter(o=>o.visible&&!o.locked&&o.selectable);
        if(objects.length)this.canvas.setActiveObject(objects.length===1?objects[0]:new fabric.ActiveSelection(objects,{canvas:this.canvas}));
        this.canvas.requestRenderAll();this.e.inspector();return;
      }
      if(['b','i','u'].includes(key)&&this.canvas.getActiveObjects().some(o=>typeof o.text==='string')){this.consume(event);this.format(key);return;}
      if(event.code==='BracketLeft'||event.code==='BracketRight'){
        this.consume(event,()=>this.tools.arrange(event.code==='BracketRight'?(event.shiftKey?'front':'up'):(event.shiftKey?'back':'down')));return;
      }
    }
    if(cmd&&event.altKey&&['c','v'].includes(key)){this.consume(event,()=>this.tools.run(key==='c'?'paint-copy':'paint-paste'));return;}
    if((key==='delete'||key==='backspace')&&!cmd&&!event.altKey){this.consume(event,()=>{if(this.canvas.getActiveObject())this.tools.remove();});return;}
    if(event.key==='Tab'&&!cmd&&!event.altKey&&event.target===this.e.el('canvas-wrap')&&this.tools.stepSelection(event.shiftKey)){
      this.consume(event);return;
    }
    if(arrow&&!cmd&&!event.altKey&&active&&!this.canvas.getActiveObjects().some(this.e.runtime.layoutProtected)){
      this.consume(event);this.nudging=true;const n=event.shiftKey?10:1;
      this.tools.moveScene(active,event.key==='ArrowLeft'?-n:event.key==='ArrowRight'?n:0,event.key==='ArrowUp'?-n:event.key==='ArrowDown'?n:0);
      this.canvas.requestRenderAll();this.e.changed(false);return;
    }
    if(event.key==='Enter'&&!cmd&&!event.altKey&&typeof active?.text==='string'&&!active.locked&&event.target===this.e.el('canvas-wrap')){
      this.consume(event);active.enterEditing();active.selectAll();return;
    }
  }
  insertFiles(event,files) {
    this.consume(event,async()=>{
      this.tools.replaceId=null;
      for(const file of files)await this.e.upload(file,false,true);
    });
  }
  clipboard(event) {
    if(this.e.el('page-strip').contains(event.target)){if(event.type==='copy'&&!this.busy()&&!this.composing)this.pageAction(event,()=>this.e.addPage(true));return;}
    if(!this.scoped(event)||event.target.closest?.('[data-no-canvas-shortcuts]')||this.input(event.target)||this.canvas.getActiveObject()?.isEditing||this.composing||this.busy()||!event.clipboardData)return;
    if(event.type==='paste') {
      const token=event.clipboardData.getData('application/x-content-studio-selection');
      // Only clones captured from this editor are accepted; clipboard JSON is never enlivened.
      if(token&&token===this.clip?.token){const clip=this.clip;this.consume(event,()=>this.paste(clip));return;}
      const clipboard=event.clipboardData;
      const files=Array.from(clipboard.files||[]);
      if(!files.length)for(const item of clipboard.items||[])if(item.kind==='file'){const file=item.getAsFile();if(file)files.push(file);}
      const images=files.filter(file=>file.type.startsWith('image/'));
      if(images.length){this.insertFiles(event,images);return;}
      const text=event.clipboardData.getData('text/plain');
      if(text&&!token)this.consume(event,()=>{
        const {width,height}=this.e.project.draft.slides[this.e.index].canvas;
        const boxWidth=Math.min(width*.8,750);
        this.e.add(new fabric.Textbox(text.slice(0,3000),{left:(width-boxWidth)/2,top:height*.25,width:boxWidth,fontSize:Math.min(48,height*.08),fontFamily:window.mutyRemote?.defaultFont||'PingFang SC',fill:'#273e31',splitByGrapheme:true}));
      });
      return;
    }
    const objects=this.canvas.getActiveObjects();
    if(!objects.length||(event.type==='cut'&&objects.some(this.e.runtime.layoutProtected)))return;
    // Let the browser copy a user's selection in help/source prose instead of canvas objects.
    const selection=window.getSelection();if(selection&&!selection.isCollapsed)return;
    const token=studioObjectId(),copies=objects.map(o=>{
      const matrix=o.calcTransformMatrix(),opacity=o.getObjectOpacity();
      return o.clone(this.e.runtime.props).then(clone=>{fabric.util.applyTransformToObject(clone,matrix);clone.set('opacity',opacity);return clone;});
    });
    event.clipboardData.setData('application/x-content-studio-selection',token);
    event.clipboardData.setData('text/plain',objects.map(o=>o.text||o.name||studioText("canvas_element")).join('\n'));
    this.clip={token,objects:Promise.all(copies),offset:0};this.clip.objects.catch(error=>this.e.error(error));
    this.consume(event);this.finishNudge();
    if(event.type==='cut')this.tools.remove();
  }
  async paste(clip) {
    const version=this.e.sceneVersion,originals=await clip.objects;
    const clones=await Promise.all(originals.map(o=>o.clone(this.e.runtime.props)));
    if(this.e.closed||this.busy()||version!==this.e.sceneVersion)return;
    if(this.tools.walk().length+this.tools.walk(clones).length>120)throw Error(studioText("this_page_is_full_paste_onto_a_new"));
    this.tools.leaveGroup();this.canvas.discardActiveObject();clip.offset+=30;
    const renew=o=>{o.id=studioObjectId();delete o.binding;o.locked=false;o.layoutLocked=false;o.getObjects?.().forEach(renew);};
    for(const clone of clones){renew(clone);clone.set({left:clone.left+clip.offset,top:clone.top+clip.offset});this.e.runtime.configure(clone);this.canvas.add(clone);}
    await this.e.playInsertedMotion(clones);
    this.canvas.setActiveObject(clones.length===1?clones[0]:new fabric.ActiveSelection(clones,{canvas:this.canvas}));this.canvas.requestRenderAll();this.e.changed();
  }
  help() {
    this.finishNudge();this.returnFocus=document.activeElement;
    if(!this.helpDialog){
      const help=document.createElement('dialog');help.className='cs-shortcuts-help';help.setAttribute('aria-label',studioText("canvas_shortcuts"));
      const mod=/Mac|iPhone|iPad/.test(navigator.platform)?'⌘':'Ctrl';
      const rows=[[studioText("thumbnails_delete_page"),'Delete / Backspace'],[studioText("thumbnails_duplicate_page"),`${mod} ${studioHtml("c_or")} ${mod} D`],[studioText("thumbnails_add_blank_page"),`${mod} Enter`],[studioText("thumbnails_previous_next_or_first_last"),studioText("or_page_up_page_down_home_end")],[studioText("thumbnails_reorder_pages"),'Alt Shift ← / →'],[studioText("delete_selected_elements"),'Delete / Backspace'],[studioText("undo_redo"),`${mod} Z / ${mod} ${studioHtml("shift_z_or_ctrl_y_on_windows")}`],[studioText("copy_cut_paste"),`${mod} ${studioHtml("c_x_v_across_pages_in_this_editor")}`],[studioText("duplicate"),`${mod} D`],[studioText("select_all_editable_elements"),`${mod} A`],[studioText("group_ungroup"),`${mod} G / ${mod} Shift G`],[studioText("move_1_10_pixels"),studioText("arrow_keys_shift_arrow_keys")],[studioText("bring_forward_send_backward"),`${mod} ] / [`],[studioText("bring_to_front_send_to_back"),`${mod} Shift ] / [`],[studioText("bold_italic_underline"),`${mod} B / I / U`],[studioText("copy_paste_style"),`${mod} Alt C / V`],[studioText("save_design"),`${mod} S`],[studioText("edit_selected_text"),'Enter'],[studioText("close_popup_stop_editing_deselect"),'Esc'],[studioText("show_shortcuts"),'?']];
      for(const [id,key] of [['add-text','T'],['add-rect','R'],['add-circle','O']])rows.push([this.e.el(id).querySelector('span')?.textContent||this.e.el(id).textContent,key]);
      rows.push([studioHtml("fit_to_window"),'0'],['100%','1']);
      rows.push([studioHtml("select_previous_or_next_element"),"Shift + Tab / Tab"]);
      rows.push([studioHtml("select_the_layer_underneath"),"Ctrl / ⌘ + "+studioHtml("click")]);
      help.innerHTML=`<div class="cs-shortcuts-heading"><strong>${studioHtml("canvas_shortcuts")}</strong><button aria-label="${studioHtml("close_shortcuts")}">×</button></div><p>${studioHtml("click_a_thumbnail_to_use_page_shortcuts_or")}</p><dl>`+rows.map(([label,key])=>`<div><dt>${label}</dt><dd>${key}</dd></div>`).join('')+'</dl>';
      help.querySelector('button').onclick=()=>help.close();help.addEventListener('click',event=>{if(event.target===help){const r=help.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)help.close();}});
      help.addEventListener('close',()=>{if(this.returnFocus?.isConnected)this.returnFocus.focus({preventScroll:true});});this.e.dialog.append(help);this.helpDialog=help;
    }
    this.helpDialog.showModal();
  }
  dispose() {this.finishNudge();this.listeners.forEach(remove=>remove());this.clip=null;this.helpDialog?.remove();}
}
