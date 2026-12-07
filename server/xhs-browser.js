import fs from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { dataRoot } from "./paths.js";

export const XHS_URL = "https://creator.xiaohongshu.com/publish/publish?source=official&target=image";
export const preparationActive = (value) =>
  ["rendering", "opening", "waiting_login", "uploading", "filling"].includes(value?.status);

export function publishCopy(draft) {
  const tags = draft.tags.map((tag) => `#${tag.replace(/^#+/, "")}`);
  return {
    title: draft.title.trim(),
    body: [draft.body.trim(), tags.join(" ")].filter(Boolean).join("\n\n"),
  };
}

export function validatePublishCopy(copy) {
  if (!copy.title || [...copy.title].length > 20)
    throw new Error("小红书标题请控制在 1–20 字，请在“发布文案”中修改后重试");
  if (!copy.body || [...copy.body].length > 1000)
    throw new Error("小红书正文（含话题）请控制在 1–1000 字，请修改后重试");
}

const titleSelectors = [
  'input[placeholder*="标题"]', 'textarea[placeholder*="标题"]',
];
const bodySelectors = [
  '.tiptap.ProseMirror[contenteditable="true"]',
  '.ql-editor[contenteditable="true"]',
  '[role="textbox"][contenteditable="true"]',
  '[contenteditable="true"][data-placeholder*="正文"]',
  'textarea[placeholder*="正文"]',
];
const imageSelector = '.img-preview-area .pr, .img-preview-area .img-item, .image-item, .upload-img-item';

function assertOrigin(page, origin) {
  if (new URL(page.url()).origin !== origin)
    throw new Error("浏览器已离开小红书创作者后台，请返回后重试");
}
async function visible(page, selectors) {
  for (const selector of selectors) {
    const matches = page.locator(selector);
    for (let i = 0; i < await matches.count(); i++) {
      const match = matches.nth(i);
      if (await match.isVisible()) return match;
    }
  }
  return null;
}
async function value(locator) {
  if (!locator) return "";
  return locator.evaluate((el) =>
    ("value" in el ? el.value : el.innerText).replace(/\r\n/g, "\n").trim(),
  );
}
// Native contenteditable paragraphs and ProseMirror paragraphs expose different
// blank-line counts through innerText. Compare every textual line in order.
const comparable = (text) => text.replace(/\r\n/g, "\n").replace(/\n+/g, "\n").trim();
async function imageInput(page) {
  const inputs = page.locator('input[type="file"]');
  for (let i = 0; i < await inputs.count(); i++) {
    const input = inputs.nth(i);
    const accept = (await input.getAttribute("accept") || "").toLowerCase();
    if (/image|\.png|\.jpg|\.jpeg|\.webp/.test(accept) && await input.isEnabled()) return input;
  }
  return null;
}
async function selectImageTab(page, signal) {
  // The site renders duplicate tab labels, sometimes on top of each other.
  // Visibility alone does not tell us which one receives pointer events.
  const tabs = page.getByText("上传图文", { exact: true });
  for (let i = 0; i < await tabs.count(); i++) {
    signal?.throwIfAborted();
    const tab = tabs.nth(i);
    const hittable = await tab.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      if (!box.width || !box.height || x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false;
      const top = document.elementFromPoint(x, y);
      return top === el || el.contains(top);
    });
    if (!hittable) continue;
    try {
      await tab.click({ timeout: 1500 });
      return true;
    } catch (error) {
      if (error.name !== "TimeoutError") throw error;
      // Layout may have moved since the hit test. Try the other named tab.
    }
  }
  return false;
}
async function waitUntil(check, { signal, timeout, message }) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    signal?.throwIfAborted();
    const result = await check();
    if (result) return result;
    await delay(500, undefined, { signal });
  }
  throw new Error(message);
}
async function existingDraft(page) {
  return Boolean(
    await value(await visible(page, titleSelectors)) ||
    await value(await visible(page, bodySelectors)) ||
    await page.locator(imageSelector).count(),
  );
}

// Inspect only. An empty composer is never proof that a note was published.
export async function checkXhsDraft(page, expected, {
  origin = "https://creator.xiaohongshu.com", timeout = 5000,
} = {}) {
  const end = Date.now() + timeout;
  let previous = "", stableSince = Date.now();
  while (Date.now() < end) {
    if (!page || page.isClosed()) return { state: "unavailable" };
    const location = new URL(page.url());
    if (location.origin !== origin) return { state: "unavailable" };
    if (location.pathname.startsWith("/login")) return { state: "login_required" };
    const title = await value(await visible(page, titleSelectors));
    const body = await value(await visible(page, bodySelectors));
    const count = await page.locator(imageSelector).count();
    if (expected && title === expected.title && comparable(body) === comparable(expected.body) && count === expected.imageCount)
      return { state: "matching" };
    const state = title || body || count ? expected ? "different" : "unverified" : await imageInput(page) ? "empty" : "unverified";
    const signature = JSON.stringify({ state, title, body, count });
    if (signature !== previous) { previous = signature; stableSince = Date.now(); }
    if (state !== "unverified" && Date.now() - stableSince >= 400) return { state };
    await delay(200);
  }
  return { state: "unverified" };
}

// This adapter has no publish/submit operation. Only the image tab, file inputs,
// title, and body are operated; the final publish button belongs to the user.
export async function fillXhsComposer(page, payload, {
  signal, onProgress = async () => {},
  origin = "https://creator.xiaohongshu.com",
  loginTimeout = 10 * 60 * 1000, uploadTimeout = 120000,
} = {}) {
  validatePublishCopy(payload);
  if (!payload.images?.length || payload.images.length > 9)
    throw new Error("请选择 1–9 张图文图片");
  assertOrigin(page, origin);
  if (await existingDraft(page))
    throw new Error("小红书窗口中已有未处理的图文，已保留原稿。请先发布或手动清空该稿，再重试");

  let waiting = false;
  let imageTabSelected = false;
  const input = await waitUntil(async () => {
    assertOrigin(page, origin);
    const currentInput = await imageInput(page);
    if (currentInput) return currentInput;
    // Switch only the named image composer tab, never a generic button.
    if (!imageTabSelected) imageTabSelected = await selectImageTab(page, signal);
    const found = await imageInput(page);
    if (!found && !waiting) {
      waiting = true;
      await onProgress("waiting_login", "请在打开的 Chrome 窗口登录小红书，登录后会继续上传");
    }
    return found;
  }, { signal, timeout: loginTimeout, message: "等待登录或上传入口超时，请在 Chrome 中登录并打开“上传图文”后重试" });

  signal?.throwIfAborted();
  // Recheck after login: the website may restore an older draft.
  if (await existingDraft(page))
    throw new Error("小红书恢复了已有草稿，已停止填写。请先处理该稿，再重试");
  const multiple = await input.getAttribute("multiple");
  if (payload.images.length > 1 && multiple === null)
    throw new Error("当前上传入口不支持多图，请切换到“上传图文”后重试");
  await onProgress("uploading", `正在按顺序上传 ${payload.images.length} 张图片`);
  assertOrigin(page, origin);
  await input.setInputFiles(payload.images, { timeout: 30000 });

  const fields = await waitUntil(async () => {
    assertOrigin(page, origin);
    const title = await visible(page, titleSelectors);
    const body = await visible(page, bodySelectors);
    return title && body ? { title, body } : null;
  }, { signal, timeout: uploadTimeout, message: "图片上传后未找到标题或正文编辑器，请在 Chrome 检查图片状态；原稿已保留" });
  // File input assignment alone is not evidence of a completed upload. Require
  // the composer's uploaded image cards, and wait for progress indicators.
  await waitUntil(async () => {
    assertOrigin(page, origin);
    const count = await page.locator(imageSelector).count();
    const loading = await visible(page, [
      '.img-preview-area .uploading', '.img-preview-area [role="progressbar"]',
      '.upload-img-item .loading',
    ]);
    return count >= payload.images.length && !loading;
  }, { signal, timeout: uploadTimeout, message: "未能确认全部图片上传完成，请在 Chrome 检查图片。为避免重复上传，本次已停止" });

  signal?.throwIfAborted();
  // A human may have started typing while upload was in progress.
  if (await value(fields.title) || await value(fields.body))
    throw new Error("检测到浏览器中已有手动输入的文案，已保留这些修改，请在 Chrome 中继续检查");
  const maxTitle = Number(await fields.title.getAttribute("maxlength"));
  if (maxTitle > 0 && payload.title.length > maxTitle)
    throw new Error(`当前页面标题最多 ${maxTitle} 字，请缩短工作台标题后重试`);
  await onProgress("filling", "正在填写标题、正文和话题");
  assertOrigin(page, origin);
  await fields.title.fill(payload.title, { timeout: 5000 });
  signal?.throwIfAborted();
  assertOrigin(page, origin);
  await fields.body.fill(payload.body, { timeout: 5000 });
  // Blur to let React/Vue editors commit state, without pressing Enter or submit.
  await fields.body.blur();
  signal?.throwIfAborted();
  assertOrigin(page, origin);
  const actualTitle = await value(fields.title);
  const actualBody = await value(fields.body);
  if (actualTitle !== payload.title || comparable(actualBody) !== comparable(payload.body))
    throw new Error("浏览器中的文案与稿件不一致，可能被平台截断。请在 Chrome 检查，本次未提交发布");
  await page.bringToFront();
  return { title: actualTitle, imageCount: payload.images.length, manualPublishRequired: true };
}

export class XhsBrowser {
  context = null;
  page = null;
  opening = null;
  active = null;
  managementPage = null;

  claim(id) {
    if (this.active) throw new Error("小红书窗口正在处理另一项准备任务，请等待或取消后重试");
    this.active = id;
  }
  release(id) { if (this.active === id) this.active = null; }

  async open({ review = false } = {}) {
    if (this.opening) return this.opening;
    this.opening = this.openWindow({ review }).finally(() => { this.opening = null; });
    return this.opening;
  }

  async openWindow({ review = false } = {}) {
    if (!this.context) {
      const profile = path.join(dataRoot, "browser", "xiaohongshu");
      await fs.mkdir(profile, { recursive: true, mode: 0o700 });
      await fs.chmod(profile, 0o700);
      try {
        this.context = await chromium.launchPersistentContext(profile, {
          channel: "chrome", headless: false, viewport: null,
          args: ["--no-first-run", "--no-default-browser-check"],
        });
      } catch {
        throw new Error("无法启动工作台专用 Chrome，请确认已安装 Google Chrome，并关闭占用该专用窗口的旧工作台服务后重试");
      }
      const context = this.context;
      context.on("close", () => {
        if (this.context === context) { this.context = null; this.page = null; this.managementPage = null; }
      });
      this.page = context.pages().find((page) =>
        page.url().startsWith("https://creator.xiaohongshu.com/"),
      ) || context.pages()[0] || await context.newPage();
    }
    if (!this.page || this.page.isClosed()) this.page = await this.context.newPage();
    const current = new URL(this.page.url());
    if (current.origin !== "https://creator.xiaohongshu.com" ||
      (!review && !current.pathname.startsWith("/publish/publish") && !current.pathname.startsWith("/login") && !await existingDraft(this.page)))
      await this.page.goto(XHS_URL, { waitUntil: "domcontentloaded", timeout: 45000 });
    await this.page.bringToFront();
    return this.page;
  }

  async review(expected) {
    const page = await this.open({ review: true });
    return checkXhsDraft(page, expected);
  }

  async openManager() {
    if (!this.context) await this.open({ review: true });
    // Use a separate tab so inspecting published notes cannot discard a draft.
    if (!this.managementPage || this.managementPage.isClosed() || await existingDraft(this.managementPage)) {
      this.managementPage = await this.context.newPage();
      await this.managementPage.goto(XHS_URL, { waitUntil: "domcontentloaded", timeout: 45000 });
    }
    const page = this.managementPage;
    await page.bringToFront();
    if (await existingDraft(page)) throw new Error("小红书恢复了一份未处理稿件，已保留。请先处理该稿，再打开笔记管理");
    try {
      await page.getByText("笔记管理", { exact: true }).filter({ visible: true }).first().click({ timeout: 10000 });
    } catch {
      throw new Error("暂时无法打开笔记管理，请在小红书窗口登录后重试，或点击左侧“笔记管理”");
    }
    return page;
  }

  async close() {
    await this.context?.close();
    this.context = null;
    this.page = null;
    this.managementPage = null;
  }

  async inspect() {
    if (!this.page || this.page.isClosed()) return { open: false };
    const page = this.page;
    const location = new URL(page.url());
    const result = { open: true, location: location.origin + location.pathname };
    if (location.origin !== "https://creator.xiaohongshu.com" || location.pathname.startsWith("/login"))
      return { ...result, loginRequired: true };
    result.fileInputs = await page.locator('input[type="file"]').evaluateAll((elements) =>
      elements.map((el) => ({ accept: el.accept, multiple: el.multiple, className: el.className })),
    );
    result.imageCards = await page.locator(imageSelector).count();
    result.title = await value(await visible(page, titleSelectors));
    result.body = await value(await visible(page, bodySelectors));
    result.images = await page.locator("img").evaluateAll((elements) => elements.slice(0, 30).map((el) => ({
      className: el.className, parentClass: el.parentElement?.className,
      grandparentClass: el.parentElement?.parentElement?.className,
      width: el.getBoundingClientRect().width, height: el.getBoundingClientRect().height,
    })));
    const directory = path.join(dataRoot, "browser", "diagnostics");
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    result.screenshot = path.join(directory, "xiaohongshu-composer.png");
    await page.screenshot({ path: result.screenshot, fullPage: true });
    await fs.chmod(result.screenshot, 0o600);
    return result;
  }
}

export const xhsBrowser = new XhsBrowser();
