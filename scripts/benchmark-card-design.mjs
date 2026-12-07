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
const task=resume?await call('retry_creation_task',{taskId:resume}):await call('create_design',{prompt:'参考附件家居水彩手绘风格，做三页可编辑的小红书MacBook宣传图文。奶油白纸、深蓝手写标题、黄绿荧光笔、活页本边框。主题为MacBook把灵感带进日常，封面、喜欢它的三个理由、学习工作创作三种场景。标题正文与装饰独立可编辑；不使用整页AI图替代设计。保留精致水彩插画，不编造型号、价格或产品参数。',pageCount:3,attachments,export:true,...(prepared?{designPlan:quickDesignFixture}:{})});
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
