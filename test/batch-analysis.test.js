import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import sharp from "sharp";
process.env.CONTENT_STUDIO_HOME = await fs.mkdtemp(path.join(os.tmpdir(), "studio-batch-analysis-"));
const { analysisPlan, analysisUnits, analysisMetrics, analysisLimits } = await import("../web/analysis-plan.js");
const { readingBatches, quoteRange, validateReadSummaries } = await import("../server/material-analysis.js");
const { generate } = await import("../server/generation.js");
const { createProject, loadProject, projectDir, writeProject } = await import("../server/store.js");
const { action } = await import("../server/service.js");
function source(id, content = "语义层统一指标口径。".repeat(2500), images = []) {
  return { id, title: `资料 ${id}`, content, images, category: "测试资料", origin: { path: `/materials/${id}.md` } };
}
async function project(sources, extras = {}) {
  const p={ ...await createProject({ mode: "local", sources, inputPaths: [], packages: [], warnings: [] }, "分批阅读测试"), topic: "重要尾部指标与语义层实践", audience: "数据分析师", brief: "使用可核对的真实事实", ...extras };await writeProject(p);return p;
}
function fakeRunner(log, overrides = {}) {
  return async (request) => {
    log.push(request);
    if (overrides[request.stage]) return overrides[request.stage](request);
    if (request.stage === "material-intent") return {mode:"comprehensive",queries:[],targetCount:24};
    if (request.stage === "read") return { units: request.units.map((unit) => ({ unitId: unit.id, summary: "仅供定位的摘要，摘要数字9999不可直接写稿", keywords: ["语义层", "指标"], evidence: [{ point: "重要尾部指标", quote: unit.content.slice(-100) }] })) };
    const ids = [...new Set(request.records.flatMap((record) => record.sourceIds || [record.sourceId || record.id]))];
    if (request.stage === "locate") return { choices: ids.slice(0, 24).map((sourceId) => ({ sourceId, priority: 5, reason: "原文中有相关指标" })) };
    return { title: "语义层实践", alternatives: [], body: "从原文核对关键指标。", tags: ["数据分析"], slides: [0, 1, 2].map((index) => ({ kind: index ? "content" : "cover", title: `原文指标 ${index}`, body: "真实尾部事实 42", note: "核对口径", sourceIds: ids.slice(0, 2), imageSourceId: null })) };
  };
}

test("同一套规则同时覆盖浏览器和后台，元数据开销、长段落、图片与分页都进入预算", () => {
  const sources = [source("long", "中🙂文\n\\\"".repeat(18000)), source("pictures", "", Array.from({ length: 19 }, (_, index) => `/image/${index}.png`))];
  const ids = sources.map((entry) => entry.id), plan = analysisPlan(sources, ids);
  assert.equal(plan.valid, true); assert.equal(plan.strategy, "batched"); assert.equal(plan.imageCount, 19);
  const publicSources = sources.map((entry) => ({ ...entry, content: entry.content.slice(0, 14000), images: entry.images.map((_, index) => index), origin: { ...entry.origin, imagePaths: entry.images }, analysisMetrics: analysisMetrics(entry) }));
  const code = fs.readFile(new URL("../web/analysis-plan.js", import.meta.url), "utf8");
  return code.then((text) => {
    const context = vm.createContext({});
    vm.runInContext(text.replace(/^export /gm, "") + "\nthis.plan = analysisPlan;", context);
    assert.deepEqual(JSON.parse(JSON.stringify(context.plan(publicSources, ids))), plan);
    const units = analysisUnits(sources);
    assert.equal(units.filter((entry) => entry.sourceId === "long").map((entry) => entry.content).join(""), sources[0].content);
    assert.deepEqual(units.flatMap((entry) => entry.images), sources[1].images);
    assert.equal(readingBatches(units).length, plan.batchCount);
    assert.ok(readingBatches(units).every((batch) => batch.length <= 32 && new Set(batch.flatMap((unit) => unit.images)).size <= 8));
  });
});

test("超过 12 万字符和 80 条仍完整阅读，逐批输入有界，候选和未选素材不能混入", async () => {
  const sources = Array.from({ length: 90 }, (_, index) => source(`chosen-${index}`, `第 ${index} 条事实。`.repeat(280)));
  sources.push(source("unselected", "未选机密内容不应出现在任何请求"));
  const p = await project(sources); p.selectedSourceIds = sources.slice(0, 90).map((entry) => entry.id);
  const log = [], progress = [];
  const result = await generate(p, "draft", undefined, { runner: fakeRunner(log), onProgress: async (value) => progress.push(value) });
  assert.equal(result.slides.length, 3);
  const read = log.filter((entry) => entry.stage === "read").flatMap((entry) => entry.units);
  assert.equal(read.length, 90); assert.equal(new Set(read.map((entry) => entry.sourceId)).size, 90);
  assert.ok(log.every((entry) => entry.prompt.length <= analysisLimits.characters && (entry.images || []).length <= 8));
  assert.ok(log.every((entry) => !entry.prompt.includes("未选机密内容")));
  assert.ok(progress.some((entry) => entry.phase === "reading" && entry.completed === 90));
});

test("按内容缓存中立阅读笔记，修改制作要求不重读，只重新读取变动的片段", async () => {
  const p = await project([source("a"), source("b"), source("c"), source("d"), source("e")]);
  const first = []; await generate(p, "draft", undefined, { runner: fakeRunner(first) });
  assert.ok(first.some((entry) => entry.stage === "read"));
  p.brief = "新的制作要求：比较实施成本";
  const second = [], progress = []; await generate(p, "draft", undefined, { runner: fakeRunner(second), onProgress: async (value) => progress.push(value) });
  assert.equal(second.filter((entry) => entry.stage === "read").length, 0);
  assert.ok(second.some((entry) => entry.prompt.includes(p.brief)));
  assert.ok(progress.some((entry) => entry.cached === analysisUnits(p.sources).length));
  p.sources[0].content = "新增事实内容，实施成本 42。".repeat(2000);
  const third = []; await generate(p, "draft", undefined, { runner: fakeRunner(third) });
  assert.deepEqual([...new Set(third.filter((entry) => entry.stage === "read").flatMap((entry) => entry.units.map((unit) => unit.sourceId)))], ["a"]);
});

test("失败批次不被当成已读，也不生成部分大纲；重试复用其他批次", async () => {
  const p = await project(Array.from({ length: 90 }, (_, index) => source(`part-${index}`, `可核对事实 ${index}。`.repeat(100))));
  let failed = false;
  const log = [], fallback = fakeRunner([]);
  await assert.rejects(generate(p, "draft", undefined, { runner: fakeRunner(log, { read: async (request) => {
    if (request.units.some((unit) => unit.sourceId === 'part-0')) { failed = true; return { units: [] }; }
    return fallback(request);
  } }) }), /未完成分析/);
  assert.equal(log.filter((entry) => entry.stage === "draft").length, 0);
  const retry = []; await generate(p, "draft", undefined, { runner: fakeRunner(retry) });
  const reread = retry.filter((entry) => entry.stage === "read").flatMap((entry) => entry.units);
  assert.ok(reread.length > 0 && reread.length < 90);
  assert.equal(reread.length, log.find((entry) => entry.stage === "read").units.length);
});

test("引文回查支持换行，拒绝伪造引文、漏读和未知片段", () => {
  assert.deepEqual(quoteRange("第一行\n\n第二行", "第一行 第二行"), { start: 0, end: 8 });
  const units = analysisUnits([source("quote")]);
  const entry = { unitId: units[0].id, summary: "概要", keywords: [], evidence: [{ point: "内容", quote: "这句话不在原文" }] };
  assert.throws(() => validateReadSummaries({ units: [entry] }, units), /引文不在原文/);
  assert.throws(() => validateReadSummaries({ units: [{ ...entry, unitId: "unknown" }] }, units), /未知/);
  assert.throws(() => validateReadSummaries({ units: [{ ...entry, evidence: [] }] }, units), /缺少原文依据/);
});

test("只自动修复未通过的片段，已核对内容立即缓存且不重复阅读", async () => {
  const p = await project(Array.from({ length: 85 }, (_, index) => source(`repair-${index}`, "原文事实与多栏排版。".repeat(30))));
  const log = [], fallback = fakeRunner([]);
  let corrupted = false;
  await generate(p, "draft", undefined, { runner: fakeRunner(log, { read: async (request) => {
    const result = await fallback(request);
    if (!corrupted) {
      corrupted = true;
      result.units[0].evidence[0].quote = "不存在的跨栏拼接引文";
    }
    return result;
  } }) });
  const reads = log.filter((entry) => entry.stage === "read");
  assert.equal(reads.flatMap((entry) => entry.units).length, 86);
  assert.ok(reads.some((entry) => entry.units.length === 1 && entry.prompt.includes("上一次")));
  const retry = [];
  await generate(p, "draft", undefined, { runner: fakeRunner(retry) });
  assert.equal(retry.filter((entry) => entry.stage === "read").length, 0);
});

test("写稿回到相关原文尾部，不把摘要直接塞进正文，来源和单次图片预算保持有效", async () => {
  const text = "开头标记应被省略。" + "背景文字。".repeat(2300) + "真实尾部事实 42，可核对版本与指标口径。";
  const p = await project(Array.from({ length: 12 }, (_, index) => source(`tail-${index}`, text)));
  const log = []; const draft = await generate(p, "draft", undefined, { runner: fakeRunner(log) });
  const final = log.find((entry) => entry.stage === "draft");
  assert.ok(final.prompt.includes("真实尾部事实 42"));
  assert.ok(!final.prompt.includes("摘要数字9999"));
  assert.ok(!final.prompt.includes("开头标记应被省略"));
  assert.ok(final.prompt.includes("/materials/tail-"));
  assert.ok(final.records.every((entry) => entry.content.includes("原文第")));
  assert.ok(draft.slides.every((slide) => slide.sourceIds.every((id) => p.selectedSourceIds.includes(id))));
});

test("多图分批全部分析，图片内容变化使对应缓存失效，最终写稿最多附八图", async () => {
  const originals = [];
  for (let index = 0; index < 10; index++) {
    const filename = path.join(process.env.CONTENT_STUDIO_HOME, `picture-${index}.png`);
    await sharp({ create: { width: 15, height: 15, channels: 3, background: index % 2 ? "#ffffff" : "#eeeeee" } }).png().toFile(filename);
    originals.push(source(`image-${index}`, "", [filename]));
  }
  const p = await project(originals), log = [];
  await generate(p, "draft", undefined, { runner: fakeRunner(log) });
  assert.equal(log.filter((entry) => entry.stage === "read").flatMap((entry) => entry.units).length, 10);
  assert.ok(log.every((entry) => (entry.images || []).length <= 8));
  await sharp({ create: { width: 15, height: 15, channels: 3, background: "#ff0000" } }).png().toFile(p.sources[0].images[0]);
  const changed = []; await generate(p, "draft", undefined, { runner: fakeRunner(changed) });
  assert.deepEqual(changed.filter((entry) => entry.stage === "read").flatMap((entry) => entry.units.map((unit) => unit.sourceId)), ["image-0"]);
  assert.equal(changed.find((entry) => entry.stage === "draft").images.length, 8);
});

test("停止后不会提交大纲，完成的缓存可在下一次继续使用", async () => {
  const p = await project(Array.from({ length: 100 }, (_, index) => source(`cancel-${index}`, "停止测试内容。".repeat(120))));
  const controller = new AbortController(), log = [];
  await assert.rejects(generate(p, "draft", controller.signal, { runner: fakeRunner(log), onProgress: async (progress) => { if (progress.phase === "reading" && progress.completed > 0) controller.abort(); } }));
  assert.equal(log.filter((entry) => entry.stage === "draft").length, 0);
  const retry = [], progress = []; await generate(p, "draft", undefined, { runner: fakeRunner(retry), onProgress: async (entry) => progress.push(entry) });
  assert.ok(progress.some((entry) => entry.cached > 0));
  assert.ok(retry.filter((entry) => entry.stage === "read").flatMap((entry) => entry.units).length < 100);
});

test("统一预检在启动任务前拒绝空选择，公开指标与后台计划完全一致", async () => {
  const p = await project([source("preflight-a"), source("preflight-b"), source("preflight-c"), source("preflight-d"), source("preflight-e")]);
  const publicProject = await action("get", { id: p.id });
  const plan = await action("preflight", { id: p.id });
  assert.deepEqual(analysisPlan(publicProject.sources, publicProject.selectedSourceIds), plan);
  assert.equal(plan.strategy, "batched");
  const cleared = await action("configure", { id: p.id, revision: publicProject.revision, selectedSourceIds: [] });
  await assert.rejects(action("outline_generate", { id: p.id, revision: cleared.revision }), /至少选择/);
  assert.equal((await loadProject(p.id)).job, null);
});

async function fakeExecutable() {
  const filename = path.join(process.env.CONTENT_STUDIO_HOME, 'fake-codex.cjs');
  await fs.writeFile(filename, `#!/usr/bin/env node
const fs = require('node:fs');
if(process.argv.includes('login')){console.log('Logged in');process.exit(0);}
let prompt='';process.stdin.on('data',chunk=>prompt+=chunk);process.stdin.on('end',async()=>{
 const arg=name=>process.argv[process.argv.indexOf(name)+1];
 const schema=JSON.parse(fs.readFileSync(arg('--output-schema'),'utf8'));
 const payload=JSON.parse((/<(?:source_material|reading_notes)>\\s*([\\s\\S]*?)\\s*<\\/(?:source_material|reading_notes)>/.exec(prompt)||[])[1]||'[]');
 if(process.env.STUDIO_TEST_DELAY)await new Promise(resolve=>setTimeout(resolve,Number(process.env.STUDIO_TEST_DELAY)));
 let result;
 if(schema.properties.mode)result={mode:"comprehensive",queries:[],targetCount:24};
 else if(schema.properties.units)result={units:payload.map(unit=>({unitId:unit.unitId,summary:'真实原文概要',keywords:['语义层'],evidence:[{point:'有原文依据的事实',quote:unit.content.slice(0,80)}]}))};
 else if(schema.properties.choices)result={choices:[...new Set(payload.map(item=>item.sourceId))].slice(0,24).map(sourceId=>({sourceId,priority:5,reason:'与选题相关'}))};
 else if(schema.properties.pages)result={pages:[0,1,2].map(()=>({expression:'editorial',visual:'清晰的信息层级'}))};
 else {const ids=payload.map(item=>item.id);result={title:'语义层实践',alternatives:[],body:'从原文核对指标。',tags:['数据分析'],slides:[0,1,2].map(i=>({kind:i?'content':'cover',title:'第'+i+'页',body:'原文资料内容',note:'',sourceIds:ids.slice(0,2),imageSourceId:null}))};}
 fs.writeFileSync(arg('--output-last-message'),JSON.stringify(result));
});
`, { mode: 0o700 });
  return filename;
}
async function waitForJob(id, predicate) {
  for (let index = 0; index < 300; index++) {
    const p = await loadProject(id);
    if (predicate(p)) return p;
    await new Promise(resolve => setTimeout(resolve, 15));
  }
  throw new Error('任务没有在预期时间内更新');
}

test("真实服务任务持久化阅读进度、停止不覆盖结果，重试复用缓存并完成大纲", async () => {
  const p = await project(Array.from({ length: 95 }, (_, index) => source(`job-${index}`, '语义层评测与业务指标。'.repeat(100))));
  const previous = process.env.CODEX_BIN;
  process.env.CODEX_BIN = await fakeExecutable(); process.env.STUDIO_TEST_DELAY = '180';
  try {
    const start = await action('outline_generate', { id: p.id, revision: p.revision });
    assert.equal(start.job.plan.strategy, 'batched');
    await waitForJob(p.id, (entry) => entry.job?.progress?.completed > 0);
    const latest = await loadProject(p.id);
    const stopped = await action('cancel', { id: p.id, jobId: latest.job.id, revision: latest.revision });
    assert.equal(stopped.job.status, 'cancelled');
    await new Promise(resolve => setTimeout(resolve, 150));
    assert.equal((await loadProject(p.id)).job.status, 'cancelled');
    assert.equal((await loadProject(p.id)).outline, undefined);
    process.env.STUDIO_TEST_DELAY = '0';
    const retry = await action('outline_generate', { id: p.id, revision: (await loadProject(p.id)).revision });
    assert.equal(retry.job.status, 'running');
    const finished = await waitForJob(p.id, (entry) => ['completed', 'failed'].includes(entry.job?.status));
    assert.equal(finished.job.status, 'completed', finished.job.error);
    assert.equal(finished.outline.pages.length, 3);
    assert.ok(finished.job.progress.cached > 0);
    assert.equal(finished.selectedSourceIds.length, 95);
  } finally {
    delete process.env.STUDIO_TEST_DELAY;
    if(previous===undefined)delete process.env.CODEX_BIN;else process.env.CODEX_BIN=previous;
  }
});
