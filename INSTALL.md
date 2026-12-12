# Install Muty Design on macOS

[Simplified Chinese installation guide](web/locales/documentation/INSTALL.zh-CN.md)

These instructions cover the local Codex plugin. The prebuilt package was verified on Apple Silicon.

1. Install Codex and make sure the Codex CLI is available. Sign in before using AI features.
2. Extract the archive to a stable folder such as `~/Applications/MutyDesign`.
3. Run `Install.command` from the extracted folder. The launcher uses an installed Node.js 22 or newer when available. The Apple Silicon package includes a fallback runtime. A source package downloads a verified runtime when needed and installs the locked dependencies.
4. The installer checks that the plugin starts and exposes its tools before registering it. Start a new Codex chat, enable Muty Design, and ask to open the workbench. On managed devices, local plugins may require administrator approval.
5. On first use, the workbench checks for the components needed to read documents, preview designs, or export. It reuses available tools and prepares an isolated environment when you approve the download. You can cancel or retry without losing your input.
6. Google Chrome is required for the Xiaohongshu upload workflow. The microphone and speech recognition prompts appear when you start dictation.
7. For diagnostics, run `/bin/sh scripts/launch.sh --script scripts/doctor.mjs` in the extracted folder. The check distinguishes optional components from installation failures.

Archives marked `darwin-arm64` are for Apple Silicon. On Intel Macs, use the source package and install its dependencies on the target machine. The Intel installation path has not been verified on a physical Intel Mac. Automatic setup uses the Node.js, GitHub, Python package, and Playwright download services and verifies the downloaded runtimes.

## Data, privacy, and backups

Each user works with their own files and Codex account. The default workspace is the existing Muty Design data folder under `~/Documents`. The [Simplified Chinese guide](web/locales/documentation/INSTALL.zh-CN.md) gives its historical name. Set `CONTENT_STUDIO_HOME` to use a different folder. The installation archive excludes projects, personal templates, browser sessions, and caches. Quit the workbench before copying the data folder to back it up or migrate it. Keep browser sessions and personal credentials private. AI features send relevant selected material to the configured provider.

Public templates use a read-only HTTPS index. Set `CONTENT_STUDIO_TEMPLATE_CATALOG` to use a self-hosted index. The built-in templates and any cached entries remain usable offline.

Document parsing uses Python 3.10 or later and the required parsing libraries. Scanned PDFs require Poppler (`pdftoppm`). Legacy DOC, PPT, and XLS files and OpenDocument conversion require LibreOffice. Text, modern Office files, and text-bearing PDFs can be read without those two optional tools.

## Dictation and publishing

The Apple Silicon package includes the voice helper. The first dictation request requires microphone and speech recognition permission, and offline Chinese recognition requires system support. Source installations need Xcode Command Line Tools to compile the helper. The bundled helper uses ad-hoc signing. On a managed device that blocks it, use keyboard input.

For Xiaohongshu uploads, sign in to Chrome and confirm publication yourself. For a first run with sample material, add a source, generate an outline, edit and export the design, then close and reopen it.

## Upgrade or uninstall

Extract upgrades to a new folder and rerun the installer. Stop the old workbench before starting the new version. Keep one active Muty Design installation to avoid duplicate services during upgrades.

Uninstall the plugin with `codex plugin remove muty-design-local@muty-design`. Check `codex plugin remove --help` for your installed CLI. Uninstalling keeps local projects.

[Codex plugin documentation](https://developers.openai.com/plugins/build/plugins)

## Check the tool connection

A new chat should offer named tools such as `create_design` and `get_creation_task`. Run `/bin/sh scripts/launch.sh --script scripts/check-plugin.mjs` to check the handshake and tool list. If tools are missing, refresh the connection or start a new chat. Scope any unattended acceptance-test authorization to that test session. For regular use, follow the host's approval prompts.

## Develop and verify from source

Run `npm run dev` from the repository root and open the complete local URL printed in the terminal. The dev server uses an available port and reads the existing workspace data. Keep its session URL private.

In a second terminal, run `npm run dev:check` from the same directory to verify that the workbench serves the source checkout. Refresh the dev page after frontend changes. After backend changes, restart `npm run dev` and use the newly printed URL. Install or update the plugin separately when you want the installed copy to use the new source.
