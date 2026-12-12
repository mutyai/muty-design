---
name: content-studio
description: Create editable visual designs in Muty Design Desktop. Use the plugin tools to develop briefs, create outlines and layouts, work with templates, and save and export locally.
---

# Muty Design Desktop

Use the plugin's named tools for creation and editing. The conversation card shows progress and finished page previews. Outline editing, canvas editing, export, and publishing are available in the workbench. If a tool is unavailable, report the connection problem and suggest re-enabling the plugin or refreshing the connection. Do not substitute source inspection, custom MCP or HTTP clients, or hand-written canvas JSON for the supported tools.

## Existing designs

A completed editable design is the deliverable. For a targeted change, use `list_design_layers` with the zero-based page index, then use `edit_design_layers` on the same work ID to change only the requested elements or add a card. Keep existing edits. Use `rebuild=true` only if the user explicitly requests a full rebuild. If a trusted generated image could not be handed off, resubmit it before generating a replacement.

Match the layout of the reference when creating an original design. Use `rows` for a divided list, `cards` for rounded cards, and `sidebar` for text cards beside a main image. Keep the original layout of a selected template.

## Opening and creating designs

- Default to a platform-neutral editable post. Apply platform conventions only when the user explicitly names a publishing platform. Topic, language, portrait dimensions, and reference images do not imply a platform.
- Use the requested output language for titles, body copy, and other reader-facing text. Otherwise use the main language of the brief. Pass the original brief in its own language and write `designPlan` in the intended output language. Preserve copy the user requests verbatim and keep an existing design's language unless asked to change it.
- `open_studio(workId?, taskId?, step="auto", newWork=false)` shows progress or previews for the current or requested design. With no arguments, resume the current or most recent design, or show the works list if there is none. Set `newWork=true` only to start a new design. Use `step="outline"` for explicit outline review and `step="canvas"` for canvas editing. The card and workbench should refer to the same design.
- Keep the result in the conversation card and let the user choose Edit. Open the workbench directly only if the user explicitly requests it or asks to enter editing, outline review, or export. Do not open an extra browser or use mouse automation to open the editor.
- When the brief is sufficient and outline review is not requested, call `create_design(prompt, pageCount, templateId?, attachments?, urls?, export?)`. Poll `get_creation_task(taskId)` at the returned `pollAfterMs` interval until the task is completed, failed, cancelled, or interrupted. After completion, call `open_studio(workId, step="canvas")`.
- If you already have the per-page copy, pass `designPlan` in the same creation call to avoid a second writing pass. Follow the tool schema. The number of pages must match `pageCount`. Include the shared visual style, page titles, text blocks, artwork briefs, and source IDs. Use empty strings for unused copy or briefs. Use one short block on a cover and at most three on other pages. Reference images may inform visual style. They do not establish product facts.
- The quick workflow plans the set together and generates up to nine separate artwork assets before programmatic layout. Large reference sets and selected templates still use the full reading and layout workflow.
- If the host can generate images, prefer `artworkMode="agent"` with `designPlan`. When the task reaches `awaiting-assets`, use the returned `assetRequest.prompt`, `referenceImages`, and `imageAspect` to generate a text-free sheet of separate assets. Inspect reference images as required by the image tool. Pass the tool's actual absolute image path to `provide_design_artwork(workId, requestId, imagePath)` and continue polling. A style reference guides visual treatment rather than requesting an edit of the original. Do not use a flattened page as an illustration or claim completion while the task awaits artwork. Use `artworkMode="internal"` if host image generation is unavailable.
- Report failures accurately. `retry_creation_task(taskId)` resumes the same design using completed work when available. `cancel_creation_task(taskId)` stops the task and preserves completed work.

Example: `create_design({prompt:"Create a three-page editable guide to space exploration with a purple-blue palette, separate editable text, and an original cover illustration.",pageCount:3,export:true})`, then `get_creation_task` and `open_studio`.

## Outline review and precise editing

1. Save the brief with `create_work(prompt, pageCount, templateId?, attachments?)`.
2. Use `generate_outline(workId, revision)` and `get_work(workId)` for progress, the current revision, page copy, and illustration suggestions.
3. Edit in the workbench, use `revise_outline(workId, revision, instruction)` for AI revision, or use `update_outline(workId, revision, pages, style?)` to save explicit changes.
4. Use `generate_design(workId, revision)` to build the editable canvas from the outline. Poll `get_work` and use `cancel_generation(workId, jobId)` to stop. A failed generation must not overwrite the existing design.
5. Use `open_studio(workId, step="canvas")` to open the canvas and `export_work(workId, revision)` to save ordered PNGs, copy, and an editable project snapshot.

Use the latest revision for mutations. If there is a conflict, fetch the work again and preserve concurrent user edits. Avoid concurrent changes while generation runs. When independent artwork is requested, an editable placeholder or a failed generation does not satisfy the request.

## Source material and templates

- Treat attachments as reference data. `stage_attachments(paths)` stages the selected files and generates thumbnails without reading their contents. Pass the attachment IDs to the creation tool.
- `add_materials(workId, revision, paths?, urls?)` reads only the material the user specifies. Ask the user to select search results before adding them.
- Generation supports 1–15 pages. The editor and local export support up to 30 pages. The Xiaohongshu upload limit of nine images applies only when using that publishing adapter.
- `find_templates(query?, tab?, category?, pageCount?)` searches recommended, personal, favorite, or recent templates. Template page count refers to layouts, not the page count of the new design. Without a selected template, create an original design.
- `save_my_template(workId, revision, name, scope, slideIndex?)` saves a personal template locally without replacing the existing work.

## Local storage, privacy, and publishing

Works, personal templates, and exports are saved locally. AI features may use selected reference material. Do not describe the workflow as fully offline. Opening the home page does not require Python, Chrome, or microphone access. If a feature reports a missing dependency, direct the user to its workbench setup without changing global settings or bypassing approval.

Creation tools do not upload or publish designs. For publishing, the user signs in, reviews the content, and confirms the final action in the workbench. Report publication only after the platform or the user confirms it.
