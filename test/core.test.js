import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { importJihu, importLocal } from "../server/importers.js";
import { validateSources } from "../server/generation.js";
import { renderSlide, wrapText } from "../server/render.js";

test("Line wrapping preserves English words and keeps Chinese punctuation on the preceding line", () => {
  const lines = wrapText("address a problem，\u5904\u7406\u4e00\u4e2a\u95ee\u9898\u3002", 7);
  assert.ok(lines.some((line) => line.includes("problem")));
  assert.ok(lines.every((line) => !/^[，\u3002？！]/.test(line)));
});

test("Both Jihu field formats support default categories, HTML and linked images", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "content-studio-jihu-"));
  await fs.mkdir(path.join(root, "data"));
  await sharp({
    create: { width: 50, height: 30, channels: 3, background: "#789345" },
  })
    .png()
    .toFile(path.join(root, "image.png"));
  await fs.writeFile(
    path.join(root, "manifest.json"),
    JSON.stringify({ name: "Sample deck", pkgid: 42 }),
  );
  await fs.writeFile(
    path.join(root, "data/cards.json"),
    JSON.stringify([
      {
        sn: "old-1",
        data: { "\u95ee\u9898": "<b>Question</b>",  "\u7b54\u6848": '<p>Answer</p><img src="image.png">' },
      },
      {
        cid: 13,
        data: {
          word: "address",
          definition: "Handle",
          example2: "address a problem",
        },
      },
    ]),
  );
  const parsed = await importJihu(root);
  assert.equal(parsed.sources.length, 2);
  assert.equal(parsed.sources[0].question, "Question");
  assert.equal(parsed.sources[0].images.length, 1);
  assert.equal(parsed.sources[1].answer, "Handle");
  assert.match(parsed.sources[1].content, /address a problem/);
  assert.equal(parsed.sources[1].origin.cardId, "13");
  assert.equal((await importJihu(root)).sources[0].id, parsed.sources[0].id);
});

test("Local import preserves text and images, chunks long content and deduplicates paths", async () => {
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "content-studio-local-"),
  );
  await fs.writeFile(path.join(root, "notes.md"), "Note\n".repeat(4000));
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
    "Note\n".repeat(4000).trim(),
  );
});

test("Drafts reject unknown cards and missing artwork", () => {
  const project = { sources: [{ id: "a", images: [] }] };
  assert.throws(
    () =>
      validateSources(project, {
        slides: [{ sourceIds: ["b"], imageSourceId: null }],
      }),
    { message: "post_references_missing_source" },
  );
  assert.throws(
    () =>
      validateSources(project, {
        slides: [{ sourceIds: ["a"], imageSourceId: "a" }],
      }),
    { message: "page_references_missing_image" },
  );
});

test("Rendering creates 1080 by 1440 PNGs and reports oversized text", async () => {
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "content-studio-render-"),
  );
  const filename = path.join(root, "slide.png");
  await renderSlide(
    {
      kind: "content",
      title: "Vocabulary in context",
      body: "address a problem\nhandle an issue",
      note: "Recall the word before checking the answer",
      imageSourceId: null,
    },
    1,
    5,
    { name: "English practice", sources: [] },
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
          title: "Title".repeat(80),
          body: "Text".repeat(1000),
          note: "",
          imageSourceId: null,
        },
        0,
        3,
        { name: "Test", sources: [] },
        filename,
      ),
    {message:"legacy_plain_copy_overflow"},
  );
});

test("A quiz with an original image lays out completely", async () => {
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
      title: "Look at the image and answer the quiz",
      body: "Take ten seconds and choose the best meaning:\n\n① address a problem\nA. Handle an issue  B. Write an address\n\n② issue a warning\nA. Discuss an alert  B. Give an alert\n\n③ hold a patent\nA. Own a patent  B. Apply for a patent\n\nTurn the page when ready →",
      note: "Answer before checking",
      imageSourceId: "image",
    },
    1,
    6,
    { name: "Post test", sources: [{ id: "image", images: [image] }] },
    path.join(root, "page.png"),
  );
  assert.equal(
    (await sharp(path.join(root, "page.png")).metadata()).height,
    1440,
  );
});
