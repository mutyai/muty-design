// Shared by the interactive editor and the PNG exporter. No external URLs are loaded.
export function createCanvasRuntime(fabric) {
  const props = ['id', 'name', 'role', 'locked', 'layoutLocked', 'motionStartMs', 'motionEndMs', 'assetRef', 'binding', 'bindingJoin', 'cornerRadius'];
  fabric.FabricObject.customProperties = props;
  const selectionStyle={cornerSize:11,touchCornerSize:24,cornerStyle:'circle',transparentCorners:false,cornerColor:'#ffffff',cornerStrokeColor:'#ff3158',borderColor:'#ff3158',borderScaleFactor:1,borderOpacityWhenMoving:1,padding:0};
  Object.assign(fabric.FabricObject.ownDefaults,selectionStyle);
  const styledControls=new WeakSet();
  function cropEdge(key) {
    const horizontal = key === 'ml' || key === 'mr';
    const leading = key === 'ml' || key === 'mt';
    const size = horizontal ? 'width' : 'height';
    const offset = horizontal ? 'cropX' : 'cropY';
    const scale = horizontal ? 'scaleX' : 'scaleY';
    const axis = horizontal ? 'x' : 'y';
    const origin = horizontal ? 'originX' : 'originY';
    const flip = horizontal ? 'flipX' : 'flipY';
    const {getLocalPoint,wrapWithFixedAnchor,wrapWithFireEvent} = fabric.controlsUtils;
    return wrapWithFireEvent('resizing', wrapWithFixedAnchor((_event, transform, x, y) => {
      const image=transform.target;
      if(image.locked||image[horizontal?'lockScalingX':'lockScalingY'])return false;
      const point=getLocalPoint(transform,transform.originX,transform.originY,x,y);
      const fixedOrigin=transform[origin];
      const centered=fixedOrigin==='center'||fixedOrigin===.5;
      const stroke=image.strokeWidth/(image.strokeUniform?image[scale]:1);
      const direction=leading?-1:1;
      const extent=Math.max(0,direction*point[axis])*(centered?2:1)/image[scale]-stroke;
      const sourceSize=image.getOriginalSize()[size];
      const start=image[offset],end=start+image[size];
      const cropStart=leading!==!!image[flip];
      const middle=(start+end)/2;
      const max=centered?2*Math.min(middle,sourceSize-middle):cropStart?end:sourceSize-start;
      const next=Math.min(max,Math.max(Math.min(max,12/image[scale]),extent));
      if(!Number.isFinite(next)||Math.abs(next-image[size])<.01)return false;
      image.set({[size]:next,[offset]:centered?middle-next/2:cropStart?end-next:start});
      roundImage(image);
      return true;
    }));
  }
  function styleControls(object) {
    object.set(selectionStyle);
    if(object instanceof fabric.Line)object.set('padding',4);
    if (!object.controls || styledControls.has(object)) return;
    object.controls={...object.controls};
    for (const key of ['tl','tr','bl','br']) if(object.controls[key]) {
      object.controls[key]=Object.assign(new fabric.Control(),object.controls[key],{sizeX:11,sizeY:11,touchSizeX:26,touchSizeY:26});
    }
    for (const key of ['ml','mr','mt','mb']) if (object.controls[key]) {
      object.controls[key]=Object.assign(new fabric.Control(),object.controls[key],{render(ctx,left,top,style,target){
        const vertical=key==='ml'||key==='mr',width=vertical?5:15,height=vertical?15:5;
        ctx.save();ctx.translate(left,top);ctx.rotate(fabric.util.degreesToRadians(target.getTotalAngle()));
        ctx.fillStyle=target.cornerColor;ctx.strokeStyle=target.cornerStrokeColor;ctx.lineWidth=1;
        ctx.beginPath();ctx.roundRect(-width/2,-height/2,width,height,1.5);ctx.fill();ctx.stroke();ctx.restore();
      }});
      if(object instanceof fabric.FabricImage) Object.assign(object.controls[key],{
        actionName:'resizing', actionHandler:cropEdge(key),
        getActionName:fabric.Control.prototype.getActionName,
        cursorStyleHandler:fabric.controlsUtils.scaleCursorStyleHandler,
      });
    }
    if (object.controls.mtr) object.controls.mtr=Object.assign(new fabric.Control(),object.controls.mtr,{y:.5,offsetY:22,withConnection:false,sizeX:16,sizeY:16,render(ctx,left,top){
      ctx.save();ctx.translate(left,top);ctx.fillStyle='#fff';ctx.strokeStyle='#c9c4d1';ctx.lineWidth=1;
      ctx.beginPath();ctx.arc(0,0,8,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.strokeStyle='#77717f';ctx.lineWidth=1.1;
      ctx.beginPath();ctx.arc(0,0,3.8,-.35*Math.PI,1.3*Math.PI);ctx.stroke();ctx.beginPath();ctx.moveTo(-4,-3);ctx.lineTo(-4,.5);ctx.lineTo(-.5,-.5);ctx.stroke();ctx.restore();
    }});
    styledControls.add(object);
  }
  // The editor and headless export use the same deterministic filter implementation.
  fabric.setFilterBackend(new fabric.Canvas2dFilterBackend());
  function updateCachePolicy(object) {
    // Opacity/shadow compositing still needs an isolated surface, at Fabric's current DPR.
    if (typeof object.text === 'string' || object instanceof fabric.Group) object.set('objectCaching', object.opacity !== 1 || !!object.shadow || !!object.clipPath);
  }
  function layoutProtected(object) {
    return !!(object.locked||object.layoutLocked||object.getObjects?.().some(layoutProtected));
  }
  function configure(object) {
    styleControls(object);
    const locked=!!object.locked, positioned=layoutProtected(object);
    const image=object instanceof fabric.FabricImage;
    object.set({evented:!locked||object.role==='background',perPixelTargetFind:image||object instanceof fabric.Circle,
      lockMovementX:positioned,lockMovementY:positioned,lockScalingX:positioned,lockScalingY:positioned,lockRotation:positioned,
      hasControls:!positioned,snapAngle:45,snapThreshold:3});
    if(typeof object.text==='string')object.set('editable',!locked);
    // Draw glyphs at the current viewport resolution instead of resampling a text/group bitmap.
    updateCachePolicy(object);
    if (object instanceof fabric.Group) object.set({ subTargetCheck:true, interactive:false });
    if (image) {
      fitImageToSource(object);
      roundImage(object);
    }
    object.getObjects?.().forEach(configure);
  }
  function fitImageToSource(image) {
    const source = image.getOriginalSize();
    const width = Math.min(image.width, source.width - Math.max(0, image.cropX));
    const height = Math.min(image.height, source.height - Math.max(0, image.cropY));
    if (width <= 0 || height <= 0 || (width === image.width && height === image.height)) return;
    // Fabric draws only the available pixels from the top-left of the frame.
    const topLeft = image.getPositionByOrigin('left', 'top');
    image.set({ width, height });
    image.setPositionByOrigin(topLeft, 'left', 'top');
    image.setCoords();
  }
  function roundImage(object) {
    const radius = Math.min(object.cornerRadius || 0,object.width/2,object.height/2);
    object.set('clipPath',radius ? new fabric.Rect({width:object.width,height:object.height,rx:radius,ry:radius,originX:'center',originY:'center'}) : undefined);
  }
  function walk(objects, fn) { for (const object of objects) { fn(object); if (object.objects) walk(object.objects, fn); } }
  const playback=new WeakMap();
  const timedVisibility=new WeakMap();
  function stopMotion(canvas){
    const visibility=timedVisibility.get(canvas);
    visibility?.forEach((visible,object)=>object.set('visible',visible));
    timedVisibility.delete(canvas);
    const state=playback.get(canvas);
    if(!state)return;
    playback.delete(canvas);
    cancelAnimationFrame(state.request);
    for(const record of state.records.values())record.decoder.close();
  }
  function readTimings(bytes) {
    const timings=[];
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    for(let offset=12;offset+8<bytes.length;){
      const size=view.getUint32(offset+4,true);
      if(view.getUint32(offset)===0x414e4d46&&size>=16&&offset+24<=bytes.length){
        const i=offset+20;
        timings.push(Math.max(20,bytes[i]+256*bytes[i+1]+65536*bytes[i+2]));
      }
      offset+=8+size+(size%2);
    }
    return timings;
  }
  async function drawMotion(canvas,time,{timed=false}={}){
    if(timed){
      let visibility=timedVisibility.get(canvas);
      if(!visibility){
        visibility=new Map();
        walkLive(canvas.getObjects(),object=>{
          if(Number.isInteger(object.motionEndMs))visibility.set(object,object.visible);
        });
        timedVisibility.set(canvas,visibility);
      }
      visibility.forEach((visible,object)=>object.set('visible',visible&&time>=object.motionStartMs&&time<object.motionEndMs));
    }
    const state=playback.get(canvas);
    if(!state?.records.size)return;
    const present=new Set();
    walkLive(canvas.getObjects(),object=>present.add(object));
    await Promise.all([...state.records].map(async ([object,record])=>{
      if(!present.has(object)){
        state.records.delete(object);
        record.decoder.close();
        return;
      }
      const {frames,decoder,layer}=record;
      const t=(timed?Math.max(0,time-(object.motionStartMs||0)):time)%frames.at(-1);
      const index=frames.findIndex(end=>end>t);
      if(index===record.index)return;
      try{
        const {image}=await decoder.decode({frameIndex:index});
        try{
          if(playback.get(canvas)!==state||state.records.get(object)!==record)return;
          const context=layer.getContext('2d');
          context.clearRect(0,0,layer.width,layer.height);
          context.drawImage(image,0,0,layer.width,layer.height);
          const {width,height}=object;
          object.setElement(layer,{width,height});
          object.set('dirty',true);
          for(let parent=object.group;parent;parent=parent.group)parent.set('dirty',true);
          record.index=index;
        }finally{image.close();}
      }catch(error){if(playback.get(canvas)===state&&state.records.get(object)===record)throw error;}
    }));
    if(playback.get(canvas)===state)canvas.requestRenderAll();
  }
  async function attachMotion(canvas,object,asset,{autoplay=true}={}){
    let state=playback.get(canvas);
    const prior=state?.records.get(object);
    if(prior){state.records.delete(object);prior.decoder.close();}
    if(!asset.animationUrl)return;
    if(typeof ImageDecoder==='undefined')throw Error('canvas_animation_playback_unsupported');
    if(!state){state={records:new Map()};playback.set(canvas,state);}
    const bytes=Uint8Array.from(atob(asset.animationUrl.split(',')[1]),character=>character.charCodeAt(0));
    const decoder=new ImageDecoder({data:bytes,type:'image/webp'});
    try{
      await decoder.tracks.ready;
      const timings=readTimings(bytes);
      if(!timings.length||timings.length!==decoder.tracks.selectedTrack.frameCount)throw Error('animation_file_incomplete');
      let total=0;
      const frames=timings.map(delay=>total+=delay);
      const layer=document.createElement('canvas');
      layer.width=asset.width;layer.height=asset.height;
      if(playback.get(canvas)!==state){decoder.close();return;}
      state.records.set(object,{frames,layer,decoder,index:-1});
      if(autoplay&&!state.playing){
        state.playing=true;
        const start=performance.now();
        const tick=async now=>{
          try{await drawMotion(canvas,now-start);}
          catch(error){console.error('Muty Design animation:',error);stopMotion(canvas);return;}
          if(playback.get(canvas)!==state)return;
          if(state.records.size)state.request=requestAnimationFrame(tick);
          else state.playing=false;
        };
        state.request=requestAnimationFrame(tick);
      }
    }catch(error){decoder.close();throw error;}
  }
  function walkLive(objects,fn){
    for(const object of objects){fn(object);if(object.getObjects)walkLive(object.getObjects(),fn);}
  }
  function motionDuration(canvas){
    let timed=0;
    let clipDuration=0;
    const clips=playback.get(canvas)?.records;
    const visit=objects=>{
      for(const object of objects){
        if(!object.visible)continue;
        timed=Math.max(timed,object.motionEndMs||0);
        const clip=clips?.get(object);
        if(clip)clipDuration=Math.max(clipDuration,object.motionEndMs||clip.frames.at(-1));
        if(object.getObjects)visit(object.getObjects());
      }
    };
    visit(canvas.getObjects());
    // Leave one visible beat after a timed element exits before the loop restarts.
    return Math.max(timed ? Math.min(10000,timed+250) : 0,clipDuration);
  }
  function textStyleOverrides(object) {
    return Array.isArray(object.styles) ? object.styles.map(range => range.style)
      : Object.values(object.styles || {}).flatMap(line => Object.values(line));
  }
  async function loadTextFonts(objects) {
    const requests = new Map();
    walk(objects, object => {
      if (!object.text || !object.fontFamily) return;
      for (const style of [object, ...textStyleOverrides(object)]) {
        const family = style.fontFamily || object.fontFamily;
        const weight = style.fontWeight || object.fontWeight || 'normal';
        const selector = fabric.FabricText.genericFonts.includes(family.toLowerCase()) ? family : JSON.stringify(family);
        for (const shape of ['normal','italic']) {
          const key = `${shape} ${weight} 16px ${selector}`;
          requests.set(key, (requests.get(key) || '') + object.text);
        }
      }
    });
    const loaded = await Promise.all([...requests].map(async ([font, text]) => {
      const glyphs = [...new Set(text)].join('');
      const needsLoad = !document.fonts.check(font, glyphs);
      if (needsLoad) {
        const faces = await document.fonts.load(font, glyphs).catch(() => []);
        return faces.length > 0;
      }
    }));
    if (loaded.some(Boolean)) fabric.cache.clearFontCache();
    return loaded.some(Boolean);
  }
  async function load(canvas, doc, resolveAsset, {autoplay=canvas instanceof fabric.Canvas, decodeMotion=autoplay}={}) {
    stopMotion(canvas);
    const objects = structuredClone(doc.objects);
    const images = [];
    walk(objects, object => { if (object.type === 'Image') images.push(object); });
    const animated=new Map();
    await Promise.all(images.map(async object=>{
      const asset=await resolveAsset(object.assetRef);
      object.src=asset.dataUrl;
      if(decodeMotion&&asset.animationUrl)animated.set(object.id,asset);
    }));
    await loadTextFonts(objects);
    await canvas.loadFromJSON({ version: fabric.version, objects, background: doc.background });
    canvas.getObjects().forEach(configure);
    const pending=[];
    walkLive(canvas.getObjects(),object=>{
      if(animated.has(object.id))pending.push(attachMotion(canvas,object,animated.get(object.id),{autoplay}));
    });
    await Promise.all(pending);
    canvas.requestRenderAll();
  }
  function serialize(canvas, previous) {
    const objects = canvas.toObject(props).objects;
    walk(objects, (object) => { delete object.src; delete object.crossOrigin; delete object.resizeFilter; if (object.type === 'Image') { delete object.clipPath; if (!object.filters?.length) delete object.filters; } });
    return { ...previous, version: 1, width: previous?.width || 1080, height: previous?.height || 1440, background: canvas.backgroundColor, objects };
  }
  return { load, loadTextFonts, serialize, props, configure, layoutProtected, roundImage, updateCachePolicy, styleControls, attachMotion, drawMotion, motionDuration, stopMotion };
}
