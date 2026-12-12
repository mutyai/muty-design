import english from "../web/locales/en.json" with {type:"json"};
import chinese from "../web/locales/zh-CN.json" with {type:"json"};
import {MAX_CANVAS_EDGE} from '../web/canvas-limits.js';
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import {createHash,randomUUID} from 'node:crypto';
import {projectDir} from './store.js';
import {canvasVisual,canvasObjects,canvasAssetFile} from './canvas-document.js';
import { renderCanvasPages } from "./render-canvas.js";
import { renderDesignedSlide } from "./render-designed.js";
import { publicationDesign } from "./design.js";

const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (char) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&apos;",
      })[char],
  );
const segmenter = new Intl.Segmenter("zh", { granularity: "grapheme" });
const wordSegmenter = new Intl.Segmenter("zh", { granularity: "word" });
const textUnits = (text) =>
  [...segmenter.segment(text)].reduce(
    (sum, { segment }) => sum + (/^[\x00-\x7F]+$/.test(segment) ? 0.56 : 1),
    0,
  );

export function wrapText(text, units) {
  const lines = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    let width = 0;
    for (const { segment } of wordSegmenter.segment(paragraph)) {
      const parts =
        textUnits(segment) > units
          ? [...segmenter.segment(segment)].map((item) => item.segment)
          : [segment];
      for (const part of parts) {
        const size = textUnits(part);
        const closingPunctuation =
          /^[\uff0c\u3002\uff1f\uff01\u3001\uff1b\uff1a\uff09\u300b\u3011\u3009\u300d\u300f\uff05%.,!?;:)\]}]+$/.test(part);
        if (width + size > units && line && !closingPunctuation) {
          lines.push(line.trimEnd());
          line = "";
          width = 0;
        }
        if (!line && !part.trim()) continue;
        line += part;
        width += size;
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

function textBlock(
  text,
  {
    x = 88,
    y,
    width = 904,
    size,
    lineHeight = 1.5,
    weight = 400,
    color = "#202622",
    balance = false,
  },
) {
  let lines = wrapText(text, width / size);
  if (balance && lines.length > 1 && !text.includes("\n")) {
    const units = [...segmenter.segment(text)].reduce(
      (sum, { segment }) => sum + (/^[\x00-\x7F]+$/.test(segment) ? 0.56 : 1),
      0,
    );
    lines = wrapText(
      text,
      Math.min(width / size, Math.ceil(units / lines.length) + 0.5),
    );
  }
  const svg = lines
    .map(
      (line, index) =>
        `<text x="${x}" y="${y + index * size * lineHeight}" fill="${color}" font-size="${size}" font-weight="${weight}">${escape(line)}</text>`,
    )
    .join("");
  return { svg, height: lines.length * size * lineHeight };
}

export async function renderSlide(slide, index, count, project, filename) {
  if (slide.canvas) return renderCanvasPages(project, [slide], [filename]);
  if (publicationDesign({ design: project.draft?.design, slides: [slide] })) {
    try { return await renderDesignedSlide(slide, index, count, project, filename); }
    catch (error) {
      if (error.message === "legacy_render_copy_overflow") throw error;
      throw new Error(`Page ${index + 1}: ${error.message}`, {cause:error});
    }
  }
  const cover = slide.kind === "cover";
  const accent = slide.kind === "quiz" ? "#D9E5FE" : "#DAE9B8";
  const source = project.sources.find(
    (item) => item.id === slide.imageSourceId,
  );
  const imageFile = source?.images[0];
  const titleY = cover ? 330 : 240;
  const titleSize = cover ? 82 : 62;
  const title = textBlock(slide.title, {
    y: titleY,
    size: titleSize,
    lineHeight: 1.3,
    weight: 700,
    balance: true,
  });
  const bodyY = titleY + title.height + 55;
  const bodyText = imageFile
    ? slide.body.replace(/\n\s*\n/g, "\n")
    : slide.body;
  const lineHeight = imageFile ? 1.42 : 1.6;
  let imageHeight = imageFile ? 260 : 0;
  let availableHeight = 1180 - bodyY - (imageFile ? imageHeight + 24 : 0);
  let bodySize = cover ? 44 : 42;
  while (
    wrapText(bodyText, 904 / bodySize).length * bodySize * lineHeight >
      availableHeight &&
    bodySize > 26
  )
    bodySize--;
  if (
    imageFile &&
    wrapText(bodyText, 904 / bodySize).length * bodySize * lineHeight >
      availableHeight
  ) {
    imageHeight = 180;
    availableHeight = 1180 - bodyY - imageHeight - 24;
  }
  const body = textBlock(bodyText, { y: bodyY, size: bodySize, lineHeight });
  if (body.height > availableHeight + 1)
    throw new Error("legacy_plain_copy_overflow", {cause:new Error(`Text overflow on page ${index+1}`)});
  const image = imageFile
    ? await sharp(imageFile)
        .rotate()
        .resize(904, imageHeight, { fit: "contain", background: "#F1F0E9" })
        .png()
        .toBuffer()
    : null;
  const note = slide.note
    ? textBlock(slide.note, {
        y: 1235,
        size: 27,
        lineHeight: 1.35,
        color: "#697267",
      }).svg
    : "";
  const copy = /\p{Script=Han}/u.test([slide.title, slide.body, slide.note].join(" ")) ? chinese : english;
  const labels = {
    cover: copy.study_cover_label,
    content: copy.study_content_label,
    quiz: copy.study_quiz_label,
    answer: copy.study_answer_label,
    summary: copy.study_summary_label,
  };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1440">
    <rect width="1080" height="1440" fill="#F8F7F1"/>
    <g font-family="PingFang SC, Noto Sans CJK SC, Arial, sans-serif">
      <rect x="88" y="82" width="240" height="58" rx="29" fill="${accent}"/>
      <text x="118" y="121" font-size="28" fill="#27352C">${labels[slide.kind]}</text>
      <text x="992" y="121" text-anchor="end" font-size="27" fill="#7E857C">${String(index + 1).padStart(2, "0")} / ${String(count).padStart(2, "0")}</text>
      ${title.svg}${body.svg}${note}
      <path d="M88 1322H992" stroke="#D8DCD1" stroke-width="2"/>
      <text x="88" y="1371" font-size="25" fill="#7E857C">${escape(project.name.slice(0, 25))}</text>
      <circle cx="972" cy="1362" r="15" fill="${accent}"/>
    </g></svg>`;
  let canvas = sharp(Buffer.from(svg));
  if (image)
    canvas = canvas.composite([
      { input: image, left: 88, top: Math.round(bodyY + body.height + 20) },
    ]);
  await canvas.png().toFile(filename);
}

async function renderUncachedDraft(project, directory) {
  await fs.mkdir(directory, { recursive: true });
  const cache = path.join(projectDir(project.id),'previews','canvas-pages');
  await fs.mkdir(cache,{recursive:true});
  const missing = [];
  for (const [index, slide] of project.draft.slides.entries()) {
    const output = path.join(directory, String(index + 1).padStart(2,'0') + '.png');
    if (!slide.canvas) {
      await renderSlide(slide,index,project.draft.slides.length,project,output);
      continue;
    }
    const files = new Set(canvasObjects(slide.canvas).filter(o=>o.type==='Image')
      .map(o=>canvasAssetFile(project,o.assetRef)));
    const assets = await Promise.all([...files].map(async file=>{
      const stat = await fs.stat(file);
      return [file,stat.size,stat.mtimeMs];
    }));
    const key = createHash('sha256').update(JSON.stringify([1,canvasVisual(slide.canvas),assets])).digest('hex');
    const cached = path.join(cache,key+'.png');
    try { await fs.copyFile(cached,output); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      missing.push({slide,output,cached});
    }
  }
  if (missing.length) {
    await renderCanvasPages(project,missing.map(p=>p.slide),missing.map(p=>p.output));
    for (const {output,cached} of missing) {
      const tmp = cached + '.' + randomUUID() + '.tmp';
      try { await fs.copyFile(output,tmp); await fs.rename(tmp,cached); }
      finally { await fs.rm(tmp,{force:true}); }
    }
  }
}

const renderFlights=new Map();
// Validation, export and the conversation card render the same immutable visual
// state. Keep that validated output instead of rendering it three times.
export async function renderDraft(project,directory,{width,render=renderUncachedDraft,motion=false}={}){
 if(width!==undefined&&(!Number.isInteger(width)||width<160||width>MAX_CANVAS_EDGE))throw Error('invalid_render_width');
 const files=new Set();
 for(const slide of project.draft.slides){
  const refs=slide.canvas?canvasObjects(slide.canvas).filter(o=>o.type==='Image').map(o=>o.assetRef):[
   ...(slide.imageSourceId?[{kind:'source',sourceId:slide.imageSourceId,imageIndex:0}]:[]),
   ...(slide.design?.backgroundAssetId?[{kind:'design',id:slide.design.backgroundAssetId}]:[]),
  ];for(const ref of refs){const file=canvasAssetFile(project,ref);if(!file)throw Error('the_canvas_image_is_unavailable');files.add(file);}
 }
 const assets=await Promise.all([...files].sort().map(async file=>{const stat=await fs.stat(file);return {file,size:stat.size,mtimeMs:stat.mtimeMs};}));
 const allCanvas=project.draft.slides.every(s=>s.canvas),visual={version:3,footer:allCanvas?'':project.name,design:project.draft.design,slides:project.draft.slides.map(s=>s.canvas?canvasVisual(s.canvas):s),assets,animated:project.designAssets?.filter(a=>a.animated).map(a=>a.id)};
 const key=createHash('sha256').update(JSON.stringify(visual)).digest('hex'),cache=path.join(projectDir(project.id),'previews','render-cache',key);
 const names=project.draft.slides.map((_,i)=>`${String(i+1).padStart(2,'0')}.png`);
 const exists=()=>Promise.all(names.map(n=>fs.access(path.join(cache,n)).then(()=>true,()=>false))).then(a=>a.every(Boolean));
 if(!await exists()){
  const flightKey=project.id+':'+key;
  if(!renderFlights.has(flightKey))renderFlights.set(flightKey,(async()=>{
   const temporary=cache+'.'+randomUUID()+'.tmp';await fs.mkdir(temporary,{recursive:true});
   try{await render(project,temporary);await fs.mkdir(path.dirname(cache),{recursive:true});try{await fs.rename(temporary,cache);}catch(error){if(!await exists())throw error;}}
   finally{await fs.rm(temporary,{recursive:true,force:true});}
  })());
  try{await renderFlights.get(flightKey);}finally{renderFlights.delete(flightKey);}
 }
 await fs.mkdir(directory,{recursive:true});
 await Promise.all(names.map(async name=>{const source=path.join(cache,name),target=path.join(directory,name);if(path.resolve(source)===path.resolve(target))return;if(width===undefined)await fs.copyFile(source,target);else await sharp(source).resize(width).png().toFile(target);}));
 if(motion){
  const animationDir=path.join(cache,'motion-'+Math.min(width??720,720));
  const pages=project.draft.slides.flatMap((slide,index)=>{
   if(!slideHasMotion(project,slide))return [];
   const name=names[index].replace(/\.png$/,'.webp');
   return [{slide,name,file:path.join(animationDir,name)}];
  });
  if(!pages.length)return;
  await fs.mkdir(animationDir,{recursive:true});
  const missing=[];
  for(const page of pages)if(!await fs.access(page.file).then(()=>true,()=>false))missing.push(page);
  if(missing.length){
   const temporary=await fs.mkdtemp(path.join(animationDir,'.render-'));
   try{
    const outputs=missing.map(page=>path.join(temporary,page.name));
    await renderCanvasPages(project,missing.map(page=>page.slide),[],{width,animationOutputs:outputs});
    await Promise.all(missing.map((page,index)=>fs.rename(outputs[index],page.file)));
   }finally{await fs.rm(temporary,{recursive:true,force:true});}
  }
  await Promise.all(pages.map(page=>fs.copyFile(page.file,path.join(directory,page.name))));
 }
}

export function slideHasMotion(project,slide){
  const hasMotion=objects=>objects.some(object=>object.visible!==false&&(
    object.motionEndMs || (object.objects&&hasMotion(object.objects)) ||
    (object.type==='Image'&&object.assetRef?.kind==='design'&&project.designAssets?.some(asset=>asset.id===object.assetRef.id&&asset.animated))
  ));
  return !!slide.canvas&&hasMotion(slide.canvas.objects);
}
