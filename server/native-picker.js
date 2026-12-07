import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const executeFile = promisify(execFile);
export const pickerScript = fileURLToPath(new URL("./native-picker.jxa", import.meta.url));

export async function nativePicker(kind = "mixed", { execute = executeFile, platform = process.platform } = {}) {
  if (!["mixed", "files", "folder"].includes(kind)) throw new Error("文件选择方式无效");
  if (platform !== "darwin") throw new Error("当前系统可拖入文件或文件夹，也可以填写本地路径");
  try {
    const { stdout } = await execute("/usr/bin/osascript", ["-l", "JavaScript", pickerScript, kind], { timeout: 120000 });
    const paths = JSON.parse(stdout.trim());
    if (!Array.isArray(paths) || paths.some((entry) => typeof entry !== "string" || !entry.startsWith("/"))) throw new Error("文件选择结果无效");
    return { paths: [...new Set(paths)] };
  } catch (error) {
    if (error.stderr?.includes("(-128)")) return { paths: [] };
    throw new Error("系统选择窗口未完成，可拖入文件或文件夹，也可以填写本地路径");
  }
}
