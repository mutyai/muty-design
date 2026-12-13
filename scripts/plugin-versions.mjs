import { readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const read = async file => JSON.parse(await readFile(new URL(file, root), 'utf8'));
const { version } = await read('package.json');
const sync = process.argv.includes('--sync');
const manifests = [
  '.codex-plugin/plugin.json',
  'plugins/muty-design/.codex-plugin/plugin.json',
  'plugins/muty-design/plugin.json',
];
const mismatches = [];
for (const file of manifests) {
  const manifest = await read(file);
  if (manifest.version === version) continue;
  if (sync) {
    manifest.version = version;
    await writeFile(new URL(file, root), JSON.stringify(manifest, null, 2) + '\n');
  } else mismatches.push(file);
}
const lock = await read('package-lock.json');
if (lock.version !== version || lock.packages[''].version !== version) mismatches.push('package-lock.json');
if (mismatches.length) throw Error('Expected ' + version + ' in ' + mismatches.join(', '));
console.log('Desktop and cloud plugins share version ' + version);
