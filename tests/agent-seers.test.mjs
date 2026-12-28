import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agentSeers, agentSeersPage, newReaders, seenBy, teamMembers } from '../lib/agent-seers.mjs';

// #1548: who sees a made Agent, as its card says it. A database that answers each table with one fixed result, as a
// Supabase query resolves it, and records what each read asked.
const refused = { data: null, error: { message: 'permission denied' } };
// A table's answer given as a function is asked with the range of each page.
const fake = (answers, asked = []) => ({ from: table => {
 let range = null;
 const answer = () => typeof answers[table] === 'function' ? answers[table](range) : answers[table] ?? { data: [], error: null };
 const query = { select: () => query, eq: (...args) => { asked.push([table, 'eq', ...args]); return query; }, is: () => query, neq: (...args) => { asked.push([table, 'neq', ...args]); return query; },
  order: column => { asked.push([table, 'order', column]); return query; }, range: (from, to) => { range = [from, to]; asked.push([table, 'range', from, to]); return query; },
  then: (ok, no) => Promise.resolve(answer()).then(ok, no) };
 return query;
}, rpc: (name, args) => { asked.push([name, args]); return Promise.resolve(answers[name] ?? { data: [], error: null }); } });
const agent = { data: [{ id: 'ag-2', is_default: false }], error: null };
const team = { data: [{ person_id: 'p-mona', role: 'contributor', people: { name: 'Mona' } }, { person_id: 'p-sara', role: 'manager', people: { name: 'Sara' } }], error: null };
const facts = { company: 'co-1', agent: 'ag-2', choose: true };

test('an Agent just made is seen by the Administrators only, and the chooser reads every other Member, Managers first, each off', async () => {
 const asked = [];
 assert.deepEqual(await agentSeers(fake({ hermes_agents: agent, members: team }, asked), facts), {
  seen: 'admins', count: null,
  members: [{ person: 'p-sara', name: 'Sara', role: 'manager', on: false }, { person: 'p-mona', name: 'Mona', role: 'contributor', on: false }],
 });
 assert.ok(asked.some(row => row[0] === 'members' && row[1] === 'neq' && row[2] === 'role' && row[3] === 'owner'), 'an Administrator is not offered: they see every Agent');
 assert.ok(asked.some(row => row[0] === 'member_agent_access' && row[2] === 'agent_id' && row[3] === 'ag-2'), 'only this Agent\'s rows');
});

test('one Member given the Agent reads as Administrators and 1 Member; every one of them as everyone', async () => {
 assert.deepEqual(await agentSeers(fake({ hermes_agents: agent, members: team, member_agent_access: { data: [{ person_id: 'p-mona' }], error: null } }), facts),
  { seen: 'some', count: 1, members: [{ person: 'p-sara', name: 'Sara', role: 'manager', on: false }, { person: 'p-mona', name: 'Mona', role: 'contributor', on: true }] });
 assert.deepEqual(seenBy([{ on: true }, { on: true }]), { seen: 'everyone', count: null });
 assert.deepEqual(seenBy([]), { seen: 'admins', count: null }, 'a Company of Administrators alone: nobody else to see it');
});

test('the main Agent is seen by everyone with nothing to choose; an Agent the reader does not see, and a refused read, are not drawn as a guess', async () => {
 assert.deepEqual(await agentSeers(fake({ hermes_agents: { data: [{ id: 'ag-2', is_default: true }], error: null } }), facts), { seen: 'everyone', count: null, members: null });
 assert.equal(await agentSeers(fake({ hermes_agents: { data: [], error: null } }), facts), null);
 await assert.rejects(agentSeers(fake({ hermes_agents: agent, member_agent_access: refused }), facts), { message: 'permission denied' });
});

test('a reader who may not choose is told only what agent_audience answers every reader, counting no one', async () => {
 const asked = [];
 const read = everyone => agentSeers(fake({ agent_audience: { data: [{ others: true, everyone }], error: null } }, asked), { ...facts, choose: false });
 assert.deepEqual(await read(false), { seen: 'some', count: null, members: null });
 assert.deepEqual(await read(true), { seen: 'everyone', count: null, members: null });
 assert.deepEqual(asked[0], ['agent_audience', { c: 'co-1', agent: 'ag-2' }]);
 assert.ok(!asked.some(row => row[0] === 'member_agent_access'), 'no other Member\'s row is read');
 assert.equal(await agentSeers(fake({}), { ...facts, choose: false }), null, 'an Agent hidden from them answers nothing');
 await assert.rejects(agentSeers(fake({ agent_audience: refused }), { ...facts, choose: false }), { message: 'permission denied' });
});

test('a Company past the 1,000 rows PostgREST answers at once is read a page at a time, in order, so every Member is counted', async () => {
 const asked = [];
 const people = Array.from({ length: 1001 }, (_, index) => ({ person_id: `p-${String(index).padStart(4, '0')}`, role: 'contributor', people: { name: `M${index}` } }));
 const paged = list => ([from, to]) => ({ data: list.slice(from, to + 1), error: null });
 // Every Member but the last on the second page has the Agent: not everyone, and 1,000 counted.
 const seers = await agentSeers(fake({ hermes_agents: agent, members: paged(people), member_agent_access: paged(people.slice(0, 1000).map(({ person_id }) => ({ person_id }))) }, asked), facts);
 assert.equal(seers.members.length, 1001);
 assert.deepEqual([seers.seen, seers.count], ['some', 1000]);
 assert.equal(seers.members.find(member => member.person === 'p-1000').on, false);
 assert.deepEqual(asked.filter(row => row[0] === 'members' && row[1] === 'range').map(row => row.slice(2)), [[0, 999], [1000, 1999]]);
 assert.deepEqual(asked.filter(row => row[0] === 'member_agent_access' && row[1] === 'range').map(row => row.slice(2)), [[0, 999], [1000, 1999]]);
 assert.ok(['members', 'member_agent_access'].every(table => asked.some(row => row[0] === table && row[1] === 'order' && row[2] === 'person_id')), 'each read in a stable order');
});

// #3371: the main Agent's read of the Company's Members, each with their Role and the Agents they may talk to: agent_visible_to
// read the other way, from the Members' side.
const seats = {
 members: { data: [
  { person_id: 'p-mona', role: 'contributor', people: { name: 'Mona' } },
  { person_id: 'p-omar', role: 'owner', people: { name: 'Omar' } },
  { person_id: 'p-sara', role: 'manager', people: { name: 'Sara' } },
 ], error: null },
 hermes_agents: { data: [
  { id: 'ag-writer', name: 'Writer', is_default: false },
  { id: 'ag-main', name: 'Lead', is_default: true },
  { id: 'ag-ads', name: 'Ads', is_default: false },
 ], error: null },
 member_agent_access: { data: [{ person_id: 'p-mona', agent_id: 'ag-ads' }], error: null },
};

test('every Member is read with a name, a Role and the Agents they may talk to: an Administrator all, another Member the main Agent and those chosen for them', async () => {
 assert.deepEqual(await teamMembers(fake(seats), { company: 'co-1' }), [
  { name: 'Omar', role: 'Administrator', agents: ['Lead', 'Ads', 'Writer'] },
  { name: 'Sara', role: 'Manager', agents: ['Lead'] },
  { name: 'Mona', role: 'Contributor', agents: ['Lead', 'Ads'] },
 ], 'Administrators first and Agents main first, then by name; nothing but a name, a Role and Agent names');
 await assert.rejects(teamMembers(fake({ ...seats, member_agent_access: refused }), { company: 'co-1' }), { message: 'permission denied' }, 'a refused read throws, never answers a Company of no Members');
});

// A Company's access rows are many to a Member: pages ordered by the Member alone could read one row twice and another never.
test('the access rows of a whole Company are paged in an order no two of them share', async () => {
 const asked = [];
 await teamMembers(fake(seats, asked), { company: 'co-1' });
 assert.deepEqual(asked.filter(row => row[0] === 'member_agent_access' && row[1] === 'order').map(row => row[2]), ['person_id', 'agent_id']);
});

// #3994: an Agent's page names every active Member who sees it, Administrator included, to a reader who may manage
// access; the main Agent is seen by every Member. An Agent hidden from them, or a refused read, is null.
test('an Agent\'s page names every Member who sees it, Administrators included, and the main Agent names every Member', async () => {
 const asked = [];
 const admins = { data: [{ person_id: 'p-omar', role: 'owner', people: { name: 'Omar' } }, { person_id: 'p-sara', role: 'manager', people: { name: 'Sara' } }, { person_id: 'p-mona', role: 'contributor', people: { name: 'Mona' } }], error: null };
 const access = { data: [{ person_id: 'p-mona' }], error: null };
 assert.deepEqual(await agentSeersPage(fake({ hermes_agents: agent, members: admins, member_agent_access: access }, asked), { company: 'co-1', agent: 'ag-2' }), {
  seen: 'some', count: 1,
  members: [
   { person: 'p-omar', name: 'Omar', role: 'owner', on: true },
   { person: 'p-sara', name: 'Sara', role: 'manager', on: false },
   { person: 'p-mona', name: 'Mona', role: 'contributor', on: true }],
 });
 assert.deepEqual(await agentSeersPage(fake({ hermes_agents: { data: [{ id: 'ag-2', is_default: true }], error: null }, members: admins }), { company: 'co-1', agent: 'ag-2' }), {
  seen: 'everyone', count: null,
  members: [
   { person: 'p-omar', name: 'Omar', role: 'owner', on: true },
   { person: 'p-sara', name: 'Sara', role: 'manager', on: true },
   { person: 'p-mona', name: 'Mona', role: 'contributor', on: true }],
 });
 assert.equal(await agentSeersPage(fake({ hermes_agents: { data: [], error: null } }), { company: 'co-1', agent: 'ag-2' }), null);
 await assert.rejects(agentSeersPage(fake({ hermes_agents: agent, members: admins, member_agent_access: refused }), { company: 'co-1', agent: 'ag-2' }), { message: 'permission denied' });
});

// #5426: who would newly read an Agent's words, when another Agent's Routine is handed them.
test('a Member who sees the waiting Agent and not a source is named with that source; one who sees neither, or both, is not', async () => {
 const [lead, ads, cash] = [['ag-main', 'Lead', true], ['ag-ads', 'Ads', false], ['ag-cash', 'Cash', false]].map(([agent, name, main]) => ({ agent, name, main }));
 const access = { data: [['p-mona', 'ag-ads'], ['p-sara', 'ag-ads'], ['p-sara', 'ag-cash']].map(([person_id, agent_id]) => ({ person_id, agent_id })), error: null };
 const asked = [];
 const db = fake({ members: team, member_agent_access: access }, asked); db.from = (from => table => { const query = from(table); query.in = () => query; return query; })(db.from);
 const read = (agent, sources) => newReaders(db, { company: 'co-1', agent, sources });
 assert.deepEqual(await read(lead, [ads, cash]), [{ name: 'Mona', agents: ['Cash'] }], 'everyone sees the main Agent');
 assert.deepEqual(await read(ads, [cash]), [{ name: 'Mona', agents: ['Cash'] }]);
 assert.deepEqual(await read(cash, [ads]), [], 'Mona does not see Cash, so reads nothing there');
 asked.length = 0; assert.deepEqual(await read(ads, [lead, ads]), []); assert.deepEqual(asked, [], 'the main Agent\'s words, and its own, are read already');
 const refusing = fake({ members: refused }); refusing.from = (from => table => { const query = from(table); query.in = () => query; return query; })(refusing.from);
 await assert.rejects(newReaders(refusing, { company: 'co-1', agent: lead, sources: [ads] }), { message: 'permission denied' });
});
