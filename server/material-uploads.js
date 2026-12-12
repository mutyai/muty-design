import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { dataRoot, inside } from "./paths.js";
import { documentExtensions, imageExtensions, localImportLimits } from "./local-formats.js";

const uploads = new Map();
const root = path.join(dataRoot, "import-cache", "dropped-files");
function relativePath(value) {
  if (typeof value !== "string" || !value || value.length > 1000 || /[\\\0]/.test(value) || path.isAbsolute(value) || value.split("/").some((part) => !part || [".", ".."].includes(part) || part.startsWith(".")))
    throw new Error("invalid_upload_relative_path");
  return value;
}
function session(id) {
  const item = uploads.get(id);
  if (!item || Date.now() - item.startedAt > 60 * 60 * 1000) throw new Error("file_upload_expired");
  return item;
}
export async function uploadAction(action, args) {
  if (action === "upload_begin") {
    if (!Array.isArray(args.files) || !args.files.length || args.files.length > 500) throw new Error("file_upload_count_limit");
    if (uploads.size >= 4) throw new Error("file_upload_busy");
    const files = new Map(); let total = 0;
    for (const file of args.files) {
      const name = relativePath(file.path), extension = path.extname(name).toLowerCase();
      const max = documentExtensions.has(extension) ? localImportLimits.documentMB : imageExtensions.has(extension) ? localImportLimits.imageMB : localImportLimits.textMB;
      if (!Number.isSafeInteger(file.size) || file.size < 0 || file.size > max * 1024 * 1024) throw new Error(`${path.basename(name)} exceeds ${max} MB or has an invalid file size.`);
      if (files.has(name)) throw new Error("file_upload_duplicate_names");
      total += file.size;
      files.set(name, { size: file.size, written: 0 });
    }
    if (total > 256 * 1024 * 1024) throw new Error("file_upload_batch_size_limit");
    const id = randomUUID(), directory = path.join(root, `.receiving-${id}`);
    uploads.set(id, { files, directory, startedAt: Date.now(), busy: false });
    try {
      await fs.mkdir(directory, { recursive: true });
      for (const name of files.keys()) {
        const destination = path.join(directory, name);
        if (!inside(directory, destination)) throw new Error("invalid_upload_path");
        await fs.mkdir(path.dirname(destination), { recursive: true });
        await fs.writeFile(destination, Buffer.alloc(0), { flag: "wx" });
      }
    } catch (error) { uploads.delete(id); await fs.rm(directory, { recursive: true, force: true }); throw error; }
    return { uploadId: id };
  }
  const item = session(args.uploadId);
  if (item.busy) throw new Error("file_upload_still_receiving");
  item.busy = true;
  try {
    if (action === "upload_chunk") {
      const name = relativePath(args.path), file = item.files.get(name);
      if (!file || args.offset !== file.written) throw new Error("file_upload_chunk_out_of_order");
      if (typeof args.data !== "string" || args.data.length > 720000 || !/^[A-Za-z0-9+/]*={0,2}$/.test(args.data)) throw new Error("invalid_file_upload_data");
      const chunk = Buffer.from(args.data, "base64");
      if (!chunk.length || chunk.length > 512 * 1024 || file.written + chunk.length > file.size) throw new Error("file_upload_size_mismatch");
      await fs.appendFile(path.join(item.directory, name), chunk);
      file.written += chunk.length;
      return { written: file.written };
    }
    if (action === "upload_finish") {
      if ([...item.files.values()].some((file) => file.written !== file.size)) throw new Error("file_upload_incomplete");
      const hash = createHash("sha256");
      for (const name of [...item.files.keys()].sort()) {
        hash.update(JSON.stringify(name));
        hash.update(createHash("sha256").update(await fs.readFile(path.join(item.directory, name))).digest());
      }
      const destination = path.join(root, hash.digest("hex"));
      try { await fs.rename(item.directory, destination); }
      catch (error) {
        if (!["EEXIST", "ENOTEMPTY"].includes(error.code)) throw error;
        await fs.rm(item.directory, { recursive: true, force: true });
      }
      uploads.delete(args.uploadId);
      return { paths: [destination] };
    }
    if (action === "upload_cancel") {
      uploads.delete(args.uploadId);
      await fs.rm(item.directory, { recursive: true, force: true });
      return { cancelled: true };
    }
    throw new Error("Unknown upload action");
  } finally { item.busy = false; }
}
const cleanup = setInterval(() => {
  for (const [id, item] of uploads) {
    if (item.busy || Date.now() - item.startedAt < 60 * 60 * 1000) continue;
    uploads.delete(id); fs.rm(item.directory, { recursive: true, force: true }).catch(() => {});
  }
}, 10 * 60 * 1000);
cleanup.unref();
