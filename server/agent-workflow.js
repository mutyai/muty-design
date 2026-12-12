// Persist the orchestration, while reusing the same generation and validation as the UI.
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { dataRoot } from "./paths.js";
import { atomicJson } from "./store.js";
import {canQuickDesign} from './quick-design.js';
const active = new Map(),
  directory = path.join(dataRoot, "creation-tasks");
const file = (id) => {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw Error("invalid_creation_task_id");
  return path.join(directory, id + ".json");
};
const save = (t) =>
  atomicJson(file(t.id), { ...t, updatedAt: new Date().toISOString() });
async function read(id) {
  const t = JSON.parse(await fs.readFile(file(id), "utf8"));
  if (t.status === "running" && !active.has(id)) {
    t.status = "interrupted";
    t.error = "creation_task_interrupted_by_restart";
    await save(t);
  }
  return t;
}
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function run(t, invoke, controller) {
  const checkpoint = async (phase) => {
    controller.signal.throwIfAborted();
    const now=Date.now();
    if(t.phaseStartedAt){t.phaseDurationsMs||={};t.phaseDurationsMs[t.phase]=(t.phaseDurationsMs[t.phase]||0)+now-t.phaseStartedAt;}
    t.phaseStartedAt=now;
    t.phase = phase;
    await save(t);
  };
  const wait = async (p) => {
    while (p.job?.status === "running") {
      await pause(1000);
      controller.signal.throwIfAborted();
      p = await invoke("get", { id: p.id });
    }
    if (p.job?.status === "cancelled")
      throw Object.assign(Error("creation_stopped_completed_content_kept"), {
        code: "TASK_CANCELLED",
      });
    if (p.job?.status !== "completed")
      throw Error(p.job?.error || "generation_stopped");
    return p;
  };
  try {
    await checkpoint("preparing");
    let p = t.projectId
      ? await invoke("get", { id: t.projectId })
      : await invoke("creation_new");
    t.projectId = p.id;
    await save(t);
    if (!p.creation) {
      p = await invoke("creation_save", {
        id: p.id,
        revision: p.revision,
        prompt: t.request.prompt,
        pageCount: t.request.pageCount,
        templateId: t.request.templateId,
        attachments: t.request.attachments,
      });
    }
    if (!t.materialsImported) {
      const paths = (p.creation?.attachments || []).map((a) => a.path);
      if (paths.length || t.request.urls?.length) await checkpoint("reading");
      if (paths.length)
        p = await invoke("add_sources", {
          id: p.id,
          revision: p.revision,
          paths,
        });
      if (t.request.urls?.length)
        p = await invoke("add_sources", {
          id: p.id,
          revision: p.revision,
          kind: "web",
          urls: t.request.urls,
        });
      t.materialsImported = true;
      await save(t);
    }
    if (p.draft?.slides?.length && p.draft.slides.every(slide=>slide.canvas)) {
      // A completed canvas is the checkpoint even if a later edit job failed.
    }else if(canQuickDesign(p)&&(!p.outline||p.job?.type==='quick-design')){
      if(!p.draft||p.job?.status!=='completed'){
        await checkpoint('design');
        p=await wait(await invoke('quick_design',{id:p.id,revision:p.revision,designPlan:t.request.designPlan,artworkMode:t.request.artworkMode}));
      }
    }else{
    if (!p.outline) {
      await checkpoint("outline");
      p = await wait(
        await invoke("outline_generate", { id: p.id, revision: p.revision }),
      );
    }
    if (p.outline.stage !== "done" || !p.draft) {
      await checkpoint("design");
      p = await wait(
        await invoke("outline_render", { id: p.id, revision: p.revision }),
      );
    }
    }
    if (t.request.export) {
      await checkpoint("export");
      p = await invoke("save", { id: p.id, revision: p.revision });
      t.exportPath = p.exportPath;
    }
    controller.signal.throwIfAborted();
    await checkpoint("completed");
    t.status = "completed";
    t.pageCount = p.draft.slides.length;
  } catch (e) {
    const cancelled = controller.signal.aborted || e.code === "TASK_CANCELLED";
    t.status = cancelled ? "cancelled" : "failed";
    t.error = cancelled ? "creation_stopped_completed_content_kept" : e.message;
    t.feature = e.feature;
  } finally {
    await save(t);
    active.delete(t.id);
  }
}
function launch(t, invoke) {
  const c = new AbortController();
  active.set(t.id, c);
  void run(t, invoke, c).catch((e) =>
    console.error("Could not save creation task status", e.message),
  );
}
export async function agentWorkflow(name, args, invoke) {
  if (name === "creation_task_start") {
    const t = {
      id: randomUUID(),
      status: "running",
      phase: "preparing",
      createdAt: new Date().toISOString(),
      request: args,
    };
    await save(t);
    launch(t, invoke);
    return t;
  }
  let t = await read(args.taskId);
  if (
    name === "creation_task_status" &&
    t.status === "running" &&
    args.waitSeconds
  ) {
    const phase = t.phase,
      deadline =
        Date.now() + Math.min(30, Math.max(0, args.waitSeconds)) * 1000;
    while (
      t.status === "running" &&
      t.phase === phase &&
      Date.now() < deadline
    ) {
      if(t.projectId){const p=await invoke('get',{id:t.projectId});if(p.job?.progress?.phase==='awaiting-assets')break;}
      await pause(1000);
      t = await read(args.taskId);
    }
  }
  if (name === "creation_task_cancel") {
    active.get(t.id)?.abort();
    if (t.projectId) {
      const p = await invoke("get", { id: t.projectId });
      if (p.job?.status === "running")
        await invoke("cancel", { id: p.id, jobId: p.job.id });
    }
    if (t.status === "running") {
      t.status = "cancelled";
      t.error = "creation_stopped_completed_content_kept";
      await save(t);
    }
    return t;
  }
  if (name === "creation_task_retry") {
    if (active.has(t.id) || t.status === "completed") return t;
    t.status = "running";
    delete t.error;
    delete t.feature;
    await save(t);
    launch(t, invoke);
    return t;
  }
  if (t.projectId) {
    const p = await invoke("get", { id: t.projectId });
    return {
      ...t,
      progress: p.job?.progress,
      job: p.job
        ? { id: p.job.id, status: p.job.status, error: p.job.error }
        : null,
    };
  }
  return t;
}
export function stopAgentWorkflows() {
  for (const c of active.values()) c.abort();
}
