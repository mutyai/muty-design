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
    if (i % 10 === 0) console.log(`${label} is running`);
    await page.waitForTimeout(2500);
  }
  throw new Error(`${label} did not finish before the deadline`);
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
    path.join(project.exportPath, "\u53d1\u5e03\u6587\u6848.txt"),
    "utf8",
  );
  assert.ok(text.includes(project.draft.title));
  const snapshot = JSON.parse(
    await fs.readFile(path.join(project.exportPath, "\u9879\u76ee\u5feb\u7167.json"), "utf8"),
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
  await page.getByText("\u6536\u96c6\u8fd9\u7bc7\u56fe\u6587\u8981\u7528\u7684\u8d44\u6599", { exact: true }).waitFor();
  await page.screenshot({
    path: path.join(results, "01-entry.png"),
    fullPage: true,
  });
  let jihuId = process.env.JIHU_TEST_ID;
  if (jihuId) {
    await page.locator(`[data-open="${jihuId}"]`).click();
    await page
      .locator(".page-heading h1")
      .filter({ hasText: "Vocabulary meanings test" })
      .waitFor();
  } else {
    // Exercise the same directory upload handler used by drag and drop.
    const jihu = process.env.JIHU_TEST_DIR;
    assert.ok(jihu, "Set JIHU_TEST_DIR to a local test card directory.");
    await page.locator("#drop-folder-input").setInputFiles(jihu);
    await page.locator("#to-topics:not([disabled])").waitFor({ timeout: 30000 });
    await page.locator(".project-rename summary").click();
    await page.locator("#rename-name").fill("Vocabulary meanings test");
    await page.locator("#save-project-name").click();
    await page.getByRole("heading", { name: "Vocabulary meanings test", exact: true }).waitFor();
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
    await page.locator("#audience").fill("Students preparing for an English exam");
    await page
      .locator("#brief")
      .fill("Create a short quiz using vocabulary from the cards. Use accurate explanations and original examples.");
    await page.screenshot({
      path: path.join(results, "02-jihu-materials.png"),
      fullPage: true,
    });
    await page.locator("#suggest-topics").click();
    console.log("Started generating topics from the original card package");
    await waitJob(jihuId, "Jihu topics", "topics");
    await page.locator('[data-topic="0"]').waitFor({ timeout: 15000 });
    await page.screenshot({
      path: path.join(results, "03-jihu-topics.png"),
      fullPage: true,
    });
    await page.locator('[data-topic="0"]').click();
    await page.locator("#generate").click();
    await waitJob(jihuId, "Jihu post", "draft");
  }
  await page.locator("#main-preview").waitFor({ timeout: 30000 });
  await page.screenshot({
    path: path.join(results, "04-jihu-preview.png"),
    fullPage: true,
  });
  await page.locator('[data-slide="1"]').click();
  await page.locator("#slide-note").fill("Recall the word, then check the original card");
  await page.locator("#apply-edit").click();
  await page.getByText("\u4fee\u6539\u5df2\u5e94\u7528", { exact: true }).waitFor();
  await saveFromUi(jihuId);
  const jihuResult = await verifyExport(jihuId, "jihu");
  assert.equal(
    (await api("get", { id: jihuId })).draft.slides[1].note,
    "Recall the word, then check the original card",
  );

  // Local text plus an actual image, exercising multimodal generation.
  let localId = process.env.LOCAL_TEST_ID;
  if (localId) {
    await page.locator(`[data-open="${localId}"]`).click();
    await page
      .locator(".page-heading h1")
      .filter({ hasText: "Local post exercise" })
      .waitFor();
  } else {
    const fixture = await fs.mkdtemp(
      path.join(os.tmpdir(), "content-studio-e2e-"),
    );
    await fs.writeFile(
      path.join(fixture, "english-phrases.md"),
      "# Three common expressions\n\naddress a problem: resolve an issue.\nissue a warning: give an alert.\nhold a patent: own a patent.\n\nAsk readers to guess first, explain each answer, then review the three phrases together.",
    );
    await sharp(
      Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500"><rect width="800" height="500" fill="#DAE9B8"/><text x="60" y="160" font-size="58" font-family="Arial">address a problem</text><text x="60" y="280" font-size="58" font-family="Arial">issue a warning</text><text x="60" y="400" font-size="58" font-family="Arial">hold a patent</text></svg>',
      ),
    )
      .png()
      .toFile(path.join(fixture, "practice.png"));
    await page.locator("#new-project").click();
    await page.locator("#drop-folder-input").setInputFiles(fixture);
    await page.locator("#to-topics:not([disabled])").waitFor({ timeout: 30000 });
    await page.locator(".project-rename summary").click();
    await page.locator("#rename-name").fill("Local post exercise");
    await page.locator("#save-project-name").click();
    await page.getByRole("heading", { name: "Local post exercise", exact: true }).waitFor();
    localId = importedIds.at(-1);
    assert.notEqual(localId, jihuId);
    assert.equal((await api("get", { id: localId })).sources.length, 2);
    await page.locator("#to-topics").click();
    await page.locator("#topic").fill("Can you guess these three expressions?");
    await page.locator("#audience").fill("English learners");
    await page
      .locator("#brief")
      .fill("Use the supplied text and image. Present the quiz first and reveal answers later. Use the original image on at least one page.");
    await page.locator("#generate").click();
    console.log("Started multimodal generation from local sources");
    await waitJob(localId, "Local design", "draft");
  }
  await page.locator("#main-preview").waitFor({ timeout: 30000 });
  await page.screenshot({
    path: path.join(results, "05-local-preview.png"),
    fullPage: true,
  });
  const localDraft = (await api("get", { id: localId })).draft;
  assert.ok(
    localDraft.slides.some((slide) => slide.imageSourceId),
    "The model should reference the supplied image",
  );
  if (process.env.TEST_SINGLE_PAGE === "1") {
    const index = localDraft.slides.findIndex((slide) => slide.imageSourceId);
    await page.locator(`[data-slide="${index}"]`).click();
    await page.locator("#regenerate-slide").click();
    await waitJob(localId, "Single-page rewrite", "slide");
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
  await page.locator("#copy-title").fill("Three expressions to guess and remember");
  await saveFromUi(localId);
  const localResult = await verifyExport(localId, "local");
  assert.equal(localResult.title, "Three expressions to guess and remember");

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
  assert.ok(ui.contents[0].text.includes("\u8bb0\u4e4e\u5361\u5305"));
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
    .getByText("\u628a\u7d20\u6750\u505a\u6210\u4e00\u7bc7\u56fe\u6587", { exact: true })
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
