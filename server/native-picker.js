import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const executeFile = promisify(execFile);
export const pickerScript = fileURLToPath(new URL("./native-picker.jxa", import.meta.url));

export async function nativePicker(kind = "mixed", { execute = executeFile, platform = process.platform, labels } = {}) {
  if (!["mixed", "files", "folder"].includes(kind)) throw new Error("invalid_file_picker_mode");
  if (platform !== "darwin") throw new Error("use_drag_and_drop_or_enter_a_local_path");
  try {
    const { stdout } = await execute("/usr/bin/osascript", ["-l", "JavaScript", pickerScript, kind, ...(typeof labels?.title === "string" && typeof labels?.prompt === "string" ? [labels.title.slice(0,100), labels.prompt.slice(0,40)] : [])], { timeout: 120000 });
    const paths = JSON.parse(stdout.trim());
    if (!Array.isArray(paths) || paths.some((entry) => typeof entry !== "string" || !entry.startsWith("/"))) throw new Error("file_picker_result_invalid");
    return { paths: [...new Set(paths)] };
  } catch (error) {
    if (error.stderr?.includes("(-128)")) return { paths: [] };
    throw new Error("file_picker_did_not_complete");
  }
}
