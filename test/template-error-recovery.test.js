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

test('Template listing, reflow preview, and save can retry in place', {timeout:30000}, async t => {
  const browser = await chromium.launch({channel:'chrome', headless:true});
  t.after(() => browser.close());
  const project = await action('canvas_new', {title:'Reflow error recovery'});
  const html = await widgetHtml();
  const page = await browser.newPage();
  await page.addInitScript(() => localStorage.setItem('muty-design.language','zh-CN'));
  const blocked = new Set(['template_list', 'template_thumbnail', 'edit']);
  const canvas = {...project.draft.slides[0].canvas, background:'#f1ebd7'};
  await page.route('http://127.0.0.1:9876/**', async route => {
    if (route.request().method() !== 'POST') return route.fulfill({contentType:'text/html',body:html});
    const {action:name,args} = route.request().postDataJSON();
    if (blocked.has(name)) return route.fulfill({status:400,json:{error:'Simulated temporary error'}});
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
  await notice.getByRole('button',{name:'\u91cd\u8bd5'}).click();
  await notice.waitFor({state:'hidden'});
  await action('template_preference',{templateId:'magazine',favorite:true});
  await page.locator('[data-tpl-tab=favorites]').click();
  await page.locator('[data-tpl-details=magazine]').click();
  const dialog=page.locator('.tpl-restyle');
  await dialog.getByRole('alert').waitFor();
  blocked.delete('template_thumbnail');
  await dialog.locator('[data-generate]').click();
  await dialog.locator('figure img').first().waitFor();
  await dialog.getByRole('button',{name:'\u6309\u6b64\u98ce\u683c\u91cd\u65b0\u8bbe\u8ba1'}).click();
  const confirm=dialog.getByRole('button',{name:'\u4f7f\u7528\u65b0\u8bbe\u8ba1'});
  await confirm.click();
  await dialog.getByRole('alert').waitFor();
  assert.deepEqual((await action('get',{id:project.id})).draft,project.draft);
  blocked.delete('edit');
  await confirm.click();
  await dialog.waitFor({state:'detached'});
  assert.equal((await action('get',{id:project.id})).draft.slides[0].canvas.background,'#f1ebd7');
});

test('A malformed saved template does not break browsing or search', async () => {
  const id = 'tpl-00000000-0000-0000-0000-000000000000';
  const entries = path.join(home, 'template-library', 'entries');
  await fs.mkdir(entries, { recursive: true });
  await fs.writeFile(path.join(entries, id + '.json'), JSON.stringify({ id, variants: [] }));
  const list = await action('template_list', { query: '\u6742\u5fd7' });
  assert.ok(list.templates.some(item => item.id === 'magazine'));
  assert.ok(!list.templates.some(item => item.id === id));
  await assert.rejects(action('template_thumbnail', { templateId: id }), {message:"the_template_is_incomplete_import_it_again"});
});

test.after(() => fs.rm(home, { recursive: true, force: true }));
