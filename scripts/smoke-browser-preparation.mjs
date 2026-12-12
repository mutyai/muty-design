import fs from "node:fs/promises";
import assert from "node:assert/strict";
import path from "node:path";
import { chromium } from "playwright";
import {
  dependencyAction,
  stopDependencies,
  launchRenderBrowser,
} from "../server/runtime-dependencies.js";
assert.ok(process.env.CONTENT_STUDIO_HOME?.startsWith("/tmp/muty-browser-qa-"));
const launch = chromium.launch.bind(chromium);
// Simulate a machine with no reusable browser; still launch the actual newly downloaded binary.
chromium.launch = (options) => {
  if (!options.executablePath?.startsWith(process.env.CONTENT_STUDIO_HOME))
    throw Error("No preinstalled browser in this fixture");
  return launch(options);
};
try {
  let j = await dependencyAction("dependency_start", { feature: "browser" }),
    progress = false,
    last = "";
  for (let i = 0; i < 1200 && j.status === "running"; i++) {
    await new Promise((r) => setTimeout(r, 500));
    j = await dependencyAction("dependency_status", { preparationId: j.id });
    progress ||= j.progress.percent !== undefined;
    if (j.message !== last) {
      console.log(j.message);
      last = j.message;
    }
  }
  assert.equal(j.status, "completed", j.message);
  const b = await launchRenderBrowser();
  const page = await b.newPage();
  await page.setContent("<h1>Standalone rendering test</h1>");
  const png = await page.screenshot();
  assert.ok(png.length > 100);
  await b.close();
  assert.ok(progress, "Actual download percentage observed");
  console.log(
    JSON.stringify({
      privateBrowser: true,
      realPng: true,
      downloadProgress: true,
    }),
  );
} finally {
  stopDependencies();
  await fs.rm(path.join(process.env.CONTENT_STUDIO_HOME, "runtime"), {
    recursive: true,
    force: true,
  });
}
