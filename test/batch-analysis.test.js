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
function source(id, content = "Metric v1.".repeat(2500), images = []) {
  return { id, title: `Source ${id}`, content, images, category: "Test source", origin: { path: `/materials/${id}.md` } };
}
async function project(sources, extras = {}) {
  const p={ ...await createProject({ mode: "local", sources, inputPaths: [], packages: [], warnings: [] }, "Batch reading test"), topic: "Key tail metrics and semantic layers", audience: "Data analysts", brief: "Use verifiable facts", ...extras };await writeProject(p);return p;
}
function fakeRunner(log, overrides = {}) {
  return async (request) => {
    log.push(request);
    if (overrides[request.stage]) return overrides[request.stage](request);
    if (request.stage === "material-intent") return {mode:"comprehensive",queries:[],targetCount:24};
    if (request.stage === "read") return { units: request.units.map((unit) => ({ unitId: unit.id, summary: "Summary only. Do not use example figure 9999 in the draft.", keywords: ["Semantic layer", "metrics"], evidence: [{ point: "Key tail metrics", quote: unit.content.slice(-100) }] })) };
    const ids = [...new Set(request.records.flatMap((record) => record.sourceIds || [record.sourceId || record.id]))];
    if (request.stage === "locate") return { choices: ids.slice(0, 24).map((sourceId) => ({ sourceId, priority: 5, reason: "Contains relevant metrics" })) };
    return { title: "Semantic layer practices", alternatives: [], body: "Verify key metrics in the source.", tags: ["Data analysis"], slides: [0, 1, 2].map((index) => ({ kind: index ? "content" : "cover", title: `Source metric ${index}`, body: "Verified tail fact 42", note: "Check metric definitions", sourceIds: ids.slice(0, 2), imageSourceId: null })) };
  };
}

test("Browser and server use the same budget for metadata, long sections, images and pages", () => {
  const sources = [source("long", "\u4e2d🙂\u6587\n\\\"".repeat(18000)), source("pictures", "", Array.from({ length: 19 }, (_, index) => `/image/${index}.png`))];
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

test("Reading covers over 120,000 characters and 80 records while excluding unselected sources", async () => {
  const sources = Array.from({ length: 90 }, (_, index) => source(`chosen-${index}`, `Fact ${index}.`.repeat(280)));
  sources.push(source("unselected", "UNSELECTED_PRIVATE_MATERIAL"));
  const p = await project(sources); p.selectedSourceIds = sources.slice(0, 90).map((entry) => entry.id);
  const log = [], progress = [];
  const result = await generate(p, "draft", undefined, { runner: fakeRunner(log), onProgress: async (value) => progress.push(value) });
  assert.equal(result.slides.length, 3);
  const read = log.filter((entry) => entry.stage === "read").flatMap((entry) => entry.units);
  assert.equal(read.length, 90); assert.equal(new Set(read.map((entry) => entry.sourceId)).size, 90);
  assert.ok(log.every((entry) => entry.prompt.length <= analysisLimits.characters && (entry.images || []).length <= 8));
  assert.ok(log.every((entry) => !entry.prompt.includes("UNSELECTED_PRIVATE_MATERIAL")));
  assert.ok(progress.some((entry) => entry.phase === "reading" && entry.completed === 90));
});

test("Reading notes are cached by source content and reused after a brief change", async () => {
  const p = await project([source("a"), source("b"), source("c"), source("d"), source("e")]);
  const first = []; await generate(p, "draft", undefined, { runner: fakeRunner(first) });
  assert.ok(first.some((entry) => entry.stage === "read"));
  p.brief = "New brief: compare implementation costs";
  const second = [], progress = []; await generate(p, "draft", undefined, { runner: fakeRunner(second), onProgress: async (value) => progress.push(value) });
  assert.equal(second.filter((entry) => entry.stage === "read").length, 0);
  assert.ok(second.some((entry) => entry.prompt.includes(p.brief)));
  assert.ok(progress.some((entry) => entry.cached === analysisUnits(p.sources).length));
  p.sources[0].content = "New fact: implementation costs 42.".repeat(2000);
  const third = []; await generate(p, "draft", undefined, { runner: fakeRunner(third) });
  assert.deepEqual([...new Set(third.filter((entry) => entry.stage === "read").flatMap((entry) => entry.units.map((unit) => unit.sourceId)))], ["a"]);
});

test("A failed batch blocks the outline, and retry reuses completed batches", async () => {
  const p = await project(Array.from({ length: 90 }, (_, index) => source(`part-${index}`, `Verifiable fact ${index}.`.repeat(100))));
  let failed = false;
  const log = [], fallback = fakeRunner([]);
  await assert.rejects(generate(p, "draft", undefined, { runner: fakeRunner(log, { read: async (request) => {
    if (request.units.some((unit) => unit.sourceId === 'part-0')) { failed = true; return { units: [] }; }
    return fallback(request);
  } }) }), {message:"retry_incomplete_material_reading"});
  assert.equal(log.filter((entry) => entry.stage === "draft").length, 0);
  const retry = []; await generate(p, "draft", undefined, { runner: fakeRunner(retry) });
  const reread = retry.filter((entry) => entry.stage === "read").flatMap((entry) => entry.units);
  assert.ok(reread.length > 0 && reread.length < 90);
  assert.equal(reread.length, log.find((entry) => entry.stage === "read").units.length);
});

test("Quote checking handles line breaks and rejects fabricated evidence and unknown segments", () => {
  assert.deepEqual(quoteRange("one\n\ntwo", "one two"), { start: 0, end: 8 });
  const units = analysisUnits([source("quote")]);
  const entry = { unitId: units[0].id, summary: "Summary", keywords: [], evidence: [{ point: "Content", quote: "This sentence is absent from the source." }] };
  assert.throws(() => validateReadSummaries({ units: [entry] }, units), {message:"analysis_quote_not_in_source"});
  assert.throws(() => validateReadSummaries({ units: [{ ...entry, unitId: "unknown" }] }, units), {message:"analysis_unknown_or_duplicate_segment"});
  assert.throws(() => validateReadSummaries({ units: [{ ...entry, evidence: [] }] }, units), {message:"analysis_missing_evidence"});
});

test("Repair retries only invalid segments and caches each verified segment", async () => {
  const p = await project(Array.from({ length: 85 }, (_, index) => source(`repair-${index}`, "Original facts in a multicolumn layout.".repeat(30))));
  const log = [], fallback = fakeRunner([]);
  let corrupted = false;
  await generate(p, "draft", undefined, { runner: fakeRunner(log, { read: async (request) => {
    const result = await fallback(request);
    if (!corrupted) {
      corrupted = true;
      result.units[0].evidence[0].quote = "Fabricated quote spanning columns";
    }
    return result;
  } }) });
  const reads = log.filter((entry) => entry.stage === "read");
  assert.equal(reads.flatMap((entry) => entry.units).length, 86);
  assert.ok(reads.some((entry) => entry.units.length === 1 && entry.prompt.includes("Previous evidence checks failed")));
  const retry = [];
  await generate(p, "draft", undefined, { runner: fakeRunner(retry) });
  assert.equal(retry.filter((entry) => entry.stage === "read").length, 0);
});

test("Drafting uses evidence near the end of the source and respects source and image budgets", async () => {
  const text = "START_MARKER_SHOULD_BE_EXCLUDED" + "Context.".repeat(2300) + "Verified tail fact 42, with verifiable dates and metric definitions.";
  const p = await project(Array.from({ length: 12 }, (_, index) => source(`tail-${index}`, text)));
  const log = []; const draft = await generate(p, "draft", undefined, { runner: fakeRunner(log) });
  const final = log.find((entry) => entry.stage === "draft");
  assert.ok(final.prompt.includes("Verified tail fact 42"));
  assert.ok(!final.prompt.includes("example figure 9999"));
  assert.ok(!final.prompt.includes("START_MARKER_SHOULD_BE_EXCLUDED"));
  assert.ok(final.prompt.includes("/materials/tail-"));
  assert.ok(final.records.every((entry) => entry.content.includes("[Original text, characters")));
  assert.ok(draft.slides.every((slide) => slide.sourceIds.every((id) => p.selectedSourceIds.includes(id))));
});

test("All images are read in batches, changed images invalidate their cache, and drafting uses at most eight", async () => {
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

test("Cancelling prevents outline creation and preserves completed reading results", async () => {
  const p = await project(Array.from({ length: 100 }, (_, index) => source(`cancel-${index}`, "Cancellation fixture.".repeat(120))));
  const controller = new AbortController(), log = [];
  await assert.rejects(generate(p, "draft", controller.signal, { runner: fakeRunner(log), onProgress: async (progress) => { if (progress.phase === "reading" && progress.completed > 0) controller.abort(); } }));
  assert.equal(log.filter((entry) => entry.stage === "draft").length, 0);
  const retry = [], progress = []; await generate(p, "draft", undefined, { runner: fakeRunner(retry), onProgress: async (entry) => progress.push(entry) });
  assert.ok(progress.some((entry) => entry.cached > 0));
  assert.ok(retry.filter((entry) => entry.stage === "read").flatMap((entry) => entry.units).length < 100);
});

test("Preflight rejects an empty selection and matches browser metrics", async () => {
  const p = await project([source("preflight-a"), source("preflight-b"), source("preflight-c"), source("preflight-d"), source("preflight-e")]);
  const publicProject = await action("get", { id: p.id });
  const plan = await action("preflight", { id: p.id });
  assert.deepEqual(analysisPlan(publicProject.sources, publicProject.selectedSourceIds), plan);
  assert.equal(plan.strategy, "batched");
  const cleared = await action("configure", { id: p.id, revision: publicProject.revision, selectedSourceIds: [] });
  await assert.rejects(action("outline_generate", { id: p.id, revision: cleared.revision }), {message:"analysis_requires_a_source"});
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
 else if(schema.properties.units)result={units:payload.map(unit=>({unitId:unit.unitId,summary:'Source summary',keywords:['Semantic layer'],evidence:[{point:'Fact from the original source',quote:unit.content.slice(0,80)}]}))};
 else if(schema.properties.choices)result={choices:[...new Set(payload.map(item=>item.sourceId))].slice(0,24).map(sourceId=>({sourceId,priority:5,reason:'Relevant to the topic'}))};
 else if(schema.properties.pages)result={pages:[0,1,2].map(()=>({expression:'editorial',visual:'Clear information hierarchy'}))};
 else {const ids=payload.map(item=>item.id);result={title:'Semantic layer practices',alternatives:[],body:'Verify metrics against the original source.',tags:['Data analysis'],slides:[0,1,2].map(i=>({kind:i?'content':'cover',title:'Page '+i,body:'Original source content',note:'',sourceIds:ids.slice(0,2),imageSourceId:null}))};}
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
  throw new Error('The task did not update before the deadline');
}

test("The service persists progress, preserves results on cancellation, and completes the outline on retry", async () => {
  const p = await project(Array.from({ length: 95 }, (_, index) => source(`job-${index}`, 'Business metrics.'.repeat(100))));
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
