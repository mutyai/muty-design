# Muty Design

**English** · [简体中文](docs/README.zh-CN.md) · [Français](docs/README.fr.md) · [Deutsch](docs/README.de.md) · [Español](docs/README.es.md) · [日本語](docs/README.ja.md)

Turn an idea, a few photos, or your own copy into an editable social post, visual guide, or slide deck. Let AI draft the outline and design the pages, pick a template, or start with a blank canvas. Edit text, images, and layouts layer by layer, then export images, PDF, or PowerPoint.

**[Try Muty Design in your browser →](https://www.mutyai.com/)**

## Create your first design

1. Open the website and describe what you want to make. Try “Create a three-page weekend guide with a cover and two illustrated pages.”
2. Review and edit the outline. Add your own photos or choose a reference template.
3. Generate the design, adjust it in the canvas editor, and export it when you're ready.

## Use Muty Design your way

| Where you work | How to get started |
| --- | --- |
| **Official website** | Open the browser workspace. Use Muty AI with an eligible membership, connect your own API key, or work directly in the editor. [Open the website](https://www.mutyai.com/) |
| **Codex cloud plugin** | Enable **Muty Design** in Codex if it appears in your plugin catalog. Sign in and approve the connection, then ask for a design in a chat. Choose **Edit** on the result card to open the workspace. Your cloud designs are also available on the website under the same account. |
| **Local Codex plugin for macOS** | Install the desktop plugin to keep your projects and personal templates on your Mac. Sign in to the Codex CLI for AI features. See the installation steps below. |
| **Website with your local AI** | Install **Muty Connector** for macOS or Windows. In **Settings → Model Providers → Local AI terminals**, detect an installed CLI such as Codex, Claude Code, or DeepSeek Harness. Availability depends on the AI tool you configure. [Open model settings](https://www.mutyai.com/?view=settings&tab=providers) |

If your Codex host supports adding HTTP MCP servers, you can also connect to the [official MCP endpoint](https://www.mutyai.com/design/api/mcp).

## Install the macOS desktop plugin

1. Install the Codex CLI. For AI generation, sign in to Codex.
2. With Node.js 22.17 or later, run the following commands from the repository root.

   ```sh
   npm ci
   npm run release -- --source
   ```

3. Extract the ZIP from `dist/` into a permanent folder and run `Install.command`. In a new Codex chat, enable the desktop plugin (`content-studio@muty-design`) and ask “Open Muty Design.”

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
