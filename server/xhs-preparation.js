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
    return { message: "已打开小红书笔记管理，可查看已发布内容" };
  }
  if (name === "xhs_confirm_published") {
    return withProject(args.id, async (project) => {
      checkRevision(project, args.revision);
      const task = project.xhsPreparation;
      if (!task || task.id !== args.taskId) throw new Error("上传记录已变化，请刷新后确认对应稿件");
      if (task.status === "published") return project;
      if (!["ready", "review_needed"].includes(task.status)) throw new Error("请先完成上传并确认在小红书发布，再标记已发布");
      const confirmedAt = new Date().toISOString();
      const contentHash = await uploadedContentHash(project, task);
      Object.assign(task, {
        status: "published", message: "你已确认这篇笔记发布完成，可在小红书笔记管理中查看",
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
      return { message: "这篇笔记已标记为发布完成，已打开小红书笔记管理" };
    }
    if (["ready", "review_needed"].includes(task?.status)) {
      let expected;
      try {
        const draft = draftSchema.parse(JSON.parse(await fs.readFile(path.join(projectDir(project.id), "xiaohongshu", task.id, "draft.json"), "utf8")));
        expected = { ...publishCopy(draft), imageCount: draft.slides.length };
      } catch { /* Older projects may not have a readable upload snapshot. */ }
      const review = await xhsBrowser.review(expected);
      const messages = {
        matching: "已找到上次上传的稿件，请在小红书检查并发布",
        empty: "小红书窗口中已没有上次上传的稿件。若已发布，请标记“我已发布”；也可先到笔记管理核实。",
        different: "窗口中的稿件与本项目上次上传的版本不同，已保留浏览器内容。请确认原稿是否已发布。",
        login_required: "需要先登录小红书，才能检查上次上传的稿件。",
        unavailable: "暂时无法确认上次上传的稿件，请检查小红书窗口；如果已发布，可标记“我已发布”。",
        unverified: "当前页面无法确认上次上传的稿件。可到笔记管理核实，或在发布后标记“我已发布”。",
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
    return { message: "小红书 Chrome 窗口已打开，请登录并保持窗口打开" };
  }
  if (name === "xhs_cancel") {
    return withProject(args.id, async (project) => {
      if (preparationActive(project.xhsPreparation)) {
        controllers.get(project.xhsPreparation.id)?.abort();
        Object.assign(project.xhsPreparation, {
          status: "cancelled", message: "已停止准备，Chrome 中已上传的图片或文案保留供你处理",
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
        throw new Error("当前项目正在处理任务，请等待完成或先取消");
      if (!project.draft) throw new Error("请先生成图文");
      if (project.xhsPreparation?.status === "published" && args.newPublication !== true)
        throw new Error("这篇稿件已标记为发布完成。如需另发一篇，请选择“作为新帖发布”或“再次发布相同内容”");
      if (args.requireChanges === true && (await publicationVersion(project))?.changed !== true)
        throw new Error("当前内容与上次发布一致或暂时无法比较版本。请刷新后查看；如需重复发布，可选择“再次发布相同内容”");
      const draft = draftSchema.parse(project.draft);
      validateSources(project, draft);
      validatePublishCopy(publishCopy(draft));
      xhsBrowser.claim(taskId);
      project.xhsPreparation = {
        id: taskId, status: "rendering", message: "正在保存本次稿件并生成有序图片",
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
      await progress(snapshot.id, taskId, "opening", "正在打开工作台专用 Chrome");
      const page = await xhsBrowser.open();
      controller.signal.throwIfAborted();
      await fillXhsComposer(page, { ...publishCopy(snapshot.draft), images }, {
        signal: controller.signal,
        onProgress: (status, message) => progress(snapshot.id, taskId, status, message),
      });
      await progress(snapshot.id, taskId, "ready", "图片和文案已填好，请在 Chrome 检查并手动点击“发布”");
    } catch (error) {
      await progress(snapshot.id, taskId, controller.signal.aborted ? "cancelled" : "failed",
        controller.signal.aborted ? "准备已停止，浏览器中的内容已保留" : error.message);
    } finally {
      controllers.delete(taskId);
      xhsBrowser.release(taskId);
    }
  })().catch((error) => console.error("小红书准备状态保存失败", error.message));
  return snapshot;
}

export function stopXhsPreparations() {
  for (const controller of controllers.values()) controller.abort();
}
