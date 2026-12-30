import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// #4440: what gtmworks's plugin says stands failed in a profile's work: an App, a Routine, a request from outside. The rows
// are in the tables the pinned Engine keeps (hermes_state_common.py, hermes_state_terminal.py), made here in memory; the
// same module in the Engine itself is docs/engine-probes/work-faults/run.sh.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const run=body=>{
 const ran=spawnSync('python3',['-c',String.raw`
import importlib.util, json, pathlib, sqlite3, sys
package = type(sys)('gtmworks_plugin')
package.__path__ = [sys.argv[1]]
sys.modules['gtmworks_plugin'] = package
spec = importlib.util.spec_from_file_location('gtmworks_plugin.work_faults', pathlib.Path(sys.argv[1]) / 'work_faults.py')
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
`+body,plugin],{encoding:'utf8'});
 assert.equal(ran.status,0,ran.stderr);
 return {out:ran.stdout,answer:JSON.parse(ran.stdout)};
};

test('why a Run failed is the account\'s by the Engine\'s own class, else by its words', () => {
 const {answer}=run(String.raw`
hermes = lambda text: 'billing' if 'quota' in text else 'unknown'
print(json.dumps([mod.cause_of(*args, hermes) for args in (
    ('billing', None), ('rate_limit', None), ('auth_permanent', None), ('timeout', 'quota'), ('unknown', 'out of quota'), (None, 'out of quota'),
    (None, 'No Anthropic credentials found.'), (None, 'The provider rejected your API key.'), (None, 'openrouter is rate-limiting requests right now'),
    (None, 'the tool failed'), (None, None))]))`);
 assert.deepEqual(answer,['account','account','account','other','account','account','account','account','account','other','other']);
});

test('an App is down when it lost its connection, not while it starts, is unknown, or was never signed in to', () => {
 const {answer}=run(String.raw`
say = lambda status, held=None, dropped=False, unsigned=False: mod.app_state(status, held=held, dropped=dropped, unsigned=unsigned)
print(json.dumps([say('connected'), say('lazy'), say('failed'), say('configured', dropped=True), say('connecting'), say('connecting', held='down'),
    say('connecting', held='connected'), say('connecting', dropped=True), say('configured'), say('failed', unsigned=True), say('failed', held='connected', unsigned=True)]))`);
 assert.deepEqual(answer,['connected','connected','down','down','unknown','down','connected','down','unknown','waiting','down'],'a sign-in thrown away is an App that was connected');
});

test('a Routine is told of when its last run did not end well, with why, when, and whether a person stopped it', () => {
 const {answer,out}=run(String.raw`
jobs = [{'id': 'never'}, {'id': 'good', 'last_status': 'ok', 'last_error': None}, {'id': 'sent', 'last_status': 'delivery_queued'}, {'id': 'looks', 'last_status': 'ok', 'script': 'gtmworks-look-looks.py'}, {'id': 'waits', 'last_status': 'ok', 'script': 'gtmworks-after-waits.py'},
    {'id': 'bad', 'last_status': 'error', 'last_error': 'private words', 'last_run_at': '2027-01-02T03:04:05+00:00'},
    {'id': 'account', 'last_status': 'error', 'last_error': 'No usable credentials found', 'last_failure': {'at': 5}, 'provider': 'openrouter'},
    {'id': 'undelivered', 'last_status': 'delivery_failed', 'last_error': 'rejected your API key'}, {'id': 'stopped', 'last_status': 'cancelled'}]
print(json.dumps(mod.routine_faults(jobs, lambda job: mod._named(job.get('provider') or 'anthropic'))))`);
 assert.deepEqual(answer.map(row=>[row.id,row.stopped,row.cause,row.at,...row.providers]),[['looks',false,'other',null,'anthropic'],['waits',false,'other',null,'anthropic'],['bad',false,'other',1798859045,'anthropic'],
  ['account',false,'account',5,'openrouter'],['undelivered',false,'other',null,'anthropic'],['stopped',true,'other',null,'anthropic']]);
 assert.deepEqual(answer.filter(row=>row.quiet).map(row=>row.id),['looks','waits'],'a look that found nothing, or a time the day had run before, hides how the run before it ended');
 assert.doesNotMatch(out,/private words|credentials|rejected/);
});

test('a request is told of while its Run stands failed, by a digest, and as done to who asks after it', () => {
 const {answer,out}=run(String.raw`
db = sqlite3.connect(':memory:')
db.executescript('''CREATE TABLE sessions(id TEXT, source TEXT, started_at REAL, ended_at REAL);
CREATE TABLE session_admissions(seq INTEGER PRIMARY KEY, admission_id TEXT, principal_id TEXT, target_session_id TEXT, status TEXT, outcome TEXT);
CREATE TABLE state_meta(key TEXT, value TEXT);''')
now, day, profile = 1_000_000_000.0, 86400, 'ag-one'
def who(event, route='ag-one-leads', platform='webhook'):
    return 'messaging:' + json.dumps([profile, platform, f'webhook:v2:{event}', None, f'webhook:{route}'])
def took(event, status, outcome, *, session=None, ago=60, source='webhook', result=None, principal=None):
    session = session or f'session-{event}'
    if not db.execute('SELECT 1 FROM sessions WHERE id = ?', (session,)).fetchone():
        db.execute('INSERT INTO sessions VALUES (?, ?, ?, ?)', (session, source, now - ago, now - ago + 5))
    seq = db.execute('INSERT INTO session_admissions(admission_id, principal_id, target_session_id, status, outcome) VALUES (?, ?, ?, ?, ?)',
                     (f'a-{event}-{status}-{outcome}', principal or who(event), session, status, outcome)).lastrowid
    if result:
        db.execute('INSERT INTO state_meta VALUES (?, ?)', (f'result.a-{event}-{status}-{outcome}', json.dumps({'result': result})))
took('good', 'terminal', 'completed')
took('quota', 'terminal', 'failed', result={'failure_reason': 'billing', 'error': 'private words', 'provider': 'anthropic'})
took('cut', 'unknown', None)
took('tool', 'terminal', 'failed', result={'error': 'private words'})
took('stopped', 'terminal', 'cancelled')
took('again', 'terminal', 'failed'); took('again', 'terminal', 'completed')
took('going', 'terminal', 'failed'); took('going', 'started', None)
took('chatted', 'terminal', 'failed'); took('talk', 'terminal', 'completed', session='session-chatted', principal='person:one')
took('old', 'terminal', 'failed', ago=8 * day)
took('chat', 'terminal', 'failed', source='telegram', principal=who('chat', platform='telegram'))
found = lambda asked=(): mod.request_faults(db, profile, asked, 'openai-codex', result_key='result.', now=now)
names = {mod.request_id(who(event)): event for event in ('good', 'quota', 'cut', 'tool', 'stopped', 'again', 'going', 'chatted', 'old', 'chat')}
rows = found()
print(json.dumps({'rows': rows, 'names': [names[row['id']] for row in rows], 'open': [[names[row['id']], row['state']] for row in found([mod.request_id(who('good')), mod.request_id(who('old'))]) if row['id'] not in {one['id'] for one in rows}]}))`);
 assert.deepEqual(answer.rows.map((row,index)=>[answer.names[index],row.webhook,row.state,row.cause,row.providers.join()]),[
  ['chatted','leads','failed','other','openai-codex'],['going','leads','going','other','openai-codex'],['again','leads','done','other','openai-codex'],
  ['tool','leads','failed','other','openai-codex'],['cut','leads','failed','other','openai-codex'],['quota','leads','failed','account','openai-codex,anthropic']],'newest first; a person\'s own turn in the session ends nothing');
 assert.ok(answer.rows.every(row=>/^[0-9a-f]{32}$/.test(row.id)));
 assert.deepEqual(answer.open,[['good','done']],'one too old for the Engine to tell of is not said to be done');
 assert.doesNotMatch(out,/private words|webhook:v2|messaging/);
});

test('a call names profiles, each with the requests it waits for, and nothing else is answered', () => {
 const {answer}=run(String.raw`
def refused(body):
    try:
        mod.asked_of(body)
    except ValueError:
        return True
    return False
print(json.dumps([refused(body) for body in ({'profiles': {'ag-one': ['0' * 32]}}, None, [], {}, {'profiles': {}}, {'profiles': ['ag-one']}, {'profiles': {'../x': []}},
    {'profiles': {'ag-one': None}}, {'profiles': {'ag-one': ['x']}}, {'profiles': {'ag-one': [1]}}, {'profiles': {str(n): [] for n in range(1001)}})]))`);
 assert.deepEqual(answer,[false,...Array(10).fill(true)]);
});

test('each App is asked whether it is there in its own profile, so a sign-in renewed by the asking is written there', () => {
 const {answer}=run(String.raw`
import asyncio, contextvars, types
home = contextvars.ContextVar('home', default='the Engine\'s own')
def stub(name, **values):
    sys.modules[name] = types.ModuleType(name)
    for key, value in values.items():
        setattr(sys.modules[name], key, value)
stub('hermes_constants', set_hermes_home_override=home.set, reset_hermes_home_override=home.reset)
stub('tools')
stub('tools.mcp')
stub('tools.mcp.runtime', _run_on_mcp_loop=lambda every, timeout: asyncio.run(every()), _signal_reconnect=lambda server: None)
asked = {}
class Server:
    def __init__(self, name):
        self.name, self.session, self._inflight_tasks, self._rpc_lock = name, object(), [], asyncio.Lock()
    def _stdio_children_dead(self):
        return False
    async def _keepalive_probe(self):
        await asyncio.sleep(0)
        asked[self.name] = home.get()
mod._ping([(Server('one'), pathlib.Path('/profiles/a')), (Server('two'), pathlib.Path('/profiles/b'))])
print(json.dumps({'asked': asked, 'after': home.get()}))`);
 assert.deepEqual(answer,{asked:{one:'/profiles/a',two:'/profiles/b'},after:'the Engine\'s own'});
});
