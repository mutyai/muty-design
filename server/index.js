import {stopAgentWorkflows} from './agent-workflow.js';
import {stopDependencies} from './runtime-dependencies.js';
import {stopVoiceInput} from './voice-input.js';
import http from "node:http";
import {stopTemplateAIJobs} from "./template-ai.js";
import fs from "node:fs/promises";
import path from "node:path";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { pluginRoot, runtimeFile } from "./paths.js";
import { atomicJson, recoverJobs, sweepLocalHistory } from "./store.js";
import { action, stopGenerationJobs } from "./service.js";
import { stopXhsPreparations } from "./xhs-preparation.js";
import { xhsBrowser } from "./xhs-browser.js";

import { recoverSearches, stopSearches } from "./material-search.js";

export { widgetHtml } from "./widget.js";
import { widgetHtml } from "./widget.js";

const token = randomBytes(32).toString("hex");
const server = http.createServer(async (request, response) => {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Cache-Control", "no-store");
  const address = new URL(request.url, "http://127.0.0.1");
  try {
    if (address.pathname === "/" && request.method === "GET") {
      response.setHeader("Content-Type", "text/html; charset=utf-8");
      response.end(await widgetHtml());
      return;
    }
    const provided = Buffer.from(
      (request.headers.authorization || "").replace(/^Bearer /, ""),
    );
    const expected = Buffer.from(token);
    if (
      provided.length !== expected.length ||
      !timingSafeEqual(provided, expected)
    ) {
      response.writeHead(401);
      response.end(
        JSON.stringify({
          error: "local_workbench_session_expired",
        }),
      );
      return;
    }
    const origin = request.headers.origin;
    if (
      origin &&
      origin !== `http://127.0.0.1:${server.address().port}` &&
      origin !== `http://localhost:${server.address().port}`
    ) {
      response.writeHead(403);
      response.end(JSON.stringify({ error: "local_workbench_origin_denied" }));
      return;
    }
    response.setHeader("Content-Type", "application/json; charset=utf-8");
    if (address.pathname === "/health") {
      response.end(JSON.stringify({ ok: true, name: "content-studio", apiVersion: 3, layerEdits: true, sourceRoot: pluginRoot }));
      return;
    }
    if (address.pathname !== "/api" || request.method !== "POST") {
      response.writeHead(404);
      response.end("{}");
      return;
    }
    const chunks = [];let receivedBytes=0;
    for await (const chunk of request) {
      receivedBytes += chunk.length;chunks.push(chunk);
      if (receivedBytes > 32 * 1024 * 1024) throw new Error("local_workbench_request_too_large");
    }
    const input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    const data = await action(input.action, input.args);
    response.end(JSON.stringify({ data }));
  } catch (error) {
    response.writeHead(400, {
      "Content-Type": "application/json; charset=utf-8",
    });
    response.end(JSON.stringify({ error: error.message, feature: error.feature }));
  }
});

server.listen(
  Number(process.env.CONTENT_STUDIO_PORT || 43187),
  "127.0.0.1",
  async () => {
    await recoverJobs();
    const maintain=()=>sweepLocalHistory().catch(error=>console.warn('History maintenance failed',error.code||error.name));
    void maintain();
    setInterval(maintain,86400000).unref();
    await recoverSearches();
    const port = server.address().port;
    await atomicJson(runtimeFile, {
      pid: process.pid,
      port,
      token,
      startedAt: new Date().toISOString(),
    });
    await fs.chmod(runtimeFile, 0o600);
    console.log(`Muty Design is running at http://127.0.0.1:${port}/#token=${token}`);
  },
);
server.on("error", (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.once(signal, async () => {
    stopAgentWorkflows();
    stopDependencies();
    await stopVoiceInput();
    stopXhsPreparations();
    stopSearches();
    stopGenerationJobs();
    stopTemplateAIJobs();
    server.close();
    await xhsBrowser.close().catch(() => {});
    process.exit(0);
  });
}
