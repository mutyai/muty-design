import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

process.env.CONTENT_STUDIO_HOME = await fs.mkdtemp(path.join(os.tmpdir(), 'muty-attachment-ui-'));
const { action } = await import('../server/service.js');
const { widgetHtml } = await import('../server/widget.js');

test('文件和文件夹暂存、移除与再次打开；点击生成才读取，并复用数据库的选择结果', async t => {
  t.after(() => fs.rm(process.env.CONTENT_STUDIO_HOME, { recursive: true, force: true }));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  await page.addInitScript(() => localStorage.setItem('muty-design.language', 'zh-CN'));
  const html = await widgetHtml();
  const calls = [];
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const dir = path.join(process.env.CONTENT_STUDIO_HOME, '参考文件');
  await fs.mkdir(dir);
  await fs.writeFile(path.join(dir, '附录.txt'), '使用观察日记，记录季节变化。');
  await page.route('http://127.0.0.1:43187/**', async route => {
    if (route.request().method() !== 'POST')
      return route.fulfill({ contentType:'text/html; charset=utf-8', body:html });
    const { action:name, args } = route.request().postDataJSON();
    calls.push(name);
    try {
      if (name === 'outline_generate') return route.fulfill({status:503,json:{error:'测试服务暂时离线'}});
      const data = name === 'pick' ? {paths:[dir]} : await action(name, args);
      return route.fulfill({json:{data}});
    } catch (error) {
      return route.fulfill({status:400,json:{error:error.message}});
    }
  });
  await page.goto('http://127.0.0.1:43187/?new=1');
  await page.locator('#creation-idea').fill('整理秋天的观察方法');
  await page.locator('#creation-add').click();
  await page.locator('#attach-files').click();
  await page.getByRole('button', {name:'移除 参考文件'}).waitFor();
  await page.locator('#drop-file-input').setInputFiles({
    name:'补充.txt',mimeType:'text/plain',buffer:Buffer.from('补充资料'),
  });
  await page.getByRole('button', {name:'移除 补充.txt'}).click();
  await page.locator('[data-workspace="works"]').click();
  const [work] = await action('list');
  await page.goto('http://127.0.0.1:43187/?work='+work.id+'&step=idea');
  await page.getByRole('button', {name:'移除 参考文件'}).waitFor();
  assert.equal(await page.locator('#creation-idea').inputValue(), '整理秋天的观察方法');
  assert.ok(!calls.some(name => ['import','add_sources','outline_generate'].includes(name)));
  await page.locator('#creation-generate').click();
  await page.getByRole('alert').filter({hasText:'测试服务暂时离线'}).waitFor();
  assert.equal(calls.filter(name => name === 'add_sources').length, 1);
  assert.ok(!calls.includes('configure'));
  const saved = await action('get', {id:work.id});
  assert.deepEqual(saved.selectedSourceIds, saved.sources.map(source => source.id));
  assert.equal(saved.sources.length, 1);
  assert.equal(saved.creation.prompt, '整理秋天的观察方法');
  assert.deepEqual(errors, []);
});
