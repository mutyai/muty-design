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
  prompt: "宇宙探索",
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
          p.job = { status: "failed", error: "模拟生图失败" };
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
test("卡片创作直接生成可编辑设计和导出，不启动独立大纲任务", async () => {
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
test("失败重试在原作品续做，复用大纲并保留错误；运行中重试不另开任务", async () => {
  const { invoke, calls } = backend({ failDesign: true });
  const t = await agentWorkflow("creation_task_start", request, invoke);
  const failed = await finished(t.id, invoke);
  assert.equal(failed.status, "failed");
  assert.match(failed.error, /生图失败/);
  await agentWorkflow("creation_task_retry", { taskId: t.id }, invoke);
  await agentWorkflow("creation_task_retry", { taskId: t.id }, invoke);
  const done = await finished(t.id, invoke);
  assert.equal(done.status, "completed");
  assert.equal(done.projectId, failed.projectId);
  assert.equal(calls.filter((x) => x === "creation_new").length, 1);
  assert.equal(calls.filter((x) => x === "outline_generate").length, 0);
  assert.equal(calls.filter((x) => x === "quick_design").length, 2);
});
test("取消自动创作也停止当前生成，保留作品，不继续导出", async () => {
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

test('在工作台停止当前生成也会停止整条自动任务，不误报失败或继续导出',async()=>{const {invoke,calls}=backend({cancelled:true});const t=await agentWorkflow('creation_task_start',request,invoke),done=await finished(t.id,invoke);assert.equal(done.status,'cancelled');assert.ok(!calls.includes('save'));});
