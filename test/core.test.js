import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { importJihu, importLocal } from "../server/importers.js";
import { validateSources } from "../server/generation.js";
import { renderSlide, wrapText } from "../server/render.js";

test("图文换行保留完整英文单词，中文标点跟随前一行", () => {
  const lines = wrapText("address a problem，处理一个问题。", 7);
  assert.ok(lines.some((line) => line.includes("problem")));
  assert.ok(lines.every((line) => !/^[，。？！]/.test(line)));
});

test("记乎的两种字段格式、缺省分类、HTML 和图片引用能被统一解析", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "content-studio-jihu-"));
  await fs.mkdir(path.join(root, "data"));
  await sharp({
    create: { width: 50, height: 30, channels: 3, background: "#789345" },
  })
    .png()
    .toFile(path.join(root, "image.png"));
  await fs.writeFile(
    path.join(root, "manifest.json"),
    JSON.stringify({ name: "测试卡包", pkgid: 42 }),
  );
  await fs.writeFile(
    path.join(root, "data/cards.json"),
    JSON.stringify([
      {
        sn: "old-1",
        data: { 问题: "<b>问题</b>", 答案: '<p>答案</p><img src="image.png">' },
      },
      {
        cid: 13,
        data: {
          word: "address",
          definition: "处理",
          example2: "address a problem",
        },
      },
    ]),
  );
  const parsed = await importJihu(root);
  assert.equal(parsed.sources.length, 2);
  assert.equal(parsed.sources[0].question, "问题");
  assert.equal(parsed.sources[0].images.length, 1);
  assert.equal(parsed.sources[1].answer, "处理");
  assert.match(parsed.sources[1].content, /address a problem/);
  assert.equal(parsed.sources[1].origin.cardId, "13");
  assert.equal((await importJihu(root)).sources[0].id, parsed.sources[0].id);
});

test("本地入口保留图文、拆分长文，并避免重复路径导入", async () => {
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "content-studio-local-"),
  );
  await fs.writeFile(path.join(root, "notes.md"), "知识点\n".repeat(4000));
  await sharp({
    create: { width: 50, height: 30, channels: 3, background: "#a78c3e" },
  })
    .png()
    .toFile(path.join(root, "picture.png"));
  const result = await importLocal([root, path.join(root, "notes.md")]);
  assert.equal(
    result.sources.filter((source) => source.kind === "image").length,
    1,
  );
  assert.ok(
    result.sources.filter((source) => source.kind === "document").length > 1,
  );
  assert.equal(
    result.sources
      .filter((source) => source.kind === "document")
      .map((source) => source.content)
      .join(""),
    "知识点\n".repeat(4000).trim(),
  );
});

test("未知卡片和不存在的配图不能进入稿件", () => {
  const project = { sources: [{ id: "a", images: [] }] };
  assert.throws(
    () =>
      validateSources(project, {
        slides: [{ sourceIds: ["b"], imageSourceId: null }],
      }),
    /不存在的素材/,
  );
  assert.throws(
    () =>
      validateSources(project, {
        slides: [{ sourceIds: ["a"], imageSourceId: "a" }],
      }),
    /图片素材不存在/,
  );
});

test("图文生成真实 1080 乘 1440 PNG，过长文字触发可见错误", async () => {
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "content-studio-render-"),
  );
  const filename = path.join(root, "slide.png");
  await renderSlide(
    {
      kind: "content",
      title: "熟词换个语境再认识",
      body: "address a problem\n处理一个问题",
      note: "先回忆，再看答案",
      imageSourceId: null,
    },
    1,
    5,
    { name: "英语练习", sources: [] },
    filename,
  );
  const metadata = await sharp(filename).metadata();
  assert.equal(metadata.width, 1080);
  assert.equal(metadata.height, 1440);
  await assert.rejects(
    () =>
      renderSlide(
        {
          kind: "cover",
          title: "题目".repeat(80),
          body: "文字".repeat(1000),
          note: "",
          imageSourceId: null,
        },
        0,
        3,
        { name: "测试", sources: [] },
        filename,
      ),
    /内容过长/,
  );
});

test("带原图的多题自测页能完整排版", async () => {
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "content-studio-image-layout-"),
  );
  const image = path.join(root, "source.png");
  await sharp({
    create: { width: 800, height: 500, channels: 3, background: "#dce7c9" },
  })
    .png()
    .toFile(image);
  await renderSlide(
    {
      kind: "quiz",
      title: "先看原图，猜猜这三组",
      body: "给自己10秒，选出更合适的意思：\n\n① address a problem\nA. 处理问题　B. 给问题写地址\n\n② issue a warning\nA. 讨论警告　B. 发出警告\n\n③ hold a patent\nA. 持有专利　B. 申请专利\n\n想好再翻页 →",
      note: "先答题，再看答案",
      imageSourceId: "image",
    },
    1,
    6,
    { name: "图文测试", sources: [{ id: "image", images: [image] }] },
    path.join(root, "page.png"),
  );
  assert.equal(
    (await sharp(path.join(root, "page.png")).metadata()).height,
    1440,
  );
});
