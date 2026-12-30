import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askWords, noWords, wordsHeld } from '../lib/session-word-reads.ts';

// #4434: when the side panel asks what a Conversation ended with (lib/session-words.ts). A session is asked of once, then
// only when it moved: an Agent whose store nothing was written to is asked nothing (#4305).
const t0 = 1_000_000;
const one = (session, moved = 'then', heardAt = null) => ({ session, moved, heardAt });
// A store that answers each ask at once, and keeps what it was asked.
const store = (answer = { asks: true, words: 'Which one?' }) => {
 const asks = [];
 return { asks, read: async sessions => { asks.push(sessions); return { state: 'found', sessions: new Map(sessions.map(id => [id, answer])) }; } };
};
const settled = async (kept, ...given) => { const waits = askWords(kept, ...given); await kept.reading; return waits; };

test('each session is asked of once, and nothing is asked while none of them moved', async () => {
 const kept = noWords(); const { asks, read } = store();
 assert.equal(await settled(kept, [one('a'), one('b')], t0 - 10, read, t0), true, 'the first list waits a moment for it');
 assert.deepEqual(asks, [['a', 'b']]);
 for (const later of [1000, 20_000, 3_600_000]) assert.equal(await settled(kept, [one('a'), one('b')], t0 + later - 10, read, t0 + later), false);
 assert.equal(asks.length, 1, 'an hour with nothing written asks nothing');
 assert.deepEqual(wordsHeld(kept, one('a')), { asks: true, words: 'Which one?' });
});

test('after a write only the sessions that moved are asked of, and no list waits for it', async () => {
 const kept = noWords(); const { asks, read } = store();
 await settled(kept, [one('a'), one('b')], t0 - 10, read, t0);
 assert.equal(await settled(kept, [one('a'), one('b', 'now'), one('c')], t0 + 90, read, t0 + 100), true, 'one is new');
 assert.equal(await settled(kept, [one('a'), one('b', 'later'), one('c')], t0 + 190, read, t0 + 200), false);
 assert.deepEqual(asks, [['a', 'b'], ['b', 'c'], ['b']]);
});

test('a session the store does not hold is not asked of over and over', async () => {
 const kept = noWords(); const asks = [];
 const read = async sessions => { asks.push(sessions); return { state: 'found', sessions: new Map() }; };
 for (const later of [0, 10, 20_000]) await settled(kept, [one('gone')], t0, read, t0 + later);
 assert.deepEqual(asks, [['gone']]);
 assert.equal(wordsHeld(kept, one('gone')), null);
});

test('a Turn heard since the answer ends its question at once, and what it left is asked for until the list was read after it', async () => {
 const kept = noWords(); const { asks, read } = store();
 await settled(kept, [one('a')], t0 - 10, read, t0);
 const heard = one('a', 'now', t0 + 50);
 assert.deepEqual(wordsHeld(kept, heard), { asks: false, words: 'Which one?' }, 'answered: it asks nothing any more, whatever the list says yet');
 // Asked before the list was read again, so the answer may be from before the Turn's last row was stored.
 await settled(kept, [heard], t0 - 10, read, t0 + 100);
 assert.equal(wordsHeld(kept, heard).asks, true, 'the reply that came after asks again');
 await settled(kept, [heard], t0 - 10, read, t0 + 200);
 assert.equal(asks.length, 2, 'not again while the list is the same');
 await settled(kept, [heard], t0 + 15_000, read, t0 + 15_010);
 await settled(kept, [heard], t0 + 30_000, read, t0 + 30_010);
 assert.equal(asks.length, 3, 'once more when it was read after the Turn');
});

// #5385: the last Turn failed and left no answer; asked again, that is over at once.
test('a session whose last Turn left no answer says so until a Turn is heard in it', async () => {
 const kept = noWords(); const { read } = store({ asks: false, words: '', unanswered: true });
 await settled(kept, [one('a')], t0 - 10, read, t0);
 assert.deepEqual(wordsHeld(kept, one('a')), { asks: false, words: '', unanswered: true });
 assert.deepEqual(wordsHeld(kept, one('a', 'now', t0 + 50)), { asks: false, words: '' });
});

test('more sessions than one request names go in further requests, and none is dropped', async () => {
 const kept = noWords(); const { asks, read } = store();
 const many = Array.from({ length: 450 }, (_, n) => one(`s${n}`));
 await settled(kept, many, t0, read, t0);
 assert.deepEqual(asks.map(sessions => sessions.length), [200, 200, 50]);
 assert.ok(many.every(asked => wordsHeld(kept, asked)?.asks));
});

test('a failed ask, or an Engine that is stopped, leaves every answer as it was and is tried again after 15 seconds', async () => {
 let tried = 0;
 for (const fails of [async () => { tried++; return { state: 'unreachable' }; }, async () => { tried++; throw new Error('stopped'); }]) {
  const kept = noWords(); const { read } = store(); tried = 0;
  await settled(kept, [one('a')], t0, read, t0);
  for (const [later, count] of [[20_000, 1], [25_000, 1], [35_000, 2]]) {
   await settled(kept, [one('a', 'now')], t0, fails, t0 + later);
   assert.equal(tried, count);
   assert.deepEqual(wordsHeld(kept, one('a', 'now')), { asks: true, words: 'Which one?' });
  }
  assert.equal(askWords(kept, [one('a', 'now')], t0, null, t0 + 90_000), false, 'no Engine to ask');
 }
 assert.equal(wordsHeld(undefined, one('a')), null, 'never answered: nothing is guessed');
});
