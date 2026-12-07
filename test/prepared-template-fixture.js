// Exercise the template fitting and asset-copying helpers independently of the
// AI restyle UI. Persist edits through the same edit action as the workbench.
export async function prepareFixtureTemplate(id, options, entry) {
  const {loadProject} = await import('../server/store.js');
  const {prepareTemplate} = await import('../server/template-library.js');
  return prepareTemplate(await loadProject(id), options, entry);
}

export async function savePreparedFixture(id, prepared) {
  const {loadProject, writeProject, checkRevision} = await import('../server/store.js');
  const {materializeTemplate} = await import('../server/template-library.js');
  const {action} = await import('../server/service.js');
  const project = await loadProject(id);
  checkRevision(project, prepared.revision);
  const draft = await materializeTemplate(project, prepared);
  if (Object.keys(prepared.templateAssetRefs).length) await writeProject(project);
  return action('edit', {id, revision:project.revision, draft});
}
