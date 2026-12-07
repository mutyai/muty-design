import fs from 'node:fs/promises';import {createHash} from 'node:crypto';import path from 'node:path';import {fileURLToPath} from 'node:url';import {spawnSync} from 'node:child_process';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
function run(command,args){const r=spawnSync(command,args,{cwd:root,stdio:'inherit'});if(r.error||r.status!==0)throw Error('安装步骤失败：'+command+' '+args.join(' '));}
if(process.platform!=='darwin'||Number(process.versions.node.split('.')[0])<22)throw Error('本版需要 macOS 和 Node.js 22+');
const manifest=JSON.parse(await fs.readFile(path.join(root,'SHA256-MANIFEST.json'),'utf8'));if(manifest.target!=='source'&&manifest.target!==process.platform+'-'+process.arch)throw Error('安装包架构不匹配，请使用 source 包或与你的 Mac 架构匹配的包');for(const [name,expected]of Object.entries(manifest.files)){const file=path.resolve(root,name);if(!file.startsWith(root+path.sep))throw Error('无效安装清单');const actual=createHash('sha256').update(await fs.readFile(file)).digest('hex');if(actual!==expected)throw Error('安装包校验失败：'+name);}console.log('安装包完整性校验通过');
const codex=process.env.CODEX_BIN||'codex';run(codex,['--version']);
const bundled=await fs.access(path.join(root,'node_modules')).then(()=>true,()=>false);
if(!bundled)run('npm',['ci','--omit=dev','--registry=https://registry.npmjs.org']);
run(process.execPath,[path.join(root,'scripts/check-plugin.mjs')]);
if(!process.argv.includes('--prepare-only')){run(codex,['plugin','marketplace','add',root]);run(codex,['plugin','add','muty-design-desktop@muty-design']);}
console.log('Muty Design 安装完成。请在 Codex 新建对话，打开 Muty Design。');
