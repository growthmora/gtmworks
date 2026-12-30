import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askList, listRead, notMadeYet, readList } from '../lib/session-list-reads.ts';

// #2731: when an Agent's list of sessions in the Engine is read again (lib/conversation-list.ts). A list is fresh for 15
// seconds; a session asked for the first time is read at once; and a session started lately that the last read drew
// without its first words (not made yet, or made with no message yet) is read again within 2 seconds, so a new
// Conversation's row in the sidebar takes its first words with the next poll instead of showing its Agent's name. How
// young a session is is its Conversation's, from the row's creation (`young`), never when this server first asked for it.
// Asks and reads are ordered by the list's own count (#3453): `wanted` holds each session's place in it when first asked
// for, `beganOrder` the place of the read the last good one was, `triedOrder` that of the last read tried. Here the last
// read, the second in the count, answered, and a session asked for before it is held (`before`).
const t0 = 1_000_000;
const before = 1;
const kept = (change = {}) => ({ at: t0, tried: t0, count: 2, beganOrder: 2, triedOrder: 2, reading: false, sessions: new Map(), wanted: new Map(), missing: new Set(), ...change });
const said = { title: '', preview: 'Said in private' };

test('a fresh list whose sessions all have their words is not read again', () => {
 const list = kept({ sessions: new Map([['s1', said]]), wanted: new Map([['s1', before]]) });
 assert.deepEqual(listRead(list, ['s1'], new Set(), t0 + 3000), { read: false, wait: false });
});

test('a list is read again once it is 15 seconds old', () => {
 const list = kept({ sessions: new Map([['s1', said]]), wanted: new Map([['s1', before]]) });
 assert.deepEqual(listRead(list, ['s1'], new Set(), t0 + 15_000), { read: true, wait: false });
});

test('a session asked for the first time is read at once, and the list waits for it', () => {
 const list = kept({ sessions: new Map([['s1', said]]), wanted: new Map([['s1', before]]) });
 assert.deepEqual(listRead(list, ['s1', 's2'], new Set(['s2']), t0 + 100), { read: true, wait: true });
});

test('a session started lately that the last read did not hold, or held with no words, is read again after 2 seconds', () => {
 for (const sessions of [new Map(), new Map([['s1', { title: '', preview: '' }]])]) {
  const list = kept({ sessions, wanted: new Map([['s1', before]]) });
  assert.deepEqual(listRead(list, ['s1'], new Set(['s1']), t0 + 1000), { read: false, wait: false }, 'not before 2 seconds');
  assert.deepEqual(listRead(list, ['s1'], new Set(['s1']), t0 + 2000), { read: true, wait: true });
 }
});

test('after a read that failed, a session without words waits for the 15 seconds, so an Engine that fails is not asked every 2 seconds', () => {
 // The last good read is older than the last try: that try failed.
 const list = kept({ at: t0 - 20_000, tried: t0, beganOrder: 1, triedOrder: 2, wanted: new Map([['s1', before]]) });
 assert.deepEqual(listRead(list, ['s1'], new Set(['s1']), t0 + 5000), { read: false, wait: false });
 assert.deepEqual(listRead(list, ['s1'], new Set(['s1']), t0 + 15_000), { read: true, wait: true });
});

test('a session without words whose Conversation is not young, even one this server asks for the first time, or one the Engine answered missing, waits for the 15 seconds', () => {
 assert.deepEqual(listRead(kept({ wanted: new Map([['s1', before]]) }), ['s1'], new Set(), t0 + 5000), { read: false, wait: false });
 assert.deepEqual(listRead(kept({ wanted: new Map([['s1', before]]), missing: new Set(['s1']) }), ['s1'], new Set(['s1']), t0 + 5000), { read: false, wait: false });
});

test('while a read is out none is begun, and a list that never read well waits for it', () => {
 const out = kept({ reading: true, wanted: new Map([['s1', before]]) });
 assert.deepEqual(listRead(out, ['s1'], new Set(['s1']), t0 + 20_000), { read: false, wait: true });
 assert.deepEqual(listRead(kept({ at: 0, tried: 0, beganOrder: 0, triedOrder: 1, reading: true }), [], new Set(), t0), { read: false, wait: true });
 assert.deepEqual(listRead(kept({ reading: true, sessions: new Map([['s1', said]]), wanted: new Map([['s1', before]]) }), ['s1'], new Set(['s1']), t0 + 20_000), { read: false, wait: false });
});

test('a session first asked for while a read begun before it was out is read again once that read ends, not 15 seconds later', () => {
 // Asked (third in the count) while the read begun second was out: that read may not hold it, and its row is not young.
 const asked = new Map([['s1', 3]]);
 assert.deepEqual(listRead(kept({ tried: t0, at: t0 - 20_000, beganOrder: 1, triedOrder: 2, reading: true, wanted: asked }), ['s1'], new Set(), t0 + 500), { read: false, wait: true });
 assert.deepEqual(listRead(kept({ tried: t0, at: t0 + 1000, wanted: asked }), ['s1'], new Set(), t0 + 5000), { read: true, wait: true });
 // Once a read begun after it was asked has answered, it is held as any other.
 assert.deepEqual(listRead(kept({ tried: t0 + 5000, at: t0 + 6000, beganOrder: 4, triedOrder: 4, wanted: asked }), ['s1'], new Set(), t0 + 9000), { read: false, wait: false });
 // After a read begun after it that failed, it waits for the 15 seconds like every session.
 assert.deepEqual(listRead(kept({ tried: t0 + 5000, at: t0 + 1000, beganOrder: 2, triedOrder: 4, wanted: asked }), ['s1'], new Set(), t0 + 9000), { read: false, wait: false });
 // The read begun before it was asked failed: no read begun after it has been tried, so it is read at the next ask, not
 // 15 seconds after that failed try (#3301).
 assert.deepEqual(listRead(kept({ tried: t0, at: t0 - 1000, beganOrder: 1, triedOrder: 2, wanted: asked }), ['s1'], new Set(), t0 + 5000), { read: true, wait: true });
});

test('a session asked for while a read is out, with a time older than or equal to that read\'s start, is read at the next ask once that read fails, not 15 seconds later (#3453)', () => {
 for (const late of [-50, 0]) {
  // A stale list: an ask at t0 begins a read, which is out.
  const list = kept({ at: t0 - 20_000, tried: t0 - 20_000, sessions: new Map([['s0', said]]), wanted: new Map([['s0', before]]) });
  const first = askList(list, ['s0'], new Set(), t0, true);
  assert.equal(first.begin, 3, 'the stale list begins a read');
  list.reading = true;
  // Another person's ask took its time before (or at) the read's start, then reached the list while it was out: it waits
  // for that read and begins none.
  assert.deepEqual(askList(list, ['s0', 's1'], new Set(), t0 + late, true), { begin: null, wait: true });
  // That read fails: the last good read stays the one before.
  list.reading = false;
  assert.notEqual(askList(list, ['s0', 's1'], new Set(), t0 + 1000, true).begin, null, 'the next ask reads it');
 }
 // A session asked before a read began that then failed waits for the list to be stale, as every session does.
 const list = kept({ at: t0 - 20_000, tried: t0 - 20_000, wanted: new Map([['s0', before]]) });
 askList(list, ['s0', 's1'], new Set(), t0, true);
 assert.deepEqual(askList(list, ['s0', 's1'], new Set(), t0 + 1000, true), { begin: null, wait: false });
 // An Engine that cannot be asked begins no read and leaves the last try as it was.
 const down = kept({ at: t0 - 20_000, tried: t0 - 20_000 });
 assert.deepEqual(askList(down, ['s1'], new Set(), t0, false), { begin: null, wait: true });
 assert.equal(down.tried, t0 - 20_000);
});

// How an Agent's list is read into what is kept, over a store of sessions, newest first. Its newest page is two here.
const row = (id, change = {}) => ({ id, title: null, preview: id, at: null, archived: false, messages: 1, tokens: null, ...change });
const store = (rows, { older = false, named = true, asked = [] } = {}) => ({ asked,
 newest: async ({ limit }) => { asked.push(`newest ${limit}`); return { state: 'found', sessions: rows.slice(0, limit), total: rows.length, mark: 'm1', ...(older ? {} : { chat: rows.find(one => one.title === 'Bot Chat') ?? null }) }; },
 named: async ids => { asked.push(`named ${ids.join(' ')}`); return older ? { state: 'older' } : named ? { state: 'found', sessions: rows.filter(one => ids.includes(one.id)) } : { state: 'unreachable' }; } });
const nothing = (...wanted) => ({ mark: '', chat: null, at: 0, began: 0, tried: 0, count: 1, beganOrder: 0, triedOrder: 1, sessions: new Map(), complete: false, gone: false, missing: new Set(), wanted: new Map(wanted.map(id => [id, 1])), noted: new Map() });
const chatOf = sessions => sessions.find(one => one.title === 'Bot Chat') ?? null;
const read = (kept, on) => readList(kept, on, 2, { chatOf, newest: 2 }).then(() => kept);
const year = [row('run2'), row('new'), row('run1'), row('old', { title: 'Pomegranate season', archived: true }), row('chat', { title: 'Bot Chat', messages: 9 })];

test('a Conversation older than the newest page keeps its title and its archived mark, and the Bot Chat is found behind it too', async () => {
 const on = store(year);
 const kept = await read(nothing('new', 'old', 'gone'), on);
 assert.deepEqual([...kept.sessions].map(([id, one]) => [id, one.title, one.archived]), [['new', null, false], ['old', 'Pomegranate season', true]]);
 assert.deepEqual([...kept.missing], ['gone'], 'the one the Engine does not hold, asked for by its id');
 assert.deepEqual([kept.complete, kept.chat?.messages], [true, 9]);
 assert.deepEqual(on.asked, ['newest 2', 'named old gone'], 'only what the newest page did not show is asked for');
 assert.deepEqual((await (async () => { const all = store(year); await read(nothing('new'), all); return all.asked; })()), ['newest 2'], 'and nothing when it shows them all');
});

test('sessions that could not be asked for by id leave what was kept as it was', async () => {
 const before = { ...nothing('old'), at: 5, sessions: new Map([['old', year[3]]]) };
 const kept = await read(before, store(year, { named: false }));
 assert.deepEqual([kept.at, kept.sessions.get('old')?.title], [5, 'Pomegranate season']);
});

test('a plugin that cannot be asked by id is read its newest thousand, and nothing is called gone', async () => {
 const on = store(year, { older: true });
 const kept = await read(nothing('old', 'gone'), on);
 assert.deepEqual([kept.sessions.get('old')?.archived, kept.missing.size, kept.complete, kept.chat?.id], [true, 0, false, 'chat']);
 assert.deepEqual(on.asked, ['newest 2', 'named old gone', 'newest 1000']);
});

// #5502: a send names the session on its Conversation's row before the Engine makes it, so a list read in between holds the row.
test('a session the Engine answered missing and that is opened here since is read again after 2 seconds, not 15', () => {
 const list = kept({ wanted: new Map([['s1', before]]), missing: new Set(['s1']) });
 assert.deepEqual(listRead(list, ['s1'], new Set(['s1']), t0 + 1000, new Set(['s1'])), { read: false, wait: false }, 'not before 2 seconds');
 assert.deepEqual(listRead(list, ['s1'], new Set(['s1']), t0 + 2000, new Set(['s1'])), { read: true, wait: true });
 assert.deepEqual(listRead(list, ['s1'], new Set(['s1']), t0 + 2000), { read: false, wait: false }, 'one not opened here waits');
});

test('a Conversation is still starting until the list holds its session with its first words', () => {
 const list = (sessions = [], complete = true) => ({ complete, sessions: new Map(sessions) });
 const now = { young: true, starting: true }, young = { young: true, starting: false }, old = { young: false, starting: false };
 assert.equal(notMadeYet(list(), 's1', now), true, 'named on the row, not made');
 assert.equal(notMadeYet(list(), 's1', young), true, 'made since, and not in the read held now');
 assert.equal(notMadeYet(list(), 's1', { young: false, starting: true }), true, 'a chat opened long ago, said in only now');
 assert.equal(notMadeYet(list([['s1', { title: null, preview: '' }]]), 's1', now), true, 'made, its message not taken yet');
 assert.equal(notMadeYet(list([['s1', said]]), 's1', now), false, 'its first words are in');
 assert.equal(notMadeYet(list([['s1', { title: null, preview: '' }]]), 's1', young), false, 'a session that holds no words and starts nothing');
 assert.equal(notMadeYet(list(), 's1', old), false, 'an older one the read lacks is no new chat');
 assert.equal(notMadeYet(list([], false), 's1', now), false, 'a read that is not whole proves nothing');
 assert.equal(notMadeYet(null, 's1', now), false, 'an Agent never read draws its chats from their rows');
});
