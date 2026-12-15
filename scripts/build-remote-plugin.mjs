import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = path.join(root, 'plugins/muty-design');
const manifest = JSON.parse(await fs.readFile(path.join(source, 'plugin.json'), 'utf8'));
const mcp = JSON.parse(await fs.readFile(path.join(source, 'mcp.json'), 'utf8'));
const presentation = manifest.extensions['com.openai'].interface;
const server = mcp.mcpServers.muty_design;
if (server.type !== 'streamable-http' || new URL(server.url).protocol !== 'https:' || Object.keys(server).some(key => !['type','url'].includes(key))) {
  throw new Error('Use only type and HTTPS url for Codex. OAuth is discovered from the MCP endpoint.');
}

const files = ['plugin.json', 'mcp.json', presentation.logo.slice(2), 'skills/design-with-muty/SKILL.md'];
await Promise.all(files.map(file => fs.access(path.join(source, file))));
const output = path.join(root, 'dist', `muty-design-remote-${manifest.version}.zip`);
await fs.mkdir(path.dirname(output), { recursive: true });
const temporary = await fs.mkdtemp(path.join(path.dirname(output), '.remote-plugin-'));
try {
  const archive = path.join(temporary, 'plugin.zip');
  execFileSync('zip', ['-q', '-X', archive, ...files], { cwd: source });
  execFileSync('zip', ['-q', '-X', '-j', archive, 'LICENSE', 'NOTICE.md'], { cwd: root });
  await fs.rename(archive, output);
} finally {
  await fs.rm(temporary, { recursive: true, force: true });
}
console.log(output);
