import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

// #1483 (ADR 0062): every Agent learns by itself, inside the Engine too. The main Agent's settings tool refuses either
// write approval as a setting the Engine holds for every Agent, and knows no learning mode; and the profile its make tool
// starts is given no write approval, even when the main Agent's own profile holds both on. The plugin's Python is
// imported with stand-ins for the Engine's modules, so no Engine is needed.
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const plugin=join(root,'lib/engine/gtmworks-plugin');
const script=String.raw`
import importlib.util, json, pathlib, sys, types, yaml

plugin, home, made = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]), pathlib.Path(sys.argv[3])

def stub(name, **values):
    module = types.ModuleType(name)
    module.__dict__.update(values)
    sys.modules[name] = module
    return module

class Profile:
    def __init__(self, name, display):
        self.name = name
        self.display_name = display

def read(path):
    path = pathlib.Path(path)
    return yaml.safe_load(path.read_text()) or {} if path.exists() else {}

def write(path, data, **_):
    pathlib.Path(path).write_text(yaml.safe_dump(data))

writes = []
profiles = stub('hermes_cli.profiles', list_profiles=lambda: [Profile('ag-' + 'a' * 32, 'Writer')],
                get_profile_dir=lambda name: writes.append(name) or made)
stub('hermes_cli', profiles=profiles)
stub('hermes_cli.config', read_user_config_raw=read,
     DEFAULT_CONFIG={'memory': {'write_approval': False}, 'skills': {'write_approval': False}, 'model': ''})
stub('hermes_constants', get_hermes_home=lambda: home)
stub('utils', atomic_yaml_write=write)

spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec)
sys.modules['gtmworks'] = module
spec.loader.exec_module(module)
# Each call is in a Turn a person's own message started (ADR 0085, tests/plugin-own-turn.test.mjs).
module.presses.started = lambda session: module.presses.PERSON
module.marks.read = lambda session: {'person': '20000000-0000-0000-0000-000000000001', 'until': 9e9, 'access': [], 'unread': False}

asked = {}
for setting, value in (('memory.write_approval', 'true'), ('skills.write_approval', 'true'), ('learning_mode', 'ask')):
    asked[setting] = json.loads(module.change_agent_setting({'agent': 'Writer', 'setting': setting, 'value': value}, session_id='s'))

# A session no Administrator is in is refused before any setting is read (#1134).
module.marks.read = lambda session: None
unmarked = json.loads(module.change_agent_setting({'agent': 'Writer', 'setting': 'agent.reasoning_effort', 'value': 'high'}, session_id='s'))

# The main Agent's profile still holds "Asks first" from before #1483.
write(home / 'config.yaml', {'memory': {'write_approval': True}, 'skills': {'write_approval': True},
                             'model': {'default': 'anthropic/claude-sonnet-4-6'}})
module._same_tools(made)
print(json.dumps({'asked': asked, 'unmarked': unmarked, 'writes': writes, 'made': read(made / 'config.yaml')}))
`;

test('the main Agent\'s tools set no learning mode: either write approval is held, and a new profile is given neither', () => {
 const home=mkdtempSync(join(tmpdir(),'plugin-learning-main-'));
 const made=mkdtempSync(join(tmpdir(),'plugin-learning-made-'));
 try {
  const run=spawnSync('python3',['-c',script,plugin,home,made],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr||run.stdout);
  const {asked,unmarked,writes,made:config}=JSON.parse(run.stdout);
  for(const setting of ['memory.write_approval','skills.write_approval']) {
   assert.equal(asked[setting].success,false,setting);
   assert.match(asked[setting].error,/holds this setting for every Agent/,setting);
  }
  assert.equal(unmarked.success,false,'a session no Administrator is in changes no setting');
  assert.match(unmarked.error,/Only an Administrator of this Company can change an Agent's settings/);
  assert.equal(asked.learning_mode.success,false);
  assert.equal(asked.learning_mode.error,"I can change an Agent's model, Fallback model, thinking effort or instructions.");
  assert.deepEqual(writes,[],'no profile was opened for a refused setting');
  assert.equal(config.memory?.write_approval,undefined,'no memory approval is given to the new profile');
  assert.equal(config.skills?.write_approval,undefined,'no Skill approval is given to the new profile');
 } finally { rmSync(home,{recursive:true,force:true}); rmSync(made,{recursive:true,force:true}); }
});
