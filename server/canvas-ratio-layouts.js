import { isDeepStrictEqual } from 'node:util';
import { canvasDimensions, canvasRatio, canReuseCanvasRatio, reflowCanvasLayout } from '../web/canvas-limits.js';

const canvases = draft => draft.slides.map(slide => slide.canvas);
const geometry = new Set(['left', 'top', 'width', 'height', 'scaleX', 'scaleY', 'fontSize', 'strokeWidth']);

function artwork(canvas) {
  return {
    ...canvas,
    height: undefined,
    background: canvas.background?.toLowerCase(),
    objects: canvas.objects.map(node => {
      const properties = Object.fromEntries(Object.entries(node).filter(([key]) => !geometry.has(key)));
      if (properties.styles) properties.styles = properties.styles.map(run => ({
        ...run, style: Object.fromEntries(Object.entries(run.style).filter(([key]) => key !== 'fontSize')),
      }));
      return properties;
    }),
  };
}

function editableContent(canvas) {
  const entries = [];
  function visit(nodes) {
    for (const node of nodes) {
      if (typeof node.text === 'string' || node.assetRef) entries.push([node.id,node.text,node.assetRef]);
      if (node.objects) visit(node.objects);
    }
  }
  visit(canvas.objects);
  return entries.sort(([a],[b]) => a.localeCompare(b));
}

function legacyAnchor(project) {
  let next = canvases(project.draft);
  let anchor = next;
  for (const { draft, label } of [...(project.draftHistory?.undo || [])].reverse()) {
    const previous = canvases(draft);
    if (previous.length !== next.length || previous.some(canvas => !canvas)) break;
    if (isDeepStrictEqual(previous, next)) continue;
    // Older workspaces persisted translated labels in their undo snapshots.
    if (['\u6309\u65b0\u6bd4\u4f8b\u91cd\u65b0\u6392\u7248', 'Reflow for this ratio'].includes(label) &&
      previous.every((canvas,i) => isDeepStrictEqual(editableContent(canvas),editableContent(next[i])))) {
      anchor = next = previous;
      continue;
    }
    if (!['\u7f16\u8f91\u81ea\u7531\u753b\u5e03', 'Edit Canvas'].includes(label) || canvasRatio(previous[0]) === canvasRatio(next[0])) break;
    if (previous.some((canvas, i) => !isDeepStrictEqual(artwork(canvas), artwork(next[i])))) break;
    anchor = next = previous;
  }
  return anchor;
}

function ratioState(project) {
  const current = canvases(project.draft);
  const ratio = canvasRatio(current[0]);
  const saved = project.ratioLayouts;
  if (saved && isDeepStrictEqual(saved.layouts[ratio], current)) return saved;
  const anchor = saved ? current : legacyAnchor(project);
  return { anchor, layouts: { [canvasRatio(anchor[0])]: anchor } };
}

export function draftForRatio(project, ratio) {
  const state = ratioState(project);
  const target = canvasDimensions(ratio);
  const layout = state.layouts[ratio] ?? state.anchor.map(canvas => reflowCanvasLayout(canvas, target));
  return { draft:withCanvases(project.draft, layout, true),
    needsReflow:!state.layouts[ratio] && !canReuseCanvasRatio(state.anchor[0],target) };
}

export function ratioReflowSource(project) {
  return withCanvases(project.draft, ratioState(project).anchor);
}

function withCanvases(draft, layout, manualDesign) {
  return { ...draft, slides: draft.slides.map((slide, i) => ({
    ...slide, canvas: layout[i], ...(manualDesign ? {manualDesign: true} : {}),
  })) };
}

export function saveRatioLayout(project, draft) {
  const state = ratioState(project);
  const layout = canvases(draft);
  project.ratioLayouts = {
    anchor: state.anchor,
    layouts: { ...state.layouts, [canvasRatio(layout[0])]: layout },
  };
}
