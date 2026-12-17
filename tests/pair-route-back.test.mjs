import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routeBack } from '../scripts/pair-route-back.mjs';

// #3651: the pair proof's route back after a candidate's failure. A candidate that still answers (mismatched, unready)
// is first told to stop, which ends what it takes (a page it serves, refused; a write its own era's tab sends after the
// failure, never stored) and lets it finish what it began; then the gateway is routed away from it, and the stop is
// waited for. The old route back killed it first, and a member's page it was rendering was cut and asked of A again
// from the start (1231 ms); a route back that let it run until routed away stored that tab's write after the failure,
// over the one it had acknowledged. A frozen candidate answers nothing, so it is still killed first: a request it holds
// fails at once instead of waiting the whole route back.

/** The steps a route back takes, in order, for a candidate in `states` (its state before, then after, the routing). */
async function steps(/** @type {Array<{Running?:boolean,Paused?:boolean}|null>} */ ...states) {
 const taken=/** @type {string[]} */ ([]);
 const routed=await routeBack({
  state:async()=>{ taken.push('inspect'); return states.shift()??null; },
  route:async()=>{ taken.push('route'); return {routed:true}; },
  kill:async()=>{ taken.push('kill'); },
  drain:async()=>{ taken.push('drain'); },
  stop:async()=>{ taken.push('stop'); },
 });
 assert.deepEqual(routed,{routed:true},'the routing is what the route back answers');
 return taken.filter(step=>step!=='inspect');
}

test('a candidate still answering is told to stop first, routed away from, then waited for', async () => {
 assert.deepEqual(await steps({Running:true},{Running:true}),['drain','route','stop']);
});

test('a frozen candidate is killed first, then routed away from', async () => {
 assert.deepEqual(await steps({Running:true,Paused:true}),['kill','route']);
});

test('a candidate already gone is only routed away from', async () => {
 assert.deepEqual(await steps({Running:false},{Running:false}),['route']);
 assert.deepEqual(await steps(null,null),['route']);
});

test('a candidate that ended while the routing changed is not waited for', async () => {
 assert.deepEqual(await steps({Running:true},{Running:false}),['drain','route']);
});
