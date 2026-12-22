import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeHermes } from './fake-hermes.mjs';
import { addQuickCommand, readQuickCommands, removeQuickCommand } from '../lib/engine/quick-commands.mjs';
import { commandsFor, typedCommand } from '../lib/engine-commands.mjs';

// An Agent's quick commands (#3707 closing slice): aliases kept in its Engine profile's config.yaml, read and written
// through gtmworks's plugin route; never a shell command (ADR 0018). The chat gate resolves an alias to the command it
// names and checks that command's Role.
const make = async () => {
 const fake = await fakeHermes();
 fake.settings.profiles.set('co-test', { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: {}, credentials: {} });
 return { fake, connection: { address: fake.address, managementAddress: fake.managementAddress, profile: 'co-test', key: fake.settings.key } };
};

test('an alias quick command is read, added once, listed and removed on the Agent\'s profile', async () => {
 const { fake, connection } = await make();
 try {
  assert.deepEqual(await readQuickCommands(connection), { state: 'found', commands: [] });
  const made = await addQuickCommand(connection, { name: 'weekly', target: '/goal Write the weekly report' });
  assert.equal(made.state, 'saved');
  assert.deepEqual(made.commands, [{ name: 'weekly', target: '/goal Write the weekly report' }]);
  assert.deepEqual(fake.settings.profiles.get('co-test').config.quick_commands, { weekly: { type: 'alias', target: '/goal Write the weekly report' } });
  // The socket catalogue sees the Engine's own "User commands" entry.
  assert.equal(fake.settings.chat.quick.get('weekly'), 'alias → /goal Write the weekly report');
  assert.equal((await addQuickCommand(connection, { name: 'weekly', target: '/refine' })).state, 'exists');
  for (const input of [
   { name: 'Bad Name', target: '/goal x' }, { name: 'ok', target: 'no slash' }, { name: 'ok', target: '/goal\nnewline' },
   { name: 'loop', target: '/loop extra words' },
  ]) {
   const bad = await addQuickCommand(connection, input);
   assert.equal(bad.state, 'invalid', JSON.stringify(input));
  }
  assert.equal((await removeQuickCommand(connection, 'weekly')).state, 'saved');
  assert.deepEqual((await readQuickCommands(connection)).commands, []);
  assert.equal((await removeQuickCommand(connection, 'weekly')).state, 'missing');
  assert.equal((await readQuickCommands({ ...connection, key: 'wrong' })).state, 'refused');
 } finally { await fake.close(); }
});

test('the chat gate lists and resolves an alias for the Roles that may run its target, and refuses a held target', () => {
 const catalogue = {
  commands: [{ name: '/goal', description: 'Set a goal' }, { name: '/plan', description: 'Plan first' }],
  aliases: {}, skills: [], plugins: [],
  quick: ['/weekly', '/locked', '/shell'],
  quickAliases: { '/weekly': '/goal Write the weekly report', '/locked': '/model reset' },
 };
 const contrib = commandsFor('contributor', catalogue);
 assert.ok(contrib.commands.some(command => command.name === '/weekly'), 'the writer sees the alias');
 assert.ok(!contrib.commands.some(command => command.name === '/shell'), 'a shell quick command is never listed');
 assert.ok(!contrib.commands.some(command => command.name === '/locked'), 'an alias of a held command is never listed');
 assert.deepEqual(typedCommand('contributor', '/weekly March', catalogue), { kind: 'command', name: '/goal', arg: 'Write the weekly report March' });
 assert.deepEqual(typedCommand('contributor', '/locked', catalogue), { kind: 'refused', name: '/model', who: 'hidden' });
 assert.deepEqual(typedCommand('contributor', '/shell', catalogue), { kind: 'refused', name: '/shell', who: 'hidden' });
 assert.deepEqual(commandsFor('viewer', catalogue), { commands: [], skills: [], plugins: [] });
});
