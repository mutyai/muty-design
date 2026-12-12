import { z } from "zod";
import {editSchema} from './layer-edits.js';
import {quickPlanSchema} from './quick-design.js';
const id = z.string().uuid(),
  revision = z.number().int().min(0),
  work = { workId: id },
  versioned = { ...work, revision };
const prompt = z.string().trim().min(1).max(3000),
  pages = z.number().int().min(1).max(15).default(3);
const creation = {
  prompt: prompt.describe("Pass the original creative brief, preserving its main language and any explicitly requested output language or platform. Default to a platform-neutral editable post."),
  pageCount: pages,
  templateId: z.string().max(150).default(""),
  attachments: z.array(id).max(100).default([]),
};
const task = { taskId: id };
export function summarizeWork(p) {
  return {
    workId: p.id,
    title: p.name,
    revision: p.revision,
    creation: p.creation,
    pageCount: p.draft?.slides.length || p.outline?.pages.length || 0,
    editable: !!p.draft?.slides.every((s) => s.canvas),
    job: p.job,
    outline: p.outline
      ? {
          stage: p.outline.stage,
          style: p.outline.style,
          method: p.outline.method,
          pages: p.outline.draft.slides.map((s, i) => ({
            ...s,
            ...p.outline.pages[i],
            canvas: undefined,
          })),
        }
      : null,
    caption: p.draft
      ? { title: p.draft.title, body: p.draft.body, tags: p.draft.tags }
      : null,
    warnings: p.warnings,
    exportPath: p.exportPath,
  };
}
const simple = (
  name,
  title,
  description,
  inputSchema,
  action,
  transform = (a) => ({ id: a.workId, ...a }),
) => ({
  name,
  title,
  description,
  inputSchema,
  run: async (a, call) => call(action, transform(a)),
});
export const agentTools = [
  {
    name: "create_work",
    title: "Create a work",
    description:
      "Save a brief for 1 to 15 pages. Stage attachments and read them when generating the outline. Return the work ID and revision.",
    inputSchema: creation,
    async run(a, call) {
      const p = await call("creation_new");
      return summarizeWork(
        await call("creation_save", { id: p.id, revision: p.revision, ...a }),
      );
    },
  },
  {
    name: "create_design",
    title: "Create an editable design",
    description:
      "Create a layered, editable post. Apply platform conventions only when requested. Write designPlan in the requested output language or the main language of the brief. Prefer designPlan and artworkMode=agent when host image generation is available. On awaiting-assets, generate the requested artwork with the host and return it using provide_design_artwork. Otherwise use internal mode. Supply content and style and let Muty Design handle layout. Returns a task ID. Open the completed design with open_studio. Use create_work and generate_outline for outline review. This tool does not upload or publish.",
    inputSchema: {
      ...creation,
      urls: z.array(z.string().url()).max(10).default([]),
      export: z.boolean().default(false),
      designPlan: quickPlanSchema.optional(),
      artworkMode:z.enum(['internal','agent']).default('internal'),
    },
    run: (a, call) => call("creation_task_start", a),
  },
  {
    name:'provide_design_artwork',title:'Submit generated artwork',
    description:'When get_creation_task reports awaiting-assets and includes an assetRequest, use the host image tool to generate a text-free asset sheet from the prompt and reference images. Pass the actual local file path to this tool. Muty splits the assets and continues editable layout and export. Provide assets as separate illustrations, never flattened pages.',
    inputSchema:{...work,requestId:id,imagePath:z.string().min(1).max(3000)},
    run:(args,call)=>call('provide_design_artwork',args),
  },
  simple(
    "get_creation_task",
    "Check creation progress",
    "Return the current phase, completed page count, errors, and work ID. While running, wait pollAfterMs before checking again. Open completed work with open_studio(workId).",
    { ...task, waitSeconds: z.number().int().min(0).max(30).default(20) },
    "creation_task_status",
    (a) => a,
  ),
  simple(
    "retry_creation_task",
    "Retry creation",
    "Resume the same interrupted or failed work and reuse existing materials, the outline, and cached pages.",
    task,
    "creation_task_retry",
    (a) => a,
  ),
  simple(
    "cancel_creation_task",
    "Cancel creation",
    "Stop the workflow and active generation while keeping completed content.",
    task,
    "creation_task_cancel",
    (a) => a,
  ),
  {
    name: "get_work",
    title: "Read a work and its outline",
    description:
      "Return the revision, page copy, artwork suggestions, and job progress. Internal data and canvas layers are omitted.",
    inputSchema: work,
    run: async (a, call) => summarizeWork(await call("get", { id: a.workId })),
  },
  simple(
    "list_works",
    "List my works",
    "List designs stored on this device.",
    {},
    "list",
    () => ({}),
  ),
  {
    name: "generate_outline",
    title: "Generate an outline",
    description:
      "Generate an editable outline from the saved brief and attachments. Returns immediately. Poll get_work for job status. The canvas is generated separately.",
    inputSchema: versioned,
    async run(a, call) {
      let p = await call("get", { id: a.workId });
      if (p.revision !== a.revision)
        throw Error("The work has changed. Use get_work to retrieve the latest revision.");
      if (p.creation?.attachments?.length && !p.sources.length)
        p = await call("add_sources", {
          id: p.id,
          revision: p.revision,
          paths: p.creation.attachments.map((x) => x.path),
        });
      return summarizeWork(
        await call("outline_generate", { id: p.id, revision: p.revision }),
      );
    },
  },
  {
    name: "update_outline",
    title: "Save the page outline",
    description:
      "Save page copy and individual artwork suggestions in array order. Allow 1 to 15 pages. Preserve the existing canvas.",
    inputSchema: {
      ...versioned,
      pages: z
        .array(
          z.object({
            kind: z.enum(["cover", "content", "summary"]),
            title: z.string().min(1).max(60),
            body: z.string().max(350),
            note: z.string().max(90).default(""),
            sourceIds: z.array(z.string()).max(20).default([]),
            imageSourceId: z.string().nullable().default(null),
            expression: z.enum([
              "editorial",
              "comparison",
              "flow",
              "list",
              "photo",
              "illustration",
            ]),
            visual: z.string().max(1200),
          }),
        )
        .min(1)
        .max(15),
      style: z.string().max(2000).optional(),
    },
    async run(a, call) {
      const p = await call("get", { id: a.workId });
      if (!p.outline) throw Error("Generate an outline first.");
      const outline = {
        ...p.outline,
        stage: "editing",
        style: a.style ?? p.outline.style,
        draft: {
          ...p.outline.draft,
          slides: a.pages.map(({ expression, visual, ...slide }) => slide),
        },
        pages: a.pages.map(({ expression, visual }) => ({
          expression,
          visual,
        })),
      };
      return summarizeWork(
        await call("outline_save", {
          id: a.workId,
          revision: a.revision,
          outline,
        }),
      );
    },
  },
  {
    name: "revise_outline",
    title: "Revise the outline with AI",
    description:
      "Revise copy, page count, or artwork suggestions from a natural-language request. Poll get_work for progress. Preserve the existing canvas.",
    inputSchema: {
      ...versioned,
      instruction: z.string().trim().min(1).max(2000),
    },
    run: async (a, call) =>
      summarizeWork(
        await call("outline_revise", {
          id: a.workId,
          revision: a.revision,
          instruction: a.instruction,
        }),
      ),
  },
  simple("list_design_layers","List page layers","Read element IDs, text, styles, and positions for a canvas page. Page indices start at zero.",
    { ...work, page:z.number().int().min(0).max(29) },"design_layers"),
  {
    name:"edit_design_layers", title:"Edit selected design layers",
    description:"Edit selected elements in the same work, including text, position, color, and card backgrounds. Supports batch edits across pages and undo. Use list_design_layers first. Reuse existing images without model calls.",
    inputSchema:{ ...versioned, edits:editSchema },
    run:async (a,call)=>summarizeWork(await call("design_layer_edit",{id:a.workId,revision:a.revision,edits:a.edits})),
  },
  {
    name: "generate_design",
    title: "Generate an editable design",
    description:
      "Generate editable text, shapes, and separate images from the current outline. Reuse cached completed pages. Returns immediately. Poll get_work for job status.",
    inputSchema: {...versioned, rebuild:z.boolean().optional().describe("Enable only when the user explicitly requests a complete rebuild. Use edit_design_layers for targeted changes.")},
    run: async (a, call) =>
      summarizeWork(
        await call("outline_render", { id: a.workId, revision: a.revision, rebuild:a.rebuild }),
      ),
  },
  simple(
    "cancel_generation",
    "Stop current generation",
    "Stop outline or design generation and retain cached results.",
    { ...work, jobId: id },
    "cancel",
    (a) => ({ id: a.workId, jobId: a.jobId }),
  ),
  {
    name: "export_work",
    title: "Export locally",
    description:
      "Export ordered PNGs, copy, and an editable project snapshot. Return the local folder. This tool does not upload or publish.",
    inputSchema: versioned,
    async run(a, call) {
      const p = await call("save", { id: a.workId, revision: a.revision });
      return {
        workId: p.id,
        revision: p.revision,
        pageCount: p.draft.slides.length,
        exportPath: p.exportPath,
      };
    },
  },
  simple(
    "stage_attachments",
    "Stage reference attachments",
    "Stage selected files or folders and create thumbnails without reading their content. Return attachment IDs for create_work or create_design.",
    { paths: z.array(z.string().min(1)).min(1).max(100) },
    "attachment_stage",
    (a) => a,
  ),
  {
    name: "add_materials",
    title: "Read reference material",
    description:
      "Read explicitly selected local files or public web pages and add them to the work. Adding material does not start design generation.",
    inputSchema: {
      ...versioned,
      paths: z.array(z.string()).max(100).optional(),
      urls: z.array(z.string().url()).max(10).optional(),
    },
    async run(a, call) {
      if (!a.paths?.length && !a.urls?.length) throw Error("Select reference material.");
      let p = await call("get", { id: a.workId });
      if (p.revision !== a.revision) throw Error("The work has changed. Read it again before editing.");
      if (a.paths?.length)
        p = await call("add_sources", {
          id: p.id,
          revision: p.revision,
          paths: a.paths,
        });
      if (a.urls?.length)
        p = await call("add_sources", {
          id: p.id,
          revision: p.revision,
          urls: a.urls,
          kind: "web",
        });
      return summarizeWork(p);
    },
  },
  simple(
    "find_templates",
    "Find templates",
    "Search recommended, personal, or favorite templates. Filter by keyword, category, or template page count.",
    {
      query: z.string().default(""),
      tab: z
        .enum(["recommended", "mine", "favorites", "recent"])
        .default("recommended"),
      category: z.string().default("all"),
      pageCount: z.number().int().min(1).max(30).optional(),
    },
    "template_list",
    (a) => a,
  ),
  simple(
    "save_my_template",
    "Save as a personal template",
    "Save the current page or the whole design as a personal template on this device.",
    {
      ...versioned,
      name: z.string().min(1).max(100),
      scope: z.enum(["page", "deck"]).default("deck"),
      slideIndex: z.number().int().min(0).default(0),
    },
    "template_save",
  ),
];
