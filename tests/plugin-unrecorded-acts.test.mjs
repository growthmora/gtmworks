import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

// #1447: a team tool changes the Engine first and then writes its act, the record gtmworks writes the Activity log line
// from (acts.py). When that write fails the change stands, and the tool's answer says so, so the main Agent tells the
// Administrator the change is made and its Activity log line is missing (ADR 0043). A change that itself failed records
// no act and says nothing about the log. The plugin's Python runs on real profile folders with stand-ins for the
// Engine's own modules, and an act store that refuses every write.
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const plugin=join(root,'lib/engine/gtmworks-plugin');
const script=String.raw`
import importlib.util, json, os, pathlib, sqlite3, sys, types
import yaml

plugin = pathlib.Path(sys.argv[1])
base = pathlib.Path(sys.argv[2])
main = base / ('co-' + 'c' * 32)
writer = base / ('ag-' + 'a' * 32)
seo = base / ('ag-' + 'b' * 32)
for home in (main, writer, seo):
    home.mkdir()
    (home / 'config.yaml').write_text('{}', encoding='utf-8')
(main / 'config.yaml').write_text(yaml.safe_dump({'mcp_servers': {
    'klaviyo': {'url': 'https://mcp.klaviyo.com/mcp', 'headers': {'Authorization': 'Bearer \${MCP_KLAVIYO_API_KEY}'}, 'enabled': True}}}), encoding='utf-8')
(main / '.env').write_text('MCP_KLAVIYO_API_KEY=klaviyo-secret-value\n', encoding='utf-8')

def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
    return module

class Profile:
    def __init__(self, home, display):
        self.name = home.name
        self.display_name = display

held = {main.name: Profile(main, 'Lead'), writer.name: Profile(writer, 'Writer'), seo.name: Profile(seo, 'SEO')}
engine = {'delete_fails': False}
deleted = []
def delete_profile(name, yes=False):
    if engine['delete_fails']:
        raise PermissionError('the Engine refused')
    held.pop(name, None)
    deleted.append(name)
def create_profile(name, soul=None, description=None):
    (base / name).mkdir()
    (base / name / 'config.yaml').write_text('{}', encoding='utf-8')
    return base / name
def set_display(name, shown):
    held[name] = types.SimpleNamespace(name=name, display_name=shown)
profiles = stub('hermes_cli.profiles', list_profiles=lambda: list(held.values()), get_profile_dir=lambda name: base / name,
                delete_profile=delete_profile, create_profile=create_profile, seed_profile_skills=lambda path, quiet=True, problems=None: {},
                set_profile_display_name=set_display)
stub('hermes_cli', profiles=profiles)
stub('hermes_cli.config', read_user_config_raw=lambda path: yaml.safe_load(pathlib.Path(path).read_text(encoding='utf-8')) if pathlib.Path(path).exists() else {})
stub('hermes_constants', get_hermes_home=lambda: main)
stub('utils', atomic_yaml_write=lambda path, data, sort_keys=False: pathlib.Path(path).write_text(yaml.safe_dump(data, sort_keys=sort_keys), encoding='utf-8'),
     atomic_write_text=lambda path, content, preserve_mode=True, create_mode=0o644: pathlib.Path(path).write_text(content, encoding='utf-8'))
storage = stub('plugins.plugin_storage', plugin_db=lambda name: sqlite3.connect(str(base / 'data.db')))
stub('plugins', plugin_storage=storage)

spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec)
sys.modules['gtmworks'] = module
spec.loader.exec_module(module)
module.servers.ask_in = lambda home, names: None
module._same_tools = lambda path, effort=None: None
module._shared_skills = lambda path: None
module.marks.read = lambda session: {'person': '20000000-0000-0000-0000-000000000001', 'until': 9e9, 'tools': ['make'], 'marked': 1.0}

recorded = []
store = {'broken': True}
def add(tool, session, person, profile, name, setting, **values):
    if store['broken']:
        raise sqlite3.OperationalError('database is locked')
    recorded.append([tool, profile, setting])
    return 'act'
module.acts.add = add
call = lambda tool, args: json.loads(tool(args, session_id='s'))
out = {}

# The act store refuses every write: each change is made, and each answer says its log line is missing.
out['setting'] = call(module.change_agent_setting, {'agent': 'Writer', 'setting': 'agent.reasoning_effort', 'value': 'high'})
out['setting_kept'] = yaml.safe_load((writer / 'config.yaml').read_text())['agent']['reasoning_effort']
out['give'] = call(module.give_apps, {'agent': 'Writer', 'app': 'klaviyo'})
out['give_kept'] = 'klaviyo' in yaml.safe_load((writer / 'config.yaml').read_text()).get('mcp_servers', {})
out['make'] = call(module.make_agent, {'name': 'Researcher', 'speciality': 'Researches.', 'instructions': ''})
module._removal_turn(session_id='s', turn_id='s:1')
out['remove_asked'] = call(module.remove_agent, {'agent': 'SEO'})
module.marks.read = lambda session: {'person': '20000000-0000-0000-0000-000000000001', 'until': 9e9, 'tools': ['make'], 'marked': 9e9}
module._removal_turn(session_id='s', turn_id='s:2')
out['remove'] = call(module.remove_agent, {'agent': 'SEO'})
out['remove_gone'] = seo.name not in held

# The store works again, but each change fails or changes nothing: no act, and nothing said about the log.
store['broken'] = False
out['setting_same'] = call(module.change_agent_setting, {'agent': 'Writer', 'setting': 'agent.reasoning_effort', 'value': 'high'})
module._save_config = lambda path, config: (_ for _ in ()).throw(OSError('disk full'))
out['setting_failed'] = call(module.change_agent_setting, {'agent': 'Writer', 'setting': 'agent.reasoning_effort', 'value': 'low'})
module.apps.give = lambda home, path, names: (_ for _ in ()).throw(OSError('disk full'))
out['give_failed'] = call(module.give_apps, {'agent': 'Writer', 'app': 'klaviyo'})
engine['delete_fails'] = True
module._removal_turn(session_id='s', turn_id='s:3')
out['remove_writer_asked'] = call(module.remove_agent, {'agent': 'Writer'})
module.marks.read = lambda session: {'person': '20000000-0000-0000-0000-000000000001', 'until': 9e9, 'tools': ['make'], 'marked': 9e9 + 1}
module._removal_turn(session_id='s', turn_id='s:4')
out['remove_failed'] = call(module.remove_agent, {'agent': 'Writer'})
# The Engine makes the profile and cannot seed its built-in Skills (#5072): it answers None and raises nothing.
engine['delete_fails'] = False
def unseeded(path, quiet=True, problems=None):
    problems.append('Skill seeding timed out (60s)')
profiles.seed_profile_skills = unseeded
before = set(held)
out['make_unseeded'] = call(module.make_agent, {'name': 'Planner', 'speciality': 'Plans.', 'instructions': ''})
out['make_unseeded_removed'] = deleted[-1].startswith('ag-') and deleted[-1] not in before and not [name for name in held if name not in before]
out['recorded'] = recorded
print(json.dumps(out))
`;

const run=()=>{
 const folder=mkdtempSync(join(tmpdir(),'plugin-unrecorded-'));
 try {
  const ran=spawnSync('python3',['-c',script,plugin,folder],{encoding:'utf8'});
  assert.equal(ran.status,0,ran.stderr||ran.stdout);
  return JSON.parse(ran.stdout);
 } finally { rmSync(folder,{recursive:true,force:true}); }
};
const unlogged=/could not record who asked for it/;

test('each team tool whose act could not be written still says the change is made, and says its Activity log line is missing', () => {
 const out=run();
 // The settings tool: the thinking effort is changed and the answer names the missing line.
 assert.deepEqual([out.setting.success,out.setting.changed,out.setting.new,out.setting_kept],[true,true,'high','high']);
 assert.match(out.setting.activity_log_error,unlogged);
 assert.match(out.setting.activity_log_error,/The setting is changed/);
 // The give tool: the App is given, and that Agent's entry says its line is missing.
 assert.equal(out.give.success,true,JSON.stringify(out.give));
 assert.equal(out.give_kept,true);
 assert.deepEqual(out.give.given[0].apps,[{app:'klaviyo',state:'working'}]);
 assert.match(out.give.given[0].activity_log_error,unlogged);
 assert.match(out.give.given[0].activity_log_error,/^klaviyo is given to Writer, but/);
 // The make tool: the Agent is made with the main Agent's App. Its make act names who asked for it (#1353): unwritten,
 // gtmworks adds the Agent naming no one, so the answer says that, and the App's missing line after it.
 assert.equal(out.make.success,true,JSON.stringify(out.make));
 assert.deepEqual(out.make.apps,[{app:'klaviyo',state:'working'}]);
 assert.match(out.make.activity_log_error,unlogged);
 assert.match(out.make.activity_log_error,/^Researcher is made, but .* shows it added by gtmworks, not by them\./);
 assert.match(out.make.activity_log_error,/ klaviyo is given to Researcher, but/);
 // The removal tool: asked first, then removed; the answer says its line, and gtmworks's removal of the row, are missing.
 assert.equal(out.remove_asked.removed,false);
 assert.equal(out.remove_asked.activity_log_error,undefined,'asking removes nothing, so says nothing about the log');
 assert.deepEqual([out.remove.success,out.remove.removed,out.remove_gone],[true,true,true]);
 assert.match(out.remove.activity_log_error,unlogged);
 assert.match(out.remove.activity_log_error,/chooses Remove agent on it/);
});

test('a change that failed, or changed nothing, records no act and says nothing about the Activity log', () => {
 const out=run();
 assert.deepEqual([out.setting_same.success,out.setting_same.changed],[true,false]);
 assert.equal(out.setting_same.activity_log_error,undefined);
 assert.equal(out.setting_failed.success,false);
 assert.equal(out.setting_failed.activity_log_error,undefined);
 assert.equal(out.give_failed.success,true,'one Agent the Engine could not give to is said for that Agent');
 assert.match(out.give_failed.given[0].error,/The Engine could not give the Apps/);
 assert.equal(out.give_failed.given[0].activity_log_error,undefined);
 assert.equal(out.remove_writer_asked.removed,false);
 assert.equal(out.remove_failed.success,false);
 assert.match(out.remove_failed.error,/The Engine could not remove the Agent/);
 assert.equal(out.remove_failed.activity_log_error,undefined);
 // An Agent whose built-in Skills could not be copied would fail every review of its work (#5072): it is not made at all.
 assert.equal(out.make_unseeded.success,false,JSON.stringify(out.make_unseeded));
 assert.match(out.make_unseeded.error,/its built-in Skills could not be copied/);
 assert.equal(out.make_unseeded_removed,true,'the part-made profile is removed');
 assert.deepEqual(out.recorded,[],'no act is written for a change that was not made');
});

// #1514 review: an act committed before its connection's close raised is kept, so it is not said missing.
test('an act kept before the store\'s close failed is answered as written', () => {
 const ran=spawnSync('python3',['-c',String.raw`
import importlib.util, pathlib, sqlite3, sys, tempfile, types
plugin = pathlib.Path(sys.argv[1])
store = pathlib.Path(tempfile.mkdtemp()) / 'data.db'
class Closing:
    def __init__(self):
        self.db = sqlite3.connect(str(store))
    def __getattr__(self, name):
        return getattr(self.db, name)
    def __enter__(self):
        return self.db.__enter__()
    def __exit__(self, *exc):
        return self.db.__exit__(*exc)
    def close(self):
        self.db.close()
        raise sqlite3.OperationalError('disk I/O error')
storage = types.ModuleType('plugins.plugin_storage')
storage.plugin_db = lambda name: Closing()
sys.modules['plugins'] = types.ModuleType('plugins')
sys.modules['plugins.plugin_storage'] = storage
package = types.ModuleType('gtmworks_plugin'); package.__path__ = [str(plugin)]; sys.modules['gtmworks_plugin'] = package
acts = importlib.import_module('gtmworks_plugin.acts')
acts.add('gtmworks_remove_agent', 's', 'p', 'ag-' + 'a' * 32, 'Writer', 'removed')
print(sqlite3.connect(str(store)).execute('SELECT count(*) FROM agent_acts').fetchone()[0])
`,plugin],{encoding:'utf8'});
 assert.equal(ran.status,0,ran.stderr||ran.stdout);
 assert.equal(ran.stdout.trim(),'1');
});
