import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { canvasAsset, normalizeCanvasDocument } from './canvas-document.js';
import { localPython } from './local-extractor.js';
import { pluginRoot } from './paths.js';
import { canvasScripts, renderCanvasPages } from './render-canvas.js';
import { launchRenderBrowser } from './runtime-dependencies.js';

const execute = promisify(execFile);
const solid = color => typeof color === 'string' && /^#(?:[a-f\d]{3}|[a-f\d]{6})$/i.test(color);
const textTypes = new Set(['Text', 'Textbox', 'IText']);

function editable(object) {
  if (!object.width || !object.height || object.opacity !== 1 || object.shadow || object.skewX || object.skewY ||
      object.flipX || object.flipY || object.strokeWidth) return false;
  if (textTypes.has(object.type)) {
    return solid(object.fill) && !object.styles.length && !object.charSpacing && !object.linethrough &&
      object.textBackgroundColor === 'transparent' && object.scaleX === object.scaleY &&
      object.fontSize * object.scaleY <= 5400;
  }
  if (object.type === 'Image') return !object.filters?.length && !object.cornerRadius;
  if (object.type === 'Rect') return solid(object.fill) && !object.rx && !object.ry;
  return object.type === 'Circle' && solid(object.fill);
}

async function measureTextBoxes(boxes) {
  if (!boxes.length) return;
  const browser = await launchRenderBrowser();
  try {
    const page = await browser.newPage();
    await page.route('**/*', route => route.abort());
    await page.setContent('<!doctype html><meta charset="utf-8">');
    const [fabric] = await canvasScripts();
    await page.addScriptTag({ content: fabric });
    const texts = await page.evaluate(boxes => boxes.map(box => {
      const { width, fontFamily, fontSize, fontWeight, fontStyle, splitByGrapheme } = box;
      const options = { width, fontFamily, fontSize, fontWeight, fontStyle, splitByGrapheme };
      return box.text.split(/\r?\n/).map(line => {
        const textbox = new window.fabric.Textbox(line, options);
        const result = textbox.textLines.join('\v');
        textbox.dispose();
        return result;
      }).join('\n');
    }), boxes);
    for (const [index, box] of boxes.entries()) box.text = texts[index];
  } finally {
    await browser.close();
  }
}

export async function exportPowerPoint(project, size, directory, output) {
  const python = await localPython(['pptx']);
  const images = new Map();
  const renderJobs = [];
  const slides = [];
  const queueRender = (canvas, objects, background) => {
    const file = path.join(directory, `render-${renderJobs.length}.png`);
    renderJobs.push({ file, slide: { canvas: { ...canvas, objects, background } } });
    return { raster: file };
  };

  for (const slide of project.draft.slides) {
    const canvas = normalizeCanvasDocument(slide.canvas);
    const objects = canvas.objects.filter(object => object.visible && object.opacity > 0);
    const layers = [];
    for (const object of objects) {
      if (editable(object)) layers.push(object);
      else if (Array.isArray(layers.at(-1))) layers.at(-1).push(object);
      else layers.push([object]);
    }
    const background = solid(canvas.background) ? canvas.background : 'transparent';
    const outputSlide = { width: canvas.width, background, layers: [] };
    slides.push(outputSlide);
    // Avoid embedding many full-slide images for a page with heavily interleaved effects.
    if (layers.filter(Array.isArray).length > 4) {
      outputSlide.layers.push(queueRender(canvas, objects, canvas.background));
      continue;
    }
    if (canvas.background !== background) outputSlide.layers.push(queueRender(canvas, [], canvas.background));
    for (const layer of layers) {
      if (Array.isArray(layer)) outputSlide.layers.push(queueRender(canvas, layer, 'transparent'));
      else if (layer.type === 'Image') {
        const key = JSON.stringify(layer.assetRef);
        if (!images.has(key)) {
          const file = path.join(directory, `asset-${images.size}.png`);
          const asset = await canvasAsset(project, layer.assetRef);
          await fs.writeFile(file, Buffer.from(asset.dataUrl.split(',')[1], 'base64'));
          images.set(key, { file, width: asset.width, height: asset.height });
        }
        const asset = images.get(key);
        const fits = layer.cropX + layer.width <= asset.width + 0.01 && layer.cropY + layer.height <= asset.height + 0.01;
        outputSlide.layers.push(fits ? { ...layer, asset } : queueRender(canvas, [layer], 'transparent'));
      } else outputSlide.layers.push(layer);
    }
  }
  if (renderJobs.length) {
    await renderCanvasPages(project, renderJobs.map(job => job.slide), renderJobs.map(job => job.file));
  }
  await measureTextBoxes(slides.flatMap(slide => slide.layers.filter(layer => layer.type === 'Textbox')));
  const manifest = path.join(directory, 'slides.json');
  await fs.writeFile(manifest, JSON.stringify({ size, title: project.name, slides }));
  await execute(python, [path.join(pluginRoot, 'server', 'write-powerpoint.py'), manifest, output], { timeout: 120_000 });
}
