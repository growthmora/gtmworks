import { test } from 'node:test';
import assert from 'node:assert/strict';
import { latestActivity, agentLogFilter, pickTab, fileSize, worksWith } from '../lib/agent-details.mjs';
import { matchesFilters } from '../lib/activity-log.mjs';

test('latest activity is the newest three rows of the last week, newest first', () => {
 const rows = [
  { id: 1, created_at: '2026-06-01T09:00:00Z' },
  { id: 2, created_at: '2026-06-10T09:00:00Z' },
  { id: 3, created_at: '2026-06-12T09:00:00Z' },
  { id: 4, created_at: '2026-06-11T09:00:00Z' },
  { id: 5, created_at: '2026-06-12T09:00:00Z' },
 ];
 assert.deepEqual(latestActivity(rows, '2026-06-05T00:00:00Z').map(row => row.id), [5, 3, 4]);
 assert.deepEqual(latestActivity(rows, '2026-06-11T12:00:00Z').map(row => row.id), [5, 3]);
 assert.deepEqual(latestActivity(rows, '2026-06-13T00:00:00Z'), []);
});

test('the Agent\'s log is what it did and what was done to it, as the Activity log\'s "About" an Agent filters it', () => {
 const agent = '65000000-0000-0000-0000-000000000004';
 assert.equal(agentLogFilter(agent), `and(actor_kind.eq.agent,actor_id.eq.${agent}),agent_id.eq.${agent}`);
 const who = { kind: 'about', id: agent };
 assert.equal(matchesFilters({ actor_kind: 'agent', actor_id: agent }, who, null), true);
 assert.equal(matchesFilters({ actor_kind: 'person', actor_id: 'omar', agent_id: agent }, who, null), true);
 assert.equal(matchesFilters({ actor_kind: 'person', actor_id: agent }, who, null), false);
});

test('the panel opens on the tab its address names, Memory included since it opens (#350), and on Activity for anything else', () => {
 assert.deepEqual(['activity', 'tasks', 'files', 'memory', 'log'].map(pickTab), ['activity', 'tasks', 'files', 'memory', 'log']);
 for (const other of ['Files', '', undefined, ['files']]) assert.equal(pickTab(other), 'activity');
});

test('a file\'s size reads as the reference writes it, in Latin digits', () => {
 assert.deepEqual([300, 88064, 1048576 * 12.4, 1048576 * 240].map(fileSize), ['300 B', '86 KB', '12.4 MB', '240 MB']);
 assert.equal(fileSize(1536), '2 KB', 'kilobytes are whole, as the reference writes them');
});

// A Conversation's files are its Engine session's, shown where it opens (#880, #883): the Agent's files are the ones it
// handed over in a channel the reader is in, newest first, each named for its channel.
// #1455: the same rule for every reader. "you" in a Company worked alone or when no other active Member sees the
// Agent, "the whole team" only when every active Member does, and "part of the team" between.
test('a new Agent works with you, the whole team only when every Member sees it, and part of the team between', () => {
 assert.equal(worksWith({ alone: true, others: true, everyone: false }), 'you', 'a Company worked alone');
 assert.equal(worksWith({ alone: true, others: false, everyone: false }), 'you', 'a Company worked alone with its Agent hidden from its Contributor');
 assert.equal(worksWith({ alone: false, others: false, everyone: false }), 'you', 'one Administrator and a Contributor who lacks it');
 assert.equal(worksWith({ alone: false, others: true, everyone: false }), 'part', 'two Administrators and a Contributor who lacks it');
 assert.equal(worksWith({ alone: false, others: true, everyone: true }), 'team', 'the Contributor was given it');
});
