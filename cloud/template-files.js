import {t} from './browser-i18n.js';
function nodes(objects) {
  return objects.flatMap(object => [object, ...nodes(object.objects || [])]);
}
async function checked(response) {
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw Error(detail.error || t("account.could_not_read_the_presentation"));
  }
  return response;
}
export function decodeBase64(value) {
  return Uint8Array.from(atob(value), c => c.charCodeAt(0));
}
async function assetImage(value) {
  const image = await createImageBitmap(new Blob([decodeBase64(value)]));
  try {
    for (const max of [1600, 1360, 1080, 900]) {
      const scale = Math.min(1, max / image.width, Math.round(max * 4 / 3) / image.height);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL();
      if (dataUrl.length < 4 * 1024 * 1024) return {dataUrl, width:canvas.width, height:canvas.height, x:canvas.width/image.width, y:canvas.height/image.height};
    }
    throw Error(t("account.compress_the_images_in_this_presentation_and_retry"));
  } finally { image.close(); }
}
export function templateFiles(studio, upload) {
  let pending;
  async function preview({name, data, onProgress}) {
    if (data.length > 16*1024*1024) throw Error(t("account.the_presentation_exceeds_12_mb"));
    const bytes = decodeBase64(data);
    const ticket = await studio('prepare_pptx', {bytes:bytes.length});
    let converted;
    try {
      onProgress?.('upload');
      await checked(await fetch(ticket.upload, {method:'PUT', headers:{'Content-Type':'application/octet-stream'}, body:bytes}));
      onProgress?.('convert');
      await checked(await fetch(new URL('./api/pptx', import.meta.url), {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({payload:ticket.payload, signature:ticket.signature})}));
      const response = await checked(await fetch(ticket.read));
      converted = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json();
    } finally { await studio('release_pptx', {id:ticket.id}); }
    onProgress?.('prepare');
    const images = {}, assets = {};
    for (const [id, value] of Object.entries(converted.assets)) {
      images[id] = await assetImage(value);
      assets[JSON.stringify({kind:'design',id})] = images[id];
    }
    const variants = converted.pages.map(({canvas,kind},index) => {
      const objects = nodes(canvas.objects);
      const texts = objects.filter(o => o.text?.trim() && !['Chart label', '\u56fe\u8868\u6807\u7b7e'].includes(o.name));
      const title = texts.sort((a,b) => b.fontSize-a.fontSize || a.top-b.top)[0];
      if (!title) throw Error(t("account.page_page_has_no_editable_title",{page:index+1}));
      title.binding = title.role = 'title';
      const body = texts.filter(o => o!==title).sort((a,b) => b.text.length-a.text.length)[0];
      if (body) body.binding = body.role = 'body';
      for (const o of objects.filter(o => o.pendingAsset)) {
        const image = images[o.pendingAsset];
        o.assetRef = {kind:'design',id:o.pendingAsset};
        o.width *= image.x; o.height *= image.y;
        o.cropX = (o.cropX||0)*image.x; o.cropY = (o.cropY||0)*image.y;
        o.scaleX /= image.x; o.scaleY /= image.y;
        delete o.pendingAsset;
      }
      const slots = objects.filter(o => o.binding || o.type==='Image').map(o => ({objectId:o.id,field:o.binding||'image',width:o.width,height:o.height}));
      return {id:'pptx-'+index,name:'Page '+(index+1),kind,canvas,slots};
    });
    pending = {id:ticket.id,template:{name:name.replace(/\.pptx$/i,''),variants},images,resolved:new Map()};
    return {importId:ticket.id,name:pending.template.name,report:converted.report,warnings:converted.warnings,
      pages:variants.map((v,i) => ({slideIndex:i,variantId:v.id,variantName:v.name,canvas:v.canvas,slots:v.slots,assets}))};
  }
  async function save(template, files, mappings, onProgress, resolved = new Map()) {
    const copy = structuredClone(template);
    const objects = copy.variants.flatMap(v => nodes(v.canvas.objects)).filter(o => files[o.assetRef?.id]);
    const keys = [...new Set(objects.map(o => o.assetRef.id))];
    const missing = keys.filter(key => !resolved.has(key));
    let completed = keys.length - missing.length;
    if (keys.length) onProgress?.('images', completed, keys.length);
    for (let index = 0; index < missing.length; index += 3) {
      const batch = await Promise.allSettled(missing.slice(index, index + 3).map(async key => {
        const item = files[key];
        const blob = new Blob([decodeBase64(typeof item==='string'?item:item.dataUrl.split(',')[1])], {type:'image/png'});
        resolved.set(key, await upload(blob));
        onProgress?.('images', ++completed, keys.length);
      }));
      const failure = batch.find(result => result.status === 'rejected');
      if (failure) throw failure.reason;
    }
    for (const o of objects) o.assetRef = {kind:'source',sourceId:resolved.get(o.assetRef.id),imageIndex:0};
    onProgress?.('save');
    return studio('template_import',{template:copy,slotMappings:mappings});
  }
  return {preview, async commit(a) {
    if (pending?.id !== a.importId) throw Error(t("account.reopen_the_presentation_preview"));
    const saved = await save({...pending.template,name:a.name||pending.template.name,tags:a.tags},pending.images,a.slotMappings,a.onProgress,pending.resolved);
    pending = null;
    return saved;
  }, importPackage(pkg) {
    if (pkg?.format!=='content-studio-template'||!Array.isArray(pkg.template?.variants)) throw Error(t("account.invalid_template_package"));
    return save(pkg.template,pkg.assets||{});
  }};
}
