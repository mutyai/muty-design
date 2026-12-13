import pkg from '../package.json' with { type: 'json' };
import { agentTools } from "./agent-tools.js";
import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  registerAppResource,
  registerAppTool,
  RESOURCE_MIME_TYPE,
} from "@modelcontextprotocol/ext-apps/server";
import { z } from "zod";
import { dataRoot, pluginRoot, runtimeFile } from "./paths.js";

import { conversationHtml } from "./conversation.js";

let starting;
async function existingRuntime() {
  try {
    const runtime = JSON.parse(await fs.readFile(runtimeFile, "utf8"));
    const response = await fetch(`http://127.0.0.1:${runtime.port}/health`, {
      headers: { Authorization: `Bearer ${runtime.token}` },
      signal: AbortSignal.timeout(1000),
    });
    if (response.ok) {
      const health = await response.json();
      if (health.name === "content-studio")
        return { ...runtime, apiVersion: health.apiVersion, layerEdits: health.layerEdits };
    }
  } catch {}
  return null;
}

async function ensureServer() {
  const current = await existingRuntime();
  if (current) {
    if (current.apiVersion !== 3 || !current.layerEdits)
      throw Error("The workbench is out of date. Restart it and reconnect the plugin.");
    return current;
  }
  if (!starting) {
    starting = (async () => {
      await fs.mkdir(dataRoot, { recursive: true });
      const log = await fs.open(path.join(dataRoot, "server.log"), "a", 0o600);
      const child = spawn(
        process.execPath,
        [path.join(pluginRoot, "server/index.js")],
        { detached: true, stdio: ["ignore", log.fd, log.fd], env: process.env },
      );
      child.unref();
      await log.close();
      for (let attempt = 0; attempt < 300; attempt++) {
        await delay(200);
        const runtime = await existingRuntime();
        if (runtime) return runtime;
      }
      throw new Error(
        `The local service did not start. Check ${path.join(dataRoot, "server.log")}`,
      );
    })().finally(() => {
      starting = null;
    });
  }
  return starting;
}

const server = new McpServer({
  name: "content-studio",
  title: "Muty Design",
  version: pkg.version,
});
// Running desktop sessions can outlive their versioned installation directory.
const cardHtml=await conversationHtml();
const resourceUri = "ui://content-studio/progress-v3.html";
registerAppResource(server, "content-studio-ui", resourceUri, {}, async () => {
  return {
    contents: [
      {
        uri: resourceUri,
        mimeType: RESOURCE_MIME_TYPE,
        text: cardHtml,
      },
    ],
  };
});
// Older hosts may still request the previous resource URI; keep it lightweight too.
for(const alias of ['progress-v2','workbench']){
  const uri='ui://content-studio/'+alias+'.html';
  registerAppResource(server,'content-studio-'+alias,uri,{},async()=>({contents:[{uri,mimeType:RESOURCE_MIME_TYPE,text:cardHtml}]}));
}

registerAppTool(
  server,
  "open_studio",
  {
    title: "Open Muty Design",
    description:
      "Show generation progress or a finished design preview in the conversation. Choose Edit to open the workbench at the requested step. Open the returned URL only if the user explicitly asks to enter the editor or workbench. Omit arguments to resume the current or most recent design. Set newWork=true only for an explicit request to start a new design.",
    inputSchema: {
      workId: z.string().uuid().optional(),
      step: z.enum(["auto", "idea", "outline", "canvas", "export"]).default("auto"),
      taskId: z.string().uuid().optional(),
      newWork: z.boolean().default(false),
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
    _meta: { ui: { resourceUri }, "openai/outputTemplate": resourceUri },
  },
  async ({ workId, step, taskId, newWork }) => {
    try {
      const runtime = await ensureServer();
      const entry = await callAction('studio_open', { workId, step, taskId, newWork });
      const query = new URLSearchParams();
      if(entry.workId) query.set('work',entry.workId);
      if(entry.taskId) query.set('task',entry.taskId);
      query.set('step', step||'auto');
      if(entry.newWork) query.set('new','1');
      const url = `http://127.0.0.1:${runtime.port}/?${query}#token=${runtime.token}`;
      return {content:[{type:'text',text:'The Muty Design card is ready. Choose Edit on the card to open the workbench.'},{type:'text',text:JSON.stringify({url,entry})}],structuredContent:{url,dataRoot,entry}};
    } catch(e) {
      return {...failure(e),structuredContent:{entry:{view:'error',workId,taskId,step,error:e.message}}};
    }
  },
);

async function callAction(action, args = {}) {
  const runtime = await ensureServer();
  const response = await fetch(`http://127.0.0.1:${runtime.port}/api`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${runtime.token}`,
    },
    body: JSON.stringify({ action, args }),
  });
  const result = await response.json();
  if (!response.ok)
    throw Object.assign(Error(result.error), { feature: result.feature });
  return result.data;
}
function result(data) {
  return {
    content: [{ type: "text", text: JSON.stringify(data) }],
    structuredContent: { data },
  };
}
function failure(e) {
  return {
    isError: true,
    content: [{ type: "text", text: e.message }],
    structuredContent: { feature: e.feature },
  };
}
for (const tool of agentTools)
  server.registerTool(
    tool.name,
    {
      title: tool.title,
      description: tool.description,
      inputSchema: tool.inputSchema,
      ...(['create_design','create_work','generate_outline','revise_outline','generate_design','retry_creation_task','provide_design_artwork'].includes(tool.name)?{_meta:{ui:{resourceUri},'openai/outputTemplate':resourceUri}}:{}),
      annotations: {
        readOnlyHint: [
          "get_work",
          "list_design_layers",
          "get_creation_task",
          "list_works",
          "find_templates",
        ].includes(tool.name),
        destructiveHint: false,
        openWorldHint: [
          "create_design",
          "generate_outline",
          "revise_outline",
          "generate_design",
          "add_materials",
        ].includes(tool.name),
      },
    },
    async (args) => {
      try {
        const data = await tool.run(args, callAction);
        const taskResult=tool.name==='create_design'||tool.name.includes('creation_task');
        const activeWork=data.workId||data.projectId;
        if(activeWork||taskResult&&data.id) await callAction('studio_remember',{workId:activeWork,taskId:taskResult?data.id:undefined});
        if (
          tool.name.includes("creation_task") ||
          tool.name === "create_design"
        ) {
          const { request, ...publicTask } = data;
          return result({
            ...publicTask,
            workId: data.projectId,
            pollAfterMs: 3000,
          });
        }
        return result(data);
      } catch (e) {
        return failure(e);
      }
    },
  );
// The embedded app still uses its own action router. It is not an agent-facing tool.
registerAppTool(
  server,
  "studio_action",
  {
    title: "Workbench action",
    description: "For the interactive workbench only. Use the named creation tools in chat.",
    inputSchema: {
      action: z.string(),
      args: z.record(z.string(), z.unknown()).optional(),
    },
    _meta: { ui: { resourceUri, visibility: ["app"] } },
  },
  async ({ action, args }) => {
    try {
      return result(await callAction(action, args));
    } catch (e) {
      return failure(e);
    }
  },
);
await server.connect(new StdioServerTransport());
