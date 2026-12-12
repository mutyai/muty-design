// Editing/export capacity is independent of the upload adapter's image limit.
export const MAX_CANVAS_PAGES = 30;

export const MAX_GENERATED_PAGES = 15;
export const MAX_TEMPLATE_REFERENCE_IMAGES = 10;
export const DEFAULT_CREATION_PAGES = 3;
export const PAGE_COUNT_PRESET_LIMIT = 10;

export const CANVAS_RATIOS = Object.freeze({
  '3:4':[1080,1440], '4:5':[1080,1350], '1:1':[1080,1080], '4:3':[1080,810],
  '9:16':[1080,1920], '16:9':[1920,1080], '2:3':[1080,1620], '2.35:1':[900,383],
});
export const MAX_CANVAS_EDGE = 1920;

export function aspectRatioKey({width,height}) {
  if(Number.isInteger(width)&&Number.isInteger(height)&&width>0&&height>0&&width*383===height*900)return '2.35:1';
  let a=width,b=height;
  while(b)[a,b]=[b,a%b];
  return `${width/a}:${height/a}`;
}

export function canvasDimensions(ratio = '3:4') {
  const [width,height] = CANVAS_RATIOS[Object.hasOwn(CANVAS_RATIOS,ratio) ? ratio : '3:4'];
  return {width,height};
}

export function canvasRatio(canvas) {
  return Object.keys(CANVAS_RATIOS).find(ratio => matchesCanvasRatio(canvas,ratio)) || '3:4';
}

export function matchesCanvasRatio(canvas,ratio) {
  const [width,height] = CANVAS_RATIOS[ratio];
  return canvas?.width === width && canvas.height === height;
}

// PowerPoint uses one slide size per deck. Use integral EMUs to keep the ratio exact.
export function powerPointSize(slides) {
  const {width,height} = slides?.[0]?.canvas ?? {};
  if (![width,height].every(n => Number.isSafeInteger(n) && n > 0)) return null;
  if (!slides.every(({canvas}) => canvas && canvas.width > 0 && canvas.height > 0 &&
      canvas.width * height === canvas.height * width)) return null;
  const emuPerInch = 914400;
  const [w,h] = aspectRatioKey({width,height}).split(':').map(Number);
  const [unitsWide,unitsHigh] = w === 2.35 ? [900,383] : [w,h];
  const minUnit = Math.ceil(emuPerInch / Math.min(unitsWide,unitsHigh));
  const maxUnit = Math.floor(56 * emuPerInch / Math.max(unitsWide,unitsHigh));
  if (minUnit > maxUnit) return null;
  const preferredWidth = w === 16 && h === 9 ? 40 / 3 : 10;
  const unit = Math.min(maxUnit, Math.max(minUnit, Math.round(preferredWidth * emuPerInch / unitsWide)));
  return {width:unitsWide * unit,height:unitsHigh * unit};
}

export function resizeCanvasLayout(canvas, target) {
  if (canvas.width === target.width && canvas.height === target.height) return canvas;
  const scale = Math.min(target.width / canvas.width, target.height / canvas.height);
  const left = (target.width - canvas.width * scale) / 2;
  const top = (target.height - canvas.height * scale) / 2;
  return {...canvas, ...target, objects: canvas.objects.map(object => ({
    ...object, left: left + (object.left || 0) * scale, top: top + (object.top || 0) * scale,
    scaleX: (object.scaleX || 1) * scale, scaleY: (object.scaleY || 1) * scale,
    ...(object.strokeUniform ? {strokeWidth: (object.strokeWidth || 0) * scale} : {}),
  }))};
}

export function canvasLayoutDistance(source, target) {
  const a = source.width / source.height, b = target.width / target.height;
  return (a > 1) !== (b > 1) ? 1 + Math.abs(Math.log(a / b)) : Math.abs(Math.log(a / b));
}

export function canReuseCanvasRatio(source,target) {
  const wideOrTall = [source,target].some(({width,height}) => Math.max(width,height)/Math.min(width,height) >= 1.7);
  return canvasLayoutDistance(source,target) <= (wideOrTall ? .24 : .30);
}

// Reposition layers within the new page while keeping pictures and shapes proportional.
export function reflowCanvasLayout(canvas, target) {
  if (canvas.width === target.width && canvas.height === target.height) return canvas;
  const sx = target.width / canvas.width, sy = target.height / canvas.height;
  const scale = Math.min(sx, sy);
  const texts = canvas.objects.filter(o => typeof o.text === 'string' && o.text.trim() && o.visible !== false);
  const fullImage = o => o.type === 'Image' && !o.angle && !o.skewX && !o.skewY &&
    (o.originX || 'left') === 'left' && (o.originY || 'top') === 'top' &&
    Math.abs(o.left || 0) < 4 && Math.abs(o.top || 0) < 4 &&
    o.width * (o.scaleX || 1) >= canvas.width - 4 && o.height * (o.scaleY || 1) >= canvas.height - 4;
  const art = canvas.objects.find(o => fullImage(o) && (o.opacity ?? 1) >= .9 && o.role !== 'background');
  const textTop = Math.min(...texts.map(o => o.top || 0));
  const split = art && texts.length && texts.every(o => !o.angle && !o.skewX && !o.skewY) &&
    textTop >= canvas.height * .6 && textTop < canvas.height;
  const sideBySide = split && target.width > target.height && canvas.width <= canvas.height;
  const textLeft = sideBySide ? target.width * .56 : 0;
  const artHeight = sideBySide ? target.height : textTop * sy;
  const artWidth = sideBySide ? textLeft - 24 : target.width;
  return {...canvas, ...target, objects: canvas.objects.map(o => {
    const x = o.left || 0, y = o.top || 0, ax = o.scaleX || 1, ay = o.scaleY || 1;
    if (split && o === art) {
      // The imported illustration layer includes empty paper behind the editable caption.
      const height = textTop / ay;
      const fit = Math.min(artWidth / (o.width * ax), artHeight / textTop);
      return {...o, height, left:(artWidth-o.width*ax*fit)/2, top:(artHeight-textTop*fit)/2,
        scaleX:ax*fit, scaleY:ay*fit};
    }
    if (fullImage(o)) {
      // Background/texture spans the new page. The artwork above remains proportional.
      const fit=Math.max(target.width/(o.width*ax),target.height/(o.height*ay));
      return {...o,left:(target.width-o.width*ax*fit)/2,top:(target.height-o.height*ay*fit)/2,scaleX:ax*fit,scaleY:ay*fit};
    }
    if (o.type === 'Rect' && !o.angle && !o.skewX && !o.skewY &&
      (o.originX || 'left') === 'left' && Math.abs(x) < 4 && o.width * ax >= canvas.width - 4) {
      return {...o, left:0, top:y*sy, scaleX:ax*sx, scaleY:ay*sy};
    }
    if (typeof o.text === 'string') {
      if (sideBySide) {
        const offset = ((y-textTop)/(canvas.height-textTop))*target.height*.67;
        const width = Math.min(o.width, (target.width-textLeft-42)/ax);
        const lineUnits = Math.max(...o.text.split('\n').map(line =>
          Array.from(line, char => /[\u0000-\u00ff]/.test(char) ? .6 : 1).reduce((sum, unit) => sum + unit, 0)), 1);
        const required = Math.min(o.width, o.fontSize * lineUnits);
        const fontSize = Math.max(8, Math.min(o.fontSize, o.fontSize * width/required));
        return {...o,left:textLeft,top:target.height*.14+offset,width,fontSize,
          scaleY:ay*Math.min(1,(target.height*.67)/(canvas.height-textTop))};
      }
      const fontSize=Math.max(8,o.fontSize*scale);
      return {...o,left:x*sx,top:y*sy,width:o.width*sx,fontSize,
        height:o.height*scale,
        ...(o.styles?.length?{styles:o.styles.map(run=>run.style?.fontSize?{...run,style:{...run.style,fontSize:run.style.fontSize*scale}}:run)}:{})};
    }
    return {...o,left:x*sx,top:y*sy,scaleX:ax*scale,scaleY:ay*scale,
      ...(o.strokeUniform?{strokeWidth:(o.strokeWidth||0)*scale}:{})};
  })};
}

function templateCardLayout(template) {
  const size=template.canvasSize;
  const validSize=size&&[size.width,size.height].every(n=>Number.isSafeInteger(n)&&n>0);
  const ratio=typeof template.ratio==='string'&&/^([1-9]\d{0,8}(?:\.\d{1,2})?):([1-9]\d{0,8})$/.exec(template.ratio);
  const [width,height]=validSize?[size.width,size.height]:CANVAS_RATIOS[template.ratio]??(ratio?ratio.slice(1).map(Number):CANVAS_RATIOS['3:4']);
  return {
    aspect:width/height,
    shape:width===height?'square':width>height?'landscape':'portrait',
    label:aspectRatioKey({width,height}),
  };
}

function ratioFrame(ratio) {
  const [width,height] = ratio.split(':').map(Number);
  const scale = 17 / Math.max(width,height);
  return `<span class="ratio-frame" aria-hidden="true" style="width:${width*scale}px;height:${height*scale}px"></span>`;
}

function ratioPicker(id, attributes, ratio) {
  return optionPicker(id,attributes,"canvas_ratio",ratio,Object.keys(CANVAS_RATIOS),value=>value,ratioFrame,true);
}

function optionPicker(id,attributes,title,selected,values,format,icon,channelGuide=false,customPages=false) {
  const label=studioHtml(title), menu=`${id}-options`, value=String(selected);
  return `<div class="ratio-picker">
    <button class="ratio-trigger" type="button" ${attributes} value="${value}" popovertarget="${menu}" aria-label="${label} · ${format(value)}"><span data-picker-icon>${icon(value)}</span><span data-picker-label>${format(value)}</span><span class="ratio-chevron" aria-hidden="true"></span></button>
    <div class="ratio-menu" id="${menu}" popover aria-label="${label}">
      <strong>${label}</strong>
      ${values.map(key=>`<button type="button" data-picker-option="${key}" ${customPages&&key>PAGE_COUNT_PRESET_LIMIT?'hidden':''} aria-pressed="${String(key)===value}"><span data-picker-icon>${icon(key)}</span><span data-picker-label>${format(key)}</span><span class="ratio-check" aria-hidden="true">✓</span></button>`).join('')}
      ${customPages?`<button type="button" class="ratio-channel-guide" data-picker-custom-pages aria-haspopup="dialog">${studioHtml("custom_page_count")}…</button>`:''}
      ${channelGuide?`<button type="button" class="ratio-channel-guide" data-picker-social aria-haspopup="dialog">${studioHtml("choose_by_platform")} →</button>`:''}
    </div>
  </div>`;
}

function setPickerValue(button,value) {
  const menu=button.nextElementSibling;
  const options=[...menu.querySelectorAll('[data-picker-option]')];
  const selected=options.find(option=>option.dataset.pickerOption===String(value));
  if(!selected)return;
  button.value=value;
  const label=selected.querySelector('[data-picker-label]').textContent;
  button.setAttribute('aria-label',`${menu.getAttribute('aria-label')} · ${label}`);
  button.querySelector('[data-picker-icon]').innerHTML=selected.querySelector('[data-picker-icon]').innerHTML;
  button.querySelector('[data-picker-label]').textContent=label;
  for(const option of options)option.setAttribute('aria-pressed',String(option===selected));
}

function bindOptionPicker(button,onCustomPages) {
  const menu=button.nextElementSibling;
  menu.addEventListener('beforetoggle',event=>{
    if(event.newState!=='open')return;
    const rect=button.getBoundingClientRect();
    const below=window.innerHeight-rect.bottom, above=rect.top;
    const openAbove=below<44+36*menu.querySelectorAll('button:not([hidden])').length && above>below;
    menu.style.left=`${Math.max(8,Math.min(rect.left,window.innerWidth-196))}px`;
    menu.style.top=openAbove?'auto':`${rect.bottom+6}px`;
    menu.style.bottom=openAbove?`${window.innerHeight-rect.top+6}px`:'auto';
    menu.style.maxHeight=`${Math.max(64,(openAbove?above:below)-14)}px`;
  });
  menu.addEventListener('toggle',event=>{
    if(event.newState==='open')menu.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
  });
  menu.addEventListener('click',event=>{
    if(event.target.closest('[data-picker-custom-pages]')){
      menu.hidePopover();
      button.focus();
      onCustomPages?.();
      return;
    }
    if(event.target.closest('[data-picker-social]')){
      menu.hidePopover();
      button.focus();
      openHomeFormats('social',{onSelect:ratio=>{
        if(button.value===ratio)return;
        setPickerValue(button,ratio);
        button.dispatchEvent(new Event('change',{bubbles:true}));
      }});
      return;
    }
    const option=event.target.closest('[data-picker-option]');
    if(!option)return;
    menu.hidePopover();
    button.focus();
    if(button.value===option.dataset.pickerOption)return;
    setPickerValue(button,option.dataset.pickerOption);
    button.dispatchEvent(new Event('change',{bubbles:true}));
  });
}
