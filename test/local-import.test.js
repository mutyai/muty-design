import test, { before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import sharp from "sharp";

process.env.CONTENT_STUDIO_HOME = await fs.mkdtemp(path.join(os.tmpdir(), "studio-local-import-"));
const { importLocal } = await import("../server/importers.js");
const { localPython } = await import("../server/local-extractor.js");
const { createProject } = await import("../server/store.js");
const { action } = await import("../server/service.js");
const execute = promisify(execFile);
const fixture = await fs.mkdtemp(path.join(os.tmpdir(), "studio-format-fixtures-"));
const file = (name) => path.join(fixture, name);
let legacy = false;
before(async () => {
  await execute(await localPython(), [new URL("./local-fixtures.py", import.meta.url).pathname, fixture], { timeout: 30000 });
  await sharp(file("picture.png")).avif().toFile(file("picture.avif"));
  if (process.platform === "darwin")
    await execute("/usr/bin/sips", ["-s", "format", "heic", file("picture.png"), "--out", file("picture.heic")]);
  try {
    await execute("soffice", ["--version"], { timeout: 10000 });
    const profile = new URL("file://" + path.join(fixture, "office-profile")).href;
    for (const [input, target] of [["word.docx", "doc:MS Word 97"], ["slides.pptx", "ppt:MS PowerPoint 97"], ["workbook.xlsx", "xls:MS Excel 97"], ["word.docx", "odt"], ["slides.pptx", "odp"], ["workbook.xlsx", "ods"]]) {
      await execute("soffice", ["-env:UserInstallation=" + profile, "--headless", "--convert-to", target, "--outdir", fixture, file(input)], { timeout: 45000 });
      await fs.stat(file(path.parse(input).name + "." + target.split(":")[0]));
    }
    legacy = true;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
});

test("PDF import preserves Chinese by page, renders scans, and explains invalid or encrypted files", async () => {
  const result = await importLocal([file("document.pdf"), file("scanned.pdf")]);
  assert.equal(result.sources.length, 3);
  assert.match(result.sources[0].content, /\u7b2c\u4e00\u9875.*\u4e2d\u6587/);
  assert.equal(result.sources[1].origin.page, 2);
  const scanned = result.sources.find((s) => s.origin.scanned);
  assert.equal(scanned.images.length, 1);
  assert.equal((await sharp(scanned.images[0]).metadata()).format, "png");
  assert.ok(result.warnings.some((warning) => warning.includes("no extractable text")));
  await assert.rejects(importLocal([file("encrypted.pdf")]), /encrypted/i);
  await assert.rejects(importLocal([file("bad.pdf")]), /could not be imported/i);
});

test("DOCX extracts sections, tables and images, while PPTX preserves order, notes and tables", async () => {
  const word = await importLocal([file("word.docx")]);
  assert.equal(word.sources.length, 2);
  assert.match(word.sources[0].content, /DOCX paragraph preserves \u4e2d\u6587\u77e5\u8bc6\u70b9/);
  assert.match(word.sources[0].content, /\u9879\u76ee\t\u6570\u91cf/);
  assert.match(word.sources[0].content, /\u8bed\u4e49\u5c42\t0/);
  assert.equal(word.sources[0].images.length, 1);
  const deck = await importLocal([file("slides.pptx")]);
  assert.deepEqual(deck.sources.map((s) => s.origin.slide), [1, 2]);
  assert.match(deck.sources[0].content, /Speaker notes 1/);
  assert.match(deck.sources[1].content, /Data\t42/);
  assert.equal(deck.sources[1].images.length, 1);
});

test("Excel preserves sheets, row numbers, zero values and unevaluated formulas", async () => {
  const result = await importLocal([file("workbook.xlsx")]);
  assert.deepEqual(result.sources.map((s) => s.origin.sheet), ["\u4e2d\u6587\u5de5\u4f5c\u8868", "\u4e2d\u6587\u5de5\u4f5c\u8868", "Second"]);
  assert.equal(result.sources[1].origin.rowStart, 101);
  assert.match(result.sources[0].content, /\u4ea7\u54c1\u7532\t0\t=B2\+1 \(no cached result\)/);
  assert.match(result.sources[0].content, /False/);
  assert.match(result.sources[2].content, /Second sheet/);
  assert.ok(result.warnings.some((w) => w.includes("no cached result") || w.includes("without cached results")));
});

test("Legacy Office and OpenDocument files import through local conversion", async (t) => {
  if (!legacy) return t.skip("LibreOffice is unavailable. Modern formats are tested independently.");
  for (const [name, expected] of [["word.doc", /DOCX paragraph/], ["slides.ppt", /Slide body 1/], ["workbook.xls", /\u4ea7\u54c1\u7532/], ["word.odt", /DOCX paragraph/], ["slides.odp", /Slide body 1/], ["workbook.ods", /\u4ea7\u54c1\u7532/], ["example.rtf", /RTF source content/]]) {
    const result = await importLocal([file(name)]);
    assert.match(result.sources.map((s) => s.content).join("\n"), expected, name);
    const originalPath = await fs.realpath(file(name));
    assert.ok(result.sources.every((s) => s.origin.path === originalPath));
  }
});

test("Normalized images preview correctly and batches retain all selected images", async () => {
  const names = ["picture.bmp", "picture.tiff", "picture.avif", ...(process.platform === "darwin" ? ["picture.heic"] : [])];
  const result = await importLocal(names.map(file));
  assert.equal(result.sources.length, names.length);
  for (const source of result.sources) assert.equal((await sharp(source.images[0]).metadata()).format, "png");
  const images = path.join(fixture, "batch-images");
  await fs.mkdir(images);
  for (let i = 0; i < 12; i++) await fs.copyFile(file("picture.png"), path.join(images, `${String(i).padStart(2, "0")}.png`));
  await fs.writeFile(path.join(images, "notes.txt"), "Batch image notes");
  const imported = await importLocal([images]);
  const project = await createProject(imported, "Image budget check");
  assert.equal(project.sources.length, 13);
  assert.equal(project.selectedSourceIds.length, 13);
  const selected = project.sources.filter((s) => project.selectedSourceIds.includes(s.id));
  assert.equal(new Set(selected.flatMap((s) => s.images)).size, 12);
  const publicProject = await action("get", { id: project.id });
  assert.equal(publicProject.analysisPlan.strategy, "batched");
  assert.equal(publicProject.analysisPlan.batchCount, 2);
  const preview = await action("asset", { id: project.id, sourceId: selected.find((s) => s.images.length).id });
  assert.match(preview.dataUrl, /^data:image\/jpeg;base64,/);
});

test("Folder imports support text, code and multiple encodings and isolate file failures", async () => {
  const result = await importLocal([file("chinese.txt"), file("utf16.txt"), file("notes.yaml"), file("table.tsv"), file("source.py"), file("email.eml"), file("bad.pdf"), file("encrypted.pdf")]);
  const text = result.sources.map((s) => s.content).join("\n");
  assert.match(text, /\u4e2d\u6587\u7f16\u7801\u6750\u6599/);
  assert.match(text, /UTF16 \u4e2d\u6587\u5185\u5bb9/);
  assert.match(text, /subject: \u8bed\u4e49\u5c42/);
  assert.match(text, /\u9879\u76ee\t\u6570\u91cf/);
  assert.match(text, /print\('semantic layer'\)/);
  assert.match(text, /Email \u4e2d\u6587\u6b63\u6587/);
  assert.equal(result.warnings.filter((w) => w.includes("could not be imported")).length, 2);
  const large = file("too-large.pdf");
  await fs.writeFile(large, "");
  await fs.truncate(large, 101 * 1024 * 1024);
  await assert.rejects(importLocal([large]), /100 MB/);
});

test("EPUB follows spine order and archived web files extract article text", async () => {
  const result = await importLocal([file("book.epub"), file("archive.mhtml")]);
  assert.equal(result.sources.length, 2);
  assert.match(result.sources[0].content, /EPUB \u7b2c\u4e00\u7ae0/);
  assert.equal(result.sources[0].origin.chapter, 1);
  assert.doesNotMatch(result.sources[0].content, /script must not/);
  assert.match(result.sources[1].content, /MHTML \u6807\u9898/);
  assert.doesNotMatch(result.sources[1].content, /<html>/);
});
