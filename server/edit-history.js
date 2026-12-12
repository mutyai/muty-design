const limit = 20;
export function rememberEdit(project, next, label = "edit_draft_history_label") {
  if (JSON.stringify(project.draft) === JSON.stringify(next)) return false;
  if (project.draft) {
    project.editorBaseline ||= structuredClone(project.draft);
    project.draftHistory ||= { undo: [], redo: [] };
    project.draftHistory.undo.push({ draft: structuredClone(project.draft), label, at: new Date().toISOString() });
    project.draftHistory.undo = project.draftHistory.undo.slice(-limit);
    project.draftHistory.redo = [];
  }
  project.draft = next;
  return true;
}
export function historyState(project) {
  return {
    canUndo: !!project.draftHistory?.undo.length,
    canRedo: !!project.draftHistory?.redo.length,
    undoLabel: project.draftHistory?.undo.at(-1)?.label || "",
    redoLabel: project.draftHistory?.redo.at(-1)?.label || "",
    canRestore: !!project.editorBaseline && JSON.stringify(project.editorBaseline) !== JSON.stringify(project.draft),
  };
}
export function historyTarget(project, action) {
  if (action === "restore_design") {
    if (!project.editorBaseline) throw new Error("already_at_original_draft");
    return structuredClone(project.editorBaseline);
  }
  const stack = action === "undo_edit" ? "undo" : "redo";
  const entry = project.draftHistory?.[stack].at(-1);
  if (!entry) throw new Error(stack === "undo" ? "nothing_to_undo" : "nothing_to_redo");
  return structuredClone(entry.draft);
}
export function applyHistory(project, action, next) {
  if (action === "restore_design") return rememberEdit(project, next, "restore_original_draft_history_label");
  const stack = action === "undo_edit" ? "undo" : "redo", other = stack === "undo" ? "redo" : "undo";
  const entry = project.draftHistory[stack].pop();
  project.draftHistory[other].push({ ...entry, draft: structuredClone(project.draft) });
  project.draftHistory[other] = project.draftHistory[other].slice(-limit);
  project.draft = next;
}
