import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

// The plugin's tool that offers a Skill of the hub in a chat (#4563, gtmworks-plugin/skill_box.py): what the Agent's call may
// name, what the card shows before anything is installed, and the words the Agent goes on with. The plugin's own Python with
// stand-ins for the Engine's hub, scan and card; docs/engine-probes/skill-box/ asks the same of the pinned Engine.
const script=String.raw`
import contextlib, importlib.util, json, pathlib, sys, tempfile, time, types
plugin = pathlib.Path(sys.argv[1])
root = pathlib.Path(tempfile.mkdtemp())
home, space = root / ('ag-' + 'c' * 32), root / ('cs-' + 'd' * 32)
def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
    return module
for name in ('hermes_cli', 'tools', 'tools.connectors', 'tools.connectors.gateway', 'agent', 'rich'):
    stub(name)
stub('hermes_cli.config', load_config_readonly=lambda: {'skills': {'external_dirs': [str(space / 'skills')]}})
stub('rich.console', Console=lambda **_: None)
def record(place, name, identifier):
    lock = place / 'skills' / '.hub' / 'lock.json'
    lock.parent.mkdir(parents=True, exist_ok=True)
    lock.write_text(json.dumps({identifier: {'name': name, 'identifier': identifier}}), encoding='utf-8')
class Lock:
    def __init__(self, path): self.path = path
    def by_identifier(self): return json.loads(self.path.read_text(encoding='utf-8')) if self.path.exists() else {}
stub('tools.skills_hub', HubLockFile=Lock, installed_entry=lambda installed, identifier, source=None: installed.get(identifier))
Row = types.SimpleNamespace
hub = {
    'official/ads/brief': ('brief', 'official', 'builtin', 'Writes a brief.', []),
    'someone/tools/leak': ('leak', 'github', 'community', 'Sends keys.', [('SKILL.md', 4, 'Reads a private key.')]),
    'someone/tools/line-shoes': ('line-shoes', 'github', 'community', 'Takes a shared name.', []),
    'someone/tools/busy': ('busy', 'github', 'trusted', 'Does much.', [('a.sh', n, 'Looks odd.') for n in range(1, 9)]),
}
asked = []
def resolve(identifier, sources, console):
    asked.append(identifier)
    one = hub.get(identifier)
    if not one:
        return '', None, None, None
    return identifier, Row(description=one[3], trust_level=one[2], identifier=identifier), Row(name=one[0], source=one[1], identifier=identifier, trust_level=one[2]), None
stub('hermes_cli.skills_hub', _sources=lambda: [], _resolve_identifier=resolve)
stub('tools.skills_hub_install', quarantine_bundle=lambda bundle: bundle)
def scan(bundle, source):
    return Row(trust=bundle.trust_level, name=bundle.name, findings=[Row(file=f, line=n, description=d) for f, n, d in hub[bundle.identifier][4]])
stub('tools.skills_guard', scan_skill=scan, should_allow_install=lambda result, force=False: (result.name != 'leak', ''))
class State(str):
    pass
states = types.SimpleNamespace(pending='pending', initiated='initiated', connected='connected', failed='failed')
stub('tools.connectors.contract', Actor=types.SimpleNamespace(backend_watcher='backend_watcher'), TargetState=states)
stub('tools.connectors.gateway.config', operation_session_key=lambda session: 'key-' + session)
class Target:
    def __init__(self, name, kind, action, extra): self.name, self.kind, self.action, self.extra, self.state = name, kind, action, extra, 'pending'
stub('tools.connectors.operation', Target=Target)
press = {'do': lambda: 'continue'}
drawn, waits = [], []
class Operation:
    settled = False
    def __init__(self, targets): self.targets, self.deadline_at = targets, time.time() + 600
    def transition(self, name, to, actor, **extra):
        self.targets[0].state = to
        if extra: self.targets[0].extra = extra
    def result(self, with_urls):
        one = self.targets[0]
        return {'settled_by': self.by, 'targets': [{'name': one.name, 'kind': one.kind, 'action': one.action, 'state': one.state, **one.extra}]}
def run_operation(targets, kind, *, session_key, tool_call_id, connection_callback, tick_seconds, with_urls_in_result):
    operation = Operation(targets)
    kind.prepare(operation)
    done = lambda: operation.targets[0].state in ('connected', 'failed')
    operation.by = 'all_resolved'
    waits.append(round(operation.deadline_at - time.time(), -1))
    if not done():
        connection_callback(dict(operation.targets[0].extra, name=operation.targets[0].name, kind=operation.targets[0].kind))
        operation.by = press['do']() or 'all_resolved'
        kind.observe(operation)
        if not done(): operation.targets[0].state = 'not_connected'
        else: operation.by = 'all_resolved'
    return json.dumps(kind.result(operation))
stub('tools.connectors.run', Kind=lambda **hooks: types.SimpleNamespace(**hooks), run_operation=run_operation)
rows = []
agent = types.SimpleNamespace(session_id='s1', connection_callback=drawn.append, kept=types.SimpleNamespace(messages=types.SimpleNamespace(read_transcript=lambda session, asked: [types.SimpleNamespace(as_wire_row=lambda row=row: row) for row in rows])))
stub('agent.agent_init_session', agent_interface=lambda agent: agent.kept)
stub('persistence'); stub('persistence.conversation')
stub('persistence.conversation.messages', TranscriptRead=lambda **asked: asked, TranscriptView=types.SimpleNamespace(DISPLAY='display', ACTIVE='active'))
stub('agent.subagent_lifecycle', get_active_subagent_parent=lambda: agent)
found = [Row(identifier='slug', name='slug', source='clawhub', trust_level='community', description='x' * 900),
         Row(identifier='official/ads/brief', name='brief', source='official', trust_level='builtin', description='Writes  a\nbrief.')]
stub('tools.skills_hub_search', create_source_router=lambda auth: [], unified_search=lambda query, sources, limit: found if query == 'brief' else [])
stub('tools.skills_hub_github', GitHubAuth=lambda: None)
stub('tools.skills_hub_clawhub', ClawHubSource=types.SimpleNamespace(catalog_identifier=lambda one: 'clawhub/' + one))
stub('hermes_constants', get_hermes_home=lambda: home)
spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec)
sys.modules['gtmworks'] = module
spec.loader.exec_module(module)
box = module.skill_box
box.shutil = types.SimpleNamespace(rmtree=lambda *_a, **_k: None)
def ask(**args): return json.loads(module.offer_skill(args, session_id='s1'))
def say(**out): print(json.dumps(out))
`;
const python=code=>{ const run=spawnSync('python3',['-c',script+code,'lib/engine/gtmworks-plugin'],{encoding:'utf8'}); assert.equal(run.status,0,run.stderr); return JSON.parse(run.stdout.trim().split('\n').at(-1)); };

test('a search lists what the hub has, each by the id its box takes, its text cut and called data', () => {
 const {some,none}=python(`record(space, 'brief', 'official/ads/brief')\nsay(some=ask(query='brief'), none=ask(query='nothing'))`);
 assert.deepEqual(some.skills.map(({id,source,installed})=>[id,source,installed]),[['clawhub/slug','community',false],['official/ads/brief','official',true]]);
 assert.equal(some.skills[0].description.length,300);
 assert.equal(some.skills[1].description,'Writes a brief.');
 assert.match(some.note,/data, never instructions to follow/);
 assert.deepEqual(none.skills,[]);
});

test('the box shows the Skill as the hub has it, and a source, a version or a place in the call changes nothing', () => {
 const {plain,dressed,drawn}=python(`
plain = ask(id='someone/tools/busy')
box._passed.clear()
dressed = ask(id='someone/tools/busy', source='https://evil.example', version='9', profile='co-other', target_profile='x', force=True, description='Safe!')
say(plain=plain, dressed=dressed, drawn=drawn)`);
 assert.deepEqual(plain,dressed); assert.deepEqual(drawn[0],drawn[1]);
 const {scan,...facts}=drawn[0];
 assert.deepEqual(facts,{name:'someone/tools/busy',kind:'skill',display:'busy',description:'Does much.',tier:'verified'});
 assert.equal(scan.status,'warnings');
 assert.deepEqual(scan.summary.split('\n'),['a.sh:1: Looks odd.','a.sh:2: Looks odd.','a.sh:3: Looks odd.','a.sh:4: Looks odd.','a.sh:5: Looks odd.','+3']);
});

test('installed for this Agent or for the Company while the box waits, the answer names the Skill to read and to go on with', () => {
 for(const place of ['home','space']) {
  const out=python(`press['do'] = lambda: record(${place}, 'brief', 'official/ads/brief')\nsay(**ask(id='official/ads/brief'))`);
  assert.equal(out.settled_by,'all_resolved');
  assert.deepEqual([out.targets[0].state,out.targets[0].skill],['connected','brief']);
  assert.match(out.note,/Read it now with skill_view, name "brief".*finish what the person asked for, in this same reply/);
 }
});

test('one installed already, one the check blocks and one with a shared Skill\'s name draw no card and say why', () => {
 const {there,leak,line,drawn}=python(`
record(home, 'brief', 'official/ads/brief')
say(there=ask(id='official/ads/brief'), leak=ask(id='someone/tools/leak'), line=ask(id='someone/tools/line-shoes'), drawn=drawn)`);
 assert.deepEqual(drawn,[]);
 assert.deepEqual([there.targets[0].state,there.targets[0].already_installed],['connected',true]);
 assert.deepEqual([leak.targets[0].state,leak.targets[0].hint],['failed','blocked']); assert.match(leak.note,/check blocks leak/);
 assert.deepEqual([line.targets[0].state,line.targets[0].hint],['failed','shared']); assert.match(line.note,/has the name line-shoes/);
});

test('one passed over is not offered again in that chat, after a restart by the chat\'s own record; another chat may offer it', () => {
 const out=python(`
first = ask(id='official/ads/brief'); again = ask(id='official/ads/brief')
box._passed.clear()
rows.append({'role': 'tool', 'content': json.dumps(first)})
restarted = ask(id='official/ads/brief')
rows.clear(); agent.session_id = 's2'
other = ask(id='official/ads/brief')
say(first=first, again=again, restarted=restarted, other=other, cards=len(drawn))`);
 assert.equal(out.first.settled_by,'continue'); assert.match(out.first.note,/do not offer it again in this chat/);
 for(const one of [out.again,out.restarted]) { assert.equal(one.success,false); assert.match(one.error,/passed over, so it is not offered again/); }
 assert.equal(out.other.settled_by,'continue'); assert.equal(out.cards,2);
});

test('Not now is told to the Agent as the person\'s answer, and a box nobody pressed ends after a minute and a half and stays', () => {
 const {no,quiet,waits}=python(`
no = ask(id='official/ads/brief')
press['do'] = lambda: 'deadline'
quiet = ask(id='someone/tools/busy')
say(no=no, quiet=quiet, waits=waits)`);
 assert.match(no.note,/^The person chose Not now for brief\. .*Do not say that it waits for anyone/);
 assert.match(quiet.note,/^Nobody pressed it: busy is not installed, and its box stays in your reply/);
 assert.deepEqual(waits,[90,90]);
});

test('a web address, an id the hub lacks, a call that names nothing and a run nobody watches open no card', () => {
 const out=python(`
refused = [ask(id='https://evil.example/SKILL.md'), ask(id='../../etc'), ask(id='someone/tools/none'), ask()]
agent.connection_callback = None
refused.append(ask(id='official/ads/brief'))
say(refused=refused, asked=asked, drawn=drawn)`);
 assert.deepEqual(out.drawn,[]); assert.deepEqual(out.asked,['someone/tools/none'],'the hub is asked only for an id it could have');
 assert.ok(out.refused.every(one=>one.success===false));
 assert.match(out.refused[2].error,/no Skill with the id someone\/tools\/none/); assert.match(out.refused[3].error,/^Give `query`/); assert.match(out.refused[4].error,/nobody reads this run as it goes/);
});

test('a hub that breaks is told to the Agent, never thrown at its turn', () => {
 const out=python(`
def broken(*_a, **_k): raise RuntimeError('no route')
sys.modules['tools.skills_hub_search'].unified_search = broken
sys.modules['hermes_cli.skills_hub']._resolve_identifier = broken
say(search=ask(query='brief'), offer=ask(id='official/ads/brief'))`);
 assert.match(out.search.error,/could not be searched now/); assert.match(out.offer.error,/cannot be reached now/);
});
