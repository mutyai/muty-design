import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { chromium } from "playwright";
import {
  findPython,
  pythonModules,
  launchRenderBrowser,
  dependencyGuard,
  runPreparationProcess,
  DependencyNeeded,
} from "../server/runtime-dependencies.js";
const exec = promisify(execFile);
test("Parser dependencies depend on the document type", () => {
  assert.deepEqual(pythonModules("Report.PDF"), ["pypdf"]);
  assert.deepEqual(pythonModules("deck.pptx"), ["pptx"]);
  assert.deepEqual(pythonModules("notes.docx"), ["docx"]);
  assert.deepEqual(pythonModules("photo.jpg"), []);
});
test("Existing Python checks run on demand and are cached", async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "muty-probe-")),
    bin = path.join(tmp, "python3"),
    log = path.join(tmp, "calls");
  const before = process.env.CONTENT_STUDIO_PYTHON;
  try {
    await fs.writeFile(
      bin,
      '#!/bin/sh\necho checked >> "' + log + '"\nexit 0\n',
      { mode: 0o755 },
    );
    process.env.CONTENT_STUDIO_PYTHON = bin;
    assert.equal(await findPython(["pypdf"]), bin);
    assert.equal(await findPython(["pypdf"]), bin);
    assert.equal((await fs.readFile(log, "utf8")).trim(), "checked");
    await assert.rejects(findPython(["not-a-parser"]), {message:"Invalid document parser component"});
  } finally {
    if (before === undefined) delete process.env.CONTENT_STUDIO_PYTHON;
    else process.env.CONTENT_STUDIO_PYTHON = before;
    await fs.rm(tmp, { recursive: true, force: true });
  }
});
test("Opening and staging work avoid probing the browser and failed render probes close cleanly", async () => {
  const original = chromium.launch;
  let launches = 0,
    closed = 0;
  chromium.launch = async () => {
    launches++;
    return {
      async newPage() {
        throw Error("unusable");
      },
      async close() {
        closed++;
      },
    };
  };
  try {
    for (const action of ["init", "get", "attachment_stage", "template_list"])
      await dependencyGuard(action);
    assert.equal(launches, 0);
    await assert.rejects(
      launchRenderBrowser(),
      (e) => e instanceof DependencyNeeded && e.feature === "browser",
    );
    assert.equal(closed, launches);
    assert.ok(closed >= 3);
  } finally {
    chromium.launch = original;
  }
});
test("Cancelling setup terminates the installation process group", async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "muty-cancel-")),
    marker = path.join(tmp, "late-write"),
    controller = new AbortController();
  const code = `require('child_process').spawn(process.execPath,['-e',${JSON.stringify("setTimeout(()=>require('fs').writeFileSync(" + JSON.stringify(marker) + ",'unexpected'),1200)")}],{stdio:'ignore'});setInterval(()=>{},1000)`;
  try {
    const running = runPreparationProcess(
      { controller, feature: "python" },
      process.execPath,
      ["-e", code],
    );
    const rejected = assert.rejects(running);
    await new Promise((r) => setTimeout(r, 250));
    controller.abort();
    await rejected;
    await new Promise((r) => setTimeout(r, 1300));
    assert.equal(
      await fs.access(marker).then(
        () => true,
        () => false,
      ),
      false,
    );
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});
test(
  "The launcher uses the bundled Node runtime without preparing optional components",
  { skip: process.platform !== "darwin" },
  async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "muty-bootstrap-"));
    try {
      await fs.mkdir(path.join(tmp, "scripts"));
      await fs.copyFile(
        "scripts/launch.sh",
        path.join(tmp, "scripts/launch.sh"),
      );
      await fs.mkdir(path.join(tmp, "runtime/node/bin"), { recursive: true });
      await fs.writeFile(
        path.join(tmp, "runtime/node/bin/node"),
        '#!/bin/sh\nif [ "$1" = -e ]; then exit 0; fi\nprintf "%s\\n" "$@"\n',
        { mode: 0o755 },
      );
      const r = await exec("/bin/sh", [path.join(tmp, "scripts/launch.sh")], {
        env: {
          ...process.env,
          PATH: "/usr/bin:/bin",
          MUTY_NODE_BIN: "",
          CONTENT_STUDIO_HOME: path.join(tmp, "data"),
        },
      });
      assert.deepEqual(r.stdout.trim().split("\n"), [
        "--env-file-if-exists=" + path.join(tmp, ".env.local"), path.join(tmp, "server/mcp.js"),
      ]);
      assert.equal(
        await fs.access(path.join(tmp, "data")).then(
          () => true,
          () => false,
        ),
        false,
      );
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  },
);
