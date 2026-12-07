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
    throw new Error(`${filename} 读取失败：${error.message}`);
  }
}

async function walk(root, extensions, maxFiles = 500) {
  const files = [];
  const skipped = [];
  const packages = [];
  async function visit(directory, depth) {
    if (depth > 8) {
      skipped.push(`目录层级过深，已跳过 ${directory}`);
      return;
    }
    if (await fs.stat(path.join(directory, "data", "cards.json")).then((stat) => stat.isFile()).catch(() => false)) {
      packages.push(directory);
      if (packages.length > maxFiles) throw new Error(`卡包超过 ${maxFiles} 个，请选择更具体的目录`);
      return;
    }
    for (const entry of (
      await fs.readdir(directory, { withFileTypes: true })
    ).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      const filename = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) {
        skipped.push(`已跳过符号链接 ${entry.name}`);
        continue;
      }
      if (entry.isDirectory()) await visit(filename, depth + 1);
      else if (extensions.has(path.extname(entry.name).toLowerCase()) || !path.extname(entry.name)) {
        if (files.length >= maxFiles)
          throw new Error(`文件超过 ${maxFiles} 个，请选择更具体的素材目录`);
        files.push(filename);
      } else skipped.push(`已跳过暂不支持的文件 ${entry.name}`);
    }
  }
  const stat = await fs.stat(root);
  if (stat.isDirectory()) await visit(root, 0);
  else if (extensions.has(path.extname(root).toLowerCase()) || !path.extname(root)) files.push(root);
  else throw new Error(`暂不支持 ${path.extname(root) || "此"} 类型，支持 ${localFormatSummary}`);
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
    throw new Error(`${path.basename(directory)} 缺少有效的 data/cards.json`);
  const cats = await optionalJson(
    path.join(directory, "data", "cats.json"),
    [],
  );
  const categories = new Map(
    (Array.isArray(cats) ? cats : []).map((cat) => [
      String(cat.sn ?? cat.aid ?? cat.id),
      cat.name || "未分类",
    ]),
  );
  const warnings = [];
  const sources = [];
  for (const [index, card] of cards.entries()) {
    const fields = card.data;
    if (!fields || typeof fields !== "object") {
      warnings.push(`第 ${index + 1} 张卡片缺少内容字段`);
      continue;
    }
    const cardId = String(card.sn ?? card.cid ?? index);
    const question = plainText(
      fields["问题"] ?? fields.word ?? fields.front ?? fields.question ?? "",
    );
    const answer = plainText(
      fields["答案"] ?? fields.definition ?? fields.back ?? fields.answer ?? "",
    );
    const extras = Object.entries(fields)
      .filter(
        ([key]) =>
          ![
            "问题",
            "word",
            "front",
            "question",
            "答案",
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
          `卡片 ${cardId} 的图片未能读取 ${match[1].slice(0, 120)}`,
        );
    }
    const category =
      categories.get(String(card.category_sn ?? card.aid)) ||
      plainText(fields["扩展"]) ||
      "未分类";
    const content = [
      question,
      answer,
      ...extras.map(([key, value]) => `${key}　${value}`),
    ]
      .filter(Boolean)
      .join("\n\n");
    if (!content && !images.length) {
      warnings.push(`卡片 ${cardId} 没有可用图文`);
      continue;
    }
    sources.push({
      id: idFor(`${directory}:${cardId}`),
      kind: "card",
      title: question.slice(0, 100) || `卡片 ${index + 1}`,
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
      warnings.push(`已跳过非卡包目录 ${path.basename(directory)}`);
      continue;
    }
    const parsed = await parseJihu(directory);
    packages.push(parsed);
    warnings.push(...parsed.warnings);
  }
  const sources = packages.flatMap((item) => item.sources);
  if (!sources.length)
    throw new Error("目录中没有可读取的记乎卡片，请选择卡包目录或卡包父目录");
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
  if (buffer.includes(0)) throw new Error("文件包含二进制数据，无法作为文本读取");
  try { return new TextDecoder("utf-8", { fatal: true }).decode(buffer); }
  catch {
    const decoded = new TextDecoder("gb18030", { fatal: true }).decode(buffer);
    warnings.push(`${path.basename(filename)} 不是 UTF-8，已按 GB18030 读取`);
    return decoded;
  }
}

export async function importLocal(inputs) {
  if (!Array.isArray(inputs) || !inputs.length)
    throw new Error("请至少选择一个素材文件或文件夹");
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
          title: `${path.basename(filename)}${label}${chunks.length > 1 ? ` 第 ${index + 1} 段` : ""}`,
          question: "", answer: "", content: chunk, category: "本地素材",
          images: index === 0 ? pictures.slice(0, 8) : [],
          origin: { path: filename, section: sectionIndex + 1, chunk: index + 1, ...section.origin },
        });
      }
      for (const [index, picture] of pictures.slice(8).entries()) {
        sources.push({
          id: idFor(`${filename}:${sectionIndex}:image:${index + 9}`), kind: "image",
          title: `${path.basename(filename)} · ${section.label || "文档"} 配图 ${index + 9}`,
          question: "", answer: "", content: "来自原文档的配图，可与相应正文一起选择。", category: "本地素材", images: [picture],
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
        } catch (error) { warnings.push(`${path.basename(directory)} 卡包读取失败：${error.message}`); }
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
          throw new Error(`文件超过 ${limit} MB，请压缩或拆分后导入`);
        if (isImage) {
          addSections(filename, [{ content: "", images: [await image(filename)] }], true);
        } else if (isDocument) {
          const result = await extractDocument(filename);
          warnings.push(...(result.warnings || []).map((warning) => `${path.basename(filename)}：${warning}`));
          for (const section of result.sections || []) {
            const normalized = [];
            for (const picture of section.images || []) {
              try { normalized.push(await image(picture)); }
              catch (error) { warnings.push(`${path.basename(filename)} 一张配图未读取：${error.message}`); }
            }
            section.images = normalized;
          }
          if (!(result.sections || []).some((section) => section.content?.trim() || section.images?.length))
            throw new Error("没有提取到可用文字或图片，请确认文档非空且未加密");
          addSections(filename, result.sections, false);
        } else {
          const raw = decodeText(await fs.readFile(filename), warnings, filename);
          const content = /\.html?$/.test(extension) ? plainText(raw) : raw.trim();
          const pictures = [];
          for (const match of raw.matchAll(/!\[[^\]]*\]\(([^)]+)\)|<img[^>]+src\s*=\s*["']([^"']+)["']/gi)) {
            const referenced = await localImage(path.dirname(filename), match[1] || match[2]);
            if (referenced) {
              try { pictures.push(await image(referenced)); }
              catch (error) { warnings.push(`${path.basename(filename)} 引用的图片未读取：${error.message}`); }
            } else warnings.push(`文档 ${path.basename(filename)} 引用的图片未读取 ${match[1] || match[2]}`);
          }
          if (!content && !pictures.length) throw new Error("文件为空，未导入空白素材");
          addSections(filename, [{ content, images: pictures }], false);
        }
      } catch (error) {
        if(error.feature)throw error;
        warnings.push(`${path.basename(filename)} 导入失败：${error.message}`);
      }
    }
  }
  if (!sources.length) throw new Error(`没有成功导入素材。${warnings.slice(0, 4).join("；") || `支持 ${localFormatSummary}`}`);
  return { mode: "local", inputPaths: roots, sources, warnings, packages };
}
