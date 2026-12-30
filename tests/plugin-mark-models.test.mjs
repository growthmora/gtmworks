import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

// #4510: a message to the main Agent goes before the models the Company may use are read. Its mark waits for them, and only
// the tool that chooses from them waits with it. The plugin's Python runs with stand-ins for the Engine's modules.
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const plugin=join(root,'lib/engine/gtmworks-plugin');
const script=String.raw`
import importlib.util, json, pathlib, sqlite3, sys, types
plugin, dbpath = pathlib.Path(sys.argv[1]), sys.argv[2]
def stub(name, **values):
    module = types.ModuleType(name)
    module.__dict__.update(values)
    sys.modules[name] = module
    return module
profile = types.SimpleNamespace(name='ag-' + 'a' * 32, display_name='Writer')
stub('hermes_cli', profiles=stub('hermes_cli.profiles', list_profiles=lambda: [profile]))
stub('plugins')
stub('plugins.plugin_storage', plugin_db=lambda name: sqlite3.connect(dbpath))
spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec)
sys.modules['gtmworks'] = module
spec.loader.exec_module(module)
marks, out = module.marks, {}
offered = [{'provider': 'anthropic', 'models': ['one']}]
person = '20000000-0000-0000-0000-000000000001'
# Each call is in a Turn a person's own message started (ADR 0085, tests/plugin-own-turn.test.mjs).
module.presses.started = lambda session: module.presses.PERSON
def ask(session, value='openai/other'):
    return json.loads(module.change_agent_setting({'agent': 'Writer', 'setting': 'model', 'value': value}, session_id=session)).get('error')

# What happens while the tool waits: each look runs the next step given.
steps = []
looks = []
def look(seconds):
    looks.append(seconds)
    if steps:
        steps.pop(0)()
marks.time = types.SimpleNamespace(time=marks.time.time, monotonic=lambda: float(len(looks)), sleep=look)

_, at = marks.mark('s', person, unread=True, pending=True)
out['waits'] = {key: marks.read('s')[key] for key in ('pending', 'unread')}
steps[:] = [lambda: None, lambda: marks.settle('s', at, offered)]
out['came'] = ask('s')
out['looks'] = len(looks)
out['known'] = {key: marks.read('s')[key] for key in ('pending', 'unread', 'access')}
out['twice'] = marks.settle('s', at, None)

# The mark taken off while the list is on its way, and one written again for a later message.
_, old = marks.mark('s', person, unread=True, pending=True)
steps[:] = [lambda: marks.forget_session('s')]
out['gone'] = ask('s')
out['late'] = [marks.settle('s', old, offered), marks.read('s')]
_, new = marks.mark('s', person, unread=True, pending=True)
out['other'] = [marks.settle('s', old, offered), marks.read('s')['pending']]

# A list that never comes, and one that could not be read.
steps[:] = []
out['never'] = ask('s')
marks.settle('s', new, None, True)
out['unread'] = ask('s')
print(json.dumps(out))
`;
test('the settings tool waits for the models its session\'s mark still waits for, which only that very mark is given', () => {
 const dir=mkdtempSync(join(tmpdir(),'plugin-mark-models-'));
 try {
  const run=spawnSync('python3',['-c',script,plugin,join(dir,'marks.db')],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr||run.stdout);
  const out=JSON.parse(run.stdout);
  assert.deepEqual(out.waits,{pending:true,unread:true});
  assert.equal(out.looks,2,'it looked until the models came');
  assert.doesNotMatch(out.came,/could not be read just now/,'the choice was made from the models that came');
  assert.deepEqual(out.known,{pending:false,unread:false,access:[{provider:'anthropic',models:['one']}]});
  assert.equal(out.twice,false,'a mark is given its models once');
  assert.match(out.gone,/Administrator/,'a mark taken off while the tool waited refuses it');
  assert.deepEqual(out.late,[false,null],'a late list never brings a mark back');
  assert.deepEqual(out.other,[false,true],'nor is it given to a later message\'s mark');
  assert.match(out.never,/could not be read just now/);
  assert.match(out.unread,/could not be read just now/);
 } finally { rmSync(dir,{recursive:true,force:true}); }
});
