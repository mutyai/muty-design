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
  prompt: prompt.describe("忠实传入用户的创作要求，保留原始请求的主要语言及明确指定的作品语言和平台。未指定平台时默认制作通用可编辑图文。"),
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
    title: "创建作品",
    description:
      "保存创作想法与1–15页要求。附件仅暂存，生成大纲时才读取。返回作品编号及版本。",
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
    title: "从想法制作完整设计",
    description:
      "直接制作分层可编辑图文。未指定平台时不要预设小红书等平台。designPlan 中的标题、正文和其他面向读者的文字优先使用用户指定的作品语言；未指定时沿用创作请求的主要语言。Agent Loop优先传designPlan和artworkMode=agent：不启动内部文案或生图Agent；get_creation_task出现awaiting-assets时，当前Agent直接调用原生生图，再用provide_design_artwork交回实际文件。没有原生生图能力时用internal。只传内容与风格，不传画布JSON；程序排版文字图形，素材独立可编辑。立即返回taskId，完成后open_studio显示成品。先审大纲用create_work和generate_outline。不会上传或发布。",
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
    name:'provide_design_artwork',title:'交回原生生图素材',
    description:'当get_creation_task的progress.phase=awaiting-assets且assetRequest存在时，当前Agent调用自己的原生生图工具，按其prompt和参考图生成无文字素材拼版，然后将工具实际返回的本地文件路径传入本工具。Muty继续分切、可编辑排版及导出，无需再启动内部生图Agent。不要生成整页帖子替代分层设计。',
    inputSchema:{...work,requestId:id,imagePath:z.string().min(1).max(3000)},
    run:(args,call)=>call('provide_design_artwork',args),
  },
  simple(
    "get_creation_task",
    "查看创作进度",
    "返回真实阶段、完成页数、错误及workId；running时按pollAfterMs等待再查。completed后open_studio(workId)显示作品。",
    { ...task, waitSeconds: z.number().int().min(0).max(30).default(20) },
    "creation_task_status",
    (a) => a,
  ),
  simple(
    "retry_creation_task",
    "重试创作",
    "复用已有资料、大纲与已完成设计缓存，继续中断或失败任务；不会另建作品。",
    task,
    "creation_task_retry",
    (a) => a,
  ),
  simple(
    "cancel_creation_task",
    "停止创作",
    "停止整条自动创作流程及当前生成，保留已完成内容。",
    task,
    "creation_task_cancel",
    (a) => a,
  ),
  {
    name: "get_work",
    title: "读取作品与大纲",
    description:
      "返回作品版本、逐页文案和配图建议、真实任务进度及文案；不返回内部实现与画布图层数据。",
    inputSchema: work,
    run: async (a, call) => summarizeWork(await call("get", { id: a.workId })),
  },
  simple(
    "list_works",
    "列出我的作品",
    "返回本机作品列表。",
    {},
    "list",
    () => ({}),
  ),
  {
    name: "generate_outline",
    title: "生成图文大纲",
    description:
      "按已保存想法和附件生成可编辑大纲，立即返回并用get_work轮询job。不会提前生成画布。",
    inputSchema: versioned,
    async run(a, call) {
      let p = await call("get", { id: a.workId });
      if (p.revision !== a.revision)
        throw Error("作品已变化，请get_work取得最新版本");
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
    title: "保存逐页大纲",
    description:
      "保存逐页文案和独立配图建议。页面顺序就是数组顺序，可增删为1–15页。不会覆盖已有画布。",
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
      if (!p.outline) throw Error("请先生成大纲");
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
    title: "AI调整大纲",
    description:
      "按自然语言修改大纲内容、页数或配图建议。get_work轮询进度，原画布不受影响。",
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
  simple("list_design_layers","查看本页图层","读取指定画布页的元素标识、文字、当前样式及位置。页码从0开始。",
    { ...work, page:z.number().int().min(0).max(29) },"design_layers"),
  {
    name:"edit_design_layers", title:"局部修改已生成的设计",
    description:"同一作品中按元素修改文字、位置、颜色、卡片底板，支持多页批量编辑和撤销。先用list_design_layers查看元素。复用所有现有图片，不调用模型。",
    inputSchema:{ ...versioned, edits:editSchema },
    run:async (a,call)=>summarizeWork(await call("design_layer_edit",{id:a.workId,revision:a.revision,edits:a.edits})),
  },
  {
    name: "generate_design",
    title: "生成可编辑设计",
    description:
      "将当前大纲生成可编辑文字、图形和独立图片；复用完成页缓存。立即返回，get_work轮询job。",
    inputSchema: {...versioned, rebuild:z.boolean().optional().describe("仅用户明确要求整篇重建时启用，局部修改使用edit_design_layers")},
    run: async (a, call) =>
      summarizeWork(
        await call("outline_render", { id: a.workId, revision: a.revision, rebuild:a.rebuild }),
      ),
  },
  simple(
    "cancel_generation",
    "停止当前生成",
    "停止大纲或设计生成，保留已完成缓存。",
    { ...work, jobId: id },
    "cancel",
    (a) => ({ id: a.workId, jobId: a.jobId }),
  ),
  {
    name: "export_work",
    title: "导出作品到本机",
    description:
      "导出有序PNG、文案与可编辑项目快照，返回实际文件夹。不上传或发布。",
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
    "添加参考附件",
    "暂存用户指定文件或文件夹，仅保存文件并生成缩略图，不读取正文。返回附件ID，用create_work/create_design的attachments传入。",
    { paths: z.array(z.string().min(1)).min(1).max(100) },
    "attachment_stage",
    (a) => a,
  ),
  {
    name: "add_materials",
    title: "读取参考资料",
    description:
      "读取用户明确选用的本地附件或公开网页并追加作品；输入资料不会触发AI设计。",
    inputSchema: {
      ...versioned,
      paths: z.array(z.string()).max(100).optional(),
      urls: z.array(z.string().url()).max(10).optional(),
    },
    async run(a, call) {
      if (!a.paths?.length && !a.urls?.length) throw Error("请选择资料");
      let p = await call("get", { id: a.workId });
      if (p.revision !== a.revision) throw Error("作品版本已变化，请重新读取");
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
    "查找模板",
    "查询推荐、我的模板或收藏。可选搜索关键词、风格分类与模板页数。",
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
    "保存为我的模板",
    "把用户作品的当前页或整套保存为本机个人模板。",
    {
      ...versioned,
      name: z.string().min(1).max(100),
      scope: z.enum(["page", "deck"]).default("deck"),
      slideIndex: z.number().int().min(0).default(0),
    },
    "template_save",
  ),
];
