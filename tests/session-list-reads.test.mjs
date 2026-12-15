import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listRead } from '../lib/session-list-reads.ts';

// #2731: when an Agent's list of sessions in the Engine is read again (lib/conversation-list.ts). A list is fresh for 15
// seconds; a session asked for the first time is read at once; and a session started lately that the last read drew
// without its first words (not made yet, or made with no message yet) is read again within 2 seconds, so a new
// Conversation's row in the sidebar takes its first words with the next poll instead of showing its Agent's name. How
// young a session is is its Conversation's, from the row's creation (`young`), never when this server first asked for it.
const t0 = 1_000_000;
const kept = (change = {}) => ({ at: t0, began: t0, tried: t0, reading: false, sessions: new Map(), wanted: new Map(), missing: new Set(), ...change });
const said = { title: '', preview: 'Said in private' };

test('a fresh list whose sessions all have their words is not read again', () => {
 const list = kept({ sessions: new Map([['s1', said]]), wanted: new Map([['s1', t0]]) });
 assert.deepEqual(listRead(list, ['s1'], new Set(), t0 + 3000), { read: false, wait: false });
});

test('a list is read again once it is 15 seconds old', () => {
 const list = kept({ sessions: new Map([['s1', said]]), wanted: new Map([['s1', t0 - 60_000]]) });
 assert.deepEqual(listRead(list, ['s1'], new Set(), t0 + 15_000), { read: true, wait: false });
});

test('a session asked for the first time is read at once, and the list waits for it', () => {
 const list = kept({ sessions: new Map([['s1', said]]), wanted: new Map([['s1', t0]]) });
 assert.deepEqual(listRead(list, ['s1', 's2'], new Set(['s2']), t0 + 100), { read: true, wait: true });
});

test('a session started lately that the last read did not hold, or held with no words, is read again after 2 seconds', () => {
 for (const sessions of [new Map(), new Map([['s1', { title: '', preview: '' }]])]) {
  const list = kept({ sessions, wanted: new Map([['s1', t0]]) });
  assert.deepEqual(listRead(list, ['s1'], new Set(['s1']), t0 + 1000), { read: false, wait: false }, 'not before 2 seconds');
  assert.deepEqual(listRead(list, ['s1'], new Set(['s1']), t0 + 2000), { read: true, wait: true });
 }
});

test('after a read that failed, a session without words waits for the 15 seconds, so an Engine that fails is not asked every 2 seconds', () => {
 // The last good read is older than the last try: that try failed.
 const list = kept({ at: t0 - 20_000, tried: t0, wanted: new Map([['s1', t0 - 20_000]]) });
 assert.deepEqual(listRead(list, ['s1'], new Set(['s1']), t0 + 5000), { read: false, wait: false });
 assert.deepEqual(listRead(list, ['s1'], new Set(['s1']), t0 + 15_000), { read: true, wait: true });
});

test('a session without words whose Conversation is not young, even one this server asks for the first time, or one the Engine answered missing, waits for the 15 seconds', () => {
 assert.deepEqual(listRead(kept({ wanted: new Map([['s1', t0]]) }), ['s1'], new Set(), t0 + 5000), { read: false, wait: false });
 assert.deepEqual(listRead(kept({ wanted: new Map([['s1', t0]]), missing: new Set(['s1']) }), ['s1'], new Set(['s1']), t0 + 5000), { read: false, wait: false });
});

test('while a read is out none is begun, and a list that never read well waits for it', () => {
 const out = kept({ reading: true, wanted: new Map([['s1', t0]]) });
 assert.deepEqual(listRead(out, ['s1'], new Set(['s1']), t0 + 20_000), { read: false, wait: true });
 assert.deepEqual(listRead(kept({ at: 0, tried: 0, reading: true }), [], new Set(), t0), { read: false, wait: true });
 assert.deepEqual(listRead(kept({ reading: true, sessions: new Map([['s1', said]]), wanted: new Map([['s1', t0]]) }), ['s1'], new Set(['s1']), t0 + 20_000), { read: false, wait: false });
});

test('a session first asked for while a read begun before it was out is read again once that read ends, not 15 seconds later', () => {
 // Asked at t0 + 100 while the read begun at t0 was out: that read may not hold it, and its row is not young.
 const asked = new Map([['s1', t0 + 100]]);
 assert.deepEqual(listRead(kept({ tried: t0, at: t0 - 20_000, began: t0 - 20_000, reading: true, wanted: asked }), ['s1'], new Set(), t0 + 500), { read: false, wait: true });
 assert.deepEqual(listRead(kept({ tried: t0, at: t0 + 1000, began: t0, wanted: asked }), ['s1'], new Set(), t0 + 5000), { read: true, wait: true });
 // Once a read begun after it was asked has answered, it is held as any other.
 assert.deepEqual(listRead(kept({ tried: t0 + 5000, at: t0 + 6000, began: t0 + 5000, wanted: asked }), ['s1'], new Set(), t0 + 9000), { read: false, wait: false });
 // After a read that failed, it waits for the 15 seconds like every session.
 assert.deepEqual(listRead(kept({ tried: t0 + 5000, at: t0 + 1000, began: t0, wanted: asked }), ['s1'], new Set(), t0 + 9000), { read: false, wait: false });
 // The read begun before it was asked failed: no read begun after it has been tried, so it is read at the next ask, not
 // 15 seconds after that failed try (a lane's kept list whose last read met the Engine of the spec before, #3301).
 assert.deepEqual(listRead(kept({ tried: t0, at: t0 - 1000, began: t0 - 1000, wanted: asked }), ['s1'], new Set(), t0 + 5000), { read: true, wait: true });
});
