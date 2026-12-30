import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

// #3912: the plugin's make tool makes a new Agent's profile inside the Engine, and its first config comes from the main
// Agent's profile through _same_tools. The Company's auto-archive keys (sessions.auto_archive,
// sessions.auto_archive_days and sessions.min_interval_hours) go with it, so an Agent made after the Company save
// starts with the same choice; the main Agent's other sessions keys are not copied.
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
def read(path):
    path = pathlib.Path(path)
    return yaml.safe_load(path.read_text()) or {} if path.exists() else {}
def write(path, data, **_):
    pathlib.Path(path).write_text(yaml.safe_dump(data))
stub('hermes_cli', profiles=stub('hermes_cli.profiles'))
stub('hermes_cli.config', read_user_config_raw=read, DEFAULT_CONFIG={'sessions': {
    'auto_prune': False, 'retention_days': 90, 'auto_archive': False, 'auto_archive_days': 3, 'min_interval_hours': 24}})
stub('hermes_constants', get_hermes_home=lambda: home)
stub('utils', atomic_yaml_write=write)
spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec)
sys.modules['gtmworks'] = module
spec.loader.exec_module(module)
write(home / 'config.yaml', {'sessions': {'auto_archive': True, 'auto_archive_days': 0.5, 'min_interval_hours': 1, 'retention_days': 30}})
module._same_tools(made)
print(json.dumps(read(made / 'config.yaml')))
`;
test('the plugin make path copies the Company auto-archive keys into a new Agent profile, and not its other sessions keys', () => {
 const home=mkdtempSync(join(tmpdir(),'plugin-archive-main-'));
 const made=mkdtempSync(join(tmpdir(),'plugin-archive-made-'));
 try {
  const run=spawnSync('python3',['-c',script,plugin,home,made],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr||run.stdout);
  const config=JSON.parse(run.stdout);
  assert.deepEqual(config.sessions,{auto_archive:true,auto_archive_days:0.5,min_interval_hours:1});
  assert.equal(config.sessions.retention_days,undefined);
 } finally { rmSync(home,{recursive:true,force:true}); rmSync(made,{recursive:true,force:true}); }
});
