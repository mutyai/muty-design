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

test("PDF 保留逐页中文来源；扫描页转为可分析图片；加密或损坏文件说明原因", async () => {
  const result = await importLocal([file("document.pdf"), file("scanned.pdf")]);
  assert.equal(result.sources.length, 3);
  assert.match(result.sources[0].content, /第一页.*中文/);
  assert.equal(result.sources[1].origin.page, 2);
  const scanned = result.sources.find((s) => s.origin.scanned);
  assert.equal(scanned.images.length, 1);
  assert.equal((await sharp(scanned.images[0]).metadata()).format, "png");
  assert.ok(result.warnings.some((warning) => warning.includes("没有可提取文字")));
  await assert.rejects(importLocal([file("encrypted.pdf")]), /加密/);
  await assert.rejects(importLocal([file("bad.pdf")]), /导入失败/);
});

test("DOCX 提取章节、表格与配图，PPTX 保留幻灯片顺序、备注和表格", async () => {
  const word = await importLocal([file("word.docx")]);
  assert.equal(word.sources.length, 2);
  assert.match(word.sources[0].content, /DOCX paragraph preserves 中文知识点/);
  assert.match(word.sources[0].content, /项目\t数量/);
  assert.match(word.sources[0].content, /语义层\t0/);
  assert.equal(word.sources[0].images.length, 1);
  const deck = await importLocal([file("slides.pptx")]);
  assert.deepEqual(deck.sources.map((s) => s.origin.slide), [1, 2]);
  assert.match(deck.sources[0].content, /Speaker notes 1/);
  assert.match(deck.sources[1].content, /Data\t42/);
  assert.equal(deck.sources[1].images.length, 1);
});

test("Excel 保留工作表、行号、零值和无缓存公式，不执行公式", async () => {
  const result = await importLocal([file("workbook.xlsx")]);
  assert.deepEqual(result.sources.map((s) => s.origin.sheet), ["中文工作表", "中文工作表", "Second"]);
  assert.equal(result.sources[1].origin.rowStart, 101);
  assert.match(result.sources[0].content, /产品甲\t0\t=B2\+1（无缓存结果）/);
  assert.match(result.sources[0].content, /False/);
  assert.match(result.sources[2].content, /Second sheet/);
  assert.ok(result.warnings.some((w) => w.includes("无缓存") || w.includes("未保存计算结果")));
});

test("DOC、PPT、XLS 和 OpenDocument 经本机转换后真正读取内容", async (t) => {
  if (!legacy) return t.skip("本机没有 LibreOffice；主流新格式测试不依赖该转换器");
  for (const [name, expected] of [["word.doc", /DOCX paragraph/], ["slides.ppt", /Slide body 1/], ["workbook.xls", /产品甲/], ["word.odt", /DOCX paragraph/], ["slides.odp", /Slide body 1/], ["workbook.ods", /产品甲/], ["example.rtf", /RTF source content/]]) {
    const result = await importLocal([file(name)]);
    assert.match(result.sources.map((s) => s.content).join("\n"), expected, name);
    const originalPath = await fs.realpath(file(name));
    assert.ok(result.sources.every((s) => s.origin.path === originalPath));
  }
});

test("BMP、TIFF、AVIF 和 HEIC 规范化后能预览；批量图片完整选择并自动分批", async () => {
  const names = ["picture.bmp", "picture.tiff", "picture.avif", ...(process.platform === "darwin" ? ["picture.heic"] : [])];
  const result = await importLocal(names.map(file));
  assert.equal(result.sources.length, names.length);
  for (const source of result.sources) assert.equal((await sharp(source.images[0]).metadata()).format, "png");
  const images = path.join(fixture, "batch-images");
  await fs.mkdir(images);
  for (let i = 0; i < 12; i++) await fs.copyFile(file("picture.png"), path.join(images, `${String(i).padStart(2, "0")}.png`));
  await fs.writeFile(path.join(images, "notes.txt"), "批量图片说明");
  const imported = await importLocal([images]);
  const project = await createProject(imported, "图片预算验证");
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

test("文件夹批量导入支持文本代码与多编码，失败文件不阻断其余素材，大小限制明确", async () => {
  const result = await importLocal([file("chinese.txt"), file("utf16.txt"), file("notes.yaml"), file("table.tsv"), file("source.py"), file("email.eml"), file("bad.pdf"), file("encrypted.pdf")]);
  const text = result.sources.map((s) => s.content).join("\n");
  assert.match(text, /中文编码材料/);
  assert.match(text, /UTF16 中文内容/);
  assert.match(text, /subject: 语义层/);
  assert.match(text, /项目\t数量/);
  assert.match(text, /print\('semantic layer'\)/);
  assert.match(text, /Email 中文正文/);
  assert.equal(result.warnings.filter((w) => w.includes("导入失败")).length, 2);
  const large = file("too-large.pdf");
  await fs.writeFile(large, "");
  await fs.truncate(large, 101 * 1024 * 1024);
  await assert.rejects(importLocal([large]), /100 MB/);
});

test("EPUB 按书脊顺序读取章节，网页归档只提取正文", async () => {
  const result = await importLocal([file("book.epub"), file("archive.mhtml")]);
  assert.equal(result.sources.length, 2);
  assert.match(result.sources[0].content, /EPUB 第一章/);
  assert.equal(result.sources[0].origin.chapter, 1);
  assert.doesNotMatch(result.sources[0].content, /script must not/);
  assert.match(result.sources[1].content, /MHTML 标题/);
  assert.doesNotMatch(result.sources[1].content, /<html>/);
});
