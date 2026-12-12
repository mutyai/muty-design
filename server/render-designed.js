import sharp from "sharp";
import english from "../web/locales/en.json" with {type:"json"};
import chinese from "../web/locales/zh-CN.json" with {type:"json"};
import { wrapText } from "./render.js";
import { backgroundPath } from "./design.js";

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]);
const sans = "PingFang SC, Noto Sans CJK SC, Arial, sans-serif";
const serif = "Songti SC, Noto Serif CJK SC, Georgia, serif";
const themes = {
  classic: { paper: "#f8f7f1", ink: "#26332d", accent: "#527345", tint: "#e8eddf", muted: "#64705e" },
  magazine: { paper: "#faf5ec", ink: "#302d29", accent: "#b85234", tint: "#f0dfd0", muted: "#776b61" },
  notebook: { paper: "#faf6ed", ink: "#393349", accent: "#796194", tint: "#e9e0ed", muted: "#786c81" },
  diagram: { paper: "#edf4f3", ink: "#193b4a", accent: "#27677b", tint: "#d5e7e7", muted: "#597681" },
};
const palettes = {
  ocean: { accent: "#285d78", tint: "#dceaf0" },
  coral: { accent: "#b14c3c", tint: "#f3e1d7" },
  plum: { accent: "#74568a", tint: "#e9dfef" },
};
export function resolvedLayout(slide, index, theme) {
  if (slide.design?.layout && slide.design.layout !== "auto") return slide.design.layout;
  if (slide.kind === "cover") return theme === "diagram" ? "focus" : "editorial";
  if (slide.kind === "summary") return "steps";
  if (theme === "notebook") return "steps";
  if (theme === "diagram") return index % 2 ? "split" : "steps";
  return "editorial";
}
function fitted(text, { x, y, width, height, size = 42, min = 26, lineHeight = 1.55, color, weight = 400, family = sans }) {
  let lines;
  while (true) {
    lines = wrapText(text, width / size);
    if (lines.length * size * lineHeight <= height || size <= min) break;
    size--;
  }
  if (lines.length * size * lineHeight > height + 1) throw new Error("legacy_render_copy_overflow");
  return {
    height: lines.length * size * lineHeight,
    svg: lines.map((line, i) => `<text x="${x}" y="${y + size + i * size * lineHeight}" fill="${color}" font-family="${family}" font-size="${size}" font-weight="${weight}">${esc(line)}</text>`).join(""),
  };
}
function rect(x, y, w, h, fill, r = 0, extra = "") {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" ${extra}/>`;
}
async function encodedImage(filename, width, height, fit = "contain") {
  return (await sharp(filename).rotate().resize(Math.round(width), Math.round(height), { fit, background: "#ffffff00" }).png().toBuffer()).toString("base64");
}
const svgImage = (data, x, y, w, h) => `<image href="data:image/png;base64,${data}" x="${x}" y="${y}" width="${w}" height="${h}"/>`;

export async function renderDesignedSlide(slide, index, count, project, filename) {
  const design = project.draft?.design || {};
  const theme = design.theme || "classic";
  const colors = { ...(themes[theme] || themes.classic), ...(palettes[design.palette] || {}) };
  let { paper, ink, accent, tint, muted } = colors;
  if (slide.design?.background === "solid" && slide.design.backgroundColor) {
    paper = slide.design.backgroundColor;
    const rgb = paper.slice(1).match(/../g).map((value) => parseInt(value, 16));
    if ((rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722) < 125) {
      ink = "#fcf9f1"; muted = "#e0ddd8"; accent = "#edc992"; tint = "#38454c";
    }
  }
  const font = design.font === "serif" || (!design.font && theme === "magazine") ? serif : sans;
  const page = slide.design || {}, cover = slide.kind === "cover";
  const layout = resolvedLayout(slide, index, theme);
  const sourceImage = project.sources.find((item) => item.id === slide.imageSourceId)?.images[0];
  const bg = page.background || "theme", contentBottom = 1188;
  let out = rect(0, 0, 1080, 1440, bg === "solid" ? page.backgroundColor || paper : paper);
  if (bg === "image") {
    out += svgImage(await encodedImage(backgroundPath(project.id, page.backgroundAssetId), 1080, 1440, "cover"), 0, 0, 1080, 1440);
    // A separate reading surface keeps all text editable and legible on busy photographs.
    out += rect(40, 40, 1000, 1360, paper, 24, 'fill-opacity="0.88"');
  }
  if (bg === "gradient") {
    out += `<defs><linearGradient id="wash" x2="1" y2="1"><stop stop-color="${tint}"/><stop offset="1" stop-color="${paper}"/></linearGradient></defs>${rect(0, 0, 1080, 1440, "url(#wash)")}`;
  }
  if (bg === "paper" || (bg === "theme" && theme === "notebook")) {
    for (let y = 190; y < 1330; y += 48) out += `<path d="M62 ${y}H1018" stroke="${accent}" stroke-opacity="0.12"/>`;
    out += `<path d="M110 150V1320" stroke="#cd8b7f" stroke-opacity="0.4" stroke-width="2"/>`;
  }
  if (bg === "grid" || (bg === "theme" && theme === "diagram")) {
    out += `<defs><pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="${accent}" stroke-opacity="0.09"/></pattern></defs>${rect(0, 0, 1080, 1440, "url(#grid)")}`;
  }
  const copy = /\p{Script=Han}/u.test([slide.title, slide.body, slide.note].join(" ")) ? chinese : english;
  const labels = {cover:copy.editorial_cover_label, content:copy.editorial_content_label, quiz:copy.editorial_quiz_label,
    answer:copy.editorial_answer_label, summary:copy.editorial_summary_label};
  let left = 88, width = 904;
  if (theme === "magazine") {
    out += rect(88, 70, 904, 7, ink);
    out += fitted(copy.editorial_fieldnotes_label, { x: 88, y: 91, width: 730, height: 48, size: 25, min: 25, color: accent, weight: 600 }).svg;
    out += `<text x="992" y="126" text-anchor="end" font-size="25" fill="${muted}">${String(index + 1).padStart(2, "0")} / ${String(count).padStart(2, "0")}</text>`;
  } else if (theme === "notebook") {
    left = 144; width = 792;
    out += `<g transform="rotate(-3 240 111)">${rect(144, 78, 260, 62, tint, 4)}<text x="169" y="119" font-size="28" fill="${accent}" font-weight="600">${labels[slide.kind] || copy.editorial_notes_label}</text></g>`;
    out += `<text x="935" y="123" text-anchor="end" font-size="27" fill="${accent}">${index + 1} / ${count}</text>`;
  } else if (theme === "diagram") {
    out += rect(0, 0, 1080, 164, ink);
    out += `<text x="88" y="107" font-size="29" fill="${paper}" font-weight="600">${labels[slide.kind] || copy.editorial_breakdown_label}</text><text x="992" y="112" text-anchor="end" font-size="43" fill="${paper}">${String(index + 1).padStart(2, "0")}</text>`;
  } else {
    out += rect(88, 78, 240, 58, tint, 29);
    out += `<text x="118" y="117" font-size="28" fill="${ink}">${labels[slide.kind] || copy.editorial_highlights_label}</text>`;
  }
  const titleY = cover && layout === "focus" ? 272 : 210;
  const title = fitted(slide.title, { x: left, y: titleY, width, height: cover ? 340 : 260, size: cover ? 86 : 65, min: 38, lineHeight: 1.28, color: ink, weight: 700, family: font });
  out += title.svg;
  let bodyY = titleY + title.height + 48;
  if (theme === "magazine") out += rect(left, bodyY - 22, 100, 5, accent);
  if (theme === "notebook") out += `<path d="M${left} ${bodyY - 20}q${width / 2} -8 ${Math.min(width, 450)} 0" stroke="${accent}" stroke-width="8" stroke-opacity="0.3" fill="none"/>`;
  const bodyText = slide.body || "";
  const bodyFontSize = cover ? 43 : 39;
  // Source images occupy a reserved region. Body fitting always accounts for it.
  if (sourceImage) {
    const imageH = Math.min(260, Math.max(160, (contentBottom - bodyY) * 0.32));
    const imageY = contentBottom - imageH;
    out += rect(left, imageY, width, imageH, tint, 12);
    out += svgImage(await encodedImage(sourceImage, width - 24, imageH - 24), left + 12, imageY + 12, width - 24, imageH - 24);
    // Bottom limit is shared by all layout branches, preventing image/text overlap.
    var bodyBottom = imageY - 26;
  } else var bodyBottom = contentBottom;
  const available = bodyBottom - bodyY;
  if (layout === "split") {
    const gap = 42, colWidth = (width - gap) / 2;
    let size = bodyFontSize, lines, rows;
    while (true) {
      lines = wrapText(bodyText, (colWidth - 40) / size);
      rows = Math.ceil(lines.length / 2);
      if (rows * size * 1.65 <= available - 54 || size <= 26) break;
      size--;
    }
    if (rows * size * 1.65 > available - 54) throw new Error("legacy_render_copy_overflow");
    for (let c = 0; c < 2; c++) {
      const x = left + c * (colWidth + gap);
      out += rect(x, bodyY, colWidth, bodyBottom - bodyY, tint, theme === "diagram" ? 20 : 3, 'fill-opacity="0.62"');
      out += fitted(lines.slice(c * rows, (c + 1) * rows).join("\n"), { x: x + 20, y: bodyY + 22, width: colWidth - 40, height: available - 44, size, min: 22, lineHeight: 1.5, color: ink }).svg;
    }
    out += `<path d="M540 ${bodyY + 12}V${bodyBottom - 12}" stroke="${accent}" stroke-opacity="0.25"/>`;
  } else if (layout === "steps") {
    let groups = bodyText.split(/\n\s*\n/).filter((text) => text.trim());
    if (groups.length < 2) groups = bodyText.split("\n").filter((text) => text.trim());
    if (groups.length > 5) {
      const merged = [];
      for (let i = 0; i < groups.length; i += Math.ceil(groups.length / 5)) merged.push(groups.slice(i, i + Math.ceil(groups.length / 5)).join("\n"));
      groups = merged;
    }
    // Without explicit sections, keep the original text together rather than inventing steps.
    if (!groups.length) groups = [""];
    const gaps = (groups.length - 1) * 18, usable = available - gaps;
    const weights = groups.map((group) => Math.max(30, [...group].length));
    const total = weights.reduce((a, b) => a + b, 0);
    let y = bodyY;
    groups.forEach((group, i) => {
      const h = usable * weights[i] / total;
      out += rect(left, y, width, h, i % 2 ? paper : tint, theme === "diagram" ? 20 : 4);
      if (theme === "notebook") out += rect(left + 18, y - 5, 74, 14, accent, 2, 'fill-opacity="0.32"');
      out += `<text x="${left + 20}" y="${y + 43}" font-size="25" font-weight="700" fill="${accent}">${String(i + 1).padStart(2, "0")}</text>`;
      out += fitted(group, { x: left + 78, y: y + 16, width: width - 102, height: h - 32, size: 37, min: 24, lineHeight: 1.5, color: ink }).svg;
      y += h + 18;
    });
  } else if (layout === "focus") {
    out += rect(left, bodyY, 8, available, accent, 4);
    out += fitted(bodyText, { x: left + 38, y: bodyY + 8, width: width - 48, height: available - 16, size: cover ? 48 : 44, min: 26, lineHeight: 1.65, color: ink }).svg;
    if (!sourceImage && cover) out += `<circle cx="916" cy="1265" r="38" fill="${accent}"/><path d="M899 1265h32m-12 -12 12 12-12 12" stroke="${paper}" stroke-width="4" fill="none"/>`;
  } else {
    out += fitted(bodyText, { x: left, y: bodyY, width, height: available, size: bodyFontSize, min: 26, lineHeight: 1.65, color: ink }).svg;
  }
  if (slide.note) out += fitted(slide.note, { x: left, y: 1224, width: theme === "diagram" && cover ? width - 100 : width, height: 96, size: 26, min: 22, lineHeight: 1.35, color: muted }).svg;
  out += `<path d="M${left} 1332H${left + width}" stroke="${accent}" stroke-opacity="0.35"/>`;
  out += fitted(project.name.slice(0, 25), { x: left, y: 1352, width, height: 45, size: 24, min: 24, color: muted }).svg;
  await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1440"><g font-family="${sans}">${out}</g></svg>`)).png().toFile(filename);
}
