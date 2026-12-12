// Runs the same named tool and persisted Agent Loop used by the card. No canvas
// JSON, cached generated images, or fake model responses are supplied.
import fs from 'node:fs/promises';
import path from 'node:path';
import {z} from 'zod';
import {agentTools} from '../server/agent-tools.js';
import {action} from '../server/service.js';
import {quickDesignFixture} from '../test/quick-design-fixture.js';
const reference=process.argv.find(a=>a.startsWith('--reference='))?.slice(12);
const prepared=process.argv.includes('--prepared');
const resume=process.argv.find(a=>a.startsWith('--resume='))?.slice(9);
const started=Date.now();
const call=async(name,args)=>{const tool=agentTools.find(t=>t.name===name);return tool.run(z.object(tool.inputSchema).parse(args),action);};
const attachments=!resume&&reference?(await call('stage_attachments',{paths:[reference]})).attachments.map(a=>a.id):[];
const task=resume?await call('retry_creation_task',{taskId:resume}):await call('create_design',{prompt:'Using the attached hand-painted home watercolor as a style reference, create a three-page editable Xiaohongshu post promoting MacBook. Use cream paper, dark blue handwritten headings, yellow-green highlights, and a binder-page border. Show how MacBook brings inspiration into daily life: a cover, three reasons to like it, and scenes for learning, working, and creating. Keep headings, body text, and decorations independently editable. Use separate, detailed watercolor artwork and avoid flattening an entire page into an AI image. Do not invent models, prices, or specifications.',pageCount:3,attachments,export:true,...(prepared?{designPlan:quickDesignFixture}:{})});
console.log(JSON.stringify({taskId:task.id,prepared,elapsedMs:Date.now()-started}));
let latest,previous;
do{
 await new Promise(r=>setTimeout(r,500));latest=await call('get_creation_task',{taskId:task.id,waitSeconds:0});
 const state=JSON.stringify({phase:latest.phase,status:latest.status,progress:latest.progress?.phase});if(state!==previous){console.log(JSON.stringify({elapsedMs:Date.now()-started,...JSON.parse(state)}));previous=state;}
}while(latest.status==='running');
const work=latest.projectId?await call('get_work',{workId:latest.projectId}):null;
const report={startedAt:new Date(started).toISOString(),prepared,elapsedMs:Date.now()-started,task:latest,work};
await fs.writeFile(path.join(process.env.CONTENT_STUDIO_HOME,resume?'benchmark-resumed.json':prepared?'benchmark-prepared.json':'benchmark-automatic.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify({status:latest.status,elapsedMs:report.elapsedMs,timing:work?.job?.timing,exportPath:latest.exportPath,error:latest.error}));
if(latest.status!=='completed')process.exitCode=1;
