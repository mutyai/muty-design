import { chineseUI } from './ui-localization-fixture.js';
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import vm from "node:vm";
import { parseHTML } from "linkedom";
const src = await fs.readFile("web/app.js", "utf8"),
  code = src.slice(
    src.indexOf("async function api("),
    src.indexOf("function toast("),
  );
function setup(handler) {
  const { document } = parseHTML(
    "<html><body><textarea>原创作内容</textarea></body></html>",
  );
  const create = document.createElement.bind(document);
  document.createElement = (tag) => {
    const e = create(tag);
    if (tag === "dialog") {
      e.showModal = () => {};
      e.close = () => {};
    }
    return e;
  };
  const calls = [],
    timers = [];
  const ctx = vm.createContext({...chineseUI,
    isLocal: true,
    window: {},
    document,
    studioSession: {
      getItem() {
        return "test";
      },
    },
    setTimeout: (f) => {
      timers.push(f);
      return timers.length;
    },
    clearTimeout() {},
    fetch: async (_, options) => {
      const req = JSON.parse(options.body);
      calls.push(req);
      const r = handler(req);
      return { ok: !r.error, json: async () => r };
    },
  });
  const api = vm.runInContext(code + ";api", ctx);
  return { api, document, calls, timers };
}
const tick = () => new Promise((r) => setImmediate(r));
test("组件准备完成后复用原请求，阶段进度真实显示，输入保持原样", async () => {
  let ready = false;
  const ui = setup(({ action }) =>
    action === "generate"
      ? ready
        ? { data: "done" }
        : { error: "missing", feature: "python" }
      : action === "dependency_start"
        ? { data: { id: "job" } }
        : {
            data: ready
              ? { status: "completed", message: "已就绪", progress: {} }
              : {
                  status: "running",
                  message: "正在下载",
                  progress: { downloadedBytes: 10, totalBytes: 100 },
                },
          },
  );
  const pending = ui.api("generate", { idea: "当前想法", paths: ["/doc.pdf"] });
  await tick();
  const d = ui.document.querySelector("dialog");
  assert.ok(d);
  await d.querySelector("[data-start]").onclick();
  await tick();
  assert.equal(d.querySelector("progress").value, 10);
  ready = true;
  await ui.timers.shift()();
  assert.equal(await pending, "done");
  assert.equal(ui.document.querySelector("dialog"), null);
  assert.equal(ui.document.querySelector("textarea").textContent, "原创作内容");
  assert.equal(
    JSON.stringify(ui.calls[0].args),
    JSON.stringify(ui.calls.at(-1).args),
  );
});
test("取消会停止后台准备且不重发生成请求；失败可在原弹窗重试", async () => {
  let fail = true;
  const ui = setup(({ action }) =>
    action === "generate"
      ? { error: "missing", feature: "browser" }
      : action === "dependency_start"
        ? { data: { id: "job" } }
        : action === "dependency_cancel"
          ? { data: { status: "cancelled" } }
          : {
              data: {
                status: fail ? "failed" : "running",
                message: "下载失败，请重试",
                progress: {},
              },
            },
  );
  const pending = ui.api("generate");
  const rejected = assert.rejects(pending, /取消/);
  await tick();
  const d = ui.document.querySelector("dialog"),
    button = d.querySelector("[data-start]");
  await button.onclick();
  await tick();
  assert.equal(button.textContent, "重试");
  assert.equal(button.disabled, false);
  fail = false;
  await button.onclick();
  await tick();
  d.querySelector("[data-cancel]").onclick();
  await rejected;
  assert.ok(ui.calls.some((c) => c.action === "dependency_cancel"));
  assert.equal(ui.calls.filter((c) => c.action === "generate").length, 1);
  assert.equal(ui.document.querySelector("textarea").textContent, "原创作内容");
});

test('批量附件取消一次准备后停止读取队列，不为每份附件重复弹窗，附件可重试',async()=>{
 const state={idea:'原想法',imports:[{stageId:'first',status:'queued',args:{paths:['/first.pdf']}},{stageId:'second',status:'queued',args:{paths:['/second.pdf']}}]};let calls=0;
 const context=vm.createContext({...chineseUI,state,refreshCollection(){},activeSources:()=>[],api:async()=>{calls++;throw Object.assign(Error('准备取消'),{code:'DEPENDENCY_CANCELLED'});}});
 const queue=src.slice(src.indexOf('async function processMaterialQueue()'),src.indexOf('async function receiveDroppedFiles('));
 await vm.runInContext('let processingMaterials=false;'+queue+';processMaterialQueue()',context);
 assert.equal(calls,1);assert.equal(state.imports[0].status,'failed');assert.equal(state.imports[1].status,'attached');assert.equal(state.idea,'原想法');
});
