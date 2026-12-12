import fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { loadProject, withProject, checkRevision, writeProject, projectDir, atomicJson } from "./store.js";
import { draftSchema, validateSources } from "./generation.js";
import { renderDraft } from "./render.js";
import { fillXhsComposer, publishCopy, validatePublishCopy, preparationActive, xhsBrowser } from "./xhs-browser.js";
import { publicationContentHash, uploadedContentHash, publicationVersion } from "./publication-version.js";

const controllers = new Map();

async function progress(projectId, taskId, status, message) {
  await withProject(projectId, async (project) => {
    if (project.xhsPreparation?.id !== taskId || !preparationActive(project.xhsPreparation)) return;
    Object.assign(project.xhsPreparation, { status, message, updatedAt: new Date().toISOString() });
    await writeProject(project);
  });
}

export async function xhsAction(name, args) {
  if (name === "xhs_status") return xhsBrowser.inspect();
  if (name === "xhs_manage") {
    await xhsBrowser.openManager();
    return { message: "opened_manage_posts_in_xiaohongshu" };
  }
  if (name === "xhs_confirm_published") {
    return withProject(args.id, async (project) => {
      checkRevision(project, args.revision);
      const task = project.xhsPreparation;
      if (!task || task.id !== args.taskId) throw new Error("xiaohongshu_upload_record_changed");
      if (task.status === "published") return project;
      if (!["ready", "review_needed"].includes(task.status)) throw new Error("confirm_xiaohongshu_post_before_marking_published");
      const confirmedAt = new Date().toISOString();
      const contentHash = await uploadedContentHash(project, task);
      Object.assign(task, {
        status: "published", message: "publication_confirmed_you_can_find_it_under_manage",
        confirmationSource: "user", confirmedAt, updatedAt: confirmedAt, manualPublishRequired: false, contentHash,
      });
      project.xhsPublications ||= [];
      project.xhsPublications.push({ taskId: task.id, title: task.title, draftHash: task.draftHash, contentHash, confirmedAt, confirmationSource: "user" });
      await writeProject(project);
      return project;
    });
  }
  if (name === "xhs_open") {
    const project = args.id ? await loadProject(args.id) : null;
    const task = project?.xhsPreparation;
    if (task?.status === "published") {
      await xhsBrowser.openManager();
      return { message: "marked_as_published_and_opened_manage_posts" };
    }
    if (["ready", "review_needed"].includes(task?.status)) {
      let expected;
      try {
        const draft = draftSchema.parse(JSON.parse(await fs.readFile(path.join(projectDir(project.id), "xiaohongshu", task.id, "draft.json"), "utf8")));
        expected = { ...publishCopy(draft), imageCount: draft.slides.length };
      } catch { /* Older projects may not have a readable upload snapshot. */ }
      const review = await xhsBrowser.review(expected);
      const messages = {
        matching: "xiaohongshu_previous_draft_found",
        empty: "xiaohongshu_previous_draft_gone",
        different: "xiaohongshu_previous_draft_differs",
        login_required: "xiaohongshu_sign_in_to_check_draft",
        unavailable: "xiaohongshu_previous_draft_unavailable",
        unverified: "xiaohongshu_previous_draft_unverified",
      };
      const updated = await withProject(project.id, async (current) => {
        // A slower browser check must not overwrite a new upload or confirmation.
        if (current.xhsPreparation?.id === task.id && ["ready", "review_needed"].includes(current.xhsPreparation.status)) {
          Object.assign(current.xhsPreparation, {
            status: review.state === "matching" ? "ready" : "review_needed",
            message: messages[review.state], review: { ...review, checkedAt: new Date().toISOString() },
          });
          await writeProject(current);
        }
        return current;
      });
      return { project: updated, message: messages[review.state] };
    }
    await xhsBrowser.open();
    return { message: "sign_in_to_xiaohongshu_in_chrome_and_keep" };
  }
  if (name === "xhs_cancel") {
    return withProject(args.id, async (project) => {
      if (preparationActive(project.xhsPreparation)) {
        controllers.get(project.xhsPreparation.id)?.abort();
        Object.assign(project.xhsPreparation, {
          status: "cancelled", message: "preparation_stopped_uploaded_images_and_copy_are_still",
          updatedAt: new Date().toISOString(),
        });
        await writeProject(project);
      }
      return project;
    });
  }

  let snapshot;
  const taskId = randomUUID();
  try {
    await withProject(args.id, async (project) => {
      checkRevision(project, args.revision);
      if (project.job?.status === "running" || preparationActive(project.xhsPreparation))
        throw new Error("xiaohongshu_project_busy");
      if (!project.draft) throw new Error("generate_post_before_upload");
      if (project.xhsPreparation?.status === "published" && args.newPublication !== true)
        throw new Error("xiaohongshu_already_published");
      if (args.requireChanges === true && (await publicationVersion(project))?.changed !== true)
        throw new Error("xiaohongshu_no_verified_publication_changes");
      const draft = draftSchema.parse(project.draft);
      validateSources(project, draft);
      validatePublishCopy(publishCopy(draft));
      xhsBrowser.claim(taskId);
      project.xhsPreparation = {
        id: taskId, status: "rendering", message: "saving_the_project_and_preparing_the_images",
        startedAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
        title: draft.title, imageCount: draft.slides.length,
        draftHash: createHash("sha256").update(JSON.stringify(draft)).digest("hex"),
        contentHash: publicationContentHash(project, draft),
        manualPublishRequired: true,
      };
      await writeProject(project);
      snapshot = structuredClone(project);
    });
  } catch (error) {
    xhsBrowser.release(taskId);
    throw error;
  }

  const controller = new AbortController();
  controllers.set(taskId, controller);
  (async () => {
    try {
      const directory = path.join(projectDir(snapshot.id), "xiaohongshu", taskId);
      await fs.mkdir(directory, { recursive: true });
      await atomicJson(path.join(directory, "draft.json"), snapshot.draft);
      await renderDraft(snapshot, directory);
      controller.signal.throwIfAborted();
      const images = snapshot.draft.slides.map((_, index) =>
        path.join(directory, `${String(index + 1).padStart(2, "0")}.png`),
      );
      await progress(snapshot.id, taskId, "opening", "opening_dedicated_xiaohongshu_chrome");
      const page = await xhsBrowser.open();
      controller.signal.throwIfAborted();
      await fillXhsComposer(page, { ...publishCopy(snapshot.draft), images }, {
        signal: controller.signal,
        onProgress: (status, message) => progress(snapshot.id, taskId, status, message),
      });
      await progress(snapshot.id, taskId, "ready", "xiaohongshu_ready_for_manual_publish");
    } catch (error) {
      await progress(snapshot.id, taskId, controller.signal.aborted ? "cancelled" : "failed",
        controller.signal.aborted ? "xiaohongshu_preparation_stopped_content_kept" : error.message);
    } finally {
      controllers.delete(taskId);
      xhsBrowser.release(taskId);
    }
  })().catch((error) => console.error("Could not save Xiaohongshu preparation status", error.message));
  return snapshot;
}

export function stopXhsPreparations() {
  for (const controller of controllers.values()) controller.abort();
}
