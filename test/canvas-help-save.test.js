import { chineseUI, uiLocalizationScript } from './ui-localization-fixture.js';
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import vm from 'node:vm';import {chromium} from 'playwright';
test('Autosave failure lets the current edits be retried',async()=>{
  const Studio=vm.runInNewContext(await fs.readFile('web/canvas-editor.js','utf8')+';CanvasStudio',chineseUI);
  const e=Object.create(Studio.prototype);
  let checkpoints=0, writes=0;
  Object.assign(e,{generation:2,failedSaveGeneration:2,checkpoint(){checkpoints++;},async flush(){writes++;}});
  await e.autoSave();
  assert.equal(writes,0);
  await e.saveDesign();
  assert.equal(writes,1);
  e.generation++;
  await e.autoSave();
  assert.equal(checkpoints,1);
  assert.equal(writes,2);
});
test('Shortcut dialog displays full-width labels independently of the help button',{timeout:30000},async()=>{const browser=await chromium.launch({channel:'chrome',headless:true});try{const page=await browser.newPage({viewport:{width:1000,height:900}});await page.setContent('<html lang="zh-CN"><section class="canvas-studio"><button class="cs-shortcuts-trigger">?</button><button data-cs="add-text">\u6587\u5b57</button><button data-cs="add-rect">\u77e9\u5f62</button><button data-cs="add-circle">\u5706\u5f62</button></section>');await page.addStyleTag({path:'web/canvas.css'});await page.addScriptTag({content:uiLocalizationScript+'\n'+(await fs.readFile('web/canvas-shortcuts.js','utf8'))+';window.Shortcuts=CanvasShortcuts;'});await page.evaluate(()=>{const s=Object.create(Shortcuts.prototype);s.finishNudge=()=>{};s.e={dialog:document.querySelector('section'),el:id=>document.querySelector('[data-cs='+id+']')};s.help();});const box=await page.locator('dialog').boundingBox();assert.ok(box.width>500);assert.ok(box.height>300);assert.equal(await page.locator('dialog dt').first().isVisible(),true);assert.ok(await page.locator('dialog').innerText().then(t=>t.includes('\u64a4\u9500 / \u91cd\u505a')));}finally{await browser.close();}});
