import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shownState, watchedRun } from '../lib/live-runs.ts';

// #3194: a Turn the Engine holds in its retry of a provider's usage limit is not thinking: the open chat's Run reads its
// own phase, and every face of the Agent shows it.
const open = { waitsOnPerson: false, working: true, stepped: false, failed: false, asking: false };

test('a Run that reports the Engine\'s rate-limit retry reads waiting on a usage limit, not thinking', () => {
 assert.equal(watchedRun({ ...open, wait: 'rate limited — resets in ~18h 54m, retrying in 600s (attempt 1/3)' }), 'limited');
 // After a step too: the limit holds the Turn until the Engine's retry.
 assert.equal(watchedRun({ ...open, stepped: true, wait: 'Rate limited — retrying in 600s (attempt 2/3)' }), 'limited');
});

test('any other wait, or none, is the Run thinking before its first step and working after it', () => {
 assert.equal(watchedRun({ ...open, wait: 'provider overloaded — retrying in 30s' }), 'thinking');
 assert.equal(watchedRun({ ...open, wait: '' }), 'thinking');
 assert.equal(watchedRun({ ...open, stepped: true }), 'working');
});

test('a closed Run ended well, or any other way, and one waiting on its person has ended for the face', () => {
 assert.equal(watchedRun({ ...open, working: false }), 'well');
 assert.equal(watchedRun({ ...open, working: false, failed: true }), 'ended');
 assert.equal(watchedRun({ ...open, working: false, asking: true }), 'ended');
 assert.equal(watchedRun({ ...open, waitsOnPerson: true, wait: 'rate limited — retrying in 600s' }), 'ended');
});

test('the face shows the limit over the server\'s working, and waiting on the person still comes first', () => {
 assert.equal(shownState('working', { run: 'limited', listening: false }), 'limited');
 assert.equal(shownState('waiting', { run: 'limited', listening: false }), 'waiting');
});
