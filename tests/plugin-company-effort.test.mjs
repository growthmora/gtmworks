import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

// #3986: the plugin's make tool writes the Company's default thinking level, carried in the Owner mark, into the new
// Agent's own profile instead of leaving it to the Engine's fallback or copying the main Agent's override.
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const plugin=join(root,'lib/engine/gtmworks-plugin');
const script=String.raw`
import importlib.util, json, pathlib, sqlite3, sys, types, yaml
plugin, home, made, dbpath = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]), pathlib.Path(sys.argv[3]), sys.argv[4]
def stub(name, **values):
    module = types.ModuleType(name)
    module.__dict__.update(values)
    sys.modules[name] = module
    return module
def read(path):
    path = pathlib.Path(path)
    return yaml.safe_load(path.read_text()) or {} if path.exists() else {}
def write(path, data, **_):
    pathlib.Path(path).write_text(yaml.safe_dump(data))
stub('hermes_cli', profiles=stub('hermes_cli.profiles'))
stub('hermes_cli.config', read_user_config_raw=read, DEFAULT_CONFIG={'agent': {'reasoning_effort': '', 'disabled_toolsets': []}})
stub('hermes_constants', get_hermes_home=lambda: home)
stub('utils', atomic_yaml_write=write)
stub('plugins')
stub('plugins.plugin_storage', plugin_db=lambda name: sqlite3.connect(dbpath))
spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec)
sys.modules['gtmworks'] = module
spec.loader.exec_module(module)
write(home / 'config.yaml', {'agent': {'reasoning_effort': 'low', 'disabled_toolsets': ['web']}})
module._same_tools(made, 'high')
config = read(made / 'config.yaml')
module.marks.mark('s-high', 'person', effort='high')
module.marks.mark('s-bad', 'person', effort='max')
print(json.dumps({'config': config, 'high': module.marks.held('s-high'), 'bad': module.marks.held('s-bad')}))
`;
test('the plugin writes the mark\'s Company default thinking level into a new profile, never the main Agent\'s own', () => {
 const dir=mkdtempSync(join(tmpdir(),'plugin-effort-'));
 const home=join(dir,'main'); const made=join(dir,'made');
 try {
  // The plugin's _same_tools reads a home config and writes the new profile's config.
  mkdirSync(home); mkdirSync(made);
  const run=spawnSync('python3',['-c',script,plugin,home,made,join(dir,'marks.db')],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr||run.stdout);
  const {config,high,bad}=JSON.parse(run.stdout);
  assert.equal(config.agent.reasoning_effort,'high');
  assert.deepEqual(config.agent.disabled_toolsets,['web']);
  assert.equal(config.terminal.cwd,`/work/${made.split('/').pop()}`);
  // Its voice reads Arabic, as a profile the worker makes has (#4758).
  assert.deepEqual(config.tts,{edge:{voice:'en-US-AvaMultilingualNeural'}});
  assert.equal(high.effort,'high');
  assert.equal(bad.effort,null);
 } finally { rmSync(dir,{recursive:true,force:true}); }
});
