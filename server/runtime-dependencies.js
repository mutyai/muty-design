import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { randomUUID, createHash } from "node:crypto";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { chromium } from "playwright";
import { dataRoot, pluginRoot } from "./paths.js";
const exec = promisify(execFile),
  jobs = new Map(),
  active = new Map();
let browserChoice, checking;
const pythonCache = new Map();
export class DependencyNeeded extends Error {
  constructor(feature, message) {
    super(message);
    this.feature = feature;
  }
}
const modules = ["pypdf", "docx", "pptx", "openpyxl", "PIL"];
const parserVersions = {
  pypdf: ["pypdf", [5], 7],
  docx: ["python-docx", [1, 1], 2],
  pptx: ["python-pptx", [1], 2],
  openpyxl: ["openpyxl", [3, 1], 4],
  PIL: ["Pillow", [10], 14],
};
export async function findPython(required = []) {
  if (!required.every((m) => modules.includes(m))) throw Error("Invalid document parser component");
  const key = JSON.stringify([process.env.CONTENT_STUDIO_PYTHON, required]);
  if (pythonCache.has(key)) return pythonCache.get(key);
  const candidates = [
    process.env.CONTENT_STUDIO_PYTHON,
    path.join(dataRoot, "runtime/python/bin/python3"),
    path.join(dataRoot, "runtime/python-base/bin/python3"),
    path.join(
      os.homedir(),
      ".cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3",
    ),
    "python3",
  ];
  for (const bin of [...new Set(candidates.filter(Boolean))])
    try {
      await exec(
        bin,
        [
          "-c",
          "import sys; assert sys.version_info >= (3,10)\n" +
            required
              .map((m) => {
                if (!modules.includes(m)) throw Error("Invalid document parser component");
                const [name, min, max] = parserVersions[m];
                return (
                  "import " +
                  m +
                  '\nimport importlib.metadata as meta, re\nv=tuple(int(n) for n in re.findall(r"[0-9]+", meta.version(' +
                  JSON.stringify(name) +
                  "))[:3]); assert v >= " +
                  JSON.stringify(min).replace("[", "(").replace("]", ",)") +
                  " and v[0] < " +
                  max
                );
              })
              .join("\n"),
        ],
        { timeout: 10000 },
      );
      pythonCache.set(key, bin);
      return bin;
    } catch {}
  return null;
}
export function pythonModules(filename) {
  const e = path.extname(filename).toLowerCase();
  if (e === ".pdf") return ["pypdf"];
  if (/\.(docx|docm|dotx)$/.test(e)) return ["docx"];
  if (/\.(pptx|pptm|ppsx|potx)$/.test(e)) return ["pptx"];
  if (/\.(xlsx|xlsm|xltx)$/.test(e)) return ["openpyxl"];
  if (/\.(heic|heif|tiff?|bmp|psd|ico|avif)$/.test(e)) return ["PIL"];
  return [];
}
async function privateBrowsers() {
  const found = [];
  async function visit(dir, depth) {
    if (depth < 0) return;
    for (const e of await fs
      .readdir(dir, { withFileTypes: true })
      .catch(() => [])) {
      const file = path.join(dir, e.name);
      if (
        e.isFile() &&
        ["chrome-headless-shell", "Chromium", "chrome"].includes(e.name)
      )
        found.push(file);
      else if (e.isDirectory()) await visit(file, depth - 1);
    }
  }
  await visit(path.join(dataRoot, "runtime/browsers"), 6);
  return found;
}
export async function launchRenderBrowser() {
  const privatePaths = await privateBrowsers();
  const options = [
    browserChoice,
    { channel: "chrome" },
    { channel: "msedge" },
    ...privatePaths.map((executablePath) => ({ executablePath })),
    {},
  ].filter(Boolean);
  for (const option of options) {
    let browser;
    try {
      browser = await chromium.launch({
        ...option,
        headless: true,
        timeout: 15000,
      });
      const page = await browser.newPage();
      await page.setContent('<canvas width="2" height="2"></canvas>');
      await page.evaluate(() => {
        const c = document.querySelector("canvas");
        if (
          !c.getContext("2d").measureText("\u8bbe\u8ba1").width ||
          !c.toDataURL().startsWith("data:image/png")
        )
          throw Error("couldn_t_render_the_design");
      });
      await page.close();
      browserChoice = option;
      return browser;
    } catch {
      await browser?.close().catch(() => {});
    }
  }
  throw new DependencyNeeded("browser", "drawing_components_required");
}
async function browserReady() {
  if (!checking)
    checking = launchRenderBrowser()
      .then((b) => b.close())
      .catch((e) => {
        checking = null;
        throw e;
      });
  await checking;
}
export async function dependencyGuard(action, args = {}) {
  if (
    ["outline_render", "template_ai_start", "canvas_generate", "save_pdf", "canvas_reflow_start"].includes(action)
  )
    await browserReady();
  if (
    action === "xhs_prepare" ||
    action === "xhs_open" ||
    action === "xhs_manage"
  ) {
    try {
      await fs.access(
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      );
    } catch {
      throw new DependencyNeeded(
        "chrome",
        "chrome_is_required_for_xiaohongshu_uploads",
      );
    }
  }
}
export function runPreparationProcess(job, command, args, env = {}) {
  return new Promise((resolve, reject) => {
    job.controller.signal.throwIfAborted();
    const child = spawn(command, args, {
      env: { ...process.env, ...env },
      detached: process.platform !== "win32",
      signal: job.controller.signal,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const abort = () => {
      if (process.platform !== "win32" && child.pid)
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {}
    };
    job.controller.signal.addEventListener("abort", abort, { once: true });
    let detail = "";
    for (const stream of [child.stdout, child.stderr])
      stream.on("data", (b) => {
        detail = (detail + b).slice(-3000);
        const m = detail.match(/(\d+)%/g);
        if (job.feature === "browser" && m)
          job.progress = { percent: Number(m.at(-1).slice(0, -1)) };
      });
    child.once("error", reject);
    child.once("close", (code) => {
      job.controller.signal.removeEventListener("abort", abort);
      code === 0
        ? resolve()
        : reject(Error(detail.slice(-1000) || "component_setup_incomplete"));
    });
  });
}
async function download(job, item, file) {
  job.progress = { downloadedBytes: 0, totalBytes: item.bytes || null };
  const timer = setInterval(() => {
    fs.stat(file)
      .then((s) => {
        job.progress = {
          downloadedBytes: s.size,
          totalBytes: item.bytes || null,
        };
      })
      .catch(() => {});
  }, 300);
  try {
    await runPreparationProcess(job, "/usr/bin/curl", [
      "-fL",
      "--connect-timeout",
      "15",
      "--max-time",
      "900",
      "--retry",
      "2",
      item.url,
      "-o",
      file,
    ]);
  } finally {
    clearInterval(timer);
  }
  const bytes = await fs.readFile(file);
  if (createHash("sha256").update(bytes).digest("hex") !== item.sha256)
    throw Error("the_download_couldn_t_be_verified_try_again");
}
async function prepare(job) {
  const root = path.join(dataRoot, "runtime");
  await fs.mkdir(root, { recursive: true });
  const temp = await fs.mkdtemp(path.join(root, ".prepare-"));
  try {
    if (job.feature === "browser") {
      try {
        await browserReady();
        return;
      } catch {}
      job.message = "downloading_drawing_components";
      await runPreparationProcess(
        job,
        process.execPath,
        [
          path.join(pluginRoot, "node_modules/playwright/cli.js"),
          "install",
          "chromium",
          "--only-shell",
        ],
        { PLAYWRIGHT_BROWSERS_PATH: path.join(root, "browsers") },
      );
      checking = null;
      job.progress = {};
      job.message = "verifying_preview_and_export";
      await browserReady();
    } else {
      if (await findPython(modules)) return;
      let python = await findPython();
      if (!python) {
        const cfg = JSON.parse(
          await fs.readFile(
            path.join(pluginRoot, "config/runtime-downloads.json"),
            "utf8",
          ),
        );
        const item = cfg.python[process.arch];
        if (process.platform !== "darwin" || !item)
          throw Error("automatic_document_setup_is_unavailable_on_this_system");
        job.message = "downloading_document_runtime";
        const file = path.join(temp, "python.tar.gz");
        await download(job, item, file);
        await runPreparationProcess(job, "/usr/bin/tar", [
          "-xzf",
          file,
          "-C",
          temp,
        ]);
        const base = path.join(root, "python-base");
        await fs.rm(base, { recursive: true, force: true });
        await fs.rename(path.join(temp, "python"), base);
        python = path.join(base, "bin/python3");
      }
      job.progress = {};
      job.message = "preparing_document_environment";
      const venv = path.join(root, "python");
      if (python !== path.join(venv, "bin/python3"))
        await runPreparationProcess(job, python, ["-m", "venv", venv]);
      job.message = "installing_document_components";
      await runPreparationProcess(job, path.join(venv, "bin/python3"), [
        "-m",
        "ensurepip",
        "--upgrade",
      ]);
      await runPreparationProcess(job, path.join(venv, "bin/python3"), [
        "-m",
        "pip",
        "install",
        "--disable-pip-version-check",
        "-r",
        path.join(pluginRoot, "requirements-local.txt"),
      ]);
      job.message = "verifying_document_parsing";
      pythonCache.clear();
      if (!(await findPython(modules)))
        throw Error("document_setup_couldn_t_be_verified_try_again");
    }
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
}
export async function dependencyAction(action, args = {}) {
  if (action === "dependency_start") {
    if (!["browser", "python"].includes(args.feature))
      throw Error("install_this_component_manually");
    const existing = active.get(args.feature);
    if (existing) return publicJob(jobs.get(existing));
    for (const [id, j] of jobs)
      if (j.status !== "running" && jobs.size > 30) jobs.delete(id);
    const job = {
      id: randomUUID(),
      feature: args.feature,
      status: "running",
      message: "checking_existing_components",
      progress: {},
      controller: new AbortController(),
    };
    jobs.set(job.id, job);
    active.set(job.feature, job.id);
    void prepare(job)
      .then(
        () => {
          job.status = "completed";
          job.message = "component_setup_ready";
        },
        (e) => {
          job.status = job.controller.signal.aborted ? "cancelled" : "failed";
          job.message = job.controller.signal.aborted
            ? "component_setup_cancelled"
            : e.message;
        },
      )
      .finally(() => active.delete(job.feature));
    return publicJob(job);
  }
  const job = jobs.get(args.preparationId);
  if (!job) throw Error("the_setup_session_expired_try_again");
  if (action === "dependency_cancel") job.controller.abort();
  return publicJob(job);
}
function publicJob(j) {
  return {
    id: j.id,
    feature: j.feature,
    status: j.status,
    message: j.message,
    progress: j.progress,
  };
}
export function stopDependencies() {
  for (const j of jobs.values())
    if (j.status === "running") j.controller.abort();
}
