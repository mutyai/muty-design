import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { normalizeCanvasDocument } from './canvas-document.js';

const color = z.string().regex(/^#[a-f0-9]{6}$/i);
const page = z.number().int().min(0).max(29);
const position = { left: z.number(), top: z.number() };
const id = z.string().min(1).max(100);
const properties = z.object({
  left: z.number().optional(), top: z.number().optional(), scaleX: z.number().optional(),
  scaleY: z.number().optional(), angle: z.number().optional(), opacity: z.number().optional(),
  visible: z.boolean().optional(), text: z.string().max(3000).optional(),
  fontSize: z.number().optional(), fill: color.optional(),
}).strict().refine(p => Object.keys(p).length > 0);
export const editSchema = z.array(z.discriminatedUnion('op', [
  z.object({ op: z.literal('set'), page, id, properties }).strict(),
  z.object({ op: z.literal('background'), page, color }).strict(),
  z.object({ op: z.literal('panel'), page, before: id, ...position, width: z.number().positive(),
    height: z.number().positive(), radius: z.number().min(0).max(500), fill: color }).strict(),
])).min(1).max(200);

function layers(objects, parent, locked) {
  return objects.flatMap(o => [{
    id:o.id, type:o.type, name:o.name, parent, locked:locked || o.locked, binding:o.binding,
    text:o.text, left:o.left, top:o.top, width:o.width, height:o.height, scaleX:o.scaleX,
    scaleY:o.scaleY, angle:o.angle, fill:o.fill, visible:o.visible, opacity:o.opacity,
  }, ...(o.objects ? layers(o.objects,o.id,locked || o.locked) : [])]);
}
export function listLayers(project, page) {
  const canvas = project.draft?.slides[page]?.canvas;
  if (!canvas) throw Error('select_an_existing_canvas_page');
  return { revision:project.revision, page, background:canvas.background, layers:layers(canvas.objects,null,false) };
}
function locate(objects, id, locked = false) {
  for (const object of objects) {
    if (object.id === id) return { object, locked:locked || object.locked };
    const child = object.objects && locate(object.objects,id,locked || object.locked);
    if (child) return child;
  }
}
export function applyLayerEdits(draft, input) {
  const edits = editSchema.parse(input), next = structuredClone(draft);
  for (const edit of edits) {
    const canvas = next?.slides[edit.page]?.canvas;
    if (!canvas) throw Error('select_an_existing_canvas_page');
    if (edit.op === 'background') canvas.background = edit.color;
    else if (edit.op === 'panel') {
      const index = canvas.objects.findIndex(o => o.id === edit.before);
      if (index < 0) throw Error('select_top_level_element_above_card');
      canvas.objects.splice(index,0,{ type:'Rect',id:randomUUID(),name:'canvas_card_background',
        left:edit.left,top:edit.top,width:edit.width,height:edit.height,
        fill:edit.fill,rx:edit.radius,ry:edit.radius });
    } else {
      const target = locate(canvas.objects,edit.id);
      if (!target || target.locked) throw Error('element_missing_or_locked');
      const props = edit.properties;
      if (('text' in props || 'fontSize' in props) && typeof target.object.text !== 'string')
        throw Error('select_a_text_element');
      if ('text' in props && props.text !== target.object.text) target.object.styles = [];
      Object.assign(target.object,props);
    }
  }
  for (const page of new Set(edits.map(e => e.page))) {
    next.slides[page].canvas = normalizeCanvasDocument(next.slides[page].canvas);
  }
  return next;
}
