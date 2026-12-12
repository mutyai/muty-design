import fs from 'node:fs/promises';
import {runtimeFile,pluginRoot} from '../server/paths.js';
try {
 const runtime=JSON.parse(await fs.readFile(runtimeFile,'utf8'));
 const response=await fetch(`http://127.0.0.1:${runtime.port}/health`,{headers:{Authorization:`Bearer ${runtime.token}`},signal:AbortSignal.timeout(3000)});
 if(!response.ok)throw Error('The service connection has expired');
 const info=await response.json();
 if(info.sourceRoot!==pluginRoot){console.error('The running service does not match this checkout. Run npm run dev from this directory and test the URL it prints.');process.exitCode=1;}
 else console.log('Verified running checkout: '+info.sourceRoot);
} catch(error){console.error('Could not verify the running checkout: '+error.message);process.exitCode=1;}
