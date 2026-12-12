import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

process.env.CONTENT_STUDIO_HOME = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-design-'));
const { action } = await import('../server/service.js');
const { createProject, loadProject, projectDir } = await import('../server/store.js');
const { draftSchema } = await import('../server/generation.js');
const { publicationContentHash } = await import('../server/publication-version.js');
const { renderSlide } = await import('../server/render.js');
const { backgroundPath } = await import('../server/design.js');
after(() => fs.rm(process.env.CONTENT_STUDIO_HOME, { recursive: true, force: true }));
const draft = {
  title: 'Explain the idea clearly', alternatives: [], body: 'Organize reading notes in your own words.', tags: ['Reading notes'],
  slides: [
    { kind: 'cover', title: 'Give the story\nits own style', body: 'Choose a visual direction\nand set a reading rhythm', note: 'One topic, multiple approaches.', sourceIds: [], imageSourceId: null },
    { kind: 'content', title: 'A new way to read the same passage', body: 'Read the headline before the detail.\n\nUse a consistent style.\n\nSet a clear pace on each page.', note: '', sourceIds: [], imageSourceId: null },
    { kind: 'summary', title: 'Three approaches to keep', body: 'Magazine: generous space\nJournal: annotated notes\nInfographic: clear structure', note: '', sourceIds: [], imageSourceId: null },
  ],
};
async function fixture() {
  let p = await createProject({ mode: 'local', sources: [], packages: [], warnings: [] }, 'Design verification');
  return action('edit', { id: p.id, revision: p.revision, draft });
}
const edit = (p, next, label) => action('edit', { id: p.id, revision: p.revision, draft: next, label });

test('Three design previews provide different cover and body compositions without editing the draft', async () => {
  const p = await fixture(), hash = publicationContentHash(p);
  const { options } = await action('design_options', { id: p.id });
  assert.equal(options.length, 3);
  for (const option of options) {
    assert.equal(option.error, undefined);
    assert.deepEqual(option.images.map((image) => image.index), [0, 1]);
    for (const image of option.images) assert.equal((await sharp(Buffer.from(image.dataUrl.split(',')[1], 'base64')).metadata()).width, 300);
  }
  assert.equal(new Set(options.map((option) => option.images[0].dataUrl)).size, 3);
  const unchanged = await action('get', { id: p.id });
  assert.equal(unchanged.revision, p.revision);
  assert.equal(publicationContentHash(unchanged), hash);
});

test('Design, text and page edits support undo, redo and reset after reloading', async () => {
  let p = await fixture();
  const next = structuredClone(p.draft);
  next.design = { theme: 'notebook', palette: 'ocean', font: 'serif' };
  next.slides[1].design = { layout: 'split', background: 'gradient' };
  p = await edit(p, next, 'Change design');
  assert.equal(p.editHistory.undoLabel, 'Change design');
  assert.deepEqual((await loadProject(p.id)).draft, next);
  p = await action('undo_edit', { id: p.id, revision: p.revision });
  assert.deepEqual(p.draft, draft);
  assert.equal(p.editHistory.canRedo, true);
  p = await action('redo_edit', { id: p.id, revision: p.revision });
  assert.deepEqual(p.draft, next);
  const changed = structuredClone(p.draft); changed.slides[1].body += '\nKeep my edits.';
  p = await edit(p, changed, 'Edit text');
  p = await action('restore_design', { id: p.id, revision: p.revision });
  assert.deepEqual(p.draft, draft);
  p = await action('undo_edit', { id: p.id, revision: p.revision });
  assert.deepEqual(p.draft, changed, 'Reset can be undone');
  assert.equal(p.draftHistory, undefined, 'The full history is absent from the UI payload');
});

test('Failed layouts and invalid backgrounds preserve the draft, and stale revisions are rejected', async () => {
  const p = await fixture();
  const invalid = structuredClone(p.draft);
  invalid.slides[0].title = 'A!\n'.repeat(18);
  invalid.design = { theme: 'magazine' };
  await assert.rejects(() => edit(p, invalid), {message:"legacy_render_copy_overflow"});
  const missing = structuredClone(p.draft);
  missing.slides[1].design = { background: 'image', backgroundAssetId: 'a'.repeat(64) };
  await assert.rejects(() => edit(p, missing), {message:"background_image_not_found"});
  await assert.rejects(() => edit({ ...p, revision: p.revision - 1 }, p.draft), {message:"project_revision_changed"});
  const untouched = await action('get', { id: p.id });
  assert.equal(untouched.revision, p.revision);
  assert.deepEqual(untouched.draft, p.draft);
});

test('Stored backgrounds match preview and export and remain separate from text and sources', async () => {
  let p = await fixture();
  const png = await sharp({ create: { width: 300, height: 400, channels: 3, background: '#d9b2ba' } }).png().toBuffer();
  const uploaded = await action('background_upload', { id: p.id, revision: p.revision, name: 'my-background.png', data: png.toString('base64') });
  p = uploaded.project;
  await fs.access(backgroundPath(p.id, uploaded.asset.id));
  assert.equal(p.sources.length, 0);
  const next = structuredClone(p.draft);
  next.design = { theme: 'magazine' };
  next.slides[0].design = { background: 'image', backgroundAssetId: uploaded.asset.id };
  p = await edit(p, next);
  const { images } = await action('preview', { id: p.id });
  p = await action('save', { id: p.id, revision: p.revision });
  assert.equal(images[0].dataUrl.split(',')[1], (await fs.readFile(path.join(p.exportPath, '01.png'))).toString('base64'));
  assert.equal(p.draft.slides[0].title, draft.slides[0].title);
  const snapshot = JSON.parse(await fs.readFile(path.join(p.exportPath, '\u7a3f\u4ef6.json')));
  assert.deepEqual(snapshot.design, next.design);
  await assert.rejects(() => action('background_upload', { id: p.id, data: Buffer.from('<svg/>').toString('base64') }), /unsupported|corrupt/i);
});

test('Every layout renders long body text and adapts it to dark backgrounds', async () => {
  const p = await fixture();
  const filename = path.join(projectDir(p.id), 'layout.png');
  for (const theme of ['magazine', 'notebook', 'diagram']) {
    for (const layout of ['auto', 'editorial', 'split', 'steps', 'focus']) {
      const slide = { ...draft.slides[1], body: 'Reading informs writing.'.repeat(20), design: { layout, background: 'solid', backgroundColor: '#202b35' } };
      await renderSlide(slide, 1, 3, { ...p, draft: { ...p.draft, design: { theme } } }, filename);
      const info = await sharp(filename).metadata();
      assert.equal(info.width, 1080); assert.equal(info.height, 1440);
    }
  }
});

test('Publication comparison includes design changes and ignores history and unused backgrounds', async () => {
  const p = await fixture(), original = publicationContentHash(p);
  for (const design of [{ theme: 'magazine' }, { theme: 'classic', palette: 'coral' }, { theme: 'classic', font: 'serif' }]) {
    const next = { ...p, draft: { ...p.draft, design } };
    assert.notEqual(publicationContentHash(next), original);
    assert.deepEqual(draftSchema.parse(next.draft).design, design);
  }
  const inactive = structuredClone(p);
  inactive.draft.design = { theme: 'classic', palette: 'original', font: 'sans' };
  inactive.draft.slides[0].design = { layout: 'auto', background: 'theme', backgroundAssetId: 'a'.repeat(64) };
  inactive.designAssets = [{ id: 'b'.repeat(64) }];
  assert.equal(publicationContentHash(inactive), original);
  const single = structuredClone(p); single.draft.slides[0].design = { layout: 'focus' };
  assert.notEqual(publicationContentHash(single), original);
});
