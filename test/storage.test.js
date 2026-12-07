import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";

process.env.CONTENT_STUDIO_HOME = await fs.mkdtemp(
  path.join(os.tmpdir(), "content-studio-storage-"),
);
const { createProject, loadProject } = await import("../server/store.js");
const { action } = await import("../server/service.js");

test("项目保存图片副本，源文件移走后仍可预览，过期编辑被拒绝", async () => {
  const image = path.join(process.env.CONTENT_STUDIO_HOME, "original.png");
  await sharp({
    create: { width: 200, height: 100, channels: 3, background: "#dce7c9" },
  })
    .png()
    .toFile(image);
  const project = await createProject(
    {
      mode: "local",
      inputPaths: [image],
      warnings: [],
      packages: [],
      sources: [
        {
          id: "source-image",
          title: "原图",
          kind: "image",
          content: "",
          category: "本地素材",
          images: [image],
          origin: { path: image },
        },
      ],
    },
    "图片保存测试",
  );
  await fs.unlink(image);
  assert.notEqual(project.sources[0].images[0], image);
  assert.ok(
    (
      await action("asset", { id: project.id, sourceId: "source-image" })
    ).dataUrl.startsWith("data:image/jpeg;base64,"),
  );
  const results = await Promise.allSettled([
    action("configure", {
      id: project.id,
      revision: project.revision,
      topic: "第一个修改",
    }),
    action("configure", {
      id: project.id,
      revision: project.revision,
      topic: "过期修改",
    }),
  ]);
  assert.equal(
    results.filter((result) => result.status === "fulfilled").length,
    1,
  );
  assert.match(
    results.find((result) => result.status === "rejected").reason.message,
    /项目已更新/,
  );
  assert.equal((await loadProject(project.id)).topic, "第一个修改");
});
