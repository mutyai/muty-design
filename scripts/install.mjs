import fs from 'node:fs/promises';import {createHash} from 'node:crypto';import path from 'node:path';import {fileURLToPath} from 'node:url';import {spawnSync} from 'node:child_process';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
function run(command,args){const r=spawnSync(command,args,{cwd:root,stdio:'inherit'});if(r.error||r.status!==0)throw Error('Installation step failed: '+command+' '+args.join(' '));}
if(process.platform!=='darwin'||Number(process.versions.node.split('.')[0])<22)throw Error('This release requires macOS and Node.js 22 or newer');
const manifest=JSON.parse(await fs.readFile(path.join(root,'SHA256-MANIFEST.json'),'utf8'));if(manifest.target!=='source'&&manifest.target!==process.platform+'-'+process.arch)throw Error('Package architecture mismatch. Use the source package or the package for your Mac architecture.');for(const [name,expected]of Object.entries(manifest.files)){const file=path.resolve(root,name);if(!file.startsWith(root+path.sep))throw Error('Invalid installation manifest');const actual=createHash('sha256').update(await fs.readFile(file)).digest('hex');if(actual!==expected)throw Error('Package verification failed: '+name);}console.log('Package integrity verified');
const codex=process.env.CODEX_BIN||'codex';run(codex,['--version']);
const bundled=await fs.access(path.join(root,'node_modules')).then(()=>true,()=>false);
if(!bundled)run('npm',['ci','--omit=dev','--registry=https://registry.npmjs.org']);
run(process.execPath,[path.join(root,'scripts/check-plugin.mjs')]);
if(!process.argv.includes('--prepare-only')){run(codex,['plugin','marketplace','add',root]);run(codex,['plugin','add','muty-design-local@muty-design']);}
console.log('Muty Design is installed. Open Muty Design in a new Codex chat.');
