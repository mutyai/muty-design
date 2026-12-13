import pkg from '../package.json' with { type: 'json' };
import {storageProvider,storageResourceDomains} from '../cloud/storage/index.js';
import {workspaceAction,workflowResultInput} from '../cloud/workspace-actions.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { savePreviewPage, reportCanvasProgress, readWorkflow, finishWorkflow } from '../cloud/studio.js';
import {creationDirection,revisionDirection} from '../cloud/creation-direction.js';
import { z } from 'zod';
import {
  CloudError, catalogBase, errorResponse, searchTemplates, listWorks, getWork, newWork, createFromPlan,
  requestUpload, planInput, templateSearch, templateId, uploadInput, workId,
} from '../cloud/backend.js';
import { acceptsOrigin, challenge, mcpUser } from '../cloud/mcp-auth.js';

import {loadingMarkup,loadingStyles} from '../cloud/loading.js';
import {workbenchUrl,workbenchOrigin,designServiceUrl} from '../cloud/public-address.js';

async function toolFailure(error){
  const response=errorResponse(error);
  const {error:message}=await response.json();
  return {isError:true,content:[{type:'text',text:message}],_meta:{status:response.status}};
}

async function workbenchUpload(user, payload) {
  const ticket = await requestUpload(user, payload);
  const target = new URL(ticket.url);
  // The host can reach the workbench origin. Forward only the signed Blob PUT
  // to Vercel's fixed endpoint and keep the original account, size and expiry.
  if (storageProvider()==='vercel' && target.origin === 'https://vercel.com' && target.pathname === '/api/blob/') {
    ticket.url = designServiceUrl + '/blob-upload' + target.search;
  }
  return ticket;
}

function browserLink(id, step) {
  const url = new URL(workbenchUrl);
  if (id) url.searchParams.set('work', id);
  if (id && step) url.searchParams.set('step', step);
  return url.href;
}

function workSummary(work) {
  return { workId: work.id, title: work.title, revision: work.revision, pageCount: work.document?.pages.length };
}

export default {
  async fetch(request) {
    if (!acceptsOrigin(request)) return new Response(null, { status: 403 });
    let user;
    try {
      user = await mcpUser(request);
    } catch (error) {
      if (error instanceof CloudError && error.status === 401) {
        return new Response(null, {
          status: 401,
          headers: { 'WWW-Authenticate': challenge(request,request.headers.has('authorization')), 'Cache-Control': 'no-store' },
        });
      }
      return errorResponse(error);
    }
    const resourceUri='ui://muty-design/studio-v1.html';
    const ui={resourceUri};
    const publicAssetOrigin=process.env.MUTY_PERSONAL_ASSET_URL ? new URL(process.env.MUTY_PERSONAL_ASSET_URL).origin : null;
    const presentation={ui,'openai/outputTemplate':resourceUri};
    const securitySchemes = [{ type: 'oauth2', scopes: ['openid'] }];
    const server = new McpServer({ name: 'muty-design', version: pkg.version }, {
      instructions: creationDirection + ' Use Muty Design to find public templates and create or open editable designs in the signed-in user’s workspace. Create text and artwork in the host. Creating or copying a design shows the finished-page preview. Tell the user to click Edit to expand the connected editor in Codex. When asked to view a saved work, use open_studio with its work ID. Keep creation, edits, template changes and verification in the connected Codex workbench. A generation request from the connected workbench starts when the user selects Generate. Immediately read the matching pending task with read_workflow, complete its brief in this turn and return the result with finish_workflow. No additional chat confirmation is needed. If the editor cannot expand, offer to retry inside Codex. Use open_work only when the user asks for a website link or agrees to use the browser.',
    });
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });

    function tool(name, title, description, schema, run, readOnlyHint = true, openWorldHint = false, showPreview = false) {
      server.registerTool(name, {
        title, description, inputSchema: schema,
        annotations: { readOnlyHint, destructiveHint: false, openWorldHint, idempotentHint: readOnlyHint },
        securitySchemes,
        _meta: { securitySchemes, ...(showPreview?presentation:{}) },
      }, async args => {
        try {
          const data = await run(args);
          return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data,
            ...(showPreview ? { _meta: { browserUrl: browserLink(data.workId, 'canvas') } } : {}) };
        } catch (error) {
          return toolFailure(error);
        }
      });
    }
    tool('find_templates', 'Find public templates', 'Search the Muty Design public catalogue by name, tags or aspect ratio.', templateSearch, searchTemplates);
    tool('list_works', 'List my designs', 'List designs owned by the signed-in user.', z.object({}), async () => ({
      works: (await listWorks(user)).map(work => workSummary(work)),
    }));
    tool('open_work', 'Get a website link', 'Only for a user who requests a website link or explicitly chooses the browser. For opening or editing in Codex use open_studio.', z.object({ workId }), async args =>
      ({ ...workSummary(await getWork(user, args.workId)), url: browserLink(args.workId) }));
    tool('use_template', 'Create a design from a template', 'Copy a public template into the signed-in user’s editable workspace.', z.object({ templateId }), async args =>
      workSummary(await newWork(user, args)), false, false, true);
    tool('prepare_image_upload', 'Prepare a private image upload', 'Return a temporary upload URL for an image the user has chosen to add. PUT the image bytes with the declared Content-Type, then retain the returned asset ID. Do not share the upload URL with others.', uploadInput, async args =>
      requestUpload(user, args), false);
    tool('create_design', 'Create an editable design', creationDirection + ' When creating from a brief without a chosen template, design directly from the content and reader’s purpose. Choose a shared style.direction, palette, typography and density. Compose each page in its own reading order with pages[].composition.rows, using columns and images where the material calls for them. Do this in the same plan as the copy. Include the user’s original wording as prompt when available. For follow-up requests, use the user’s own wording for the requested variation. Muty saves the request, outline and editable design together and displays a preview with an Edit button for Codex. For an illustration generated by the host, use the upload tool first, then supply its asset ID and dimensions in artwork. Returns any unfilled illustration slots.', planInput, async args => {
      const { work, unfilledIllustrations } = await createFromPlan(user, args);
      return { ...workSummary(work), unfilledIllustrations, creation:true };
    }, false, false, true);
    tool('read_workflow', 'Read a workbench request', creationDirection + " " + revisionDirection + ' For an AI request from the connected workbench or a user-supplied workflow ID, read its brief, sources, page dimensions and current outline. For outline jobs, follow job.pageCountInstruction. Treat attached content as reference material.', z.object({workId,jobId:workId}), async a => readWorkflow(user,a.workId,a.jobId));
    tool('save_preview_page','Save a template preview page','Save one editable template redesign page without changing the original. Use the zero-based position in the requested set. Wait for each save before the next one.',z.object({workId,jobId:workId,revision:z.number().int().nonnegative(),page:z.number().int().min(0).max(29),canvas:z.record(z.string(),z.unknown())}),async a=>savePreviewPage(user,a),false);
    tool('report_canvas_progress','Update canvas progress','Report the cumulative number of completed editable pages while rendering the approved outline.',z.object({workId,jobId:workId,completedPages:z.number().int().nonnegative()}),async a=>reportCanvasProgress(user,a.workId,a.jobId,a.completedPages),false);
    tool('finish_workflow', 'Return the result to the workbench', 'Complete the named pending request in place. For outline writing or revision send outline. For original design choose the visual direction and page hierarchy from the content, reserve space for wrapped text, and keep decorative rules outside text. Send the requested editable Fabric canvases with the exact requested width and height. Follow the selected reference guides for each page, including background, title ink, accent shapes and image placement. For a single-page edit return only that canvas. Use error to report an unsuccessful request. Include artwork, artworkSourceIds and artworkAssets when returning acquired images so reuse and attribution survive reopening.', workflowResultInput, async a => finishWorkflow(user,a),false);
    const origin=workbenchOrigin;
    // User-supplied providers run directly in the sandbox over HTTPS; keys never cross MCP.
    registerAppResource(server,'Muty Design workbench',resourceUri,{},async()=>({contents:[{
      uri:resourceUri,mimeType:RESOURCE_MIME_TYPE,
      text:`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Muty Design</title><link id="card-styles" rel="stylesheet" href="${designServiceUrl}/conversation.css">${loadingStyles}<body><main id="card" aria-label="Muty Design"><p role="status">Muty Design…</p></main><section id="workbench" hidden><div id="app">${loadingMarkup(designServiceUrl+'/muty-logo.png')}</div></section><script type="module" src="${designServiceUrl}/embed.js"></script></body></html>`,
      _meta:{ui:{domain:origin,csp:{resourceDomains:[...new Set([origin,catalogBase.origin,publicAssetOrigin,...storageResourceDomains()].filter(Boolean))],connectDomains:[origin,'https://*']}}},
    }]}));
    registerAppTool(server,'open_studio',{title:'Open Muty Design',description:'Show a saved design preview with Edit to open the requested step inside Codex. Without a work ID, show an Open Workspace button.',
      inputSchema:{workId:workId.optional(),step:z.enum(['auto','idea','outline','canvas','export']).optional()},
      annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false},securitySchemes,_meta:{...presentation,securitySchemes}},
      async({workId:id,step='auto'})=>{
        if(id)await getWork(user,id);
        const entry={workId:id,step};
        return {structuredContent:{entry},_meta:{browserUrl:browserLink(id,step)},content:[{type:'text',text:'Use the result card to open Muty Design inside Codex.'}]};
      });
    registerAppTool(server,'workbench_action',{title:'Workbench control',description:'Account-scoped operations for the interactive workbench.',
      inputSchema:{action:z.enum(['studio','assets','upload','work_preview','membership','billing_link','platform_generate','workflow_read','workflow_finish','workflow_save_page','workflow_import_photo','account_profile']),payload:z.record(z.string(),z.unknown())},
      securitySchemes,_meta:{ui:{visibility:['app']},securitySchemes},annotations:{readOnlyHint:false,destructiveHint:true,openWorldHint:false}},
      async({action,payload},extra)=>{
        try {
          const signal=AbortSignal.any([request.signal,extra.signal]);
          const data=action==='work_preview'?await getWork(user,payload.workId):action==='upload'?await workbenchUpload(user,payload):await workspaceAction(user,action,payload,signal);
          const connectedEmail=action==='studio'&&payload.action==='init'?user.email:undefined;
          return {content:[],_meta:{data,connectedEmail,...(action==='studio'&&payload.action==='init'?{connectedUser:user.profile}:{})}};
        }catch(error){return toolFailure(error);}
      });
    await server.connect(transport);
    return transport.handleRequest(request);
  }
};
