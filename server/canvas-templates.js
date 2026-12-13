import templateCopy from '../web/locales/templates/canvas-templates.zh-CN.json' with {type:'json'};
import { randomUUID } from 'node:crypto';
import { normalizeCanvasDocument } from './canvas-document.js';
import { canvasPresetCatalog, createPresetDocument } from './canvas-presets.js';
import {canvasCollectionCatalog,createCollectionDocument} from './canvas-collections.js';
import {suiteDocument} from './design-suites.js';
// The catalogue contains only templates offered for new designs. Older documents remain readable.
export const canvasTemplates = [
  { id: 'magazine', version: 1, ...templateCopy.magazine,color:'#c06b4b' },
  ...canvasPresetCatalog,
  ...canvasCollectionCatalog,
];
const node = (type, extra) => ({ type, id: randomUUID(), originX: 'left', originY: 'top', ...extra });
const text = (value, left, top, width, size, fill, extra = {}) => node('Textbox', { text: value, left, top, width, height: size * 1.3, fontSize: size, fontFamily: 'PingFang SC', fill, lineHeight: 1.25, splitByGrapheme: true, ...extra });
function fit(size, value, width, maxHeight, lineHeight = 1.25) {
  const units = (s) => [...s].reduce((n,c) => n + (/^[\x00-\x7F]$/.test(c) ? .6 : 1), 0);
  while (size > 18 && value.split('\n').reduce((lines,p) => lines + Math.max(1, Math.ceil(units(p) * size / width)), 0) * size * lineHeight > maxHeight) size -= 2;
  return size;
}
const rect = (left, top, width, height, fill, extra = {}) => node('Rect', { left, top, width, height, fill, ...extra });
export function imageNode(assetRef, width, height, { background = false } = {}) {
  const scale = background ? Math.max(1080 / width, 1440 / height) : Math.min(700 / width, 700 / height, 1);
  return node('Image', { name: background ? 'Background image' : 'Artwork', role: background ? 'background' : 'decoration', locked: background, assetRef, width, height, left: (1080 - width * scale) / 2, top: (1440 - height * scale) / 2, scaleX: scale, scaleY: scale, fill: 'transparent' });
}
export function templateDocument(templateId = 'magazine', content = {}, image = null) {
  const suite=suiteDocument(templateId,content,image);if(suite)return suite;
  if (templateId === 'magazine') return content.variant==='closing'?magazineClosing(content):magazineDocument(content, image);
  const collection=createCollectionDocument(templateId,content,image);if(collection)return collection;
  const preset=createPresetDocument(templateId,content,image);if(preset)return preset;
  const title = content.title || templateCopy.labels.legacyTitle, body = content.body || templateCopy.labels.legacyBody, kicker = content.kicker || 'HOME · MEMORY';
  let objects, background;
  if (templateId === 'notes') {
    background = '#f8f3e5'; objects = [];
    for (let y = 42; y < 1440; y += 48) objects.push(node('Line', { name: 'Paper rule', x1: 0, y1: 0, x2: 1080, y2: 0, left: 0, top: y, width: 1080, height: 0, stroke: '#d9dfd5', strokeWidth: 1 }));
    objects.push(rect(64, 160, 950, 270, '#f2df81', { name: 'Title note', angle: -2, rx: 10, ry: 10 }),
      text(kicker, 76, 70, 850, 24, '#64735a'), text(title, 100, 198, 850, fit(88, title, 850, 210), '#253c2b', { role: 'title', fontFamily: 'STKaiti', fontWeight: 'bold' }),
      rect(80, 500, 920, 650, '#ffffff', { name: 'Content paper', rx: 12, ry: 12, shadow: { color: '#273b2422', blur: 20, offsetX: 0, offsetY: 10 } }),
      text(body, 120, 560, 830, fit(40, body, 830, 540, 1.65), '#344838', { role: 'body', lineHeight: 1.65 }), text(templateCopy.labels.legacyNote, 100, 1270, 800, 28, '#6b795d'));
  } else if (templateId === 'poster') {
    background = '#f2ff55'; objects = [rect(0, 0, 1080, 150, '#252525', { name: 'Header panel' }), text(kicker, 70, 52, 940, 30, '#f2ff55'),
      node('Circle', { name: 'Decorative circle', left: 700, top: 220, radius: 250, width: 500, height: 500, fill: '#ff6e53' }),
      text(title, 65, 250, 920, fit(132, title, 920, 460), '#252525', { role: 'title', fontWeight: 'bold', angle: -4 }),
      rect(60, 800, 960, 510, '#252525', { name: 'Body panel', rx: 25, ry: 25 }), text(body, 110, 855, 850, fit(43, body, 850, 410, 1.55), '#ffffff', { role: 'body', lineHeight: 1.55 })];
  } else {
    templateId = 'photo'; background = '#354441'; objects = [];
    if (image) objects.push(imageNode(image.assetRef, image.width, image.height, { background: true }));
    objects.push(rect(0, 0, 1080, 1440, '#10221b', { name: 'Photo overlay', opacity: .3, role: 'background', locked: true }),
      text(kicker, 65, 65, 900, 28, '#ffffff'), text(title, 115, 330, 850, fit(148, title, 850, 650, 1.08), '#ffffff', { name: 'Headline', role: 'title', fontFamily: 'STKaiti', fontWeight: 'bold', angle: -5, lineHeight: 1.08 }),
      node('Path', { name: 'Hand-drawn arc', left: 110, top: 750, width: 820, height: 90, path: [['M', 0, 45], ['Q', 280, 100, 800, 0]], fill: 'transparent', stroke: '#ffe58b', strokeWidth: 9, strokeUniform: true }),
      rect(62, 1150, 955, 180, '#101e19', { name: 'Text panel', opacity: .65, rx: 8, ry: 8 }), text(body, 94, 1178, 885, fit(35, body, 885, 140, 1.4), '#ffeaa0', { role: 'body', lineHeight: 1.4 }));
  }
  if (image && templateId !== 'photo') objects.unshift({ ...imageNode(image.assetRef, image.width, image.height, { background: true }), opacity: templateId === 'notes' ? .22 : .35 });
  return normalizeCanvasDocument({ version: 1, width: 1080, height: 1440, background, objects, templateId, backgroundPrompt: '' });
}
export function enableCanvasSlide(slide, templateId = 'magazine', image = null, context = {}) {
  return { ...slide, canvas: templateDocument(templateId, { ...context, kind: slide.kind, title: slide.title, body: slide.body, note: slide.note, kicker: templateId === 'magazine' ? templateCopy.labels.fieldnotesKicker : slide.kind === 'cover' ? 'IDEAS · COLLECTION' : 'READ · THINK · SHARE' }, image) };
}

function measure(value, width, size, lineHeight, maxHeight) {
  const units = (s) => [...s].reduce((n, c) => n + (/^[\x00-\x7F]$/.test(c) ? .56 : 1), 0);
  const lines = () => String(value).split('\n').reduce((n, p) => n + Math.max(1, Math.ceil(units(p) * size / width)), 0);
  const height = () => size * 1.13 * (1 + (lines() - 1) * lineHeight);
  while (size > 22 && height() > maxHeight) size--;
  return { size, height: height() };
}
function magazineDocument(content, image) {
  const cover = !content.kind || content.kind === 'cover';
  const paper = content.backgroundColor || '#faf5ec', ink = '#302d29', accent = '#b85234', muted = '#776b61';
  const title = String(content.title || 'New design'), body = String(content.body ?? ''), note = String(content.note ?? '');
  const titleFit = measure(title, 904, cover ? 86 : 65, 1.28, cover ? 340 : 260);
  const illustration = image && !content.backgroundImage;
  const bodyY = 210 + titleFit.height + 48, imageHeight = illustration ? Math.min(260, Math.max(160, (1188 - bodyY) * .32)) : 0;
  const bodyBottom = illustration ? 1188 - imageHeight - 26 : 1188;
  const bodyFit = measure(body, 904, cover ? 43 : 39, 1.65, bodyBottom - bodyY);
  const boundText = (value, binding, x, y, width, size, fill, extra = {}) => text(value, x, y, width, size, fill, { binding, ...extra });
  const objects = [rect(40, 40, 1000, 1360, paper, { name: 'Reading background', opacity: .88, role: 'background', locked: true }),
    rect(88, 70, 904, 7, ink, { name: 'Header rule' }),
    boundText(content.kicker || templateCopy.labels.fieldnotesKicker, 'kicker', 88, 94, 730, 25, accent, { name: 'Section title', fontWeight: 600 }),
    boundText(`${String((content.index || 0) + 1).padStart(2, '0')} / ${String(content.count || 1).padStart(2, '0')}`, 'pageNumber', 850, 97, 142, 25, muted, { name: 'Page number', textAlign: 'right' }),
    boundText(title, 'title', 88, 210, 904, titleFit.size, ink, { name: 'Page title', role: 'title', fontFamily: 'Songti SC', fontWeight: 'bold', lineHeight: 1.28 }),
    rect(88, bodyY - 22, 100, 5, accent, { name: 'Headline accent rule' }),
    boundText(body, 'body', 88, bodyY, 904, bodyFit.size, ink, { name: 'Page body', role: 'body', lineHeight: 1.65 }),
    boundText(note, 'note', 88, 1224, 904, measure(note, 904, 26, 1.35, 96).size, muted, { name: 'Page note', lineHeight: 1.35 }),
    rect(88, 1332, 904, 1, accent, { name: 'Footer rule', opacity: .35 }),
    boundText(String(content.footer || '').slice(0, 25), 'footer', 88, 1352, 904, 24, muted, { name: 'Project byline' }),
  ];
  if (image) {
    if (content.backgroundImage) objects.unshift(imageNode(image.assetRef, image.width, image.height, { background: true }));
    else {
      const scale = Math.min(880 / image.width, (imageHeight - 24) / image.height);
      objects.push(node('Image', { name: 'Source artwork', assetRef: image.assetRef, role: 'decoration', width: image.width, height: image.height,
        scaleX: scale, scaleY: scale, left: 88 + (904 - image.width * scale) / 2, top: 1188 - imageHeight + (imageHeight - image.height * scale) / 2 }));
    }
  }
  return normalizeCanvasDocument({ version: 1, width: 1080, height: 1440, background: paper, templateId: 'magazine', templateVersion:1, objects });
}

function magazineClosing(content) {
  const doc=magazineDocument({...content,kind:'content'},null);
  const objects=doc.objects;
  objects.find(o=>o.binding==='kicker').text=templateCopy.labels.fieldnotesClosing;
  objects.find(o=>o.name==='Headline accent rule').visible=false;
  const title=objects.find(o=>o.binding==='title'),body=objects.find(o=>o.binding==='body');
  Object.assign(title,{top:430,fontSize:86,height:320});Object.assign(body,{top:850,fontSize:39,height:330});
  objects.splice(2,0,text('“',78,185,500,250,'#b85234',{name:'Opening quotation mark',fontFamily:'Georgia'}));
  return normalizeCanvasDocument(doc);
}

export function masterCanvas(entry,v,index){
  return v.canvas||templateDocument(entry.id,{kind:v.kind,variant:v.id,title:'Title',body:'Body',index,count:entry.variants.length});
}
