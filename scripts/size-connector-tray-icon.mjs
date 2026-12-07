import fs from 'node:fs/promises';

// Keep systray's menu behavior and override only the macOS status item image size.
const source = process.argv[2];
const code = await fs.readFile(source, 'utf8');
const marker = '    [image setSize:NSMakeSize(16, 16)];\n    image.template = template;\n    runInMainThread(@selector(setIcon:)';
if (!code.includes(marker)) throw new Error('The macOS tray icon code changed in systray.');
await fs.writeFile(source, code.replace(marker, marker.replace('(16, 16)', '(18, 18)')));
