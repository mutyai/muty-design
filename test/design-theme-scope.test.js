import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
const source=await fs.readFile('web/app.js','utf8');
const bind=source.slice(source.indexOf('function bindDesign() {'),source.indexOf('function bindDelivery() {'));
function setup(theme){
 const {document,window}=parseHTML(`<html data-theme="${theme}"><body><button class="theme-option" data-theme="classic" id="outside"></button><div id="app"><button id="page" data-page-index="1">page</button><button class="theme-option" data-theme="classic" id="theme"></button><button class="theme-option" data-theme="missing" id="missing"></button></div></body></html>`);
 const draft={},updates=[];
 const context={document,root:document.querySelector('#app'),state:{init:{designCatalog:{themes:[{id:'classic',name:'Classic'}]}}},on(){},refreshEditStatus(){},perform:fn=>fn(),updateVisual:fn=>{fn(draft);updates.push(draft.design.theme);},studioText:x=>x};
 vm.runInNewContext(bind+';bindDesign();',context);
 return {document,window,draft,updates};
}
for(const theme of ['light','dark'])test(`host ${theme} mode never receives design handlers when a page click bubbles`,()=>{
 const {document,window,updates}=setup(theme);
 document.querySelector('#page').dispatchEvent(new window.Event('click',{bubbles:true}));
 assert.equal(typeof document.documentElement.onclick,'object');
 assert.equal(document.documentElement.onclick,null);
 assert.equal(document.querySelector('#outside').onclick,null);
 assert.deepEqual(updates,[]);
});
test('valid template controls still switch design; unknown template is harmless',()=>{
 const {document,draft,updates}=setup('light');
 document.querySelector('#theme').click();assert.equal(draft.design.theme,'classic');
 document.querySelector('#missing').click();assert.deepEqual(updates,['classic']);
});
