import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agentFaceStates, seeAgentFailure, wakeAgent } from '../lib/agent-face-states.ts';
import { forgetTeamWaits, teamRun, teamWait } from '../lib/open-turns.mjs';
import { endRoutinesRead, forgetRunningRoutines } from '../lib/running-routines.mjs';

// The database's answer to one call, as the signed-in reader (supabase/tests/agent_face_states.sql proves what it says).
const database = (/** @type {Record<string, {data:unknown, error:unknown}>} */ answers) => {
 /** @type {{name:string, args:unknown}[]} */
 const calls = [];
 return { calls, rpc: async (/** @type {string} */ name, /** @type {unknown} */ args) => { calls.push({ name, args }); return answers[name] ?? { data: null, error: { message: 'missing' } }; } };
};
const row = (/** @type {Record<string, unknown>} */ over) => ({ agent: 'a1', state: 'idle', working: false, waiting: false, failed_at: null, failed_conversation: null,
 failed_channel: null, failed_card: null, last_work_at: null, created_at: '2026-10-01T00:00:00Z', woken_at: null, ...over });

test('each Agent the reader sees carries its one state and where it failed; one the read left out is idle', async () => {
 const db = database({ agent_face_states: { error: null, data: [
  row({ agent: 'a1', state: 'stuck', failed_at: '2026-11-24T10:00:00Z', failed_conversation: 'cv-1', last_work_at: '2026-11-24T09:58:00Z' }),
  row({ agent: 'a2', state: 'waiting', working: true, waiting: true }),
  row({ agent: 'a3', state: 'asleep' }),
 ] } });
 const faces = await agentFaceStates(/** @type {any} */ (db), 'co-1');
 assert.deepEqual(db.calls, [{ name: 'agent_face_states', args: { c: 'co-1' } }]);
 assert.equal(faces.available, true);
 assert.deepEqual(faces.of('a1'), { state: 'stuck', working: false, waiting: false, failedAt: '2026-11-24T10:00:00Z', failedIn: { conversation: 'cv-1' },
  lastWorkAt: '2026-11-24T09:58:00Z', createdAt: '2026-10-01T00:00:00Z', wokenAt: null });
 assert.equal(faces.of('a2').state, 'waiting');
 assert.equal(faces.of('a2').working, true);
 assert.equal(faces.of('a3').state, 'asleep');
 assert.deepEqual(faces.states, { a1: 'stuck', a2: 'waiting', a3: 'asleep' }, 'what the sidebar\'s poll carries to the browser: the state alone');
 assert.deepEqual(faces.of('hidden'), { state: 'idle', working: false, waiting: false, failedAt: null, failedIn: null, lastWorkAt: null, createdAt: null, wokenAt: null });
});

test('a read that fails says so, and every face is idle rather than a guess', async () => {
 const faces = await agentFaceStates(/** @type {any} */ (database({ agent_face_states: { data: null, error: { message: 'down' } } })), 'co-1');
 assert.equal(faces.available, false);
 assert.equal(faces.of('a1').state, 'idle');
 assert.deepEqual(faces.states, {});
});

// #1035: a Routine the web server read as running is the Agent's work, merged with what the database computes; what waits
// on the reader still comes first, and the routine's run is work over a face the database called stuck.
test('a Routine running now makes its Agent working, unless something waits on the reader (#1035)', async () => {
 forgetRunningRoutines();
 const at=Date.now();
 endRoutinesRead('co-routine', {
  p1: { agent: 'a1', at, runs: [{ routine_id: 'abc123', started_at: new Date(at-60_000).toISOString() }] },
  p2: { agent: 'a2', at, runs: [{ routine_id: 'ghi789', started_at: new Date(at-60_000).toISOString() }] },
  p3: { agent: 'a3', at, runs: [{ routine_id: 'def456', started_at: new Date(at-60_000).toISOString() }] },
 });
 const faces = await agentFaceStates(/** @type {any} */ (database({ agent_face_states: { error: null, data: [
  row({ agent: 'a1', state: 'idle' }),
  row({ agent: 'a2', state: 'waiting', waiting: true }),
  row({ agent: 'a3', state: 'stuck', failed_at: '2026-11-29T10:00:00Z', failed_conversation: 'cv-1' }),
  row({ agent: 'a4', state: 'idle' }),
 ] } })), 'co-routine');
 assert.equal(faces.of('a1').state, 'working');
 assert.equal(faces.of('a1').working, true);
 assert.equal(faces.of('a2').state, 'waiting', 'what waits on the reader comes first');
 assert.equal(faces.of('a2').working, true, 'while its Routine runs too');
 assert.equal(faces.of('a3').state, 'working', 'a Routine running now is newer than its last failure');
 assert.equal(faces.of('a3').failedIn?.conversation, 'cv-1', 'and the failure it may open is kept');
 assert.equal(faces.of('a4').state, 'idle', 'an Agent no Routine runs is what the database said');
 assert.deepEqual(faces.states, { a1: 'working', a2: 'waiting', a3: 'working', a4: 'idle' });
});

// #923: Channels are switched off, so a failure the database still places in a Channel names no place to open.
test('a failure in a Conversation names that place, and one in a Channel names none', async () => {
 const faces = await agentFaceStates(/** @type {any} */ (database({ agent_face_states: { error: null, data: [
  row({ agent: 'a1', state: 'stuck', failed_at: '2026-11-24T10:00:00Z', failed_conversation: 'cv-1' }),
  row({ agent: 'a2', state: 'stuck', failed_at: '2026-11-24T10:00:00Z', failed_channel: 'ch-1' }),
 ] } })), 'co-1');
 assert.deepEqual(faces.of('a1').failedIn, { conversation: 'cv-1' });
 assert.deepEqual(faces.of('a2').failedIn, null);
});

test('opening a place marks what failed there seen, for the reader, and says how many it cleared', async () => {
 const db = database({ see_agent_failure: { data: 1, error: null } });
 assert.equal(await seeAgentFailure(/** @type {any} */ (db), 'co-1', { conversation: 'cv-1' }), 1);
 assert.equal(await seeAgentFailure(/** @type {any} */ (db), 'co-1', { card: 7 }), 1);
 assert.deepEqual(db.calls, [{ name: 'see_agent_failure', args: { c: 'co-1', conversation: 'cv-1' } }, { name: 'see_agent_failure', args: { c: 'co-1', card: 7 } }]);
 assert.equal(await seeAgentFailure(/** @type {any} */ (database({})), 'co-1', { conversation: 'cv-1' }), null, 'a call that failed clears nothing it can name');
});

test('opening an Agent\'s chat wakes it for the reader', async () => {
 const db = database({ wake_agent: { data: true, error: null } });
 assert.equal(await wakeAgent(/** @type {any} */ (db), 'co-1', 'a1'), true);
 assert.deepEqual(db.calls, [{ name: 'wake_agent', args: { c: 'co-1', agent: 'a1' } }]);
 assert.equal(await wakeAgent(/** @type {any} */ (database({ wake_agent: { data: false, error: null } })), 'co-1', 'hidden'), false);
 assert.equal(await wakeAgent(/** @type {any} */ (database({})), 'co-1', 'a1'), false);
});

test('a Team chat that asks makes its Agent wait on who may write, and says nothing new to a Viewer (ADR 0041)', async () => {
 const rows = { agent_face_states: { error: null, data: [row({ agent: 'a1' }), row({ agent: 'a2', state: 'stuck' })] } };
 teamWait('a1', 'co-team', true); teamWait('hidden', 'co-team', true);
 try {
  const writer = await agentFaceStates(/** @type {any} */ (database({ ...rows, conversation_can_write: { data: true, error: null } })), 'co-team');
  assert.deepEqual(writer.states, { a1: 'waiting', a2: 'stuck' }, 'an Agent the reader does not see has no state at all');
  assert.equal(writer.of('a1').waiting, true);
  assert.deepEqual(writer.asks, { a1: false }, 'no Turn of it is open here: there is nothing for a stop to reach');
  const viewer = await agentFaceStates(/** @type {any} */ (database({ ...rows, conversation_can_write: { data: false, error: null } })), 'co-team');
  assert.deepEqual(viewer.states, { a1: 'idle', a2: 'stuck' });
  assert.deepEqual(viewer.asks, {});
 } finally { forgetTeamWaits(); }
 const db = database(rows);
 assert.equal((await agentFaceStates(/** @type {any} */ (db), 'co-team')).of('a1').state, 'idle');
 assert.deepEqual(db.calls.map(call => call.name), ['agent_face_states'], 'whether the reader may write is asked only while something waits');
});

test('a Team chat that runs a message makes its Agent working with no page on the chat, and a wait of it is one a stop reaches', async () => {
 const rows = { agent_face_states: { error: null, data: [row({ agent: 'a1' }), row({ agent: 'a2' })] }, conversation_can_write: { data: true, error: null } };
 teamRun('a1', 'co-runs', true); teamRun('a2', 'co-runs', true); teamWait('a2', 'co-runs', true);
 try {
  const faces = await agentFaceStates(/** @type {any} */ (database(rows)), 'co-runs');
  assert.deepEqual(faces.states, { a1: 'working', a2: 'waiting' });
  assert.equal(faces.of('a1').working, true);
  assert.deepEqual(faces.asks, { a2: true });
 } finally { forgetTeamWaits(); }
 assert.equal((await agentFaceStates(/** @type {any} */ (database(rows)), 'co-runs')).of('a1').state, 'idle', 'the next holder reads its own Runs');
});
