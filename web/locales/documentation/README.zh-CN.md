# Muty Design

[English](../../../README.md) · **简体中文** · [Français](../../../docs/README.fr.md) · [Deutsch](../../../docs/README.de.md) · [Español](../../../docs/README.es.md) · [日本語](README.ja.md)

[![MIT](https://img.shields.io/badge/license-MIT-24292f)](../../../LICENSE) [![Release](https://img.shields.io/github/v/release/mutyai/muty-design?color=e92c56)](https://github.com/mutyai/muty-design/releases/latest)

把一个想法、几张照片或一段现成文案，做成可编辑的社媒图文、视觉指南或演示文稿。可以让 AI 写大纲、做排版，也可以选用模板或从空白画布开始。文字、图片和版式都能按图层编辑，完成后可导出图片、PDF 或 PowerPoint。

**[打开 Muty Design 官网，开始创作 →](https://www.mutyai.com/)** · [Codex 插件安装指南](https://www.mutyai.com/codex/zh-CN)

[![双击修改海报标题，其他图层保持不变](../../../docs/editor.gif)](https://www.mutyai.com/)

以下是三种独立的使用方式，按需要任选一种。

[官网](#website) · [Codex 插件](#codex-plugins) · [自行部署](#self-host)

<a name="website"></a>

## 1. 使用官网

### 三种链接 AI 的方式

| 官网 AI 方案 | 适合谁、怎么用 |
| --- | --- |
| 注册**Muty AI 付费会员** | 使用 Muty AI 付费会员方案，适合没有本机 AI 终端或 LLM API Key 的用户。 [升级会员](https://www.mutyai.com/?view=membership) |
| 用户自有 LLM API Key | 在设置的「模型供应商」里填写自己的 LLM API Key。 |
| 链接**使用本机 AI 终端** | 安装 macOS 或 Windows 版 Muty Connector，在「设置 → 模型供应商 → 本地 AI 终端」检测已安装的 Codex、Claude Code 或 DeepSeek Harness 等命令行工具。 [下载 Muty Connector](https://www.mutyai.com/?view=settings&tab=providers) |

### 做出第一份作品

1. 打开官网，描述你想做的内容。比如「做一份三页的周末旅行指南，一页封面，两页配图攻略」。
2. 查看并修改图文大纲，按需加入自己的照片或选一个参考模板。
3. 生成设计，在画布上调整文字、图片和版式，然后导出。

<a name="codex-plugins"></a>

## 2. 使用 Codex 插件

先克隆 GitHub 源码并将仓库目录添加到 Codex。接着在同一目录运行你需要的插件安装命令。

```sh
git clone https://github.com/mutyai/muty-design.git
cd muty-design
codex plugin marketplace add .
```

### 云端插件

```sh
codex plugin add muty-design@muty-design
```

新建 Codex 对话，登录 Muty Design 并批准连接。官网也可以打开同一账号下的云端作品。

如果 Codex 提示尚未登录，请在当前使用的 Codex 应用内打开 Muty Design 并重新连接。终端可能使用另一套凭据存储。插件会自动注册 `muty_design`，无需手动添加同名 MCP 服务。重新连接不会改动本地作品。

### macOS 客户端插件

使用 Node.js 22.24.0 或以上版本安装客户端依赖。使用 AI 功能前先登录 Codex CLI。作品和个人模板保存在 Mac 上。

```sh
npm ci
codex plugin add muty-design-local@muty-design
```

<a name="self-host"></a>

## 3. 自行部署 Muty Design 的 Web 和后端服务

如果想部署自己的云端工作区，可以选择 Vercel，或用 Docker 搭配 S3 兼容存储。两种方式都支持托管或自建的 Supabase。请从 [配置样例](../../../.env.example) 和 [自托管指南](self-host.zh-CN.md) 开始。

### 在本机运行开发工作台

在仓库根目录运行 `npm ci` 和 `npm run dev`，打开终端显示的本机地址。本地工作台无需准备环境变量文件即可启动。

[MIT 许可证](../../../LICENSE) · [许可与素材说明](NOTICE.zh-CN.md)
