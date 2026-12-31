import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { agentQuestionAnswer } from '../lib/agent-questions/agent.mjs';
import { assistantJoins } from '../lib/agent-turn.mjs';
import { outsideAssistantMark, teamChatHead } from '../lib/outside-assistant-mark.mjs';

// #5559 (ADR 0103): the tool an Agent leaves a question with (lib/engine/gtmworks-plugin/questions.py), run as the Engine runs it,
// against gtmworks's own route (lib/agent-questions/agent.mjs). The database behind it is a stand-in that knows whose message is
// whose; the real one's rules are supabase/tests/agent_questions.sql's.
const plugin = join(dirname(fileURLToPath(import.meta.url)), '../lib/engine/gtmworks-plugin');
const omar = '20000000-0000-4000-8000-000000000001'; const company = '10000000-0000-4000-8000-000000000001'; const profile = `ag-${'a'.repeat(32)}`;
const asked = []; let waits = { open: [], elsewhere: 0, closed: [] }; let refusal = null; const left = new Map();
const database = {
 from: () => ({ select: () => ({ eq: async () => ({ data: [{ company_id: company }], error: null }) }) }),
 rpc: async (name, { who, call, args }) => {
  assert.equal(name, 'agent_question_for_agent'); asked.push({ who, call, args }); const person = who.person ?? (who.asked ? omar : null);
  if (call === 'begun') return { data: person ? waits : {}, error: null };
  if (refusal || !person) return { data: null, error: { code: '42501', message: refusal ?? 'questionNobody' } };
  if (call === 'leave') { if (!left.has(args.key)) left.set(args.key, { id: left.size + 1, state: 'open' }); return { data: left.get(args.key), error: null }; }
  return { data: { id: args.id, state: { change: 'open', withdraw: 'withdrawn', answered: 'answered' }[call] }, error: null };
 },
};
const python = String.raw`
import contextlib, datetime, importlib, json, os, pathlib, sqlite3, sys, tempfile, types
base = pathlib.Path(tempfile.mkdtemp()); home = base / 'profiles' / sys.argv[2]; home.mkdir(parents=True)
def stub(name, **values):
    module = types.ModuleType(name); module.__dict__.update(values); sys.modules[name] = module; return module
class Var:
    value = None
    def get(self): return self.value
author = Var()
stub('gateway'); stub('gateway.session_ingress', admission_author=author, viewer_turn=Var())
stub('hermes_constants', get_hermes_home=lambda: home)
class Sessions:
    def get(self, session): return types.SimpleNamespace(parent_session_id={'chat-2': 'chat-1'}.get(session))
stub('persistence_assembly', open_persistence_reader=lambda home: contextlib.nullcontext(types.SimpleNamespace(sessions=Sessions())))
# The Engine's own zone: Cairo's, three hours before the world's.
stub('hermes_time', now=lambda: datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=3))))
stub('plugins'); stub('plugins.plugin_storage', plugin_db=lambda name: sqlite3.connect(base / 'plugin.db'))
package = types.ModuleType('gtmworks'); package.__path__ = [sys.argv[1]]; sys.modules['gtmworks'] = package
tools = {}; hooks = {}
class Context:
    def register_tool(self, name, handler, schema, **_): tools[name] = handler
    def register_hook(self, name, hook): hooks.setdefault(name, []).append(hook)
# In the order the plugin registers them: whose Turn it is is written down first.
importlib.import_module('gtmworks.whiteboards').register(Context()); importlib.import_module('gtmworks.questions').register(Context())
for line in sys.stdin:
    ask = json.loads(line)
    if 'sends' in ask:
        for hook in hooks['subagent_start']: hook(parent_session_id=ask['session'], parent_turn_id=ask['in'], child_session_id=ask['sends'])
        answer = None
    elif 'turn' in ask:
        author.value = ask.get('author')
        said = [hook(session_id=ask['session'], turn_id=ask['turn'], user_message=ask.get('said', 'hello'), conversation_history=ask.get('history', []), platform=ask.get('platform', 'tui')) for hook in hooks['pre_llm_call']]
        answer = [one['context'] for one in said if one]
    else:
        answer = json.loads(tools['gtmworks_question'](ask['args'], session_id=ask['session'], turn_id=ask.get('in', '')))
    print(json.dumps(answer), flush=True)
`;
let away = false;
const server = createServer(async (request, response) => {
 const chunks = []; for await (const chunk of request) chunks.push(chunk);
 if (away) return void response.writeHead(502).end('<html>');
 assert.equal(request.url, '/api/agent-question-tool');
 const said = await agentQuestionAnswer(new Request(`http://gtmworks${request.url}`, { method: 'POST', headers: request.headers, body: Buffer.concat(chunks) }), { service: database, engine: async () => ({ key: 'the-key' }) });
 response.writeHead(said.status, { 'Content-Type': 'application/json' }).end(await said.text());
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const engine = spawn('python3', ['-c', python, plugin, profile], { env: { ...process.env, API_SERVER_KEY: 'the-key', GTMWORKS_APP_ADDRESS: `http://127.0.0.1:${server.address().port}` } });
after(() => { engine.kill(); server.close(); }); let wrong = ''; engine.stderr.on('data', words => { wrong += words; });
let rest = ''; const waiting = []; engine.stdout.on('data', words => { rest += words; for (let at; (at = rest.indexOf('\n')) >= 0; rest = rest.slice(at + 1)) waiting.shift()?.(JSON.parse(rest.slice(0, at))); });
const send = ask => new Promise((done, fail) => { const late = setTimeout(() => fail(new Error(wrong || 'no answer')), 20000); waiting.push(answer => { clearTimeout(late); done(answer); }); engine.stdin.write(`${JSON.stringify(ask)}\n`); });
const uses = (args, more = {}) => send({ session: 'chat-1', in: 'turn-1', args, ...more });
const sent = [{ role: 'user', content: 'hello', _submit_row_session_id: 'chat-1', _row_id: 7, message_uid: 'uid-7' }];
const words = { do: 'leave', question: 'How do you want\nthe 40,000 split?', facts: ['Meta: 212 leads, 71 each.', 'Google: 64 leads, 190 each.'], answers: ['60 / 40', '50 / 50'], pick: '60 / 40', reason: 'because Meta still brings more leads', without_answer: 'waits' };
const dayFrom = days => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

test('a question is left for the person whose message the Turn answers, whole and once', async () => {
 assert.deepEqual(await send({ session: 'chat-1', turn: 'turn-1', history: sent }), [], 'with nothing waiting, nothing is told');
 const answer = await uses(words); assert.equal(answer.success, true); assert.equal(answer.question, 1); assert.match(answer.note, /in their Inbox/);
 const { who, call, args } = asked.at(-1); assert.equal(call, 'leave'); assert.deepEqual([who.company, who.profile, who.asked, who.row, who.uid, who.sessions], [company, profile, true, 7, 'uid-7', ['chat-1']]);
 assert.equal(args.question, 'How do you want the 40,000 split?', 'one line'); assert.deepEqual([args.facts, args.answers, args.pick, args.reason, args.closes_on], [words.facts, words.answers, words.pick, words.reason, undefined]);
 assert.ok(Math.abs(Date.parse(args.began) - Date.now()) < 60_000, 'with when the message was answered');
 assert.equal((await uses(words)).question, 1, 'the same call sent twice leaves one'); assert.equal((await uses({ ...words, question: 'And in May?' })).question, 2);
 const day = dayFrom(4); await uses({ ...words, without_answer: 'closes', closes_on: day });
 assert.deepEqual([asked.at(-1).args.closes_on, asked.at(-1).args.closes_at], [day, new Date(Date.parse(day) + 21 * 3_600_000).toISOString()], 'it closes as that day ends where the Engine is');
});

test('no question goes ahead by itself, nor is any left that a card cannot hold', async () => {
 const count = left.size; const refused = async (more, reason) => { const answer = await uses({ ...words, ...more }); assert.deepEqual([answer.success, answer.reason], [false, reason], JSON.stringify(more)); assert.ok(answer.error.length > 20 && !answer.error.startsWith('gtmworks refused this ('), `${reason} is said in words`); return answer.error; };
 for (const end of ['go ahead', 'proceed', 'yes', 'I will use my pick', '', undefined, true]) assert.match(await refused({ without_answer: end }, 'questionEnd'), /silence is never a yes/);
 await refused({ without_answer: 'waits', closes_on: dayFrom(3) }, 'questionEnd'); await refused({ without_answer: 'closes' }, 'questionDay'); await refused({ without_answer: 'closes', closes_on: 'Sunday' }, 'questionDay'); await refused({ without_answer: 'closes', closes_on: '2026-02-31' }, 'questionDay');
 await refused({ question: ' ' }, 'questionWords'); await refused({ question: 'x'.repeat(301) }, 'questionWords'); await refused({ facts: ['a', 'b', 'c', 'd'] }, 'questionFacts'); await refused({ answers: ['Yes'] }, 'questionAnswers'); await refused({ answers: ['Yes', 'Yes'], pick: 'Yes' }, 'questionAnswers');
 await refused({ pick: '70 / 30' }, 'questionPick'); await refused({ reason: '' }, 'questionReason'); await refused({ do: 'change', id: 1 }, 'questionChanged'); await refused({ do: 'withdraw', id: 1 }, 'questionWhy'); await refused({ do: 'answered', id: 1 }, 'questionAnswer'); await refused({ do: 'approve' }, 'questionInvalid');
 assert.equal(left.size, count, 'none of them was left');
});

test('its own question is written anew, withdrawn or closed as answered, and what refuses it is said', async () => {
 assert.equal((await uses({ ...words, do: 'change', id: 1, question: 'How do you want the 20,000 split?', changed: 'It now asks about two weeks.' })).success, true); assert.deepEqual([asked.at(-1).call, asked.at(-1).args.id, asked.at(-1).args.changed], ['change', 1, 'It now asks about two weeks.']);
 assert.equal((await uses({ do: 'withdraw', id: 1, why: 'The budget was cut.' })).state, 'withdrawn'); assert.equal((await uses({ do: 'answered', id: 1, answer: '60 / 40' })).state, 'answered');
 for (const [reason, said] of [['questionAnswering', /pressed an answer/], ['questionNotAnswered', /nobody has answered/], ['questionNotFound', /no question with that id/], ['questionInTeamChat', /only a Turn there changes them/], ['questionNotMember', /may not write to you/]]) { refusal = reason; const answer = await uses({ do: 'answered', id: 1, answer: 'yes' }); assert.deepEqual([answer.success, answer.reason], [false, reason]); assert.match(answer.error, said); }
 refusal = null;
});

test('a message an Outside assistant sent, and its words in a Turn that runs, close no question as answered (#5561)', async () => {
 const says = async (turn, more, session = 'chat-1') => { await send({ session, turn, history: sent, ...more }); return uses({ do: 'answered', id: 1, answer: '60 / 40' }, { session, in: turn }); };
 const team = { platform: 'cli', author: { id: `gtmworks:${omar}:${company}` } };
 for (const [turn, more] of [['private', { said: `${outsideAssistantMark('Claude')}\nThey said 60 / 40.` }], ['team-with-a-file', { ...team, said: `@file:a.png\n\n${teamChatHead('Omar', 'Claude')}They said 60 / 40.` }], ['team', { ...team, said: `${teamChatHead('Omar', 'Claude')}They said 60 / 40.` }]]) {
  const count = asked.length; const answer = await says(turn, more); assert.deepEqual([answer.success, answer.reason], [false, 'questionByAssistant'], turn); assert.match(answer.error, /only the person themselves answers/);
  assert.ok(asked.slice(count).every(({ call }) => call !== 'answered'), 'the database is not asked');
 }
 for (const [turn, more] of [['own', { said: 'Go with 60 / 40.' }], ['own-words-that-name-it', { said: '[from Sara] says 60 / 40' }], ['own-words-with-a-pasted-log', { said: 'Yes, 60 / 40. The log:\n[from Sara]\nhello' }], ['own-in-the-team', { ...team, said: `${teamChatHead('Omar')}60 / 40` }]]) assert.equal((await says(turn, more)).state, 'answered', turn);
 assert.equal((await uses(words, { in: (await send({ session: 'chat-1', turn: 'asks', history: sent, said: `${outsideAssistantMark('Claude')}\nPlan it.` }), 'asks') })).success, true, 'an Agent it wrote to still leaves the person one');
 await send({ session: 'chat-9', turn: 'steered', history: sent }); assistantJoins('chat-9'); assert.equal((await uses({ do: 'answered', id: 1, answer: 'yes' }, { session: 'chat-9', in: 'steered' })).reason, 'questionByAssistant', 'a steer of the assistant\'s answers nothing either');
});

test('a Turn that is nobody\'s leaves none and is told what to do instead', async () => {
 for (const [turn, more] of [['a Routine', { platform: 'cron' }], ['a board Task or a webhook', { platform: 'cli' }], ['a Turn the Engine began', {}]]) {
  const told = asked.length; await send({ session: 'run-1', turn: 'run-turn', ...more }); assert.equal(asked.length, told, 'it is told of nobody\'s questions');
  const answer = await uses(words, { session: 'run-1', in: 'run-turn' }); assert.deepEqual([answer.success, answer.reason], [false, 'questionNobody'], turn); assert.match(answer.error, /On a Card, ask with kanban_block\..*put the question in your result and name who decides/);
 }
 await send({ session: 'chat-1', turn: 'turn-5', history: sent }); await send({ session: 'chat-1', in: 'turn-5', sends: 'child-1' }); await send({ session: 'child-1', turn: 'child-turn', platform: 'subagent' });
 const answer = await uses(words, { session: 'child-1', in: 'child-turn' }); assert.deepEqual([answer.success, answer.reason], [false, 'questionChild']); assert.match(answer.error, /the Agent that sent you leaves it/);
});

test('as a Turn begins the Agent is told what waits on its person, in the chat\'s later part too, and what closed unanswered', async () => {
 const one = { id: 4, agent: { name: 'Nora' }, asked_at: '2026-06-09T08:00:00Z', question: 'How do we split the budget?', answers: ['60 / 40', '50 / 50'], yours: true };
 waits = { open: [one, { ...one, id: 5, agent: { name: 'Ads' }, question: 'Pause the ads?', closes_on: '2026-06-14', yours: false }], more: 3, elsewhere: 2, closed: [{ id: 3, question: 'Print the menus?', closes_on: '2026-06-08' }] };
 const [told] = await send({ session: 'chat-2', turn: 'turn-6', history: [{ ...sent[0], _submit_row_session_id: 'chat-2' }] });
 assert.deepEqual([asked.at(-1).call, asked.at(-1).who.sessions, asked.at(-1).args.turn], ['begun', ['chat-2', 'chat-1'], 'turn-6']);
 assert.match(told, /- id 4, since 2026-06-09: "How do we split the budget\?" Answers: \["60 \/ 40", "50 \/ 50"\]\n- id 5, asked by Ads, since 2026-06-09; it closes on 2026-06-14 with nothing done: "Pause the ads\?"/);
 assert.match(told, /Do not ask one of these again\./); assert.match(told, /^3 more, older ones, wait there too\.\n\n2 more questions wait in their Inbox\. Their words are not told/m); assert.match(told, /nothing may be done as if it was:\n- id 3, closed after 2026-06-08: "Print the menus\?"/);
 away = true; assert.deepEqual(await send({ session: 'chat-1', turn: 'turn-7', history: sent }), [], 'a gtmworks that does not answer holds up no Turn');
 const answer = await uses(words, { in: 'turn-7' }); assert.equal(answer.success, false); assert.match(answer.error, /did not answer just now/); away = false;
});

test('the route takes the Company\'s one key alone', async () => {
 const ask = headers => agentQuestionAnswer(new Request('http://gtmworks/api/agent-question-tool', { method: 'POST', headers, body: '{}' }), { service: database, engine: async () => ({ key: 'the-key' }) });
 assert.equal((await ask({})).status, 401); assert.equal((await ask({ authorization: 'Bearer another', 'x-gtmworks-profile': profile })).status, 403); assert.equal((await ask({ authorization: 'Bearer the-key', 'x-gtmworks-profile': profile })).status, 400);
});
