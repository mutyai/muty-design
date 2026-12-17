import {createReadStream} from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { dataRoot } from "./paths.js";

import {pruneHistory,historyLifetime} from './edit-history.js';
const locks = new Map();
const openedProjects=new Set();
export function noteOpenProject(id){openedProjects.add(id);}

export function planLocalHistory(project,now){
  pruneHistory(project,now);
  const {designAssets=[],...other}=project;
  const live=JSON.stringify(other);
  const expired=[];
  for(const asset of designAssets){
    if(!/^[a-f0-9]{64}$/.test(asset.id)||asset.animated)continue;
    if(!asset.generated && !asset.provenance?.generatedAt &&
       !['Template artwork','Artwork saved for template undo'].includes(asset.name))continue;
    if(live.includes(asset.id)){delete asset.unusedSince;continue;}
    asset.unusedSince ||= new Date(now).toISOString();
    if(Date.parse(asset.unusedSince)<=now-48*3600000 &&
       Date.parse(project.updatedAt)<=now-historyLifetime)expired.push(asset.id);
  }
  return expired;
}

// Templates have independent copies in template-library/assets. Never touch
// those files, source uploads, or a project opened in this server session.
export async function sweepLocalHistory(now=Date.now()){
  const directory=path.join(dataRoot,'projects');
  const entries=await fs.readdir(directory,{withFileTypes:true}).catch(error=>{
    if(error.code==='ENOENT')return [];
    throw error;
  });
  for(const entry of entries){
    const id=entry.name;
    if(!entry.isDirectory()||!/^[a-f0-9-]{36}$/.test(id)||openedProjects.has(id))continue;
    try{
      await withProject(id,async project=>{
        if(openedProjects.has(id)||project.job?.status==='running')return;
        const filename=path.join(projectDir(id),'project.json');
        const before=JSON.stringify(project);
        const expired=planLocalHistory(project,now);
        for(const asset of expired){
          const file=path.join(projectDir(id),'design-assets',asset+'.png');
          await fs.unlink(file).catch(error=>{if(error.code!=='ENOENT')throw error;});
          project.designAssets=project.designAssets.filter(item=>item.id!==asset);
        }
        if(before!==JSON.stringify(project))await atomicJson(filename,project);
      },true);
    }catch(error){console.warn('Skipped local history maintenance',error.code||error.name);}
  }
}
export function projectDir(id) {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error("invalid_project_id");
  return path.join(dataRoot, "projects", id);
}

export async function atomicJson(filename, value) {
  await fs.mkdir(path.dirname(filename), { recursive: true });
  const temporary = `${filename}.${randomUUID()}.tmp`;
  await fs.writeFile(temporary, JSON.stringify(value, null, 2), "utf8");
  await fs.rename(temporary, filename);
}

async function fingerprintImage(source,id){
  if(source.contentHash||source.kind!=='image'||source.images?.length!==1||source.origin?.image||source.origin?.url)return;
  const file=source.images[0];
  if(path.dirname(file)!==path.join(projectDir(id),'sources','images'))return;
  try{
    const hash=createHash('sha256');
    for await(const bytes of createReadStream(file))hash.update(bytes);
    source.contentHash=hash.digest('hex');
  }catch{} // Missing legacy files must not prevent opening the project.
}

export async function loadProject(id,maintenance=false) {
  try {
    const project = JSON.parse(
      await fs.readFile(path.join(projectDir(id), "project.json"), "utf8"),
    );
    if(maintenance)return project;
    for(const source of project.sources||[])await fingerprintImage(source,id);
    pruneHistory(project);
    // Older template trial works saved canvas pages without the source fields.
    for (const slide of project.draft?.slides || []) {
      if (!slide.canvas) continue;
      if (!Object.hasOwn(slide, "sourceIds")) slide.sourceIds = [];
      if (!Object.hasOwn(slide, "imageSourceId")) slide.imageSourceId = null;
      // The legacy page ID was never used by the editor. Layer IDs stay in the canvas.
      delete slide.id;
    }
    return project;
  } catch (error) {
    if (error.code === "ENOENT") throw new Error("project_not_found");
    throw error;
  }
}

export async function writeProject(project) {
  pruneHistory(project);
  project.updatedAt = new Date().toISOString();
  project.revision = (project.revision || 0) + 1;
  await atomicJson(path.join(projectDir(project.id), "project.json"), project);
  return project;
}

export async function withProject(id, callback,maintenance=false) {
  const previous = locks.get(id) || Promise.resolve();
  const current = previous
    .catch(() => {})
    .then(async () => callback(await loadProject(id,maintenance)));
  locks.set(id, current);
  try {
    return await current;
  } finally {
    if (locks.get(id) === current) locks.delete(id);
  }
}

export function checkRevision(project, revision) {
  if (revision !== undefined && project.revision !== revision)
    throw new Error("project_revision_changed");
}

export async function createProject(imported, name) {
  const selection = extendSelection(imported.sources);
  const project = {
    id: randomUUID(),
    name: (name?.trim() || imported.packages[0]?.name || imported.sources[0]?.origin?.title || (imported.sources[0]?.origin?.path ? path.basename(imported.sources[0].origin.path).replace(/\.[^.]+$/, "") : imported.sources[0]?.title) || "Untitled design").slice(0, 120),
    createdAt: new Date().toISOString(),
    revision: 0,
    ...imported,
    selectedSourceIds: selection,
    audience: "",
    brief: "",
    topic: "",
    draft: null,
    job: null,
    savedVersion: null,
  };
  try {
    await copySourceImages(project.id, project.sources);
    return await writeProject(project);
  } catch (error) {
    await fs.rm(projectDir(project.id), { recursive: true, force: true });
    throw error;
  }
}

export async function copySourceImages(id, sources) {
  const copied = new Map();
  for (const source of sources) {
    const originalImages = [...source.images];
    source.images = [];
    if (originalImages.length) source.origin.imagePaths = originalImages;
    for (const image of originalImages) {
      if (!copied.has(image)) {
        const hash = createHash("sha256")
          .update(image)
          .digest("hex")
          .slice(0, 24);
        const destination = path.join(
          projectDir(id),
          "sources",
          "images",
          hash + path.extname(image),
        );
        await fs.mkdir(path.dirname(destination), { recursive: true });
        await fs.copyFile(image, destination);
        copied.set(image, destination);
      }
      source.images.push(copied.get(image));
    }
    await fingerprintImage(source,id);
  }
}

export function extendSelection(sources, selected = []) {
  return [...new Set([...selected, ...sources.filter((source) => !source.archived).map((source) => source.id)])];
}

export async function appendSources(project, imported) {
  const known = new Map(project.sources.map((source) => [source.id, source]));
  const fresh = [], restored = [];
  for (const source of imported.sources) {
    if (known.has(source.id)) {
      const existing = known.get(source.id);
      if (existing.archived) { existing.archived = false; restored.push(existing); }
      continue;
    }
    const copy = structuredClone(source);
    known.set(source.id, copy); fresh.push(copy);
  }
  await copySourceImages(project.id, fresh);
  project.sources.push(...fresh);
  const selection = extendSelection([...fresh, ...restored], project.selectedSourceIds);
  const warnings = [...(imported.warnings || [])];
  if (fresh.length + restored.length < imported.sources.length) warnings.push(`Skipped ${imported.sources.length - fresh.length - restored.length} duplicate sources. Existing material was kept.`);
  project.selectedSourceIds = selection;
  project.inputPaths = [...new Set([...(project.inputPaths || []), ...(imported.inputPaths || [])])];
  project.warnings = [...new Set([...(project.warnings || []), ...warnings])];
  project.packages = [...(project.packages || []), ...(imported.packages || []).filter((item) => !(project.packages || []).some((old) => old.name === item.name))];
  project.mode = "mixed";
  await writeProject(project);
  return project;
}

export async function listProjects() {
  const directory = path.join(dataRoot, "projects");
  await fs.mkdir(directory, { recursive: true });
  const entries = await fs.readdir(directory, { withFileTypes: true });
  const projects = [];
  for (const entry of entries.filter(
    (item) => item.isDirectory() && /^[a-f0-9-]{36}$/.test(item.name),
  )) {
    const item = await loadProject(entry.name);
    projects.push({
      id: item.id,
      name: item.name,
      mode: item.mode,
      updatedAt: item.updatedAt,
      sourceCount: item.sources.filter((source) => !source.archived).length,
      materialCount: new Set(item.sources.filter((source) => !source.archived).map((source) => source.origin?.url || source.origin?.path || source.id)).size,
      hasDraft: Boolean(item.draft?.slides?.length),
      hasOutline: Boolean(item.outline?.pages?.length),
      pageCount:item.draft?.slides?.length||item.outline?.pages?.length||0,
      savedVersion: item.savedVersion,
    });
  }
  return projects.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function recoverJobs() {
  for (const item of await listProjects()) {
    await withProject(item.id, async (project) => {
      if (project.job?.status === "running") {
        project.job.status = "failed";
        project.job.error = "project_job_interrupted_by_restart";
        await writeProject(project);
      }
      if (["rendering", "opening", "waiting_login", "uploading", "filling"].includes(project.xhsPreparation?.status)) {
        project.xhsPreparation.status = "failed";
        project.xhsPreparation.message = "publication_preparation_interrupted";
        await writeProject(project);
      }
    });
  }
}

export async function trashProject(id,revision,{permanent=false}={}){
 return withProject(id,async p=>{checkRevision(p,revision);if(p.job?.status==='running'||['uploading','filling','waiting_login'].includes(p.xhsPreparation?.status))throw Error('stop_work_before_deleting_project');
  const ai=path.join(dataRoot,'template-library','ai-jobs');for(const f of await fs.readdir(ai).catch(()=>[])){if(!f.endsWith('.json'))continue;const j=JSON.parse(await fs.readFile(path.join(ai,f),'utf8'));if(j.projectId===id&&j.status==='running')throw Error('stop_template_task_before_deleting_project');}
  if(permanent){await fs.rm(projectDir(id),{recursive:true});return {id,deleted:true};}
  const dest=path.join(dataRoot,'project-trash',id);await fs.mkdir(path.dirname(dest),{recursive:true});await atomicJson(path.join(projectDir(id),'trash-info.json'),{deletedAt:new Date().toISOString()});await fs.rename(projectDir(id),dest);return {id,trashed:true};
 });
}
export async function listProjectTrash(){
 const dir=path.join(dataRoot,'project-trash'),items=[];for(const id of await fs.readdir(dir).catch(()=>[])){if(!/^[a-f0-9-]{36}$/.test(id))continue;const p=JSON.parse(await fs.readFile(path.join(dir,id,'project.json'),'utf8'));const info=JSON.parse(await fs.readFile(path.join(dir,id,'trash-info.json'),'utf8'));items.push({id,name:p.name,deletedAt:info.deletedAt});}return items.sort((a,b)=>b.deletedAt.localeCompare(a.deletedAt));
}
export async function restoreProject(id){
 const target=projectDir(id),source=path.join(dataRoot,'project-trash',id);if(await fs.stat(target).then(()=>true,()=>false))throw Error('project_already_restored');await fs.mkdir(path.dirname(target),{recursive:true});await fs.rename(source,target);await fs.rm(path.join(target,'trash-info.json'),{force:true});return {id,restored:true};
}
