import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { fakeHermes } from './fake-hermes.mjs';
import { provideAgent } from '../lib/engine/agents.mjs';

// #2391: an Agent's profile made on the worker path, outside Lead's make tool, carried no Engine name to show, so the
// plugin's team tools (lib/engine/gtmworks-plugin) skipped it and Lead told the Administrator the Agent did not exist.
// The profile now takes the name the person gave in the same make, which is the one gtmworks_read_team lists and
// gtmworks_give_apps finds by.
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const plugin=join(root,'lib/engine/gtmworks-plugin');
const own=`ag-${'a'.repeat(32)}`;
const named='المحتوى';
const connection=fake=>({address:fake.address,managementAddress:fake.managementAddress,profile:'default',key:'test-only-key'});

test('an Agent made on the worker path carries its name, so the team tools list it and give it an App',async()=>{
 const fake=await fakeHermes();
 try {
  fake.settings.bundledPlugin=true;
  fake.settings.seedModel={provider:'openai-codex',model:'gpt-5.5'};
  fake.settings.defaultCredentials['openai-codex']='root-codex-token';
  assert.deepEqual(await provideAgent(connection(fake),{name:own,instructions:'Write the weekly post.',displayName:named}),{state:'provided'});
  assert.equal(fake.settings.profiles.get(own).display_name,named,'the name the person gave is on the Engine profile');
  assert.deepEqual(fake.settings.agentRenames,[{profile:own,name:named}],'written through the plugin route the Settings rename uses');
  // The plugin's own tools, on the name that write left: the read lists the Agent and the give finds it by that name.
  const team=spawnSync('python3',['-c',script,plugin,own,named],{encoding:'utf8'});
  assert.equal(team.status,0,team.stderr||team.stdout);
  const said=JSON.parse(team.stdout);
  assert.deepEqual(said.team.filter(one=>one.profile===own).map(one=>one.name),[named],'the read lists the Agent under the name it now has');
  assert.equal(said.given.success,true,JSON.stringify(said.given));
  assert.deepEqual(said.given.given,[{agent:named,profile:own,apps:[{app:'klaviyo',state:'working'}]}]);
  assert.equal(said.target_held,true,'the App reached the Agent\'s profile');
 } finally { await fake.close(); }
});

test('a make that stops before it finishes names nothing, and a refused name fails the make the next one finishes',async()=>{
 const fake=await fakeHermes();
 try {
  fake.settings.bundledPlugin=true;
  fake.settings.seedModel={provider:'openai-codex',model:'gpt-5.5'};
  fake.settings.defaultCredentials['openai-codex']='root-codex-token';
  // A profile whose settings did not finish is never named: the team tools cannot list a half-made Agent.
  fake.settings.failStep='config';
  assert.deepEqual(await provideAgent(connection(fake),{name:own,instructions:'Write the weekly post.',displayName:named}),{state:'failed'});
  assert.equal(fake.settings.profiles.get(own).display_name??null,null,'a half-made profile has no name');
  // The profile is made now; a name write the Engine refuses fails the make rather than reporting it provided.
  fake.settings.failStep='';
  fake.settings.agentRenameFail=true;
  assert.deepEqual(await provideAgent(connection(fake),{name:own,instructions:'Write the weekly post.',displayName:named}),{state:'failed'});
  assert.equal(fake.settings.profiles.get(own).display_name??null,null,'a refused name leaves the Agent unnamed');
  // The next make finishes it through the profile already there.
  fake.settings.agentRenameFail=false;
  assert.deepEqual(await provideAgent(connection(fake),{name:own,instructions:'Write the weekly post.',displayName:named}),{state:'provided'});
  assert.equal(fake.settings.profiles.get(own).display_name,named,'the next make writes the name');
 } finally { await fake.close(); }
});

const script=String.raw`
import importlib.util, json, os, pathlib, sys, tempfile, types
from contextlib import contextmanager
import yaml

plugin = pathlib.Path(sys.argv[1])
own, display = sys.argv[2], sys.argv[3]
base = pathlib.Path(tempfile.mkdtemp())
main = base / ('co-' + 'c' * 32)
target = base / own
for home in (main, target):
    home.mkdir()
    (home / 'config.yaml').write_text('{}', encoding='utf-8')
(main / 'config.yaml').write_text(yaml.safe_dump({'mcp_servers': {'klaviyo': {
    'url': 'https://mcp.klaviyo.com/mcp', 'headers': {'Authorization': 'Bearer \${MCP_KLAVIYO_API_KEY}'}, 'enabled': True}}}, sort_keys=False), encoding='utf-8')
(main / '.env').write_text('API_SERVER_KEY=run-key\nMCP_KLAVIYO_API_KEY=secret\n', encoding='utf-8')

class Profile:
    def __init__(self, name, shown, description=''):
        self.name = name
        self.display_name = shown
        self.description = description

def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
    return module

profiles = stub('hermes_cli.profiles',
                list_profiles=lambda: [Profile(main.name, 'Lead', 'Runs the team.'), Profile(own, display, 'Writes the weekly post.')],
                get_profile_dir=lambda name: base / name)
stub('hermes_cli', profiles=profiles)
stub('hermes_cli.config', read_user_config_raw=lambda path: yaml.safe_load(pathlib.Path(path).read_text()) or {})
stub('hermes_constants', get_hermes_home=lambda: main)
class Store:
    def _peek_jobs_unlocked(self):
        return []
    def _normalize_job_record(self, entry):
        return entry
@contextmanager
def _cron_store_scope(folder):
    yield Store()
stub('hermes_cli.web_server_cron', _cron_profile_home=lambda profile: (profile, base / profile), _cron_store_scope=_cron_store_scope)
def atomic_write_text(path, content, preserve_mode=True, create_mode=0o644):
    pathlib.Path(path).write_text(content, encoding='utf-8')
    os.chmod(path, create_mode)
stub('utils', atomic_yaml_write=lambda path, data, sort_keys=False: pathlib.Path(path).write_text(yaml.safe_dump(data, sort_keys=sort_keys), encoding='utf-8'),
     atomic_write_text=atomic_write_text)

spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec)
sys.modules['gtmworks'] = module
spec.loader.exec_module(module)
module.marks.read = lambda session: {'person': 'owner-1', 'until': 9e9, 'tools': ['make']}
module.acts.add = lambda *args, **values: None
module.servers.ask_in = lambda home, names: None
team = json.loads(module.read_team({}, session_id='s'))['agents']
given = json.loads(module.give_apps({'agent': display, 'app': 'all'}, session_id='s'))
held = yaml.safe_load((target / 'config.yaml').read_text()) or {}
print(json.dumps({'team': team, 'given': given, 'target_held': 'klaviyo' in (held.get('mcp_servers') or {})}))
`;
