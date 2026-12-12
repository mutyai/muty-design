import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { nativePicker, pickerScript } from "../server/native-picker.js";
const execute = promisify(execFile);

test("The picker preserves Unicode and newline paths and handles cancellation", async () => {
  let invocation;
  const paths = ["/tmp/\u4e2d\u6587\u6750\u6599.pdf", "/tmp/\u76ee\u5f55", "/tmp/file\nwith-newline.md"];
  const result = await nativePicker(undefined, { platform: "darwin", execute: async (...args) => { invocation = args; return { stdout: JSON.stringify(paths) }; } });
  assert.deepEqual(result.paths, paths);
  assert.deepEqual(invocation[1], ["-l", "JavaScript", pickerScript, "mixed"]);
  await nativePicker("folder", { platform: "darwin", labels: { title: "Choose source folders", prompt: "Add" },
    execute: async (...args) => { invocation = args; return { stdout: "[]" }; } });
  assert.deepEqual(invocation[1], ["-l", "JavaScript", pickerScript, "folder", "Choose source folders", "Add"]);
  assert.deepEqual(await nativePicker("mixed", { platform: "darwin", execute: async () => ({ stdout: "[]" }) }), { paths: [] });
  await assert.rejects(nativePicker("invalid"), {message:"invalid_file_picker_mode"});
  await assert.rejects(nativePicker("mixed", { platform: "linux" }), {message:"use_drag_and_drop_or_enter_a_local_path"});
});

test("The macOS picker accepts files, directories, and multiple selections", { skip: process.platform !== "darwin" }, async () => {
  for (const [kind, canChooseFiles, canChooseDirectories] of [["mixed", true, true], ["files", true, false], ["folder", false, true]]) {
    const { stdout } = await execute("/usr/bin/osascript", ["-l", "JavaScript", pickerScript, "--describe", kind], { timeout: 15000 });
    assert.deepEqual(JSON.parse(stdout), { canChooseFiles, canChooseDirectories, allowsMultipleSelection: true });
  }
});
