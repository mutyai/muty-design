import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const home = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-template-recovery-'));
process.env.CONTENT_STUDIO_HOME = home;
const { action } = await import('../server/service.js');
const { widgetHtml } = await import('../server/widget.js');

test('模板列表、重排预览和确认保存可在原区域重试', {timeout:30000}, async t => {
  const browser = await chromium.launch({channel:'chrome', headless:true});
  t.after(() => browser.close());
  const project = await action('canvas_new', {title:'重排错误恢复'});
  const html = await widgetHtml();
  const page = await browser.newPage();
  await page.addInitScript(() => localStorage.setItem('muty-design.language','zh-CN'));
  const blocked = new Set(['template_list', 'template_thumbnail', 'edit']);
  const canvas = {...project.draft.slides[0].canvas, background:'#f1ebd7'};
  await page.route('http://127.0.0.1:9876/**', async route => {
    if (route.request().method() !== 'POST') return route.fulfill({contentType:'text/html',body:html});
    const {action:name,args} = route.request().postDataJSON();
    if (blocked.has(name)) return route.fulfill({status:400,json:{error:'测试暂时失败'}});
    if (name==='template_restyle_start') return route.fulfill({json:{data:{jobId:'fixture',total:1}}});
    if (name==='template_restyle_status') return route.fulfill({json:{data:{
      state:'ready',total:1,completed:1,pages:[{slideIndex:0,canvas,heights:{}}],
    }}});
    if (name==='template_restyle_discard') return route.fulfill({json:{data:{discarded:true}}});
    try { await route.fulfill({json:{data:await action(name,args)}}); }
    catch (error) { await route.fulfill({status:400,json:{error:error.message}}); }
  });
  await page.goto('http://127.0.0.1:9876/?work='+project.id+'&step=canvas');
  await page.locator('[data-cs=tab-design]').click();
  const notice=page.locator('[data-tpl=load-error]');
  await notice.waitFor();
  blocked.delete('template_list');
  await notice.getByRole('button',{name:'重试'}).click();
  await page.locator('[data-tpl-details=magazine]').click();
  const dialog=page.locator('.tpl-restyle');
  await dialog.getByRole('alert').waitFor();
  blocked.delete('template_thumbnail');
  await dialog.locator('[data-generate]').click();
  await dialog.locator('figure img').first().waitFor();
  await dialog.getByRole('button',{name:'按此风格重新设计'}).click();
  const confirm=dialog.getByRole('button',{name:'使用新设计'});
  await confirm.click();
  await dialog.getByRole('alert').waitFor();
  assert.deepEqual((await action('get',{id:project.id})).draft,project.draft);
  blocked.delete('edit');
  await confirm.click();
  await dialog.waitFor({state:'detached'});
  assert.equal((await action('get',{id:project.id})).draft.slides[0].canvas.background,'#f1ebd7');
});

test('一份缺少名称和页面的旧模板不影响其他模板浏览和搜索', async () => {
  const id = 'tpl-00000000-0000-0000-0000-000000000000';
  const entries = path.join(home, 'template-library', 'entries');
  await fs.mkdir(entries, { recursive: true });
  await fs.writeFile(path.join(entries, id + '.json'), JSON.stringify({ id, variants: [] }));
  const list = await action('template_list', { query: '杂志' });
  assert.ok(list.templates.some(item => item.id === 'magazine'));
  assert.ok(!list.templates.some(item => item.id === id));
  await assert.rejects(action('template_thumbnail', { templateId: id }), /模板资料不完整/);
});

test.after(() => fs.rm(home, { recursive: true, force: true }));
