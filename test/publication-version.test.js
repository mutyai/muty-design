import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

process.env.CONTENT_STUDIO_HOME = await fs.mkdtemp(path.join(os.tmpdir(), "studio-version-"));
const { publicationContentHash } = await import("../server/publication-version.js");
const { createProject, withProject, writeProject, atomicJson, projectDir } = await import("../server/store.js");
const { action } = await import("../server/service.js");
const draft = {
  title: "三个熟词搭配", body: "先回忆，再核对。", tags: ["英语", "学习"], alternatives: [],
  slides: Array.from({ length: 3 }, (_, i) => ({ kind: i ? "content" : "cover", title: `第${i + 1}页`, body: "原来的正文", note: "提示", sourceIds: [], imageSourceId: null })),
};
const example = { name: "原项目", draft, sources: [{ id: "image-a", images: ["/test/a.png"] }] };

test("仅比较发布内容：文案、页面内容、配图、顺序变化有效，版本号和备选标题不影响判断", () => {
  const original = publicationContentHash(example);
  const metadata = structuredClone(example);
  metadata.revision = 99;
  metadata.brief = "新的生成要求";
  metadata.draft.alternatives = ["未使用的标题"];
  metadata.draft.slides[0].sourceIds = ["citation-only"];
  assert.equal(publicationContentHash(metadata), original);
  for (const mutate of [
    (p) => { p.draft.title += "新"; },
    (p) => { p.draft.body += "新"; },
    (p) => { p.draft.tags.reverse(); },
    (p) => { p.draft.slides[0].title += "新"; },
    (p) => { p.draft.slides[0].body += "新"; },
    (p) => { p.draft.slides[0].note += "新"; },
    (p) => { p.draft.slides[0].imageSourceId = "image-a"; },
    (p) => { p.draft.slides.reverse(); },
    (p) => { p.name += "新"; },
  ]) {
    const changed = structuredClone(example);
    mutate(changed);
    assert.notEqual(publicationContentHash(changed), original);
  }
  const reordered = { ...example, draft: { slides: draft.slides, tags: draft.tags, body: draft.body, alternatives: [], title: draft.title } };
  assert.equal(publicationContentHash(reordered), original, "对象属性顺序与内容无关");
});

test("旧发布记录从上传快照比较，重复应用不误报，修改生效，恢复原稿后清除修改状态", async () => {
  const project = await createProject({ mode: "local", packages: [], warnings: [], sources: [] }, "版本比较");
  await action("edit", { id: project.id, revision: project.revision, draft });
  const taskId = "legacy-upload";
  await atomicJson(path.join(projectDir(project.id), "xiaohongshu", taskId, "draft.json"), draft);
  await withProject(project.id, async (p) => {
    p.xhsPreparation = { id: taskId, status: "published", title: draft.title, draftHash: "legacy-raw-hash" };
    p.xhsPublications = [{ taskId, title: draft.title, draftHash: "legacy-raw-hash", confirmedAt: "2026-11-07T00:00:00Z", confirmationSource: "user" }];
    await writeProject(p);
  });
  let current = await action("get", { id: project.id });
  const history = structuredClone(current.xhsPublications);
  assert.equal(current.xhsPublicationVersion.changed, false);
  const revision = current.revision;
  current = await action("edit", { id: project.id, revision, draft });
  assert.ok(current.revision > revision);
  assert.equal(current.xhsPublicationVersion.changed, false);
  const edited = structuredClone(draft);
  edited.slides[1].body = "修改后的正文";
  current = await action("edit", { id: project.id, revision: current.revision, draft: edited });
  assert.equal(current.xhsPublicationVersion.changed, true);
  assert.equal((await action("get", { id: project.id })).xhsPublicationVersion.changed, true);
  assert.equal(current.xhsPreparation.status, "published", "原发布确认应保留");
  current = await action("edit", { id: project.id, revision: current.revision, draft });
  assert.equal(current.xhsPublicationVersion.changed, false);
  assert.deepEqual(current.xhsPublications, history);
});
