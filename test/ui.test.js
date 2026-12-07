import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { widgetHtml } from "../server/widget.js";
import http from "node:http";
import { chromium } from "playwright";
import { publicationContentHash, publicationVersion } from "../server/publication-version.js";
import { rememberEdit, historyState, historyTarget, applyHistory } from "../server/edit-history.js";

// Exercise the shipped UI in Chrome without touching the user's projects.
const project = {
  id: "filter-fixture", mode: "jihu", name: "筛选回归测试", revision: 1,
  inputPaths: [], selectedSourceIds: [], topics: [], warnings: [],
  audience: "", brief: "", topic: "",
  sources: Array.from({ length: 47 }, (_, i) => ({
    id: `source-${i}`, title: i < 45 ? `English ${i}` : `国际 ${i}`,
    content: i < 45 ? "English vocabulary" : "国际知识", category: i < 45 ? "英语" : "中文",
    origin: { packageName: "测试卡包" }, images: [],
  })),
};
const projects = new Map([[project.id, project]]);
const calls = [];
const summaries = () => [...projects.values()].map((p) => ({ id: p.id, name: p.name, mode: p.mode, sourceCount: p.sources.length }));
let browser, server, origin;
before(async () => {
  const html = await widgetHtml();
  server = http.createServer(async (req, res) => {
    if (req.url === "/api") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const { action, args = {} } = JSON.parse(raw);
      calls.push({ action, args });
      const current = projects.get(args.id);
      let data;
      if (action === "preview" && current?.failPreview) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "第 1 页内容过长，请缩短正文或拆成两页" }));
        return;
      }
      if (action === "init") data = { projects: summaries(), starterTemplates:[], canvasSupport:req.headers.referer?.includes('work=draft-canvas') ? {templates:[]} : null, dataRoot: "/test", defaultJihuPath: "", codexStatus: "测试" };
      else if (action === "list" || action === "recent_works") data = summaries();
      else if (action === "preview") data = { images: current.draft.slides.map((_, index) => ({ index, dataUrl: "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="108" height="144"><rect width="108" height="144" fill="#edf2e9"/></svg>') })) };
      else if (action === "studio_open") {
        const work = projects.get(args.workId);
        data = args.newWork ? {view:"new"} : work ? { view: "project", workId: work.id, step: work.draft ? (args.step === "export" ? "export" : "canvas") : "idea" } : { view: "works" };
      }
      else {
        if (action === "edit") { rememberEdit(current, args.draft, args.label); current.revision++; }
        if (["undo_edit", "redo_edit", "restore_design"].includes(action)) { applyHistory(current, action, historyTarget(current, action)); current.revision++; }
        if (action === "save_pdf") { current.pdfExportPath = "/test/export/document.pdf"; current.revision++; }
        if (action === "save_pptx") { current.pptxExportPath = "/test/export/document.pptx"; current.revision++; }
        if (action === "save") { current.exportPath = "/test/export"; current.revision++; }
        data = current;
      }
      res.setHeader("Content-Type", "application/json");
      if (data?.id) data = { ...data, editHistory: historyState(data), xhsPublicationVersion: await publicationVersion(data) };
      else if (data?.project) data = { ...data, project: { ...data.project, xhsPublicationVersion: await publicationVersion(data.project) } };
      res.end(JSON.stringify({ data }));
    } else {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(html);
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ channel: "chrome", headless: true });
});
after(async () => { await browser?.close(); await new Promise((resolve) => server?.close(resolve)); });
async function composerFixture() {
  const page = await browser.newPage();
  await page.goto(origin + '/?new=1');
  await page.locator('#creation-idea').waitFor({timeout:8000});
  await page.evaluate(() => { window.originalInput = document.querySelector('#creation-idea'); });
  return page;
}
async function draftFixture(status = "idle", { invalid = false, editor = false, wide = false, canvas = false } = {}) {
  const current = structuredClone(project);
  current.id = canvas ? "draft-canvas" : `draft-${status}`;
  current.name = "发布与导出验证";
  current.draft = {
    title: invalid ? "字".repeat(21) : "三个熟词搭配", body: "先回忆，再核对。", tags: ["学习"], alternatives: [],
    slides: Array.from({ length: 3 }, (_, index) => ({ kind: index ? "content" : "cover", title: `第 ${index + 1} 页`, body: "来自素材的内容", note: "", sourceIds: [], imageSourceId: null })),
  };
  if (wide) {
    current.exportPath = "/test/export";
    for (const slide of current.draft.slides) slide.canvas = { version: 1, width: 1920, height: 1080, objects: [] };
  }
  if (status !== "idle") current.xhsPreparation = { id: `task-${status}`, status, title: current.draft.title, message: status === "failed" ? "locator.click: Timeout 3000ms exceeded. Call log: diagnostic" : "当前准备状态" };
  if (current.xhsPreparation) current.xhsPreparation.contentHash = publicationContentHash(current);
  if (status === "published") current.xhsPublications = [{ ...current.xhsPreparation, taskId: current.xhsPreparation.id }];
  projects.set(current.id, current);
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await page.addInitScript(() => localStorage.setItem('muty-design.language', 'zh-CN'));
  await page.goto(`${origin}/?work=${current.id}&step=canvas`);
  if (!canvas) await page.locator("#to-delivery").waitFor();
  if (!editor) await toDelivery(page);
  return page;
}
async function toDelivery(page) {
  await page.locator("#to-delivery").click();
  await page.locator(".delivery-export-options").waitFor();
}
async function toEditor(page) {
  await page.locator('[data-step="2"]').click();
  await page.locator("#to-delivery:not([disabled])").waitFor();
}

test("发布页先展示稿件和本地导出，再提供四个手动发布入口", async () => {
  const page = await draftFixture("ready");
  try {
    assert.deepEqual(await page.locator(".delivery-summary, .delivery-export-options > section, .delivery-channels").evaluateAll(nodes => nodes.map(node =>
      node.querySelector("h2,h3").textContent)), ["稿件摘要", "导出到本地", "导出成 PDF", "PowerPoint", "手动发布"]);
    assert.equal(await page.locator("#save-pptx").isDisabled(), true);
    assert.equal(await page.locator(".summary-copy #copy-text").count(), 1);
    const links = await page.locator(".delivery-channel-links a").evaluateAll(nodes =>
      nodes.map(node => [node.hostname, node.target]));
    assert.deepEqual(links, [
      ["creator.xiaohongshu.com", "_blank"], ["creator.douyin.com", "_blank"], ["www.instagram.com", "_blank"], ["www.linkedin.com", "_blank"],
    ]);
    assert.equal(await page.locator("#xhs-prepare, #xhs-open").count(), 0);
    await page.locator("#edit-delivery-copy").click();
    await page.locator(".delivery-copy-dialog input[name=title]").fill("编辑后的标题");
    await page.locator(".delivery-copy-dialog button[type=submit]").click();
    await page.locator(".delivery-copy-dialog").waitFor({state:"detached"});
    const start = calls.length;
    await page.locator("#save").click();
    await page.locator("#reveal").waitFor();
    await page.locator("#save-pdf").click();
    await page.locator("#reveal-pdf").waitFor();
    assert.ok(calls.slice(start).some(call => call.action === "save_pdf"));
    assert.ok(calls.slice(start).some(call => call.action === "save"));
    assert.equal(calls.slice(start).some(call => call.action.startsWith("xhs_")), false);
    assert.equal(projects.get("draft-ready").draft.title, "编辑后的标题");
    await page.goto(origin + "/?work=draft-ready&step=export");
    await page.getByAltText("稿件封面预览").waitFor();
    assert.ok(await page.locator(".project-navigation .stepper").isVisible());
    assert.equal(await page.locator("#back-to-editor").count(), 0);
    assert.equal(await page.locator(".stage-heading").count(), 0);
  } finally { await page.close(); }
});

test("三种导出按钮始终在同一水平线上，横版画布可导出 PowerPoint", async () => {
  const page = await draftFixture("ready", { wide: true });
  const start = calls.length;
  try {
    await page.locator("#save-pptx:not([disabled])").waitFor();
    await page.locator("#save-pptx").click();
    await page.locator("#reveal-pptx").waitFor();
    for (const width of [1440, 960, 440]) {
      await page.setViewportSize({ width, height: 800 });
      const rects = await page.locator(".delivery-export-button").evaluateAll(nodes =>
        nodes.map(node => node.getBoundingClientRect().toJSON()));
      assert.equal(rects.length, 3);
      assert.ok(rects.every(rect => rect.top === rects[0].top && rect.bottom === rects[0].bottom));
      assert.ok(rects.every((rect, index) => index === 0 || rect.left > rects[index - 1].right));
    }
    assert.ok(calls.slice(start).some(call => call.action === "save_pptx"));
  } finally { await page.close(); }
});

test("编辑与发布分为第三、第四步：切换保存修改和生成摘要，校验失败留在编辑页且不上传", async () => {
  const page = await draftFixture("idle", { editor: true });
  try {
    assert.equal(await page.locator("[data-step]").count(), 4);
    assert.equal(await page.locator('[data-step="2"]').getAttribute("aria-current"), "step");
    assert.equal(await page.locator(".delivery-panel").count(), 0);
    assert.equal(await page.locator("#save").count(), 0);
    const start = calls.length;
    await page.locator("#slide-note").fill("下一步自动保存");
    await page.locator('[data-step="3"]').click();
    await page.locator(".delivery-export-options").waitFor();
    assert.equal(await page.locator('[data-step="3"]').getAttribute("aria-current"), "step");
    assert.equal(await page.locator("#slide-note").count(), 0);
    assert.equal(await page.locator(".delivery-summary h3").innerText(), "三个熟词搭配");
    assert.ok(await page.getByAltText("稿件封面预览").isVisible());
    assert.equal(projects.get("draft-idle").draft.slides[0].note, "下一步自动保存");
    assert.deepEqual(calls.slice(start).map((call) => call.action), ["edit", "preview"]);
    await toEditor(page);
    assert.equal(await page.locator("#slide-note").inputValue(), "下一步自动保存");
    projects.get("draft-idle").failPreview = true;
    await page.locator("#slide-body").fill("需要调整的图文页");
    await page.locator("#to-delivery").click();
    await page.getByRole("alert").waitFor();
    assert.match(await page.getByRole("alert").innerText(), /内容过长/);
    assert.equal(await page.locator('[data-step="2"]').getAttribute("aria-current"), "step");
    assert.equal(await page.locator(".delivery-panel").count(), 0);
    assert.equal(calls.slice(start).some((call) => call.action === "xhs_prepare"), false);
  } finally { await page.close(); }
});

test('创作输入支持逐字输入和光标中间编辑', async () => {
  const page = await composerFixture();
  try {
    const input = page.locator('#creation-idea');
    await input.pressSequentially('English');
    await input.press('Home');
    await input.pressSequentially('X');
    assert.equal(await input.inputValue(),'XEnglish');
    assert.ok(await page.evaluate(() => document.activeElement===window.originalInput && window.originalInput.isConnected));
  } finally { await page.close(); }
});

test('Chrome 原生 IME 连续组合拼音后提交中文，不重建输入框、不重复字母', async () => {
  const page = await composerFixture();
  try {
    const input=page.locator('#creation-idea');
    await input.focus();
    const cdp=await page.context().newCDPSession(page);
    for (const text of ['g','gu','guo',"guo'j","guo'ji"]) {
      await cdp.send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
      assert.equal(await input.inputValue(),text);
      assert.ok(await page.evaluate(() => document.activeElement===window.originalInput && window.originalInput.isConnected));
    }
    await cdp.send('Input.insertText',{text:'国际'});
    await input.pressSequentially('abc');
    assert.equal(await input.inputValue(),'国际abc');
  } finally { await page.close(); }
});

test('第三步画布保存后可跨刷新撤销和重做', async () => {
  const page = await draftFixture('idle',{editor:true,wide:true,canvas:true});
  try {
    const canvas=page.locator('canvas.upper-canvas');
    const savedAction=action=>page.waitForResponse(response=>response.ok() &&
      new URL(response.url()).pathname==='/api' &&
      response.request().postDataJSON()?.action===action);
    await canvas.waitFor();
    const saved=savedAction('edit');
    await page.locator('[data-cs=add-text]').click();
    await saved;
    assert.equal(projects.get('draft-canvas').draft.slides[0].canvas.objects.length,1);
    await page.reload();
    await canvas.waitFor();
    const undo=savedAction('undo_edit');
    await page.locator('[data-cs=undo]').click();
    await undo;
    await page.locator('[data-cs=redo]:enabled').waitFor();
    assert.equal(projects.get('draft-canvas').draft.slides[0].canvas.objects.length,0);
    const redo=savedAction('redo_edit');
    await page.locator('[data-cs=redo]').click();
    await redo;
    await page.locator('[data-cs=undo]:enabled').waitFor();
    assert.equal(projects.get('draft-canvas').draft.slides[0].canvas.objects.length,1);
  } finally { await page.close(); }
});
