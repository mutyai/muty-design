import {chineseUI} from './ui-localization-fixture.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
let dismissToast;
const Studio=vm.runInNewContext(await fs.readFile('web/canvas-editor.js','utf8')+';CanvasStudio',{...chineseUI,bindOptionPicker(){},console:{error(){}},setTimeout(callback){dismissToast=callback;},clearTimeout(){dismissToast=undefined;}});
test('error dismissal is immediate and independent of pending editor operations',()=>{
 const {document}=parseHTML('<section><div data-cs="error"><span data-cs="error-message">failure</span><button data-cs="error-retry"></button><button data-cs="error-dismiss"></button></div></section>');
 const e=Object.create(Studio.prototype);e.dialog=document.querySelector('section');
 const lookup=e.el.bind(e);e.el=id=>lookup(id)||{};e.bind();
 let stopped=false,prevented=false;
 e.el('error-dismiss').onclick({preventDefault(){prevented=true},stopPropagation(){stopped=true}});
 assert.equal(e.el('error').hidden,true);assert.equal(e.el('error-message').textContent,'');assert.equal(e.el('error-retry').hidden,true);assert.ok(stopped&&prevented);
});
test('dismissed errors may be followed by a new actionable save failure',()=>{
 const {document}=parseHTML('<section><div data-cs="error" hidden><span data-cs="error-message"></span><button data-cs="error-retry" hidden></button></div><span data-cs="status"></span></section>');
 const e=Object.create(Studio.prototype);e.dialog=document.querySelector('section');e.dirty=true;
 e.error(new Error('save failed'),{save:true});assert.equal(e.el('error-retry').hidden,false);
 e.dismissError();e.error(new Error('new save failure'),{save:true});assert.equal(e.el('error').hidden,false);assert.equal(e.el('error-retry').hidden,false);assert.equal(e.el('error-message').textContent,'new save failure');assert.equal(dismissToast,undefined);
});


test('MCP transport diagnostics never enter the notice, which disappears automatically',()=>{
 const {document}=parseHTML('<section><div data-cs="error" hidden><span data-cs="error-message"></span><button data-cs="error-retry" hidden></button></div></section>');
 const e=Object.create(Studio.prototype);e.dialog=document.querySelector('section');
 e.error(new Error('MCP error -32000: Transport send error: HTTP request failed for workbench_action'));
 assert.equal(e.el('error-message').textContent,'\u6682\u65f6\u65e0\u6cd5\u8fde\u63a5\uff0c\u8bf7\u91cd\u8bd5\u3002');
 assert.equal(e.el('error').hidden,false);
 assert.equal(e.el('error').hasAttribute('data-error-detail'),false);
 dismissToast();
 assert.equal(e.el('error').hidden,true);
});
