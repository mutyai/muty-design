import {CANVAS_RATIOS,canvasDimensions,matchesCanvasRatio} from '../web/canvas-limits.js';
import {defaultCanvasFonts,isCanvasFont} from './system-fonts.js';
import {systemCanvasFont} from '../web/canvas-fonts.js';
import { z } from 'zod';
import fs from 'node:fs/promises';
import sharp from 'sharp';
import { animationPath, backgroundPath } from './design.js';

export const canvasSize = canvasDimensions();
export const canvasFonts = defaultCanvasFonts;
const types = new Set(['Textbox', 'IText', 'Text', 'Rect', 'Circle', 'Line', 'Path', 'Image', 'Group']);
const color = (value, fallback = '#202925') => {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value !== 'string' || !/^(#[0-9a-f]{3,8}|transparent|rgba?\([\d., %]+\))$/i.test(value)) throw new Error('画布颜色格式无效');
  return value;
};
function num(value, fallback, min, max) {
  if (value === undefined) return fallback;
  if (!Number.isFinite(value) || value < min || value > max) throw new Error('画布元素的尺寸或位置超出范围');
  return value;
}
function label(value, max) { return String(value ?? '').slice(0, max); }
function paint(value, fallback) {
  if (!value || typeof value !== 'object') return color(value, fallback);
  if (!['linear', 'radial'].includes(value.type) || value.gradientUnits !== 'percentage' || !Array.isArray(value.colorStops) || value.colorStops.length < 2 || value.colorStops.length > 8) throw new Error('渐变格式无效');
  const coords = {};
  for (const key of value.type === 'radial' ? ['x1','y1','x2','y2','r1','r2'] : ['x1','y1','x2','y2']) coords[key] = num(value.coords?.[key], 0, 0, 1);
  return { type: value.type, gradientUnits: 'percentage', coords, colorStops: value.colorStops.map((s) => {
    if (!s || !Number.isFinite(s.offset)) throw new Error('渐变色标无效');
    return { offset: num(s.offset, 0, 0, 1), color: color(s.color), ...(s.opacity === undefined ? {} : {opacity:num(s.opacity,1,0,1)}) };
  }) };
}
function textStyles(styles, text) {
  if (styles === undefined) return [];
  if (!Array.isArray(styles) || styles.length > 3000) throw new Error('文字局部样式格式无效');
  const allowed = new Set(['fill','fontSize','fontFamily','fontWeight','fontStyle','underline','linethrough','textBackgroundColor']);
  let previous = 0;
  // Fabric's range offsets count graphemes but omit newlines. The UTF-16 length is a safe upper bound.
  return styles.map((range) => {
    if (!Number.isInteger(range.start) || !Number.isInteger(range.end) || range.start < previous || range.end <= range.start || range.end > text.replace(/\r?\n/g,'').length || !range.style || typeof range.style !== 'object') throw new Error('文字样式范围无效');
    previous = range.end;
    const style = {};
    for (const [key,value] of Object.entries(range.style)) {
      if (!allowed.has(key)) throw new Error('不支持的局部文字样式');
      if (key === 'fill' || key === 'textBackgroundColor') style[key] = color(value);
      else if (key === 'fontSize') style[key] = num(value,48,8,500);
      else if (key === 'fontFamily') { if (!isCanvasFont(value)) throw new Error('字体不可用'); style[key] = value; }
      else if (key === 'fontWeight') { if (!['bold','normal',400,500,600,700,800,900].includes(value)) throw new Error('字重无效'); style[key] = value; }
      else if (key === 'fontStyle') { if (!['normal','italic'].includes(value)) throw new Error('字形无效'); style[key] = value; }
      else { if (typeof value !== 'boolean') throw new Error('文字样式无效'); style[key] = value; }
    }
    return {start:range.start,end:range.end,style};
  });
}
function imageFilters(filters) {
  if (!Array.isArray(filters) || filters.length > 5) throw new Error('图片滤镜无效');
  const seen = new Set();
  return filters.map((f) => {
    if (!f || seen.has(f.type)) throw new Error('图片滤镜重复或无效');
    seen.add(f.type);
    if (['Brightness','Contrast','Saturation'].includes(f.type)) {
      const key = f.type.toLowerCase(); return {type:f.type,[key]:num(f[key],0,-1,1)};
    }
    if (f.type === 'Grayscale') return {type:'Grayscale',mode:'average'};
    if (f.type === 'Sepia') return {type:'Sepia'};
    throw new Error('不支持的图片滤镜');
  });
}
export function normalizeCanvasDocument(input) {
  if (!input || input.version !== 1 || !Object.keys(CANVAS_RATIOS).some(ratio=>matchesCanvasRatio(input,ratio)) || !Array.isArray(input.objects)) throw new Error('画布文档格式无效');
  let count = 0; const ids = new Set();
  function object(raw, depth = 0) {
    if (++count > 120 || depth > 4) throw new Error('每页最多 120 个元素，编组最多 4 层');
    if (!raw || !types.has(raw.type)) throw new Error('不支持的画布元素');
    if (raw.src || raw.clipPath || (raw.type !== 'Image' && raw.filters?.length) || raw.globalCompositeOperation && raw.globalCompositeOperation !== 'source-over') throw new Error('画布不能包含外部图片地址或未支持的效果');
    const id = label(raw.id, 100);
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id) || ids.has(id)) throw new Error('画布元素标识缺失或重复');
    ids.add(id);
    const result = {
      type: raw.type, id, name: label(raw.name || raw.text || raw.type, 80),
      role: ['background', 'title', 'body', 'decoration'].includes(raw.role) ? raw.role : 'decoration',
      locked: !!raw.locked,
      ...(raw.layoutLocked && ['Textbox','Text','IText'].includes(raw.type) ? {layoutLocked:true} : {}),
      ...( ['title','body','note','footer','pageNumber','kicker'].includes(raw.binding) ? { binding: raw.binding } : {} ),
      ...(raw.bindingJoin==='concat'?{bindingJoin:'concat'}:{}),
      originX: ['left', 'center', 'right'].includes(raw.originX) ? raw.originX : 'left',
      originY: ['top', 'center', 'bottom'].includes(raw.originY) ? raw.originY : 'top',
      left: num(raw.left, 0, -10000, 10000), top: num(raw.top, 0, -10000, 10000),
      width: num(raw.width, 100, 0, 10000), height: num(raw.height, 100, 0, 10000),
      scaleX: num(raw.scaleX, 1, .01, 20), scaleY: num(raw.scaleY, 1, .01, 20),
      angle: num(raw.angle, 0, -3600, 3600), skewX: num(raw.skewX, 0, -85, 85), skewY: num(raw.skewY, 0, -85, 85), flipX: !!raw.flipX, flipY: !!raw.flipY,
      opacity: num(raw.opacity, 1, 0, 1), visible: raw.visible !== false,
      fill: paint(raw.fill, raw.type === 'Image' ? 'transparent' : '#202925'),
      stroke: color(raw.stroke, null), strokeWidth: num(raw.strokeWidth, 0, 0, 100),
      strokeUniform: !!raw.strokeUniform,
    };
    if(Number.isInteger(raw.motionStartMs)&&Number.isInteger(raw.motionEndMs)&&
        raw.motionStartMs>=0&&raw.motionEndMs>raw.motionStartMs&&raw.motionEndMs<=10000){
      result.motionStartMs=raw.motionStartMs;
      result.motionEndMs=raw.motionEndMs;
    }
    if (raw.paintFirst === 'stroke') result.paintFirst = 'stroke';
    if (raw.strokeDashArray != null) {
      if (!Array.isArray(raw.strokeDashArray) || raw.strokeDashArray.length > 8) throw new Error('边框线型无效');
      result.strokeDashArray = raw.strokeDashArray.map((n) => num(n,0,0,200));
    }
    if (raw.shadow) result.shadow = { color: color(raw.shadow.color, '#00000033'), blur: num(raw.shadow.blur, 0, 0, 100), offsetX: num(raw.shadow.offsetX, 0, -200, 200), offsetY: num(raw.shadow.offsetY, 0, -200, 200), affectStroke: !!raw.shadow.affectStroke, nonScaling: !!raw.shadow.nonScaling };
    if (['Textbox', 'IText', 'Text'].includes(raw.type)) {
      if (typeof raw.text !== 'string' || raw.text.length > 3000) throw new Error('每个文字框最多 3000 字');
      Object.assign(result, { text: raw.text, fontFamily: isCanvasFont(raw.fontFamily) ? raw.fontFamily : systemCanvasFont,
        fontSize: num(raw.fontSize, 48, 8, 500), fontWeight: ['bold', 'normal', 400, 500, 600, 700, 800, 900].includes(raw.fontWeight) ? raw.fontWeight : 'normal',
        fontStyle: raw.fontStyle === 'italic' ? 'italic' : 'normal', textAlign: ['left', 'center', 'right', 'justify'].includes(raw.textAlign) ? raw.textAlign : 'left',
        lineHeight: num(raw.lineHeight, 1.2, .5, 4), charSpacing: num(raw.charSpacing, 0, -200, 1500),
        underline: !!raw.underline, linethrough: !!raw.linethrough, splitByGrapheme: raw.splitByGrapheme !== false,
        textBackgroundColor: color(raw.textBackgroundColor, 'transparent'), styles: textStyles(raw.styles,raw.text),
      });
    }
    if (raw.type === 'Rect') Object.assign(result, { rx: num(raw.rx, 0, 0, 1000), ry: num(raw.ry, 0, 0, 1000) });
    if (raw.type === 'Circle') result.radius = num(raw.radius, 50, 0, 5000);
    if (raw.type === 'Line') for (const key of ['x1','y1','x2','y2']) result[key] = num(raw[key], 0, -10000, 10000);
    if (raw.type === 'Path') {
      if (!Array.isArray(raw.path) || raw.path.length > 500 || raw.path.some((part) => !Array.isArray(part) || !/^[MLCQZHVSTAmlcqzhvsta]$/.test(part[0]) || part.length > 8 || part.slice(1).some((n) => !Number.isFinite(n) || Math.abs(n) > 10000))) throw new Error('图形路径无效');
      result.path = raw.path;
    }
    if (raw.type === 'Image') {
      const ref = raw.assetRef;
      if (ref?.kind === 'design' && /^[a-f0-9]{64}$/.test(ref.id)) result.assetRef = { kind: 'design', id: ref.id };
      else if (ref?.kind === 'source' && typeof ref.sourceId === 'string') result.assetRef = { kind: 'source', sourceId: label(ref.sourceId, 150), imageIndex: num(ref.imageIndex, 0, 0, 1000) };
      else throw new Error('图片元素必须引用项目内素材');
      Object.assign(result, { cropX: num(raw.cropX, 0, 0, 10000), cropY: num(raw.cropY, 0, 0, 10000) });
      if (raw.filters?.length) result.filters = imageFilters(raw.filters);
      if (raw.cornerRadius !== undefined) result.cornerRadius = num(raw.cornerRadius,0,0,1000);
    }
    if (raw.type === 'Group') {
      if (!Array.isArray(raw.objects) || !raw.objects.length) throw new Error('编组不能为空');
      result.objects = raw.objects.map((item) => object(item, depth + 1));
      result.layoutManager = { type: 'layoutManager', strategy: 'fixed' };
    }
    return result;
  }
  return { version: 1, width: input.width, height: input.height, background: color(input.background, '#f8f5ed'), objects: input.objects.map((item) => object(item)),
    templateId: label(input.templateId, 80), ...(input.layoutId ? {layoutId:label(input.layoutId,80)} : {}), ...(input.templateVersion === undefined ? {} : {templateVersion:num(input.templateVersion,1,1,1000)}), designPrompt: label(input.designPrompt, 2000), backgroundPrompt: label(input.backgroundPrompt, 2000) };
}
export const canvasDocumentSchema = z.unknown().transform((value, ctx) => {
  try { return normalizeCanvasDocument(value); } catch (error) { ctx.addIssue({ code: 'custom', message: error.message }); return z.NEVER; }
});
export function canvasObjects(doc) {
  return doc.objects.flatMap((object) => [object, ...(object.objects ? canvasObjects({ objects: object.objects }) : [])]);
}
export function canvasAssetFile(project, ref) {
  if (!ref || typeof ref !== 'object') return null;
  if (ref.kind === 'design' && project.designAssets?.some((item) => item.id === ref.id)) return backgroundPath(project.id, ref.id);
  if (ref.kind === 'source') return project.sources.find((item) => item.id === ref.sourceId)?.images[ref.imageIndex || 0];
  return null;
}
export async function canvasAsset(project, ref) {
  const filename = canvasAssetFile(project, ref);
  if (!filename) throw new Error('画布图片素材不存在');
  // Design assets have already been decoded, oriented and normalized on import.
  // Serving them must not repeatedly transcode the same PNG during each render.
  if(ref.kind==='design'){
    const data=await fs.readFile(filename),meta=await sharp(data,{limitInputPixels:40_000_000}).metadata();
    if(meta.format==='png'&&!meta.orientation&&meta.width<=1600&&meta.height<=2134){
      const motion=project.designAssets.find(item=>item.id===ref.id)?.animated
        ? await fs.readFile(animationPath(project.id,ref.id)) : null;
      return {dataUrl:`data:image/png;base64,${data.toString('base64')}`,width:meta.width,height:meta.height,
        ...(motion?{animationUrl:`data:image/webp;base64,${motion.toString('base64')}`}:{})};
    }
  }
  const png = await sharp(filename, { limitInputPixels: 40_000_000 }).rotate().resize(1600, 2134, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
  const { width, height } = await sharp(png).metadata();
  return { dataUrl: `data:image/png;base64,${png.toString('base64')}`, width, height };
}
export async function validateCanvasAssets(project, draft) {
  const checked = new Set();
  for (const slide of draft.slides) if (slide.canvas) {
    for (const object of canvasObjects(slide.canvas).filter((item) => item.type === 'Image')) {
      const filename = canvasAssetFile(project, object.assetRef);
      if (!filename) throw new Error('画布图片素材不存在');
      if (checked.has(filename)) continue;
      await fs.access(filename).catch(() => { throw new Error('画布图片文件已丢失，请重新上传'); });
      checked.add(filename);
    }
  }
}
export function canvasVisual(doc) {
  const clean = (object) => Object.fromEntries(Object.entries(object).filter(([key]) => !['id','name','locked','layoutLocked','role','binding','bindingJoin'].includes(key)).map(([key,value]) => [key, key === 'objects' ? value.map(clean) : value]));
  return { width: doc.width, height: doc.height, background: doc.background, objects: doc.objects.map(clean) };
}
