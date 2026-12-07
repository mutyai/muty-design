import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { nativePicker, pickerScript } from "../server/native-picker.js";
const execute = promisify(execFile);

test("系统窗口默认混合选择，JSON 保留中文与换行路径并正确处理取消", async () => {
  let invocation;
  const paths = ["/tmp/中文材料.pdf", "/tmp/目录", "/tmp/有\n换行的文件.md"];
  const result = await nativePicker(undefined, { platform: "darwin", execute: async (...args) => { invocation = args; return { stdout: JSON.stringify(paths) }; } });
  assert.deepEqual(result.paths, paths);
  assert.deepEqual(invocation[1], ["-l", "JavaScript", pickerScript, "mixed"]);
  assert.deepEqual(await nativePicker("mixed", { platform: "darwin", execute: async () => ({ stdout: "[]" }) }), { paths: [] });
  await assert.rejects(nativePicker("invalid"), /选择方式无效/);
  await assert.rejects(nativePicker("mixed", { platform: "linux" }), /拖入文件或文件夹/);
});

test("真实 macOS 选择器同时允许文件、目录和多选，旧调用方式保持可用", { skip: process.platform !== "darwin" }, async () => {
  for (const [kind, canChooseFiles, canChooseDirectories] of [["mixed", true, true], ["files", true, false], ["folder", false, true]]) {
    const { stdout } = await execute("/usr/bin/osascript", ["-l", "JavaScript", pickerScript, "--describe", kind], { timeout: 15000 });
    assert.deepEqual(JSON.parse(stdout), { canChooseFiles, canChooseDirectories, allowsMultipleSelection: true });
  }
});
