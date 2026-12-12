import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const config = JSON.parse(
  await fs.readFile(path.join(root, ".mcp.json"), "utf8"),
).mcpServers.content_studio;
assert.ok(
  !JSON.stringify(config).includes("${PLUGIN_ROOT}"),
  "The launch configuration must not use an unexpanded plugin path.",
);
const client = new Client({ name: "muty-install-check", version: "1" });
try {
  await client.connect(
    new StdioClientTransport({
      ...config,
      cwd: path.resolve(root, config.cwd || "."),
      stderr: "pipe",
    }),
  );
  const { tools } = await client.listTools();
  for (const name of [
    "open_studio",
    "create_design",
    "get_creation_task",
    "list_design_layers",
    "edit_design_layers",
    "create_work",
    "generate_outline",
    "generate_design",
    "export_work",
  ])
    assert.ok(
      tools.some((t) => t.name === name),
      "Missing creation tool: " + name,
    );
  assert.deepEqual(
    tools.find((t) => t.name === "studio_action")._meta.ui.visibility,
    ["app"],
  );
  console.log(
    "Plugin tools connected (" +
      tools.filter((t) => t.name !== "studio_action").length +
      " chat tools). Optional components were not initialized.",
  );
} finally {
  await client.close();
}
