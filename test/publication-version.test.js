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
  title: "Three vocabulary examples", body: "Recall first, then check.", tags: ["English", "Learning"], alternatives: [],
  slides: Array.from({ length: 3 }, (_, i) => ({ kind: i ? "content" : "cover", title: `Page ${i + 1}`, body: "Original body", note: "Hint", sourceIds: [], imageSourceId: null })),
};
const example = { name: "Original project", draft, sources: [{ id: "image-a", images: ["/test/a.png"] }] };

test("Publication comparison includes text, artwork and order and ignores metadata", () => {
  const original = publicationContentHash(example);
  const metadata = structuredClone(example);
  metadata.revision = 99;
  metadata.brief = "New creative brief";
  metadata.draft.alternatives = ["Unused title"];
  metadata.draft.slides[0].sourceIds = ["citation-only"];
  assert.equal(publicationContentHash(metadata), original);
  for (const mutate of [
    (p) => { p.draft.title += " edited"; },
    (p) => { p.draft.body += " edited"; },
    (p) => { p.draft.tags.reverse(); },
    (p) => { p.draft.slides[0].title += " edited"; },
    (p) => { p.draft.slides[0].body += " edited"; },
    (p) => { p.draft.slides[0].note += " edited"; },
    (p) => { p.draft.slides[0].imageSourceId = "image-a"; },
    (p) => { p.draft.slides.reverse(); },
    (p) => { p.name += " edited"; },
  ]) {
    const changed = structuredClone(example);
    mutate(changed);
    assert.notEqual(publicationContentHash(changed), original);
  }
  const reordered = { ...example, draft: { slides: draft.slides, tags: draft.tags, body: draft.body, alternatives: [], title: draft.title } };
  assert.equal(publicationContentHash(reordered), original, "Object property order does not affect content");
});

test("Legacy publication snapshots detect real edits and clear the changed state after reset", async () => {
  const project = await createProject({ mode: "local", packages: [], warnings: [], sources: [] }, "Version comparison");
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
  edited.slides[1].body = "Edited body";
  current = await action("edit", { id: project.id, revision: current.revision, draft: edited });
  assert.equal(current.xhsPublicationVersion.changed, true);
  assert.equal((await action("get", { id: project.id })).xhsPublicationVersion.changed, true);
  assert.equal(current.xhsPreparation.status, "published", "The original publication confirmation is preserved");
  current = await action("edit", { id: project.id, revision: current.revision, draft });
  assert.equal(current.xhsPublicationVersion.changed, false);
  assert.deepEqual(current.xhsPublications, history);
});
