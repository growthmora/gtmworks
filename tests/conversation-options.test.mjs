import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openTurns, readOptions, sendTurn, setOption } from '../lib/engine/turns.mjs';
import { agentBuild, contextBuild } from '../lib/engine/turns/options.mjs';
import { fake, connection, ended, liveOf, onTheFakeEngine, restartHolder } from './conversation-turns-helpers.mjs';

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
 assert.deepEqual(read.options, { model: 'fake-model', provider: 'custom', fast: false, showReasoning: false, reasoningEffort: 'medium' });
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

// How much the chat thinks: read with the open options, set on the session alone, and kept with a new model, whose own
// level the Engine would else read from the Agent's configuration.
test('the chat reads and sets how much it thinks on its own session, and keeps it with a new model', async () => {
 const conversation = randomUUID();
 const opened = await openTurns(connection, { conversation, session: null });
 assert.equal(opened.state, 'open');
 const of = { conversation, session: opened.session };
 const effort = async () => (await readOptions(connection, { ...of, models: true })).options.reasoningEffort;
 assert.equal(await effort(), 'medium', 'the Agent\'s own, while the chat was given none');
 const profileBefore = structuredClone(fake.settings.profiles.get('chat'));
 const set = await setOption(connection, { ...of, key: 'effort', value: 'high' });
 assert.deepEqual([set.state, set.options.reasoningEffort, set.options.showReasoning], ['saved', 'high', false]);
 assert.equal(await effort(), 'high');
 assert.equal((await setOption(connection, { ...of, key: 'model', value: 'openai-codex/fake-model' })).state, 'saved');
 assert.equal(fake.settings.chat.modelSets.at(-1).value, 'fake-model --provider openai-codex --reasoning high');
 assert.equal(await effort(), 'high');
 for (const value of ['hardest', '', true, 'show']) assert.equal((await setOption(connection, { ...of, key: 'effort', value })).state, 'invalid', String(value));
 assert.equal(await effort(), 'high');
 assert.deepEqual(fake.settings.profiles.get('chat'), profileBefore, 'the Agent profile is left as it was');
});

// The Engine reports the Agent's level for a chat given none: carried with a model change, it would pin the chat to it, and a
// later change of the Agent's level would never reach that chat.
test('a chat given no effort of its own carries none with a new model, and follows its Agent\'s level after', async () => {
 const conversation = randomUUID();
 const opened = await openTurns(connection, { conversation, session: null });
 assert.equal(opened.state, 'open');
 const of = { conversation, session: opened.session };
 const effort = async () => (await readOptions(connection, { ...of, models: true })).options.reasoningEffort;
 const saved = structuredClone(fake.settings.profiles.get('chat'));
 try {
  assert.equal(await effort(), 'medium');
  assert.equal((await setOption(connection, { ...of, key: 'model', value: 'openai-codex/fake-model' })).state, 'saved');
  assert.equal(fake.settings.chat.modelSets.at(-1).value, 'fake-model --provider openai-codex');
  const agent = fake.settings.profiles.get('chat');
  agent.config = { ...agent.config, agent: { ...agent.config?.agent, reasoning_effort: 'xhigh' } };
  assert.equal((await setOption(connection, { ...of, key: 'model', value: 'openai-codex/fake-model' })).state, 'saved');
  assert.equal(fake.settings.chat.modelSets.at(-1).value, 'fake-model --provider openai-codex');
  assert.equal(await effort(), 'xhigh', 'the Agent\'s new level reaches the chat at its next model');
 } finally { fake.settings.profiles.set('chat', saved); }
});

// gtmworks restarted beside a running Engine knows of no choice, and the Engine's switch leaves the agent on the Agent's level
// while the session still holds the chosen one: the two differ, and the choice is given back.
test('a choice made before a restart of gtmworks outlives a model change', async () => {
 const conversation = randomUUID();
 const opened = await openTurns(connection, { conversation, session: null });
 const of = { conversation, session: opened.session };
 await setOption(connection, { ...of, key: 'effort', value: 'xhigh' });
 await sendTurn({ conversation, text: 'REPLY one' });
 await ended(conversation);
 restartHolder();
 assert.equal((await setOption(connection, { ...of, key: 'model', value: 'openai-codex/fake-model' })).state, 'saved');
 assert.equal(fake.settings.chat.modelSets.at(-1).value, 'fake-model --provider openai-codex', 'no choice is known before the switch');
 const chat = fake.settings.chat.live.get(liveOf(opened.session).live);
 assert.deepEqual([chat.runs, chat.reasoning], ['xhigh', 'xhigh'], 'the agent runs on the choice again');
 assert.equal((await readOptions(connection, { ...of, models: true })).options.reasoningEffort, 'xhigh');
});

// #5521: a session resumed afresh has no context in its usage until its next model call, so the Engine's own breakdown says it.
const storedChat = async (/** @type {string|null} */ said) => {
 const conversation = randomUUID();
 const made = await openTurns(connection, { conversation, session: null });
 if (said) { await sendTurn({ conversation, text: `REPLY ${said}` }); await ended(conversation); }
 // The Engine let the live session go, and the holder forgets the chat, as a page opened later finds it.
 restartHolder(); fake.settings.chat.live.delete(liveOf(made.session).live);
 fake.settings.chat.breakdowns.length = 0;
 return { conversation, session: made.session };
};
const wait = contextBuild.wait;
beforeEach(() => { contextBuild.wait = agentBuild.wait = 5; fake.settings.chat.agentBuilding = 0; });
after(() => { contextBuild.wait = agentBuild.wait = wait; });

test('a stored Conversation opened afresh resumes on the socket and reads its context, though it has not run since', async () => {
 const chat = await storedChat('stored');
 // Its agent is still being built when it is first asked, and the Engine then answers a window of 0.
 fake.settings.chat.agentBuilding = 2;
 const read = await readOptions(connection, chat);
 assert.equal(read.state, 'found');
 assert.equal(read.usage.input, 0, 'the resumed session has made no model call');
 assert.ok(read.usage.context?.used > 36000);
 assert.deepEqual({ ...read.usage.context, used: 0 }, { used: 0, max: 200000, percent: 18, estimated: true });
 assert.equal(fake.settings.chat.breakdowns.length, 3);
 // Its next Turn makes a model call: the usage carries the measured count, and the breakdown is asked no more.
 await sendTurn({ conversation: chat.conversation, text: 'CALL skills_list {}\nREPLY on' });
 await ended(chat.conversation);
 assert.deepEqual((await readOptions(connection, chat)).usage.context, { used: 1200, max: 200000, percent: 1 });
 assert.equal(fake.settings.chat.breakdowns.length, 3);
});

test('a session whose agent is never built is asked a fixed number of times, and its options are still read', async () => {
 const chat = await storedChat('stored');
 fake.settings.chat.agentBuilding = 100;
 const read = await readOptions(connection, chat);
 assert.deepEqual([read.state, read.usage.context, read.options.model], ['found', undefined, 'fake-model']);
 assert.equal(fake.settings.chat.breakdowns.length, contextBuild.asks);
});

// A resumed session builds its agent behind the answer, with what its stored row holds: a choice made before would be lost.
test('a chat just resumed takes an effort or fast mode only once its agent is built, and says so when it never is', async () => {
 for (const [key, value] of [['effort', 'low'], ['fast', true]]) {
  const chat = await storedChat('stored');
  fake.settings.chat.agentBuilding = 8;
  assert.equal((await setOption(connection, { ...chat, key, value })).state, 'saved', key);
  assert.equal(fake.settings.chat.agentBuilding, 0, key);
 }
 const chat = await storedChat('stored');
 fake.settings.chat.agentBuilding = 1000;
 assert.deepEqual(await setOption(connection, { ...chat, key: 'effort', value: 'low' }), { state: 'unreachable' });
 const read = await readOptions(connection, { ...chat, models: true });
 assert.deepEqual([read.state, read.options.reasoningEffort], ['found', ''], 'no level is told as the chat\'s own');
});

test('a chat with no turn has no context, though the Engine counts its prompt and tools', async () => {
 const read = await readOptions(connection, await storedChat(null));
 assert.deepEqual([read.state, read.usage.context, fake.settings.chat.breakdowns.length], ['found', undefined, 1]);
});
