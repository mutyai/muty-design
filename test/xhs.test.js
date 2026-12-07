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
<button class="creator-tab">上传图文</button>
<input type="file" class="upload-input" accept="image/*" multiple hidden>
<section id="editor" hidden><div class="img-preview-area"></div>
<input placeholder="填写标题" maxlength="20">
<div class="tiptap ProseMirror" contenteditable="true"></div>
<button id="publish">发布</button></section>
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
if(new URL(location).searchParams.has('existing')) {document.querySelector('#editor').hidden=false;document.querySelector('input[placeholder]').value='已有手动稿件';}
if(new URL(location).searchParams.has('switch-tab')) {
  document.querySelector('input[type=file]').accept='video/*';
  const fake=document.createElement('button');fake.textContent='上传图文';fake.style='position:absolute;left:-10000px;top:0';
  document.body.prepend(fake); window.tabClicks=0;
  document.querySelector('.creator-tab').onclick=()=>{window.tabClicks++;document.querySelector('input[type=file]').accept='image/*'};
}
if(new URL(location).searchParams.has('overlap')) {
  document.querySelector('input[type=file]').accept='video/*';
  const covered=document.querySelector('.creator-tab');
  covered.style='position:absolute;left:40px;top:20px;width:150px;height:40px';
  covered.onclick=()=>{throw new Error('不能点击被遮挡的标签')};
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
const copy = { title: "每天记住三个知识点", body: "第一段\n\n第二段\n#学习" };

test("真实浏览器有序上传并回读多段文案，最终按钮完全交给用户", async () => {
  const page = await fixture();
  const states = [];
  const result = await fillXhsComposer(page, { ...copy, images: await images() }, {
    origin, onProgress: async (status) => states.push(status), uploadTimeout: 3000,
  });
  assert.equal(result.manualPublishRequired, true);
  assert.equal(result.imageCount, 3);
  assert.deepEqual(await page.evaluate(() => window.fileNames), ["01.png", "02.png", "03.png"]);
  assert.equal(await page.locator('input[placeholder]').inputValue(), copy.title);
  assert.deepEqual((await page.locator('[contenteditable]').innerText()).split(/\n+/), ["第一段", "第二段", "#学习"]);
  assert.match(await page.locator('[contenteditable]').innerText(), /第一段\n\n/);
  assert.ok((await page.evaluate(() => window.events)).some((text) => text.includes("第二段")));
  assert.deepEqual(states, ["uploading", "filling"]);
  assert.equal(await page.evaluate(() => window.publishClicks), 0);
  assert.equal(uploads.filter((request) => request.url === "/submit").length, 0);
  const upload = uploads.at(-1).content;
  assert.ok(upload.indexOf('filename="01.png"') < upload.indexOf('filename="02.png"'));
  assert.ok(upload.indexOf('filename="02.png"') < upload.indexOf('filename="03.png"'));
  const requestCount = uploads.length;
  await assert.rejects(fillXhsComposer(page, { ...copy, images: await images() }, { origin }), /已有未处理/);
  assert.equal(uploads.length, requestCount, "重复点击不能重新上传");
  await page.close();
});

test("已有人工文案保留；取消等待登录不上传；上传不完整不能报告准备成功", async () => {
  const existing = await fixture("?existing");
  const files = await images();
  const initial = uploads.length;
  await assert.rejects(fillXhsComposer(existing, { ...copy, images: files }, { origin }), /已有未处理/);
  assert.equal(await existing.locator('input[placeholder]').inputValue(), "已有手动稿件");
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
  await assert.rejects(fillXhsComposer(incomplete, { ...copy, images: files }, { origin, uploadTimeout: 800 }), /未能确认全部图片/);
  assert.equal(await incomplete.locator('input[placeholder]').inputValue(), "");
  assert.equal(await incomplete.evaluate(() => window.publishClicks), 0);
  await incomplete.close();
});

test("同名入口位于屏幕外时，选择可操作的图文入口", async () => {
  const page = await fixture("?switch-tab");
  await fillXhsComposer(page, { ...copy, images: await images() }, { origin, uploadTimeout: 3000 });
  assert.equal(await page.evaluate(() => window.tabClicks), 1);
  assert.equal(await page.evaluate(() => window.publishClicks), 0);
  await page.close();
});

test("两个同名图文标签重叠时点击最上层，等待图片入口出现后再上传", async () => {
  const page = await fixture("?overlap");
  try {
    await fillXhsComposer(page, { ...copy, images: await images() }, { origin, loginTimeout: 2500, uploadTimeout: 3000 });
    assert.equal(await page.evaluate(() => window.tabClicks), 1);
    assert.deepEqual(await page.evaluate(() => window.fileNames), ["01.png", "02.png", "03.png"]);
    assert.equal(await page.evaluate(() => window.publishClicks), 0);
  } finally { await page.close(); }
});

test("未确认类型的上传入口不能当成图片入口使用", async () => {
  const page = await fixture("?untyped");
  const requestCount = uploads.length;
  try {
    await assert.rejects(fillXhsComposer(page, { ...copy, images: await images() }, {
      origin, loginTimeout: 600,
    }), /等待登录或上传入口超时/);
    assert.equal(uploads.length, requestCount);
  } finally { await page.close(); }
});

test("完整项目准备保存快照、互斥编辑和并发任务，服务重启不会自动重传", async () => {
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
    const project = await createProject({ mode: "local", packages: [], warnings: [], sources: [] }, "发布准备集成测试");
    const draft = {
      title: copy.title, alternatives: [], body: "第一段\n\n第二段", tags: ["学习"],
      slides: Array.from({ length: 3 }, (_, i) => ({ kind: i ? "content" : "cover", title: `第${i + 1}页`, body: "来自本地的图片内容", note: "", sourceIds: [], imageSourceId: null })),
    };
    const edited = await action("edit", { id: project.id, revision: project.revision, draft });
    const started = await action("xhs_prepare", { id: edited.id, revision: edited.revision });
    assert.equal(started.xhsPreparation.status, "rendering");
    await assert.rejects(action("edit", { id: edited.id, draft }), /正在为小红书准备/);
    await assert.rejects(action("xhs_prepare", { id: edited.id }), /正在处理任务/);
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

test("超长标题与正文在任何浏览器操作前拒绝，不静默截断", () => {
  assert.throws(() => validatePublishCopy({ title: "字".repeat(21), body: "正文" }), /1–20/);
  assert.throws(() => validatePublishCopy({ title: "标题", body: "字".repeat(1001) }), /1–1000/);
});

test("检查稿件只读：空白页不等于已发布，其他文案原样保留", async () => {
  const page = await fixture();
  const expected = { ...copy, imageCount: 3 };
  const requestCount = uploads.length;
  try {
    assert.deepEqual(await checkXhsDraft(page, expected, { origin }), { state: "empty" });
    await page.locator("#editor").evaluate((el) => { el.hidden = false; });
    await page.locator('input[placeholder]').fill("另一篇稿件");
    assert.deepEqual(await checkXhsDraft(page, expected, { origin }), { state: "different" });
    assert.equal(await page.locator('input[placeholder]').inputValue(), "另一篇稿件");
    assert.equal(uploads.length, requestCount);
    assert.equal(await page.evaluate(() => window.publishClicks), 0);
    await page.goto(origin + "/login");
    assert.deepEqual(await checkXhsDraft(page, expected, { origin }), { state: "login_required" });
    await page.close();
    assert.deepEqual(await checkXhsDraft(page, expected, { origin }), { state: "unavailable" });
  } finally { if (!page.isClosed()) await page.close(); }
});

test("确认发布持久化，空稿只提示核实，已发布入口转笔记管理且阻止意外重传", async () => {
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
      title: copy.title, alternatives: [], body: "第一段\n\n第二段", tags: ["学习"],
      slides: Array.from({ length: 3 }, () => ({ kind: "content", title: "测试", body: "测试内容", note: "", sourceIds: [], imageSourceId: null })),
    };
    const project = await createProject({ mode: "local", packages: [], warnings: [], sources: [] }, "发布生命周期验证");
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
    await assert.rejects(action("xhs_confirm_published", { id: project.id, revision: checked.project.revision, taskId: "wrong-task" }), /上传记录已变化/);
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
    await assert.rejects(action("xhs_prepare", { id: project.id, revision: reloaded.revision }), /已标记为发布完成/);
    await assert.rejects(action("xhs_prepare", { id: project.id, revision: reloaded.revision, newPublication: true, requireChanges: true }), /当前内容与上次发布一致/);
    assert.equal(uploads.length, count);
    assert.equal(await page.evaluate(() => window.publishClicks), 0);
    const oldPublication = structuredClone(reloaded.xhsPublications[0]);
    const newDraft = structuredClone(draft);
    newDraft.slides[1].body = "新版本的图片页内容";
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

test("笔记管理使用独立标签页，保留原编辑稿且不点击发布", async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const adapter = new XhsBrowser();
  adapter.context = context;
  adapter.page = page;
  await context.route("https://creator.xiaohongshu.com/**", async (route) => route.fulfill({
    contentType: "text/html; charset=utf-8", body: '<meta charset="utf-8"><a href="/manage">笔记管理</a><input placeholder="填写标题" value="">',
  }));
  await page.goto("https://creator.xiaohongshu.com/publish/publish");
  await page.locator('input').fill("保留原编辑稿");
  try {
    const manager = await adapter.openManager();
    assert.notEqual(manager, page);
    assert.match(manager.url(), /\/manage$/);
    assert.equal(await page.locator('input').inputValue(), "保留原编辑稿");
    assert.match(page.url(), /\/publish\/publish$/);
  } finally { await context.close(); }
});
