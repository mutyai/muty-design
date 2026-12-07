import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';

export const installerNames = ['macOS-arm64.pkg', 'macOS-x64.pkg', 'Windows-arm64.exe', 'Windows-x64.exe']
  .map(file => 'muty-connector-' + file);
const updateManifest = 'muty-connector-update.json';

// Desktop releases are built and signed on macOS. Web builds publish the exact
// tested installers, including when the web build itself runs on Linux.
export async function buildCodexConnector() {
  const release = process.env.MUTY_CODEX_PACKAGE_DIR || 'connector-release';
  const currentNames = new Set(installerNames);
  const manifest = await fs.readFile(path.join(release, updateManifest)).catch(error => {
    if (error.code !== 'ENOENT' || process.env.MUTY_CODEX_PACKAGE_DIR) throw error;
    return null;
  });
  if (manifest) {
    const {version, installers} = JSON.parse(manifest);
    if (!/^(0|[1-9][0-9]{0,5})(\.(0|[1-9][0-9]{0,5})){2}$/.test(version))
      throw new Error('Invalid connector release version.');
    await Promise.all(installerNames.map(async name => {
      const file = await fs.readFile(path.join(release, name));
      if (installers[name]?.bytes !== file.length || installers[name].sha256 !== createHash('sha256').update(file).digest('hex'))
        throw new Error('Connector installer differs from its release manifest: ' + name);
      await fs.writeFile(path.join('cloud-dist', name), file);
    }));
    await fs.writeFile(path.join('cloud-dist', updateManifest), manifest);
  }

  const published = await fs.readdir('cloud-dist', {withFileTypes:true});
  const obsolete = published.filter(entry => {
    if (!entry.isFile()) return false;
    if (entry.name === updateManifest) return !manifest;
    const installer = /^muty-(?:codex|connector)-(?:macOS|Windows)(?:-[\w.-]+)?\.(?:zip|pkg|exe)$/i.test(entry.name);
    return installer && (!manifest || !currentNames.has(entry.name));
  });
  await Promise.all(obsolete.map(entry => fs.unlink(path.join('cloud-dist', entry.name))));
}
