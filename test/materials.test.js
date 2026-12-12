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
const paragraph = "An enterprise semantic layer standardizes business metrics and data mappings. Evaluate accuracy, business coverage and explainability.".repeat(40);
const html = `<html><head><title>Business semantic layers</title><meta property="article:published_time" content="2026-09-10"></head><body><nav>SKIP_NAVIGATION_TEXT</nav><article><h1>Business semantic layers</h1><p>${paragraph}</p></article><script>malicious()</script></body></html>`;

test("Web import extracts readable text, title and date and rejects sign-in and verification pages", () => {
  const page = extractWebPage(html, "https://example.org/article");
  assert.equal(page.title, "Business semantic layers");
  assert.equal(page.publishedAt, "2026-09-10");
  assert.ok(page.content.includes(paragraph));
  assert.doesNotMatch(page.content, /malicious|\u5bfc\u822a/);
  assert.throws(() => extractWebPage("<html><body>\u626b\u7801\u767b\u5f55\u540e\u67e5\u770b\u6b63\u6587</body></html>", "https://example.org/login"), {message:"web_page_has_no_readable_text"});
  assert.throws(() => extractWebPage(`<html><body><main>Verify you are human ${"\u9a8c\u8bc1".repeat(100)}</main></body></html>`, "https://example.org/check"), {message:"web_page_has_no_readable_text"});
});

test("Web import rejects unsupported schemes, credentials, private and reserved addresses", async () => {
  for (const url of ["file:///etc/passwd", "javascript:alert(1)", "https://user:pass@example.com", "https://example.com:8080"]) assert.throws(() => normalizeUrl(url));
  for (const address of ["127.0.0.1", "10.0.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "::1", "::ffff:127.0.0.1", "fc00::1", "2001:db8::1", "224.0.0.1", "0.0.0.0"]) assert.equal(publicAddress(address), false, address);
  assert.equal(publicAddress("8.8.8.8"), true);
  for (const url of ["http://127.0.0.1", "http://10.0.0.1", "https://[::1]", "https://localhost", "https://local.internal"]) await assert.rejects(resolvePublicUrl(url), /public_web_url_required|web_url_address_not_public/);
  assert.equal(normalizeUrl("https://example.org/a?utm_source=x&x=1#anchor"), "https://example.org/a?x=1");
});

test("Mixed web reads deduplicate links, chunk text and retain requested and final URLs", async () => {
  const fetched = [];
  const imported = await importWeb(["https://example.org/a#one", "https://example.org/a?utm_source=z", "https://example.org/failed", "https://example.org/long"], {
    fetcher: async (url) => {
      fetched.push(url);
      if (url.endsWith("failed")) throw new Error("HTTP 403. Paste the article text.");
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

test("Web images become usable sources, while short and unsupported content fail explicitly", async () => {
  const buffer = await sharp({ create: { width: 20, height: 30, channels: 3, background: "#eeeeee" } }).png().toBuffer();
  const imported = await importWeb(["https://example.org/picture"], { fetcher: async (url) => ({ url, buffer, headers: { "content-type": "image/png" } }) });
  assert.equal(imported.sources[0].origin.url, "https://example.org/picture");
  assert.equal(imported.sources[0].images.length, 1);
  assert.equal((await sharp(imported.sources[0].images[0]).metadata()).width, 20);
  await assert.rejects(importWeb(["https://example.org/page"], { fetcher: async (url) => ({ url, buffer: Buffer.from("<html><body>\u8bf7\u767b\u5f55</body></html>"), headers: { "content-type": "text/html" } }) }), /Could not read any web pages/);
});

test("Folder import detects nested Jihu card packages, and skips their internal files in the normal scan", async () => {
  const root = path.join(process.env.CONTENT_STUDIO_HOME, "mixed-folder");
  const card = path.join(root, "nested", "deck");
  await fs.mkdir(path.join(card, "data"), { recursive: true });
  await fs.writeFile(path.join(root, "notes.md"), "Ordinary source material");
  await fs.writeFile(path.join(card, "manifest.json"), JSON.stringify({ name: "Structured deck" }));
  await fs.writeFile(path.join(card, "data/cards.json"), JSON.stringify([{ sn: "1", data: { "\u95ee\u9898": "address", "\u7b54\u6848": "process" } }]));
  const imported = await importLocal([root, card]);
  assert.equal(imported.sources.length, 2);
  assert.equal(imported.sources.filter((source) => source.kind === "card").length, 1);
  assert.ok(imported.sources.some((source) => source.content.includes("Ordinary source")));
  assert.doesNotMatch(imported.sources.map((source) => source.title).join(), /manifest.json|cards.json/);
});

test("Appending web and local materials preserves the project, selections, draft and publish history", async () => {
  const file = path.join(process.env.CONTENT_STUDIO_HOME, "original.md");
  await fs.writeFile(file, "Original local source");
  let project = await action("import", { paths: [file], name: "Mixed sources" });
  const id = project.id, originalId = project.sources[0].id;
  let stored = await loadProject(id);
  stored.draft = { title: "Edited draft" }; stored.topic = "Retained topic"; stored.xhsPublications = [{ taskId: "published-record" }];
  await writeProject(stored); project = await action("get", { id });
  const draft = structuredClone(project.draft), history = structuredClone(project.xhsPublications);
  project = await action("paste_web", { id, revision: project.revision, url: "https://example.org/article", title: "Additional source", text: paragraph });
  assert.equal(project.id, id); assert.equal(project.sources.length, 2);
  assert.ok(project.selectedSourceIds.includes(originalId));
  assert.deepEqual(project.draft, draft); assert.deepEqual(project.xhsPublications, history); assert.equal(project.topic, "Retained topic");
  const before = project.revision;
  project = await action("add_sources", { id, revision: before, paths: [file] });
  assert.equal(project.sources.length, 2); assert.match(project.warnings.join(), /duplicate sources/);
  await assert.rejects(action("paste_web", { id, revision: before, url: "https://example.org/new", text: paragraph }), {message:"project_revision_changed"});
  await action("configure", { id, revision: project.revision, selectedSourceIds: [originalId] });
  assert.deepEqual((await loadProject(id)).selectedSourceIds, [originalId]);
});

async function waitSearch(id) {
  for (let index = 0; index < 100; index++) {
    const task = await loadSearch(id);
    if (task.status !== "running") return task;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("Search task did not finish");
}
const response = { results: [{ title: "First candidate", url: "https://example.org/first", snippet: "Candidate summary", reason: "Relevant", publishedAt: null }, { title: "Second candidate", url: "https://example.org/second", snippet: "Another summary", reason: "Relevant", publishedAt: null }], note: "" };
test("Search results remain standalone until selected and never create a project automatically", async () => {
  const before = await listProjects();
  const started = await startSearch({ query: "Enterprise semantic layer" }, async () => normalizeSearchResults(response));
  assert.equal(started.status, "running");
  assert.equal((await waitSearch(started.id)).status, "completed");
  assert.deepEqual(await listProjects(), before);
  const task = await loadSearch(started.id);
  await assert.rejects(selectedSearchUrls(task.id, []), {message:"select_search_results_to_add"});
  await assert.rejects(selectedSearchUrls(task.id, ["invented"]), {message:"search_results_changed"});
  assert.deepEqual((await selectedSearchUrls(task.id, [task.results[1].id])).urls, ["https://example.org/second"]);
  const normalized = normalizeSearchResults({ ...response, results: [...response.results, { ...response.results[0], url: "javascript:alert(1)" }, { ...response.results[0], url: "https://example.org/first?utm_source=x" }] });
  assert.equal(normalized.results.length, 2);
});

test("Stop or restart ignores late search results and leaves failed requests retryable", async () => {
  let finish;
  const started = await startSearch({ query: "Cancel search" }, () => new Promise((resolve) => { finish = resolve; }));
  await cancelSearch(started.id);
  finish(normalizeSearchResults(response));
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal((await loadSearch(started.id)).status, "cancelled");
  const failed = await startSearch({ query: "Failed search" }, async () => { throw new Error("Network error"); });
  assert.match((await waitSearch(failed.id)).error, /Network error/);
  const id = "11111111-1111-4111-8111-111111111111";
  await atomicJson(path.join(process.env.CONTENT_STUDIO_HOME, "collections", id, "search.json"), { id, status: "running" });
  await recoverSearches();
  assert.equal((await loadSearch(id)).status, "failed");
});


test("Generation receives only selected source text and URLs, excluding unselected text and search snippets", async () => {
  const fake = path.join(process.env.CONTENT_STUDIO_HOME, "codex-fixture");
  const captured = path.join(process.env.CONTENT_STUDIO_HOME, "captured-prompt.txt");
  await fs.writeFile(fake, `#!/usr/bin/env node
const fs = require('node:fs');
let prompt = ''; process.stdin.on('data', chunk => prompt += chunk);
process.stdin.on('end', () => {
 fs.writeFileSync(${JSON.stringify(captured)}, prompt);
 const answer = process.argv[process.argv.indexOf('--output-last-message')+1];
 const schema=JSON.parse(fs.readFileSync(process.argv[process.argv.indexOf('--output-schema')+1],'utf8'));if(schema.properties.mode){fs.writeFileSync(answer,JSON.stringify({mode:'comprehensive',queries:[],targetCount:24}));return;}
 fs.writeFileSync(answer, JSON.stringify({title:'Test',body:'From selected sources',alternatives:[],tags:['Source'],slides:[{kind:'cover',title:'Source',body:'Body',note:'',sourceIds:['chosen'],imageSourceId:null}]}));
});
`, { mode: 0o700 });
  const previous = process.env.CODEX_BIN; process.env.CODEX_BIN = fake;
  try {
    const { generate } = await import("../server/generation.js");
    const project = {
      id: "22222222-2222-4222-8222-222222222222", selectedSourceIds: ["chosen"],
      sources: [
        { id: "chosen", title: "Selected source", content: "Selected original body text", images: [], category: "Web source", origin: { url: "https://example.org/chosen", readStatus: "read" } },
        { id: "unselected", title: "Unselected source", content: "EXCLUDED_FROM_MODEL_UNSELECTED_BODY", images: [], category: "Web source", origin: { url: "https://example.org/unselected" } },
      ], searchCandidates: [{ snippet: "EXCLUDED_FROM_MODEL_CANDIDATE_SUMMARY" }],
    };
    await generate(project, "draft");
    const prompt = await fs.readFile(captured, "utf8");
    assert.match(prompt, /Selected original body text/);
    assert.match(prompt, /https:\/\/example.org\/chosen/);
    assert.doesNotMatch(prompt, /EXCLUDED_FROM_MODEL|unselected/);
  } finally {
    if (previous === undefined) delete process.env.CODEX_BIN; else process.env.CODEX_BIN = previous;
  }
});


test("Removing a source preserves draft citations and images, and restoring allows reselection", async () => {
  const file = path.join(process.env.CONTENT_STUDIO_HOME, "remove-original.md");
  await fs.writeFile(file, "Original cited source to keep");
  let project = await action("import", { paths: [file], name: "Removal and restore" });
  const sourceId = project.sources[0].id;
  let stored = await loadProject(project.id);
  stored.draft = { title: "Retained draft", slides: [{ sourceIds: [sourceId], imageSourceId: null }] };
  stored.topicSourceIds = [sourceId];
  stored.xhsPublications = [{ taskId: "keep-history" }];
  await writeProject(stored); project = await action("get", { id: project.id });
  project = await action("remove_sources", { id: project.id, revision: project.revision, sourceIds: [sourceId] });
  assert.equal(project.sources[0].archived, true);
  assert.equal(project.selectedSourceIds.length, 0);
  assert.deepEqual(project.topicSourceIds, []);
  assert.equal(project.draft.slides[0].sourceIds[0], sourceId);
  assert.equal(project.xhsPublications[0].taskId, "keep-history");
  await assert.rejects(action("configure", { id: project.id, revision: project.revision, selectedSourceIds: [sourceId] }), {message:"unknown_selected_source"});
  project = await action("restore_sources", { id: project.id, revision: project.revision, sourceIds: [sourceId] });
  assert.equal(project.sources[0].archived, false); assert.deepEqual(project.selectedSourceIds, [sourceId]);
  project = await action("remove_sources", { id: project.id, revision: project.revision, sourceIds: [sourceId] });
  project = await action("add_sources", { id: project.id, revision: project.revision, paths: [file] });
  assert.equal(project.sources.length, 1); assert.equal(project.sources[0].archived, false); assert.deepEqual(project.selectedSourceIds, [sourceId]);
});

test("Chunked upload preserves the card package directory and rejects invalid paths, limits and incomplete data", async () => {
  for (const bad of ["../secret.md", "/etc/passwd", "a/../../secret", "a/.hidden", "a\\bad"]) {
    await assert.rejects(action("upload_begin", { files: [{ path: bad, size: 1 }] }), {message:"invalid_upload_relative_path"});
  }
  await assert.rejects(action("upload_begin", { files: [{ path: "huge.pdf", size: 101 * 1024 * 1024 }] }), /100 MB/);
  const files = [
    { path: "deck/manifest.json", content: JSON.stringify({ name: "Dropped deck" }) },
    { path: "deck/data/cards.json", content: JSON.stringify([{ sn: "1", data: { "\u95ee\u9898": "Semantic layer", "\u7b54\u6848": "Standard business definitions" } }]) },
  ].map((file) => ({ ...file, buffer: Buffer.from(file.content) }));
  const { uploadId } = await action("upload_begin", { files: files.map((file) => ({ path: file.path, size: file.buffer.length })) });
  await assert.rejects(action("upload_finish", { uploadId }), {message:"file_upload_incomplete"});
  await assert.rejects(action("upload_chunk", { uploadId, path: files[0].path, offset: 1, data: "YQ==" }), {message:"file_upload_chunk_out_of_order"});
  for (const file of files) await action("upload_chunk", { uploadId, path: file.path, offset: 0, data: file.buffer.toString("base64") });
  const importedPaths = await action("upload_finish", { uploadId });
  const project = await action("import", { paths: importedPaths.paths });
  assert.equal(project.sources.length, 1); assert.equal(project.sources[0].kind, "card");
  assert.equal(project.sources[0].origin.packageName, "Dropped deck");
  const cancel = await action("upload_begin", { files: [{ path: "cancel.md", size: 3 }] });
  await action("upload_cancel", cancel);
  await assert.rejects(action("upload_finish", cancel), {message:"file_upload_expired"});
});
