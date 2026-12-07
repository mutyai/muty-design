import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import {spawn} from 'node:child_process';

test('模板服务按完整 UTF-8 字节解码分块请求，不损坏中文元数据', {timeout:60000},async()=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'template-http-'));process.env.CONTENT_STUDIO_HOME=root;
  const {action}=await import('../server/service.js');const project=await action('canvas_new',{title:'测试请求'});
  const child=spawn(process.execPath,[path.resolve('server/index.js')],{env:{...process.env,CONTENT_STUDIO_HOME:root,CONTENT_STUDIO_PORT:'0'},stdio:'ignore'});const exited=new Promise(r=>child.once('exit',r));
  try{
    let runtime;for(let i=0;i<1500;i++){try{runtime=JSON.parse(await fs.readFile(path.join(root,'runtime.json'),'utf8'));break;}catch{await new Promise(r=>setTimeout(r,20));}}assert.ok(runtime,'server should start');
    const expected='跨块中文模板',body=Buffer.from(JSON.stringify({action:'configure',args:{id:project.id,revision:project.revision,name:expected}})),split=body.indexOf(Buffer.from('中文'))+1;
    const response=await new Promise((resolve,reject)=>{const request=http.request({hostname:'127.0.0.1',port:runtime.port,path:'/api',method:'POST',headers:{Authorization:'Bearer '+runtime.token,'Content-Type':'application/json'}},res=>{const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve({status:res.statusCode,body:JSON.parse(Buffer.concat(chunks).toString('utf8'))}));});request.on('error',reject);request.flushHeaders();request.write(body.subarray(0,split));setTimeout(()=>request.end(body.subarray(split)),30);});
    assert.equal(response.status,200);assert.equal(response.body.data.name,expected);
  }finally{child.kill('SIGTERM');await exited;await fs.rm(root,{recursive:true,force:true});}
});
