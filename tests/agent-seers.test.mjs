import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agentSeers, seenBy } from '../lib/agent-seers.mjs';

// #1548: who sees a made Agent, as its card says it. A database that answers each table with one fixed result, as a
// Supabase query resolves it, and records what each read asked.
const refused = { data: null, error: { message: 'permission denied' } };
const fake = (answers, asked = []) => ({ from: table => {
 const query = { select: () => query, eq: (...args) => { asked.push([table, 'eq', ...args]); return query; }, is: () => query, neq: (...args) => { asked.push([table, 'neq', ...args]); return query; }, then: (ok, no) => Promise.resolve(answers[table] ?? { data: [], error: null }).then(ok, no) };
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
