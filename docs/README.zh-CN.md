# Muty Design

[English](../README.md) · **简体中文** · [Français](README.fr.md) · [Deutsch](README.de.md) · [Español](README.es.md) · [日本語](README.ja.md)

把一个想法、几张照片或一段现成文案，做成可编辑的社媒图文、视觉指南或演示文稿。可以让 AI 写大纲、做排版，也可以选用模板或从空白画布开始。文字、图片和版式都能按图层编辑，完成后可导出图片、PDF 或 PowerPoint。

**[打开 Muty Design 官网，开始创作 →](https://www.mutyai.com/)**

## 做出第一份作品

1. 打开官网，描述你想做的内容。比如「做一份三页的周末旅行指南，一页封面，两页配图攻略」。
2. 查看并修改图文大纲，按需加入自己的照片或选一个参考模板。
3. 生成设计，在画布上调整文字、图片和版式，然后导出。

## 选择适合你的使用方式

| 使用方式 | 如何开始 |
| --- | --- |
| **官方网站** | 在浏览器直接创作。可使用符合条件的会员方案调用 Muty AI，也可连接自己的 API Key 或直接编辑画布。 [打开官网](https://www.mutyai.com/) |
| **Codex 云端插件** | 在 Codex 插件目录中找到并启用 **Muty Design**，登录并批准连接。在对话里描述设计需求，从结果卡片点击 **编辑**。同一个账号登录官网也能找到这些云端作品。 |
| **macOS 本地 Codex 插件** | 把作品和个人模板保存在 Mac 上。AI 功能通过已登录的 Codex CLI 使用。安装方法见下文。 |
| **官网连接本机 AI** | 安装 macOS 或 Windows 版 **Muty Connector**，到 **设置 → 模型供应商 → 本地 AI 终端** 检测已安装的命令行工具，例如 Codex、Claude Code 或 DeepSeek Harness。可用能力取决于所选工具。 [打开模型设置](https://www.mutyai.com/?view=settings&tab=providers) |

如果 Codex 宿主支持添加 HTTP MCP 服务，也可以连接 [官方 MCP 地址](https://www.mutyai.com/design/api/mcp)。

## 安装 macOS 本地插件

1. 安装 Codex CLI。使用 AI 生成功能前，先登录 Codex。
2. 使用 Node.js 22.17 或以上版本，在仓库根目录运行以下命令。

   ```sh
   npm ci
   npm run release -- --source
   ```

3. 将 `dist/` 中的 ZIP 解压到固定目录，运行 `Install.command`。在新的 Codex 对话里启用 **Muty Design 桌面版**（`content-studio@muty-design`），然后输入「打开 Muty Design」。

## 本机运行或自行部署

在仓库根目录运行 `npm ci` 和 `npm run dev`，打开终端显示的本机地址。本地工作台无需准备环境变量文件即可启动。

如果想部署自己的云端工作区，可以选择 Vercel，或用 Docker 搭配 S3 兼容存储。两种方式都支持托管或自建的 Supabase。请从 [配置样例](../.env.example) 和 [自托管指南](self-host.md) 开始。
