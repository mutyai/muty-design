import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const pluginRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
// Keep existing projects in the original default directory.
const legacyWorkspaceFolder = "\u5185\u5bb9\u5de5\u4f5c\u53f0";
export const dataRoot = path.resolve(
  process.env.CONTENT_STUDIO_HOME ||
    path.join(os.homedir(), "Documents", legacyWorkspaceFolder),
);
export const runtimeFile = path.join(dataRoot, "runtime.json");

export function expandPath(value) {
  if (typeof value !== "string" || !value.trim())
    throw new Error("choose_files_or_folders");
  const input = value.trim();
  return path.resolve(
    input.startsWith("~/") ? path.join(os.homedir(), input.slice(2)) : input,
  );
}

export function inside(root, candidate) {
  const relative = path.relative(root, candidate);
  return (
    relative === "" ||
    (!relative.startsWith(`..${path.sep}`) &&
      relative !== ".." &&
      !path.isAbsolute(relative))
  );
}
