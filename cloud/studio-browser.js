import {previewCutout} from './background-cutout.js';
import {t} from './browser-i18n.js';
import {applyWorkspaceAppearance,openWorkspaceSettings,outlinePreference} from './workspace-settings.js';
import { decodeBase64, templateFiles } from './template-files.js';
import { dictation } from './dictation.js';
import { deviceCanvasFonts, systemCanvasFont } from './canvas-fonts.js';
import { createCanvasRuntime } from './canvas-runtime.js';
import { MAX_TEMPLATE_REFERENCE_IMAGES, powerPointSize } from './canvas-limits.js';

const workflowStarts=new Set([
  'outline_generate','outline_revise','outline_render','regenerate_slide','canvas_generate',
  'canvas_text_proposal','template_ai_start','template_restyle_start','canvas_reflow_start','template_image_start',
]);
const libraries=new Map();
function script(src){
  if(!libraries.has(src))libraries.set(src,new Promise((resolve,reject)=>{
    const s=document.createElement('script');s.src=new URL(src.replace(/^\//,''),import.meta.url).href;s.onload=resolve;
    s.onerror=()=>{libraries.delete(src);reject(Error('Could not load '+src));};document.head.append(s);
  }));
  return libraries.get(src);
}
function readData(blob){
  return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.readAsDataURL(blob);});
}
async function download(blob,name){
  if(window.mutyRemote?.hostDownload){
    const resource={uri:'file:///'+encodeURIComponent(name),mimeType:blob.type||'application/octet-stream',blob:(await readData(blob)).split(',')[1]};
    const result=await window.mutyRemote.hostDownload({contents:[{type:'resource',resource}]});
    if(result?.isError)throw Error(t("account.the_download_was_cancelled"));
    return;
  }
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
export function createStudioRenderer(api,{stillOnly=false}={}){
  const assetCache=new Map();
  const ensureCanvas=()=>script('/fabric.js');
  let runtime;
  const canvasRuntime=async()=>{
    await ensureCanvas();
    return runtime??=createCanvasRuntime(window.fabric);
  };
  async function asset(ref){
    const key=JSON.stringify(ref);
    if(!assetCache.has(key)){
      const promise=(async()=>{
        const urls=await api('assets',{refs:[ref]});
        const info=urls[ref.id||ref.sourceId];
        const response=await fetch(info.url||info);if(!response.ok)throw Error(t("account.could_not_load_an_image"));
        const blob=await response.blob(), dataUrl=await readData(blob);
        const img=new Image();img.src=dataUrl;await img.decode();return {dataUrl,width:img.naturalWidth,height:img.naturalHeight,animationUrl:!stillOnly&&info.animationUrl?await readData(await (await fetch(info.animationUrl)).blob()):undefined};
      })().catch(e=>{assetCache.delete(key);throw e;});
      assetCache.set(key,promise);if(assetCache.size>90)assetCache.delete(assetCache.keys().next().value);
    }
    return assetCache.get(key);
  }
  async function render(doc,width=doc.width,{format='png',quality=1}={}){
    const runtime=await canvasRuntime();
    const canvas=new fabric.StaticCanvas(document.createElement('canvas'),{width,height:Math.round(width*doc.height/doc.width),enableRetinaScaling:false});
    try{await runtime.load(canvas,doc,asset,{autoplay:false,decodeMotion:false});canvas.setZoom(width/doc.width);canvas.renderAll();
      return canvas.toDataURL({format,quality});
    }finally{await canvas.dispose();}
  }
  return {ensureCanvas,canvasRuntime,asset,render};
}

function hasTiming(objects){
  return objects.some(object=>object.visible!==false&&(object.motionEndMs||(object.objects&&hasTiming(object.objects))));
}

export async function generateArt(settings,prompts,signal,upload){
  const columns=prompts.length===1?1:2,rows=Math.ceil(prompts.length/columns);
  const description=prompts.length===1?prompts[0]:
    `Create one contact sheet, exactly ${columns} columns by ${rows} rows of equal square panels, edge to edge. No margins, dividers or labels. Keep each subject within its cell. Leave any unused cell blank. In reading order:\n${prompts.map((prompt,i)=>(i+1)+'. '+prompt).join('\n')}`;
  const {generateArtworkImage}=await import('./browser-models.js');
  const url=await generateArtworkImage(settings,'Create standalone artwork for an editable post. Text and layout are added separately. '+description,signal);
  const bitmap=await createImageBitmap(await (await fetch(url,{signal})).blob());
  try{
    return await Promise.all(prompts.map(async(_,i)=>{
      const w=bitmap.width/columns,h=bitmap.height/rows,scale=Math.min(1,1280/Math.max(w,h));
      const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
      const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(bitmap,(i%columns)*w,Math.floor(i/columns)*h,w,h,0,0,canvas.width,canvas.height);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.92));
      signal.throwIfAborted();
      const id=await upload(blob);
      return {assetRef:{kind:'source',sourceId:id,imageIndex:0},url:await readData(blob),width:canvas.width,height:canvas.height};
    }));
  }finally{bitmap.close();}
}

export async function startStudio(api,signOut,entry,sendToHost,hostDownload,account,connection,renderer=createStudioRenderer(api)){
  const thumbnails=new Map(), fileRefs=new Map();
  const studio=(action,args={})=>api('studio',{action,args});
  const browserMode=!!account&&!sendToHost;
  document.documentElement.dataset.studioHost=sendToHost?'codex':'browser';
  const browserJobs=new Map();
  const coverCache=new Map(),coverJobs=new Map();
  const coverCacheKey=({id,version})=>id+':'+version;
  function rememberCover(entry,thumbnail){
    const key=coverCacheKey(entry);
    coverCache.delete(key);
    coverCache.set(key,thumbnail);
    if(coverCache.size>100)coverCache.delete(coverCache.keys().next().value);
  }
  function renderCover(entry){
    const key=coverCacheKey(entry);
    if(coverCache.has(key))return Promise.resolve(coverCache.get(key));
    if(coverJobs.has(key))return coverJobs.get(key);
    const job=(async()=>{
      const {canvas}=entry;
      const width=Math.max(1,Math.round(360*canvas.width/Math.max(canvas.width,canvas.height)));
      const thumbnail=await renderer.render(canvas,width,{format:'webp',quality:.78});
      if(!thumbnail.startsWith('data:image/webp;base64,')||thumbnail.length>110000)return;
      rememberCover(entry,thumbnail);
      void studio('work_cover_put',{id:entry.id,version:entry.version,thumbnail}).catch(()=>{});
      return thumbnail;
    })().finally(()=>coverJobs.delete(key));
    coverJobs.set(key,job);
    return job;
  }
  async function loadWorkCovers(entries,display){
    const pending=entries.filter(entry=>{
      const thumbnail=coverCache.get(coverCacheKey(entry));
      if(thumbnail)display(entry,thumbnail);
      return !thumbnail;
    });
    for(let i=0;i<pending.length;i+=12){
      const batch=pending.slice(i,i+12), requested=new Map(batch.map(entry=>[entry.id,entry]));
      const received=await studio('work_covers',{ids:[...requested.keys()]});
      const missing=[];
      for(const entry of received){
        if(requested.get(entry.id)?.version!==entry.version)continue;
        if(entry.thumbnail){
          rememberCover(entry,entry.thumbnail);
          display(entry,entry.thumbnail);
        }else missing.push(entry.id);
      }
      if(!missing.length)continue;
      const pages=await studio('work_cover_pages',{ids:missing});
      for(const page of pages){
        if(!page.canvas||requested.get(page.id)?.version!==page.version)continue;
        const thumbnail=await renderCover(page).catch(()=>null);
        if(thumbnail)display(page,thumbnail);
      }
    }
  }
  function scheduleWorkCover(id,version,canvas){
    if(!version)return;
    const run=()=>{
      if(canvas)void renderCover({id,version,canvas}).catch(()=>{});
      else void loadWorkCovers([{id,version}],()=>{}).catch(()=>{});
    };
    if(window.requestIdleCallback)window.requestIdleCallback(run,{timeout:2000});
    else setTimeout(run,0);
  }
  window.addEventListener('muty-account-change',()=>coverCache.clear());

  applyWorkspaceAppearance();
  const showSettings=options=>openWorkspaceSettings({...options,host:!!sendToHost,account,connection});
  const browserModels=async()=>{
    const {browserModelOptions,selectBrowserModel}=await import('./browser-models.js');
    return {...browserModelOptions(),selectBrowserModel};
  };
  const requireModel=async()=>{
    const {modelSettings,refreshLocalConnection}=await import('./browser-models.js');
    if(!sendToHost&&modelSettings()?.id==='localcodex')await refreshLocalConnection();
    if(!modelSettings())await window.mutyRemote.openSettings?.({focusModel:true});
    return modelSettings();
  };
  const runBrowserJob=(workId,jobId,settings)=>{
    if(browserJobs.has(jobId))return;
    const controller=new AbortController();
    const job={controller,progress:{phase:'preparing',message:'preparing'}};
    browserJobs.set(jobId,job);
    const address={workId,jobId};
    void (async()=>{
      let input,timing;
      const start=performance.now();
      const finish=async result=>{
        const beforeSave=performance.now();
        if(timing)timing.browserBeforeSaveMs=Math.round(beforeSave-start);
        const saved=await api('workflow_finish',{...address,revision:input.revision,...result,...(timing?{timing}:{})});
        if(!saved?.hasCover&&!result.error&&result.canvases?.length){
          scheduleWorkCover(workId,saved?.coverVersion,input.job.type==='outline-render'?result.canvases[0]:undefined);
        }
        if(timing)console.info('Muty outline timing',{jobId,readMs:timing.readMs,modelMs:timing.modelMs,saveRoundTripMs:Math.round(performance.now()-beforeSave)});
      };
      try{
        input=await api('workflow_read',address,controller.signal);
        if(['outline','outline-revise'].includes(input.job.type))timing={readMs:Math.round(performance.now()-start)};
        if(controller.signal.aborted)return;
        if(settings.id==='codex-session'&&!(connection?.sampleOutline&&timing)){
          const message='Muty Design generation request from the connected workbench. Read the pending task with read_workflow(workId="'+workId+'", jobId="'+jobId+'"). Generate the requested result now and return it to this work with finish_workflow.';
          if(!await sendToHost?.(message))throw Error(t('codex.generation_task_not_received'));
          return;
        }
        const {browserWorkflow}=await import('./browser-workflow.js');
        const result=await browserWorkflow(input,settings,controller.signal,{
          modelRequest:settings.id==='codex-session'?connection.sampleOutline:undefined,
          timing,report:progress=>{job.progress=progress;},
          savePage:async page=>{
            const saved=await api('workflow_save_page',{...address,revision:input.revision,...page},controller.signal);
            input.revision=saved.revision;
          },
          searchPhotos:async(pages,signal)=>{
            const {searchArtwork}=await import('./browser-models.js');
            return searchArtwork(settings,pages,signal);
          },
          importPhoto:(page,candidates)=>api('workflow_import_photo',{...address,revision:input.revision,page,candidates},controller.signal),
          generateArt:(prompts,signal)=>generateArt(settings,prompts,signal,blob=>upload(blob,undefined,signal)),
          photoUrl:async ref=>{
            const urls=await api('assets',{refs:[ref]},controller.signal);
            return urls[ref.sourceId];
          },
        });
        if(!controller.signal.aborted){
          job.progress={...job.progress,phase:'validating',message:'checking_and_saving'};
          await finish(result);
        }
      }catch(error){
        if(input&&!controller.signal.aborted){
          await finish({error:String(error.message).slice(0,500)}).catch(()=>{});
        }else if(!controller.signal.aborted){
          window.mutyRemote.notify?.(t("could_not_load_the_generation_task_try_again"));
        }
      }finally{controller.abort();browserJobs.delete(jobId);}
    })();
  };
  const dispatch=runBrowserJob;
  const resume=async(work,job)=>{
    if(browserJobs.has(job))return;
    const input=await api('workflow_read',{workId:work,jobId:job});
    if(input.job.execution!=='browser')return;
    const {modelSettings}=await import('./browser-models.js');
    const settings=input.job.executionModel?modelSettings(JSON.stringify([input.job.executionModel.provider,input.job.executionModel.model])):await requireModel();
    if(!settings||settings.id==='codex-session')throw Error(t("reconnect_the_model_used_by_this_task_and"));
    runBrowserJob(work,job,settings);
  };
  const {ensureCanvas,canvasRuntime,asset,render}=renderer;
  const configuration=account ? document.querySelector('#studio-configuration') : null;
  const initialConfiguration=configuration ? JSON.parse(configuration.textContent) : null;
  const deferProjects=Boolean(sendToHost||(initialConfiguration&&account.user()));
  let initialState=initialConfiguration
    ? Promise.resolve({...initialConfiguration,projects:[]})
    : studio('init',{deferProjects});
  initialState.catch(()=>{}); // The app consumes and handles this result after its module loads.
  async function exportProject(p,kind){
    const file=p.name.replace(/[\\/:*?"<>|]/g,'_')||'Muty Design';
    const slides=p.draft.slides,txt=[p.draft.title,p.draft.body,p.draft.tags.map(t=>'#'+t).join(' ')].join('\n\n');
    const metadata=new Map((p.sources||[]).filter(s=>s.attribution).map(s=>[s.id,s.attribution]));
    const credits=c=>[...new Set(imageRefs(c.objects).map(ref=>metadata.get(ref.sourceId)).filter(Boolean))].join('\n');
    const allCredits=[...new Set(slides.map(s=>credits(s.canvas)).filter(Boolean))].join('\n');
    if(kind==='save'){
      await script('/zip.js');const zip=new JSZip();zip.file('caption.txt',txt);if(allCredits)zip.file('image-credits.txt',allCredits);
      for(const [i,s] of slides.entries()){
        const base=String(i+1).padStart(2,'0');
        zip.file(base+'.png',(await render(s.canvas)).split(',')[1],{base64:true});
        const refs=imageRefs(s.canvas.objects);
        if(hasTiming(s.canvas.objects)||(await Promise.all(refs.map(asset))).some(a=>a.animationUrl)){
          const {animatedPage}=await import('./motion-export.js');
          const animated=await animatedPage(await canvasRuntime(),window.fabric,s.canvas,asset);
          if(animated)zip.file(base+'.webp',animated);
        }
      }
      await download(await zip.generateAsync({type:'blob',mimeType:'application/zip'}),file+'.zip');
    }else if(kind==='save_pdf'){
      await script('/pdf.js');let pdf;
      for(const {canvas:c} of slides){
        const size=[c.width*.75,c.height*.75],orientation=c.width>c.height?'landscape':'portrait';
        if(!pdf)pdf=new jspdf.jsPDF({unit:'pt',format:size,orientation,compress:true});else pdf.addPage(size,orientation);
        pdf.addImage(await render(c),'PNG',0,0,...size);
      }
      if(allCredits)pdf.setProperties({subject:allCredits});
      await download(pdf.output('blob'),file+'.pdf');
    }else{
      const size=powerPointSize(slides);
      if(!size)throw Error(t("powerpoint_export_requires_all_pages_to_share_a"));
      const width=size.width/914400,height=size.height/914400;
      const installed=new Set((await deviceCanvasFonts({priorityOnly:true})).map(font=>font.family));
      const defaultLatin=['Segoe UI','Helvetica Neue','Arial'].find(font=>installed.has(font))||'Arial';
      const defaultHan=['PingFang SC','Microsoft YaHei','Noto Sans CJK SC'].find(font=>installed.has(font))||defaultLatin;
      await script('/powerpoint.js');const deck=new PptxGenJS();
      deck.defineLayout({name:'MUTY',width,height});deck.layout='MUTY';deck.title=p.name;
      for(const {canvas:c} of slides){
        const slide=deck.addSlide(),scale=width/c.width;
        if(credits(c))slide.addNotes(credits(c));
        slide.background={color:/^#[0-9a-f]{6}$/i.test(c.background)?c.background.slice(1):'FFFFFF'};
        let batch=[];
        const flush=async()=>{if(!batch.length)return;slide.addImage({data:await render({...c,background:'transparent',objects:batch}),x:0,y:0,w:width,h:height});batch=[];};
        for(const o of c.objects){
          if(o.visible===false)continue;
          const editable=['Text','IText','Textbox'].includes(o.type)&&!o.angle&&!o.shadow&&!o.styles?.length&&o.originX==='left'&&o.originY==='top'&&o.opacity===1&&/^#[0-9a-f]{6}$/i.test(o.fill);
          if(!editable){batch.push(o);continue;}
          await flush();slide.addText(o.text,{x:o.left*scale,y:o.top*scale,w:o.width*o.scaleX*scale,h:o.height*o.scaleY*scale,
            fontFace:o.fontFamily===systemCanvasFont||!o.fontFamily?(/\p{Script=Han}/u.test(o.text)?defaultHan:defaultLatin):o.fontFamily,fontSize:o.fontSize*o.scaleY*scale*72,bold:o.fontWeight==='bold'||Number(o.fontWeight)>=600,italic:o.fontStyle==='italic',underline:o.underline?{style:'sng'}:undefined,strike:o.linethrough||undefined,
            align:o.textAlign,margin:0,valign:'top',color:o.fill.slice(1),breakLine:false,paraSpaceAfter:0});
        }
        await flush();
      }
      await download(await deck.write({outputType:'blob'}),file+'.pptx');
    }
    return p;
  }
  async function upload(file,purpose,signal){
    const type=['image/png','image/jpeg','image/gif','image/webp'].includes(file.type)?file.type:'application/octet-stream';
    const {id,url}=await api('upload',{type,bytes:file.size,...(purpose?{purpose}:{})},signal);
    const response=await fetch(url,{method:'PUT',headers:{'Content-Type':type},body:file,signal});if(!response.ok)throw Error(t("account.upload_failed"));
    window.mutyMembership?.invalidate();
    return id;
  }
  async function attachmentHash(id){
    const refs=[{kind:'source',sourceId:id,imageIndex:0}];
    const urls=await api('assets',{refs});
    const response=await fetch(urls[id].url||urls[id],{signal:AbortSignal.timeout(15000)});
    if(!response.ok)throw Error('Attachment unavailable');
    return fileHash(await response.blob());
  }
  async function fileHash(file){
    const bytes=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
    return 'sha256:'+Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');
  }
  async function stageFiles(files,knownHashes=[]){
    const seen=new Set(knownHashes);
    const attachments=[];
    if(account)await account.workspace.require('upload');
    for(const {file} of files){
      const contentHash=await fileHash(file).catch(()=>undefined);
      if(contentHash&&seen.has(contentHash))continue;
      if(contentHash)seen.add(contentHash);
      const id=await upload(file);
      const image=/^image\/(png|jpeg|webp|gif)$/.test(file.type);
      const source={id,contentHash,title:file.name,mime:file.type||'application/octet-stream',content:/^text\//.test(file.type)?(await file.slice(0,56000).text()).slice(0,14000):'',images:image?[0]:[]};
      fileRefs.set(id,source);attachments.push({id,contentHash,path:id,label:file.name,directory:false});
    }
    return {attachments};
  }
  const templateImporter=templateFiles(studio,upload),voice=browserMode?dictation({browserService:true}):null;
  async function action(name,a={}){
    let settings;
    if(workflowStarts.has(name)){
      settings=await requireModel();
      if(settings?.id!=='codex-session'&&a.generateImage)throw Error(t("web_model_settings_support_text_layout_and_reference"));
      if(!settings)throw Object.assign(Error(t("set_up_an_ai_model_first")),{code:'AUTH_CANCELLED'});
      if(settings.id!=='codex-session'&&(name==='template_image_start'||a.referenceFiles?.length)){
        if(settings.vision===false)throw Error(t("this_model_does_not_accept_images_choose_a"));
      }
      if(settings.id!=='codex-session')a={...a,execution:'browser',executionModel:{provider:settings.id,model:settings.model}};
    }
    if(name==='init'&&initialState){
      const pending=initialState;
      initialState=null;
      return pending;
    }
    if(name==='save_guest_work'){
      const p=await account?.workspace.save(a.id);
      if(p&&!p.hasCover)scheduleWorkCover(p.id,p.coverVersion,p.draft?.slides[0]?.canvas);
      return p||studio('get',a);
    }
    if(name.startsWith('voice_')){
      if(!voice)throw Error(t("account.use_your_keyboard_s_dictation_on_this_browser"));
      return voice(name,a.voiceId);
    }
    if(name==='template_image_start'){
      const {files=a.file?[a.file]:[],ratio,label,onProgress}=a;
      if(!files.length||files.length>MAX_TEMPLATE_REFERENCE_IMAGES)throw Error(t("choose_up_to_count_images",{count:MAX_TEMPLATE_REFERENCE_IMAGES}));
      if(account)await account.workspace.require('upload');
      const sources=[];
      for(const file of files){
        const id=await upload(file);
        sources.push({id,title:file.name.slice(0,250),mime:file.type,images:[0],content:''});
        onProgress?.(sources.length,files.length);
      }
      const job=await studio(name,{sources,ratio,name:label,execution:a.execution,executionModel:a.executionModel});
      dispatch(job.id,job.id,settings);
      return job;
    }
    if(name==='template_image_status'){
      const result=await studio(name,a);
      const pages=result.pages??(result.page?[result.page]:[]);
      await Promise.all(pages.map(async page=>{
        for(const ref of imageRefs(page.canvas.objects))page.assets[JSON.stringify(ref)]??=await asset(ref);
      }));
      return {...result,pages,page:pages[0]};
    }
    if(name==='template_pptx_preview')return templateImporter.preview(a);
    if(name==='template_pptx_import')return templateImporter.commit(a);
    if(name==='template_import')return templateImporter.importPackage(a.package);
    if(name==='creation_save'){
      const previous=a.attachments?.some(id=>!fileRefs.has(id))?await studio('get',{id:a.id}):null;
      a={...a,attachments:(a.attachments||[]).map(id=>fileRefs.get(id)||previous?.creation?.attachments?.find(s=>s.id===id)?.source)};
    }
    if(name==='canvas_asset')return asset(a.assetRef);
    if(name==='canvas_cutout')return previewCutout(a.source);
    if(name==='canvas_erase'){
      const {previewErase}=await import('./image-eraser.js');
      return previewErase(a.source);
    }
    if(name==='canvas_motion_preview'){
      const {animatedPage}=await import('./motion-export.js');
      const blob=await animatedPage(await canvasRuntime(),window.fabric,a.canvas,asset);
      if(!blob)throw new Error(t("set_timing_for_at_least_one_element_first"));
      const url=await readData(blob);
      const dialog=document.createElement('dialog');
      dialog.className='cs-media-preview';
      const title=document.createElement('h2');title.textContent=t("preview_motion");
      const image=new Image();image.src=url;image.alt=t("preview_motion");
      await image.decode();
      const close=document.createElement('button');close.textContent=t("close");close.onclick=()=>dialog.close();
      dialog.onclose=()=>dialog.remove();
      dialog.append(title,image,close);document.body.append(dialog);dialog.showModal();
      return;
    }

    if(name==='preview'){
      const p=await studio('get',a),images=[];for(const s of p.draft?.slides||[])images.push({index:images.length,dataUrl:await render(s.canvas,360)});return {images};
    }
    if(['save','save_pdf','save_pptx'].includes(name))return exportProject(await studio('get',a),name);
    if(name==='template_list'){
      const result=await studio(name,a);
      for(const item of result.templates)for(const [i,v] of item.variants.entries())if(v.previewImage){
        thumbnails.set(item.id+'/'+v.id,v.previewImage);if(!i)thumbnails.set(item.id+'/',v.previewImage);
      }
      return result;
    }
    if(name==='template_thumbnail'){
      const previewImage=thumbnails.get(a.templateId+'/'+(a.variantId||''));
      if(previewImage)return {previewImage};
      const data=await studio(name,a);
      if(data.page?.canvas)for(const ref of imageRefs(data.page.canvas.objects))data.page.assets[JSON.stringify(ref)]??=await asset(ref);
      return data;
    }
    if(name==='background_upload'){
      const blob=new Blob([decodeBase64(a.data)],{type:'image/png'});
      const id=await upload(blob,a.imageEdit?'image-edit':undefined),img=await createImageBitmap(blob);
      try{return await studio('register_image',{id:a.id,revision:a.revision,asset:{id,name:a.name,width:img.width,height:img.height,...(a.imageEdit?{imageEdit:true}:{})}});}finally{img.close();}
    }
    if(name==='canvas_fonts'){
      const fonts=await deviceCanvasFonts({refresh:a.refresh,priorityOnly:a.priorityOnly});
      return {fonts,warning:''};
    }
    if(name==='import'||name==='add_sources'){
      const p=a.id?a:await studio('creation_new');
      const previous=a.paths.some(id=>!fileRefs.has(id))?await studio('get',{id:p.id}):null;
      return studio('add_sources',{id:p.id,revision:p.revision,sources:a.paths.map(id=>fileRefs.get(id)||previous?.creation?.attachments?.find(s=>s.id===id)?.source)});
    }
    if(name==='share_copy')return api('studio',{action:name,args:a},AbortSignal.timeout(120000));
    const result=await studio(name,a);
    if(result?.draft&&!result.hasCover&&['edit','template_create_work','canvas_change_ratio','canvas_reflow_copy','restore_design','undo_edit','redo_edit'].includes(name)){
      scheduleWorkCover(result.id,result.coverVersion,result.draft.slides[0]?.canvas);
    }
    if(['cancel','template_image_cancel','template_restyle_discard','template_ai_cancel'].includes(name))browserJobs.get(a.jobId)?.controller.abort();
    if(name==='personal_asset_insert')result.still=await asset({kind:'design',id:result.asset.id});
    if(['canvas_text_proposal','template_ai_start','template_restyle_start','canvas_reflow_start'].includes(name)){
      dispatch(a.id,result.jobId,settings);
      if(name==='canvas_text_proposal'){
        while(true){
          await new Promise(done=>setTimeout(done,2500));
          const proposal=await studio('text_proposal_status',{id:a.id,jobId:result.jobId});
          if(proposal.status==='completed')return {text:proposal.text};
          if(proposal.status!=='running')throw Error(proposal.error||t("account.request_cancelled"));
        }
      }
    }
    if(name==='template_restyle_status'&&result.state==='running'){
      const progress=browserJobs.get(a.jobId)?.progress;
      if(progress?.totalPages!==undefined){
        const {completedPages:completed,totalPages:total,phase}=progress;
        Object.assign(result,{completed,total,page:completed<total?progress.page:undefined,phase});
      }
    }
    if(name==='template_restyle_status'&&result.pages)for(const page of result.pages){
      for(const ref of imageRefs(page.canvas.objects))page.assets[JSON.stringify(ref)]??=await asset(ref);
    }
    if(['outline_generate','outline_revise','outline_render','regenerate_slide','canvas_generate'].includes(name))dispatch(result.id,result.job.id,settings);
    if(result?.job?.status==='running'){
      const progress=browserJobs.get(result.job.id)?.progress;
      if(progress)return {...result,job:{...result.job,progress}};
    }
    return result;
  }
  const css=document.createElement('link');css.rel='stylesheet';css.href=new URL('./studio.css',import.meta.url).href;
  await new Promise((resolve,reject)=>{css.onload=resolve;css.onerror=()=>reject(Error(t("account.could_not_load_the_workspace")));document.head.append(css);});
  document.querySelector('link[href="/workbench.css"]')?.remove();
  document.querySelector('#app').hidden=false;
  if(!document.querySelector('#toast')){
    const toast=document.createElement('div');
    toast.id='toast';toast.setAttribute('role','status');toast.setAttribute('aria-live','polite');
    document.body.append(toast);
  }
  window.mutyRemote={voiceInput:browserMode,outlinePreference,mediaEditor:true,defaultFont:systemCanvasFont,account,action,signOut,stageFiles,attachmentHash,handoff:resume,isJobActive:jobId=>browserJobs.has(jobId),sendToHost,hostDownload,ensureCanvas,deferProjects,loadWorkCovers,connection,openLink:connection?.openLink,browserMode,browserModels,showSettings};
  if(sendToHost)window.mutyStudioHost={entry};
  try { await import('./studio.js'); }
  catch (error) { css.remove(); throw error; }
  return css;
}
function imageRefs(nodes){return nodes.flatMap(o=>o.assetRef?[o.assetRef]:imageRefs(o.objects||[]));}
