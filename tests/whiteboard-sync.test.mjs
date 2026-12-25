import test from 'node:test';
import assert from 'node:assert/strict';
import { boardSync } from '../lib/whiteboards/sync.mjs';
import { opened, play } from '../lib/whiteboards/doc.mjs';
import { add, remove, write } from '../lib/whiteboards/acts.mjs';

// Saving an open whiteboard (#5050): nothing a person did is lost to a slow answer, a lost connection or another person's
// change arriving meanwhile. The server here plays acts and numbers them as public.whiteboard_apply does, whose own test is
// supabase/tests/whiteboards.sql.
/** @typedef {import('../lib/whiteboards/doc.mjs').Act} Act @typedef {import('../lib/whiteboards/doc.mjs').Answer} Answer @typedef {import('../lib/whiteboards/sync.mjs').Sent} Sent */
const board = { id: 'b', company: 'c', title: null, shared: true, grows: /** @type {'right'} */ ('right'), root: 'root', seq: 1, archived: false, mine: true, maker: 'A', edits: true, restores: false };
/** @type {Answer} */ const first = { board, items: [{ id: 'root', seq: 1, kind: 'topic', parent: null, rank: 0, x: null, y: null, data: { title: 'T' } }] };
function server() {
  let state = opened(first); /** @type {Map<string,Answer['items'][number]>} */ const rows = new Map(first.items.map(item => [item.id, item])); let sends = 0;
  const since = (/** @type {number} */ seq) => ({ board: state.board, items: [...rows.values()].filter(row => row.seq > seq) });
  return { since, sends: () => sends, words: (/** @type {string} */ id) => state.things.get(id)?.data.title,
    /** @param {Act[]} acts @param {number} from @returns {Answer} */
    apply(acts, from) {
      sends += 1; const seq = state.board.seq + 1; const next = play(state, acts);
      const things = new Map([...next.things].map(([id, thing]) => [id, thing === state.things.get(id) ? thing : { ...thing, seq }]));
      for (const id of state.things.keys()) if (!things.has(id)) rows.set(id, { id, seq, removed: true });
      for (const [id, thing] of things) rows.set(id, thing);
      state = { ...next, things, board: { ...next.board, seq } }; return since(from);
    } };
}
/** One person's page on it, whose connection the test holds. @param {ReturnType<typeof server>} on */
function person(on) {
  const link = { up: true, /** @type {Promise<void>|null} */ slow: null, refuse: '' };
  const page = boardSync({ first, wait: 0, again: [1], changed: () => {}, read: async () => ({ answer: on.since(0) }),
    send: async (acts, since) => { await link.slow; if (!link.up) return { lost: true }; if (link.refuse) return { refused: link.refuse }; return { answer: on.apply(acts, since) }; } });
  return { page, link, words: (/** @type {string} */ id) => page.view().things.get(id)?.data.title };
}
const settled = async (/** @type {()=>boolean} */ done) => { for (let tries = 0; !done(); tries += 1) { assert.ok(tries < 2000, 'it never settled'); await new Promise(resolve => setImmediate(resolve)); } };

test('a change shows at once, is saved by itself, and the board says so', async () => {
  const on = server(); const a = person(on);
  a.page.commit(add(a.page.view(), { id: 'n', parent: 'root', data: { title: 'new' } }));
  assert.equal(a.words('n'), 'new'); assert.equal(a.page.saving(), 'saving');
  await settled(() => a.page.saving() === 'saved'); assert.equal(on.words('n'), 'new');
});

test('two people who change different nodes keep both, and on one node the last saved stays for both', async () => {
  const on = server(); const a = person(on); const b = person(on);
  a.page.commit([...add(a.page.view(), { id: 'one', parent: 'root', data: { title: '1' } }), { op: 'put', id: 'two', kind: 'topic', parent: 'root', rank: 9, x: null, y: null, data: { title: '2' } }]);
  await settled(() => a.page.saving() === 'saved'); b.page.receive(on.since(b.page.since()));
  a.page.commit(write('one', { title: 'by a' })); b.page.commit(write('two', { title: 'by b' }));
  await settled(() => a.page.saving() === 'saved' && b.page.saving() === 'saved');
  for (const who of [a, b]) { who.page.receive(on.since(who.page.since())); assert.deepEqual([who.words('one'), who.words('two')], ['by a', 'by b']); }
  a.page.commit(write('one', { title: 'a again' })); await settled(() => a.page.saving() === 'saved');
  b.page.commit(write('one', { title: 'b last' })); await settled(() => b.page.saving() === 'saved');
  a.page.receive(on.since(a.page.since())); assert.deepEqual([a.words('one'), b.words('one'), on.words('one')], ['b last', 'b last', 'b last']);
});

test('what is typed while a save is on its way is not taken back by its answer', async () => {
  const on = server(); const a = person(on); let go = () => {}; a.link.slow = new Promise(resolve => { go = resolve; });
  a.page.commit(write('root', { title: 'ab' }));
  const saving = a.page.flush(); a.page.commit(write('root', { title: 'abc' })); a.page.receive(on.since(0));
  assert.equal(a.words('root'), 'abc'); go(); await saving; assert.equal(a.words('root'), 'abc');
  await settled(() => a.page.saving() === 'saved'); assert.equal(on.words('root'), 'abc');
});

test('a change made while offline is kept and saved when the connection returns, in its order', async () => {
  const on = server(); const a = person(on); const b = person(on); a.link.up = false;
  a.page.commit(write('root', { title: 'offline' })); await settled(() => a.page.saving() === 'offline');
  a.page.commit(add(a.page.view(), { id: 'n', parent: 'root' })); a.page.commit(write('n', { title: 'kept' }));
  assert.equal(a.page.left().length, 2); b.page.commit(add(b.page.view(), { id: 'm', parent: 'root', data: { title: 'theirs' } })); await settled(() => b.page.saving() === 'saved');
  assert.deepEqual([a.words('root'), a.words('n'), on.words('root')], ['offline', 'kept', 'T']);
  a.link.up = true; await settled(() => a.page.saving() === 'saved');
  assert.deepEqual([on.words('root'), on.words('n'), a.words('m')], ['offline', 'kept', 'theirs']);
});

test('a change the server refuses is let go, said, and the board is as the server has it', async () => {
  const on = server(); const a = person(on); a.link.refuse = 'whiteboardReadOnly'; /** @type {string[]} */ const said = [];
  const page = boardSync({ first, wait: 0, changed: () => {}, refused: why => said.push(why), read: async () => ({ answer: on.since(0) }), send: async () => ({ refused: 'whiteboardReadOnly' }) });
  page.commit(write('root', { title: 'no' })); await settled(() => page.saving() === 'saved');
  assert.deepEqual([said, page.view().things.get('root')?.data.title], [['whiteboardReadOnly'], 'T']);
});

test('a node another person deleted goes, and a page that has gone sends nothing more', async () => {
  const on = server(); const a = person(on); const b = person(on);
  a.page.commit(add(a.page.view(), { id: 'n', parent: 'root' })); await settled(() => a.page.saving() === 'saved'); b.page.receive(on.since(1));
  b.page.commit(remove(b.page.view(), 'n')); await settled(() => b.page.saving() === 'saved');
  a.page.commit(write('n', { title: 'late' })); await settled(() => a.page.saving() === 'saved'); assert.ok(!a.page.view().things.has('n'));
  const sends = on.sends(); a.page.commit(write('root', { title: 'x' })); a.page.end(); await a.page.flush(); assert.equal(on.sends(), sends);
});
