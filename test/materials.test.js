import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
process.env.CONTENT_STUDIO_HOME = await fs.mkdtemp(path.join(os.tmpdir(), "studio-materials-"));
const { extractWebPage, importWeb, normalizeUrl, resolvePublicUrl, publicAddress } = await import("../server/web-materials.js");
const { importLocal } = await import("../server/importers.js");
const { action } = await import("../server/service.js");
const { loadProject, writeProject, listProjects, atomicJson } = await import("../server/store.js");
const { startSearch, loadSearch, cancelSearch, selectedSearchUrls, normalizeSearchResults, recoverSearches } = await import("../server/material-search.js");
const paragraph = "企业语义层统一指标口径与数据映射。评测需要覆盖正确性、业务覆盖范围和可解释性。".repeat(40);
const html = `<html><head><title>业务语义层</title><meta property="article:published_time" content="2026-09-10"></head><body><nav>不应作为正文的导航</nav><article><h1>业务语义层</h1><p>${paragraph}</p></article><script>malicious()</script></body></html>`;

test("网页读取提取正文、标题与日期，短登录/验证页不冒充成功", () => {
  const page = extractWebPage(html, "https://example.org/article");
  assert.equal(page.title, "业务语义层");
  assert.equal(page.publishedAt, "2026-09-10");
  assert.ok(page.content.includes(paragraph));
  assert.doesNotMatch(page.content, /malicious|导航/);
  assert.throws(() => extractWebPage("<html><body>扫码登录后查看正文</body></html>", "https://example.org/login"), /没有读到可用正文|需要登录/);
  assert.throws(() => extractWebPage(`<html><body><main>Verify you are human ${"验证".repeat(100)}</main></body></html>`, "https://example.org/check"), /没有读到可用正文/);
});

test("公网读取拒绝非 HTTP、账号、内网/映射地址及保留地址", async () => {
  for (const url of ["file:///etc/passwd", "javascript:alert(1)", "https://user:pass@example.com", "https://example.com:8080"]) assert.throws(() => normalizeUrl(url));
  for (const address of ["127.0.0.1", "10.0.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "::1", "::ffff:127.0.0.1", "fc00::1", "2001:db8::1", "224.0.0.1", "0.0.0.0"]) assert.equal(publicAddress(address), false, address);
  assert.equal(publicAddress("8.8.8.8"), true);
  for (const url of ["http://127.0.0.1", "http://10.0.0.1", "https://[::1]", "https://localhost", "https://local.internal"]) await assert.rejects(resolvePublicUrl(url), /本机|内网|保留/);
  assert.equal(normalizeUrl("https://example.org/a?utm_source=x&x=1#anchor"), "https://example.org/a?x=1");
});

test("多个网页混合成功失败并去重，正文分段且保留原始和最终出处", async () => {
  const fetched = [];
  const imported = await importWeb(["https://example.org/a#one", "https://example.org/a?utm_source=z", "https://example.org/failed", "https://example.org/long"], {
    fetcher: async (url) => {
      fetched.push(url);
      if (url.endsWith("failed")) throw new Error("HTTP 403，请粘贴正文");
      return { buffer: Buffer.from(url.endsWith("long") ? html.replace(paragraph, paragraph.repeat(10)) : html), headers: { "content-type": "text/html; charset=utf-8" }, url: url.endsWith("a") ? "https://example.org/article" : url };
    },
  });
  assert.equal(fetched.length, 3);
  assert.ok(imported.sources.length > 2);
  assert.equal(imported.sources[0].origin.url, "https://example.org/article");
  assert.equal(imported.sources[0].origin.requestedUrl, "https://example.org/a");
  assert.match(imported.warnings.join(), /403/);
  assert.ok(imported.sources.every((source) => source.content.length <= 12000));
});

test("公开在线图片被解码为可用图片素材，短文本与不支持内容明确报错", async () => {
  const buffer = await sharp({ create: { width: 20, height: 30, channels: 3, background: "#eeeeee" } }).png().toBuffer();
  const imported = await importWeb(["https://example.org/picture"], { fetcher: async (url) => ({ url, buffer, headers: { "content-type": "image/png" } }) });
  assert.equal(imported.sources[0].origin.url, "https://example.org/picture");
  assert.equal(imported.sources[0].images.length, 1);
  assert.equal((await sharp(imported.sources[0].images[0]).metadata()).width, 20);
  await assert.rejects(importWeb(["https://example.org/page"], { fetcher: async (url) => ({ url, buffer: Buffer.from("<html><body>请登录</body></html>"), headers: { "content-type": "text/html" } }) }), /没有成功读取网页/);
});

test("本地文件夹自动识别嵌套记乎卡包，与普通文件合并并跳过卡包内部原始文件", async () => {
  const root = path.join(process.env.CONTENT_STUDIO_HOME, "mixed-folder");
  const card = path.join(root, "nested", "卡包");
  await fs.mkdir(path.join(card, "data"), { recursive: true });
  await fs.writeFile(path.join(root, "notes.md"), "普通资料内容");
  await fs.writeFile(path.join(card, "manifest.json"), JSON.stringify({ name: "结构化卡包" }));
  await fs.writeFile(path.join(card, "data/cards.json"), JSON.stringify([{ sn: "1", data: { "问题": "address", "答案": "处理" } }]));
  const imported = await importLocal([root, card]);
  assert.equal(imported.sources.length, 2);
  assert.equal(imported.sources.filter((source) => source.kind === "card").length, 1);
  assert.ok(imported.sources.some((source) => source.content.includes("普通资料")));
  assert.doesNotMatch(imported.sources.map((source) => source.title).join(), /manifest.json|cards.json/);
});

test("追加网页与本地文件保留原项目、选择、稿件和发布记录，重复与过期操作不会覆盖内容", async () => {
  const file = path.join(process.env.CONTENT_STUDIO_HOME, "original.md");
  await fs.writeFile(file, "原本地资料");
  let project = await action("import", { paths: [file], name: "混合资料" });
  const id = project.id, originalId = project.sources[0].id;
  let stored = await loadProject(id);
  stored.draft = { title: "已编辑稿件" }; stored.topic = "保留选题"; stored.xhsPublications = [{ taskId: "published-record" }];
  await writeProject(stored); project = await action("get", { id });
  const draft = structuredClone(project.draft), history = structuredClone(project.xhsPublications);
  project = await action("paste_web", { id, revision: project.revision, url: "https://example.org/article", title: "补充资料", text: paragraph });
  assert.equal(project.id, id); assert.equal(project.sources.length, 2);
  assert.ok(project.selectedSourceIds.includes(originalId));
  assert.deepEqual(project.draft, draft); assert.deepEqual(project.xhsPublications, history); assert.equal(project.topic, "保留选题");
  const before = project.revision;
  project = await action("add_sources", { id, revision: before, paths: [file] });
  assert.equal(project.sources.length, 2); assert.match(project.warnings.join(), /重复/);
  await assert.rejects(action("paste_web", { id, revision: before, url: "https://example.org/new", text: paragraph }), /项目已更新/);
  await action("configure", { id, revision: project.revision, selectedSourceIds: [originalId] });
  assert.deepEqual((await loadProject(id)).selectedSourceIds, [originalId]);
});

async function waitSearch(id) {
  for (let index = 0; index < 100; index++) {
    const task = await loadSearch(id);
    if (task.status !== "running") return task;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("搜索任务未结束");
}
const response = { results: [{ title: "候选一", url: "https://example.org/first", snippet: "候选摘要", reason: "相关", publishedAt: null }, { title: "候选二", url: "https://example.org/second", snippet: "另一个摘要", reason: "相关", publishedAt: null }], note: "" };
test("搜集结果独立存储，不创建项目或自动入选，只有明确选择的候选 ID 可用于读取", async () => {
  const before = await listProjects();
  const started = await startSearch({ query: "企业语义层" }, async () => normalizeSearchResults(response));
  assert.equal(started.status, "running");
  assert.equal((await waitSearch(started.id)).status, "completed");
  assert.deepEqual(await listProjects(), before);
  const task = await loadSearch(started.id);
  await assert.rejects(selectedSearchUrls(task.id, []), /先勾选/);
  await assert.rejects(selectedSearchUrls(task.id, ["invented"]), /已变化/);
  assert.deepEqual((await selectedSearchUrls(task.id, [task.results[1].id])).urls, ["https://example.org/second"]);
  const normalized = normalizeSearchResults({ ...response, results: [...response.results, { ...response.results[0], url: "javascript:alert(1)" }, { ...response.results[0], url: "https://example.org/first?utm_source=x" }] });
  assert.equal(normalized.results.length, 2);
});

test("停止和重启恢复阻止搜集结果晚到后变成成功，候选失败可明确重试", async () => {
  let finish;
  const started = await startSearch({ query: "取消搜集" }, () => new Promise((resolve) => { finish = resolve; }));
  await cancelSearch(started.id);
  finish(normalizeSearchResults(response));
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal((await loadSearch(started.id)).status, "cancelled");
  const failed = await startSearch({ query: "失败搜集" }, async () => { throw new Error("网络错误"); });
  assert.match((await waitSearch(failed.id)).error, /网络错误/);
  const id = "11111111-1111-4111-8111-111111111111";
  await atomicJson(path.join(process.env.CONTENT_STUDIO_HOME, "collections", id, "search.json"), { id, status: "running" });
  await recoverSearches();
  assert.equal((await loadSearch(id)).status, "failed");
});


test("生成仅收到素材清单中勾选的正文及网页出处，不收到未选正文或搜索摘要", async () => {
  const fake = path.join(process.env.CONTENT_STUDIO_HOME, "codex-fixture");
  const captured = path.join(process.env.CONTENT_STUDIO_HOME, "captured-prompt.txt");
  await fs.writeFile(fake, `#!/usr/bin/env node
const fs = require('node:fs');
let prompt = ''; process.stdin.on('data', chunk => prompt += chunk);
process.stdin.on('end', () => {
 fs.writeFileSync(${JSON.stringify(captured)}, prompt);
 const answer = process.argv[process.argv.indexOf('--output-last-message')+1];
 const schema=JSON.parse(fs.readFileSync(process.argv[process.argv.indexOf('--output-schema')+1],'utf8'));if(schema.properties.mode){fs.writeFileSync(answer,JSON.stringify({mode:'comprehensive',queries:[],targetCount:24}));return;}
 fs.writeFileSync(answer, JSON.stringify({title:'测试',body:'来自已选资料',alternatives:[],tags:['资料'],slides:[{kind:'cover',title:'资料',body:'正文',note:'',sourceIds:['chosen'],imageSourceId:null}]}));
});
`, { mode: 0o700 });
  const previous = process.env.CODEX_BIN; process.env.CODEX_BIN = fake;
  try {
    const { generate } = await import("../server/generation.js");
    const project = {
      id: "22222222-2222-4222-8222-222222222222", selectedSourceIds: ["chosen"],
      sources: [
        { id: "chosen", title: "已选资料", content: "明确选中的真实正文", images: [], category: "网页素材", origin: { url: "https://example.org/chosen", readStatus: "read" } },
        { id: "unselected", title: "未选资料", content: "不可进入模型的未选正文", images: [], category: "网页素材", origin: { url: "https://example.org/unselected" } },
      ], searchCandidates: [{ snippet: "不可进入模型的候选摘要" }],
    };
    await generate(project, "draft");
    const prompt = await fs.readFile(captured, "utf8");
    assert.match(prompt, /明确选中的真实正文/);
    assert.match(prompt, /https:\/\/example.org\/chosen/);
    assert.doesNotMatch(prompt, /不可进入模型|unselected/);
  } finally {
    if (previous === undefined) delete process.env.CODEX_BIN; else process.env.CODEX_BIN = previous;
  }
});


test("移除资料保留原稿引用与图片，恢复和重新添加都能重新选中，归档内容不能直接配置为已选", async () => {
  const file = path.join(process.env.CONTENT_STUDIO_HOME, "remove-original.md");
  await fs.writeFile(file, "需要保留引用的原文资料");
  let project = await action("import", { paths: [file], name: "移除恢复验证" });
  const sourceId = project.sources[0].id;
  let stored = await loadProject(project.id);
  stored.draft = { title: "稿件保留", slides: [{ sourceIds: [sourceId], imageSourceId: null }] };
  stored.topicSourceIds = [sourceId];
  stored.xhsPublications = [{ taskId: "keep-history" }];
  await writeProject(stored); project = await action("get", { id: project.id });
  project = await action("remove_sources", { id: project.id, revision: project.revision, sourceIds: [sourceId] });
  assert.equal(project.sources[0].archived, true);
  assert.equal(project.selectedSourceIds.length, 0);
  assert.deepEqual(project.topicSourceIds, []);
  assert.equal(project.draft.slides[0].sourceIds[0], sourceId);
  assert.equal(project.xhsPublications[0].taskId, "keep-history");
  await assert.rejects(action("configure", { id: project.id, revision: project.revision, selectedSourceIds: [sourceId] }), /未知素材/);
  project = await action("restore_sources", { id: project.id, revision: project.revision, sourceIds: [sourceId] });
  assert.equal(project.sources[0].archived, false); assert.deepEqual(project.selectedSourceIds, [sourceId]);
  project = await action("remove_sources", { id: project.id, revision: project.revision, sourceIds: [sourceId] });
  project = await action("add_sources", { id: project.id, revision: project.revision, paths: [file] });
  assert.equal(project.sources.length, 1); assert.equal(project.sources[0].archived, false); assert.deepEqual(project.selectedSourceIds, [sourceId]);
});

test("拖入的文件分块接收，保留目录结构识别卡包；拒绝路径越界、超量和不完整数据", async () => {
  for (const bad of ["../secret.md", "/etc/passwd", "a/../../secret", "a/.hidden", "a\\bad"]) {
    await assert.rejects(action("upload_begin", { files: [{ path: bad, size: 1 }] }), /路径无效/);
  }
  await assert.rejects(action("upload_begin", { files: [{ path: "huge.pdf", size: 101 * 1024 * 1024 }] }), /100 MB/);
  const files = [
    { path: "卡包/manifest.json", content: JSON.stringify({ name: "拖入卡包" }) },
    { path: "卡包/data/cards.json", content: JSON.stringify([{ sn: "1", data: { "问题": "语义层", "答案": "统一业务定义" } }]) },
  ].map((file) => ({ ...file, buffer: Buffer.from(file.content) }));
  const { uploadId } = await action("upload_begin", { files: files.map((file) => ({ path: file.path, size: file.buffer.length })) });
  await assert.rejects(action("upload_finish", { uploadId }), /尚未接收完整/);
  await assert.rejects(action("upload_chunk", { uploadId, path: files[0].path, offset: 1, data: "YQ==" }), /顺序不一致/);
  for (const file of files) await action("upload_chunk", { uploadId, path: file.path, offset: 0, data: file.buffer.toString("base64") });
  const importedPaths = await action("upload_finish", { uploadId });
  const project = await action("import", { paths: importedPaths.paths });
  assert.equal(project.sources.length, 1); assert.equal(project.sources[0].kind, "card");
  assert.equal(project.sources[0].origin.packageName, "拖入卡包");
  const cancel = await action("upload_begin", { files: [{ path: "cancel.md", size: 3 }] });
  await action("upload_cancel", cancel);
  await assert.rejects(action("upload_finish", cancel), /已过期/);
});
