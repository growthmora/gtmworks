import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ownerNames } from '../lib/company-owners.mjs';
import { emptyChatFacts } from '../lib/empty-chat.mjs';

// A database that answers each table with one fixed result, as a Supabase query resolves it.
const refused = { data: null, error: { message: 'permission denied' } };
const fake = answers => ({ from: table => {
 const query = { select: () => query, eq: () => query, is: () => query, then: (ok, no) => Promise.resolve(answers[table] ?? { data: [], error: null }).then(ok, no) };
 return query;
}, rpc: (name, args) => Promise.resolve(typeof answers[name] === 'function' ? answers[name](args) : answers[name] ?? { data: [], error: null }) });
const owners = { data: [{ people: { name: 'Sara' } }, { people: { name: 'Omar' } }, { people: null }], error: null };
const reader = { company: 'co-1', agent: 'ag-2', me: 'omar', alone: false, asks: false };

test('the active Owners are named in order, and a refused read is an error, never an empty list', async () => {
 assert.deepEqual(await ownerNames(fake({ members: owners }), 'co-1'), ['Omar', 'Sara']);
 await assert.rejects(ownerNames(fake({ members: refused }), 'co-1'), { message: 'permission denied' });
});

test('a Member reads the main Agent\'s empty chat with the Owners named, and a refused Owners read fails it', async () => {
 const facts = { ...reader, me: 'youssef', main: true, fresh: false, owner: false };
 assert.deepEqual(await emptyChatFacts(fake({ members: owners }), facts), { state: 'main', reader: 'member', owners: ['Omar', 'Sara'] });
 await assert.rejects(emptyChatFacts(fake({ members: refused }), facts), { message: 'permission denied' });
 assert.deepEqual(await emptyChatFacts(fake({ members: refused }), { ...facts, me: 'omar', owner: true }), { state: 'main', reader: 'owner', owners: [] }, 'an Owner reads no Owners');
});

// #1455: whom a new Agent works with is one rule for every reader, a Contributor included, read from the database.
test('an Agent the reader has not written to is new, one they have is known, and a refused count fails the chat', async () => {
 const counted = { conversations: { count: 0, error: null } };
 const audience = (others, everyone) => ({ agent_audience: { data: [{ others, everyone }], error: null } });
 for (const owner of [true, false]) {
  const facts = { ...reader, main: false, fresh: false, owner };
  assert.deepEqual(await emptyChatFacts(fake({ ...counted, ...audience(true, true) }), facts), { state: 'new', works: 'team', owners: [] });
  assert.deepEqual(await emptyChatFacts(fake({ ...counted, ...audience(true, false) }), facts), { state: 'new', works: 'part', owners: [] });
  assert.deepEqual(await emptyChatFacts(fake({ ...counted, ...audience(false, false) }), facts), { state: 'new', works: 'you', owners: [] });
 }
 const facts = { ...reader, main: false, fresh: false, owner: true };
 assert.deepEqual(await emptyChatFacts(fake({ ...audience(true, true), conversations: { count: 2, error: null } }), facts), { state: 'known', owners: [] });
 await assert.rejects(emptyChatFacts(fake({ ...audience(true, true), conversations: { count: null, error: { message: 'count refused' } } }), facts), { message: 'count refused' });
});

test('whom a new Agent works with is asked of this Agent in this Company, and never in a Company worked alone', async () => {
 const facts = { ...reader, main: false, fresh: false, owner: false };
 const asked = [];
 const db = fake({ conversations: { count: 0, error: null }, agent_audience: args => { asked.push(args); return { data: [{ others: true, everyone: false }], error: null }; } });
 assert.deepEqual(await emptyChatFacts(db, facts), { state: 'new', works: 'part', owners: [] });
 assert.deepEqual(asked, [{ c: 'co-1', agent: 'ag-2' }]);
 assert.deepEqual(await emptyChatFacts(fake({ conversations: { count: 0, error: null }, agent_audience: refused }), { ...facts, alone: true }), { state: 'new', works: 'you', owners: [] });
});

test('whom a new Agent works with is read, never guessed: a refused answer fails the chat', async () => {
 const facts = { ...reader, main: false, fresh: false, owner: true };
 const counted = { conversations: { count: 0, error: null } };
 await assert.rejects(emptyChatFacts(fake({ ...counted, agent_audience: refused }), facts), { message: 'permission denied' });
 // An Agent the reader has written to draws no such line, so its answer cannot fail that chat.
 const written = { conversations: { count: 1, error: null } };
 for (const owner of [true, false]) {
  assert.deepEqual(await emptyChatFacts(fake({ ...written, agent_audience: refused }), { ...facts, owner }), { state: 'known', owners: [] });
  assert.deepEqual(await emptyChatFacts(fake({ ...written, agent_audience: { data: [], error: null } }), { ...facts, owner }), { state: 'known', owners: [] });
 }
});

// #5232: agent_audience answers no row for an Agent the reader no longer sees, one removed since the page listed it.
test('an Agent removed since the page listed it is gone, not a read that failed', async () => {
 const facts = { ...reader, main: false, fresh: false, owner: true };
 const gone = { conversations: { count: 0, error: null }, agent_audience: { data: [], error: null } };
 assert.deepEqual(await emptyChatFacts(fake(gone), facts), { state: 'gone', owners: [] });
});

// A Company worked alone may still have a Manager or a Contributor (an unanswered Company can answer alone with one,
// supabase/tests/alone_team.sql). Only an Administrator adds an Agent (decision 0074, point 8), so they read the main
// Agent's empty chat as a Member, told whom to ask, and are never offered to make one (#1202).
test('in a Company worked alone the Administrator reads it alone, and anyone else as a Member told the Owners', async () => {
 const facts = { ...reader, alone: true, main: true, fresh: false };
 assert.deepEqual(await emptyChatFacts(fake({ members: refused }), { ...facts, owner: true }), { state: 'main', reader: 'owner', owners: [] });
 assert.deepEqual(await emptyChatFacts(fake({ members: owners }), { ...facts, me: 'youssef', owner: false }), { state: 'main', reader: 'member', owners: ['Omar', 'Sara'] });
});
