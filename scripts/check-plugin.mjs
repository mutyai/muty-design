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
  "启动配置不能依赖未展开的插件路径",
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
      "缺少创作工具：" + name,
    );
  assert.deepEqual(
    tools.find((t) => t.name === "studio_action")._meta.ui.visibility,
    ["app"],
  );
  console.log(
    "插件工具连接正常（" +
      tools.filter((t) => t.name !== "studio_action").length +
      " 项对话工具），未准备可选组件。",
  );
} finally {
  await client.close();
}
