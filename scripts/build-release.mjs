import fs from 'node:fs/promises';import path from 'node:path';import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';import {execFileSync} from 'node:child_process';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),pkg=JSON.parse(await fs.readFile(path.join(root,'package.json'),'utf8')),dist=path.join(root,'dist');await fs.mkdir(dist,{recursive:true});
const tag=process.argv.includes('--source')?'source':`${process.platform}-${process.arch}`,name=`muty-design-local-plugin-${pkg.version}-${tag}`,stage=await fs.mkdtemp(path.join(dist,'.stage-')),out=path.join(stage,name);await fs.mkdir(out);
const whitelist=['.codex-plugin','.agents/plugins/marketplace.json','.mcp.json','server','web','cloud/creation-direction.js','cloud/restyle-guide.js','cloud/photo-fit.js','cloud/page-queue.js','native/VoiceInput.swift','config/public-template-library.json','config/runtime-downloads.json','config/node-runtime.tsv','skills','package.json','package-lock.json','requirements-local.txt','LICENSE','NOTICE.md','docs/agent-interface.md','INSTALL.md','Install.command','scripts/check-plugin.mjs','scripts/launch.sh','scripts/install.mjs','scripts/doctor.mjs'];
for(const item of whitelist){await fs.mkdir(path.dirname(path.join(out,item)),{recursive:true});await fs.cp(path.join(root,item),path.join(out,item),{recursive:true,filter:p=>!p.endsWith('__pycache__')&&!p.endsWith('.pyc')&&!p.endsWith('.DS_Store')});}
if(tag!=='source'){
 const cfg=JSON.parse(await fs.readFile(path.join(root,'config/runtime-downloads.json'),'utf8')),item=cfg.node[process.arch];
 if(process.platform!=='darwin'||!item)throw Error('Runtime packaging is unavailable for this platform');
 const archive=path.join(dist,'.'+path.basename(new URL(item.url).pathname));
 const valid=async()=>{try{return createHash('sha256').update(await fs.readFile(archive)).digest('hex')===item.sha256;}catch{return false;}};
 if(!await valid())execFileSync('/usr/bin/curl',['-fL','--connect-timeout','15','--max-time','600','--retry','2',item.url,'-o',archive],{stdio:'inherit'});
 if(!await valid())throw Error('Node.js runtime verification failed');
 const runtime=path.join(out,'runtime/node');await fs.mkdir(runtime,{recursive:true});execFileSync('/usr/bin/tar',['-xzf',archive,'--strip-components=1','-C',runtime]);
 // Preserve relative npm bin links so the archive runs outside the source checkout.
 await fs.cp(path.join(root,'node_modules'),path.join(out,'node_modules'),{recursive:true,verbatimSymlinks:true,filter:p=>!p.endsWith('.DS_Store')});
 if(process.platform==='darwin'){const {prepareVoiceHelper}=await import('../server/voice-input.js');const {bundle}=await prepareVoiceHelper();const folder=path.join(out,'native',`darwin-${process.arch}`);await fs.mkdir(folder,{recursive:true});await fs.cp(bundle,path.join(folder,'Muty Design Voice.app'),{recursive:true});}
}
const manifest={product:'Muty Design',version:pkg.version,target:tag,createdAt:new Date().toISOString(),files:{}};
async function walk(dir){for(const entry of await fs.readdir(dir,{withFileTypes:true})){const p=path.join(dir,entry.name);if(entry.isDirectory())await walk(p);else if(entry.isFile()){const key=path.relative(out,p),bytes=await fs.readFile(p);manifest.files[key]=createHash('sha256').update(bytes).digest('hex');}}}await walk(out);await fs.writeFile(path.join(out,'SHA256-MANIFEST.json'),JSON.stringify(manifest,null,2)+'\n');
// Third-party license texts remain in the bundled node_modules. Source installs use package-lock.json.
const zip=path.join(dist,name+'.zip');await fs.rm(zip,{force:true});execFileSync('/usr/bin/zip',['-q','-r','-y',zip,name],{cwd:stage});const bytes=await fs.readFile(zip);await fs.writeFile(zip+'.sha256',createHash('sha256').update(bytes).digest('hex')+'  '+path.basename(zip)+'\n');await fs.rm(stage,{recursive:true,force:true});console.log(zip+' ('+Math.round(bytes.length/1024/1024)+' MB)');
