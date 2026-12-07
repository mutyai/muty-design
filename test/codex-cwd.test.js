import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const execute=promisify(execFile);
test('generation survives a removed inherited cwd after plugin reinstall',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'muty-cwd-'));
 try{
  const fake=path.join(root,'fake-codex');
  await fs.writeFile(fake,`#!${process.execPath}\nconst fs=require('fs'),path=require('path'),args=process.argv;const run=args[args.indexOf('-C')+1];if(fs.realpathSync(process.cwd())!==fs.realpathSync(run))process.exit(2);fs.writeFileSync(args[args.indexOf('--output-last-message')+1],JSON.stringify({ok:true}));`);await fs.chmod(fake,0o700);
  const helper=path.join(root,'reinstall.mjs'),module=new URL('../server/codex-runner.js',import.meta.url).href;
  await fs.writeFile(helper,`import fs from 'node:fs/promises';import {runCodexJson} from ${JSON.stringify(module)};const stale=${JSON.stringify(path.join(root,'old-install'))};await fs.mkdir(stale);process.chdir(stale);await fs.rmdir(stale);process.env.CODEX_BIN=${JSON.stringify(fake)};console.log(await runCodexJson({prompt:'test',schema:{type:'object'},runDir:${JSON.stringify(path.join(root,'run'))}}));`);
  const {stdout}=await execute(process.execPath,[helper]);assert.match(stdout,/ok: true/);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
