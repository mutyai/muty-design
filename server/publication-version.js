import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { projectDir } from "./store.js";
import { publishCopy } from "./xhs-browser.js";
import { canvasVisual } from "./canvas-document.js";
import { publicationDesign } from "./design.js";

// Compare what is published: copy, ordered image pages and their rendered footer.
// Revisions, generation hints, alternative titles and source citations are excluded.
export function publicationContentHash(project, draft = project.draft) {
  if (!draft) return null;
  const content = {
    ...publishCopy(draft),
    footer: project.name.slice(0, 25),
    slides: draft.slides.map((slide) => slide.canvas ? { canvas: canvasVisual(slide.canvas) } : ({
      kind: slide.kind, title: slide.title, body: slide.body, note: slide.note,
      image: project.sources.find((source) => source.id === slide.imageSourceId)?.images[0] || null,
    })),
  };
  const design = publicationDesign(draft);
  if (design && draft.slides.some((slide) => !slide.canvas)) content.design = design;
  if (draft.slides.every((slide) => slide.canvas)) delete content.footer;
  return createHash("sha256").update(JSON.stringify(content)).digest("hex");
}

export async function uploadedContentHash(project, task) {
  if (task.contentHash) return task.contentHash;
  // Read existing upload snapshots so projects published before this feature work too.
  try {
    const draft = JSON.parse(await fs.readFile(path.join(projectDir(project.id), "xiaohongshu", task.taskId || task.id, "draft.json"), "utf8"));
    return publicationContentHash(project, draft);
  } catch { return null; }
}

export async function publicationVersion(project) {
  const task = project.xhsPreparation;
  const previous = project.xhsPublications?.at(-1) || (task?.status === "published" ? task : null);
  if (!previous) return null;
  const contentHash = await uploadedContentHash(project, previous);
  return {
    taskId: previous.taskId || previous.id,
    title: previous.title,
    confirmedAt: previous.confirmedAt,
    changed: contentHash ? publicationContentHash(project) !== contentHash : null,
  };
}
