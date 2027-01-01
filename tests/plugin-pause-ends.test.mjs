import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

// What a Pause ends and holds beside Hermes's own stop (#5938, ADR 0105): one Agent's Tasks, the Runs of its Routines and of
// outside events, and the goals and loops of its chats; and that an Agent nobody paused, another Company's on the same Engine
// included, goes on. The two looks the plugin makes every few seconds run here over stand-ins of Hermes's ledger, board and
// chats; docs/engine-probes/agents-pause/run.sh runs them in the pinned Engine, by the clock.
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const world=String.raw`
import contextlib, datetime, importlib, json, pathlib, sqlite3, sys, time, types
plugin, root = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
def stub(name, **values):
    module = types.ModuleType(name); module.__dict__.update(values); sys.modules[name] = module
    parent, _, last = name.rpartition('.')
    if parent in sys.modules: setattr(sys.modules[parent], last, module)
    return module
LEAD, NORA, OMAR, OTHER, SARA = 'co-' + 'c' * 32, 'ag-' + 'a' * 32, 'ag-' + 'b' * 32, 'co-' + 'd' * 32, 'ag-' + 'e' * 32
shown = {LEAD: 'Lead', NORA: 'Nora', OMAR: 'Omar', OTHER: 'Other lead', SARA: 'Sara'}
for name in shown:
    company = (OTHER if name in (OTHER, SARA) else LEAD)[3:]
    (root / name).mkdir(); (root / name / 'config.yaml').write_text(f'skills:\n  external_dirs:\n  - /opt/data/profiles/cs-{company}/skills\n')
at = [LEAD]
def plugin_db(name):
    folder = root / at[0] / 'plugin-data' / name; folder.mkdir(parents=True, exist_ok=True)
    return sqlite3.connect(folder / 'data.db')
stub('plugins'); stub('plugins.plugin_storage', plugin_db=plugin_db)
cancelled, runs, interrupted = [], {}, []
def stamp(seconds): return datetime.datetime.fromtimestamp(time.time() + seconds, datetime.timezone.utc).isoformat()
class Jobs:
    def list_jobs(self, include_disabled=False): return [{'id': job, 'name': job} for job in runs.get(at[0], {})]
    def cancel_job_run(self, job, reason): cancelled.append(job); runs[at[0]].pop(job)
@contextlib.contextmanager
def scope(home):
    before, at[0] = at[0], pathlib.Path(home).name
    try: yield Jobs()
    finally: at[0] = before
stub('cron'); stub('cron.executions', live_executions=lambda jobs: dict(runs.get(at[0], {})))
feeds = {}
stub('hermes_cli'); stub('hermes_cli.webhook', _load_subscriptions=lambda: {name: {'cron_job': job} for name, job in feeds.items()})
stub('hermes_cli.web_server_cron', _cron_store_scope=scope)
stub('hermes_cli.profiles', get_profile_dir=lambda name: root / name)
stub('agent'); stub('agent.interrupt_compat', request_hard_interrupt=lambda agent, reason: interrupted.append(agent.name) or True)
# The board: one Engine's, every Company's Tasks on it.
board = root / 'board.db'
def connect(board_=None, **_): db = sqlite3.connect(board); db.row_factory = sqlite3.Row; return db
with contextlib.closing(connect()) as db, db: db.execute('CREATE TABLE tasks (id TEXT, status TEXT, assignee TEXT, why TEXT)')
def reclaim(conn, task, reason=None):
    with conn: conn.execute("UPDATE tasks SET status = 'ready', why = ? WHERE id = ?", (reason, task))
    return True
stub('hermes_cli.kanban_db', reclaim_task=reclaim); stub('hermes_cli.kanban_db_boards', list_boards=lambda include_archived: [{'slug': 'default'}])
stub('hermes_cli.kanban_db_connect', connect=lambda board: connect())
started = []
def lane(conn, row, assignee, result, *, lane='ready'): started.append(row['id']); return True
dispatch = stub('hermes_cli.kanban_db_dispatch', _dispatch_lane_task=lane)
def task(name, assignee, status='ready'):
    with contextlib.closing(connect()) as db, db: db.execute('INSERT INTO tasks VALUES (?, ?, ?, NULL)', (name, status, assignee))
def tasks():
    with contextlib.closing(connect()) as db: return {row['id']: row['status'] for row in db.execute('SELECT * FROM tasks')}
def tick():
    """The dispatcher's pass: each waiting Task of the board is handed to its Agent's lane."""
    result = types.SimpleNamespace(skipped_nonspawnable=[])
    with contextlib.closing(connect()) as db:
        for row in db.execute("SELECT * FROM tasks WHERE status = 'ready'").fetchall(): dispatch._dispatch_lane_task(db, row, row['assignee'], result, lane='ready')
    return result.skipped_nonspawnable
package = types.ModuleType('gtmworks'); package.__path__ = [str(plugin)]; sys.modules['gtmworks'] = package
pause, ends = importlib.import_module('gtmworks.pause'), importlib.import_module('gtmworks.pause_ends')
PERSON = '20000000-0000-4000-8000-000000000001'
def press(scope_, act=pause.press, main=LEAD):
    with scope(root / main): act(scope_, person=PERSON); pause.settle(root, main)
out = {}
`;
const python=body=>{
 const folder=mkdtempSync(join(tmpdir(),'gtmworks-pause-ends-'));
 try {
  const ran=spawnSync('python3',['-',join(root,'lib/engine/gtmworks-plugin'),folder],{input:`${world}${body}\nprint(json.dumps(out))`,encoding:'utf8',env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}});
  assert.equal(ran.status,0,ran.stderr);
  return {...JSON.parse(ran.stdout.trim().split('\n').at(-1)),warned:ran.stderr};
 } finally { rmSync(folder,{recursive:true,force:true}); }
};
// The gateway's look, as the plugin wires it: one watch, whose look is called by hand here.
const gateway=String.raw`
class Running:
    def __init__(self, name): self.name = name
    def interrupt(self): pass
turns = {f'agent:{NORA}:webhook:dm:1': Running('event of Nora'), f'agent:{OMAR}:webhook:dm:1': Running('event of Omar'),
         f'agent:{NORA}:local:dm:1': Running('a person with Nora'), f'agent:{SARA}:webhook:dm:1': Running('event of Sara')}
stub('gateway'); stub('gateway.run', _gateway_runner_ref=lambda: types.SimpleNamespace(_running_agents=turns))
looks = []
ends._keep_watch = lambda look, name: looks.append(look)
ends.register(types.SimpleNamespace(register_platform_handler=lambda platform, wire: wire(None, None)))
`;

test('one Agent paused: its Tasks wait and one it works on goes back to waiting, while another Agent\'s go on',()=>{
 const out=python(String.raw`${gateway}
task('waits', NORA); task('works', NORA, 'running'); task('goes', OMAR); task('of Omar', OMAR, 'running'); task('of Sara', SARA, 'running')
press(NORA); looks[0](); out['tasks'] = tasks(); out['held'] = sorted(tick()); out['started'] = list(started)
press(NORA, pause.lift); started.clear(); out['held after'] = tick(); out['started after'] = sorted(started)
`);
 assert.deepEqual(out.tasks,{waits:'ready',works:'ready',goes:'ready','of Omar':'running','of Sara':'running'});
 assert.deepEqual(out.held,['waits','works']); assert.deepEqual(out.started,['goes']);
 assert.deepEqual(out['held after'],[]); assert.deepEqual(out['started after'],['goes','waits','works']);
});

test('the Company paused: every Run no person started is ended, and the other Company of the Engine is untouched',()=>{
 const out=python(String.raw`${gateway}
runs.update({NORA: {'due': {'scheduled_instant': stamp(-60), 'started_at': stamp(-60)}, 'asked before': {'scheduled_instant': None, 'started_at': stamp(-60)}},
             LEAD: {'of Lead': {'scheduled_instant': stamp(-5), 'started_at': stamp(-5)}}, SARA: {'of Sara': {'scheduled_instant': stamp(-60), 'started_at': stamp(-60)}}})
task('of Omar', OMAR, 'running'); task('of Sara', SARA, 'running')
press('team'); looks[0](); out['cancelled'] = sorted(cancelled); out['interrupted'] = sorted(interrupted); out['tasks'] = tasks()
# After the press: what a person asks for goes on, also of a Routine a webhook feeds, and an event that was on its way does not.
cancelled.clear(); feeds.update(form='fed', other='fed by hand')
runs[NORA] = {'asked': {'scheduled_instant': None, 'started_at': stamp(5)}, 'fed': {'scheduled_instant': None, 'started_at': stamp(5)},
              'fed by hand': {'scheduled_instant': None, 'started_at': stamp(90)}}
looks[0](); out['later'] = list(cancelled)
`);
 assert.deepEqual(out.cancelled,['asked before','due','of Lead']);
 assert.deepEqual(out.interrupted,['event of Nora','event of Omar']);
 assert.deepEqual(out.tasks,{'of Omar':'ready','of Sara':'running'});
 assert.deepEqual(out.later,['fed']);
});

// Hermes keeps each chat's goal, loop and heartbeat in its profile's own store, and each has its own pause.
const chats=String.raw`
kept = {name: {} for name in shown}
class State:
    def __init__(self, status, reason=None): self.status, self.paused_reason = status, reason
def manager(kind):
    class Manager:
        def __init__(self, session_id): self.session = session_id
        @property
        def state(self): return kept[at[0]].get((kind, self.session))
        def pause(self, reason='user-paused'): self.state.status, self.state.paused_reason = 'paused', reason
        def resume(self): self.state.status, self.state.paused_reason = 'active', None
    return Manager
Goals = manager('goal')
class Entries:
    def list_prefix(self, prefix):
        return [types.SimpleNamespace(key=prefix + session, value=json.dumps({'status': state.status})) for (kind, session), state in kept[at[0]].items() if kind + ':' == prefix]
stub('hermes_cli.goals', GoalManager=Goals); stub('hermes_cli.goals.manager', _get_session_db=lambda: types.SimpleNamespace(state_meta=Entries()))
stub('hermes_cli.loops', LoopManager=manager('loop')); stub('hermes_cli.heartbeat', HeartbeatManager=manager('heartbeat'))
sessions, sent, drawn = {}, [], []
def control(rid, params):
    Goals(sessions[params['session_id']]['session_key']).resume()
    return {'result': {'dispatch': {'message': 'go on'}, 'goal_resume': 'token'}}
stub('tui_gateway'); stub('tui_gateway.server', _sessions=sessions, _methods={'session.control': control, 'prompt.submit': lambda rid, params: sent.append(params)})
stub('tui_gateway.methods_session_control', _publish_session_control_snapshot=lambda sid, session, only_if_changed=False: drawn.append(sid))
def chat(name, session, words=None):
    sessions['live-' + session] = {'session_key': session, 'running': bool(words), 'agent': types.SimpleNamespace(name=session), 'inflight_turn': {'user': words} if words else None}
stub('gtmworks.session_store', acquire=lambda home: home.name, release=lambda store: None)
stub('gtmworks.teamchat', chat_in=lambda store: 'team-' + store)
calls = []
class Client:
    def __init__(self, name): self.name = name
    async def rpc(self, method, **params):
        calls.append([shown[self.name], method, params.get('action')])
        if method == 'session.control': Goals(params['session_id']).resume(); return {'dispatch': {'message': 'go on'}, 'goal_resume': 'token'}
        return {'pending': [{'status': 'started', 'text': '[Continuing toward your standing goal]\nGoal: x', 'execution_generation': 4}]}
@contextlib.asynccontextmanager
async def gateway_of(name): yield Client(name)
went = []
async def went_on(client, session, sent_, token, attached=True): went.append([session, token])
stub('gtmworks.team_watch', went_on=went_on)
watch = ends.Chats(gateway_of)
def states(name): return {f'{kind} {session}': state.status for (kind, session), state in kept[name].items()}
`;

test('a private Conversation\'s goal and loop are paused, the Turn they run is ended, a person\'s Turn is not, and the lift sets them going again',()=>{
 const out=python(String.raw`${chats}
kept[NORA] = {('goal', 'a'): State('active'), ('loop', 'b'): State('active'), ('heartbeat', 'c'): State('active'), ('goal', 'd'): State('active'), ('goal', 'e'): State('paused', 'user-paused')}
kept[OMAR] = {('goal', 'f'): State('active')}
chat(NORA, 'a', '[Continuing toward your standing goal]\nGoal: x'); chat(NORA, 'b', '[/loop wakeup #2] look'); chat(NORA, 'd', 'What is new?')
press(NORA); watch.look(); out['held'] = states(NORA); out['Omar'] = states(OMAR); out['ended'] = sorted(set(interrupted))
press(NORA, pause.lift); watch.look(); out['after'] = states(NORA); out['sent'] = [[one['session_id'], one['text'], one['display_kind'], one['goal_resume']] for one in sent]
`);
 assert.deepEqual(out.held,{'goal a':'paused','loop b':'paused','heartbeat c':'paused','goal d':'paused','goal e':'paused'});
 assert.deepEqual(out.Omar,{'goal f':'active'}); assert.deepEqual(out.ended,['a','b']);
 assert.deepEqual(out.after,{'goal a':'active','loop b':'active','heartbeat c':'active','goal d':'active','goal e':'paused'});
 assert.deepEqual(out.sent,[['live-a','go on','hidden','token'],['live-d','go on','hidden','token']]);
});

test('a Team chat\'s goal is held in the gateway and goes on after the lift, also when the plugin started again in between',()=>{
 const out=python(String.raw`${chats}
team = 'team-' + NORA; kept[NORA] = {('goal', team): State('active')}
press('team'); watch.look(); out['held'] = states(NORA)[f'goal {team}']; out['calls'] = [one[1] for one in calls]
watch = ends.Chats(gateway_of); press('team', pause.lift); watch.look()
out['after'] = states(NORA)[f'goal {team}']; out['went'] = went == [[team, 'token']]
`);
 assert.equal(out.held,'paused'); assert.deepEqual(out.calls,['session.resume','session.interrupt']);
 assert.equal(out.after,'active'); assert.equal(out.went,true);
});

test('a goal whose private Conversation nobody has open goes on when it is opened: it is not lost to the lift',()=>{
 const out=python(String.raw`${chats}
kept[NORA] = {('goal', 'closed'): State('active')}
press(NORA); watch.look(); press(NORA, pause.lift); watch.look(); out['after'] = states(NORA)
chat(NORA, 'closed'); watch.look(); out['opened'] = states(NORA)
`);
 assert.deepEqual(out.after,{'goal closed':'paused'}); assert.deepEqual(out.opened,{'goal closed':'active'});
});

test('a Company whose Pauses cannot be read for a moment is not taken for lifted: its goals stay held',()=>{
 const out=python(String.raw`${chats}
kept[NORA] = {('goal', 'a'): State('active')}; chat(NORA, 'a')
press('team'); watch.look()
settle, pause.settle = pause.settle, lambda *_: 1 / 0
watch.look(); out['unread'] = states(NORA); pause.settle = settle
press('team', pause.lift); watch.look(); out['lifted'] = states(NORA)
`);
 assert.deepEqual(out.unread,{'goal a':'paused'}); assert.deepEqual(out.lifted,{'goal a':'active'});
});
