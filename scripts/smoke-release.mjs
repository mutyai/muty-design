import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import {spawn,execFileSync} from 'node:child_process';import {createHash} from 'node:crypto';import assert from 'node:assert/strict';
const zip=path.resolve(process.argv[2]),tmp=await fs.mkdtemp(path.join(os.tmpdir(),'Muty Release '));let server;
try{
 execFileSync('/usr/bin/unzip',['-q',zip,'-d',tmp]);const [folder]=(await fs.readdir(tmp));const root=path.join(tmp,folder),manifest=JSON.parse(await fs.readFile(path.join(root,'SHA256-MANIFEST.json'),'utf8'));
 for(const [name,hash]of Object.entries(manifest.files))assert.equal(createHash('sha256').update(await fs.readFile(path.join(root,name))).digest('hex'),hash,name);
 assert.ok(!Object.keys(manifest.files).some(n=>/^(test-results|projects|\.env|\.git\/)/.test(n)));
 const checked=execFileSync('/bin/sh',[path.join(root,'scripts/launch.sh'),'--script','scripts/check-plugin.mjs'],{cwd:tmp,env:{...process.env,PATH:'/usr/bin:/bin',MUTY_NODE_BIN:''},encoding:'utf8'});assert.match(checked,/Plugin tools connected \([1-9]\d* chat tools\)/);
 const data=path.join(tmp,'Fresh Data');server=spawn('/bin/sh',[path.join(root,'scripts/launch.sh'),'--script','server/index.js'],{cwd:root,env:{...process.env,CONTENT_STUDIO_HOME:data,CONTENT_STUDIO_PORT:'0',PATH:'/usr/bin:/bin',MUTY_NODE_BIN:''},stdio:['ignore','ignore','pipe']});let errors='';server.stderr.on('data',b=>errors+=b);let runtime;
 for(let i=0;i<600;i++){try{runtime=JSON.parse(await fs.readFile(path.join(data,'runtime.json'),'utf8'));break;}catch{await new Promise(r=>setTimeout(r,100));}}
 assert.ok(runtime,errors);const base=`http://127.0.0.1:${runtime.port}`;
 assert.equal((await fetch(base+'/health')).status,401);
 const html=await(await fetch(base)).text();assert.ok(html.includes('<title>Muty Design</title>'));
 const api=async(action,args={})=>{const r=await fetch(base+'/api',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+runtime.token},body:JSON.stringify({action,args})});const j=await r.json();assert.equal(r.ok,true,j.error);return j.data;};
 const initial=await api('init');assert.equal(initial.projects.length,0);for(const part of ['runtime/python','runtime/browsers'])assert.equal(await fs.access(path.join(data,part)).then(()=>true,()=>false),false);
 let p=await api('canvas_new',{title:'Release package smoke test'});assert.ok(p.draft.slides.length);
 p.draft.slides[0].canvas.objects.find(o=>typeof o.text==='string').text='Edited independently in a clean directory';p=await api('edit',{id:p.id,revision:p.revision,draft:p.draft});
 const reread=await api('get',{id:p.id});assert.ok(JSON.stringify(reread.draft).includes('Edited independently in a clean directory'));
 const previews=await api('preview',{id:p.id});assert.ok(previews.images[0].dataUrl.startsWith('data:image/png;base64,'));
 const saved=await api('save',{id:p.id,revision:p.revision});assert.ok(saved.exportPath);await fs.access(saved.exportPath);
 console.log(JSON.stringify({archive:path.basename(zip),verifiedFiles:Object.keys(manifest.files).length,freshData:true,typedTools:true,homepageWithoutOptionalComponents:true,bundledNode:true,auth:true,editAndReload:true,preview:true,export:true},null,2));
}finally{if(server&&server.exitCode===null){server.kill('SIGTERM');await Promise.race([new Promise(r=>server.once('exit',r)),new Promise(r=>setTimeout(r,5000))]);}await fs.rm(tmp,{recursive:true,force:true});}
