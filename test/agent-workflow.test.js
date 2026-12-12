import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
process.env.CONTENT_STUDIO_HOME = await fs.mkdtemp(
  path.join(os.tmpdir(), "muty-agent-flow-"),
);
const { agentWorkflow, stopAgentWorkflows } = await import(
  "../server/agent-workflow.js"
);
after(async () => {
  stopAgentWorkflows();
  await fs.rm(process.env.CONTENT_STUDIO_HOME, {
    recursive: true,
    force: true,
  });
});
const request = {
  prompt: "Space exploration",
  pageCount: 3,
  attachments: [],
  templateId: "",
  urls: [],
  export: true,
};
function backend({ failDesign = false, hold = false, cancelled=false } = {}) {
  const calls = [];
  let p = { id: randomUUID(), revision: 1, sources: [] },
    fails = failDesign;
  const invoke = async (name, args) => {
    calls.push(name);
    switch (name) {
      case "creation_new":
        break;
      case "creation_save":
        p.creation = { ...args, attachments: [] };
        break;
      case "outline_generate":
        p.outline = { stage: "editing", pages: [{}, {}, {}] };
        p.job = { id: randomUUID(), status: "completed" };
        break;
      case "quick_design":
      case "outline_render":
        if(cancelled){p.job={status:"cancelled"};break;}
        if (hold) {
          p.job = { id: randomUUID(), status: "running" };
          break;
        }
        if (fails) {
          fails = false;
          p.job = { status: "failed", error: "Simulated artwork failure" };
          break;
        }
        p.outline ||= {pages:[{},{},{}]};
        p.outline.stage = "done";
        p.draft = { slides: [{ canvas: {} }, { canvas: {} }, { canvas: {} }] };
        p.job = { status: "completed" };
        break;
      case "save":
        p.exportPath = "/exports/universe";
        break;
      case "cancel":
        p.job.status = "cancelled";
        break;
    }
    return structuredClone(p);
  };
  return { invoke, calls };
}
async function finished(id, invoke) {
  for (let i = 0; i < 150; i++) {
    const t = await agentWorkflow(
      "creation_task_status",
      { taskId: id },
      invoke,
    );
    if (t.status !== "running") return t;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw Error("test timeout");
}
test("Card creation generates an editable design and export in one flow", async () => {
  const { invoke, calls } = backend();
  const t = await agentWorkflow("creation_task_start", request, invoke),
    done = await finished(t.id, invoke);
  assert.equal(done.status, "completed");
  assert.equal(done.pageCount, 3);
  assert.equal(done.exportPath, "/exports/universe");
  assert.deepEqual(
    calls.filter((x) => x !== "get"),
    [
      "creation_new",
      "creation_save",
      "quick_design",
      "save",
    ],
  );
});
test("Retry resumes the existing work and outline, preserves failures, and avoids duplicate jobs", async () => {
  const { invoke, calls } = backend({ failDesign: true });
  const t = await agentWorkflow("creation_task_start", request, invoke);
  const failed = await finished(t.id, invoke);
  assert.equal(failed.status, "failed");
  assert.match(failed.error, /artwork failure/);
  await agentWorkflow("creation_task_retry", { taskId: t.id }, invoke);
  await agentWorkflow("creation_task_retry", { taskId: t.id }, invoke);
  const done = await finished(t.id, invoke);
  assert.equal(done.status, "completed");
  assert.equal(done.projectId, failed.projectId);
  assert.equal(calls.filter((x) => x === "creation_new").length, 1);
  assert.equal(calls.filter((x) => x === "outline_generate").length, 0);
  assert.equal(calls.filter((x) => x === "quick_design").length, 2);
});
test("Cancelling stops generation and preserves the work without exporting", async () => {
  const { invoke, calls } = backend({ hold: true });
  const t = await agentWorkflow("creation_task_start", request, invoke);
  for (let i = 0; i < 100 && !calls.includes("quick_design"); i++)
    await new Promise((r) => setTimeout(r, 10));
  await agentWorkflow("creation_task_cancel", { taskId: t.id }, invoke);
  await new Promise((r) => setTimeout(r, 1100));
  const stopped = await finished(t.id, invoke);
  assert.equal(stopped.status, "cancelled");
  assert.ok(calls.includes("cancel"));
  assert.ok(!calls.includes("save"));
});

test('Stopping generation in the workbench cancels automation without a failure or export',async()=>{const {invoke,calls}=backend({cancelled:true});const t=await agentWorkflow('creation_task_start',request,invoke),done=await finished(t.id,invoke);assert.equal(done.status,'cancelled');assert.ok(!calls.includes('save'));});
