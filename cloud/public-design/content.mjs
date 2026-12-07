export const locales = {
  en: {
    overview: 'Overview', social: 'Social posts', canvas: 'Canvas editor',
    open: 'Open design workspace', templates: 'Browse templates', plans: 'Membership plans',
    details: 'What you can make', workflow: 'How it works', support: 'Support', privacy: 'Privacy',
    visualAlt: 'Three editable pages from a Muty Design pottery workshop carousel template',
    nav: 'Product navigation', related: 'Explore Muty Design',
    channelHeading: 'Design formats for 12 social channels',
    channelLead: 'Choose a canvas preset for your channel, then export images or a PDF to upload. These are starting formats available in Muty Design.',
  },
  'zh-CN': {
    overview: '产品介绍', social: '营销帖子', canvas: '画布编辑器',
    open: '打开设计工作台', templates: '浏览模板', plans: '会员方案',
    details: '可以做什么', workflow: '使用方法', support: '帮助', privacy: '隐私',
    visualAlt: 'Muty Design 中可编辑的三页陶艺工作坊图文模板',
    nav: '产品导航', related: '探索 Muty Design',
    channelHeading: '适配 12 个社交媒体渠道的画布预设',
    channelLead: '先按平台选择画布预设，再导出图片或 PDF 用于发布。下面是 Muty Design 中可选的尺寸示例。',
  },
};

export function publicPath(page, locale) {
  const prefix = locale === 'zh-CN' ? '/zh' : '';
  if (page === 'overview') return prefix || '/about';
  return prefix + (page === 'social' ? '/social-media-post-maker' : '/canvas-editor');
}

export const socialChannels = [
  {name:'Instagram', ratios:'4:5 · 1:1 · 9:16', en:'Portrait posts, square carousels, Stories and Reels covers.', zh:'竖版帖子、方形轮播、快拍配图和 Reels 封面。'},
  {name:'LinkedIn', ratios:'4:5 · 1:1 · 16:9', en:'Multi-page PDF posts and square or wide feed graphics.', zh:'多页 PDF 帖子，以及方形或横版信息流配图。'},
  {name:'TikTok', ratios:'9:16 · 1:1', en:'Full-screen photo posts, video covers, and square graphics.', zh:'全屏图文、视频封面和方形图文。'},
  {name:'YouTube', ratios:'16:9 · 9:16 · 1:1', en:'Video thumbnails, Shorts covers, and square Community graphics.', zh:'视频缩略图、Shorts 封面和社区方形配图。'},
  {name:'Facebook', ratios:'4:5 · 1:1 · 16:9 · 9:16', en:'Portrait, square, and wide feed graphics, plus Stories.', zh:'竖版、方形、横版帖子和快拍配图。'},
  {name:'Pinterest', ratios:'2:3 · 1:1 · 9:16', en:'Portrait image Pins, square Pins, and full-screen inspiration graphics.', zh:'竖版图片 Pin、方形 Pin 和全屏灵感图。'},
  {name:'X', ratios:'16:9 · 1:1 · 4:5', en:'Wide, square, or portrait images for posts.', zh:'帖子用横版、方形或竖版配图。'},
  {name:'WhatsApp', ratios:'9:16 · 1:1', en:'Status graphics and square images for chats.', zh:'状态配图和聊天方形配图。'},
  {name:'Xiaohongshu (RED)', zhName:'小红书', ratios:'3:4 · 1:1 · 2:3', en:'Photo notes, covers, and tall graphics.', zh:'图文笔记、封面和竖版长图。'},
  {name:'Douyin', zhName:'抖音', ratios:'9:16 · 3:4', en:'Vertical photo posts, covers, and product graphics.', zh:'竖版图文、图文封面和商品图文。'},
  {name:'WeChat', zhName:'微信', ratios:'2.35:1 · 1:1 · 4:3', en:'Official Account covers, Moments graphics, and article illustrations.', zh:'公众号封面、朋友圈配图和正文插图。'},
  {name:'Bilibili', zhName:'哔哩哔哩（B站）', ratios:'4:3 · 16:9 · 1:1', en:'Video covers, widescreen title cards, and square feed graphics.', zh:'视频封面、宽屏片头图和动态配图。'},
];

export const pages = {
  overview: {
    en: {
      title: 'Muty Design by Muty AI | AI Design for Posts & Slides',
      heading: 'AI design for posts, carousels, and presentations',
      lead: 'Muty Design is Muty AI’s browser-based design workspace. Turn an idea into copy, illustrations, and editable pages for social media, marketing campaigns, and presentations.',
      features: [
        ['AI-assisted design', 'Draft an outline from a brief, review the copy and illustration ideas, and generate an editable design. Adjust text, images, and layout on the canvas.'],
        ['Design with or without AI', 'Start with a blank canvas or an editable template for manual design. Connect a local AI terminal, use your own API key, or choose Muty AI on a paid plan.'],
        ['Create for multiple channels', 'Prepare Instagram carousels, LinkedIn PDF posts, TikTok photo posts, YouTube thumbnails, and more. Export images, multi-page PDFs, or PowerPoint files on supported canvas sizes.'],
      ],
      steps: [
        ['Choose a starting point', 'Write a brief, open a template, or start with a blank canvas.'],
        ['Make the design yours', 'Review the outline when using AI, then edit the pages on the canvas.'],
        ['Export for your channel', 'Choose the format that fits your publishing or presentation workflow.'],
      ],
    },
    'zh-CN': {
      title: 'Muty Design 在线 AI 设计工具｜营销图文、轮播与演示文稿',
      heading: '从创作想法到可编辑设计',
      lead: 'Muty Design 是 Muty AI 的在线设计工作台。输入一个主题，就能生成图文大纲、配图和可编辑的画布，用来制作营销帖子、社交媒体轮播和演示文稿。',
      features: [
        ['用 AI 做图文设计', '把创作想法变成逐页大纲，先调整标题、文案和配图建议，再生成画布。文字、图片和布局都能继续编辑。'],
        ['也可以直接手动设计', '打开空白画布或套用模板即可开始。需要 AI 时，可以连接本机 AI 终端、使用自己的 API Key，或在付费方案中使用 Muty AI。'],
        ['适配多个发布渠道', '制作 Instagram 轮播图、LinkedIn 多页帖子、TikTok 图文和 YouTube 缩略图，也可按国内平台预设制作。导出图片、多页 PDF，或在支持的画布尺寸下导出 PowerPoint。'],
      ],
      steps: [
        ['选择创作起点', '输入主题做 AI 设计，或从空白画布、现有模板开始。'],
        ['编辑每一页', '使用 AI 时可以先调整大纲，再在画布中修改文字、图片和版式。'],
        ['导出并发布', '根据渠道比例与文件要求，导出图片、PDF 或 PowerPoint。'],
      ],
    },
  },
  social: {
    en: {
      title: 'AI Social Media Post & Carousel Maker | Muty Design',
      description: 'Create social media graphics for Instagram, LinkedIn, TikTok, YouTube, and more. Make editable carousels, covers, and marketing posts with Muty Design.',
      heading: 'Create marketing posts and social media carousels',
      lead: 'Plan campaign copy, create illustrations, and edit every page. Make Instagram carousels, LinkedIn PDF posts, TikTok photo posts, and YouTube thumbnails from the same workspace.',
      features: [
        ['Product launches and offers', 'Give the cover a clear promise, use the following pages for benefits or examples, and end with a call to action. Update the offer or headline on the editable canvas.'],
        ['How-to and educational carousels', 'Break an idea into steps, review the copy and illustration suggestions for each slide, and change page order before export.'],
        ['Adapt one campaign to several formats', 'Reuse campaign copy and artwork across portrait posts, Stories, and wide thumbnails. Review each new layout before exporting images or a multi-page PDF.'],
      ],
      steps: [
        ['Describe the campaign', 'Include the audience, product or topic, intended channel, and the action readers should take.'],
        ['Edit the story page by page', 'Review the sequence, refine the cover and supporting pages, and add your own imagery or use AI illustrations.'],
        ['Check the format and export', 'Preview the page order and export in a format your publishing channel accepts.'],
      ],
    },
    'zh-CN': {
      title: 'AI 营销帖子制作工具｜社媒轮播、封面与多平台配图 - Muty Design',
      description: '用 Muty Design 制作营销帖子、社媒轮播、视频封面与配图，支持 Instagram、LinkedIn、TikTok、YouTube 等 12 个渠道的画布预设。',
      heading: '制作营销帖子和社媒轮播图',
      lead: '在同一个工作台里生成文案和配图，逐页调整版式。可以制作 Instagram 轮播图、LinkedIn 多页 PDF 帖子、TikTok 图文和 YouTube 缩略图，也有国内平台的尺寸预设。',
      features: [
        ['上新与活动宣传', '封面突出产品卖点或活动主题，内页解释亮点、时间或参与方式，最后加上行动引导。改档期或优惠时可以直接改原稿。'],
        ['教程与内容种草', '把一个主题拆成连续图文卡片，调整每页文案、配图和顺序。适合攻略、知识分享、产品用法和选购清单。'],
        ['一份活动内容，适配多种版式', '复用同一套文案和配图，做成竖版帖子、全屏快拍或横版缩略图。检查各版布局后，导出图片或多页 PDF。'],
      ],
      steps: [
        ['写清楚创作需求', '说明目标读者、要推广的内容、发布渠道，以及希望读者做什么。'],
        ['逐页修改图文', '调整封面的钩子和内页顺序，上传品牌素材或用 AI 生成配图。'],
        ['预览并导出', '检查图片比例和阅读顺序，导出图文图片或多页 PDF 后发布。'],
      ],
    },
  },
  canvas: {
    en: {
      title: 'Online Marketing Canvas Editor & Resize Tool | Muty Design',
      heading: 'Edit and resize your marketing canvas',
      lead: 'Build multi-page designs in an online canvas editor. Refine text and image layers, adapt a design to different channel sizes, and export it as images, PDF, or PowerPoint.',
      features: [
        ['Edit individual elements', 'Change headlines, fonts, photos, and shapes on each page. Use alignment and layer controls, crop or replace images, and rearrange pages from the thumbnail strip.'],
        ['Adapt a layout to a new aspect ratio', 'Use square (1:1), portrait (3:4 or 4:5), vertical (9:16), or wide (16:9) formats. After resizing, adjust the layout by hand or use AI to reflow the current page or whole design.'],
        ['Export the format you need', 'Download images for social posts or a multi-page PDF for sharing. Export to PowerPoint when all pages use the same supported ratio. Some PowerPoint layers are exported as images.'],
      ],
      steps: [
        ['Open a design', 'Start from a template, a blank canvas, or a design generated from an outline.'],
        ['Choose your channel size', 'Set the canvas aspect ratio and inspect placements and margins page by page.'],
        ['Check your export', 'Confirm the page order and choose an image, PDF, or PowerPoint export.'],
      ],
    },
    'zh-CN': {
      title: '在线营销画布编辑器｜尺寸调整与 PDF、PPT 导出 - Muty Design',
      heading: '在线编辑营销画布，适配不同渠道',
      lead: '在一份多页设计里修改文字、图片与图层，按平台调整比例，再导出为图片、PDF 或 PowerPoint。适合营销图文、活动物料和演示文稿。',
      features: [
        ['逐个调整画布元素', '修改标题、字体、图片和形状，用对齐与图层工具整理页面。可以裁剪或替换图片，也能通过缩略图调整页面顺序。'],
        ['把同一份设计适配多个尺寸', '选择 1:1、3:4、4:5、9:16 或 16:9。切换比例后，可手动调整，也可用 AI 按新比例重新排版当前页或整篇作品。'],
        ['导出图片、PDF 或 PPT', '把社媒图文导出成图片，或把多页内容合成 PDF。所有页面使用同一个受支持的比例时，可导出 PowerPoint，部分图层会以图片保留。'],
      ],
      steps: [
        ['打开一份设计', '可以从空白画布、可编辑模板或 AI 生成的图文开始。'],
        ['选择渠道比例', '设置画布尺寸，逐页检查文字、图片和留白在新比例下的效果。'],
        ['确认格式并导出', '检查页面顺序，按发布或演示需求导出图片、PDF 或 PPT。'],
      ],
    },
  },
};
