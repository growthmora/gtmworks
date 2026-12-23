import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openTurns, readOptions, sendTurn, setOption } from '../lib/engine/turns.mjs';
import { fake, connection, ended, liveOf, onTheFakeEngine } from './conversation-turns-helpers.mjs';

// A Conversation's own options and context gauge (#3707 closing slice): the live session's usage (`session.usage`), its
// model, fast mode and reasoning display (`config.set` with the session id), and the models the Company offers. Nothing is
// written to the Agent's profile; the Engine keeps each choice on the session alone. The fake Engine answers as the
// pinned Engine does (tui_gateway/methods_session.py, methods_config_set.py).
onTheFakeEngine();

test('a Conversation with no session has no options to read or change', async () => {
 const conversation = randomUUID();
 assert.deepEqual(await readOptions(connection, { conversation, session: null }), { state: 'notOpen' });
 assert.deepEqual(await setOption(connection, { conversation, session: null, key: 'fast', value: true }), { state: 'notOpen' });
});

test('the chat reads its model, fast mode, reasoning and context count, and changes them on its own session alone', async () => {
 const conversation = randomUUID();
 const opened = await openTurns(connection, { conversation, session: null });
 assert.equal(opened.state, 'open');
 // A turn gives the session tokens and context to count.
 await sendTurn({ conversation, text: 'CALL skills_list {}\nREPLY hi' });
 await ended(conversation);
 const asked = () => fake.settings.managementRequests.filter(one => String(one.path).startsWith('/api/model/options')).length; const before = asked();
 const gauge = await readOptions(connection, { conversation, session: opened.session });
 assert.deepEqual([gauge.state, gauge.models, asked() - before], ['found', [], 0], 'the gauge of a listed chat asks no model list');
 const read = await readOptions(connection, { conversation, session: opened.session, models: true });
 assert.equal(read.state, 'found');
 assert.deepEqual(read.options, { model: 'fake-model', provider: 'custom', fast: false, showReasoning: false, reasoningEffort: '' });
 assert.deepEqual(read.usage, { input: 1200, output: 12, model: 'fake-model', context: { used: 1200, max: 200000, percent: 1 } });
 assert.ok(read.models.some(row => row.provider === 'openai-codex' && row.model === 'fake-model'));
 // Fast mode and show reasoning are session-scoped config.set calls; the profile is never touched.
 const profileBefore = structuredClone(fake.settings.profiles.get('chat'));
 assert.equal((await setOption(connection, { conversation, session: opened.session, key: 'fast', value: true })).state, 'saved');
 assert.equal((await readOptions(connection, { conversation, session: opened.session })).options.fast, true);
 assert.equal((await setOption(connection, { conversation, session: opened.session, key: 'reasoning', value: true })).state, 'saved');
 const shown = await readOptions(connection, { conversation, session: opened.session });
 assert.equal(shown.options.showReasoning, true);
 // A model the Company offers moves the session alone, with no --global write.
 const moved = await setOption(connection, { conversation, session: opened.session, key: 'model', value: 'openai-codex/fake-model' });
 assert.equal(moved.state, 'saved');
 assert.deepEqual([moved.options.model, moved.options.provider], ['fake-model', 'openai-codex']);
 assert.equal(fake.settings.chat.modelSets.length, 1);
 assert.equal(fake.settings.chat.modelSets[0].value, 'fake-model --provider openai-codex');
 assert.equal(fake.settings.chat.modelSets[0].confirmed, true);
 assert.equal(liveOf(opened.session).model, 'fake-model');
 assert.deepEqual(fake.settings.profiles.get('chat'), profileBefore, 'the Agent profile is left as it was');
 // A model no Provider offers, a wrong value and a missing key are refused.
 assert.equal((await setOption(connection, { conversation, session: opened.session, key: 'model', value: 'openrouter/not-offered' })).state, 'notOffered');
 assert.equal((await setOption(connection, { conversation, session: opened.session, key: 'fast', value: 'yes' })).state, 'invalid');
 assert.equal((await setOption(connection, { conversation, session: opened.session, key: 'other', value: true })).state, 'invalid');
 assert.equal(fake.settings.chat.modelSets.length, 1);
 // A session on the profile's own provider reports that provider, so the offered models match its current one.
 const savedProfile = fake.settings.profiles.get(connection.profile);
 try {
  fake.settings.profiles.set('codex-chat', { soul: '', provider: 'openai-codex', model: 'gpt-5.5', key: fake.settings.key, config: {}, credentials: {} });
  const codex = { ...connection, profile: 'codex-chat' };
  const onCodex = randomUUID();
  const openedCodex = await openTurns(codex, { conversation: onCodex, session: null });
  assert.equal(openedCodex.state, 'open');
  const profileRead = await readOptions(codex, { conversation: onCodex, session: openedCodex.session });
  assert.deepEqual([profileRead.options.model, profileRead.options.provider], ['gpt-5.5', 'openai-codex']);
  await sendTurn({ conversation: onCodex, text: 'REPLY codex' });
  await ended(onCodex);
  assert.equal((await setOption(codex, { conversation: onCodex, session: openedCodex.session, key: 'model', value: 'openai-codex/fake-model' })).state, 'saved');
  assert.equal(fake.settings.sessions.get(openedCodex.session).model, 'fake-model');
 } finally { fake.settings.profiles.delete('codex-chat'); fake.settings.profiles.set(connection.profile, savedProfile); }
});

test('a stored Conversation opened afresh resumes on the socket to read its options and usage', async () => {
 const conversation = randomUUID();
 await openTurns(connection, { conversation, session: null });
 await sendTurn({ conversation, text: 'REPLY saved' });
 await ended(conversation);
 // The holder forgets the chat, as a page opened later finds it; readOptions resumes the stored session.
 const fresh = randomUUID();
 const made = await openTurns(connection, { conversation: fresh, session: null });
 await sendTurn({ conversation: fresh, text: 'REPLY stored' });
 await ended(fresh);
 const read = await readOptions(connection, { conversation: fresh, session: made.session });
 assert.equal(read.state, 'found');
 assert.ok(read.usage.context.max > 0);
 assert.equal(typeof read.usage.context.used, 'number');
});
