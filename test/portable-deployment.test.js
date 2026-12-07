import assert from 'node:assert/strict';
import test from 'node:test';
import {once} from 'node:events';
import {serviceOrigin} from '../config/service-origin.js';
import {createS3Storage} from '../cloud/storage/s3.js';
import {createCloudServer} from '../server/cloud-http.js';

test('custom service origins accept HTTPS and reserve plain HTTP for loopback',()=>{
  assert.equal(serviceOrigin('https://auth.example.test/'),'https://auth.example.test');
  assert.equal(serviceOrigin('http://127.0.0.1:54321',{allowLoopback:true}),'http://127.0.0.1:54321');
  for(const invalid of ['http://auth.example.test','https://key@auth.example.test','https://auth.example.test/auth/v1','https://auth.example.test/?secret=1']){
    assert.throws(()=>serviceOrigin(invalid,{allowLoopback:true}));
  }
});

test('S3 upload tickets sign the exact length and content type',async t=>{
  const env={
    MUTY_S3_BUCKET:'muty-test',MUTY_S3_ENDPOINT:'https://objects.example.test',MUTY_S3_FORCE_PATH_STYLE:'1',
    MUTY_S3_ACCESS_KEY_ID:'example-access',MUTY_S3_SECRET_ACCESS_KEY:'example-secret',
  };
  for(const [key,value] of Object.entries(env)){
    const original=process.env[key];
    process.env[key]=value;
    t.after(()=>{if(original===undefined)delete process.env[key];else process.env[key]=original;});
  }
  const adapter=createS3Storage();
  const pathname='users/example/asset';
  const upload=new URL(await adapter.signedUrl(pathname,'put',{allowedContentTypes:['image/png'],maximumSizeInBytes:123}));
  assert.equal(upload.origin,env.MUTY_S3_ENDPOINT);
  assert.equal(upload.pathname,'/muty-test/'+pathname);
  const signed=upload.searchParams.get('X-Amz-SignedHeaders').split(';');
  assert.ok(signed.includes('content-length'));
  assert.ok(signed.includes('content-type'));
  assert.equal(upload.searchParams.get('X-Amz-Expires'),'300');
  assert.throws(()=>adapter.signedUrl(pathname,'put',{}),/exact byte length/);
});

test('standalone routing preserves the public MCP audience and validates conversion tickets',async t=>{
  const old=process.env.MUTY_SUPABASE_URL;
  process.env.MUTY_SUPABASE_URL='https://auth.example.test/';
  t.after(()=>{if(old===undefined)delete process.env.MUTY_SUPABASE_URL;else process.env.MUTY_SUPABASE_URL=old;});
  const server=createCloudServer();
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base='http://127.0.0.1:'+server.address().port;
  const health=await fetch(base+'/healthz');
  assert.equal(health.status,200);
  await health.text();
  const metadata=await fetch(base+'/.well-known/oauth-protected-resource/design/api/mcp');
  assert.equal(metadata.status,200);
  const resource=await metadata.json();
  assert.match(resource.resource,/\/design\/api\/mcp$/);
  assert.deepEqual(resource.authorization_servers,['https://auth.example.test/auth/v1']);
  const challenge=await fetch(base+'/design/api/mcp');
  assert.equal(challenge.status,401);
  assert.match(challenge.headers.get('www-authenticate'),/\/\.well-known\/oauth-protected-resource\/design\/api\/mcp/);
  const rejected=await fetch(base+'/design/api/pptx',{method:'POST',body:'{"payload":"invalid","signature":"invalid"}'});
  assert.equal(rejected.status,400);
  assert.equal((await rejected.json()).error,'Invalid import ticket');
});
