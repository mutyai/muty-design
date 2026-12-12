import { t } from './browser-i18n.js';

export async function previewErase(source) {
  const original = new Image();
  original.src = source;
  await original.decode();

  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 1500 / original.naturalWidth, 2000 / original.naturalHeight);
  canvas.width = Math.max(1, Math.round(original.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(original.naturalHeight * scale));
  canvas.className = 'cs-eraser-surface';
  canvas.setAttribute('aria-label', t("drag_to_erase_part_of_the_image"));
  const context = canvas.getContext('2d');
  const strokes = [];
  let active;

  function erase(from, to, diameter) {
    context.globalCompositeOperation = 'destination-out';
    context.lineWidth = diameter;
    context.lineCap = 'round';
    context.beginPath();
    context.moveTo(from.x, from.y);
    context.lineTo(to.x, to.y);
    context.stroke();
    context.beginPath();
    context.arc(to.x, to.y, diameter / 2, 0, 2 * Math.PI);
    context.fill();
  }

  function redraw() {
    context.globalCompositeOperation = 'source-over';
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(original, 0, 0, canvas.width, canvas.height);
    for (const { points, diameter } of strokes) {
      points.forEach((point, index) => erase(points[index - 1] ?? point, point, diameter));
    }
  }
  redraw();

  const dialog = document.createElement('dialog');
  dialog.className = 'cs-media-preview';
  const title = document.createElement('h2');
  title.textContent = t("eraser");
  const help = document.createElement('p');
  help.textContent = t("drag_over_the_original_image_to_erase_an");
  const brush = document.createElement('input');
  Object.assign(brush, { type: 'range', min: '4', max: '80', value: '24' });
  const label = document.createElement('label');
  label.append(t("brush_size"), brush);
  const button = value => Object.assign(document.createElement('button'), {
    type: 'button', textContent: t(value),
  });
  const undo = button('undo_stroke');
  const apply = button('apply_2');
  apply.className = 'primary';
  const cancel = button('cancel');
  const controls = document.createElement('div');
  controls.className = 'cs-eraser-controls';
  controls.append(label, undo);
  const footer = document.createElement('footer');
  footer.append(cancel, apply);
  dialog.append(title, help, canvas, controls, footer);

  function syncButtons() {
    apply.disabled = undo.disabled = !!active || !strokes.length;
  }
  function point(event, bounds) {
    return {
      x: (event.clientX - bounds.left) * canvas.width / bounds.width,
      y: (event.clientY - bounds.top) * canvas.height / bounds.height,
    };
  }
  canvas.onpointerdown = event => {
    if (active || event.button !== 0) return;
    const bounds = canvas.getBoundingClientRect();
    const first = point(event, bounds);
    active = { pointer: event.pointerId, diameter: brush.valueAsNumber * canvas.width / bounds.width, points: [first] };
    canvas.setPointerCapture(event.pointerId);
    erase(first, first, active.diameter);
    syncButtons();
  };
  canvas.onpointermove = event => {
    if (active?.pointer !== event.pointerId) return;
    const bounds = canvas.getBoundingClientRect();
    const samples = event.getCoalescedEvents?.();
    for (const sample of samples?.length ? samples : [event]) {
      const next = point(sample, bounds);
      erase(active.points.at(-1), next, active.diameter);
      active.points.push(next);
    }
  };
  canvas.onpointerup = event => {
    if (active?.pointer !== event.pointerId) return;
    canvas.onpointermove(event);
    strokes.push(active);
    active = null;
    syncButtons();
  };
  canvas.onlostpointercapture = () => {
    if (!active) return;
    active = null;
    redraw();
    syncButtons();
  };
  undo.onclick = () => {
    strokes.pop();
    redraw();
    syncButtons();
  };
  syncButtons();

  return new Promise(resolve => {
    let result = null;
    cancel.onclick = () => dialog.close();
    apply.onclick = () => {
      result = canvas.toDataURL('image/png');
      dialog.close();
    };
    dialog.onclose = () => {
      dialog.remove();
      resolve(result);
    };
    document.body.append(dialog);
    dialog.showModal();
  });
}
