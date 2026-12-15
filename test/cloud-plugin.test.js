process.env.MUTY_SUPABASE_URL='https://fixture.supabase.co';
import test from 'node:test';
import assert from 'node:assert/strict';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import endpoint from '../api/mcp.js';
import remote from '../api/remote.js';
import {publicConfig} from '../cloud/backend.js';
import {publicMcpResource} from '../cloud/public-address.js';

test('connected workbench shares account operations and validates workflow inputs',async t=>{
  const originalFetch=globalThis.fetch;
  const originalKey=process.env.MUTY_SUPABASE_PUBLISHABLE_KEY;
  const originalServiceKey=process.env.MUTY_SUPABASE_SERVICE_ROLE_KEY;
  process.env.MUTY_SUPABASE_PUBLISHABLE_KEY='sb_publishable_plugin_test';
  process.env.MUTY_SUPABASE_SERVICE_ROLE_KEY='test-service-role';
  t.after(()=>{
    globalThis.fetch=originalFetch;
    if(originalKey===undefined)delete process.env.MUTY_SUPABASE_PUBLISHABLE_KEY;else process.env.MUTY_SUPABASE_PUBLISHABLE_KEY=originalKey;
    if(originalServiceKey===undefined)delete process.env.MUTY_SUPABASE_SERVICE_ROLE_KEY;else process.env.MUTY_SUPABASE_SERVICE_ROLE_KEY=originalServiceKey;
  });
  const profile={id:'f00fc65e-df34-4fca-bae8-a6a8ed7f7fb1',email:'plugin@example.test',user_metadata:{display_name:'Plugin user',private_field:'must not reach the app'}};
  const claims={iss:publicConfig().url+'/auth/v1',aud:publicMcpResource,sub:profile.id,role:'authenticated',client_id:'plugin-test',scope:'openid'};
  const token='test.'+Buffer.from(JSON.stringify(claims)).toString('base64url')+'.test';
  let updates=0;
  globalThis.fetch=async(input,init)=>{
    const url=String(input);
    if(url===publicConfig().url+'/auth/v1/user'){
      if(init?.method==='PUT'){
        assert.equal(init.headers.Authorization,'Bearer '+token);
        profile.user_metadata.display_name=JSON.parse(init.body).data.display_name;updates++;
      }
      return Response.json(profile);
    }
    if(url.includes('/rest/v1/rpc/muty_member_balance'))return Response.json({plan:'pro',credits:100,remaining:80,used_bytes:0,storage_limit:1000000});
    if(url.includes('/rest/v1/muty_remote_works'))return Response.json([]);
    throw Error('Unexpected network request '+url);
  };
  const client=new Client({name:'plugin-test',version:'1'});
  await client.connect(new StreamableHTTPClientTransport(new URL(publicMcpResource),{
    requestInit:{headers:{Authorization:'Bearer '+token}},
    fetch:async(input,init)=>endpoint.fetch(new Request(input,init)),
  }));
  t.after(()=>client.close());
  const {tools}=await client.listTools();
  const completion=tools.find(tool=>tool.name==='finish_workflow');
  for(const name of ['artwork','artworkAssets','artworkSourceIds','timing'])assert.ok(completion.inputSchema.properties[name]);
  const action=tools.find(tool=>tool.name==='workbench_action');
  assert.deepEqual(action._meta.ui.visibility,['app']);
  for(const name of ['membership','account_profile','workflow_read','workflow_finish','platform_generate'])assert.ok(action.inputSchema.properties.action.enum.includes(name));
  const call=async(action,payload={})=>client.callTool({name:'workbench_action',arguments:{action,payload}});
  const init=await call('studio',{action:'init',args:{}});
  assert.equal(init.isError,undefined,JSON.stringify(init));
  assert.equal(init._meta.connectedUser.email,profile.email);
  assert.equal(init._meta.connectedUser.user_metadata.private_field,undefined);
  const member=await call('membership');
  assert.equal(member._meta.data.plan,'pro');
  assert.equal(member._meta.data.remaining,80);
  const changed=await call('account_profile',{name:'Updated name'});
  assert.equal(changed._meta.data.user_metadata.display_name,'Updated name');
  assert.equal(updates,1);
  const invalid=await call('account_profile',{name:'   '});
  assert.equal(invalid.isError,true);
  assert.equal(invalid._meta.status,400);
  assert.equal(updates,1);
  assert.equal((await call('workflow_finish',{workId:profile.id,jobId:'invalid',revision:0})).isError,true);
  const http=await remote.fetch(new Request('https://design.example.invalid/design/api/remote',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({action:'membership'})}));
  assert.deepEqual(await http.json(),member._meta.data);
  const resource=await client.readResource({uri:'ui://muty-design/studio-v1.html'});
  const {text,_meta}=resource.contents[0];
  assert.match(text,/\/design\/embed.js/);
  assert.equal(_meta.ui.permissions?.microphone,undefined);
  assert.ok(_meta.ui.csp.connectDomains.includes('https://*'),'custom API endpoints must be reachable');
  assert.ok(!_meta.ui.csp.connectDomains.some(origin=>origin.includes('127.0.0.1')));
});

test('cloud plugin uses a Codex-compatible server and discovers OAuth without a manual entry',async()=>{
  const {readFile}=await import('node:fs/promises');
  const root=new URL('../plugins/muty-design/',import.meta.url);
  const manifest=JSON.parse(await readFile(new URL('.codex-plugin/plugin.json',root),'utf8'));
  const {mcpServers}=JSON.parse(await readFile(new URL(manifest.mcpServers,root),'utf8'));
  const server=mcpServers.muty_design;
  assert.deepEqual(Object.keys(server).sort(),['type','url']);
  assert.equal(server.type,'streamable-http');
  const url=new URL(server.url);
  assert.equal(url.protocol,'https:');
  assert.equal(url.pathname,new URL(publicMcpResource).pathname);
  const response=await endpoint.fetch(new Request(publicMcpResource,{method:'POST'}));
  assert.equal(response.status,401);
  assert.match(response.headers.get('www-authenticate'),/resource_metadata="https:\/\/[^"]+\/\.well-known\/oauth-protected-resource\/design\/api\/mcp", scope="openid"/);
});
