import fs from 'node:fs/promises';
import {runtimeFile,pluginRoot} from '../server/paths.js';
try {
 const runtime=JSON.parse(await fs.readFile(runtimeFile,'utf8'));
 const response=await fetch(`http://127.0.0.1:${runtime.port}/health`,{headers:{Authorization:`Bearer ${runtime.token}`},signal:AbortSignal.timeout(3000)});
 if(!response.ok)throw Error('服务连接已过期');
 const info=await response.json();
 if(info.sourceRoot!==pluginRoot){console.error('当前服务不是本源码版本。请在源码目录运行 npm run dev，并用它输出的地址测试。');process.exitCode=1;}
 else console.log('已确认正在运行源码：'+info.sourceRoot);
} catch(error){console.error('无法确认源码服务：'+error.message);process.exitCode=1;}
