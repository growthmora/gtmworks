import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeHermes } from './fake-hermes.mjs';
import { parseLogLine, readEngineHooks, readEngineLogs, readEngineSystem, runEngineAction } from '../lib/engine/engine-ops.mjs';

// The Engine operations surface (#3707 closing slice): Settings › Engine logs and system reads the Engine's own logs,
// host stats, configured hooks and diagnostic actions (doctor, security audit, prompt size) through its management routes,
// never storing them. The fake Engine answers as the pinned Engine does (hermes_cli/web_routers/status.py, ops.py).
const make = async () => {
 const fake = await fakeHermes();
 fake.settings.profiles.set('co-test', { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: {}, credentials: {} });
 return { fake, connection: { address: fake.address, managementAddress: fake.managementAddress, profile: 'co-test', key: fake.settings.key } };
};

test('logs are read file by file, filtered by level, and never as a zero-length failure', async () => {
 const { fake, connection } = await make();
 try {
  const all = await readEngineLogs(connection, { file: 'agent' });
  assert.equal(all.state, 'found');
  assert.equal(all.file, 'agent');
  assert.equal(all.lines.length, 2);
  assert.deepEqual(all.entries.map(entry => [entry.timestamp, entry.level, entry.source, entry.message, entry.raw]), [
   ['2026-12-22 10:00:00', 'info', 'agent', 'agent started', '2026-12-22 10:00:00 INFO agent started'],
   ['2026-12-22 10:01:00', 'error', 'agent', 'a sample error', '2026-12-22 10:01:00 ERROR a sample error'],
  ]);
  const errors = await readEngineLogs(connection, { file: 'agent', level: 'error' });
  assert.deepEqual(errors.lines, ['2026-12-22 10:01:00 ERROR a sample error']);
  const warnings = await readEngineLogs(connection, { file: 'agent', level: 'warning' });
  assert.deepEqual(warnings.lines, ['2026-12-22 10:01:00 ERROR a sample error']);
  const gateway = await readEngineLogs(connection, { file: 'gateway', level: 'all' });
  assert.deepEqual(gateway.lines, ['2026-12-22 10:02:00 INFO gateway ready']);
  // An unknown file falls back to agent, and an Engine that cannot be asked is unreachable, never empty.
  assert.equal((await readEngineLogs(connection, { file: '../etc' })).file, 'agent');
  const wrong = await readEngineLogs({ ...connection, key: 'wrong' }, {});
  assert.deepEqual([wrong.state, wrong.lines], ['refused', null]);
  // An unknown profile is the Engine's 404, mapped to unreachable.
  assert.equal((await readEngineLogs({ ...connection, profile: 'co-missing' }, {})).state, 'unreachable');
 } finally { await fake.close(); }
});

test('an Engine log line reads as timestamp, level, source and message, and an unknown shape stays whole', () => {
 assert.deepEqual(parseLogLine('2026-11-20 18:48:20,130 WARNING tools.environments.file_sync: conflict on SKILL.md', 'agent'), {
  timestamp: '2026-11-20 18:48:20,130', level: 'warning', source: 'tools.environments.file_sync',
  message: 'conflict on SKILL.md', raw: '2026-11-20 18:48:20,130 WARNING tools.environments.file_sync: conflict on SKILL.md',
 });
 assert.deepEqual(parseLogLine('2026-12-22 10:02:00 ERROR gateway: connection refused', 'gateway'), {
  timestamp: '2026-12-22 10:02:00', level: 'error', source: 'gateway', message: 'connection refused', raw: '2026-12-22 10:02:00 ERROR gateway: connection refused',
 });
 assert.deepEqual(parseLogLine('a line the Engine wrote without a timestamp', 'mcp'), {
  timestamp: null, level: 'info', source: 'mcp', message: 'a line the Engine wrote without a timestamp', raw: 'a line the Engine wrote without a timestamp',
 });
});

test('system stats, hooks and the three diagnostic actions are the Engine\'s own answers', async () => {
 const { fake, connection } = await make();
 try {
  const system = await readEngineSystem(connection);
  assert.equal(system.state, 'found');
  assert.equal(system.system.version, 'v0.23.0');
  assert.equal(system.system.os, 'Linux 6.8.0');
  assert.equal(system.system.memory.percent, 25);
  assert.equal(system.system.uptimeSeconds, 93784);

  fake.settings.hooks = [
   { event: 'pre_tool_call', command: 'scripts/check.sh', allowed: true, executable: true },
   { event: 'post_tool_call', command: 'scripts/log.py', allowed: false, executable: false },
  ];
  const hooks = await readEngineHooks(connection);
  assert.equal(hooks.state, 'found');
  assert.deepEqual(hooks.hooks.map(hook => [hook.event, hook.command, hook.allowed, hook.executable]), [
   ['pre_tool_call', 'scripts/check.sh', true, true],
   ['post_tool_call', 'scripts/log.py', false, false],
  ]);
  assert.ok(hooks.validEvents.includes('pre_tool_call'));

  for (const [action, expected] of [['doctor', 'doctor: all checks passed'], ['audit', 'security audit: no findings'], ['prompt', 'prompt size: 12000 tokens']]) {
   const done = await runEngineAction(connection, action);
   assert.equal(done.state, 'done', action);
   assert.deepEqual(done.lines, [expected]);
  }
  assert.equal((await runEngineAction(connection, 'not-an-action')).state, 'failed');
 } finally { await fake.close(); }
});
