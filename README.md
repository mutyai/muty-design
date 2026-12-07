# Muty Design

**English** · [简体中文](docs/README.zh-CN.md) · [Français](docs/README.fr.md) · [Deutsch](docs/README.de.md) · [Español](docs/README.es.md) · [日本語](docs/README.ja.md)

[Website](#website) · [Codex plugins](#codex-plugins) · [Self-host](#self-host)

Turn an idea, a few photos, or your own copy into an editable social post, visual guide, or slide deck. Let AI draft the outline and design the pages, pick a template, or start with a blank canvas. Edit text, images, and layouts layer by layer, then export images, PDF, or PowerPoint.

**[Try Muty Design in your browser →](https://www.mutyai.com/)**

Choose any of these three independent ways to use Muty Design.

<a name="website"></a>

## 1. Official website

### Three ways to connect AI

| AI option | How to get started |
| --- | --- |
| Sign up for a **Muty AI paid plan** | Choose a paid plan with Muty AI if you have no local AI CLI or LLM API key. [Upgrade membership](https://www.mutyai.com/?view=membership) |
| Your own LLM API key | Add your provider and key in **Settings → Model Providers**. |
| Connect a **local AI terminal** | Install Muty Connector on macOS or Windows. In **Settings → Model Providers → Local AI terminals**, detect an installed CLI such as Codex, Claude Code, or DeepSeek Harness. [Download Muty Connector](https://www.mutyai.com/?view=settings&tab=providers) |

[Open model settings](https://www.mutyai.com/?view=settings&tab=providers)

### Create your first design

1. Open the website and describe what you want to make. Try “Create a three-page weekend guide with a cover and two illustrated pages.”
2. Review and edit the outline. Add your own photos or choose a reference template.
3. Generate the design, adjust it in the canvas editor, and export it when you're ready.

<a name="codex-plugins"></a>

## 2. Codex plugins

Clone the GitHub repository and register it as a local marketplace. Then install the plugin you want from the same directory.

```sh
git clone https://github.com/mutyai/muty-design.git
cd muty-design
codex plugin marketplace add .
```

### Cloud plugin

```sh
codex plugin add muty-design@muty-design
```

Start a new Codex chat, sign in to Muty Design, and approve the connection. Use **Edit** on a result card to open the canvas. Your cloud designs are also available on the website under the same account.

### Local plugin for macOS

Use Node.js 22.17 or later to install the local plugin’s dependencies.

```sh
npm ci
codex plugin add muty-design-local@muty-design
```

Sign in to the Codex CLI to use AI features. Start a new chat and ask “Open Muty Design.” Your designs and personal templates are saved on your Mac.

See the [Codex plugin marketplace documentation](https://developers.openai.com/plugins/build/plugins#add-a-marketplace-from-the-cli).

<a name="self-host"></a>

## 3. Self-host Muty Design

To host your own cloud workspace, use Vercel or Docker with S3-compatible storage. Both options support managed or self-hosted Supabase. Start with [`.env.example`](.env.example) and follow the [self-hosting guide](docs/self-host.en.md).

### Run the workbench locally for development

Use Node.js 22.17 or later. From the repository root, run `npm ci` and `npm run dev`, then open the local address printed in the terminal. The local workbench can start without an environment file.

## Repository layout

| Path | Purpose |
| --- | --- |
| `cloud/`, `api/` | Cloud workbench and API endpoints |
| `server/`, `web/` | Local workbench, MCP tools, and shared canvas editor |
| `plugins/muty-design/` | Codex cloud plugin |
| `native/codex/` | Muty Connector for macOS and Windows |
| `supabase/migrations/` | Database schema, permissions, and OAuth hook |

Run `npm test` to validate translations and run the test suite.
