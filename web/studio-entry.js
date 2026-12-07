// Canonical destination used by both browser and MCP opening requests.
export function studioDestination(project, {step='auto',task}={}) {
  const active=project?.job?.status==='running'||task?.status==='running';
  if(step==='outline'&&project?.outline) return {view:'project',step:'outline'};
  if(active) return {view:'progress',step:'outline'};
  if(step==='idea') return {view:'project',step:'idea'};
  if(step==='auto'&&project?.outline&&project.job?.type==='outline-render'&&project.job.execution==='browser'&&
    ['failed','cancelled'].includes(project.job.status)&&project.job.progress?.completedPages>0)return {view:'project',step:'outline'};
  if(project?.draft?.slides?.length) return {view:'project',step:step==='export'?'export':'canvas'};
  if(project?.outline) return {view:'project',step:'outline'};
  if(['failed','cancelled'].includes(project?.job?.status)) return {view:'project',step:'idea'};
  // A known project must not be replaced with an empty new-idea composer.
  return {view:'progress',step:'outline'};
}
