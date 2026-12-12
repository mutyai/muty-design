import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { convert } from "html-to-text";
import { expandPath, inside } from "./paths.js";

import { imageExtensions, documentExtensions, localExtensions, localFormatSummary, localImportLimits } from "./local-formats.js";
import { extractDocument, normalizeLocalImage } from "./local-extractor.js";
export { imageExtensions } from "./local-formats.js";

const idFor = (value) =>
  createHash("sha256").update(value).digest("hex").slice(0, 20);

export function plainText(value) {
  if (value === null || value === undefined) return "";
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return convert(text, {
    wordwrap: false,
    selectors: [
      { selector: "a", options: { ignoreHref: true } },
      { selector: "img", format: "skip" },
    ],
  })
    .replace(/\[sound:[^\]]+\]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function optionalJson(filename, fallback) {
  try {
    return JSON.parse(await fs.readFile(filename, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return fallback;
    throw new Error(`Could not read ${filename}: ${error.message}`);
  }
}

async function walk(root, extensions, maxFiles = 500) {
  const files = [];
  const skipped = [];
  const packages = [];
  async function visit(directory, depth) {
    if (depth > 8) {
      skipped.push(`Skipped ${directory} because the folder nesting is too deep.`);
      return;
    }
    if (await fs.stat(path.join(directory, "data", "cards.json")).then((stat) => stat.isFile()).catch(() => false)) {
      packages.push(directory);
      if (packages.length > maxFiles) throw new Error(`Found more than ${maxFiles} card packages. Select a more specific folder.`);
      return;
    }
    for (const entry of (
      await fs.readdir(directory, { withFileTypes: true })
    ).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      const filename = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) {
        skipped.push(`Skipped symbolic link ${entry.name}.`);
        continue;
      }
      if (entry.isDirectory()) await visit(filename, depth + 1);
      else if (extensions.has(path.extname(entry.name).toLowerCase()) || !path.extname(entry.name)) {
        if (files.length >= maxFiles)
          throw new Error(`Found more than ${maxFiles} files. Select a more specific source folder.`);
        files.push(filename);
      } else skipped.push(`Skipped unsupported file ${entry.name}.`);
    }
  }
  const stat = await fs.stat(root);
  if (stat.isDirectory()) await visit(root, 0);
  else if (extensions.has(path.extname(root).toLowerCase()) || !path.extname(root)) files.push(root);
  else throw new Error(`Unsupported file type: ${path.extname(root) || "unknown"}. Supported formats: ${localFormatSummary}`);
  return { files, skipped, packages };
}

async function localImage(root, reference) {
  if (!reference || /^(https?:|data:|javascript:)/i.test(reference))
    return null;
  const cleaned = decodeURIComponent(reference.split(/[?#]/)[0]);
  const candidate = path.resolve(root, cleaned);
  if (
    !inside(root, candidate) ||
    !imageExtensions.has(path.extname(candidate).toLowerCase())
  )
    return null;
  try {
    const real = await fs.realpath(candidate);
    if (!inside(root, real)) return null;
    return [".png", ".jpg", ".jpeg", ".webp", ".gif"].includes(path.extname(real).toLowerCase())
      ? real : await normalizeLocalImage(real);
  } catch {
    return null;
  }
}

async function parseJihu(directory) {
  const manifest = await optionalJson(
    path.join(directory, "manifest.json"),
    {},
  );
  const cards = await optionalJson(
    path.join(directory, "data", "cards.json"),
    null,
  );
  if (!Array.isArray(cards))
    throw new Error(`${path.basename(directory)} is missing a valid data/cards.json file.`);
  const cats = await optionalJson(
    path.join(directory, "data", "cats.json"),
    [],
  );
  const categories = new Map(
    (Array.isArray(cats) ? cats : []).map((cat) => [
      String(cat.sn ?? cat.aid ?? cat.id),
      cat.name || "Uncategorized",
    ]),
  );
  const warnings = [];
  const sources = [];
  for (const [index, card] of cards.entries()) {
    const fields = card.data;
    if (!fields || typeof fields !== "object") {
      warnings.push(`Card ${index + 1} has no content fields.`);
      continue;
    }
    const cardId = String(card.sn ?? card.cid ?? index);
    const question = plainText(
      fields["\u95ee\u9898"] ?? fields.word ?? fields.front ?? fields.question ?? "",
    );
    const answer = plainText(
      fields["\u7b54\u6848"] ?? fields.definition ?? fields.back ?? fields.answer ?? "",
    );
    const extras = Object.entries(fields)
      .filter(
        ([key]) =>
          ![
            "\u95ee\u9898",
            "word",
            "front",
            "question",
            "\u7b54\u6848",
            "definition",
            "back",
            "answer",
            "voice",
            "pronunciation",
          ].includes(key),
      )
      .map(([key, value]) => [key, plainText(value)])
      .filter(([, value]) => value);
    const raw = Object.values(fields)
      .filter((value) => typeof value === "string")
      .join("\n");
    const images = [];
    for (const match of raw.matchAll(/<img[^>]+src\s*=\s*["']([^"']+)["']/gi)) {
      const image = await localImage(directory, match[1]);
      if (image) images.push(image);
      else
        warnings.push(
          `Could not read card ${cardId} image ${match[1].slice(0, 120)}.`,
        );
    }
    const category =
      categories.get(String(card.category_sn ?? card.aid)) ||
      plainText(fields["\u6269\u5c55"]) ||
      "Uncategorized";
    const content = [
      question,
      answer,
      ...extras.map(([key, value]) => `${key}　${value}`),
    ]
      .filter(Boolean)
      .join("\n\n");
    if (!content && !images.length) {
      warnings.push(`Card ${cardId} has no usable text or images.`);
      continue;
    }
    sources.push({
      id: idFor(`${directory}:${cardId}`),
      kind: "card",
      title: question.slice(0, 100) || `Card ${index + 1}`,
      question,
      answer,
      content,
      category,
      images: [...new Set(images)],
      origin: {
        path: directory,
        cardId,
        packageId: manifest.pkgid ?? null,
        packageName: manifest.name || path.basename(directory),
      },
    });
  }
  return {
    name: manifest.name || path.basename(directory),
    sources,
    warnings,
    description: plainText(manifest.description),
  };
}

export async function importJihu(input) {
  const root = await fs.realpath(expandPath(input));
  const direct = await fs
    .stat(path.join(root, "data", "cards.json"))
    .catch(() => null);
  const directories = direct
    ? [root]
    : (await fs.readdir(root, { withFileTypes: true }))
        .filter((item) => item.isDirectory() && !item.name.startsWith("."))
        .map((item) => path.join(root, item.name));
  const packages = [];
  const warnings = [];
  for (const directory of directories) {
    const exists = await fs
      .stat(path.join(directory, "data", "cards.json"))
      .catch(() => null);
    if (!exists) {
      warnings.push(`Skipped ${path.basename(directory)} because it is not a card package.`);
      continue;
    }
    const parsed = await parseJihu(directory);
    packages.push(parsed);
    warnings.push(...parsed.warnings);
  }
  const sources = packages.flatMap((item) => item.sources);
  if (!sources.length)
    throw new Error("no_readable_jihu_cards");
  return {
    mode: "jihu",
    inputPaths: [root],
    sources,
    warnings,
    packages: packages.map((item) => ({
      name: item.name,
      count: item.sources.length,
      description: item.description,
    })),
  };
}

function decodeText(buffer, warnings, filename) {
  if (buffer[0] === 0xff && buffer[1] === 0xfe) return new TextDecoder("utf-16le").decode(buffer);
  if (buffer[0] === 0xfe && buffer[1] === 0xff) return new TextDecoder("utf-16be").decode(buffer);
  if (buffer.includes(0)) throw new Error("This file contains binary data and cannot be read as text.");
  try { return new TextDecoder("utf-8", { fatal: true }).decode(buffer); }
  catch {
    const decoded = new TextDecoder("gb18030", { fatal: true }).decode(buffer);
    warnings.push(`${path.basename(filename)} is not UTF-8. It was read as GB18030.`);
    return decoded;
  }
}

export async function importLocal(inputs) {
  if (!Array.isArray(inputs) || !inputs.length)
    throw new Error("select_a_material_file_or_folder");
  const sources = [], warnings = [], roots = [], packages = [];
  const visited = new Set(), imageCache = new Map();
  const image = async (filename) => {
    if (!imageCache.has(filename)) imageCache.set(filename, await normalizeLocalImage(filename));
    return imageCache.get(filename);
  };
  function addSections(filename, sections, isImage) {
    for (const [sectionIndex, section] of sections.entries()) {
      const content = section.content.trim();
      const pictures = [...new Set(section.images || [])];
      if (!content && !pictures.length) continue;
      const chunks = content.length > 12000 ? content.match(/[\s\S]{1,12000}/g) : [content];
      for (const [index, chunk] of chunks.entries()) {
        const label = section.label ? ` · ${section.label}` : "";
        sources.push({
          id: idFor(`${filename}:${sectionIndex}:${index}`), kind: isImage ? "image" : "document",
          title: `${path.basename(filename)}${label}${chunks.length > 1 ? ` · Section ${index + 1}` : ""}`,
          question: "", answer: "", content: chunk, category: "Local source",
          images: index === 0 ? pictures.slice(0, 8) : [],
          origin: { path: filename, section: sectionIndex + 1, chunk: index + 1, ...section.origin },
        });
      }
      for (const [index, picture] of pictures.slice(8).entries()) {
        sources.push({
          id: idFor(`${filename}:${sectionIndex}:image:${index + 9}`), kind: "image",
          title: `${path.basename(filename)} · ${section.label || "Document"} · Image ${index + 9}`,
          question: "", answer: "", content: "Image from the source document. Select it with the corresponding text if needed.", category: "Local source", images: [picture],
          origin: { path: filename, section: sectionIndex + 1, image: index + 9, ...section.origin },
        });
      }
    }
  }
  for (const input of inputs) {
    let root, files;
    try {
      root = await fs.realpath(expandPath(input));
      roots.push(root);
      const found = await walk(root, localExtensions);
      files = found.files;
      warnings.push(...found.skipped);
      for (const directory of found.packages) {
        if (visited.has(directory)) continue;
        visited.add(directory);
        try {
          const parsed = await parseJihu(directory);
          sources.push(...parsed.sources);
          warnings.push(...parsed.warnings);
          packages.push({ name: parsed.name, count: parsed.sources.length, description: parsed.description });
        } catch (error) { warnings.push(`${path.basename(directory)} card package could not be read: ${error.message}`); }
      }
    } catch (error) { warnings.push(`${input}：${error.message}`); continue; }
    for (const filename of files) {
      if (visited.has(filename)) continue;
      visited.add(filename);
      try {
        const extension = path.extname(filename).toLowerCase();
        const isImage = imageExtensions.has(extension);
        const isDocument = documentExtensions.has(extension);
        const limit = isImage ? localImportLimits.imageMB : isDocument ? localImportLimits.documentMB : localImportLimits.textMB;
        if ((await fs.stat(filename)).size > limit * 1024 * 1024)
          throw new Error(`The file exceeds ${limit} MB. Compress it or split it before importing.`);
        if (isImage) {
          addSections(filename, [{ content: "", images: [await image(filename)] }], true);
        } else if (isDocument) {
          const result = await extractDocument(filename);
          warnings.push(...(result.warnings || []).map((warning) => `${path.basename(filename)}：${warning}`));
          for (const section of result.sections || []) {
            const normalized = [];
            for (const picture of section.images || []) {
              try { normalized.push(await image(picture)); }
              catch (error) { warnings.push(`${path.basename(filename)} has an image that could not be read: ${error.message}`); }
            }
            section.images = normalized;
          }
          if (!(result.sections || []).some((section) => section.content?.trim() || section.images?.length))
            throw new Error("No text or images could be extracted. Check that the document is nonempty and unlocked.");
          addSections(filename, result.sections, false);
        } else {
          const raw = decodeText(await fs.readFile(filename), warnings, filename);
          const content = /\.html?$/.test(extension) ? plainText(raw) : raw.trim();
          const pictures = [];
          for (const match of raw.matchAll(/!\[[^\]]*\]\(([^)]+)\)|<img[^>]+src\s*=\s*["']([^"']+)["']/gi)) {
            const referenced = await localImage(path.dirname(filename), match[1] || match[2]);
            if (referenced) {
              try { pictures.push(await image(referenced)); }
              catch (error) { warnings.push(`${path.basename(filename)} has a referenced image that could not be read: ${error.message}`); }
            } else warnings.push(`Could not read an image referenced by ${path.basename(filename)}: ${match[1] || match[2]}`);
          }
          if (!content && !pictures.length) throw new Error("The file is empty.");
          addSections(filename, [{ content, images: pictures }], false);
        }
      } catch (error) {
        if(error.feature)throw error;
        warnings.push(`${path.basename(filename)} could not be imported: ${error.message}`);
      }
    }
  }
  if (!sources.length) throw new Error(`Could not import any material. ${warnings.slice(0, 4).join("; ") || `Supported formats: ${localFormatSummary}`}`);
  return { mode: "local", inputPaths: roots, sources, warnings, packages };
}
