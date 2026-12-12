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

test("Stored image copies remain previewable after moving originals, and stale edits are rejected", async () => {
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
          title: "Original image",
          kind: "image",
          content: "",
          category: "Local source",
          images: [image],
          origin: { path: image },
        },
      ],
    },
    "Image storage test",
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
      topic: "First edit",
    }),
    action("configure", {
      id: project.id,
      revision: project.revision,
      topic: "Stale edit",
    }),
  ]);
  assert.equal(
    results.filter((result) => result.status === "fulfilled").length,
    1,
  );
  assert.match(
    results.find((result) => result.status === "rejected").reason.message,
    /project_revision_changed/,
  );
  assert.equal((await loadProject(project.id)).topic, "First edit");
});
