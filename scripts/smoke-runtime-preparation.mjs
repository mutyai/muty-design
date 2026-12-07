// Run with only macOS system tools in PATH and an isolated HOME to test a missing Python.
import fs from "node:fs/promises";
import assert from "node:assert/strict";
import path from "node:path";
import {
  dependencyAction,
  findPython,
  stopDependencies,
} from "../server/runtime-dependencies.js";
assert.ok(process.env.CONTENT_STUDIO_HOME?.startsWith("/tmp/muty-runtime-qa-"));
assert.equal(
  await findPython(["pypdf"]),
  null,
  "Expected an isolated machine without compatible Python",
);
try {
  let job = await dependencyAction("dependency_start", { feature: "python" }),
    sawBytes = false,
    last = "";
  for (let i = 0; i < 1200 && job.status === "running"; i++) {
    await new Promise((r) => setTimeout(r, 500));
    job = await dependencyAction("dependency_status", {
      preparationId: job.id,
    });
    sawBytes ||= !!job.progress.downloadedBytes;
    if (job.message !== last) {
      console.log(job.message);
      last = job.message;
    }
  }
  assert.equal(job.status, "completed", job.message);
  assert.ok(sawBytes, "download reported real transferred bytes");
  const python = await findPython(["pypdf", "docx", "pptx", "openpyxl", "PIL"]);
  assert.ok(python.startsWith(process.env.CONTENT_STUDIO_HOME));
  const reused = await dependencyAction("dependency_start", {
    feature: "python",
  });
  await new Promise((r) => setTimeout(r, 1000));
  assert.equal(
    (await dependencyAction("dependency_status", { preparationId: reused.id }))
      .status,
    "completed",
  );
  console.log(
    JSON.stringify({
      privatePython: true,
      allParsers: true,
      downloadProgress: true,
      reuse: true,
    }),
  );
} finally {
  stopDependencies();
  await fs.rm(path.join(process.env.CONTENT_STUDIO_HOME, "runtime"), {
    recursive: true,
    force: true,
  });
}
