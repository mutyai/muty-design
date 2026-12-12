import test from 'node:test';import assert from 'node:assert/strict';
import {condenseBody,contentPlan} from '../server/template-content.js';
const slide=body=>({kind:'content',title:'My own title',body,note:'Source note',sourceIds:['source-1'],imageSourceId:null});
test('Condensation removes duplicates and preserves facts, conditions and uncertainty',()=>{
 const important=['\u6700\u591a9\u9875\u3002','\u82e5\u6821\u9a8c\u5931\u8d25，\u4e0d\u5f97\u53d1\u5e03\u3002','SQL\u91c7\u7528\u540c\u4e00\u53e3\u5f84\u3002','\u7ed3\u679c\u53ef\u80fd\u5b58\u5728\u504f\u5dee\u3002'];const original=['\u5f00\u573a\u4ecb\u7ecd\u3002',...important,'\u91cd\u590d\u7684\u80cc\u666f\u94fa\u9648\u3002'.repeat(20)].join('\n');const r=condenseBody(original,80);assert.equal(r.changed,true);for(const unit of important)assert.ok(r.body.includes(unit));assert.ok(r.body.length<original.length);
});
test('Changing mode restores the source and merges continuations without duplication',()=>{
 const original=slide('Full body.'.repeat(40)),first=contentPlan({slides:[original]},0,'deck','smart');const s=first.draft.slides[0];s.body='Condensed body';s.templateContent.rendered.body=s.body;const second=structuredClone(s);second.body='Continuation';second.templateContent.rendered.body='Continuation';first.draft.slides.push(second);
 const full=contentPlan(first.draft,1,'page','full');assert.equal(full.index,0);assert.equal(full.draft.slides.length,1);assert.equal(full.draft.slides[0].body,original.body);assert.deepEqual(full.draft.slides[0].sourceIds,original.sourceIds);
});
test('A manually edited continuation is preserved without expanding an older copy',()=>{
 const first=contentPlan({slides:[slide('Original body')]},0,'deck','smart').draft;const second=structuredClone(first.slides[0]);second.body='Manual addition';first.slides.push(second);const r=contentPlan(first,0,'deck','full');assert.deepEqual(r.draft.slides.map(s=>s.body),['Original body','Manual addition']);assert.notEqual(r.draft.slides[0].templateContent.id,r.draft.slides[1].templateContent.id);
});
test('Adjacent legacy continuations are joined while manual pages and different sources stay separate',()=>{
 const make=body=>{const s=contentPlan({slides:[slide(body)]},0,'deck','full').draft.slides[0];s.canvas={layoutId:'dynamic-original'};return s;};
 const a=make('The first original fact.'),b=make('The second original fact.');
 const r=contentPlan({slides:[a,b]},0,'deck','full');assert.equal(r.draft.slides.length,1);assert.equal(r.draft.slides[0].body,'The first original fact.\n\nThe second original fact.');
 b.manualPage=true;assert.equal(contentPlan({slides:[a,b]},0,'deck','full').draft.slides.length,2);delete b.manualPage;b.body='New user edit';assert.equal(contentPlan({slides:[a,b]},0,'deck','full').draft.slides.length,2);
});
