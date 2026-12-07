import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {installerNames} from './build-codex-connector.mjs';

const release = process.argv[2];
if (!release) throw new Error('Pass the directory containing the final installers.');
const version = (await fs.readFile(new URL('../native/codex/VERSION', import.meta.url), 'utf8')).trim();
const installers = Object.fromEntries(await Promise.all(installerNames.map(async name => {
  const file = await fs.readFile(path.join(release, name));
  return [name, {bytes: file.length, sha256: createHash('sha256').update(file).digest('hex')}];
})));
await fs.writeFile(path.join(release, 'muty-connector-update.json'),
  JSON.stringify({version, installers}, null, 2) + '\n');
