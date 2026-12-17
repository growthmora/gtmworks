import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routeBack } from '../scripts/pair-route-back.mjs';

// #3651: the pair proof's route back after a candidate's failure. A candidate that still answers (mismatched, unready)
// is stopped only once the gateway no longer sends it anything, so a page it is answering ends whole; the old route
// back killed it first, and a member's page it was rendering was cut and asked of A again from the start (1231 ms). A
// frozen candidate answers nothing, so it is still killed first: a request it holds fails at once instead of waiting
// the whole route back.

/** The steps a route back takes, in order, for a candidate in `states` (its state before, then after, the routing). */
async function steps(/** @type {Array<{Running?:boolean,Paused?:boolean}|null>} */ ...states) {
 const taken=/** @type {string[]} */ ([]);
 const routed=await routeBack({
  state:async()=>{ taken.push('inspect'); return states.shift()??null; },
  route:async()=>{ taken.push('route'); return {routed:true}; },
  kill:async()=>{ taken.push('kill'); },
  stop:async()=>{ taken.push('stop'); },
 });
 assert.deepEqual(routed,{routed:true},'the routing is what the route back answers');
 return taken.filter(step=>step!=='inspect');
}

test('a candidate still answering is routed away from first, then stopped', async () => {
 assert.deepEqual(await steps({Running:true},{Running:true}),['route','stop']);
});

test('a frozen candidate is killed first, then routed away from', async () => {
 assert.deepEqual(await steps({Running:true,Paused:true}),['kill','route']);
});

test('a candidate already gone is only routed away from', async () => {
 assert.deepEqual(await steps({Running:false},{Running:false}),['route']);
 assert.deepEqual(await steps(null,null),['route']);
});

test('a candidate that ended while the routing changed is not stopped again', async () => {
 assert.deepEqual(await steps({Running:true},{Running:false}),['route']);
});
