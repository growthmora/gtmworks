import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accessUnchanged, blindness, caught, coherentPairs, continuity, exactlyOnce, judgeAgain, liveEvents, missedFixtures, noCandidateEffects, noForcedNavigation, overall, requiredChecks, routingGate, sameOwners, unexercised } from '../scripts/pair-handoff-verdict.mjs';

// #3502: every invariant of the isolated pair handoff proof has a passing control and a deliberately broken
// counterexample its check catches, on bounded fixtures from one fixed seed, so the checks the live run judges by are
// shown to fail when they should (scripts/pair-handoff-verdict.mjs). The live run's own broken fixtures are in
// scripts/check-install-pair-handoff.mjs.
const seed=3502;
/** mulberry32: the same stream of numbers in [0,1) for the same seed. */
const random=(state=>()=>{ state|=0; state=state+0x6d2b79f5|0; let t=Math.imul(state^state>>>15,1|state); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; })(seed);
const window={from:0,to:10000};
const limits={cadence:100,blindLimit:1000};
/** A probe every 100 ms (with up to 20 ms of jitter) answering in 5 to 25 ms. */
const probe=()=>Array.from({length:100},(_,index)=>{ const at=index*100+Math.floor(random()*20); return {at,end:at+5+Math.floor(random()*20),ok:true,status:200,identity:'A'}; });
/** The smallest complete run: one passing observation of every required check, the completion marker among them, and
 * one caught broken fixture. */
const complete=()=>({ observations: {
  'the run reached its end': { check: 'ranToEnd', args: [true] },
  continuity: { check: 'continuity', args: [[0, 100, 200].map(at => ({ at, end: at + 10, ok: true })), { from: 0, to: 200 }, { cadence: 100, blindLimit: 1000 }] },
  pairs: { check: 'coherentPairs', args: [[{ at: 0, identity: 'A' }], [{ from: 0, identities: ['A'] }]] },
  control: { check: 'exactlyOnce', args: [[{ key: 'saved', count: 1 }]] },
  stream: { check: 'liveEvents', args: [['a'], ['a']] },
  tab: { check: 'noForcedNavigation', args: [{ opened: 'm', now: 'm', moved: true }] },
  owners: { check: 'sameOwners', args: [{ worker: 'w@1' }, { worker: 'w@1' }] },
  warm: { check: 'noCandidateEffects', args: [[], 40] },
  access: { check: 'accessUnchanged', args: [[{ what: 'private board', before: 404, after: 404 }]] },
  gate: { check: 'routingGate', args: [[{ what: 'ready, pinned', expected: 'accepted', routed: true }]] },
  'broken fixture: duplicate effect': { check: 'exactlyOnce', args: [[{ key: 'twice', count: 2 }]], expect: 'fail' },
} });

test('continuity: a steady probe passes; an error, a closed connection, a gap or a probe that ran too seldom does not', () => {
  const steady=probe();
  assert.equal(continuity(steady,window,limits).verdict,'pass');
  assert.ok(blindness(steady,window).longestBlind<200);
  const failed=steady.map((sample,index)=>index===40?{...sample,ok:false,status:502}:sample);
  assert.equal(continuity(failed,window,limits).verdict,'fail');
  const closed=steady.map((sample,index)=>index===41?{...sample,closed:true}:sample);
  assert.equal(continuity(closed,window,limits).verdict,'fail');
  // A service gap: three seconds with no answer at all (the gateway paused), no sample failing.
  const gap=steady.filter(sample=>sample.at<4000||sample.at>7000);
  const judged=continuity(gap,window,limits);
  assert.equal(judged.verdict,'fail');
  assert.ok(Number(judged.longestBlind)>=3000);
  // The tail counts: a probe that stopped answering before the window ended left it blind until the end.
  assert.equal(continuity(steady.filter(sample=>sample.at<8000),window,limits).verdict,'fail');
  assert.equal(continuity(steady.filter((_,index)=>index%10===0),window,limits).verdict,'inconclusive');
  assert.equal(continuity([],window,limits).verdict,'inconclusive');
});

test('coherent pairs: one allowed generation with its own assets passes; a mixed pair, a wrong generation or a missing asset fails', () => {
  const allowed=at=>at<5000?['A']:['B'];
  const visits=[{at:1000,identity:'A',assets:[{identity:'A',status:200}]},{at:6000,identity:'B',assets:[{identity:'B',status:200}]}];
  assert.equal(coherentPairs(visits,allowed).verdict,'pass');
  assert.equal(coherentPairs([...visits,{at:7000,identity:'B',assets:[{identity:'A',status:200}]}],allowed).verdict,'fail','mixed pair');
  assert.equal(coherentPairs([...visits,{at:7000,identity:'B',assets:[{identity:null,status:404}]}],allowed).verdict,'fail','asset missing');
  assert.equal(coherentPairs([...visits,{at:7000,identity:'A'}],allowed).verdict,'fail','old generation after the commit');
  assert.equal(coherentPairs([...visits,{at:7000,identity:null}],allowed).verdict,'fail','unknown generation');
  assert.equal(coherentPairs([],allowed).verdict,'inconclusive');
});

test('exactly once: each effect read back once passes; a lost write or a duplicated one fails', () => {
  const effects=[{key:'comment',count:1},{key:'move',count:1},{key:'agent-event',count:1}];
  assert.equal(exactlyOnce(effects).verdict,'pass');
  assert.equal(exactlyOnce([...effects,{key:'retried comment',count:2}]).verdict,'fail');
  assert.equal(exactlyOnce([...effects,{key:'description',count:0}]).verdict,'fail');
  assert.equal(exactlyOnce([...effects,{key:'unread',count:null}]).verdict,'inconclusive');
});

test('live events: every one once and in order passes; a missing, doubled or reordered event fails', () => {
  assert.equal(liveEvents(['a','b','c'],['a','x','b','c']).verdict,'pass');
  assert.equal(liveEvents(['a','b','c'],['a','c']).verdict,'fail');
  assert.equal(liveEvents(['a','b'],['a','b','b']).verdict,'fail');
  assert.equal(liveEvents(['a','b'],['b','a']).verdict,'fail');
  assert.equal(liveEvents([],[]).verdict,'inconclusive');
});

test('no forced navigation, single owners, no candidate effects and unchanged access each catch their broken case', () => {
  assert.equal(noForcedNavigation({opened:'m1',now:'m1'}).verdict,'pass');
  assert.equal(noForcedNavigation({opened:'m1',now:null}).verdict,'inconclusive');
  assert.equal(noForcedNavigation({opened:'m1',now:''}).verdict,'fail');
  const owners={gateway:'g@1',engine:'e@1',worker:'w@1'};
  assert.equal(sameOwners(owners,{...owners}).verdict,'pass');
  assert.equal(sameOwners(owners,{...owners,worker:'w2@2'}).verdict,'fail');
  assert.equal(sameOwners(owners,{...owners,engine:null}).verdict,'inconclusive');
  assert.equal(noCandidateEffects([],20).verdict,'pass');
  assert.equal(noCandidateEffects([{remote:'engine:9119',purpose:'engine'}],20).verdict,'fail');
  assert.equal(noCandidateEffects([],0).verdict,'inconclusive');
  assert.equal(accessUnchanged([{what:'other board',before:404,after:404}]).verdict,'pass');
  assert.equal(accessUnchanged([{what:'other board',before:404,after:200}]).verdict,'fail');
  assert.equal(accessUnchanged([]).verdict,'inconclusive');
});

test('a run is go only when every invariant passed, and a recorded observation is judged again from itself', () => {
  assert.equal(overall({a:{verdict:'pass',reason:''},b:{verdict:'pass',reason:''}}),'go');
  assert.equal(overall({a:{verdict:'pass',reason:''},b:{verdict:'inconclusive',reason:''}}),'inconclusive');
  assert.equal(overall({a:{verdict:'fail',reason:''},b:{verdict:'inconclusive',reason:''}}),'no-go');
  assert.equal(overall({}),'inconclusive');
  // The evidence file holds each check's own observations; a verdict written into it that its observations do not bear
  // out is judged again from them, not trusted.
  const evidence={observations:{owners:{check:'sameOwners',args:[{worker:'w@1'},{worker:'w2@2'}],verdict:'pass'}}};
  assert.equal(judgeAgain(evidence).owners.verdict,'fail');
});

// An invariant the isolated install cannot exercise (no Screen, no queued job) is never read as a pass: it keeps the
// whole verdict from saying go.
test('an unexercised invariant is inconclusive and holds the whole verdict back from go', () => {
  const missing = unexercised('the install runs no Screen');
  assert.equal(missing.verdict, 'inconclusive');
  assert.equal(overall({ continuity: { verdict: 'pass' }, screen: missing }), 'inconclusive');
  assert.equal(overall({ screen: missing, broken: { verdict: 'fail' } }), 'no-go');
});

// The routing gate: a ready, pinned candidate accepted and an unready one or a broken pin refused passes; a refused
// attempt that routed anyway, or an accepted one that did not, fails; an attempt not read is inconclusive.
test('routing gate: each attempt decided as it should be, or the gate failed', () => {
  const control = [{ what: 'ready, pinned', expected: 'accepted', routed: true }, { what: 'unready', expected: 'refused', routed: false }, { what: 'pin broken', expected: 'refused', routed: false }];
  assert.equal(routingGate(control).verdict, 'pass');
  assert.equal(routingGate([...control.slice(0, 2), { what: 'pin broken', expected: 'refused', routed: true }]).verdict, 'fail');
  assert.equal(routingGate([{ what: 'unready', expected: 'refused', routed: null }]).verdict, 'inconclusive');
  assert.equal(routingGate([]).verdict, 'inconclusive');
});

// A broken fixture passes when its check caught it and fails when it went through, so a caught negative never makes a
// run no-go and a missed one always does; the area's --fixtures gate names every missed one.
test('broken fixtures: caught is a pass, missed is a fail, and a run names the missed ones', () => {
  assert.equal(caught(exactlyOnce([{ key: 'doubled', count: 2 }])).verdict, 'pass');
  assert.equal(caught(exactlyOnce([{ key: 'doubled', count: 1 }])).verdict, 'fail');
  assert.equal(caught(exactlyOnce([{ key: 'unread', count: null }])).verdict, 'inconclusive');
  assert.equal(caught(continuity([{ at: 0, ok: true }, { at: 100, ok: false }, { at: 200, ok: false }, { at: 300, ok: true }], { from: 0, to: 300 }, { cadence: 100, blindLimit: 1000 })).longestBlind, 300, 'what the check saw stays with the verdict');
  const evidence = complete();
  evidence.observations['broken fixture: lost write'] = { check: 'exactlyOnce', args: [[{ key: 'kept anyway', count: 1 }]], expect: 'fail' };
  assert.deepEqual(missedFixtures(evidence), ['broken fixture: lost write']);
  assert.equal(overall(judgeAgain(evidence)), 'no-go');
  evidence.observations['broken fixture: lost write'].args = [[{ key: 'rewound', count: 0 }]];
  assert.deepEqual(missedFixtures(evidence), []);
  assert.equal(overall(judgeAgain(evidence)), 'go', 'every control passed and every fixture caught');
});

// A board stream that delivered every move but closed inside its window fails; one that closed after it does not.
// A run an error cut short is inconclusive however well its recorded observations went, so it is never go.
test('a stream closed inside its window fails, and a run cut short is never go', () => {
  const window = { from: 1000, to: 9000 };
  assert.equal(liveEvents(['a', 'b'], ['a', 'b'], { closedAt: 5000, window }).verdict, 'fail');
  assert.equal(liveEvents(['a', 'b'], ['a', 'b'], { closedAt: 9500, window }).verdict, 'pass');
  assert.equal(liveEvents(['a', 'b'], ['a', 'b'], { closedAt: null, window }).verdict, 'pass');
  const partial = complete();
  partial.observations['the run reached its end'].args = [false];
  assert.equal(overall(judgeAgain(partial)), 'inconclusive');
  partial.observations['the run reached its end'].args = [true];
  assert.equal(overall(judgeAgain(partial)), 'go');
  partial.observations['the run reached its end'].args = [false];
  partial.observations.owners = { check: 'sameOwners', args: [{ worker: 'w@1' }, { worker: 'w@2' }] };
  assert.equal(overall(judgeAgain(partial)), 'no-go', 'a failure partial evidence already proves stays no-go');
});

// A failure seen is never hidden: an outage in a sparse window, a duplicate beside an unread effect. A move that never
// happened, and a read that errored instead of denying, prove nothing, so they are inconclusive, not passes.
test('a seen failure is never hidden, and what was not exercised is never a pass', () => {
  const sparse = [{ at: 0, end: 50, ok: true }, { at: 900, end: 950, ok: false, status: 502 }];
  assert.equal(continuity(sparse, { from: 0, to: 1000 }, { cadence: 100, blindLimit: 1000 }).verdict, 'fail');
  assert.equal(continuity(sparse.slice(0, 1), { from: 0, to: 1000 }, { cadence: 100, blindLimit: 1000 }).verdict, 'inconclusive');
  const mixed = exactlyOnce([{ key: 'comment', count: 2 }, { key: 'move', count: null }]);
  assert.equal(mixed.verdict, 'fail');
  assert.deepEqual(mixed.unread, ['move']);
  assert.equal(noForcedNavigation({ opened: 'm', now: 'm', moved: false }).verdict, 'inconclusive');
  assert.equal(noForcedNavigation({ opened: 'm', now: 'm', moved: true }).verdict, 'pass');
  assert.equal(accessUnchanged([{ what: 'private board', before: 404, after: 500 }]).verdict, 'inconclusive');
  assert.equal(accessUnchanged([{ what: 'private board', before: 404, after: 404 }]).verdict, 'pass');
  assert.equal(accessUnchanged([{ what: 'private board', before: 404, after: 200 }]).verdict, 'fail');
});

// Replay never passes evidence with observations left out: without the completion marker, any required check or any
// broken fixture it is inconclusive, naming what is missing, and a failure the file does hold stays no-go.
test('replay requires the completion marker, every required check and a broken fixture', () => {
  assert.equal(overall(judgeAgain(complete())), 'go');
  for (const check of requiredChecks) {
    const evidence = complete();
    for (const [name, found] of Object.entries(evidence.observations)) if (found.check === check && !found.expect) delete evidence.observations[name];
    const verdicts = judgeAgain(evidence);
    assert.equal(verdicts[`missing: ${check}`]?.verdict, 'inconclusive', check);
    assert.equal(overall(verdicts), 'inconclusive', check);
  }
  const unbroken = complete();
  delete unbroken.observations['broken fixture: duplicate effect'];
  assert.equal(overall(judgeAgain(unbroken)), 'inconclusive');
  const failing = { observations: { owners: { check: 'sameOwners', args: [{ worker: 'w@1' }, { worker: 'w@2' }] } } };
  assert.equal(overall(judgeAgain(failing)), 'no-go', 'missing observations never hide a recorded failure');
  assert.equal(overall(judgeAgain({})), 'inconclusive');
});
