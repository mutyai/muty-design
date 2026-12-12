import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { widgetHtml } from "../server/widget.js";
import http from "node:http";
import { chromium } from "playwright";
import { publicationContentHash, publicationVersion } from "../server/publication-version.js";
import { rememberEdit, historyState, historyTarget, applyHistory } from "../server/edit-history.js";

// Exercise the shipped UI in Chrome without touching the user's projects.
const project = {
  id: "filter-fixture", mode: "jihu", name: "Filter regression test", revision: 1,
  inputPaths: [], selectedSourceIds: [], topics: [], warnings: [],
  audience: "", brief: "", topic: "",
  sources: Array.from({ length: 47 }, (_, i) => ({
    id: `source-${i}`, title: i < 45 ? `English ${i}` : `\u56fd\u9645 ${i}`,
    content: i < 45 ? "English vocabulary" : "\u56fd\u9645\u77e5\u8bc6", category: i < 45 ? "\u82f1\u8bed" : "\u4e2d\u6587",
    origin: { packageName: "Test deck" }, images: [],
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
        res.end(JSON.stringify({ error: "\u7b2c 1 \u9875\u5185\u5bb9\u8fc7\u957f，\u8bf7\u7f29\u77ed\u6b63\u6587\u6216\u62c6\u6210\u4e24\u9875" }));
        return;
      }
      if (action === "init") data = { projects: summaries(), starterTemplates:[], canvasSupport:req.headers.referer?.includes('work=draft-canvas') ? {templates:[]} : null, dataRoot: "/test", defaultJihuPath: "", codexStatus: "\u6d4b\u8bd5" };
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
  current.name = "Publication and export check";
  current.draft = {
    title: invalid ? "\u5b57".repeat(21) : "Three vocabulary examples", body: "Recall first, then check.", tags: ["Learning"], alternatives: [],
    slides: Array.from({ length: 3 }, (_, index) => ({ kind: index ? "content" : "cover", title: `\u7b2c ${index + 1} \u9875`, body: "Source content", note: "", sourceIds: [], imageSourceId: null })),
  };
  if (wide) {
    current.exportPath = "/test/export";
    for (const slide of current.draft.slides) slide.canvas = { version: 1, width: 1920, height: 1080, objects: [] };
  }
  if (status !== "idle") current.xhsPreparation = { id: `task-${status}`, status, title: current.draft.title, message: status === "failed" ? "locator.click: Timeout 3000ms exceeded. Call log: diagnostic" : "Current preparation status" };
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

test("The publish step lists the draft and local exports before manual publication actions", async () => {
  const page = await draftFixture("ready");
  try {
    assert.deepEqual(await page.locator(".delivery-summary, .delivery-export-options > section, .delivery-channels").evaluateAll(nodes => nodes.map(node =>
      node.querySelector("h2,h3").textContent)), ["\u7a3f\u4ef6\u6458\u8981", "\u5bfc\u51fa\u5230\u672c\u5730", "\u5bfc\u51fa\u6210 PDF", "PowerPoint", "\u624b\u52a8\u53d1\u5e03"]);
    assert.equal(await page.locator("#save-pptx").isDisabled(), true);
    assert.equal(await page.locator(".summary-copy #copy-text").count(), 1);
    const links = await page.locator(".delivery-channel-links a").evaluateAll(nodes =>
      nodes.map(node => [node.hostname, node.target]));
    assert.deepEqual(links, [
      ["creator.xiaohongshu.com", "_blank"], ["creator.douyin.com", "_blank"], ["www.instagram.com", "_blank"], ["www.linkedin.com", "_blank"],
    ]);
    assert.equal(await page.locator("#xhs-prepare, #xhs-open").count(), 0);
    await page.locator("#edit-delivery-copy").click();
    await page.locator(".delivery-copy-dialog input[name=title]").fill("Edited title");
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
    assert.equal(projects.get("draft-ready").draft.title, "Edited title");
    await page.goto(origin + "/?work=draft-ready&step=export");
    await page.getByAltText("\u7a3f\u4ef6\u5c01\u9762\u9884\u89c8").waitFor();
    assert.ok(await page.locator(".project-navigation .stepper").isVisible());
    assert.equal(await page.locator("#back-to-editor").count(), 0);
    assert.equal(await page.locator(".stage-heading").count(), 0);
  } finally { await page.close(); }
});

test("Export buttons stay aligned and landscape canvases export to PowerPoint", async () => {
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

test("Moving to publish saves edits and generates the summary, while validation failures stay in the editor", async () => {
  const page = await draftFixture("idle", { editor: true });
  try {
    assert.equal(await page.locator("[data-step]").count(), 4);
    assert.equal(await page.locator('[data-step="2"]').getAttribute("aria-current"), "step");
    assert.equal(await page.locator(".delivery-panel").count(), 0);
    assert.equal(await page.locator("#save").count(), 0);
    const start = calls.length;
    await page.locator("#slide-note").fill("Saved by moving to the next step");
    await page.locator('[data-step="3"]').click();
    await page.locator(".delivery-export-options").waitFor();
    assert.equal(await page.locator('[data-step="3"]').getAttribute("aria-current"), "step");
    assert.equal(await page.locator("#slide-note").count(), 0);
    assert.equal(await page.locator(".delivery-summary h3").innerText(), "Three vocabulary examples");
    assert.ok(await page.getByAltText("\u7a3f\u4ef6\u5c01\u9762\u9884\u89c8").isVisible());
    assert.equal(projects.get("draft-idle").draft.slides[0].note, "Saved by moving to the next step");
    assert.deepEqual(calls.slice(start).map((call) => call.action), ["edit", "preview"]);
    await toEditor(page);
    assert.equal(await page.locator("#slide-note").inputValue(), "Saved by moving to the next step");
    projects.get("draft-idle").failPreview = true;
    await page.locator("#slide-body").fill("Page to adjust");
    await page.locator("#to-delivery").click();
    await page.getByRole("alert").waitFor();
    assert.match(await page.getByRole("alert").innerText(), /\u5185\u5bb9\u8fc7\u957f/);
    assert.equal(await page.locator('[data-step="2"]').getAttribute("aria-current"), "step");
    assert.equal(await page.locator(".delivery-panel").count(), 0);
    assert.equal(calls.slice(start).some((call) => call.action === "xhs_prepare"), false);
  } finally { await page.close(); }
});

test('The brief supports incremental typing and mid-string editing', async () => {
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

test('Chrome pinyin composition commits Chinese text without recreating the field or duplicating letters', async () => {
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
    await cdp.send('Input.insertText',{text:'\u56fd\u9645'});
    await input.pressSequentially('abc');
    assert.equal(await input.inputValue(),'\u56fd\u9645abc');
  } finally { await page.close(); }
});

test('Canvas undo and redo survive saving and reloading', async () => {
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
