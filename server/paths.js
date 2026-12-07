import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const pluginRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
export const dataRoot = path.resolve(
  process.env.CONTENT_STUDIO_HOME ||
    path.join(os.homedir(), "Documents", "内容工作台"),
);
export const runtimeFile = path.join(dataRoot, "runtime.json");

export function expandPath(value) {
  if (typeof value !== "string" || !value.trim())
    throw new Error("请选择文件或文件夹");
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
