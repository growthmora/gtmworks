import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { levelsOf, nearestLevel } from '../lib/engine-effort.mjs';
import { readOffered } from '../lib/engine/models.mjs';
import { agentBuild } from '../lib/engine/turns/options.mjs';
import { choose, openTurns, readChoice, readPicked, rerunTurn, sendTurn, turnEvents } from '../lib/engine/turns.mjs';
import { logTurnFallback } from '../lib/conversation-start.mjs';
import { offeredModels } from '../lib/provider-models.mjs';
import { fake, connection, liveOf, onTheFakeEngine, restartHolder, until } from './conversation-turns-helpers.mjs';

// The model and the thinking level of one Conversation (#5604, ADR 0111), picked on the Engine's session alone. The fake Engine
// answers as the pinned one does (docs/engine-probes/conversation-choice.md, tests/fake-hermes-socket/choice.mjs).
onTheFakeEngine();
const everyone = (/** @type {any[]} */ rows) => rows;
const profile = () => fake.settings.profiles.get('chat');
const lists = () => fake.settings.managementRequests.filter((/** @type {any} */ one) => String(one.path).startsWith('/api/model/options')).length;
agentBuild.wait = 2;
beforeEach(() => {
 Object.assign(profile(), { provider: 'openai-codex', model: 'fake-model', config: { agent: { reasoning_effort: 'low' } } });
 fake.settings.subscriptionModels['openai-codex'] = ['fake-model', 'big', 'plain', 'narrow'];
 fake.settings.modelCapabilities = { 'fake-model': { fast: false, reasoning: true }, big: { fast: false, reasoning: true, can_disable_reasoning: false }, plain: { fast: false, reasoning: false }, narrow: { fast: false, reasoning: true, reasoning_efforts: ['low', 'medium'] } };
 Object.assign(fake.settings.chat, { modelSets: [], effortSets: [], turnsOn: [], refuseModelSet: false, agentBuilding: 0 });
});
const over = (/** @type {string} */ conversation, /** @type {string} */ turn) => until(() => turnEvents(conversation, 0).some(event => event.kind === 'end' && event.turn === turn), 'the Turn to end');
/** A Conversation with one Turn behind it. */
async function chat() {
 const conversation = randomUUID(); const { session } = await openTurns(connection, { conversation, session: null });
 await over(conversation, (await sendTurn({ conversation, text: 'REPLY first' })).turn);
 const at = { conversation, session };
 return { ...at, live: () => liveOf(session), read: (/** @type {boolean} */ agent = false) => readChoice(connection, { ...at, agent }),
  pick: (/** @type {'model'|'effort'|'default'} */ key, /** @type {unknown} */ value = undefined, /** @type {any} */ offered = everyone) => choose(connection, { ...at, key, value, offered }),
  say: async (/** @type {string} */ words) => { const sent = await sendTurn({ conversation, text: `REPLY ${words}` }); await over(conversation, sent.turn); return { sent, on: fake.settings.chat.turnsOn.at(-1) }; } };
}

test('the levels a model takes: none without reasoning, the ones it declares, else every one, but None where its thinking cannot be turned off', () => {
 assert.deepEqual(levelsOf({ reasoning: false, reasoning_efforts: ['low'] }), []);
 assert.deepEqual(levelsOf({ reasoning: true, reasoning_efforts: ['high', 'low', 'none', 'turbo'] }), ['none', 'low', 'high']);
 const every = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
 for (const said of [null, {}, { reasoning: true }, { reasoning: true, reasoning_efforts: [], can_disable_reasoning: null }]) assert.deepEqual(levelsOf(said), every);
 assert.deepEqual(levelsOf({ reasoning: true, can_disable_reasoning: false }), every.slice(1));
 assert.deepEqual([nearestLevel('high', ['none', 'low', 'medium']), nearestLevel('medium', ['low', 'high']), nearestLevel('minimal', ['none', 'high']), nearestLevel('low', ['low']), nearestLevel('low', [])], ['medium', 'low', 'high', 'low', null]);
});

test('a model and a level picked are that session\'s alone, for its next Turn, and the Agent\'s profile and its other Conversations stay as they were', async () => {
 const one = await chat(), other = await chat(); const before = structuredClone(profile());
 assert.deepEqual((await one.read()).choice, { model: 'fake-model', provider: null, effort: 'low' }, 'no pick: it thinks as its Agent does');
 const picked = await one.pick('model', 'openai-codex/big');
 assert.deepEqual([picked.state, picked.choice], ['saved', { provider: 'openai-codex', model: 'big', effort: 'low', levels: levelsOf(fake.settings.modelCapabilities.big) }]);
 assert.equal((await one.pick('effort', 'high')).state, 'saved');
 assert.deepEqual(fake.settings.chat.modelSets.map((/** @type {any} */ set) => [set.live, set.value, set.confirmed]), [[one.live().live, 'big --provider openai-codex --session', true]], 'given no level of its own, it carries none');
 assert.deepEqual(fake.settings.chat.effortSets, [{ live: one.live().live, value: 'high' }]);
 assert.deepEqual((await one.say('on the pick')).on, { stored: one.session, model: 'big', effort: 'high' });
 assert.deepEqual((await other.say('as before')).on, { stored: other.session, model: 'fake-model', effort: 'low' });
 assert.deepEqual(profile(), before);
 // Kept by the Engine: a new process of gtmworks and a restarted Engine read and run the same.
 fake.settings.chat.restart(); restartHolder();
 const now = await one.read(true);
 assert.deepEqual([now.choice.model, now.choice.provider, now.choice.effort, now.choice.agent], ['big', 'openai-codex', 'high', { provider: 'openai-codex', model: 'fake-model', effort: 'low' }]);
 await openTurns(connection, { conversation: one.conversation, session: one.session });
 await sendTurn({ conversation: one.conversation, text: 'REPLY after the restart' }); await until(() => fake.settings.chat.turnsOn.length === 5, 'the Turn after the restart');
 assert.deepEqual(fake.settings.chat.turnsOn.at(-1), { stored: one.session, model: 'big', effort: 'high' });
});

test('a profile that keeps its switches is not changed by a pick, nor by the move off a model that is gone', async () => {
 Object.assign(profile().config, { model: { persist_switch_by_default: true } });
 const one = await chat(); const before = structuredClone(profile());
 assert.equal((await one.pick('model', 'openai-codex/big')).state, 'saved');
 fake.settings.subscriptionModels['openai-codex'] = ['fake-model'];
 assert.deepEqual((await one.say('moved')).sent.moved, { from: 'big', to: 'fake-model' });
 assert.deepEqual(profile(), before);
});

test('"Use the Agent\'s default" puts back both at once, though only the level was picked', async () => {
 const one = await chat();
 await one.pick('model', 'openai-codex/big'); await one.pick('effort', 'max');
 const back = await one.pick('default');
 assert.deepEqual([back.state, back.choice.model, back.choice.provider, back.choice.effort], ['saved', 'fake-model', 'openai-codex', 'low']);
 assert.deepEqual([fake.settings.chat.modelSets.at(-1).value, fake.settings.chat.effortSets.at(-1).value], ['reset', 'low']);
 assert.deepEqual((await one.say('as the Agent')).on, { stored: one.session, model: 'fake-model', effort: 'low' });
 await one.pick('effort', 'ultra');
 // Its level as it is now, Medium where the profile says none.
 profile().config = {};
 assert.equal((await one.pick('default')).choice.effort, 'medium');
 assert.equal((await one.say('as the Agent now')).on.effort, 'medium');
});

test('a pick the session cannot take is refused and nothing is sent: a model no switched-on Provider offers, a level its model does not take, no such value', async () => {
 const one = await chat();
 // openai-codex is switched off for the Company, though the Engine still lists it.
 const off = (/** @type {any[]} */ rows) => offeredModels(rows, { entries: [{ id: 'key-openrouter', provider: 'openrouter', models: null }] });
 assert.deepEqual(await readOffered(connection, off), []);
 assert.ok((await readOffered(connection, everyone)).some(row => row.model === 'big'));
 assert.equal((await one.pick('model', 'openai-codex/big', off)).state, 'notOffered');
 for (const [key, value, state] of /** @type {const} */([['model', 'openrouter/nowhere', 'notOffered'], ['model', 'big', 'invalid'], ['model', 'openai-codex/big --global', 'invalid'], ['model', 7, 'invalid'], ['effort', 'show', 'invalid'], ['effort', 'turbo', 'invalid']]))
  assert.equal((await one.pick(key, value)).state, state, `${key} ${value}`);
 // An Engine or a Company list that cannot be read offers nothing, and says so.
 assert.equal((await one.pick('model', 'openai-codex/big', () => null)).state, 'unreachable');
 assert.equal(await readOffered(connection, () => null), null);
 assert.deepEqual([fake.settings.chat.modelSets, fake.settings.chat.effortSets], [[], []]);
 // The level goes to the nearest the next model takes, and to none on one without reasoning, whose levels are then known.
 await one.pick('effort', 'max');
 assert.equal((await one.pick('model', 'openai-codex/narrow')).choice.effort, 'medium');
 assert.equal((await one.pick('effort', 'high')).state, 'levelNotOffered');
 assert.equal((await one.pick('effort', 'low')).state, 'saved');
 assert.deepEqual((await one.pick('model', 'openai-codex/plain')).choice.levels, []);
 assert.equal(fake.settings.chat.modelSets.at(-1).value, 'plain --provider openai-codex --session --reasoning none');
 assert.equal((await one.pick('effort', 'low')).state, 'levelNotOffered');
 assert.deepEqual([(await one.read()).choice.levels, (await one.read()).choice.effort], [[], 'none'], 'read again with no list, it still names no level');
 // Back on a model that thinks, it thinks as its Agent does.
 assert.equal((await one.pick('model', 'openai-codex/big')).choice.effort, 'low');
});

test('while a Turn runs a pick is refused, the Turn goes on as it was, and it is taken once the Turn ends', async () => {
 const one = await chat();
 const long = await sendTurn({ conversation: one.conversation, text: 'DELAY 1\nREPLY long' });
 await until(() => one.live().running, 'the Turn to run');
 for (const [key, value] of /** @type {const} */([['model', 'openai-codex/big'], ['effort', 'high'], ['default', undefined]])) assert.equal((await one.pick(key, value)).state, 'running', key);
 assert.deepEqual([fake.settings.chat.modelSets, fake.settings.chat.effortSets, one.live().model, one.live().runs], [[], [], 'fake-model', 'low']);
 fake.settings.chat.release(one.live().live); await over(one.conversation, long.turn);
 assert.equal((await one.pick('effort', 'high')).state, 'saved');
 assert.equal((await one.say('after it')).on.effort, 'high');
});

test('a pick on a session just opened waits for its agent, which would lose it, and one whose agent is never built is not told as saved', async () => {
 const one = await chat();
 restartHolder(); fake.settings.chat.live.delete(one.live().live);
 fake.settings.chat.agentBuilding = 3;
 assert.equal((await one.pick('effort', 'high')).state, 'saved');
 assert.equal((await one.read()).choice.effort, 'high');
 fake.settings.chat.agentBuilding = 1000;
 assert.equal((await one.pick('effort', 'low')).state, 'unreachable');
 assert.equal((await one.pick('model', 'openai-codex/big')).state, 'unreachable', 'the Engine answered it as set, and the session does not hold it');
 assert.equal((await one.read()).choice.model, 'fake-model');
});

test('the Engine\'s refusal comes back in its own words, and the session keeps what it had', async () => {
 const one = await chat(); fake.settings.chat.refuseModelSet = 'Model switch to big failed;\n staying on fake-model.';
 assert.deepEqual(await one.pick('model', 'openai-codex/big'), { state: 'refused', why: 'Model switch to big failed; staying on fake-model.' });
 assert.equal((await one.read()).choice.model, 'fake-model');
});

test('a picked model that no Provider serves any more is replaced by the Agent\'s before the next Turn, named on the send and on Regenerate; with neither served nothing goes', async () => {
 const one = await chat(); await one.pick('model', 'openai-codex/big');
 fake.settings.subscriptionModels['openai-codex'] = ['fake-model'];
 const moved = await one.say('answered');
 assert.deepEqual([moved.sent.state, moved.sent.moved, moved.on.model], ['started', { from: 'big', to: 'fake-model' }, 'fake-model']);
 assert.equal((await one.say('not moved again')).sent.moved, undefined);
 fake.settings.subscriptionModels['openai-codex'] = ['fake-model', 'big']; await one.pick('model', 'openai-codex/big');
 fake.settings.subscriptionModels['openai-codex'] = ['fake-model'];
 const row = fake.settings.sessions.get(one.session).messages.findLast((/** @type {any} */ each) => each.role === 'user' && !each.display_kind).id;
 const again = await rerunTurn({ conversation: one.conversation, row, text: 'REPLY again', latest: true });
 assert.deepEqual(again.moved, { from: 'big', to: 'fake-model' });
 await over(one.conversation, again.turn);
 profile().model = 'gone'; fake.settings.subscriptionModels['openai-codex'] = [];
 const offer = { off: async () => false, offered: async () => [{ provider: 'openai-codex', model: 'big' }] };
 assert.deepEqual(await sendTurn({ conversation: one.conversation, text: 'REPLY never', offer }), { state: 'modelGone', cause: 'model' });
});

test('a move no send told is told by the next read of the choice, once, and a pick made since leaves nothing to tell', async () => {
 const one = await chat(); await one.pick('model', 'openai-codex/big');
 fake.settings.subscriptionModels['openai-codex'] = ['fake-model'];
 // As a rate limit's retry checks, with nobody waiting for an answer.
 const { checkServedModel } = await import('../lib/engine/turns/model.mjs'); const { chatOf } = await import('../lib/engine/turns/chats.mjs');
 assert.equal((await checkServedModel(chatOf(one.conversation))).state, 'switched');
 const tell = () => readChoice(connection, { conversation: one.conversation, session: one.session, tell: true });
 assert.deepEqual([(await one.read()).moved, (await tell()).moved, (await tell()).moved], [undefined, { from: 'big', to: 'fake-model' }, undefined]);
 fake.settings.subscriptionModels['openai-codex'] = ['fake-model', 'big']; await one.pick('model', 'openai-codex/big');
 fake.settings.subscriptionModels['openai-codex'] = ['fake-model']; await checkServedModel(chatOf(one.conversation));
 await one.pick('effort', 'high'); assert.equal((await tell()).moved, undefined);
});

test('a Turn on a picked model is no move to the Fallback model: what it was to run on is the pick', async () => {
 const one = await chat();
 assert.equal(await readPicked(connection, { conversation: one.conversation }), null, 'on its Agent\'s model');
 await one.pick('model', 'openai-codex/big');
 assert.deepEqual(await readPicked(connection, { conversation: one.conversation }), { provider: 'openai-codex', model: 'big' });
 /** @type {any[]} */ const logged = []; const service = { rpc: async (/** @type {string} */ name, /** @type {any} */ args) => { logged.push([name, args.from_model, args.to_model]); return { data: true, error: null }; } };
 const engine = /** @type {any} */({ turns: { picked: (/** @type {any} */ asked) => readPicked(connection, asked) }, models: { read: async () => ({ current: { provider: 'openai-codex', model: 'fake-model' } }), fallbackChain: async () => ({ state: 'found', chain: [{ provider: 'openai-codex', model: 'big' }, { provider: 'openai-codex', model: 'narrow' }] }) } });
 const settle = async () => { const { sent } = await one.say('settled'); await logTurnFallback(service, { company: 'c', conversation: one.conversation, turn: sent.turn, engine }); };
 await settle(); assert.deepEqual(logged, [], 'the pick answered, though it is on the Agent\'s Fallback chain');
 fake.settings.chat.fallbackFor = () => ({ provider: 'openai-codex', model: 'narrow' });
 try { await settle(); } finally { fake.settings.chat.fallbackFor = null; }
 assert.deepEqual(logged, [['record_fallback_move', 'big', 'narrow']]);
});

test('a Conversation opened and sent three messages asks for no model list; the menu opened asks for one', async () => {
 const one = await chat(); const before = lists();
 await one.read();
 for (const count of [1, 2, 3]) await one.say(`message ${count}`);
 assert.equal(lists() - before, 0);
 await Promise.all([one.read(true), readOffered(connection, everyone)]);
 assert.equal(lists() - before, 1);
});
