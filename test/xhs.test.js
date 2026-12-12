import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { chromium } from "playwright";
import sharp from "sharp";

process.env.CONTENT_STUDIO_HOME = await fs.mkdtemp(path.join(os.tmpdir(), "studio-xhs-"));
const { fillXhsComposer, checkXhsDraft, xhsBrowser, publishCopy, validatePublishCopy, XhsBrowser } = await import("../server/xhs-browser.js");
const { createProject, withProject, writeProject, loadProject, recoverJobs, projectDir, atomicJson } = await import("../server/store.js");
const { action } = await import("../server/service.js");
let browser, server, origin;
const uploads = [];
const html = `<!doctype html><meta charset="utf-8"><title>Composer fixture</title>
<button class="creator-tab">\u4e0a\u4f20\u56fe\u6587</button>
<input type="file" class="upload-input" accept="image/*" multiple hidden>
<section id="editor" hidden><div class="img-preview-area"></div>
<input placeholder="\u586b\u5199\u6807\u9898" maxlength="20">
<div class="tiptap ProseMirror" contenteditable="true"></div>
<button id="publish">\u53d1\u5e03</button></section>
<script>
window.publishClicks=0; window.events=[];
document.querySelector('#publish').onclick=()=>{window.publishClicks++;fetch('/submit',{method:'POST'})};
document.querySelector('.upload-input').onchange=async e=>{
  const files=[...e.target.files]; window.fileNames=files.map(f=>f.name);
  const data=new FormData(); files.forEach(f=>data.append('images',f));
  await fetch('/upload',{method:'POST',body:data});
  if(new URL(location).searchParams.has('incomplete')) files.pop();
  document.querySelector('.img-preview-area').innerHTML=files.map(()=>'<div class="pr"><img></div>').join('');
  document.querySelector('#editor').hidden=false;
};
for(const el of document.querySelectorAll('input:not([type=file]),[contenteditable]')) {
  el.oninput=()=>window.events.push(el.value??el.innerText);
  el.onkeydown=e=>{if(e.key==='Enter') document.querySelector('#publish').click()};
}
if(new URL(location).searchParams.has('login')) document.querySelector('input[type=file]').remove();
if(new URL(location).searchParams.has('existing')) {document.querySelector('#editor').hidden=false;document.querySelector('input[placeholder]').value='Existing manual draft';}
if(new URL(location).searchParams.has('switch-tab')) {
  document.querySelector('input[type=file]').accept='video/*';
  const fake=document.createElement('button');fake.textContent='\u4e0a\u4f20\u56fe\u6587';fake.style='position:absolute;left:-10000px;top:0';
  document.body.prepend(fake); window.tabClicks=0;
  document.querySelector('.creator-tab').onclick=()=>{window.tabClicks++;document.querySelector('input[type=file]').accept='image/*'};
}
if(new URL(location).searchParams.has('overlap')) {
  document.querySelector('input[type=file]').accept='video/*';
  const covered=document.querySelector('.creator-tab');
  covered.style='position:absolute;left:40px;top:20px;width:150px;height:40px';
  covered.onclick=()=>{throw new Error('A covered tab should never be clicked')};
  const top=covered.cloneNode(true);top.style.zIndex=2;document.body.append(top);
  window.tabClicks=0;
  top.onclick=()=>{window.tabClicks++;setTimeout(()=>{document.querySelector('input[type=file]').accept='image/*'},200)};
}
if(new URL(location).searchParams.has('untyped')) {
  document.querySelector('input[type=file]').removeAttribute('accept');
  document.querySelector('.creator-tab').remove();
}
</script>`;

before(async () => {
  server = http.createServer(async (req, res) => {
    if (req.url === "/upload" || req.url === "/submit") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      uploads.push({ url: req.url, content: Buffer.concat(chunks).toString("latin1") });
      res.end("ok");
    } else { res.setHeader("Content-Type", "text/html; charset=utf-8"); res.end(html); }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ channel: "chrome", headless: true });
});
after(async () => { await browser?.close(); await new Promise((resolve) => server?.close(resolve)); });

async function fixture(query = "") {
  const page = await browser.newPage();
  await page.goto(origin + "/" + query);
  return page;
}
async function images(count = 3) {
  const directory = await fs.mkdtemp(path.join(process.env.CONTENT_STUDIO_HOME, "images-"));
  const result = [];
  for (let i = 0; i < count; i++) {
    const filename = path.join(directory, `${String(i + 1).padStart(2, "0")}.png`);
    await sharp({ create: { width: 4, height: 4, channels: 3, background: i % 2 ? "#fff" : "#222" } }).png().toFile(filename);
    result.push(filename);
  }
  return result;
}
const copy = { title: "Three daily ideas", body: "First paragraph\n\nSecond paragraph\n#Learning" };

test("Browser uploads are ordered, copy is verified and the user retains control of publishing", async () => {
  const page = await fixture();
  const states = [];
  const result = await fillXhsComposer(page, { ...copy, images: await images() }, {
    origin, onProgress: async (status) => states.push(status), uploadTimeout: 3000,
  });
  assert.equal(result.manualPublishRequired, true);
  assert.equal(result.imageCount, 3);
  assert.deepEqual(await page.evaluate(() => window.fileNames), ["01.png", "02.png", "03.png"]);
  assert.equal(await page.locator('input[placeholder]').inputValue(), copy.title);
  assert.deepEqual((await page.locator('[contenteditable]').innerText()).split(/\n+/), ["First paragraph", "Second paragraph", "#Learning"]);
  assert.match(await page.locator('[contenteditable]').innerText(), /First paragraph\n\n/);
  assert.ok((await page.evaluate(() => window.events)).some((text) => text.includes("Second paragraph")));
  assert.deepEqual(states, ["uploading", "filling"]);
  assert.equal(await page.evaluate(() => window.publishClicks), 0);
  assert.equal(uploads.filter((request) => request.url === "/submit").length, 0);
  const upload = uploads.at(-1).content;
  assert.ok(upload.indexOf('filename="01.png"') < upload.indexOf('filename="02.png"'));
  assert.ok(upload.indexOf('filename="02.png"') < upload.indexOf('filename="03.png"'));
  const requestCount = uploads.length;
  await assert.rejects(fillXhsComposer(page, { ...copy, images: await images() }, { origin }), {message:"xiaohongshu_existing_draft"});
  assert.equal(uploads.length, requestCount, "Repeated clicks should not upload again");
  await page.close();
});

test("Preparation preserves existing copy, handles cancellation, and rejects incomplete uploads", async () => {
  const existing = await fixture("?existing");
  const files = await images();
  const initial = uploads.length;
  await assert.rejects(fillXhsComposer(existing, { ...copy, images: files }, { origin }), {message:"xiaohongshu_existing_draft"});
  assert.equal(await existing.locator('input[placeholder]').inputValue(), "Existing manual draft");
  assert.equal(uploads.length, initial);
  await existing.close();
  const login = await fixture("?login");
  const controller = new AbortController();
  await assert.rejects(fillXhsComposer(login, { ...copy, images: files }, {
    origin, signal: controller.signal,
    onProgress: async (status) => { if (status === "waiting_login") controller.abort(); },
  }), { name: "AbortError" });
  assert.equal(uploads.length, initial);
  await login.close();
  const incomplete = await fixture("?incomplete");
  await assert.rejects(fillXhsComposer(incomplete, { ...copy, images: files }, { origin, uploadTimeout: 800 }), {message:"xiaohongshu_image_upload_not_confirmed"});
  assert.equal(await incomplete.locator('input[placeholder]').inputValue(), "");
  assert.equal(await incomplete.evaluate(() => window.publishClicks), 0);
  await incomplete.close();
});

test("Preparation chooses the actionable tab when a duplicate is offscreen", async () => {
  const page = await fixture("?switch-tab");
  await fillXhsComposer(page, { ...copy, images: await images() }, { origin, uploadTimeout: 3000 });
  assert.equal(await page.evaluate(() => window.tabClicks), 1);
  assert.equal(await page.evaluate(() => window.publishClicks), 0);
  await page.close();
});

test("Preparation clicks the topmost matching tab and waits for the image entry", async () => {
  const page = await fixture("?overlap");
  try {
    await fillXhsComposer(page, { ...copy, images: await images() }, { origin, loginTimeout: 2500, uploadTimeout: 3000 });
    assert.equal(await page.evaluate(() => window.tabClicks), 1);
    assert.deepEqual(await page.evaluate(() => window.fileNames), ["01.png", "02.png", "03.png"]);
    assert.equal(await page.evaluate(() => window.publishClicks), 0);
  } finally { await page.close(); }
});

test("Preparation requires a confirmed image upload entry", async () => {
  const page = await fixture("?untyped");
  const requestCount = uploads.length;
  try {
    await assert.rejects(fillXhsComposer(page, { ...copy, images: await images() }, {
      origin, loginTimeout: 600,
    }), {message:"xiaohongshu_wait_for_upload_entry_timed_out"});
    assert.equal(uploads.length, requestCount);
  } finally { await page.close(); }
});

test("Full preparation saves a snapshot, excludes concurrent edits, and avoids upload on restart", async () => {
  const page = await fixture();
  const originalOpen = xhsBrowser.open;
  xhsBrowser.open = async () => page;
  // Route the adapter's real platform origin to the local composer fixture.
  await page.route("https://creator.xiaohongshu.com/**", async (route) => route.fulfill({ contentType: "text/html", body: html.replace("fetch('/upload'", `fetch('${origin}/upload'`).replace("fetch('/submit'", `fetch('${origin}/submit'`) }));
  await page.goto("https://creator.xiaohongshu.com/publish/publish");
  // Fixture uploads cross origin; allow the test server response to be read.
  await page.route(origin + "/upload", async (route) => {
    uploads.push({ url: "/upload", content: route.request().postDataBuffer().toString("latin1") });
    await route.fulfill({ headers: { "access-control-allow-origin": "*" }, body: "ok" });
  });
  try {
    const project = await createProject({ mode: "local", packages: [], warnings: [], sources: [] }, "Publication preparation test");
    const draft = {
      title: copy.title, alternatives: [], body: "First paragraph\n\nSecond paragraph", tags: ["Learning"],
      slides: Array.from({ length: 3 }, (_, i) => ({ kind: i ? "content" : "cover", title: `Page ${i + 1}`, body: "Artwork from a local source", note: "", sourceIds: [], imageSourceId: null })),
    };
    const edited = await action("edit", { id: project.id, revision: project.revision, draft });
    const started = await action("xhs_prepare", { id: edited.id, revision: edited.revision });
    assert.equal(started.xhsPreparation.status, "rendering");
    await assert.rejects(action("edit", { id: edited.id, draft }), {message:"wait_for_xiaohongshu_preparation"});
    await assert.rejects(action("xhs_prepare", { id: edited.id }), {message:"xiaohongshu_project_busy"});
    let ready;
    for (let i = 0; i < 80; i++) {
      ready = await loadProject(edited.id);
      if (["ready", "failed"].includes(ready.xhsPreparation.status)) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal(ready.xhsPreparation.status, "ready", ready.xhsPreparation.message);
    assert.equal(ready.xhsPreparation.manualPublishRequired, true);
    assert.equal(await page.evaluate(() => window.publishClicks), 0);
    assert.equal(await page.locator('input[placeholder]').inputValue(), draft.title);
    assert.deepEqual((await page.locator('[contenteditable]').innerText()).split(/\n+/), publishCopy(draft).body.split(/\n+/));
    await withProject(edited.id, async (project) => {
      project.xhsPreparation.status = "uploading";
      await writeProject(project);
    });
    const requestCount = uploads.length;
    await recoverJobs();
    assert.equal((await loadProject(edited.id)).xhsPreparation.status, "failed");
    assert.equal(uploads.length, requestCount);
  } finally { xhsBrowser.open = originalOpen; await page.close(); }
});

test("Length validation rejects oversized copy before browser interaction", () => {
  assert.throws(() => validatePublishCopy({ title: "A".repeat(21), body: "Body" }), {message:"xiaohongshu_title_length"});
  assert.throws(() => validatePublishCopy({ title: "Title", body: "A".repeat(1001) }), {message:"xiaohongshu_body_length"});
});

test("Checking a draft is read-only and an empty editor never confirms publication", async () => {
  const page = await fixture();
  const expected = { ...copy, imageCount: 3 };
  const requestCount = uploads.length;
  try {
    assert.deepEqual(await checkXhsDraft(page, expected, { origin }), { state: "empty" });
    await page.locator("#editor").evaluate((el) => { el.hidden = false; });
    await page.locator('input[placeholder]').fill("A different draft");
    assert.deepEqual(await checkXhsDraft(page, expected, { origin }), { state: "different" });
    assert.equal(await page.locator('input[placeholder]').inputValue(), "A different draft");
    assert.equal(uploads.length, requestCount);
    assert.equal(await page.evaluate(() => window.publishClicks), 0);
    await page.goto(origin + "/login");
    assert.deepEqual(await checkXhsDraft(page, expected, { origin }), { state: "login_required" });
    await page.close();
    assert.deepEqual(await checkXhsDraft(page, expected, { origin }), { state: "unavailable" });
  } finally { if (!page.isClosed()) await page.close(); }
});

test("Publication confirmation persists and published drafts open in management without uploading again", async () => {
  const page = await browser.newPage();
  const originalOpen = xhsBrowser.open;
  const originalManager = xhsBrowser.openManager;
  xhsBrowser.open = async () => page;
  let managerOpens = 0;
  xhsBrowser.openManager = async () => { managerOpens++; return page; };
  await page.route("https://creator.xiaohongshu.com/**", async (route) => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto("https://creator.xiaohongshu.com/publish/publish");
  try {
    const draft = {
      title: copy.title, alternatives: [], body: "First paragraph\n\nSecond paragraph", tags: ["Learning"],
      slides: Array.from({ length: 3 }, () => ({ kind: "content", title: "Test", body: "Test content", note: "", sourceIds: [], imageSourceId: null })),
    };
    const project = await createProject({ mode: "local", packages: [], warnings: [], sources: [] }, "Publication lifecycle");
    await action("edit", { id: project.id, revision: project.revision, draft });
    const taskId = "lifecycle-upload";
    const directory = path.join(projectDir(project.id), "xiaohongshu", taskId);
    await fs.mkdir(directory, { recursive: true });
    await atomicJson(path.join(directory, "draft.json"), draft);
    await withProject(project.id, async (current) => {
      current.xhsPreparation = { id: taskId, status: "ready", title: draft.title, imageCount: 3, draftHash: "uploaded-version", manualPublishRequired: true };
      await writeProject(current);
    });
    // Simulate the original uploaded composer without sending any upload.
    await page.locator("#editor").evaluate((el) => { el.hidden = false; });
    await page.locator(".img-preview-area").evaluate((el) => { el.innerHTML = '<div class="pr"></div>'.repeat(3); });
    await page.locator('input[placeholder]').fill(draft.title);
    await page.locator('[contenteditable]').fill(publishCopy(draft).body);
    const matched = await action("xhs_open", { id: project.id });
    assert.equal(matched.project.xhsPreparation.status, "ready");
    assert.equal(matched.project.xhsPreparation.review.state, "matching");
    // A later empty composer may mean published OR cleared; never infer success.
    await page.goto("https://creator.xiaohongshu.com/publish/publish");
    const count = uploads.length;
    const checked = await action("xhs_open", { id: project.id });
    assert.equal(checked.project.xhsPreparation.status, "review_needed");
    assert.equal(checked.project.xhsPreparation.review.state, "empty");
    assert.equal(checked.project.xhsPublications, undefined);
    await assert.rejects(action("xhs_confirm_published", { id: project.id, revision: checked.project.revision, taskId: "wrong-task" }), {message:"xiaohongshu_upload_record_changed"});
    const confirmed = await action("xhs_confirm_published", { id: project.id, revision: checked.project.revision, taskId });
    assert.equal(confirmed.xhsPreparation.status, "published");
    assert.equal(confirmed.xhsPreparation.confirmationSource, "user");
    assert.equal(confirmed.xhsPreparation.manualPublishRequired, false);
    assert.equal(confirmed.xhsPublications.length, 1);
    assert.equal(confirmed.xhsPublications[0].title, draft.title);
    const repeated = await action("xhs_confirm_published", { id: project.id, revision: confirmed.revision, taskId });
    assert.equal(repeated.xhsPublications.length, 1);
    await action("xhs_open", { id: project.id });
    assert.equal(managerOpens, 1);
    await recoverJobs();
    const reloaded = await loadProject(project.id);
    assert.equal(reloaded.xhsPreparation.status, "published");
    await assert.rejects(action("xhs_prepare", { id: project.id, revision: reloaded.revision }), {message:"xiaohongshu_already_published"});
    await assert.rejects(action("xhs_prepare", { id: project.id, revision: reloaded.revision, newPublication: true, requireChanges: true }), {message:"xiaohongshu_no_verified_publication_changes"});
    assert.equal(uploads.length, count);
    assert.equal(await page.evaluate(() => window.publishClicks), 0);
    const oldPublication = structuredClone(reloaded.xhsPublications[0]);
    const newDraft = structuredClone(draft);
    newDraft.slides[1].body = "New content for the artwork page";
    const edited = await action("edit", { id: project.id, revision: reloaded.revision, draft: newDraft });
    assert.equal(edited.xhsPublicationVersion.changed, true);
    const started = await action("xhs_prepare", { id: project.id, revision: edited.revision, newPublication: true, requireChanges: true });
    assert.notEqual(started.xhsPreparation.id, taskId);
    assert.deepEqual(started.xhsPublications, [oldPublication]);
    let ready;
    for (let i = 0; i < 80; i++) {
      ready = await action("get", { id: project.id });
      if (["ready", "failed"].includes(ready.xhsPreparation.status)) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal(ready.xhsPreparation.status, "ready", ready.xhsPreparation.message);
    const newConfirmation = await action("xhs_confirm_published", { id: project.id, revision: ready.revision, taskId: ready.xhsPreparation.id });
    assert.equal(newConfirmation.xhsPublications.length, 2);
    assert.deepEqual(newConfirmation.xhsPublications[0], oldPublication);
    assert.equal(newConfirmation.xhsPublicationVersion.changed, false);
    assert.equal(await page.evaluate(() => window.publishClicks), 0);
  } finally { xhsBrowser.open = originalOpen; xhsBrowser.openManager = originalManager; await page.close(); }
});

test("Notes management opens separately and preserves the original editor without publishing", async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const adapter = new XhsBrowser();
  adapter.context = context;
  adapter.page = page;
  await context.route("https://creator.xiaohongshu.com/**", async (route) => route.fulfill({
    contentType: "text/html; charset=utf-8", body: '<meta charset="utf-8"><a href="/manage">\u7b14\u8bb0\u7ba1\u7406</a><input placeholder="\u586b\u5199\u6807\u9898" value="">',
  }));
  await page.goto("https://creator.xiaohongshu.com/publish/publish");
  await page.locator('input').fill("Keep the original draft");
  try {
    const manager = await adapter.openManager();
    assert.notEqual(manager, page);
    assert.match(manager.url(), /\/manage$/);
    assert.equal(await page.locator('input').inputValue(), "Keep the original draft");
    assert.match(page.url(), /\/publish\/publish$/);
  } finally { await context.close(); }
});
