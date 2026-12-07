import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import sharp from "sharp";
import { chromium } from "playwright";
import { runtimeFile } from "../server/paths.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const results = path.resolve("test-results");
await fs.mkdir(results, { recursive: true });
const runtime = JSON.parse(await fs.readFile(runtimeFile, "utf8"));
const url = `http://127.0.0.1:${runtime.port}/#token=${runtime.token}`;
async function api(action, args = {}) {
  const response = await fetch(`http://127.0.0.1:${runtime.port}/api`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${runtime.token}`,
    },
    body: JSON.stringify({ action, args }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result.data;
}

const hasBundledBrowser = await fs
  .stat(chromium.executablePath())
  .then(() => true)
  .catch(() => false);
const browser = await chromium.launch({
  headless: true,
  ...(hasBundledBrowser ? {} : { channel: "chrome" }),
});
const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
const importedIds = [];
page.on("response", async (response) => {
  if (
    response.url().endsWith("/api") &&
    response.request().postDataJSON()?.action === "import"
  ) {
    try {
      importedIds.push((await response.json()).data.id);
    } catch {}
  }
});

async function waitJob(id, label, type) {
  for (let i = 0; i < 120; i++) {
    const project = await api("get", { id });
    if (project.job?.type === type && project.job.status === "failed")
      throw new Error(project.job.error);
    if (project.job?.type === type && project.job.status === "completed")
      return project;
    if (i % 10 === 0) console.log(`${label} 进行中`);
    await page.waitForTimeout(2500);
  }
  throw new Error(`${label} 未在预期时间内完成`);
}

async function verifyExport(id, label) {
  const project = await api("get", { id });
  assert.ok(project.exportPath);
  const files = await fs.readdir(project.exportPath);
  assert.equal(
    files.filter((file) => file.endsWith(".png")).length,
    project.draft.slides.length,
  );
  for (const file of files.filter((file) => file.endsWith(".png"))) {
    const image = await sharp(path.join(project.exportPath, file)).metadata();
    assert.equal(image.width, 1080);
    assert.equal(image.height, 1440);
  }
  const text = await fs.readFile(
    path.join(project.exportPath, "发布文案.txt"),
    "utf8",
  );
  assert.ok(text.includes(project.draft.title));
  const snapshot = JSON.parse(
    await fs.readFile(path.join(project.exportPath, "项目快照.json"), "utf8"),
  );
  assert.deepEqual(snapshot.draft, project.draft);
  const reload = await browser.newPage({
    viewport: { width: 1440, height: 1100 },
  });
  await reload.goto(url);
  await reload.locator(`[data-open="${id}"]`).click();
  await reload.locator("#main-preview").waitFor({ timeout: 60000 });
  await reload.screenshot({
    path: path.join(results, `${label}-reopened.png`),
    fullPage: true,
  });
  await reload.close();
  return {
    id,
    pages: project.draft.slides.length,
    exportPath: project.exportPath,
    title: project.draft.title,
  };
}

async function saveFromUi(id) {
  await page.locator("#to-delivery").click();
  await page.locator("#save").waitFor();
  const response = page.waitForResponse(
    (response) => {
      if (
        !response.url().endsWith("/api") ||
        response.request().method() !== "POST"
      )
        return false;
      const input = response.request().postDataJSON();
      return input?.action === "save" && input.args?.id === id;
    },
    { timeout: 60000 },
  );
  await page.locator("#save").click();
  const result = await (await response).json();
  if (result.error) throw new Error(result.error);
  assert.ok(result.data.exportPath);
  await page.waitForFunction(
    () =>
      document.querySelector("#save") &&
      !document.querySelector("#save").disabled,
    { timeout: 30000 },
  );
  await page.locator("#back-to-editor").click();
  await page.locator("#main-preview").waitFor();
}

try {
  await page.goto(url);
  await page.getByText("收集这篇图文要用的资料", { exact: true }).waitFor();
  await page.screenshot({
    path: path.join(results, "01-entry.png"),
    fullPage: true,
  });
  let jihuId = process.env.JIHU_TEST_ID;
  if (jihuId) {
    await page.locator(`[data-open="${jihuId}"]`).click();
    await page
      .locator(".page-heading h1")
      .filter({ hasText: "熟词僻义图文测试" })
      .waitFor();
  } else {
    // Exercise the same directory upload handler used by drag and drop.
    const jihu = process.env.JIHU_TEST_DIR;
    assert.ok(jihu, "Set JIHU_TEST_DIR to a local test card directory.");
    await page.locator("#drop-folder-input").setInputFiles(jihu);
    await page.locator("#to-topics:not([disabled])").waitFor({ timeout: 30000 });
    await page.locator(".project-rename summary").click();
    await page.locator("#rename-name").fill("熟词僻义图文测试");
    await page.locator("#save-project-name").click();
    await page.getByRole("heading", { name: "熟词僻义图文测试", exact: true }).waitFor();
    jihuId = importedIds.at(-1);
    assert.ok(jihuId);
    await page.locator("#select-all").check();
    await page.locator("#select-all").uncheck();
    for (const button of await page.locator("[data-expand-material]").all()) await button.click();
    for (const element of (await page.locator("[data-source]").all()).slice(
      0,
      5,
    ))
      await element.check();
    await page.locator("#to-topics").click();
    await page.locator("#audience").fill("准备考研英语的学生");
    await page
      .locator("#brief")
      .fill("用原卡里的单词设计简短自测，例句可原创，解释准确。");
    await page.screenshot({
      path: path.join(results, "02-jihu-materials.png"),
      fullPage: true,
    });
    await page.locator("#suggest-topics").click();
    console.log("已从真实卡包启动选题生成");
    await waitJob(jihuId, "记乎选题", "topics");
    await page.locator('[data-topic="0"]').waitFor({ timeout: 15000 });
    await page.screenshot({
      path: path.join(results, "03-jihu-topics.png"),
      fullPage: true,
    });
    await page.locator('[data-topic="0"]').click();
    await page.locator("#generate").click();
    await waitJob(jihuId, "记乎图文", "draft");
  }
  await page.locator("#main-preview").waitFor({ timeout: 30000 });
  await page.screenshot({
    path: path.join(results, "04-jihu-preview.png"),
    fullPage: true,
  });
  await page.locator('[data-slide="1"]').click();
  await page.locator("#slide-note").fill("先回忆，再核对原卡");
  await page.locator("#apply-edit").click();
  await page.getByText("修改已应用", { exact: true }).waitFor();
  await saveFromUi(jihuId);
  const jihuResult = await verifyExport(jihuId, "jihu");
  assert.equal(
    (await api("get", { id: jihuId })).draft.slides[1].note,
    "先回忆，再核对原卡",
  );

  // Local text plus an actual image, exercising multimodal generation.
  let localId = process.env.LOCAL_TEST_ID;
  if (localId) {
    await page.locator(`[data-open="${localId}"]`).click();
    await page
      .locator(".page-heading h1")
      .filter({ hasText: "本地图文练习" })
      .waitFor();
  } else {
    const fixture = await fs.mkdtemp(
      path.join(os.tmpdir(), "content-studio-e2e-"),
    );
    await fs.writeFile(
      path.join(fixture, "英语短语.md"),
      "# 三个熟词搭配\n\naddress a problem：处理问题。\nissue a warning：发出警告。\nhold a patent：持有专利。\n\n制作目标：先让读者猜，再解释，最后把三组短语放在一起回忆。",
    );
    await sharp(
      Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500"><rect width="800" height="500" fill="#DAE9B8"/><text x="60" y="160" font-size="58" font-family="Arial">address a problem</text><text x="60" y="280" font-size="58" font-family="Arial">issue a warning</text><text x="60" y="400" font-size="58" font-family="Arial">hold a patent</text></svg>',
      ),
    )
      .png()
      .toFile(path.join(fixture, "搭配练习.png"));
    await page.locator("#new-project").click();
    await page.locator("#drop-folder-input").setInputFiles(fixture);
    await page.locator("#to-topics:not([disabled])").waitFor({ timeout: 30000 });
    await page.locator(".project-rename summary").click();
    await page.locator("#rename-name").fill("本地图文练习");
    await page.locator("#save-project-name").click();
    await page.getByRole("heading", { name: "本地图文练习", exact: true }).waitFor();
    localId = importedIds.at(-1);
    assert.notEqual(localId, jihuId);
    assert.equal((await api("get", { id: localId })).sources.length, 2);
    await page.locator("#to-topics").click();
    await page.locator("#topic").fill("三个熟词搭配，你能猜对吗");
    await page.locator("#audience").fill("英语学习者");
    await page
      .locator("#brief")
      .fill("结合提供的图片与文字，先出题再揭晓，至少一页使用原始配图。");
    await page.locator("#generate").click();
    console.log("已从本地图文启动多模态生成");
    await waitJob(localId, "本地图文", "draft");
  }
  await page.locator("#main-preview").waitFor({ timeout: 30000 });
  await page.screenshot({
    path: path.join(results, "05-local-preview.png"),
    fullPage: true,
  });
  const localDraft = (await api("get", { id: localId })).draft;
  assert.ok(
    localDraft.slides.some((slide) => slide.imageSourceId),
    "模型应引用提供的图片",
  );
  if (process.env.TEST_SINGLE_PAGE === "1") {
    const index = localDraft.slides.findIndex((slide) => slide.imageSourceId);
    await page.locator(`[data-slide="${index}"]`).click();
    await page.locator("#regenerate-slide").click();
    await waitJob(localId, "单页图文重写", "slide");
    await page.waitForFunction(
      () =>
        document.querySelector("#regenerate-slide") &&
        !document.querySelector("#regenerate-slide").disabled,
      { timeout: 30000 },
    );
    const rewritten = (await api("get", { id: localId })).draft;
    for (let other = 0; other < rewritten.slides.length; other++) {
      if (other !== index)
        assert.deepEqual(rewritten.slides[other], localDraft.slides[other]);
    }
    await page.screenshot({
      path: path.join(results, "07-single-page-rewrite.png"),
      fullPage: true,
    });
  }
  await page.locator('[data-tab="copy"]').click();
  await page.locator("#copy-title").fill("三个搭配，先猜再记");
  await saveFromUi(localId);
  const localResult = await verifyExport(localId, "local");
  assert.equal(localResult.title, "三个搭配，先猜再记");

  // Verify the plugin's real MCP protocol and UI resource, not just HTTP endpoints.
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.resolve("server/mcp.js")],
  });
  const client = new Client({ name: "content-studio-e2e", version: "1.0.0" });
  await client.connect(transport);
  assert.deepEqual(
    (await client.listTools()).tools.map((tool) => tool.name).sort(),
    ["open_studio", "studio_action"],
  );
  const opened = await client.callTool({ name: "open_studio", arguments: {} });
  assert.ok(opened.structuredContent.url.startsWith("http://127.0.0.1:"));
  const ui = await client.readResource({
    uri: "ui://content-studio/workbench.html",
  });
  assert.ok(ui.contents[0].text.includes("记乎卡包"));
  const listing = await client.callTool({
    name: "studio_action",
    arguments: { action: "list" },
  });
  assert.ok(
    listing.structuredContent.data.some((project) => project.id === localId),
  );
  const bridgePage = await browser.newPage({
    viewport: { width: 1200, height: 1000 },
  });
  await bridgePage.exposeFunction("callStudioTool", async (params) =>
    client.callTool(params),
  );
  await bridgePage.setContent(
    '<iframe id="plugin" style="border:0;width:100%;height:950px"></iframe>',
  );
  await bridgePage.evaluate((html) => {
    window.addEventListener("message", async (event) => {
      const message = event.data;
      if (message?.jsonrpc !== "2.0" || message.id === undefined) return;
      let result;
      if (message.method === "ui/initialize")
        result = {
          protocolVersion: "2026-01-26",
          hostInfo: { name: "verification-host", version: "1.0.0" },
          hostCapabilities: {},
        };
      else if (message.method === "tools/call")
        result = await window.callStudioTool(message.params);
      else return;
      event.source.postMessage({ jsonrpc: "2.0", id: message.id, result }, "*");
    });
    document.querySelector("#plugin").srcdoc = html;
  }, ui.contents[0].text);
  const frame = bridgePage.frameLocator("#plugin");
  await frame
    .getByText("把素材做成一篇图文", { exact: true })
    .waitFor({ timeout: 30000 });
  await frame.locator(`[data-open="${jihuId}"]`).click();
  await frame.locator("#main-preview").waitFor({ timeout: 60000 });
  await bridgePage.screenshot({
    path: path.join(results, "06-mcp-app-preview.png"),
    fullPage: true,
  });
  await bridgePage.close();
  await client.close();
  assert.deepEqual(errors, []);
  const report = {
    completedAt: new Date().toISOString(),
    jihu: jihuResult,
    local: localResult,
    pageErrors: errors,
    mcp: "passed",
  };
  await fs.writeFile(
    path.join(results, "verification.json"),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser.close();
}
