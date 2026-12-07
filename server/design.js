import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import { projectDir } from "./store.js";

export const designCatalog = {
  themes: [
    { id: "magazine", name: "杂志专题", description: "大标题 · 编辑感 · 克制留白", color: "#c86442" },
    { id: "notebook", name: "手帐笔记", description: "纸张肌理 · 便签 · 重点标注", color: "#7c659b" },
    { id: "diagram", name: "信息图解", description: "分区组织 · 数字引导 · 清晰层次", color: "#2d6175" },
  ],
  palettes: [
    { id: "original", name: "风格原色", color: "#d4c4ac" },
    { id: "ocean", name: "海盐蓝", color: "#2c637c" },
    { id: "coral", name: "珊瑚橘", color: "#ba533f" },
    { id: "plum", name: "烟紫色", color: "#77608c" },
  ],
  layouts: [
    { id: "auto", name: "随风格推荐", description: "根据页类型安排阅读节奏" },
    { id: "editorial", name: "图文叙事", description: "标题、图片与正文依次展开" },
    { id: "split", name: "双栏阅读", description: "将原文按阅读顺序分成两栏" },
    { id: "steps", name: "分段便签", description: "把原文分段呈现，逐点阅读" },
    { id: "focus", name: "重点大字", description: "放大标题，突出核心表达" },
  ],
};
export const draftDesignSchema = z.object({
  theme: z.enum(["classic", "magazine", "notebook", "diagram"]),
  palette: z.enum(["original", "ocean", "coral", "plum"]).optional(),
  font: z.enum(["sans", "serif"]).optional(),
}).strict();
export const slideDesignSchema = z.object({
  layout: z.enum(["auto", "editorial", "split", "steps", "focus"]).optional(),
  background: z.enum(["theme", "solid", "paper", "grid", "gradient", "image"]).optional(),
  backgroundColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  backgroundAssetId: z.string().regex(/^[a-f0-9]{64}$/).nullable().optional(),
}).strict();

export function backgroundPath(id, assetId) {
  if (!/^[a-f0-9]{64}$/.test(assetId || "")) throw new Error("背景图片标识无效");
  return path.join(projectDir(id), "design-assets", `${assetId}.png`);
}
export function animationPath(projectId, assetId) {
  return backgroundPath(projectId,assetId).replace(/\.png$/,'.webp');
}
export async function validateDesignAssets(project, draft) {
  for (const slide of draft.slides) {
    if (slide.design?.background !== "image") continue;
    const assetId = slide.design.backgroundAssetId;
    if (!project.designAssets?.some((asset) => asset.id === assetId)) throw new Error("背景图片不存在，请重新上传或选择其他背景");
    await fs.access(backgroundPath(project.id, assetId)).catch(() => { throw new Error("背景图片文件已丢失，请重新上传"); });
  }
}
export async function uploadBackground(project, { data, name = "自定义背景" }) {
  if (typeof data !== "string" || data.length > 4 * 1024 * 1024 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw new Error("背景图片数据无效或超过 3 MB");
  const buffer = Buffer.from(data, "base64");
  if (buffer.length > 3 * 1024 * 1024) throw new Error("背景图片超过 3 MB，请缩小后重试");
  const input = sharp(buffer, { limitInputPixels: 40_000_000 });
  const info = await input.metadata();
  if (!["png", "jpeg", "webp"].includes(info.format)) throw new Error("背景支持 JPG、PNG 和 WebP 图片");
  const png = await input.rotate().resize(1600, 2134, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
  const id = createHash("sha256").update(png).digest("hex");
  const filename = backgroundPath(project.id, id);
  await fs.mkdir(path.dirname(filename), { recursive: true });
  await fs.writeFile(filename, png);
  project.designAssets ||= [];
  let asset = project.designAssets.find((item) => item.id === id);
  if (!asset) {
    asset = { id, name: String(name).slice(0, 120) };
    project.designAssets.push(asset);
  }
  return asset;
}

// Keep the legacy representation identical so historical publication hashes remain valid.
export function publicationDesign(draft) {
  const design = draft.design;
  const pages = draft.slides.map((slide) => {
    const d = slide.design || {};
    const result = {};
    if (d.layout && d.layout !== "auto") result.layout = d.layout;
    if (d.background && d.background !== "theme") {
      result.background = d.background;
      if (d.background === "solid" && d.backgroundColor) result.backgroundColor = d.backgroundColor;
      if (d.background === "image") result.backgroundAssetId = d.backgroundAssetId;
    }
    return Object.keys(result).length ? result : null;
  });
  const theme = design?.theme || "classic", palette = design?.palette || "original";
  const font = design?.font || (theme === "magazine" ? "serif" : "sans");
  if (theme === "classic" && palette === "original" && font === "sans" && pages.every((page) => !page)) return null;
  return { theme, palette, font, pages };
}
