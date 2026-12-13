import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import net from "node:net";
import sharp from "sharp";
import { analysisLimits } from "../web/analysis-plan.js";
export async function generationEnvironment() {
  const env = { ...process.env };
  for (const key of [
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "ALL_PROXY",
    "http_proxy",
    "https_proxy",
    "all_proxy",
  ]) {
    if (!env[key]) continue;
    let proxy;
    try {
      proxy = new URL(env[key]);
    } catch {
      continue;
    }
    if (!["127.0.0.1", "localhost", "[::1]"].includes(proxy.hostname)) continue;
    const reachable = await new Promise((resolve) => {
      const socket = net.connect({
        host: proxy.hostname.replace(/[\[\]]/g, ""),
        port: Number(proxy.port || (proxy.protocol === "https:" ? 443 : 80)),
      });
      const finish = (result) => {
        socket.destroy();
        resolve(result);
      };
      socket.setTimeout(500);
      socket.once("connect", () => finish(true));
      socket.once("error", () => finish(false));
      socket.once("timeout", () => finish(false));
    });
    if (!reachable) delete env[key];
  }
  return env;
}

// Override only the model after a ChatGPT catalog rejection. Keep network
// settings and remember a successful choice only for this task's lifetime.
const recoveredModels = new WeakMap();
export async function withCodexModelFallback(args, signal, timeoutMs, run) {
  const deadline = Date.now() + timeoutMs;
  const recovered = recoveredModels.get(signal);
  const model = recovered || process.env.MUTY_CODEX_FALLBACK_MODEL?.trim() || "gpt-6.1-terra";
  for (const fallback of recovered ? [true] : [false, true]) {
    signal?.throwIfAborted();
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error("codex_model_unavailable");
    const command = fallback ? ["exec", "--model", model, ...args.slice(1)] : args;
    try {
      const result = await run(command, remaining, fallback);
      if (fallback && signal) recoveredModels.set(signal, model);
      return result;
    } catch (error) {
      signal?.throwIfAborted();
      if (!error.modelRejected) throw error;
      if (fallback) {
        recoveredModels.delete(signal);
        throw new Error("codex_model_unavailable");
      }
    }
  }
}

export function modelRejected(detail) {
  return /model is not supported when using Codex with a ChatGPT account/i.test(detail)
    || (/model_not_in_accessible_catalog/.test(detail) && /ChatGPT account/i.test(detail));
}

export async function runCodexJson({ prompt, schema, runDir, images = [], signal, label = "Generate content", allowImageGeneration = false, timeoutMs = 240000, reasoningEffort }) {
  signal?.throwIfAborted();
  if (prompt.length > analysisLimits.characters || images.length > analysisLimits.images)
    throw new Error("codex_reading_batch_too_large");
  await fs.mkdir(runDir, { recursive: true });
  const schemaFile = path.join(runDir, "schema.json"), answerFile = path.join(runDir, "result.json");
  await fs.rm(answerFile,{force:true});
  await fs.writeFile(schemaFile, JSON.stringify(schema));
  await fs.writeFile(path.join(runDir, "prompt.txt"), prompt);
  const attachments = [];
  for (const [index, image] of images.entries()) {
    signal?.throwIfAborted();
    const file = path.join(runDir, `image-${index + 1}.jpg`);
    await sharp(image).rotate().resize(2048, 2048, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 90 }).toFile(file);
    attachments.push(file);
  }
  const args = ["exec", "--skip-git-repo-check", "--ephemeral", "--sandbox", "read-only", "--json", "-C", runDir,
    "-c", "features.plugins=false", "-c", "features.apps=false", "-c", "features.shell_tool=false", "-c", "features.multi_agent=false", "-c", "features.hooks=false", "-c", 'web_search="disabled"', "-c", "mcp_servers={}",
    "-c", `features.image_generation=${allowImageGeneration}`,
    "--output-schema", schemaFile, "--output-last-message", answerFile];
  if(reasoningEffort){if(!['low','medium','high'].includes(reasoningEffort))throw new Error('Unsupported reasoning effort');args.push('-c',`model_reasoning_effort="${reasoningEffort}"`);}
  for (const image of attachments) args.push("-i", image);
  args.push("-");
  const env = await generationEnvironment();
  signal?.throwIfAborted();
  const started=Date.now(), metrics={label,reasoningEffort:reasoningEffort||'configured-default',startedAt:new Date(started).toISOString(),promptCharacters:prompt.length,imageCount:attachments.length,events:[]};
  await fs.writeFile(path.join(runDir,'metrics.json'),JSON.stringify({...metrics,status:'running'}));
  return withCodexModelFallback(args, signal, timeoutMs, async (command, remaining, fallback) => {
    if (fallback) {
      metrics.modelFallback = true;
      metrics.fallbackModel = command[2];
      await fs.rm(answerFile, {force:true});
    }
    await new Promise((resolve, reject) => {
      // Reinstallation can remove the directory inherited by a long-lived server.
      // Codex reads its initial cwd before processing -C, so start in the run itself.
      const child = spawn(process.env.CODEX_BIN || "codex", command, { cwd: runDir, stdio: ["pipe", "pipe", "pipe"], env, signal });
      let errors = "", output = "", timedOut = false, pending='', escalation,outputReady=false,lastMessage,completedAnswer;
      const stop=()=>{child.kill('SIGTERM');escalation=setTimeout(()=>child.kill('SIGKILL'),2000);escalation.unref();};
      const timer = setTimeout(() => { timedOut = true; stop(); }, remaining);
      const aborted=()=>stop();signal?.addEventListener('abort',aborted,{once:true});
      child.stderr.on("data", (data) => { errors = (errors + data).slice(-6000); });
      child.stdout.on("data", (data) => {
        output = (output + data).slice(-6000);pending+=data;
        const lines=pending.split('\n');pending=lines.pop();
        for(const line of lines)try{
          const event=JSON.parse(line);metrics.events.push({ms:Date.now()-started,type:event.type,...(event.item?.type?{itemType:event.item.type}:{}),...(event.usage?{usage:event.usage}:{})});
          if(event.type==='error'||event.type==='turn.failed'||event.item?.type==='error'){
            const message=String(event.message||event.error?.message||event.item?.message||event.item?.text||'').replace(/Bearer\s+[^\s]+/gi,'Bearer [redacted]').slice(0,600);
            metrics.diagnostics||=[];if(metrics.diagnostics.length<20)metrics.diagnostics.push({ms:Date.now()-started,message});
          }
          // The CLI otherwise spends several seconds shutting down after a fully
          // completed turn. Only stop after both completion and a valid answer.
          if(event.type==='item.completed'&&event.item?.type==='agent_message')lastMessage=event.item.text;
          if(event.type==='turn.completed'&&!signal?.aborted){
            try{JSON.parse(lastMessage);completedAnswer=lastMessage;outputReady=true;stop();}
            catch{void fs.readFile(answerFile,'utf8').then(JSON.parse).then(()=>{if(!signal?.aborted){outputReady=true;stop();}}).catch(()=>{});}
          }
        }catch{}
      });
      child.once("error", (error) => { clearTimeout(timer); reject(new Error(error.code === "ENOENT" ? "codex_cli_unavailable" : error.name === "AbortError" ? "codex_task_stopped_reading_kept" : error.message)); });
      child.once("close", async (code) => {
        clearTimeout(timer);clearTimeout(escalation);signal?.removeEventListener('abort',aborted);
        if(completedAnswer)try{await fs.writeFile(answerFile,completedAnswer);}catch(error){reject(error);return;}
        await fs.writeFile(path.join(runDir,'metrics.json'),JSON.stringify({...metrics,status:signal?.aborted?'cancelled':timedOut?'timeout':code===0||outputReady?'completed':'failed',totalMs:Date.now()-started,exitCode:code,completedOutput:outputReady})).catch(()=>{});
        const events=output.split('\n').flatMap(line=>{try{return [JSON.parse(line)];}catch{return [];}});
        const detail=events.filter(e=>e.type==='error'||e.type==='turn.failed').map(e=>e.message||e.error?.message||'').filter(Boolean).join('; ')||(output||errors);
        if (code === 0 || outputReady) resolve();
        else if(!timedOut&&!signal?.aborted&&modelRejected(detail)){
          reject(Object.assign(new Error('codex_model_unavailable'),{modelRejected:true}));
        }else reject(new Error(signal?.aborted ? "codex_task_stopped_reading_kept" : timedOut ? `${label} timed out after ${Math.round(timeoutMs / 60000)} minutes. Your original draft was kept. Retry this task.` : `${label} failed: ${detail.slice(-1400)}`));
      });
      child.stdin.on("error", () => {}); child.stdin.end(prompt);
    });
    signal?.throwIfAborted();
    return JSON.parse(await fs.readFile(answerFile, "utf8"));
  });
}
