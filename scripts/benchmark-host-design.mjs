import fs from 'node:fs/promises';
import path from 'node:path';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {quickDesignFixture} from '../test/quick-design-fixture.js';
import {efficientDesignFixture} from '../test/efficient-design-fixture.js';
const args=Object.fromEntries(process.argv.slice(2).map(a=>{const i=a.indexOf('=');return [a.slice(2,i),a.slice(i+1)];}));
const stateFile=args.state;if(!stateFile)throw Error('--state is required');
const client=new Client({name:'native-host-performance-check',version:'1'});
const started=Date.now();
await client.connect(new StdioClientTransport({command:process.execPath,args:[path.join(args.plugin,'server/mcp.js')],stderr:'pipe',env:{...process.env}}));
const call=async(name,arguments_)=>{const r=await client.callTool({name,arguments:arguments_});if(r.isError)throw Error(r.content.find(c=>c.type==='text')?.text);return r.structuredContent?.data||r.structuredContent;};
try{
 if(args.mode==='start'){
  const designPlan=args.plan?JSON.parse(await fs.readFile(args.plan,'utf8')):args.layout==='efficient'?efficientDesignFixture:quickDesignFixture;
  const task=await call('create_design',{prompt:args.prompt||'Use the hand-painted home watercolor as a reference for a three-page editable MacBook promotion. Use cream paper, dark blue handwritten headings, yellow-green highlights, and a binder-page border. Keep the watercolor artwork separate and the text and decorations editable.',pageCount:designPlan.pages.length,attachments:args.reference?[args.reference]:[],designPlan,artworkMode:'agent',export:true});
  let t;do{t=await call('get_creation_task',{taskId:task.id,waitSeconds:1});if(t.status!=='running')throw Error(t.error||'task ended before artwork');}while(t.progress?.phase!=='awaiting-assets');
  const state={startedAt:new Date(started).toISOString(),taskId:task.id,workId:t.workId,assetRequest:t.progress.assetRequest,readyMs:Date.now()-started};await fs.writeFile(stateFile,JSON.stringify(state,null,2));console.log(JSON.stringify(state));
 }else{
  const state=JSON.parse(await fs.readFile(stateFile,'utf8'));await call('provide_design_artwork',{workId:state.workId,requestId:state.assetRequest.requestId,imagePath:args.image});
  let t;do{t=await call('get_creation_task',{taskId:state.taskId,waitSeconds:1});}while(t.status==='running');
  const work=await call('get_work',{workId:state.workId});const result={...state,finishedAt:new Date().toISOString(),elapsedMs:Date.now()-Date.parse(state.startedAt),status:t.status,error:t.error,timing:work.job?.timing,exportPath:t.exportPath};await fs.writeFile(stateFile,JSON.stringify(result,null,2));console.log(JSON.stringify(result));if(t.status!=='completed')process.exitCode=1;
 }
}finally{await client.close();}
