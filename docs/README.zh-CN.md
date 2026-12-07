# Muty Design

[English](../README.md) · **简体中文** · [Français](README.fr.md) · [Deutsch](README.de.md) · [Español](README.es.md) · [日本語](README.ja.md)

把一个想法、几张照片或一段现成文案，做成可编辑的社媒图文、视觉指南或演示文稿。可以让 AI 写大纲、做排版，也可以选用模板或从空白画布开始。文字、图片和版式都能按图层编辑，完成后可导出图片、PDF 或 PowerPoint。

**[打开 Muty Design 官网，开始创作 →](https://www.mutyai.com/)**

## 做出第一份作品

1. 打开官网，描述你想做的内容。比如「做一份三页的周末旅行指南，一页封面，两页配图攻略」。
2. 查看并修改图文大纲，按需加入自己的照片或选一个参考模板。
3. 生成设计，在画布上调整文字、图片和版式，然后导出。

## 官网有三种 AI 使用方式

1. 使用 Muty AI 付费会员方案，适合没有本机 AI 终端或 LLM API Key 的用户。
2. 在设置的「模型供应商」里填写自己的 LLM API Key。
3. 安装 macOS 或 Windows 版 Muty Connector，在「设置 → 模型供应商 → 本地 AI 终端」检测已安装的 Codex、Claude Code 或 DeepSeek Harness 等命令行工具。

[Model settings](https://www.mutyai.com/?view=settings&tab=providers)

## 从 GitHub 源码安装 Codex 插件

### 云端插件

```sh
codex plugin marketplace add mutyai/muty-design
codex plugin add muty-design-cloud@muty-design
```

新建 Codex 对话，登录 Muty Design 并批准连接。官网也可以打开同一账号下的云端作品。

### macOS 客户端插件

使用 Node.js 22.17 或以上版本，克隆源码并安装依赖。使用 AI 功能前先登录 Codex CLI。作品和个人模板保存在 Mac 上。

```sh
git clone https://github.com/mutyai/muty-design.git
cd muty-design
npm ci
codex plugin marketplace add .
codex plugin add muty-design@muty-design
```

仓库为私有时，先配置 GitHub HTTPS 认证，或使用已有权限的 SSH 密钥。SSH 方式分别用 `codex plugin marketplace add git@github.com:mutyai/muty-design.git` 和 `git clone git@github.com:mutyai/muty-design.git`。

同时安装两种插件时，走上面的本地源码步骤，再运行 `codex plugin add muty-design-cloud@muty-design`。两个插件共用一个市场。如果此前已添加 GitHub 市场，先运行 `codex plugin marketplace remove muty-design`，再添加本地源码目录。

如果之前安装过云端插件，刷新市场后改装 `muty-design-cloud@muty-design`。旧版客户端插件条目可通过 `codex plugin remove content-studio@muty-design` 卸载，作品仍保存在本机。

## 本机运行或自行部署

在仓库根目录运行 `npm ci` 和 `npm run dev`，打开终端显示的本机地址。本地工作台无需准备环境变量文件即可启动。

如果想部署自己的云端工作区，可以选择 Vercel，或用 Docker 搭配 S3 兼容存储。两种方式都支持托管或自建的 Supabase。请从 [配置样例](../.env.example) 和 [自托管指南](self-host.md) 开始。
