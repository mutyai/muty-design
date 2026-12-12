import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import { projectDir } from "./store.js";

export const designCatalog = {
  themes: [
    { id: "magazine", name: "magazine_theme", description: "magazine_theme_description", color: "#c86442" },
    { id: "notebook", name: "notebook_theme", description: "notebook_theme_description", color: "#7c659b" },
    { id: "diagram", name: "diagram_theme", description: "diagram_theme_description", color: "#2d6175" },
  ],
  palettes: [
    { id: "original", name: "original_style_palette", color: "#d4c4ac" },
    { id: "ocean", name: "ocean_style_palette", color: "#2c637c" },
    { id: "coral", name: "coral_style_palette", color: "#ba533f" },
    { id: "plum", name: "plum_style_palette", color: "#77608c" },
  ],
  layouts: [
    { id: "auto", name: "use_style_default", description: "auto_layout_description" },
    { id: "editorial", name: "editorial_story_layout", description: "editorial_story_layout_description" },
    { id: "split", name: "two_column_layout", description: "two_column_layout_description" },
    { id: "steps", name: "notes_layout", description: "notes_layout_description" },
    { id: "focus", name: "headline_focus_layout", description: "headline_focus_layout_description" },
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
  if (!/^[a-f0-9]{64}$/.test(assetId || "")) throw new Error("invalid_background_image_id");
  return path.join(projectDir(id), "design-assets", `${assetId}.png`);
}
export function animationPath(projectId, assetId) {
  return backgroundPath(projectId,assetId).replace(/\.png$/,'.webp');
}
export async function validateDesignAssets(project, draft) {
  for (const slide of draft.slides) {
    if (slide.design?.background !== "image") continue;
    const assetId = slide.design.backgroundAssetId;
    if (!project.designAssets?.some((asset) => asset.id === assetId)) throw new Error("background_image_not_found");
    await fs.access(backgroundPath(project.id, assetId)).catch(() => { throw new Error("background_file_missing"); });
  }
}
export async function uploadBackground(project, { data, name = "Custom background" }) {
  if (typeof data !== "string" || data.length > 4 * 1024 * 1024 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw new Error("invalid_background_image_data");
  const buffer = Buffer.from(data, "base64");
  if (buffer.length > 3 * 1024 * 1024) throw new Error("background_image_size_limit");
  const input = sharp(buffer, { limitInputPixels: 40_000_000 });
  const info = await input.metadata();
  if (!["png", "jpeg", "webp"].includes(info.format)) throw new Error("unsupported_background_image_format");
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
