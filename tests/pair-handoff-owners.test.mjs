import { test } from 'node:test';
import assert from 'node:assert/strict';
import { caught, distinctBuilds, exclusiveControl, judgeAgain, noExposure, oneOwner, overall, quietStartup, refusedRequests } from '../scripts/pair-handoff-verdict.mjs';

// #3523 and #3525: the checks the pair handoff proof judges its owners and its open tabs by, each with a passing
// control, the broken counterexample it catches, and a missing observation it never reads as a pass.

test('a quiet start passes; a connection, a request or a write at start fails; a start not sampled is inconclusive', () => {
  const reads = [{ at: 30, what: 'GET /c/<slug>/home', method: 'GET' }];
  assert.equal(quietStartup({ sampled: 80, effects: [], privateReads: reads }).verdict, 'pass');
  assert.equal(quietStartup({ sampled: 80, effects: [{ at: 4, what: 'gtmworks-engine-first:9119', kind: 'connection' }] }).verdict, 'fail', 'a resumed Turn\'s socket');
  assert.equal(quietStartup({ sampled: 80, effects: [{ at: 4, what: 'POST /rest/v1/rpc/x', kind: 'request' }] }).verdict, 'fail', 'a write at start');
  assert.equal(quietStartup({ sampled: 80, effects: [], privateReads: [{ at: 30, what: 'PATCH /rest/v1/people', method: 'PATCH' }] }).verdict, 'fail', 'a private check that wrote');
  assert.equal(quietStartup({ sampled: 0, effects: [] }).verdict, 'inconclusive', 'missing observation');
  assert.equal(caught(quietStartup({ sampled: 80, effects: [{ at: 4, what: 'gtmworks-engine-first:9119', kind: 'connection' }] })).verdict, 'pass');
});

test('one owner per identifier passes; a dual delivery, a misrouted one, a duplicate or a lost effect fails; an unobserved one is inconclusive', () => {
  const control = [{ id: 'turn-1', owner: 'web', destinations: ['web'], effects: 1 }, { id: 'job-1', owner: 'worker', destinations: ['worker'], effects: 1 }];
  assert.equal(oneOwner(control).verdict, 'pass');
  assert.equal(oneOwner([...control, { id: 'callback-1', owner: 'web', destinations: ['web', 'second owner'], effects: 1 }]).verdict, 'fail', 'dual delivery');
  assert.equal(oneOwner([...control, { id: 'callback-2', owner: 'web', destinations: ['page'], effects: 0 }]).verdict, 'fail', 'routed to the page process');
  assert.equal(oneOwner([...control, { id: 'mail-1', owner: 'plan-board', destinations: ['plan-board'], effects: 2 }]).verdict, 'fail', 'dual effect');
  assert.equal(oneOwner([...control, { id: 'job-2', owner: 'worker', destinations: ['worker'], effects: 0 }]).verdict, 'fail', 'reached its owner, its effect lost');
  assert.equal(oneOwner([...control, { id: 'timer-1', owner: 'worker', destinations: [], effects: null }]).verdict, 'inconclusive', 'missing observation');
  assert.equal(oneOwner([]).verdict, 'inconclusive');
  assert.equal(oneOwner([...control, { id: 'callback-3', owner: 'web', destinations: ['web'], effects: NaN }]).verdict, 'inconclusive', 'a count that failed to read');
  assert.equal(oneOwner([...control, { id: 'callback-4', owner: 'web', destinations: ['web'], effects: 0.5 }]).verdict, 'inconclusive', 'no whole count');
});

test('exclusive Screen control: one holder, a refused second claim and the page process refusing pass; two holders or a socket on the page process fail; a claim not seen is inconclusive', () => {
  assert.equal(exclusiveControl({ holders: ['Owner'], secondClaim: 'refused', lease: 'human', pageProcess: 421 }).verdict, 'pass');
  assert.equal(exclusiveControl({ holders: ['Owner', 'Member'], secondClaim: 'granted', lease: 'human' }).verdict, 'fail', 'dual claim');
  assert.equal(exclusiveControl({ holders: ['Owner'], secondClaim: 'granted', lease: 'human', pageProcess: 421 }).verdict, 'fail');
  assert.equal(exclusiveControl({ holders: ['Owner'], secondClaim: 'refused', lease: 'human', pageProcess: 101 }).verdict, 'fail', 'a Screen socket opened on the page process');
  assert.equal(exclusiveControl({ holders: ['Owner'], secondClaim: 'refused', lease: 'human', pageProcess: null }).verdict, 'inconclusive', 'the page process\'s answer unread');
  assert.equal(exclusiveControl({ holders: ['Owner'], secondClaim: null, lease: 'human', pageProcess: 421 }).verdict, 'inconclusive', 'missing observation');
  assert.equal(exclusiveControl({ holders: [], secondClaim: 'refused', lease: null, pageProcess: 421 }).verdict, 'inconclusive');
});

test('build identities: distinct ones pass; a shared or a missing one fails; one build alone decides nothing', () => {
  assert.equal(distinctBuilds([{ name: 'A', identity: 'g1' }, { name: 'A again', identity: 'g2' }, { name: 'B', identity: 'g3' }]).verdict, 'pass');
  assert.equal(distinctBuilds([{ name: 'A', identity: 'g1' }, { name: 'A again', identity: 'g1' }]).verdict, 'fail');
  assert.equal(distinctBuilds([{ name: 'A', identity: 'g1' }, { name: 'B', identity: null }]).verdict, 'fail');
  assert.equal(distinctBuilds([{ name: 'A', identity: 'g1' }]).verdict, 'inconclusive');
});

test('no key exposed: places read and clean pass; a found key fails; a place not read is inconclusive', () => {
  assert.equal(noExposure([{ place: 'client files', found: false }, { place: 'logs', found: false }]).verdict, 'pass');
  assert.equal(noExposure([{ place: 'client files', found: false }, { place: 'image metadata', found: true }]).verdict, 'fail');
  assert.equal(noExposure([{ place: 'client files', found: false }, { place: 'logs', found: null }]).verdict, 'inconclusive');
  assert.equal(noExposure([]).verdict, 'inconclusive');
});

test('fail closed: refused requests pass; one answered by another build fails; an error is inconclusive', () => {
  assert.equal(refusedRequests([{ what: 'unknown identity', status: 421 }, { what: 'retired build', status: 421 }]).verdict, 'pass');
  assert.equal(refusedRequests([{ what: 'unknown identity', status: 200 }]).verdict, 'fail');
  assert.equal(refusedRequests([{ what: 'unknown identity', status: 'ECONNRESET' }]).verdict, 'inconclusive');
  assert.equal(refusedRequests([]).verdict, 'inconclusive');
});

test('replay judges the new checks again from their observations, and a caught broken one is no reason for no-go', () => {
  const evidence = { observations: {
    owners: { check: 'oneOwner', args: [[{ id: 'callback-1', owner: 'web', destinations: ['web'], effects: 1 }]] },
    'broken fixture: dual': { check: 'oneOwner', args: [[{ id: 'callback-1', owner: 'web', destinations: ['web', 'second owner'], effects: 1 }]], expect: 'fail' },
  } };
  const verdicts = judgeAgain(evidence, []);
  assert.equal(verdicts.owners.verdict, 'pass');
  assert.equal(verdicts['broken fixture: dual'].verdict, 'pass');
  assert.equal(overall(verdicts), 'go');
});
