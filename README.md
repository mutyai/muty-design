# Muty Design

**English** · [简体中文](docs/README.zh-CN.md) · [Français](docs/README.fr.md) · [Deutsch](docs/README.de.md) · [Español](docs/README.es.md) · [日本語](docs/README.ja.md)

Turn an idea, a few photos, or your own copy into an editable social post, visual guide, or slide deck. Let AI draft the outline and design the pages, pick a template, or start with a blank canvas. Edit text, images, and layouts layer by layer, then export images, PDF, or PowerPoint.

**[Try Muty Design in your browser →](https://www.mutyai.com/)**

## Create your first design

1. Open the website and describe what you want to make. Try “Create a three-page weekend guide with a cover and two illustrated pages.”
2. Review and edit the outline. Add your own photos or choose a reference template.
3. Generate the design, adjust it in the canvas editor, and export it when you're ready.

## Use Muty Design on the website

1. **Muty AI membership.** Choose a paid plan with Muty AI if you have no local AI CLI or LLM API key.
2. **Your own LLM API key.** Add your provider and key in **Settings → Model Providers**.
3. **Your local AI CLI.** Install Muty Connector on macOS or Windows. In **Settings → Model Providers → Local AI terminals**, detect an installed CLI such as Codex, Claude Code, or DeepSeek Harness.

[Open model settings](https://www.mutyai.com/?view=settings&tab=providers)

## Install a Codex plugin from GitHub

### Cloud plugin

```sh
codex plugin marketplace add mutyai/muty-design
codex plugin add muty-design-cloud@muty-design
```

Start a new Codex chat, sign in to Muty Design, and approve the connection. Use **Edit** on a result card to open the canvas. Your cloud designs are also available on the website under the same account.

### Local plugin for macOS

With Node.js 22.17 or later, clone the source, install its dependencies, and register the local checkout.

```sh
git clone https://github.com/mutyai/muty-design.git
cd muty-design
npm ci
codex plugin marketplace add .
codex plugin add muty-design@muty-design
```

Sign in to the Codex CLI to use AI features. Start a new chat and ask “Open Muty Design.” Your designs and personal templates are saved on your Mac.

For a private repository, authenticate Git over HTTPS or use your authorized GitHub SSH key. The SSH equivalents are `codex plugin marketplace add git@github.com:mutyai/muty-design.git` and `git clone git@github.com:mutyai/muty-design.git`.

To install both plugins, follow the local checkout steps and then run `codex plugin add muty-design-cloud@muty-design`. Use one marketplace registration. If it already points to GitHub, run `codex plugin marketplace remove muty-design` before adding the local checkout.

See the [Codex plugin marketplace documentation](https://developers.openai.com/plugins/build/plugins#add-a-marketplace-from-the-cli).

If you installed the previous cloud plugin, install `muty-design-cloud@muty-design` after refreshing the marketplace. The previous local plugin entry can be removed with `codex plugin remove content-studio@muty-design`.

## Run locally or self-host

Use Node.js 22.17 or later. From the repository root, run `npm ci` and `npm run dev`, then open the local address printed in the terminal. The local workbench can start without an environment file.

To host your own cloud workspace, use Vercel or Docker with S3-compatible storage. Both options support managed or self-hosted Supabase. Start with [`.env.example`](.env.example) and follow the [self-hosting guide](docs/self-host.en.md).

## Repository layout

| Path | Purpose |
| --- | --- |
| `cloud/`, `api/` | Cloud workbench and API endpoints |
| `server/`, `web/` | Local workbench, MCP tools, and shared canvas editor |
| `plugins/muty-design/` | Codex cloud plugin |
| `native/codex/` | Muty Connector for macOS and Windows |
| `supabase/migrations/` | Database schema, permissions, and OAuth hook |

Run `npm test` to validate translations and run the test suite.
