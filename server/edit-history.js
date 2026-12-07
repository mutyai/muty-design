const limit = 20;
export function rememberEdit(project, next, label = "编辑稿件") {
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
    if (!project.editorBaseline) throw new Error("当前已经是初始稿件");
    return structuredClone(project.editorBaseline);
  }
  const stack = action === "undo_edit" ? "undo" : "redo";
  const entry = project.draftHistory?.[stack].at(-1);
  if (!entry) throw new Error(stack === "undo" ? "没有可以撤销的修改" : "没有可以重做的修改");
  return structuredClone(entry.draft);
}
export function applyHistory(project, action, next) {
  if (action === "restore_design") return rememberEdit(project, next, "恢复初始稿件");
  const stack = action === "undo_edit" ? "undo" : "redo", other = stack === "undo" ? "redo" : "undo";
  const entry = project.draftHistory[stack].pop();
  project.draftHistory[other].push({ ...entry, draft: structuredClone(project.draft) });
  project.draftHistory[other] = project.draftHistory[other].slice(-limit);
  project.draft = next;
}
