const limit = 10;
export const historyLifetime = 7 * 24 * 60 * 60 * 1000;
const date = value => Date.parse(value);

// Missing legacy timestamps use the last known save, never the time of a read.
export function pruneHistory(project, now = Date.now()) {
  const fallback = project.updatedAt || project.createdAt || new Date(now).toISOString();
  const cutoff = now - historyLifetime;
  const expired = at => (date(at) || date(fallback) || now) <= cutoff;
  const history = project.draftHistory;
  if (history) {
    for (const key of ['undo','redo']) {
      history[key] = (history[key] || []).filter(entry => !expired(entry.at)).slice(-limit);
      for (const entry of history[key]) entry.at ||= fallback;
    }
    if (!history.undo.length && !history.redo.length) delete project.draftHistory;
  }
  for (const key of ['editorBaseline','outlineUndo']) {
    const stamp = key + 'At';
    if (project[key]) project[stamp] ||= fallback;
    if (expired(project[stamp])) delete project[key];
    if (!project[key]) delete project[stamp];
  }
}

export function rememberEdit(project, next, label = "edit_draft_history_label") {
  if (JSON.stringify(project.draft) === JSON.stringify(next)) return false;
  if (project.draft) {
    if (!project.editorBaseline) {
      project.editorBaseline = structuredClone(project.draft);
      project.editorBaselineAt = new Date().toISOString();
    }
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
  project.draftHistory[other].push({ ...entry, at: new Date().toISOString(), draft: structuredClone(project.draft) });
  project.draftHistory[other] = project.draftHistory[other].slice(-limit);
  project.draft = next;
}
