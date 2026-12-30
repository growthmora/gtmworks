import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

// #5481: the models of Hermes's side jobs in gtmworks's plugin. A choice its Provider refuses, the Engine's fallback doing the
// work, is kept from the Engine's own word on each attempt (side_job_refusals.py), on a real SQLite file; and an Agent the main
// Agent makes takes the Company's model for each side job (_same_tools), as the worker's path gives it (tests/side-jobs.test.mjs).
// The Engine's modules are stand-ins; the attempts are the shape of agent/auxiliary_hooks.py on the pinned Engine.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const inFolder=(script,read)=>{
 const folder=mkdtempSync(join(tmpdir(),'side-jobs-'));
 try {
  const ran=spawnSync('python3',['-c',script,plugin,folder],{encoding:'utf8'});
  assert.equal(ran.status,0,ran.stderr);
  read(JSON.parse(ran.stdout));
 } finally { rmSync(folder,{recursive:true,force:true}); }
};

test('a side job whose chosen model is refused is kept with the model that did the work, until the choice works or changes',()=>inFolder(String.raw`
import importlib, json, pathlib, sqlite3, sys, types
package = types.ModuleType('gtmworks_plugin'); package.__path__ = [sys.argv[1]]; sys.modules['gtmworks_plugin'] = package
root = pathlib.Path(sys.argv[2])
for name in ('plugins', 'plugins.plugin_storage', 'hermes_cli', 'hermes_cli.config'): sys.modules[name] = types.ModuleType(name)
sys.modules['plugins.plugin_storage'].plugin_db = lambda name: sqlite3.connect(root / 'data.db')
config = {}
sys.modules['hermes_cli.config'].load_config_readonly = lambda: config
refusals = importlib.import_module('gtmworks_plugin.side_job_refusals')
hooks = {}
refusals.register(types.SimpleNamespace(register_hook=lambda name, call: hooks.setdefault(name, call)))
def choose(job, provider, model): config.setdefault('auxiliary', {})[job] = {'provider': provider, 'model': model, 'timeout': 300}
def tried(provider, model, reason='none', job='compression', again=0):
    hooks['post_auxiliary_call'](aux_task=job, provider=provider, model=model, retry_count=again, outcome='success' if reason == 'none' else 'failed',
        error_class=reason, error=None if reason == 'none' else 'PermissionDeniedError: OAuth is not allowed', api_request_id='aux-1', new_field=1)
out = {}
tried('openai-codex', 'gpt-6.3-astra', 'auth'); tried('openai-codex', 'gpt-6.3-astra'); out['no choice'] = refusals.now()
choose('compression', 'anthropic', 'claude-opus-5.6')
tried('anthropic', 'claude-opus-5-6', 'timeout'); tried('main-agent(openai-codex)', 'gpt-6.3-astra', again=1); out['slow'] = refusals.now()
tried('anthropic', 'claude-opus-5-6', 'provider_policy_blocked'); out['nobody yet'] = refusals.now()
tried('nous', 'hermes-5', 'billing', again=1); tried('main-agent(openai-codex)', 'gpt-6.3-astra', again=2); out['refused'] = refusals.now()
tried('anthropic', 'claude-opus-5-6', 'auth'); out['refused again'] = refusals.now()
tried('openai-codex', 'gpt-5.5', job='title_generation'); out['another job'] = refusals.now()
words = json.dumps(sqlite3.connect(root / 'data.db').execute('SELECT * FROM side_job_refusals').fetchall()); out['words'] = 'OAuth' in words
choose('compression', 'openai-codex', 'gpt-5.5'); out['changed'] = refusals.now()
choose('compression', 'anthropic', 'claude-opus-5.6'); tried('anthropic', 'claude-opus-5-6'); out['works'] = refusals.now()
# A second account of the same Provider served the same model: nothing was refused in the end.
tried('anthropic', 'claude-opus-5-6', 'auth'); tried('anthropic', 'claude-opus-5-6', again=1); out['second account'] = refusals.now()
# The same model of another Provider: the chosen one still refuses it.
tried('anthropic', 'claude-opus-5-6', 'auth'); tried('openrouter', 'anthropic/claude-opus-5.6', again=1); out['another provider'] = refusals.now(); tried('anthropic', 'claude-opus-5-6')
# The Engine asks some Providers under another name, on the first attempt.
choose('vision', 'openai', 'gpt-5.5'); tried('custom', 'gpt-5.5', 'model_not_found', job='vision'); tried('anthropic', 'claude-opus-5-6', job='vision', again=1); out['renamed'] = refusals.now()
tried('custom', 'gpt-5.5', 'auth', job='vision'); tried('custom', 'gpt-5.5', job='vision', again=1); out['renamed, second account'] = refusals.now()
print(json.dumps(out))
`,out=>{
 const refused={job:'compression',provider:'anthropic',model:'claude-opus-5.6',served:'gpt-6.3-astra'};
 assert.deepEqual(out,{'no choice':[],slow:[],'nobody yet':[],refused:[refused],'refused again':[refused],'another job':[refused],words:false,changed:[],works:[],
  'second account':[],'another provider':[{...refused,served:'anthropic/claude-opus-5.6'}],'renamed, second account':[],renamed:[{job:'vision',provider:'openai',model:'gpt-5.5',served:'claude-opus-5-6'}]});
}));

test('an Agent the main Agent makes takes the Company\'s model for summing up long Conversations, and none when the Company has none',()=>inFolder(String.raw`
import importlib.util, json, pathlib, sys, types, yaml
plugin, home = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
def stub(name, **values):
    module = types.ModuleType(name); module.__dict__.update(values); sys.modules[name] = module; return module
def read(path): return (yaml.safe_load(pathlib.Path(path).read_text()) or {}) if pathlib.Path(path).exists() else {}
stub('hermes_cli', profiles=stub('hermes_cli.profiles')); stub('hermes_cli.config', read_user_config_raw=read, DEFAULT_CONFIG={'auxiliary': {'compression': {
    'provider': 'auto', 'model': '', 'base_url': '', 'api_key': '', 'timeout': 120}}})
stub('hermes_constants', get_hermes_home=lambda: home); stub('utils', atomic_yaml_write=lambda path, data, **_: pathlib.Path(path).write_text(yaml.safe_dump(data)))
spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec); sys.modules['gtmworks'] = module; spec.loader.exec_module(module)
def made(name, company):
    (home / 'config.yaml').write_text(yaml.safe_dump(company)); path = home / name; path.mkdir()
    module._same_tools(path); return read(path / 'config.yaml').get('auxiliary')
print(json.dumps([made('one', {'auxiliary': {'compression': {'provider': 'anthropic', 'model': 'claude-opus-5-6', 'api_key': 'sk-test-only', 'timeout': 300}}}),
                  made('two', {'auxiliary': {'compression': {'timeout': 300}}}), made('three', {})]))
`,held=>assert.deepEqual(held,[{compression:{provider:'anthropic',model:'claude-opus-5-6'}},null,null])));
