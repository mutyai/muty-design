import test from 'node:test';import assert from 'node:assert/strict';
import {condenseBody,contentPlan} from '../server/template-content.js';
const slide=body=>({kind:'content',title:'自己的标题',body,note:'来源说明',sourceIds:['source-1'],imageSourceId:null});
test('提炼去重，同时保留数字、技术词、否定、条件和不确定性',()=>{
 const important=['最多9页。','若校验失败，不得发布。','SQL采用同一口径。','结果可能存在偏差。'];const original=['开场介绍。',...important,'重复的背景铺陈。'.repeat(20)].join('\n');const r=condenseBody(original,80);assert.equal(r.changed,true);for(const unit of important)assert.ok(r.body.includes(unit));assert.ok(r.body.length<original.length);
});
test('模式切换从原文恢复，续页合并且不会反复提炼或复制',()=>{
 const original=slide('完整正文。'.repeat(40)),first=contentPlan({slides:[original]},0,'deck','smart');const s=first.draft.slides[0];s.body='提炼后的正文';s.templateContent.rendered.body=s.body;const second=structuredClone(s);second.body='续页';second.templateContent.rendered.body='续页';first.draft.slides.push(second);
 const full=contentPlan(first.draft,1,'page','full');assert.equal(full.index,0);assert.equal(full.draft.slides.length,1);assert.equal(full.draft.slides[0].body,original.body);assert.deepEqual(full.draft.slides[0].sourceIds,original.sourceIds);
});
test('续页被手工编辑后不恢复旧原文覆盖编辑，也不重复展开原稿',()=>{
 const first=contentPlan({slides:[slide('原始正文')]},0,'deck','smart').draft;const second=structuredClone(first.slides[0]);second.body='用户手工新增';first.slides.push(second);const r=contentPlan(first,0,'deck','full');assert.deepEqual(r.draft.slides.map(s=>s.body),['原始正文','用户手工新增']);assert.notEqual(r.draft.slides[0].templateContent.id,r.draft.slides[1].templateContent.id);
});
test('旧动态适配的相邻同主题恢复合页，手工页面和不同来源保持独立',()=>{
 const make=body=>{const s=contentPlan({slides:[slide(body)]},0,'deck','full').draft.slides[0];s.canvas={layoutId:'dynamic-original'};return s;};
 const a=make('第一段完整事实。'),b=make('第二段完整事实。');
 const r=contentPlan({slides:[a,b]},0,'deck','full');assert.equal(r.draft.slides.length,1);assert.equal(r.draft.slides[0].body,'第一段完整事实。\n\n第二段完整事实。');
 b.manualPage=true;assert.equal(contentPlan({slides:[a,b]},0,'deck','full').draft.slides.length,2);delete b.manualPage;b.body='用户刚刚编辑';assert.equal(contentPlan({slides:[a,b]},0,'deck','full').draft.slides.length,2);
});
