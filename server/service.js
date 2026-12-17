import legacyCreationCopy from '../web/locales/templates/local-creation.zh-CN.json' with {type:'json'};
import {listPersonalAssets,personalAssetPreview,importPersonalAsset} from './personal-assets.js';
import {startRestyle,restyleTask,discardRestyle,stopRestyles} from './template-restyle.js';
import {widgetAssets} from './widget.js';
import {conversationStatus} from './conversation-status.js';
import {openStudioEntry,rememberStudioEntry,studioProgress} from './studio-entry.js';
import {agentWorkflow} from './agent-workflow.js';
import {renderQuickDesign,quickPlanSchema,canReadSourcesDirectly} from './quick-design.js';
import {provideHostArtwork} from './host-artwork.js';
import {dependencyGuard,dependencyAction,launchRenderBrowser} from './runtime-dependencies.js';
import {voiceAction} from './voice-input.js';
import {stageAttachments,readAttachments} from './creation-attachments.js';
import {resolveCreationPageCount,outlinePageInstruction} from './creation-page-count.js';
import {createIdeaOutline,createReferencedOutline,reviseOutline,planOutline,renderOutline,validateOutline} from './outline-design.js';
import {cloudConfig,cloudLibrary} from './template-cloud.js';
import {systemFonts} from './system-fonts.js';
import {MAX_CANVAS_PAGES,MAX_GENERATED_PAGES,DEFAULT_CREATION_PAGES,CANVAS_RATIOS,canvasDimensions,canvasRatio,powerPointSize,resizeCanvasLayout} from '../web/canvas-limits.js';
import {exportPowerPoint} from './export-powerpoint.js';
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import sharp from "sharp";
import { dataRoot } from "./paths.js";
import { importJihu, importLocal } from "./importers.js";
import {
  trashProject,listProjectTrash,restoreProject,noteOpenProject,
  createProject,
  appendSources,
  loadProject,
  listProjects,
  writeProject,
  withProject,
  checkRevision,
  projectDir,
  atomicJson,
} from "./store.js";
import { draftSchema, validateSources, generate } from "./generation.js";
import { renderDraft, renderSlide, slideHasMotion } from "./render.js";
import { designCatalog, validateDesignAssets, uploadBackground } from "./design.js";
import { rememberEdit, historyState, historyTarget, applyHistory } from "./edit-history.js";
import { draftForRatio, ratioReflowSource, saveRatioLayout } from "./canvas-ratio-layouts.js";
import { xhsAction } from "./xhs-preparation.js";
import { preparationActive } from "./xhs-browser.js";
import { publicationVersion } from "./publication-version.js";
import { localExtensions, localFormatSummary, localImportLimits } from "./local-formats.js";

import { importWeb, importPastedWeb } from "./web-materials.js";
import { startSearch, loadSearch, cancelSearch, selectedSearchUrls } from "./material-search.js";

import { uploadAction } from "./material-uploads.js";
import { nativePicker } from "./native-picker.js";
import { analysisPlan, analysisMetrics } from "../web/analysis-plan.js";

import { canvasTemplates, enableCanvasSlide, templateDocument } from "./canvas-templates.js";
import { canvasAsset, canvasObjects, validateCanvasAssets } from "./canvas-document.js";
import { generateCanvas, applyCanvasGeneration } from "./canvas-generation.js";
import {previewPptxTemplate,commitPptxTemplate} from './template-pptx.js';
import {startTemplateAI,readTemplateAI,cancelTemplateAI,candidateTemplate,aiTemplateEntry} from './template-ai.js';
import { canvasTextProposal } from './canvas-selection.js';
import {saveTemplatePreview,registerTemplate,listTemplates,readTemplate,saveTemplate,templateThumbnail,materializeTemplate,templatePreference,updateTemplate,importTemplatePackage} from './template-library.js';

import { canvasDraft, syncCanvasContent, rewriteCanvasSlide } from "./canvas-draft.js";

import {applyLayerEdits,listLayers} from './layer-edits.js';
const execute = promisify(execFile);
const liveJobs = new Map();

async function publicProject(project) {
  const { draftHistory, editorBaseline, outlineUndo, ratioLayouts, ...visible } = project;
  const measuredSources = project.sources.map(source => ({
    ...source,
    analysisMetrics: analysisMetrics(source),
  }));
  return {
    ...visible,
    outlineUndoAvailable:!!outlineUndo,
    editHistory: historyState(project),
    analysisPlan: analysisPlan(measuredSources, project.selectedSourceIds),
    xhsPublicationVersion: await publicationVersion(project),
    sources: measuredSources.map((source) => ({
      ...source,
      content: source.content.slice(0, 14000),
      images: source.images.map((_, index) => index),
    })),
  };
}

function available(project) {
  if (preparationActive(project.xhsPreparation))
    throw new Error("wait_for_xiaohongshu_preparation");
  if (project.job?.status === "running")
    throw new Error("wait_for_generation");
}

async function startJob(id, type, revision, slideIndex, instruction, artworkMode='internal', rebuild=false) {
  let snapshot;
  const jobId = randomUUID();
  await withProject(id, async (project) => {
    checkRevision(project, revision);
    available(project);
    if (['outline-render','quick-design'].includes(type) && project.draft?.slides.some(s=>s.canvas) && !rebuild)
      throw Error('editable_canvas_already_exists');
    if(type==='quick-design'&&!['internal','agent'].includes(artworkMode))throw Error('invalid_artwork_mode');
    if(type==='quick-design'&&instruction)instruction=quickPlanSchema.parse(instruction);
    if(type==='outline-revise'){if(!project.outline)throw Error('create_an_outline_first');if(typeof instruction!=='string'||!instruction.trim()||instruction.length>2000)throw Error('enter_outline_revision_instructions');}
    const plan = analysisPlan(project.sources, project.selectedSourceIds);
    if (!plan.valid&&type!=='outline-render'&&type!=='outline-revise'&&!(['outline','quick-design'].includes(type)&&project.creation&&!project.selectedSourceIds.length)) throw new Error(plan.errors[0]);
    if ((type === "draft"||type === "outline") && !project.topic.trim())
      throw new Error("choose_or_enter_a_topic");
    if (
      type === "slide" &&
      (!Number.isInteger(slideIndex) || !project.draft?.slides[slideIndex])
    )
      throw new Error("select_a_valid_post_page");
    project.job = {
      id: jobId,
      type,
      ...(type==='outline-revise'?{instruction}:{}),
      slideIndex: type === "slide" ? slideIndex : undefined,
      status: "running",
      startedAt: new Date().toISOString(),
      error: null,
      plan,
      progress: { phase: "preparing", message: type==='outline-revise'?'preparing_outline_revision':type==='outline'?'preparing_post_outline':plan.message, ...(type!=='outline-revise'&&type!=='outline'&&plan.messageValues?{messageValues:plan.messageValues}:{}), completed: 0, total: plan.unitCount, cached: 0 },
    };
    await writeProject(project);
    snapshot = structuredClone(project);
    if(type==='quick-design'&&instruction)snapshot.quickDesignPlan=instruction;
    if(type==='quick-design')snapshot.quickArtworkMode=artworkMode;
    if (type === "slide") snapshot.slideIndex = slideIndex;
  });
  const controller = new AbortController();
  liveJobs.set(jobId, controller);
  // The HTTP response returns immediately; job state is persisted and polled by the UI.
  (async () => {
    try {
      const options = {
        onProgress: async (progress) => withProject(id, async (project) => {
          if (project.job?.id !== jobId || project.job.status !== "running" || controller.signal.aborted) return;
          project.job.progress = { ...project.job.progress, ...progress };
          await writeProject(project);
        }),
      };
      const result=type==='quick-design'?await renderQuickDesign(snapshot,controller.signal,{...options,designPlan:snapshot.quickDesignPlan,artworkMode:snapshot.quickArtworkMode}):type==='outline-revise'?await reviseOutline(snapshot,instruction,controller.signal,options):type==='outline-render'?await renderOutline(snapshot,controller.signal,options):type==='outline'&&!snapshot.selectedSourceIds.length?await createIdeaOutline(snapshot,controller.signal,options):type==='outline'&&snapshot.creation&&canReadSourcesDirectly(snapshot)?await createReferencedOutline(snapshot,controller.signal,options):await generate(snapshot,type==='outline'?'draft':type,controller.signal,options);
      const outline=type==='outline'?(result.pages?result:await planOutline(snapshot,result,controller.signal,options)):null;
      await withProject(id, async (project) => {
        if (project.job?.id !== jobId || project.job.status !== "running")
          return;
        if(type==='outline-revise'){project.outlineUndo=structuredClone(project.outline);project.outlineUndoAt=new Date().toISOString();project.outline=result;}
        else if(type==='outline'){project.outline=outline;if(project.creationNamed)project.name=outline.draft.title;}
        else if(type==='outline-render'||type==='quick-design'){project.job.progress={...project.job.progress,phase:'validating',message:'checking_assets_and_saving_design'};const next=draftSchema.parse(syncCanvasContent(await materializeTemplate(project,result)));await checkDraft(project,next);rememberEdit(project,next,type==='quick-design'?'generate_editable_design_history_label':'generate_design_from_outline_history_label');if(!project.editorBaseline){project.editorBaseline=structuredClone(next);project.editorBaselineAt=new Date().toISOString();}if(result.outline)project.outline=result.outline;project.outline.stage='done';if(type==='quick-design'&&project.creationNamed)project.name=next.title;if(result.metrics)project.job.timing=result.metrics;}
        else if (type === "slide") {
          const next = structuredClone(project.draft);
          next.slides[slideIndex] = rewriteCanvasSlide(next.slides[slideIndex], result);
          const layered = await canvasDraft(project, next);
          await checkDraft(project, layered);
          rememberEdit(project, layered, "rewrite_current_page");
        }
        project.job.status = "completed";
        project.job.completedAt = new Date().toISOString();
        project.job.progress = { ...project.job.progress, phase: "completed", message: type==='outline-revise'?'outline_revised':type==='outline'?'post_outline_ready':"design_ready" };
        await writeProject(project);
      });
    } catch (error) {
      await withProject(id, async (project) => {
        if (project.job?.id !== jobId || project.job.status !== "running")
          return;
        project.job.status = "failed";
        project.job.error = error.message;
        await writeProject(project);
      });
    } finally {
      liveJobs.delete(jobId);
    }
  })().catch((error) => console.error("Failed to save generation job status", error.message));
  return publicProject(snapshot);
}

async function save(project) {
  if (!project.draft) throw new Error("generate_post_before_upload");
  validateSources(project, draftSchema.parse(project.draft));
  await validateDesignAssets(project, project.draft);
  await validateCanvasAssets(project, project.draft);
  const version = `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 6)}`;
  const root = path.join(projectDir(project.id), "exports");
  const temporary = path.join(root, `.saving-${version}`);
  const destination = path.join(root, version);
  await fs.mkdir(temporary, { recursive: true });
  try {
    await renderDraft(project, temporary,{motion:true});
    const text = `${project.draft.title}\n\n${project.draft.body}\n\n${project.draft.tags.map((tag) => "#" + tag.replace(/^#+/, "")).join(" ")}\n`;
    await fs.writeFile(path.join(temporary, legacyCreationCopy.postCopyFilename), text);
    await atomicJson(path.join(temporary, legacyCreationCopy.draftFilename), project.draft);
    await atomicJson(path.join(temporary, legacyCreationCopy.snapshotFilename), project);
    await fs.rename(temporary, destination);
  } catch (error) {
    await fs.rm(temporary, { recursive: true, force: true });
    throw error;
  }
  project.savedVersion = version;
  project.exportPath = destination;
  await writeProject(project);
  return publicProject(project);
}

async function savePdf(project) {
  if (!project.draft?.slides.length) throw new Error("generate_post_before_upload");
  validateSources(project, draftSchema.parse(project.draft));
  await validateDesignAssets(project, project.draft);
  await validateCanvasAssets(project, project.draft);

  const exports = path.join(projectDir(project.id), "exports");
  await fs.mkdir(exports, { recursive: true });
  const temporary = await fs.mkdtemp(path.join(exports, ".pdf-"));
  const destination = path.join(exports, `${legacyCreationCopy.pdfFilenamePrefix}-${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 6)}.pdf`);
  try {
    await renderDraft(project, temporary);
    const pages = project.draft.slides.map((_, index) =>
      `<img src="${String(index + 1).padStart(2, "0")}.png" alt="">`).join("");
    const document = path.join(temporary, "print.html");
    const {width,height}=project.draft.slides[0].canvas||canvasDimensions();
    await fs.writeFile(document, `<!doctype html><meta charset="utf-8"><style>
      @page { size: 576pt ${height*576/width}pt; margin: 0; }
      body { margin: 0; }
      img { display: block; width: 100%; height: auto; break-after: page; }
      img:last-child { break-after: auto; }
    </style>${pages}`);
    const browser = await launchRenderBrowser();
    const file = path.join(temporary, "document.pdf");
    try {
      const page = await browser.newPage();
      await page.goto(pathToFileURL(document).href);
      await page.evaluate(() => Promise.all(Array.from(document.images, image => image.decode())));
      await page.pdf({ path: file, preferCSSPageSize: true, printBackground: true });
    } finally {
      await browser.close();
    }
    await fs.rename(file, destination);
  } finally {
    await fs.rm(temporary, { recursive: true, force: true });
  }
  project.pdfExportPath = destination;
  await writeProject(project);
  return publicProject(project);
}

async function savePowerPoint(project) {
  const size = powerPointSize(project.draft?.slides);
  if (!size) throw new Error('powerpoint_export_requires_all_pages_to_share_a');
  validateSources(project, draftSchema.parse(project.draft));
  await validateDesignAssets(project, project.draft);
  await validateCanvasAssets(project, project.draft);
  const exports = path.join(projectDir(project.id), 'exports');
  await fs.mkdir(exports, { recursive: true });
  const temporary = await fs.mkdtemp(path.join(exports, '.pptx-'));
  const file = path.join(temporary, 'document.pptx');
  const destination = path.join(exports, `PowerPoint-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 6)}.pptx`);
  try {
    await exportPowerPoint(project, size, temporary, file);
    await fs.rename(file, destination);
  } finally {
    await fs.rm(temporary, { recursive: true, force: true });
  }
  project.pptxExportPath = destination;
  await writeProject(project);
  return publicProject(project);
}

async function checkDraft(project, draft) {
  validateSources(project, draft);
  await validateDesignAssets(project, draft);
  await validateCanvasAssets(project, draft);
  const directory = path.join(projectDir(project.id), "previews", `.checking-${randomUUID()}`);
  try { await renderDraft({ ...project, draft }, directory); }
  finally { await fs.rm(directory, { recursive: true, force: true }); }
}

async function designOptions(project, draft) {
  validateSources(project, draft);
  await validateDesignAssets(project, draft);
  await validateCanvasAssets(project, draft);
  const directory = path.join(projectDir(project.id), "previews", `.options-${randomUUID()}`);
  await fs.mkdir(directory, { recursive: true });
  const indices = [...new Set([0, Math.max(1, draft.slides.findIndex((slide, i) => i > 0 && slide.kind !== "cover"))])].filter((index) => index < draft.slides.length);
  const options = [];
  try {
    for (const theme of designCatalog.themes) {
      const candidate = structuredClone(draft);
      candidate.design = { ...candidate.design, theme: theme.id };
      const images = [];
      try {
        for (const index of indices) {
          const filename = path.join(directory, `${theme.id}-${index}.png`);
          await renderSlide(candidate.slides[index], index, candidate.slides.length, { ...project, draft: candidate }, filename);
          const image = await sharp(filename).resize(300).jpeg({ quality: 88 }).toBuffer();
          images.push({ index, dataUrl: `data:image/jpeg;base64,${image.toString("base64")}` });
        }
        options.push({ ...theme, images });
      } catch (error) { options.push({ ...theme, images: [], error: error.message }); }
    }
    return { options };
  } finally { await fs.rm(directory, { recursive: true, force: true }); }
}

export async function action(name, args = {}) {
  if(name==='personal_assets_list')return listPersonalAssets(args);
  if(name==='personal_asset_preview')return personalAssetPreview(args.assetId);
  if(name==='design_layers')return listLayers(await loadProject(args.id),args.page);
  if(name==='studio_editor_assets')return widgetAssets();
  if(name==='studio_status')return conversationStatus(args);
  if(name==='studio_open')return openStudioEntry(args);
  if(name==='studio_remember'){await rememberStudioEntry(args);return {remembered:true};}
  if(name==='studio_progress')return studioProgress(args.id);
  if(['creation_task_start','creation_task_status','creation_task_cancel','creation_task_retry'].includes(name))return agentWorkflow(name,args,action);
  if(name==='dependency_chrome_open'){await execute('/usr/bin/open',['https://www.google.com/chrome/']);return {opened:true};}
  if(['dependency_start','dependency_status','dependency_cancel'].includes(name))return dependencyAction(name,args);
  await dependencyGuard(name,args);
  if(name==='reveal_storage'){
    await fs.mkdir(dataRoot,{recursive:true});
    if(process.platform==='darwin')await execute('/usr/bin/open',[dataRoot]);
    else if(process.platform==='win32')await execute('explorer.exe',[dataRoot]);
    else await execute('xdg-open',[dataRoot]);
    return {opened:true};
  }
  if(name==='canvas_fonts')return systemFonts({refresh:args.refresh===true});
  if (["xhs_open", "xhs_prepare", "xhs_cancel", "xhs_status", "xhs_manage", "xhs_confirm_published"].includes(name)) {
    const result = await xhsAction(name, args);
    if (result.project) return { ...result, project: await publicProject(result.project) };
    return result.id ? publicProject(result) : result;
  }
  if(['template_image_start','template_image_status','template_image_cancel','template_image_save'].includes(name)){
    const {imageTemplateAction}=await import('./image-template.js');
    return imageTemplateAction(name,args);
  }
  if(name==='template_ai_start'){const p=await loadProject(args.id);checkRevision(p,args.revision);available(p);return startTemplateAI(p,args);}
  if(name==='template_ai_save'){
    const entry=await candidateTemplate(args.jobId,args.candidateIndex||0,args.id);
    const existing=(await listTemplates({tab:'mine'})).templates.find(t=>t.aiSource===entry.id);if(existing)return existing;
    const {id,version,origin,...design}=entry;return registerTemplate({...design,origin:'personal',aiSource:id});
  }
  if(name==='template_ai_status')return readTemplateAI(args.jobId);
  if(name==='template_ai_cancel')return cancelTemplateAI(args.jobId);
  if(name==='template_pptx_preview')return previewPptxTemplate(args);
  if(name==='template_pptx_import')return commitPptxTemplate(args);
  if(name==='template_cloud_config')return cloudConfig(args.config);
  if(name==='template_cloud_refresh'){const c=await cloudLibrary.catalog({refresh:true});return {enabled:c.enabled,offline:c.offline||false,warning:c.warning||'',count:c.templates.length};}
  if(name==='template_list')return listTemplates(args);
  if(name==='template_preference')return templatePreference(args);
  if(name==='template_update')return updateTemplate(args);
  if(name==='template_import')return importTemplatePackage(args.package);
  if(name==='template_save') {const p=await loadProject(args.id);checkRevision(p,args.revision);available(p);return saveTemplate(p,args);}
  if(name==='template_preview_put')return saveTemplatePreview(args);
  if(name==='template_thumbnail')return templateThumbnail(args,await aiTemplateEntry(args.templateId,args.id));
  if(name==='canvas_reflow_start'){
    const project=await loadProject(args.id);checkRevision(project,args.revision);available(project);
    const target=canvasDimensions(canvasRatio(project.draft?.slides[0]?.canvas));
    if(!project.draft?.slides.length||project.draft.slides.some(slide=>!slide.canvas))throw Error('generate_an_editable_canvas_first');
    const sourceDraft=ratioReflowSource(project);
    await validateCanvasAssets(project,sourceDraft);
    return startRestyle(project,{target,sourceDraft,scope:args.scope,slideIndex:args.slideIndex});
  }
  if(name==='template_restyle_start'){
    const project=await loadProject(args.id);checkRevision(project,args.revision);available(project);
    const entry=await aiTemplateEntry(args.templateId,args.id)||await readTemplate(args.templateId);
    return startRestyle(project,{...args,entry});
  }
  if(name==='template_restyle_status'){
    const {state,page,total,completed,pages,error,retryAt,phase,timing}=restyleTask(args.id,args.jobId);
    const seen=new Set(args.seen||[]);
    return {state,page,total,completed,error,retryAt,phase,timing,pages:state==='ready'?pages:pages.filter(p=>!seen.has(p.slideIndex))};
  }
  if(name==='template_restyle_discard'){discardRestyle(restyleTask(args.id,args.jobId));return {discarded:true};}
  if (name === "init") {
    return {
      dataRoot,

      projects: await listProjects(),
      codexStatus: "check_codex_sign_in_when_using_ai",
      localFormats: { summary: localFormatSummary, extensions: [...localExtensions], limits: localImportLimits },
      designCatalog: { ...designCatalog, themes: designCatalog.themes.filter((theme) => theme.id === "magazine") },
      canvasSupport: { version: 1, maxPages: MAX_CANVAS_PAGES, templates: canvasTemplates },
    };
  }
  if (name.startsWith("upload_")) return uploadAction(name, args);
  if(['voice_start','voice_status','voice_stop','voice_cancel'].includes(name))return voiceAction(name,args);
  if(name==='attachment_stage')return stageAttachments(args.paths);
  if (name === "pick") return nativePicker(args.kind, { labels:args.labels });
  if (name === "search") return startSearch(args);
  if (name === "search_status") return loadSearch(args.searchId);
  if (name === "search_cancel") return cancelSearch(args.searchId);
  if (["import", "add_sources", "search_add", "paste_web"].includes(name)) {
    // Check before slow I/O, then check again inside the write lock. Existing drafts and jobs are preserved.
    if (args.id) {
      const project = await loadProject(args.id);
      checkRevision(project, args.revision); available(project);
    }
    let imported;
    if (name === "search_add") {
      const { urls, task } = await selectedSearchUrls(args.searchId, args.candidateIds);
      imported = await importWeb(urls);
      for (const source of imported.sources) source.origin.search = { id: task.id, query: task.query };
    } else if (name === "paste_web") imported = importPastedWeb(args);
    else if (args.kind === "web" || args.urls?.length) imported = await importWeb(args.urls);
    else imported = args.mode === "jihu" ? await importJihu(args.paths?.[0]) : await importLocal(args.paths);
    if (!args.id) return publicProject(await createProject(imported, args.name));
    return withProject(args.id, async (project) => {
      checkRevision(project, args.revision); available(project);
      return publicProject(await appendSources(project, imported));
    });
  }
  if(name==='creation_new')return publicProject(await createProject({mode:'creative',inputPaths:[],warnings:[],packages:[],sources:[]},legacyCreationCopy.untitledProject));
  if(name==='creation_save')return withProject(args.id,async p=>{
    checkRevision(p,args.revision);available(p);
    const attachments=args.attachments===undefined?(p.creation?.attachments||[]):await readAttachments(args.attachments);
    const prompt=String(args.prompt||'').trim();if((!prompt&&!attachments.length)||prompt.length>3000)throw Error('enter_a_brief_or_attach_a_file');
    const validateCount=count=>{
      if(!Number.isInteger(count)||count<1||count>MAX_GENERATED_PAGES)throw Error('select_between_one_and_fifteen_pages');
      return count;
    };
    const pageCountPreference=args.pageCountPreference===undefined?undefined:
      args.pageCountPreference===null?null:validateCount(args.pageCountPreference);
    const requested=pageCountPreference===undefined?Number(args.pageCount||DEFAULT_CREATION_PAGES):
      resolveCreationPageCount(prompt,pageCountPreference);
    const pageCount=requested===null?null:validateCount(requested);
    const templateId=String(args.templateId??p.creation?.templateId??'');if(templateId)await readTemplate(templateId);
    const ratio=args.ratio??p.creation?.ratio??canvasRatio(p.draft?.slides[0]?.canvas);
    if(!Object.hasOwn(CANVAS_RATIOS,ratio))throw Error('select_a_supported_canvas_ratio');
    p.creation={prompt,pageCount,...(pageCountPreference===undefined?{}:{pageCountPreference}),templateId,attachments,ratio};
    p.topic=prompt.slice(0,200);p.brief=`Creative brief: ${prompt}\n${outlinePageInstruction(pageCount)}Keep a consistent narrative.`;
    if(prompt&&(p.name===legacyCreationCopy.untitledProject||!p.creationNamed)){p.name=prompt.slice(0,28);p.creationNamed=true;}
    await writeProject(p);return publicProject(p);
  });
  if (name === "template_create_work") {
    const template = await readTemplate(args.templateId);
    const pages = await Promise.all(template.variants.map(async variant =>
      (await templateThumbnail({variantId:variant.id},template)).page));
    const title = template.name.slice(0,150);
    const slides=pages.map(({canvas},index)=>{
      const nodes=canvasObjects(canvas);
      const text=role=>nodes.find(node=>node.binding===role||node.role===role)?.text??'';
      return {title:(text('title').trim()||title).slice(0,60),body:text('body').slice(0,350),note:'',
        sourceIds:[],imageSourceId:null,kind:template.variants[index].kind,canvas};
    });
    const tags=(template.tags||[]).filter(Boolean).slice(0,10).map(tag=>tag.slice(0,24));
    const draft=draftSchema.parse({title:title.slice(0,40),body:slides[0]?.body||title,
      tags:tags.length?tags:[legacyCreationCopy.templateTag],alternatives:[],slides});
    const project = await createProject({mode:"canvas",inputPaths:[],warnings:[],packages:[],sources:[]},title);
    project.draft = await materializeTemplate(project,{draft,pages});
    project.editorBaseline = structuredClone(project.draft);project.editorBaselineAt=new Date().toISOString();
    await writeProject(project);
    return publicProject(project);
  }
  if (name === "canvas_new") {
    const title = String(args.title || legacyCreationCopy.newDesignTitle).slice(0, 40);
    if (args.templateId && !canvasTemplates.some((t) => t.id === args.templateId)) throw new Error("design_template_not_found");
    const project = await createProject({ mode: "canvas", inputPaths: [], warnings: [], packages: [], sources: [] }, title);
    project.draft = draftSchema.parse({ title, alternatives: [], body: legacyCreationCopy.newDesignDescription, tags: [legacyCreationCopy.lifestyleTag], slides: [enableCanvasSlide({ kind: "cover", title, body: legacyCreationCopy.newDesignBody, note: "", sourceIds: [], imageSourceId: null }, args.templateId)] });
    project.editorBaseline = structuredClone(project.draft);project.editorBaselineAt=new Date().toISOString();
    await writeProject(project);
    return publicProject(project);
  }
  if (name === "canvas_asset") return canvasAsset(await loadProject(args.id), args.assetRef);
  if (name === "canvas_template") {
    const project = await loadProject(args.id);
    if (!canvasTemplates.some((item) => item.id === args.templateId)) throw new Error("design_template_not_found");
    const old = project.draft?.slides[args.slideIndex || 0]?.canvas?.objects.find((o) => o.type === "Image" && o.role === "background");
    const sourceId = project.draft?.slides[args.slideIndex || 0]?.imageSourceId;
    const ref = old?.assetRef || (sourceId ? { kind: 'source', sourceId, imageIndex: 0 } : null);
    const image = ref ? { assetRef: ref, ...(await canvasAsset(project, ref)) } : null;
    return { canvas: resizeCanvasLayout(templateDocument(args.templateId, { title: String(args.title || legacyCreationCopy.newTemplateTitle).slice(0, 60), body: String(args.body || "").slice(0, 350), note: project.draft?.slides[args.slideIndex || 0]?.note || "", kind: project.draft?.slides[args.slideIndex || 0]?.kind, index: args.slideIndex || 0, count: project.draft?.slides.length || 1, footer: project.name, backgroundImage: !!old }, image), canvasDimensions(canvasRatio(project.draft?.slides[args.slideIndex||0]?.canvas))) };
  }
  if (name === "canvas_generate") return startCanvasJob(args);
  if (name === 'canvas_text_proposal') {
    const project=await loadProject(args.id); checkRevision(project,args.revision); available(project);
    return canvasTextProposal(project,args,{runDir:path.join(projectDir(args.id),'runs',randomUUID())});
  }
  if(name==='project_delete'){if(args.confirmPermanent!==true)throw Error('confirm_permanent_project_deletion');return trashProject(args.id,args.revision,{permanent:true});}
  if(name==='project_trash')return trashProject(args.id,args.revision);
  if(name==='project_trash_list')return listProjectTrash();
  if(name==='project_restore')return restoreProject(args.id);
  if(name==='project_rename')return withProject(args.id,async p=>{checkRevision(p,args.revision);available(p);const name=String(args.name||'').trim();if(!name||name.length>120)throw Error('enter_a_valid_project_name');p.name=name;await writeProject(p);return publicProject(p);});
  if (name === "list") return listProjects();
  if (name === "get") {noteOpenProject(args.id);return publicProject(await loadProject(args.id));}
  if (name === "preflight") {
    const project = await loadProject(args.id);
    if (args.selectedSourceIds !== undefined && !Array.isArray(args.selectedSourceIds)) throw new Error("invalid_material_selection");
    return analysisPlan(project.sources, args.selectedSourceIds || project.selectedSourceIds);
  }
  if(name==='outline_from_draft')return withProject(args.id,async p=>{checkRevision(p,args.revision);available(p);if(!p.draft)throw Error('project_has_no_post_content');if(!p.outline)p.outline=validateOutline(p,{draft:p.draft,pages:p.draft.slides.map(s=>({expression:'editorial',visual:legacyCreationCopy.outlineVisualDirection})),stage:'editing',method:'template',templateId:'magazine',style:''});else p.outline.stage='editing';await writeProject(p);return publicProject(p);});
  if(name==='outline_generate')return startJob(args.id,'outline',args.revision);
  if(name==='quick_design')return startJob(args.id,'quick-design',args.revision,undefined,args.designPlan,args.artworkMode);
  if(name==='provide_design_artwork')return provideHostArtwork(args);
  if(name==='outline_revise')return startJob(args.id,'outline-revise',args.revision,undefined,args.instruction);
  if(name==='outline_revise_undo')return withProject(args.id,async p=>{checkRevision(p,args.revision);available(p);if(!p.outlineUndo)throw Error('no_ai_outline_revision_to_undo');p.outline=p.outlineUndo;delete p.outlineUndo;await writeProject(p);return publicProject(p);});
  if(name==='outline_render')return startJob(args.id,'outline-render',args.revision,undefined,undefined,'internal',args.rebuild===true);
  if(name==='outline_save')return withProject(args.id,async p=>{checkRevision(p,args.revision);available(p);const next=validateOutline(p,args.outline);if(JSON.stringify(next)!==JSON.stringify(p.outline))delete p.outlineUndo;p.outline=next;await writeProject(p);return publicProject(p);});
  if (name === "regenerate_slide")
    return startJob(args.id, "slide", args.revision, args.slideIndex);
  if (name === "asset") {
    const project = await loadProject(args.id);
    const source = project.sources.find((item) => item.id === args.sourceId);
    const filename = source?.images[Number(args.imageIndex || 0)];
    if (!filename) throw new Error("image_asset_not_found");
    const buffer = await sharp(filename)
      .rotate()
      .resize(1200, 1200, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toBuffer();
    return { dataUrl: `data:image/jpeg;base64,${buffer.toString("base64")}` };
  }
  return withProject(args.id, async (project) => {
    if (name === "cancel") {
      if (args.jobId && project.job?.id !== args.jobId) throw new Error("job_changed_before_cancellation");
      if (project.job?.status === "running") {
        liveJobs.get(project.job.id)?.abort();
        project.job.status = "cancelled";
        await writeProject(project);
      }
      return publicProject(project);
    }
    checkRevision(project, args.revision);
    available(project);
    if (["remove_sources", "restore_sources"].includes(name)) {
      if (!Array.isArray(args.sourceIds) || !args.sourceIds.length) throw new Error("select_sources_to_remove_or_restore");
      const ids = new Set(args.sourceIds);
      const known = new Set(project.sources.map(source => source.id));
      if (args.sourceIds.some(id => !known.has(id))) throw new Error("sources_changed_reopen_project");
      for (const source of project.sources) if (ids.has(source.id)) source.archived = name === "remove_sources";
      if (name === "remove_sources") {
        project.selectedSourceIds = project.selectedSourceIds.filter(id => !ids.has(id));
        project.topicSourceIds = (project.topicSourceIds || []).filter(id => !ids.has(id));
      } else project.selectedSourceIds = [...new Set([...project.selectedSourceIds, ...args.sourceIds])];
      // Retain source snapshots for existing draft citations and publication history.
      await writeProject(project);
      return publicProject(project);
    }
    if (name === "configure") {
      if (args.name !== undefined)
        project.name = String(args.name).trim().slice(0, 120) || project.name;
      if (args.audience !== undefined)
        project.audience = String(args.audience).slice(0, 500);
      if (args.brief !== undefined)
        project.brief = String(args.brief).slice(0, 3000);
      if (args.topic !== undefined) {
        const topic = String(args.topic).slice(0, 200);
        if (topic !== project.topic) project.topicSourceIds = [];
        project.topic = topic;
      }
      if (args.selectedSourceIds !== undefined) {
        if (!Array.isArray(args.selectedSourceIds))
          throw new Error("invalid_material_selection");
        const known = new Set(project.sources.filter((item) => !item.archived).map((item) => item.id));
        if (args.selectedSourceIds.some((id) => !known.has(id)))
          throw new Error("unknown_selected_source");
        project.selectedSourceIds = [...new Set(args.selectedSourceIds)];
        project.topicSourceIds = (project.topicSourceIds || []).filter((id) => project.selectedSourceIds.includes(id));
      }
      if (args.topicSourceIds !== undefined) {
        if (!Array.isArray(args.topicSourceIds) || args.topicSourceIds.some((id) => !project.selectedSourceIds.includes(id))) throw new Error("topic_source_not_selected");
        project.topicSourceIds = [...new Set(args.topicSourceIds)];
      }
      await writeProject(project);
      return publicProject(project);
    }
    if (name === "canvas_enable") {
      if (!project.draft) throw new Error("generate_post_before_upload");
      if (args.templateId && !canvasTemplates.some((item) => item.id === args.templateId)) throw new Error("design_template_not_found");
      if (project.draft.slides.every((slide) => slide.canvas)) return publicProject(project);
      const next = await canvasDraft(project, project.draft);
      await checkDraft(project, next);
      rememberEdit(project, next, "convert_to_canvas_history_label");
      await writeProject(project);
      return publicProject(project);
    }
    if (name === 'design_layer_edit') {
      if (!Number.isInteger(args.revision)) throw Error('layer_edit_requires_latest_revision');
      const changed = applyLayerEdits(project.draft,args.edits);
      const next = draftSchema.parse(syncCanvasContent(changed));
      await checkDraft(project,next);
      if (rememberEdit(project,next,'edit_canvas_layers_history_label')) await writeProject(project);
      return publicProject(project);
    }
    if (name === "canvas_change_ratio") {
      if (!Object.hasOwn(CANVAS_RATIOS,args.ratio)) throw Error('unsupported_canvas_ratio');
      if (!project.draft?.slides.length || project.draft.slides.some(slide=>!slide.canvas)) throw Error('generate_an_editable_canvas_first');
      const {draft,needsReflow}=draftForRatio(project,args.ratio);
      const next=draftSchema.parse(draft);
      await validateCanvasAssets(project,next);
      saveRatioLayout(project,next);
      if(project.creation)project.creation.ratio=args.ratio;
      rememberEdit(project,next,'change_canvas_ratio_history');
      await writeProject(project);
      return {...await publicProject(project),ratioNeedsReflow:needsReflow};
    }
    if (name === "canvas_reflow_copy") {
      const task=restyleTask(project.id,args.jobId);
      if(!task.target||task.state!=='ready'||task.revision!==project.revision)throw Error('template_preview_expired');
      const draft=draftSchema.parse(syncCanvasContent(draftSchema.parse(args.draft)));
      const copy=await createProject({
        mode:project.mode,inputPaths:project.inputPaths||[],warnings:[],packages:structuredClone(project.packages||[]),
        sources:structuredClone(project.sources),
      },`${project.name} · ${canvasRatio(task.target)}`);
      try{
        if(project.designAssets?.length){
          await fs.cp(path.join(projectDir(project.id),'design-assets'),path.join(projectDir(copy.id),'design-assets'),{recursive:true});
          copy.designAssets=structuredClone(project.designAssets);
        }
        if(project.creation)copy.creation={...project.creation,ratio:canvasRatio(task.target)};
        if(project.outline)copy.outline=structuredClone(project.outline);
        copy.selectedSourceIds=structuredClone(project.selectedSourceIds);
        copy.topic=project.topic;copy.brief=project.brief;copy.audience=project.audience;
        copy.draft=draft;copy.editorBaseline=structuredClone(draft);copy.editorBaselineAt=new Date().toISOString();
        validateSources(copy,draft);
        await validateDesignAssets(copy,draft);
        await validateCanvasAssets(copy,draft);
        await writeProject(copy);
        return publicProject(copy);
      }catch(error){
        await fs.rm(projectDir(copy.id),{recursive:true,force:true});
        throw error;
      }
    }
    if (name === "edit") {
      let draft=draftSchema.parse(args.draft);
      let task;
      if(args.restyleJobId){
        task=restyleTask(project.id,args.restyleJobId);
        if(task.state!=='ready'||task.revision!==project.revision)throw Error('template_preview_expired');
        draft=await materializeTemplate(project,{draft,pages:task.pages.map(page=>({...page,assets:page.assets||{}}))});
      }
      const next = draftSchema.parse(syncCanvasContent(draft));
      await checkDraft(project, next);
      const previousRatio=canvasRatio(project.draft?.slides[0]?.canvas);
      const nextRatio=canvasRatio(next.slides[0]?.canvas);
      if(project.creation&&previousRatio!==nextRatio)project.creation.ratio=nextRatio;
      if(task?.target)saveRatioLayout(project,next);
      rememberEdit(project, next, String(args.label || "edit_draft_history_label").slice(0, 60));
      await writeProject(project);
      return publicProject(project);
    }
    if (["undo_edit", "redo_edit", "restore_design"].includes(name)) {
      let next = draftSchema.parse(historyTarget(project, name));
      if (project.draft.slides.some((slide) => slide.canvas)) next = await canvasDraft(project, next);
      await checkDraft(project, next);
      if(project.creation&&canvasRatio(project.draft?.slides[0]?.canvas)!==canvasRatio(next.slides[0]?.canvas)){
        project.creation.ratio=canvasRatio(next.slides[0]?.canvas);
      }
      applyHistory(project, name, next);
      await writeProject(project);
      return publicProject(project);
    }
    if(name==='personal_asset_insert'){
      const imported=await importPersonalAsset(project,args.assetId);
      await writeProject(project);
      return {...imported,project:await publicProject(project)};
    }
    if (name === "background_upload") {
      const asset = await uploadBackground(project, args);
      await writeProject(project);
      return { asset, project: await publicProject(project) };
    }
    if (name === "design_options") {
      if (!project.draft) throw new Error("generate_post_before_upload");
      return designOptions(project, draftSchema.parse(args.draft || project.draft));
    }
    if (name === "save") return save(project);
    if (name === "save_pdf") return savePdf(project);
    if (name === "save_pptx") return savePowerPoint(project);
    if (name === "preview") {
      if (!project.draft) throw new Error("generate_post_before_upload");
      const draft = args.draft ? draftSchema.parse(args.draft) : project.draft;
      validateSources(project, draft);
      await validateDesignAssets(project, draft);
  await validateCanvasAssets(project, draft);
      const snapshot = { ...project, draft };
      const directory = path.join(
        projectDir(project.id),
        "previews",
        args.draft ? `.preview-${randomUUID()}` : String(project.revision),
      );
      try {
      await renderDraft(snapshot,directory,{motion:true});
      const images=await Promise.all(draft.slides.map(async (slide,index)=>{
        const format=slideHasMotion(snapshot,slide)?'webp':'png';
        const filename=path.join(directory,String(index+1).padStart(2,'0')+'.'+format);
        return {index,dataUrl:`data:image/${format};base64,${(await fs.readFile(filename)).toString('base64')}`};
      }));
      return { images };
      } finally { if (args.draft) await fs.rm(directory, { recursive: true, force: true }); }
    }
    if (name === "reveal") {
      const file = { pdf: project.pdfExportPath, pptx: project.pptxExportPath };
      if (Object.hasOwn(file, args.format) && file[args.format]) {
        if (process.platform === "darwin") await execute("/usr/bin/open", ["-R", file[args.format]]);
        return { path: file[args.format] };
      }
      const directory = project.exportPath || projectDir(project.id);
      if (process.platform === "darwin")
        await execute("/usr/bin/open", [directory]);
      return { path: directory };
    }
    throw new Error("unknown_operation");
  });
}

export function stopGenerationJobs() { stopRestyles(); for (const controller of liveJobs.values()) controller.abort(); }

async function startCanvasJob(args) {
  const prompt = String(args.prompt || "").trim();
  if (!prompt || prompt.length > 2000) throw new Error("enter_canvas_design_instructions");
  if (args.backgroundOnly && args.generateImage === false) throw new Error("background_change_requires_image_generation");
  const index = args.slideIndex ?? 0, jobId = randomUUID(), controller = new AbortController();
  let snapshot;
  await withProject(args.id, async (project) => {
    checkRevision(project, args.revision); available(project);
    if (!Number.isInteger(index) || !project.draft?.slides[index]) throw new Error("select_a_valid_canvas_page");
    if (args.targetImageId) {
      const image=project.draft.slides[index].canvas && canvasObjects(project.draft.slides[index].canvas).find(o=>o.id===args.targetImageId);
      if (!image || image.type!=='Image' || image.locked) throw new Error('select_an_editable_image');
      args={...args,backgroundOnly:false,generateImage:true};
    }
    const templateId = args.templateId || "magazine";
    if (!canvasTemplates.some((item) => item.id === templateId)) throw new Error("design_template_not_found");
    args = { ...args, prompt, slideIndex: index, templateId, generateImage: args.generateImage !== false };
    project.job = { id: jobId, type: "canvas", status: "running", startedAt: new Date().toISOString(), progress: { message: args.generateImage ? "designing_background_and_layout" : "designing_editable_layers" } };
    await writeProject(project); snapshot = structuredClone(project);
  });
  liveJobs.set(jobId, controller);
  (async () => {
    try {
      const result = await generateCanvas(snapshot, args, controller.signal, { runDir: path.join(projectDir(args.id), "runs", jobId) });
      await withProject(args.id, async (project) => {
        if (controller.signal.aborted || project.job?.id !== jobId || project.job.status !== "running") return;
        let image;
        if (result.image) {
          const asset = await uploadBackground(project, result.image);
          asset.provenance = result.image.provenance;
          const { width, height } = await canvasAsset(project, { kind: "design", id: asset.id });
          image = { assetRef: { kind: "design", id: asset.id }, width, height };
        }
        const next = structuredClone(project.draft);
        next.slides[index] = applyCanvasGeneration(next.slides[index], result, image);
        const checked = draftSchema.parse(syncCanvasContent(next));
        await checkDraft(project, checked);
        controller.signal.throwIfAborted();
        rememberEdit(project, checked, args.backgroundOnly ? "generate_background_history_label" : "design_page_history_label");
        project.job.status = "completed"; project.job.completedAt = new Date().toISOString();
        project.job.progress.message = "editable_design_ready";
        await writeProject(project);
      });
    } catch (error) {
      await withProject(args.id, async (project) => {
        if (project.job?.id !== jobId || project.job.status !== "running") return;
        project.job.status = controller.signal.aborted ? "cancelled" : "failed";
        project.job.error = error.message;
        await writeProject(project);
      });
    } finally { liveJobs.delete(jobId); }
  })().catch((error) => console.error("Failed to save canvas job status", error.message));
  return publicProject(snapshot);
}
