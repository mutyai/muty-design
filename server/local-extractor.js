import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import { dataRoot, pluginRoot } from "./paths.js";

const execute = promisify(execFile);
export async function localPython(required=[]) {
  const {findPython,DependencyNeeded}=await import('./runtime-dependencies.js');
  const python=await findPython(required);if(python)return python;
  throw new DependencyNeeded('python','document_parser_required');
}

export async function extractionDirectory(filename) {
  const stat = await fs.stat(filename);
  const key = createHash("sha256").update(`local-import-v1:${filename}:${stat.size}:${stat.mtimeMs}`).digest("hex");
  const directory = path.join(dataRoot, "import-cache", key);
  await fs.mkdir(directory, { recursive: true });
  return directory;
}

export async function extractDocument(filename) {
  const directory = await extractionDirectory(filename);
  const cached = path.join(directory, "content.json");
  try {
    const result = JSON.parse(await fs.readFile(cached, "utf8"));
    if (Array.isArray(result.sections)) return result;
  } catch {}
  try {
    const { stdout } = await execute(await localPython((await import('./runtime-dependencies.js')).pythonModules(filename)), [path.join(pluginRoot, "server", "extract-local.py"), filename, directory], {
      timeout: 180000, maxBuffer: 32 * 1024 * 1024,
    });
    const result = JSON.parse(stdout);
    if (result.error) throw new Error(result.error);
    const temporary = `${cached}.${randomUUID()}.tmp`;
    await fs.writeFile(temporary, JSON.stringify(result), "utf8");
    await fs.rename(temporary, cached);
    return result;
  } catch (error) {
    if (error.killed) throw new Error("document_parsing_timed_out");
    if (error.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") throw new Error("document_exceeds_import_capacity");
    throw error;
  }
}

export async function normalizeLocalImage(filename) {
  // Normalize formats before preview/generation; the rest of the app only reads PNG.
  const directory = await extractionDirectory(filename);
  const output = path.join(directory, "image.png");
  if (await fs.stat(output).then((stat) => stat.size > 0).catch(() => false)) return output;
  try {
    await sharp(filename).rotate().resize(2400, 2400, { fit: "inside", withoutEnlargement: true }).png().toFile(output);
    return output;
  } catch {
    const result = await extractDocument(filename);
    const image = result.sections?.[0]?.images?.[0];
    if (!image) throw new Error("image_could_not_be_decoded");
    await sharp(image).rotate().resize(2400, 2400, { fit: "inside", withoutEnlargement: true }).png().toFile(output);
    return output;
  }
}
