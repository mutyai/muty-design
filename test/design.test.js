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
  title: '把知识讲清楚', alternatives: [], body: '整理阅读笔记，按自己的方式表达。', tags: ['阅读笔记'],
  slides: [
    { kind: 'cover', title: '让内容\n有自己的样子', body: '先选视觉方向\n再安排阅读节奏', note: '一篇内容，多种表达。', sourceIds: [], imageSourceId: null },
    { kind: 'content', title: '同一段原文，换个读法', body: '先看重点，再看细节。\n\n整篇风格统一气质。\n\n单页版式安排节奏。', note: '', sourceIds: [], imageSourceId: null },
    { kind: 'summary', title: '带走三个选择', body: '杂志专题：克制留白\n手帐笔记：分段标注\n信息图解：清晰组织', note: '', sourceIds: [], imageSourceId: null },
  ],
};
async function fixture() {
  let p = await createProject({ mode: 'local', sources: [], packages: [], warnings: [] }, '设计验证');
  return action('edit', { id: p.id, revision: p.revision, draft });
}
const edit = (p, next, label) => action('edit', { id: p.id, revision: p.revision, draft: next, label });

test('真实方案预览不修改稿件；三种风格均返回封面和正文，且构图不同', async () => {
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

test('设计、文字和单页设置保存后可撤销、重做、恢复初始稿，重新加载仍保留历史', async () => {
  let p = await fixture();
  const next = structuredClone(p.draft);
  next.design = { theme: 'notebook', palette: 'ocean', font: 'serif' };
  next.slides[1].design = { layout: 'split', background: 'gradient' };
  p = await edit(p, next, '切换设计');
  assert.equal(p.editHistory.undoLabel, '切换设计');
  assert.deepEqual((await loadProject(p.id)).draft, next);
  p = await action('undo_edit', { id: p.id, revision: p.revision });
  assert.deepEqual(p.draft, draft);
  assert.equal(p.editHistory.canRedo, true);
  p = await action('redo_edit', { id: p.id, revision: p.revision });
  assert.deepEqual(p.draft, next);
  const changed = structuredClone(p.draft); changed.slides[1].body += '\n保留我的修改。';
  p = await edit(p, changed, '修改文字');
  p = await action('restore_design', { id: p.id, revision: p.revision });
  assert.deepEqual(p.draft, draft);
  p = await action('undo_edit', { id: p.id, revision: p.revision });
  assert.deepEqual(p.draft, changed, '恢复初始稿也可以撤销');
  assert.equal(p.draftHistory, undefined, '不把完整历史重复传给界面');
});

test('布局失败和无效背景不覆盖原稿；版本冲突保留当前修改', async () => {
  const p = await fixture();
  const invalid = structuredClone(p.draft);
  invalid.slides[0].title = '标题\n'.repeat(18);
  invalid.design = { theme: 'magazine' };
  await assert.rejects(() => edit(p, invalid), /内容过长/);
  const missing = structuredClone(p.draft);
  missing.slides[1].design = { background: 'image', backgroundAssetId: 'a'.repeat(64) };
  await assert.rejects(() => edit(p, missing), /背景图片不存在/);
  await assert.rejects(() => edit({ ...p, revision: p.revision - 1 }, p.draft), /项目已更新/);
  const untouched = await action('get', { id: p.id });
  assert.equal(untouched.revision, p.revision);
  assert.deepEqual(untouched.draft, p.draft);
});

test('背景按内容保存到项目，预览与导出一致；切换背景不会改写文字或作为资料导入', async () => {
  let p = await fixture();
  const png = await sharp({ create: { width: 300, height: 400, channels: 3, background: '#d9b2ba' } }).png().toBuffer();
  const uploaded = await action('background_upload', { id: p.id, revision: p.revision, name: '我的底图.png', data: png.toString('base64') });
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
  const snapshot = JSON.parse(await fs.readFile(path.join(p.exportPath, '稿件.json')));
  assert.deepEqual(snapshot.design, next.design);
  await assert.rejects(() => action('background_upload', { id: p.id, data: Buffer.from('<svg/>').toString('base64') }), /unsupported|支持|corrupt/i);
});

test('所有版式和长正文均可生成完整图片，暗色底图自动适配文字', async () => {
  const p = await fixture();
  const filename = path.join(projectDir(p.id), 'layout.png');
  for (const theme of ['magazine', 'notebook', 'diagram']) {
    for (const layout of ['auto', 'editorial', 'split', 'steps', 'focus']) {
      const slide = { ...draft.slides[1], body: '知识来自阅读，表达来自整理。'.repeat(20), design: { layout, background: 'solid', backgroundColor: '#202b35' } };
      await renderSlide(slide, 1, 3, { ...p, draft: { ...p.draft, design: { theme } } }, filename);
      const info = await sharp(filename).metadata();
      assert.equal(info.width, 1080); assert.equal(info.height, 1440);
    }
  }
});

test('设计进入发布内容比较，历史和未使用的背景资产不误报变化', async () => {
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
