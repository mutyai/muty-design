import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "Muty MCP contract ")),
  client = new Client({ name: "public-contract-test", version: "1" });
await client.connect(
  new StdioClientTransport({
    command: "/bin/sh",
    args: ["scripts/launch.sh"],
    cwd: process.cwd(),
    env: { ...process.env, CONTENT_STUDIO_HOME: tmp, CONTENT_STUDIO_PORT: "0" },
  }),
);
after(async () => {
  await client.close();
  try {
    const r = JSON.parse(await fs.readFile(path.join(tmp, "runtime.json")));
    process.kill(r.pid, "SIGTERM");
    await new Promise((r) => setTimeout(r, 300));
  } catch {}
  await fs.rm(tmp, { recursive: true, force: true });
});
const call = async (name, args) => {
  const r = await client.callTool({ name, arguments: args });
  assert.ok(!r.isError, JSON.stringify(r.content));
  return r.structuredContent?.data || r.structuredContent;
};
test("Named tools expose explicit schemas and keep legacy UI actions private", async () => {
  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name);
  for (const n of [
    "create_design",
    "get_creation_task",
    "create_work",
    "generate_outline",
    "generate_design",
    "open_studio",
    "export_work",
    "provide_design_artwork",
  ])
    assert.ok(names.includes(n));
  assert.ok(!names.includes("topics"));
  assert.equal(
    tools.find((t) => t.name === "create_design").inputSchema.properties
      .pageCount.maximum,
    15,
  );
  assert.ok(tools.find(t=>t.name==='create_design').inputSchema.properties.designPlan,'the Agent Loop can provide semantic content directly');
  assert.ok(tools.find(t=>t.name==='create_design').inputSchema.properties.artworkMode);
  assert.deepEqual(
    tools.find((t) => t.name === "studio_action")._meta.ui.visibility,
    ["app"],
  );
  const invalid = await client.callTool({
    name: "create_work",
    arguments: { prompt: "Invalid page count", pageCount: 16 },
  });
  assert.equal(invalid.isError, true);
});
test("Named tools create, read, and deep-link designs without overwriting a newer revision", async () => {
  const p = await call("create_work", { prompt: "Space exploration test", pageCount: 3 });
  const got = await call("get_work", { workId: p.workId });
  assert.equal(got.creation.pageCount, 3);
  assert.equal(got.creation.prompt, "Space exploration test");
  const open = await call("open_studio", { workId: p.workId, step: "idea" });
  const u = new URL(open.url);
  assert.equal(u.searchParams.get("work"), p.workId);
  assert.equal(u.searchParams.get("step"), "idea");
  const continued=await call("open_studio", {});
  assert.equal(continued.entry.workId,p.workId);
  assert.notEqual(continued.entry.view,"new");
  assert.equal((await call("list_works", {})).length, 1);
  const stale = await client.callTool({
    name: "generate_outline",
    arguments: { workId: p.workId, revision: 0 },
  });
  assert.equal(stale.isError, true);
  assert.equal(
    (await call("get_work", { workId: p.workId })).creation.prompt,
    "Space exploration test",
  );
});
