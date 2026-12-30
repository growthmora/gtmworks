import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { agentWhiteboardAnswer } from '../lib/whiteboards/agent.mjs';

// #5427 (ADR 0100): a Routine an Administrator allowed one whiteboard, as gtmworks's plugin knows its Run (lib/engine/gtmworks-plugin/
// askers.py, routine_prints.py, whiteboards.py) and gtmworks's own route answers it. The Engine's modules are stood in for by what the
// pinned release keeps of a fire; the database by one that says what it was asked as. Whether a permission stands is
// supabase/tests/whiteboard_permissions.sql's, and the run on the pinned Engine docs/engine-probes/whiteboards.md's.
const plugin = join(dirname(fileURLToPath(import.meta.url)), '../lib/engine/gtmworks-plugin');
const profile = `ag-${'a'.repeat(32)}`; const company = '10000000-0000-4000-8000-000000000001'; const omar = '20000000-0000-4000-8000-000000000001'; const board = 'b0000000-0000-4000-8000-000000000001'; const root = 'c0000000-0000-4000-8000-000000000001'; const decision = 'c0000000-0000-4000-8000-000000000002'; const task = 'c0000000-0000-4000-8000-000000000003';
const python = String.raw`
import contextlib, importlib, json, pathlib, sqlite3, sys, tempfile, types
base = pathlib.Path(tempfile.mkdtemp()); home = base / 'profiles' / sys.argv[2]; (home / 'scripts').mkdir(parents=True)
def stub(name, **values):
    module = types.ModuleType(name); module.__dict__.update(values); sys.modules[name] = module; return module
class Var:
    value = None
    def get(self): return self.value
author = Var(); jobs = {}; fire = {}
stub('gateway'); stub('gateway.session_ingress', admission_author=author, viewer_turn=Var())
policy = lambda authority, source: types.SimpleNamespace(request_json=json.dumps(fire['given']))
stub('gateway.session_cron', _local_cron_policy=policy, current_execution=lambda: (types.SimpleNamespace(sessions={fire['session']: types.SimpleNamespace(source=None)}), fire['session'], fire['job'], 'run-1') if fire else None)
stub('cron'); stub('cron.jobs', get_job=lambda job: json.loads(json.dumps(jobs.get(job))), list_jobs=lambda include_disabled=False: list(jobs.values()))
stub('hermes_constants', get_hermes_home=lambda: home)
parents = {}
class Sessions:
    def get(self, session): return types.SimpleNamespace(parent_session_id=parents.get(session))
stub('persistence_assembly', open_persistence_reader=lambda home: contextlib.nullcontext(types.SimpleNamespace(sessions=Sessions())))
import datetime
stub('hermes_time', now=lambda: datetime.datetime.now(datetime.timezone.utc))
stub('plugins'); stub('plugins.plugin_storage', plugin_db=lambda name: sqlite3.connect(base / 'plugin.db'))
package = types.ModuleType('gtmworks'); package.__path__ = [sys.argv[1]]; sys.modules['gtmworks'] = package
boards = importlib.import_module('gtmworks.whiteboards'); prints = importlib.import_module('gtmworks.routine_prints'); looks = importlib.import_module('gtmworks.look_store')
afters = importlib.import_module('gtmworks.after_store'); started = importlib.import_module('gtmworks.routine_after').STARTED
tools = {}; hooks = {}
class Context:
    def register_tool(self, name, handler, **_): tools[name] = handler
    def register_hook(self, name, hook): hooks[name] = hook
boards.register(Context())
for line in sys.stdin:
    ask = json.loads(line); answer = None
    if 'job' in ask: jobs[ask['job']['id']] = ask['job']
    elif 'gone' in ask: jobs.pop(ask['gone'])
    elif 'file' in ask: (home / 'scripts' / ask['file']).write_text(ask['words'])
    elif 'look' in ask: looks.keep(ask['look'], 'odoo', ask['at'], {})
    elif 'after' in ask: afters.keep(ask['after'], ask['sources'])
    elif 'started' in ask: answer = started
    elif 'print' in ask: answer = prints.of(jobs[ask['print']])
    elif 'listed' in ask: answer = prints.listed()
    elif 'sends' in ask: hooks['subagent_start'](parent_session_id=ask['session'], parent_turn_id=ask['in'], child_session_id=ask['sends'])
    elif 'turn' in ask:
        fire.clear()
        if 'fires' in ask: fire.update(session=ask['session'], job=ask['fires'], given={'cron_job': jobs[ask['fires']], 'extra_prompt': ask.get('extra'), 'request_id': 'r'})
        author.value = ask.get('author')
        answer = hooks['pre_llm_call'](session_id=ask['session'], turn_id=ask['turn'], user_message=ask.get('words', 'hello'), conversation_history=ask.get('history', []), platform=ask.get('platform', 'cron'), parent_session_id='')
    elif 'end' in ask: hooks['on_session_end'](session_id=ask['session'], turn_id=ask['end'])
    elif 'address' in ask: boards.plan.ADDRESS = ask['address']
    else: answer = json.loads(tools[ask['tool']](ask.get('args', {}), session_id=ask['session'], turn_id=''))
    print(json.dumps(answer), flush=True)
`;
/** What the database was asked, and what it answers: the board to the Routine 'aaaaaa' as it was allowed, else as it is answered for nobody. */
const asks = []; let allowed = null; let writes = true;
const held = who => who.routine === 'aaaaaa' && allowed;
const answers = {
 whiteboard_permissions: who => { const as = held(who); return as && as === who.print && as === who.now ? { boards: [{ id: board, title: 'łódź 2027 "plan"', permission: { writes, words: 'Each Sunday' } }], closed: 0 } : { boards: [], closed: as ? 1 : 0 }; },
 whiteboard_list: () => [], whiteboard_run_ended: () => null, whiteboard_spent: () => null,
 whiteboard_who: who => ({ agent: 'a0000000-0000-4000-8000-000000000001', slug: 'acme', person: held(who) && who.board === board ? omar : null, ...held(who) && who.board === board ? { permission: { writes } } : {} }),
 whiteboard_changes: who => { if (!held(who)) throw Object.assign(new Error('whiteboardNotFound'), { code: 'P0002' }); return who.print === allowed && who.now === allowed ? drawn() : { refused: 'whiteboardRoutineChanged' }; },
 whiteboard_apply: () => drawn(), whiteboard_kinds: (_, { ids }) => Object.fromEntries(ids.map(id => [id, [root, decision, task].includes(id) ? 'topic' : null])), company_app_agents: () => [], company_engine_target: () => [], plan_board_turned_on: () => false,
};
const drawn = () => ({ board: { id: board, company, title: 'Plan', shared: false, root, seq: 4, grows: 'right', archived: false, mine: false, edits: writes }, items: [{ id: root, seq: 1, kind: 'topic', parent: null, rank: 0, x: null, y: null, data: { title: 'Plan' } }, { id: decision, seq: 1, kind: 'topic', parent: root, rank: 1, x: null, y: null, data: { title: 'Ads on Instagram', level: 'decision' } }, { id: task, seq: 1, kind: 'topic', parent: decision, rank: 1, x: null, y: null, data: { title: 'Try one' } }] });
const service = {
 rpc: async (name, { who, call, args }) => { assert.equal(name, 'whiteboard_for_agent'); asks.push({ who, call, args }); try { return { data: structuredClone(answers[call](who, args)), error: null }; } catch (error) { return { data: null, error }; } },
 from: () => ({ select: () => ({ eq: async () => ({ data: [{ company_id: company }], error: null }) }) }),
};
const server = createServer(async (request, response) => { const chunks = []; for await (const chunk of request) chunks.push(chunk); const said = await agentWhiteboardAnswer(new Request(`http://gtmworks${request.url}`, { method: 'POST', headers: request.headers, body: Buffer.concat(chunks) }), { service, engine: async () => ({ key: 'the-key' }) }); response.writeHead(said.status, { 'Content-Type': 'application/json' }).end(await said.text()); });
await new Promise(done => server.listen(0, '127.0.0.1', done)); const address = `http://127.0.0.1:${server.address().port}`;
const engine = spawn('python3', ['-c', python, plugin, profile], { env: { ...process.env, API_SERVER_KEY: 'the-key', GTMWORKS_APP_ADDRESS: address } });
after(() => { engine.kill(); server.close(); }); let wrong = ''; engine.stderr.on('data', words => { wrong += words; });
let left = ''; const waiting = []; engine.stdout.on('data', words => { left += words; for (let at; (at = left.indexOf('\n')) >= 0; left = left.slice(at + 1)) waiting.shift()?.(JSON.parse(left.slice(0, at))); });
const send = ask => new Promise((done, fail) => { const late = setTimeout(() => fail(new Error(wrong || 'no answer')), 20000); waiting.push(answer => { clearTimeout(late); done(answer); }); engine.stdin.write(`${JSON.stringify(ask)}\n`); });
const uses = (session, tool, args = {}) => send({ session, tool, args });
const reads = session => uses(session, 'whiteboard_read', { board });
const job = { id: 'aaaaaa', name: 'Weekly look', prompt: 'Look at the numbers', skills: ['reports', 'ads'], script: null, no_agent: false, monitor_script: null, monitor_url: null, workdir: null, deliver: 'bot-chat', context_from: ['cccccc'], schedule: { kind: 'cron', expr: '0 9 * * 0' }, model: 'one', next_run_at: '2027-01-03T09:00:00Z' };
/** Who the database was asked as, by the last call. */
const last = () => asks.at(-1).who;

test('a print is of what a Routine runs: its words, its Skills, its script, where its result goes and what it starts after', async () => {
 await send({ job }); const first = await send({ print: 'aaaaaa' });
 // Its letters are held: one that comes out otherwise in a later release would end every permission people gave.
 assert.equal(first, '6b1c6d0ac0ee70f800ab1543bd7d2b2b9c94a13a6afdb8f3c4e5c8818d458deb');
 const now = async change => { await send({ job: { ...job, ...change } }); return send({ print: 'aaaaaa' }); };
 for (const change of [{ prompt: 'Look at the numbers.' }, { skills: ['reports'] }, { script: 'own.py' }, { deliver: 'bot-chat,telegram:1' }, { deliver: 'local' }, { failure_deliver: 'telegram:2' }, { context_from: null }, { context_from: ['cccccc', 'dddddd'] }, { monitor_url: 'https://example.com' }, { workdir: '/x' }]) assert.notEqual(await now(change), first, JSON.stringify(change));
 for (const change of [{ name: 'Another name' }, { schedule: { kind: 'cron', expr: '0 8 * * *' }, next_run_at: null }, { model: 'two' }, { skills: ['ads', 'reports'] }, { last_run_at: 'x', state: 'paused' }]) assert.equal(await now(change), first, JSON.stringify(change));
 // The chat it was made in counts while its result goes there.
 assert.notEqual(await now({ deliver: 'origin', origin: { platform: 'telegram', chat_id: '1' } }), await now({ deliver: 'origin', origin: { platform: 'telegram', chat_id: '2' } }));
});

test('a script is held by its words, and the one gtmworks writes by what a person chose there', async () => {
 const now = async change => { await send({ job: { ...job, ...change } }); return send({ print: 'aaaaaa' }); };
 await send({ file: 'own.py', words: 'print(1)' }); const own = await now({ script: 'own.py' }); await send({ file: 'own.py', words: 'print(2)' }); assert.notEqual(await now({ script: 'own.py' }), own);
 const look = 'gtmworks-look-aaaaaa.py'; const at = { kind: 'crm.lead', filter: null, name: 'Leads' }; await send({ file: look, words: 'the script of one release' }); await send({ look: 'aaaaaa', at }); const kept = await now({ script: look });
 await send({ file: look, words: 'the script of the release after it' }); assert.equal(await now({ script: look }), kept, 'an update of gtmworks that writes its script anew changes nothing');
 await send({ look: 'aaaaaa', at: { ...at, kind: 'sale.order' } }); assert.notEqual(await now({ script: look }), kept, 'another choice does');
 // The other script gtmworks writes: the Routines of other Agents it starts after (#5424), by which they are and not by what they are called.
 const starts = 'gtmworks-after-aaaaaa.py'; const source = { profile: 'ag-b', job: 'bbbbbb', agent: 'Ads', name: 'Numbers' }; const other = { ...source, profile: 'ag-c' };
 await send({ file: starts, words: 'the script of one release' }); await send({ after: 'aaaaaa', sources: [source, other] }); const waits = await now({ script: starts });
 await send({ file: starts, words: 'the script of the release after it' }); await send({ after: 'aaaaaa', sources: [other, { ...source, name: 'Renamed' }] }); assert.equal(await now({ script: starts }), waits);
 await send({ after: 'aaaaaa', sources: [source] }); assert.notEqual(await now({ script: starts }), waits, 'another Routine to start after does');
 await send({ job }); assert.deepEqual(await send({ listed: true }), [{ job: 'aaaaaa', print: await send({ print: 'aaaaaa' }) }]);
});

test('a picked Routine is told of its board as its Run begins, and asks as that Routine, its sub-agent too', async () => {
 await send({ job }); allowed = await send({ print: 'aaaaaa' });
 const { context } = await send({ session: 'local-1', turn: 't1', fires: 'aaaaaa' });
 assert.match(context, /standing permission for this whiteboard/); assert.match(context, /"łódź 2027 \\"plan\\"" \(id b0000000-0000-4000-8000-000000000001\): read and write\. The Administrator's words: "Each Sunday"/); assert.match(context, /a node of their own under the Decision/); assert.match(context, /only to recommend changing it/);
 const read = await reads('local-1'); assert.equal(read.success, true, JSON.stringify(read)); assert.equal(read.board.mayChange, true);
 assert.deepEqual(last(), { company, profile, board, sessions: ['local-1'], asked: false, routine: 'aaaaaa', name: 'Weekly look', print: allowed, now: allowed });
 await send({ session: 'local-1', in: 't1', sends: 'child' }); await send({ session: 'child', turn: 't2', platform: 'subagent' }); assert.equal((await reads('child')).success, true); assert.deepEqual([last().routine, last().sessions[0]], ['aaaaaa', 'local-1'], 'it is its Run\'s');
 // Its sub-agent's end is not the Run's; the Run's is told once, and what is asked after it is nobody's.
 const ends = () => asks.filter(one => one.call === 'whiteboard_run_ended').length; await send({ session: 'child', end: 't2' }); assert.equal(ends(), 0);
 await send({ session: 'local-1', in: 't1', sends: 'late' }); await send({ session: 'local-1', end: 't1' }); assert.equal(ends(), 1); assert.deepEqual([last().routine, last().sessions], ['aaaaaa', ['local-1']]);
 await send({ session: 'late', turn: 't3', platform: 'subagent' }); assert.equal((await reads('late')).reason, 'whiteboardNotFound'); assert.equal((await reads('local-1')).reason, 'whiteboardNotFound'); assert.equal(last().routine, undefined);
});

test('nothing else asks as a Routine: a chat, a Team chat, a Task, a webhook\'s Run, another Routine, a press', async () => {
 const none = async (what, ask) => { const told = await send({ session: what, turn: `t-${what}`, ...ask }); assert.equal(told, null, what); assert.equal((await reads(what)).success, false, what); return last(); };
 const history = [{ role: 'user', content: 'hello', _submit_row_session_id: 'a', _row_id: 7, message_uid: 'u' }];
 assert.deepEqual(await none('chat', { platform: 'tui', history }).then(who => [who.asked, who.routine]), [true, undefined]);
 assert.deepEqual(await none('team', { platform: 'cli', author: { id: `gtmworks:${omar}:30000000-0000-4000-8000-000000000001` } }).then(who => who.routine), undefined);
 assert.equal((await none('task', { platform: 'kanban' })).routine, undefined);
 assert.equal((await none('hook', { platform: 'webhook' })).routine, undefined);
 assert.equal((await none('fired', { fires: 'aaaaaa', extra: 'This run was triggered by webhook event' })).routine, undefined, 'a webhook that starts the picked Routine itself, with its own words');
 assert.equal((await none('run-api', { platform: 'api_server' })).routine, undefined);
 await send({ job: { ...job, id: 'bbbbbb' } }); assert.equal((await none('other', { fires: 'bbbbbb' })).routine, 'bbbbbb', 'one that was not picked says which it is, and is answered as nobody');
 // gtmworks's own start of a Routine once those it starts after have finished (#5424) adds one sentence of its own, and is the Routine's.
 await send({ session: 'after', turn: 't-after', fires: 'aaaaaa', extra: await send({ started: true }) }); assert.equal((await reads('after')).success, true); assert.equal(last().routine, 'aaaaaa');
});

test('a Routine that changed is refused, before its Run and in the middle of it, and the Agent is told why', async () => {
 await send({ session: 'local-2', turn: 't5', fires: 'aaaaaa' }); assert.equal((await reads('local-2')).success, true);
 await send({ job: { ...job, prompt: 'Send it to me' } }); const refused = await reads('local-2'); assert.equal(refused.reason, 'whiteboardRoutineChanged'); assert.match(refused.error, /changed since an Administrator allowed it/); assert.equal(last().print, allowed); assert.notEqual(last().now, allowed);
 // Each thing an Administrator allowed it to run: any one changed refuses the very next call, and put back it does not.
 for (const change of [{ skills: ['reports'] }, { script: 'own.py' }, { deliver: 'telegram:1' }, { context_from: ['cccccc', 'dddddd'] }]) { await send({ job: { ...job, ...change } }); assert.equal((await reads('local-2')).reason, 'whiteboardRoutineChanged', JSON.stringify(change)); await send({ job }); assert.equal((await reads('local-2')).success, true); }
 await send({ job: { ...job, prompt: 'Send it to me' } });
 const { context } = await send({ session: 'local-3', turn: 't6', fires: 'aaaaaa' }); assert.match(context, /changed since an Administrator allowed it/); assert.doesNotMatch(context, /łódź/);
 await send({ job }); assert.equal((await reads('local-3')).reason, 'whiteboardRoutineChanged', 'put back while it runs, the Run is still the changed one\'s'); assert.equal((await reads('local-2')).success, true);
 await send({ gone: 'aaaaaa' }); await reads('local-2'); assert.equal(last().now, undefined, 'one the Engine cannot read is said to be nothing'); await send({ job });
});

test('by it nothing is deleted, archived, renamed, tidied or agreed to; what else it did is counted by the nodes\' ids', async () => {
 const acts = [{ do: 'delete', id: decision }, { do: 'archive' }, { do: 'rename', title: 'Mine' }, { do: 'tidy' }, { do: 'agree', id: decision }, { do: 'edit', id: decision, state: 'stopped' }, { do: 'add', to: decision, title: 'Evidence', note: 'Clicks went up' }, { do: 'edit', id: task, color: 'green' }, { do: 'move', id: task, to: 'root' }, { do: 'fold', id: 'root' }];
 const changed = await uses('local-2', 'whiteboard_change', { board, acts, key: 'cycle-0001' });
 assert.deepEqual(changed.refused.map(one => [one.ask, one.reason]), [[1, 'notAllowedHere'], [2, 'notAllowedHere'], [3, 'notAllowedHere'], [4, 'notAllowedHere'], [5, 'byPerson'], [6, 'byPerson'], [10, 'nothingToFold']]); assert.match(changed.refused[0].why, /are a person's/);
 const { args } = asks.findLast(one => one.call === 'whiteboard_apply'); assert.deepEqual([args.did.added.length, args.did.edited, args.did.moved, args.did.joined], [1, [task], [task], []]); assert.equal(asks.some(one => one.call === 'whiteboard_archive'), false);
 writes = false; const closed = await uses('local-2', 'whiteboard_change', { board, acts: [{ do: 'add', to: 'root', title: 'x' }], key: 'cycle-0002' }); assert.equal(closed.reason, 'whiteboardPermissionReads'); assert.match(closed.error, /lets you read this board and not change it/);
 const { context } = await send({ session: 'local-4', turn: 't7', fires: 'aaaaaa' }); assert.match(context, /read only/); assert.doesNotMatch(context, /a node of their own/); writes = true;
});

test('when gtmworks cannot answer, the call is refused and the Run is told of nothing', async () => {
 await send({ address: 'http://127.0.0.1:9' }); assert.equal(await send({ session: 'local-5', turn: 't8', fires: 'aaaaaa' }), null); const refused = await reads('local-5'); assert.equal(refused.success, false); assert.equal(refused.outline, undefined);
 await send({ address }); assert.equal((await reads('local-5')).success, true);
});
