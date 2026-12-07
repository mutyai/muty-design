import test from 'node:test';
import assert from 'node:assert/strict';
import {auditGenerationPerformance} from '../scripts/audit-generation-performance.mjs';

test('tenfold audit keeps comparable work and the native critical path separate',()=>{
 const result=auditGenerationPerformance({baselineMs:301122,comparableColdMs:63009,latest:{status:'completed',elapsedMs:59066,nativeMs:53327}});
 assert.equal(result.comparableWorkload.tenfoldAchieved,false);assert.equal(result.lowerBound.zeroPluginOverheadWouldMeetTarget,false);assert.equal(result.latestWorkload.overheadMs,5739);assert.ok(Math.abs(result.targetMs-30112.2)<.001);assert.ok(Math.abs(result.lowerBound.nativeBudgetAtCurrentOverheadMs-24373.2)<.001);
});
test('failed attempts and inconsistent timings cannot pass a performance audit',()=>{
 assert.throws(()=>auditGenerationPerformance({baselineMs:301122,comparableColdMs:63009,latest:{status:'failed',elapsedMs:29000,nativeMs:24000}}),/failed/);
 assert.throws(()=>auditGenerationPerformance({baselineMs:301122,comparableColdMs:63009,latest:{status:'completed',elapsedMs:20000,nativeMs:24000}}),/exceed/);
});
