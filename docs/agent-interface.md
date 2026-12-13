# Conversational design interface

Chats use named MCP tools. The JSON Schema returned by `tools/list` describes their arguments. The embedded workbench uses a separate `studio_action` interface.

## Supported workflows

For a complete design, call `create_design`, poll `get_creation_task` with an optional wait of up to 30 seconds, then open the result with `open_studio(workId)`. Set `export=true` to produce local PNGs, copy, and an editable snapshot when generation finishes. The create call returns a task ID immediately. A task succeeds when its status is `completed`.

For outline review, call `create_work` → `generate_outline` → `get_work` → `update_outline` or `revise_outline` → `generate_design` → `get_work` → `open_studio` → `export_work`. Use the latest revision for writes. Reload the design after a revision conflict to preserve concurrent edits.

Use `stage_attachments` to stage files for reading when generation starts. `add_materials` processes the sources explicitly selected. Use `find_templates` to find templates and `save_my_template` to save one to the personal library. Generation supports 1–15 pages. Editing and export support up to 30 pages. The Xiaohongshu upload adapter has its own nine-image limit.

## Recovery and permissions

The local `creation-tasks` directory stores task stages and design IDs. Cancellation stops generation before a partial design is committed. Retrying keeps the design ID, sources, outline, and cached completed pages. The service marks unfinished tasks as `interrupted` on restart and waits for the user to retry.

Design links carry `work`, `task`, and `step` query parameters. Preserve them when stripping session credentials. The default `step=auto` shows progress and previews in the chat and opens the canvas in the workbench when ready. Use `step=outline` for explicit review. With no arguments, `open_studio` resumes the current or most recent design, or shows the design list if there is none. Use `newWork=true` for an explicitly new design.

The preview card receives project context through `ui/notifications/tool-input` and `ui/notifications/tool-result`, including older results that supply only a URL. Initialization and late results should preserve the active design. Missing or deleted designs should show a recoverable error. Use the deep link and step parameter to navigate.

The host authorizes write operations. Publishing requires the user to confirm in the destination service.

## Installation and tool discovery

The MCP working directory is the plugin root and the launcher is `scripts/launch.sh`. The installer verifies the MCP handshake and `tools/list` before registration. If named tools are missing, report the connection problem and refresh or re-enable the plugin.

For an end-to-end acceptance run, start a fresh Codex chat with the named tools enabled and shell and browser automation disabled. Scope any unattended test authorization to that session. Review the event log to confirm the workflow used the supported MCP tools.

## Conversation card and full workbench

The `progress-v3.html` conversation resource shows generation stages, per-page status, a carousel of completed pages, and an Edit entry point. `create_design`, `create_work`, `generate_outline`, `revise_outline`, `generate_design`, and `retry_creation_task` can return it. The card uses the read-only `studio_status` tool and continues checking the design revision after completion so edits in the workbench can refresh the preview.

`open_studio` returns the URL for the full workbench. Edit appears in the upper-right corner when the current preview is visible and all pages are ready. It loads the same design on demand and uses the host connection for reads and writes. Hosts with expanded views open the editor there. Other hosts edit inside the card. The `step` parameter controls the destination in the full workbench. The browser root also serves the full workbench.

## Releasing both Codex plugins

Run `npm run bump:plugins` once per patch release from the repository root. Commit the updated package, lockfile and all three plugin manifests together. Both MCP servers report the root package version. Run `npm run check:versions` to verify the release before packaging. Publish the cloud service and refresh the desktop installation from the same revision.
