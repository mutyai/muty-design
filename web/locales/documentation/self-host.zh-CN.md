# 自托管与发布

[English](../../../docs/self-host.en.md) · **简体中文** · [Français](../../../docs/self-host.fr.md) · [Deutsch](../../../docs/self-host.de.md) · [Español](../../../docs/self-host.es.md) · [日本語](self-host.ja.md)

[返回 README](README.zh-CN.md)

从仓库克隆源码，用 Node.js 22.17 或以上执行 `npm ci`。如果只用本地工作台，直接运行 `npm run dev` 即可。部署云端工作区时，将 [配置样例](../../../.env.example) 复制成 `.env.local`，并将填写后的文件留在 Git 之外。

## 配置你自己的实例

在同一份私有配置里填写域名、支持邮箱和 Supabase 配置，再按部署方式选一组存储配置。Vercel 使用私有 Blob，Docker 使用私有 S3 兼容存储。部署到 Vercel 时，将相应变量录入你自己的项目。预览环境可使用独立的 Supabase、Blob 和 Stripe 测试资源。

| 功能 | 需要配置 |
| --- | --- |
| 登录和云作品 | Supabase 项目地址、publishable key 及服务端密钥。在新项目应用生成目录里的 `supabase/migrations/`，并设置登录提供商、站点 URL 和回调白名单 `https://YOUR_HOST/design/auth/callback`。 |
| 定时清理 | 启用清理任务时设置 `CRON_SECRET`，生产环境的 Vercel 部署会调度该任务。 |
| 付费会员 | 需要收费时，填写 Stripe 服务端密钥、两个订阅的 Price ID 和 Webhook 签名密钥。Webhook 使用 `/design/api/stripe-webhook`。 |
| 托管 AI | 需要提供站点自营 AI 时，填写服务端模型供应商密钥及文本、图片模型标识。 |
| 公共模板 | 准备有分发权的素材和公开索引，设置 `MUTY_TEMPLATE_LIBRARY_ENABLED=1`。可填可匿名读取的 HTTPS 索引 URL，或使用配置的 Supabase 模板桶。关闭公共模板库时，首页使用随源码提供的内置模板。 |
| 远程 Codex 插件 | 启用 Supabase OAuth 服务，把 `public.muty_remote_access_token` 配成 Custom Access Token Hook。授权资源地址与生成后的插件清单一致。 |
| Connector 下载 | 在对应系统上构建和签名安装包，生成校验清单。放入发布目录的 `connector-release/`，或明确指定可供构建读取的 `MUTY_CODEX_PACKAGE_DIR`。 |

Stripe 为可选模块。未配置时隐藏付费入口，登录、云端保存和用户自带的 AI 仍可用各自的配置运行。Stripe 的 Price ID 决定实际收费金额。只有希望在会员页提前展示价格时才需要加价格展示文案，留空时会提示以结账页为准。各功能的变量名称和填写要求见 [可选配置参考](../../../docs/configuration.md)。官网从指定的公开提交构建，生产配置存放在 Vercel。如有独立的内部运营代码，可保留在单独的私有仓库。

## 从 Git 提交准备发布

在源码仓库运行：

```sh
node --env-file=.env.local scripts/export-instance.mjs ../my-design-deploy HEAD
```

发布目录包含指定提交和生成后的公开配置。脚本只写入公开域名、联系邮箱、公开模板配置和必要的 OAuth 地址。私有配置和服务端密钥由运行环境提供。需要发布到另一域名时，从相同提交再生成一次。发布目录可以随部署丢弃。

将生成目录链接到你自己的 Vercel 项目，在 Vercel 设置构建和运行变量，再运行 `vercel deploy` 创建预览。验证首页、登录回调、Webhook 签名校验、MCP 发现与真实会话、Connector 下载和配对后，再安排生产切换。给已有官网迁移代码时，沿用现有生产项目和数据库版本。历史 MCP 与 Connector 地址分别通过 `MUTY_LEGACY_MCP_HOST` 和 `MUTY_CONNECTOR_ALIAS_HOST` 配置。

## 插件发布

在生成目录运行 `npm run release:remote` 可打包连接你自己的远程 MCP 的 Codex 插件。运行 `npm run release -- --source` 可生成供本机安装的本地插件源码包。原生 Connector 的签名和安装步骤见 [Connector 文档](../../../native/codex/README.md)。独立品牌发行时，为系统应用标识、本机配对目录和端口规划独立值，以便与官方版共存。

## 使用 Docker 部署云端工作台

准备 Docker Compose、一个私有 S3 兼容存储桶，以及一个托管或自建的 Supabase 实例。自建实例可以使用自己的 HTTPS 域名。登录和云端作品依赖 Supabase Auth、PostgREST 与数据库。远程 Codex 插件还需要启用 Supabase OAuth 服务和本项目的访问令牌钩子。

1. 照着 [配置样例](../../../.env.example) 在源码仓库填写 `.env.local`，配置站点域名、Supabase 和 S3。如果需要 PPTX 导入，按 [可选配置参考](../../../docs/configuration.md#cloud-features-and-operations) 生成独立的 `MUTY_PPTX_TICKET_SECRET`。应用所用的 S3 凭据需要列举存储桶以及读取、写入和删除对象的权限。存储桶应保持私有，并通过 CORS 允许站点来源的 **GET**、**HEAD**、**PUT** 请求和 `Content-Type` 请求头。浏览器和服务端都必须能访问 S3 API 地址。
2. 生成部署目录，将其中的迁移按顺序应用到 Supabase。在 Supabase 设置站点地址和登录回调。使用 Codex 时，启用 OAuth 服务，将授权确认页设为 `/design/oauth/consent`，并启用生成目录中的 Custom Access Token Hook。
3. 从生成目录启动 Docker，运行时读取源仓库中的那份私有配置。

```sh
node --env-file=.env.local scripts/export-instance.mjs ../my-docker-deploy HEAD
cd ../my-docker-deploy
export MUTY_ENV_FILE=/absolute/path/to/.env.local
docker compose --env-file "$MUTY_ENV_FILE" up -d --build
```

将 `MUTY_PUBLIC_HOST` 的 HTTPS 反向代理指向 `127.0.0.1:3000`。保留请求路径和查询参数，允许 32 MiB 请求体，响应超时至少设为 180 秒。可通过 `/healthz` 检查 HTTP 服务是否已启动。需要定时清理时，设置 `CRON_SECRET`，调度 GET 请求访问 `/api/cleanup`，并用 `Authorization: Bearer <CRON_SECRET>` 验证身份。

首次准备时需要下载分割模型。若启用公共模板库，部署环境也需要能访问公共目录。独立部署默认关闭 Vercel Analytics。
