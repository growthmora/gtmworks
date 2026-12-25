import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { WebSocket } from 'ws';
import { cleanActs } from '../lib/whiteboards/clean-acts.mjs';
import { applyChange, refusal } from '../lib/whiteboards/server.mjs';
import { whiteboardStreams } from '../lib/whiteboards/stream.mjs';
import { nudge } from '../lib/whiteboards/nudge.mjs';

// The one place on the server a whiteboard is changed, and the socket that tells the others (#5050, ADR 0090). What the
// database refuses is supabase/tests/whiteboards.sql's to prove; here its answers are given.
const id = (/** @type {number} */ n) => `b0500000-0000-4000-8000-00000000000${n}`;
const head = { id: id(9), title: null, shared: true, grows: null, root: id(0), seq: 4, archived: false, mine: true, maker: 'A', edits: true };

test('an act is kept only as its kind may hold it', () => {
  const kind = (/** @type {string} */ one) => one === id(1) ? 'topic' : undefined;
  assert.deepEqual(cleanActs([{ op: 'put', id: id(2), kind: 'topic', parent: id(1), rank: 1, data: { title: ' New\nnode ', link: 'javascript:alert(1)', extra: 1 }, company_id: 'x' },
    { op: 'patch', id: id(1), set: { data: { title: '', color: 'teal', bad: 2 }, x: 4, y: 5, seq: 99 } }, { op: 'patch', id: id(3), set: { data: { title: 'gone' }, rank: 2 } }, { op: 'patch', id: id(2), set: { data: { link: 'example.com' } } }, { op: 'patch', id: id(1), set: {} }], kind),
  [{ op: 'put', id: id(2), kind: 'topic', parent: id(1), rank: 1, x: null, y: null, data: { title: 'New node' } }, { op: 'patch', id: id(1), set: { x: 4, y: 5, data: { title: null, color: 'teal' } } },
    { op: 'patch', id: id(3), set: { rank: 2 } }, { op: 'patch', id: id(2), set: { data: { link: 'https://example.com/' } } }]);
  for (const bad of [null, {}, [], [null], [{ op: 'drop' }], [{ op: 'put', id: id(1), kind: 'unknown' }], [{ op: 'put', id: 'x', kind: 'topic' }], [{ op: 'patch', id: id(1), set: { x: 'far' } }], [{ op: 'patch', id: id(1), set: { parent: 'me' } }], [{ op: 'patch', id: id(1), set: { data: [] } }],
    [{ op: 'remove', ids: [] }], [{ op: 'remove', ids: ['x'] }], [{ op: 'board', set: { grows: 'up' } }], [{ op: 'board', set: { shared: true } }], Array(501).fill({ op: 'remove', ids: [id(1)] })]) assert.equal(cleanActs(bad, kind), null, JSON.stringify(bad)?.slice(0, 80));
});

test('a refusal is said by its own word, and a fault is no refusal', () => {
  assert.deepEqual(refusal({ code: 'P0002', message: 'whiteboardNotFound' }), { reason: 'whiteboardNotFound', status: 404 });
  assert.deepEqual(refusal({ code: '42501', message: 'whiteboardNotYours' }), { reason: 'whiteboardNotYours', status: 403 });
  assert.deepEqual(refusal({ code: '55000', message: 'whiteboardArchived' }), { reason: 'whiteboardArchived', status: 409 });
  assert.deepEqual(refusal({ code: '23514', message: 'violates check' }), { reason: 'whiteboardInvalid', status: 400 });
  assert.equal(refusal({ code: '57014', message: 'timeout' }), null); assert.equal(refusal(new Error('fetch failed')), null);
});

/** A web server with one board, and a page that opens it. */
async function open(/** @type {{read:(db:any,board:string,since?:number)=>Promise<any>,ended?:()=>Promise<boolean>}} */ people, since = 0) {
  let openings = 0; const stream = whiteboardStreams({ again: 60000, people: { admit: async (_, query) => ({ db: {}, person: 'p', expiresAt: Date.now() + 60000, board: String(query.get('board')), since: Number(query.get('since')) }), ended: people.ended ?? (async () => false), read: people.read, opened: async () => { openings += 1; } } });
  const server = createServer(); server.on('upgrade', (request, socket, first) => void stream(request, socket, first, new URL(String(request.url), 'http://x').searchParams));
  await new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(null)));
  const page = new WebSocket(`ws://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}/?board=${id(9)}&since=${since}`);
  /** @type {any[]} */ const said = []; let waiting = () => {}; let closed = 0;
  page.on('message', words => { said.push(JSON.parse(String(words))); waiting(); }); page.on('close', code => { closed = code; waiting(); });
  const until = async (/** @type {()=>boolean} */ done) => { while (!done()) await new Promise(resolve => { waiting = () => resolve(null); }); };
  return { said, until, closed: () => closed, openings: () => openings, end: async () => { page.terminate(); await new Promise(resolve => server.close(() => resolve(null))); } };
}

test('an open board is sent what came after the change it holds, once for each change, and nothing when nothing changed', async () => {
  /** @type {number[]} */ const asked = []; let seq = 4;
  const read = async (/** @type {any} */ _, /** @type {string} */ __, since = 0) => { asked.push(since); return { answer: { board: { ...head, seq }, items: seq > since ? [{ id: id(1), seq, removed: true }] : [] } }; };
  const board = await open({ read }, 2);
  await board.until(() => board.said.length === 1); assert.equal(board.openings(), 1);
  // A change through the one place on the server reaches the socket with no wait.
  const db = { from: () => null, rpc: async (/** @type {string} */ name) => { if (name === 'whiteboard_apply') seq = 5; return { data: name === 'whiteboard_kinds' ? { [id(1)]: 'topic' } : { board: { ...head, seq }, items: [] }, error: null }; } };
  await applyChange(db, { board: id(9), acts: [{ op: 'patch', id: id(1), set: { data: { title: 'x' } } }], since: 4 });
  await board.until(() => board.said.length === 2);
  nudge(id(9)); nudge(id(8)); seq = 6; nudge(id(9)); await board.until(() => board.said.length === 3);
  assert.deepEqual(board.said.map(one => one.changes.board.seq), [4, 5, 6]); assert.equal(asked[0], 2); assert.ok(asked.slice(1).every(since => since >= 4), 'it never reads the whole board again');
  await board.end();
});

test('a person who may no longer see the board is closed off at the next change', async () => {
  let gone = false; const read = async () => gone ? { error: { code: 'P0002', message: 'whiteboardNotFound' } } : { answer: { board: head, items: [] } };
  const board = await open({ read }); await board.until(() => board.said.length === 1); gone = true; nudge(id(9));
  await board.until(() => board.closed() > 0); assert.equal(board.closed(), 4404); assert.equal(board.said.length, 1); await board.end();
  const out = await open({ read, ended: async () => true }); await out.until(() => out.closed() > 0); assert.equal(out.closed(), 4401, 'one who signed out is told so, and signs in again'); await out.end();
});
