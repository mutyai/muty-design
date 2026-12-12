import { t } from './browser-i18n.js';

const modelRoot = new URL('./cutout/', import.meta.url);
let segmenterPromise;
function segmenter() {
  return segmenterPromise ??= (async () => {
    const { FilesetResolver, InteractiveSegmenter } = await import(new URL('vision.mjs', modelRoot));
    const files = await FilesetResolver.forVisionTasks(modelRoot.href.replace(/\/$/, ''));
    return InteractiveSegmenter.createFromOptions(files, {
      baseOptions: { modelAssetPath: new URL('magic-touch.tflite', modelRoot).href },
      outputConfidenceMasks: true,
    });
  })().catch(error => { segmenterPromise = null; throw error; });
}

function surface(width, height) {
  return Object.assign(document.createElement('canvas'), { width, height });
}

export async function cutoutImage(image, point) {
  const engine = await segmenter();
  const ratio = Math.min(1, 1500 / image.naturalWidth, 2000 / image.naturalHeight);
  const output = surface(Math.max(1, Math.round(image.naturalWidth * ratio)), Math.max(1, Math.round(image.naturalHeight * ratio)));
  const ctx = output.getContext('2d');
  ctx.drawImage(image, 0, 0, output.width, output.height);
  engine.segment(output, { keypoint: point }, ({ confidenceMasks }) => {
    const subject = confidenceMasks?.at(-1);
    if (!subject) throw new Error('Missing foreground mask');
    const mask = surface(subject.width, subject.height);
    const maskContext = mask.getContext('2d');
    const alpha = maskContext.createImageData(mask.width, mask.height);
    const values = subject.getAsFloat32Array();
    for (let i = 0; i < values.length; i++) alpha.data[i * 4 + 3] = Math.min(255, Math.max(0, (values[i] - .12) * 335));
    maskContext.putImageData(alpha, 0, 0);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(mask, 0, 0, output.width, output.height);
  });
  return output.toDataURL('image/png');
}

export async function previewCutout(source) {
  const original = new Image();
  original.src = source;
  await original.decode();
  const dialog = document.createElement('dialog');
  dialog.className = 'cs-media-preview';
  const title = document.createElement('h2');
  title.textContent = t("ai_background_removal");
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  status.textContent = t("click_the_subject_you_want_to_keep");
  const image = document.createElement('img');
  image.src = source;
  image.alt = t("image_preview");
  const pick = document.createElement('button');
  pick.className = 'cs-cutout-image';
  pick.type = 'button';
  pick.setAttribute('aria-label', t("select_the_subject_to_keep"));
  pick.append(image);
  const footer = document.createElement('footer');
  const button = label => Object.assign(document.createElement('button'), {type:'button',textContent:t(label)});
  const retry = button('choose_again'), cancel = button('cancel'), apply = button('apply_2');
  apply.className = 'primary';
  retry.hidden = true;
  apply.disabled = true;
  footer.append(retry, cancel, apply);
  dialog.append(title, status, pick, footer);
  document.body.append(dialog);

  return new Promise(resolve => {
    let result, pending = false;
    const reset = () => {
      image.src = source;
      retry.hidden = true;
      apply.disabled = true;
      result = null;
      status.textContent = t("click_the_subject_you_want_to_keep");
    };
    retry.onclick = reset;
    cancel.onclick = () => dialog.close();
    apply.onclick = () => dialog.close('apply');
    pick.onclick = async event => {
      if (pending || result) return;
      const bounds = image.getBoundingClientRect();
      const clamp = n => Math.min(.999, Math.max(.001, n));
      const point = event.detail ? { x: clamp((event.clientX - bounds.left) / bounds.width), y: clamp((event.clientY - bounds.top) / bounds.height) } : {x:.5,y:.5};
      pending = true;
      status.textContent = t("detecting_the_subject_on_this_device");
      try {
        // Allow the status text to paint before synchronous inference.
        await new Promise(resolve => setTimeout(resolve, 40));
        if (!dialog.open) return;
        result = await cutoutImage(original, point);
        if (!dialog.open) return;
        image.src = result;
        status.textContent = t("background_removed_apply_the_result_or_select_the");
        retry.hidden = false;
        apply.disabled = false;
      } catch (error) {
        console.warn('Muty Design cutout', error);
        status.textContent = t("background_removal_failed_try_again_or_open_the");
      } finally { pending = false; }
    };
    dialog.onclose = () => {
      dialog.remove();
      resolve(dialog.returnValue === 'apply' ? result : null);
    };
    dialog.showModal();
  });
}
