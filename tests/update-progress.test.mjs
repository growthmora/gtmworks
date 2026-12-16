import { test } from 'node:test';
import assert from 'node:assert/strict';
import { followRead, measured, outcomeOf, running, stageSteps, turnOf } from '../lib/update-progress.mjs';

// #3098: Update now's progress window, its rules apart from how it is drawn. Every value comes from the state the updater
// on the host writes and /api/install-update answers; nothing is guessed.
const at = '2026-12-13T10:00:00Z';
const state = (fields = {}) => ({ button: true, state: 'updating', version: null, changedAt: at, attempt: 4, stage: null, recovery: null, reason: null, ...fields });

test('a read of an earlier attempt never replaces the attempt the page follows; a later one, or one from an older host, is taken', () => {
 const followed = state({ attempt: 4, stage: { name: 'backup', done: null, total: null, unit: null, at } });
 // The earlier attempt's failure, read late (a read sent before the request was recorded): kept out.
 assert.equal(followRead(followed, state({ attempt: 3, state: 'failed', recovery: 'kept' })), followed);
 const same = state({ attempt: 4, stage: { name: 'install', done: null, total: null, unit: null, at } });
 assert.equal(followRead(followed, same), same);
 const later = state({ attempt: 5, state: 'requested' });
 assert.equal(followRead(followed, later), later);
 // An older host's database has no attempt: its reads are taken as they are.
 const older = { button: true, state: 'updated', version: 'v1.4.0', changedAt: at };
 assert.equal(followRead(followed, older), older);
 assert.equal(followRead(null, same), same);
 // #3168: a restore brings back an older database, whose attempt is lower, in a later generation of the install.
 const restored = state({ generation: 6, attempt: 2, state: 'idle' });
 const before = state({ generation: 5, attempt: 4 });
 assert.equal(followRead(before, restored), restored, 'a later generation is taken, whatever its attempt');
 assert.equal(followRead(restored, before), restored, 'a read of the earlier generation is kept out, even with a higher attempt');
 const stillRestored = state({ generation: 6, attempt: 3, state: 'updating' });
 assert.equal(followRead(restored, stillRestored), stillRestored, 'in one generation, a later attempt is still taken');
 assert.equal(followRead(restored, state({ generation: 6, attempt: 1 })), restored, 'and an earlier one is still kept out');
});

test('the bar is measured only where the host says what it has done of a known total; anything else has no percentage', () => {
 assert.deepEqual(measured(state({ stage: { name: 'start', done: 2, total: 3, unit: 'engines', at } })), { done: 2, total: 3, unit: 'engines', percent: 67 });
 assert.deepEqual(measured(state({ stage: { name: 'check', done: 0, total: 3, unit: 'checks', at } })), { done: 0, total: 3, unit: 'checks', percent: 0 });
 for (const unknown of [state(), state({ stage: { name: 'download', done: null, total: null, unit: null, at } }), state({ state: 'requested' }),
  // A count the host could never send (more done than its total, a unit it has not, no total) is no measure either.
  state({ stage: { name: 'start', done: 4, total: 3, unit: 'engines', at } }), state({ stage: { name: 'start', done: 1, total: 0, unit: 'engines', at } }),
  state({ stage: { name: 'start', done: 1, total: 2, unit: 'minutes', at } }), { button: true, state: 'updating', version: null, changedAt: at }])
  assert.equal(measured(unknown), null, JSON.stringify(unknown));
 // A finished update has no bar: its result says how it ended.
 assert.equal(measured(state({ state: 'updated', stage: { name: 'check', done: 3, total: 3, unit: 'checks', at } })), null);
});

test('the steps show those done, the one now and those to come, only from a stage the host reported', () => {
 assert.deepEqual(stageSteps(state({ stage: { name: 'install', done: null, total: null, unit: null, at } })),
  [['download', 'done'], ['backup', 'done'], ['install', 'now'], ['start', 'next'], ['check', 'next']]);
 assert.deepEqual(stageSteps(state()), [], 'an older host reports no stage: no steps are made up');
 assert.deepEqual(stageSteps(state({ state: 'requested' })), []);
 assert.deepEqual(stageSteps(state({ stage: { name: 'unpacking', done: null, total: null, unit: null, at } })), []);
});

test('waiting for the host and underway are told apart, and only a result ends the update', () => {
 assert.equal(running('requested'), true);
 assert.equal(running('updating'), true);
 for (const done of ['idle', 'updated', 'current', 'failed', undefined]) assert.equal(running(done), false);
});

test('a failure says where it stopped, why, and how the previous version was left, never claiming more than the host said', () => {
 assert.deepEqual(outcomeOf(state({ state: 'updated', version: 'v1.4.0' })), { kind: 'updated', version: 'v1.4.0' });
 assert.deepEqual(outcomeOf(state({ state: 'current', version: 'v1.3.1' })), { kind: 'current', version: 'v1.3.1' });
 assert.deepEqual(outcomeOf(state({ state: 'failed', version: 'v1.3.1', stage: { name: 'backup', done: null, total: null, unit: null, at }, recovery: 'kept', reason: 'space' })),
  { kind: 'failed', version: 'v1.3.1', stage: 'backup', reason: 'space', recovery: 'kept', next: 'retry' });
 assert.deepEqual(outcomeOf(state({ state: 'failed', version: 'v1.3.1', stage: { name: 'start', done: null, total: null, unit: null, at }, recovery: 'restored' })),
  { kind: 'failed', version: 'v1.3.1', stage: 'start', reason: 'start', recovery: 'restored', next: 'retry' });
 assert.deepEqual(outcomeOf(state({ state: 'failed', version: 'v1.3.1', stage: { name: 'check', done: null, total: null, unit: null, at }, recovery: 'unconfirmed', reason: 'interrupted' })),
  { kind: 'failed', version: 'v1.3.1', stage: 'check', reason: 'interrupted', recovery: 'unconfirmed', next: 'repair' });
 // An older host says nothing of how it ended: the previous version is not claimed back, and the stage is unknown.
 assert.deepEqual(outcomeOf({ button: true, state: 'failed', version: 'v1.3.1', changedAt: at }),
  { kind: 'failed', version: 'v1.3.1', stage: null, reason: 'unknown', recovery: 'unconfirmed', next: 'repair' });
 // #3411: an update that stayed on its new release's files is finished by the updater itself: nothing to ask of anyone.
 assert.deepEqual(outcomeOf(state({ state: 'failed', version: 'main@sha256:57a47be5', stage: { name: 'install', done: null, total: null, unit: null, at }, recovery: 'unconfirmed', reason: 'unfinished' })),
  { kind: 'failed', version: 'main@sha256:57a47be5', stage: 'install', reason: 'unfinished', recovery: 'unconfirmed', next: 'finish' });
 assert.equal(outcomeOf(state()), null);
 assert.equal(outcomeOf(state({ state: 'idle' })), null);
});

// #3409: the toast says an update's turn, once each: when one starts and when it ends, seen from what the page followed.
test('an update\'s turn is when it starts and when it ends, and nothing else', () => {
 const idle = state({ state: 'idle' }), asked = state({ state: 'requested', attempt: 2 }), updating = state({ state: 'updating', attempt: 2 });
 const updated = state({ state: 'updated', attempt: 2 }), failed = state({ state: 'failed', attempt: 2 });
 assert.equal(turnOf(idle, asked), 'started');
 assert.equal(turnOf(idle, updating), 'started');
 assert.equal(turnOf(asked, updating), null, 'still the same update');
 assert.equal(turnOf(updating, updating), null);
 assert.equal(turnOf(updating, updated), 'updated');
 assert.equal(turnOf(asked, updated), 'updated');
 assert.equal(turnOf(updating, failed), 'failed');
 assert.equal(turnOf(updating, state({ state: 'current', attempt: 2 })), 'current');
 // The first read of a page is no turn: what happened before it came is the dot's to say.
 assert.equal(turnOf(undefined, updating), null);
 assert.equal(turnOf(null, failed), null);
 assert.equal(turnOf(updated, updated), null);
 assert.equal(turnOf(failed, idle), null);
 // An automatic update writes no running state: the page reads idle, then how it ended, recorded later (CodeRabbit, #3434).
 const later = '2026-12-13T11:00:00Z';
 assert.equal(turnOf(idle, state({ state: 'updated', changedAt: later })), 'updated');
 assert.equal(turnOf(updated, state({ state: 'failed', changedAt: later })), 'failed');
 assert.equal(turnOf(state({ state: 'updated', changedAt: later }), state({ state: 'updated', changedAt: later })), null, 'the same outcome read again');
});
