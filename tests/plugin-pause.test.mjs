import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

// A Pause of a Company's Agents, or of one (#5938, ADR 0105): who may press and lift it with the main Agent's tool, which
// profiles it holds, and what the Agents are told. The plugin's Python runs over real folders, with stand-ins for the Engine's
// modules; docs/engine-probes/agents-pause.md asks the pinned Engine what its stop then holds, and what the plugin ends.
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const world=String.raw`
import contextlib, contextvars, importlib.util, json, pathlib, sqlite3, sys, time, types
plugin, root = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
def stub(name, **values):
    module = types.ModuleType(name)
    module.__dict__.update(values)
    sys.modules[name] = module
    return module
LEAD, NORA, OMAR = 'co-' + 'c' * 32, 'ag-' + 'a' * 32, 'ag-' + 'b' * 32
OTHER, SARA = 'co-' + 'd' * 32, 'ag-' + 'e' * 32
shown = {LEAD: 'Lead', NORA: 'Nora', OMAR: 'Omar', OTHER: 'Lead', SARA: 'Sara'}
def agent(name, company):
    (root / name).mkdir(parents=True)
    (root / name / 'config.yaml').write_text(f"skills:\n  external_dirs:\n  - /opt/data/profiles/cs-{company[3:]}/skills\n" if company else 'model: x\n')
for name, company in ((LEAD, LEAD), (NORA, LEAD), (OMAR, LEAD), (OTHER, OTHER), (SARA, OTHER)): agent(name, company)
at = [LEAD]
class Profile:
    def __init__(self, name): self.name, self.display_name, self.description = name, shown[name], ''
def profile_dir(name): return root / name
stub('hermes_cli', profiles=stub('hermes_cli.profiles', list_profiles=lambda: [Profile(one.name) for one in sorted(root.iterdir())], get_profile_dir=profile_dir))
stub('hermes_constants', get_hermes_home=lambda: root / at[0])
def plugin_db(name):
    folder = root / at[0] / 'plugin-data' / name
    folder.mkdir(parents=True, exist_ok=True)
    return sqlite3.connect(folder / 'data.db')
stub('plugins'); stub('plugins.plugin_storage', plugin_db=plugin_db)
@contextlib.contextmanager
def scope(home):
    before, at[0] = at[0], pathlib.Path(home).name
    try: yield None
    finally: at[0] = before
stub('hermes_cli.web_server_cron', _cron_store_scope=scope)
author = contextvars.ContextVar('admission_author', default=None)
stub('gateway', session_ingress=stub('gateway.session_ingress', admission_author=author, viewer_turn=contextvars.ContextVar('viewer_turn', default=None)))
spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec)
sys.modules['gtmworks'] = module
spec.loader.exec_module(module)
MANAGER, VIEWER = '20000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002'
count = iter(range(1, 100))
def turn(words='Do it.', sent=True, platform='tui', person=None):
    """A Turn as the Engine begins it: of a message a person sent, or one it starts itself."""
    key = f'30000000-0000-4000-8000-{next(count):012d}'
    author.set({'id': f'gtmworks:{person}:{key}'} if person else None)
    return key, lambda: [call(session_id='s', turn_id=key, user_message=words, platform=platform,
        conversation_history=[{'role': 'user', 'content': words, **({'_submit_row_session_id': 's'} if sent else {})}]) for call in (module.presses.began, module._removal_turn)]
def asks(person=MANAGER, tools=('connections', 'pause')):
    """A person's own message in a private Conversation, marked as gtmworks marks it; none for a person without the right."""
    module.marks.forget_session('s')
    if tools: module.marks.mark('s', person, tools=list(tools))
    turn()[1]()
def alone():
    module.marks.forget_session('s'); turn('[kanban] Task t_1 completed', False)[1]()
def call(action, agent=None, reason='too many ads'):
    return json.loads(module.pause_agents({'action': action, **({'agent': agent} if agent else {}), 'reason': reason}, session_id='s'))
def held(): return [shown[one.name] + ('' if one.name not in (OTHER, SARA) else ' of the other Company') for one in sorted(root.iterdir()) if (one / 'ESTOP').exists()]
def lines(): return [[one['act'], shown.get(one['scope'], one['scope']), one['by'], one['person'], one['reason']] for one in module.pause.said()]
out = {}
`;
const python=body=>{
 const folder=mkdtempSync(join(tmpdir(),'gtmworks-pause-'));
 try {
  const ran=spawnSync('python3',['-',join(root,'lib/engine/gtmworks-plugin'),folder],{input:`${world}${body}\nprint(json.dumps(out))`,encoding:'utf8',env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}});
  assert.equal(ran.status,0,ran.stderr);
  return JSON.parse(ran.stdout.trim().split('\n').at(-1));
 } finally { rmSync(folder,{recursive:true,force:true}); }
};
const manager='20000000-0000-4000-8000-000000000001';

test('the main Agent pauses the team for a Manager who asks, its own Company alone, and lifts it when a Manager asks',()=>{
 const out=python(String.raw`
asks(); out['paused'] = call('pause')['success']; out['held'] = held(); out['twice'] = call('pause')['changed']
alone(); out['by itself'] = call('lift'); out['still'] = held()
asks(tools=None); out['a Viewer asks'] = call('lift')['success']
asks(); out['lifted'] = call('lift', reason='')['success']; out['after'] = held(); out['lines'] = lines()
`);
 assert.deepEqual(out.held,['Nora','Omar','Lead']);
 assert.equal(out.paused,true); assert.equal(out.twice,false);
 assert.equal(out['by itself'].success,false); assert.match(out['by itself'].error,/Manager or an Administrator/);
 assert.deepEqual(out.still,out.held);
 assert.equal(out['a Viewer asks'],false);
 assert.equal(out.lifted,true); assert.deepEqual(out.after,[]);
 assert.deepEqual(out.lines,[['pause','team','person',manager,'too many ads'],['lift','team','person',manager,'']]);
});

test('by itself the main Agent pauses everyone but itself, says why, and may lift that; not for a person without the right',()=>{
 const out=python(String.raw`
asks(tools=None); out['a Viewer asks'] = call('pause')['success']
alone(); out['no reason'] = call('pause', reason=' ')['success']; out['itself'] = call('pause', 'Lead')['success']
out['paused'] = call('pause')['success']; out['held'] = held()
out['lifted'] = call('lift')['success']; out['after'] = held()
call('pause', 'Nora'); asks(); out['taken over'] = call('pause', 'Nora', 'mine')['changed']
alone(); out['then'] = call('lift', 'Nora')['success']; out['lines'] = lines()
`);
 assert.equal(out['a Viewer asks'],false); assert.equal(out['no reason'],false); assert.equal(out.itself,false);
 assert.equal(out.paused,true); assert.deepEqual(out.held,['Nora','Omar']);
 assert.equal(out.lifted,true); assert.deepEqual(out.after,[]);
 assert.equal(out['taken over'],true); assert.equal(out.then,false);
 assert.deepEqual(out.lines.map(line=>line.slice(0,3)),[['pause','team','agent'],['lift','team','agent'],['pause','Nora','agent'],['pause','Nora','person']]);
});

test('in a Team chat the right is the message\'s: a Manager\'s lifts, a Viewer\'s neither pauses nor lifts',()=>{
 const out=python(String.raw`
asks(); call('pause'); module.marks.forget_session('s')
key, begin = turn(platform='cli', person=VIEWER); begin(); out['viewer'] = [call('lift')['success'], call('pause', 'Nora')['success']]
key, begin = turn(platform='cli', person=MANAGER); module.marks.mark(module.writers.key(key), MANAGER, tools=['connections', 'pause']); begin()
out['manager'] = call('lift')['success']
key, begin = turn('Message from Sam: ' + 'x' * 20000, platform='cli'); begin(); out['one too long to name its writer'] = call('pause')['success']
`);
 assert.deepEqual(out.viewer,[false,false]); assert.equal(out.manager,true); assert.equal(out['one too long to name its writer'],false);
});

test('one Agent paused alone stays so when the team\'s Pause is lifted, and an Agent made meanwhile is held',()=>{
 const out=python(String.raw`
asks(); call('pause', 'Nora'); out['one'] = held(); call('pause')
new = 'ag-' + 'f' * 32; shown[new] = 'New'; agent(new, LEAD)
module.pause_ends.held(root); out['all'] = held(); out['of the team only'] = call('lift', 'Omar')
call('lift'); out['left'] = held(); call('lift', 'Nora'); out['none'] = held()
`);
 assert.deepEqual(out.one,['Nora']); assert.deepEqual(out.all,['Nora','Omar','New','Lead']);
 assert.equal(out['of the team only'].success,false); assert.match(out['of the team only'].error,/whole team/);
 assert.deepEqual(out.left,['Nora']); assert.deepEqual(out.none,[]);
});

test('a stop that Hermes\'s own command wrote is left as it is',()=>{
 const out=python(String.raw`
(root / NORA / 'ESTOP').write_text(json.dumps({'engaged_at': 'x', 'reason': 'by hand'}))
asks(); call('pause', 'Omar'); call('lift', 'Omar'); out['held'] = held(); out['ours'] = module.pause.of(root / NORA)
`);
 assert.deepEqual(out,{held:['Nora'],ours:null});
});

test('a held Agent is told so as it answers, and a Task made for one says that it waits',()=>{
 const out=python(String.raw`
asks(); call('pause', 'Nora')
def told(name):
    at[0] = name
    try: return (module.pause_tool.told() or {}).get('context', '')
    finally: at[0] = LEAD
out['Nora'], out['Omar'], out['Lead'] = told(NORA), told(OMAR), told(LEAD)
made = lambda name: module._transform_tool_result(tool_name='kanban_create', args={'assignee': name}, result=json.dumps({'task_id': 't_1'}))
out['for Nora'] = json.loads(made(NORA)); out['for Omar'] = made(OMAR)
out['refused'] = module._transform_tool_result(tool_name='kanban_create', args={'assignee': NORA}, result=json.dumps({'error': 'no'}))
`);
 assert.match(out.Nora,/paused/); assert.match(out.Nora,/too many ads/); assert.equal(out.Omar,''); assert.match(out.Lead,/Nora/);
 assert.equal(out['for Nora'].task_id,'t_1'); assert.match(out['for Nora'].paused,/waits/);
 assert.equal(out['for Omar'],null); assert.equal(out.refused,null);
});
