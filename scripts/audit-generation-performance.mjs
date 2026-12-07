import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

// Do not mix different illustration counts, retries or cached exports into the
// cold-generation speedup. Report the external critical path independently.
export function auditGenerationPerformance({baselineMs,comparableColdMs,latest,nativeToolCapabilities}){
 for(const value of [baselineMs,comparableColdMs,latest.elapsedMs,latest.nativeMs])if(!Number.isFinite(value)||value<=0)throw Error('Positive measured timings are required');
 if(latest.nativeMs>latest.elapsedMs)throw Error('Native timing cannot exceed the full run');
 if(latest.status!=='completed')throw Error('A failed attempt is not a successful performance sample');
 const targetMs=baselineMs/10,overheadMs=latest.elapsedMs-latest.nativeMs;
 return {
  baselineMs,targetSpeedup:10,targetMs,
  comparableWorkload:{elapsedMs:comparableColdMs,speedup:baselineMs/comparableColdMs,tenfoldAchieved:comparableColdMs<=targetMs},
  latestWorkload:{profile:latest.profile||'unspecified',workId:latest.workId,elapsedMs:latest.elapsedMs,nativeMs:latest.nativeMs,overheadMs,pluginFraction:overheadMs/latest.elapsedMs,nativeFraction:latest.nativeMs/latest.elapsedMs},
  ...(nativeToolCapabilities?{nativeToolCapabilities}:{}),
  lowerBound:{zeroPluginOverheadMs:latest.nativeMs,zeroPluginOverheadWouldMeetTarget:latest.nativeMs<=targetMs,nativeBudgetAtCurrentOverheadMs:Math.max(0,targetMs-overheadMs)},
  conclusion:latest.nativeMs>targetMs?'Current native image call alone exceeds the entire tenfold latency budget; plugin-only changes cannot make this measured run meet it.':'This sample leaves a possible latency budget; repeat comparable successful cold runs before claiming tenfold improvement.',
 };
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 const args=Object.fromEntries(process.argv.slice(2).map(a=>{const i=a.indexOf('=');return [a.slice(2,i),a.slice(i+1)];}));
 if(!args.input||!args.output)throw Error('Use --input=/absolute/measurements.json --output=/absolute/audit.json');
 const input=JSON.parse(await fs.readFile(args.input,'utf8')),result=auditGenerationPerformance(input);await fs.writeFile(args.output,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
}
