import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// #1135 (spec #1124): the main Agent gives the Apps it has to another Agent, and a new Agent starts with them, by the
// plugin's own code inside the Engine. What the other Agent's profile holds afterwards is asserted, as the probe measured
// it (docs/engine-probes/copied-app.md): an App signed in with a header key or a command server's keys is copied with its
// keys and works; one with a browser sign-in is given as its entry only, never its token, and waits for that Agent's own
// sign-in. The plugin's Python runs on real profile folders, with stand-ins for the Engine's own modules, so no Engine is
// needed; the install proof gives the Apps on the pinned Engine.
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const plugin=join(root,'lib/engine/gtmworks-plugin');
const script=String.raw`
import importlib.util, json, os, pathlib, sys, tempfile, types
import yaml

plugin = pathlib.Path(sys.argv[1])
base = pathlib.Path(tempfile.mkdtemp())
main = base / ('co-' + 'c' * 32)
analyst = base / ('ag-' + 'a' * 32)
writer = base / ('ag-' + 'b' * 32)
for home in (main, analyst, writer):
    home.mkdir()

def write(home, config, env=''):
    (home / 'config.yaml').write_text(yaml.safe_dump(config, sort_keys=False), encoding='utf-8')
    if env:
        (home / '.env').write_text(env, encoding='utf-8')

ssh = {'command': 'ssh', 'args': ['-p', '2222', '--', 'pn@sandbox',
       f"builtin cd -- /work/{main.name} || exit 126; exec python3 -c 'x' ODOO_KEY GTMW_KEY_ODOO__0a1b2c3d__ODOO_KEY -- 'odoo-mcp'"],
       'env': {'GTMW_KEY_ODOO__0a1b2c3d__ODOO_KEY': '\${GTMW_KEY_ODOO__0a1b2c3d__ODOO_KEY}'}}
write(main, {'model': 'x', 'mcp_servers': {
    'meta-ads': {'url': 'https://mcp.facebook.com/ads', 'auth': 'oauth', 'oauth': {'redirect_uri': 'https://gtm.example/api/apps/callback/meta-ads'}, 'enabled': True},
    'klaviyo': {'url': 'https://mcp.klaviyo.com/mcp', 'headers': {'Authorization': 'Bearer \${MCP_KLAVIYO_API_KEY}'}, 'enabled': True},
    'odoo': ssh,
    'switched-off': {'url': 'https://off.example/mcp', 'enabled': False},
}}, 'API_SERVER_KEY=run-key\nMCP_KLAVIYO_API_KEY=klaviyo-secret-value\nGTMW_KEY_ODOO__0a1b2c3d__ODOO_KEY=b2Rvby1zZWNyZXQ=\nOTHER=not-named\n')
(main / 'mcp-tokens').mkdir()
(main / 'mcp-tokens' / 'meta-ads.json').write_text('{"refresh_token": "meta-refresh-secret"}', encoding='utf-8')
write(analyst, {'model': 'y'}, 'API_SERVER_KEY=run-key\n')
# The Writer has Klaviyo on with its own key already: it is left as it is.
write(writer, {'mcp_servers': {'klaviyo': {'url': 'https://mcp.klaviyo.com/mcp', 'headers': {'Authorization': 'Bearer \${MCP_KLAVIYO_API_KEY}'}}}},
      'MCP_KLAVIYO_API_KEY=writer-own-key\n')

class Profile:
    def __init__(self, home, display):
        self.name = home.name
        self.display_name = display

def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
    return module

listed = [Profile(main, 'Lead'), Profile(analyst, 'Analyst'), Profile(writer, 'Writer')]
profiles = stub('hermes_cli.profiles', list_profiles=lambda: list(listed), get_profile_dir=lambda name: base / name)
stub('hermes_cli', profiles=profiles)
stub('hermes_cli.config', read_user_config_raw=lambda path: yaml.safe_load(pathlib.Path(path).read_text(encoding='utf-8')) if pathlib.Path(path).exists() else {})
stub('hermes_constants', get_hermes_home=lambda: main)
def atomic_write_text(path, content, preserve_mode=True, create_mode=0o644):
    pathlib.Path(path).write_text(content, encoding='utf-8')
    os.chmod(path, create_mode)
stub('utils', atomic_yaml_write=lambda path, data, sort_keys=False: pathlib.Path(path).write_text(yaml.safe_dump(data, sort_keys=sort_keys), encoding='utf-8'),
     atomic_write_text=atomic_write_text)

spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec)
sys.modules['gtmworks'] = module
spec.loader.exec_module(module)
recorded = []
connects = []
fail_ask = len(sys.argv) > 2 and sys.argv[2] == 'fail'
def ask_in(home, names):
    if fail_ask:
        raise RuntimeError('the reload request was not taken')
    connects.append([pathlib.Path(str(home)).name, list(names)])
module.servers.ask_in = ask_in
module.acts.add = lambda tool, session, person, profile, name, setting, **values: recorded.append([tool, session, person, profile, name, setting, values.get('new'), values.get('old')])

# Each call is in a Turn a person's own message started (ADR 0085, tests/plugin-own-turn.test.mjs).
module.presses.started = lambda session: module.presses.PERSON
module.marks.read = lambda session: None
unmarked = json.loads(module.give_apps({'agent': 'Analyst', 'app': 'all'}, session_id='s'))
untouched = yaml.safe_load((analyst / 'config.yaml').read_text())

module.marks.read = lambda session: {'person': 'owner-1', 'until': 9e9}
unknown = json.loads(module.give_apps({'agent': 'Analyst', 'app': 'Google Analytics'}, session_id='s'))
to_main = json.loads(module.give_apps({'agent': 'Lead', 'app': 'all'}, session_id='s'))
one = json.loads(module.give_apps({'agent': 'Analyst', 'app': 'Meta Ads'}, session_id='s'))
every = json.loads(module.give_apps({'agent': 'all', 'app': 'all'}, session_id='s'))

def create_profile(name, soul=None, description=None):
    (base / name).mkdir()
    (base / name / 'config.yaml').write_text('{}', encoding='utf-8')
    return base / name
profiles.create_profile = create_profile
profiles.seed_profile_skills = lambda path, quiet=True, problems=None: {}
profiles.set_profile_display_name = lambda name, shown: None
module._same_tools = lambda path, effort=None: None
module._shared_skills = lambda path: None
recorded_before_make = len(recorded)
made = json.loads(module.make_agent({'name': 'Researcher', 'speciality': 'Researches.', 'instructions': ''}, session_id='s'))
made_home = base / made['profile']
made_acts = recorded[recorded_before_make:]

def held(home):
    return {'config': yaml.safe_load((home / 'config.yaml').read_text()), 'env': (home / '.env').read_text(),
            'env_mode': oct((home / '.env').stat().st_mode & 0o777), 'tokens': sorted(p.name for p in (home / 'mcp-tokens').glob('*')) if (home / 'mcp-tokens').exists() else []}
moved_default = module.apps._moved({'command': 'ssh', 'args': ['-p', '2222', "builtin cd -- /work/default || exit 126; exec 'odoo-mcp'"]}, analyst.name)['args'][-1]
print(json.dumps({'moved_default': moved_default, 'unmarked': unmarked, 'untouched': untouched, 'unknown': unknown, 'to_main': to_main, 'one': one,
                  'every': every, 'made': made, 'made_home': held(made_home), 'made_acts': made_acts, 'analyst': held(analyst), 'writer': held(writer), 'recorded': recorded, 'connects': connects,
                  'main_profile': main.name, 'analyst_profile': analyst.name, 'writer_profile': writer.name}))
`;

const run=(fail=false)=>{
 const ran=spawnSync('python3',['-c',script,plugin,...(fail?['fail']:[])],{encoding:'utf8'});
 assert.equal(ran.status,0,ran.stderr||ran.stdout);
 return JSON.parse(ran.stdout);
};

test('outside an Administrator\'s marked session the give tool refuses and copies nothing', () => {
 const {unmarked,untouched}=run();
 assert.equal(unmarked.success,false);
 assert.match(unmarked.error,/Only an Administrator of this Company can give an Agent an App/);
 assert.deepEqual(untouched,{model:'y'});
});

test('an App the main Agent lacks and the main Agent itself are refused with a reason the Agent can say', () => {
 const {unknown,to_main}=run();
 assert.equal(unknown.success,false);
 assert.match(unknown.error,/You have no App called Google Analytics\. Your Apps are: meta-ads, klaviyo, odoo\./);
 assert.equal(to_main.success,false);
 // What it lacks is connected in this chat, never on another screen.
 assert.match(to_main.error,/main Agent's own Apps are connected, not given: put the App's box in this chat with manage_connections/);
});

test('a key App and a command server are given with their keys and work; a browser sign-in waits for the Agent\'s own', () => {
 const {one,every,analyst,writer,recorded,connects,analyst_profile,writer_profile}=run();
 // One App by its name as people say it.
 assert.equal(one.success,true,JSON.stringify(one));
 assert.deepEqual(one.given,[{agent:'Analyst',profile:analyst_profile,apps:[{app:'meta-ads',state:'sign_in'}]}]);
 // Then every App to every Agent: the Analyst already has Meta Ads, waiting, so it is left; the Writer keeps its own Klaviyo.
 assert.equal(every.success,true,JSON.stringify(every));
 assert.deepEqual(every.given.map(agent=>[agent.agent,agent.apps.map(app=>`${app.app}:${app.state}`)]),[
  ['Analyst',['meta-ads:had','klaviyo:working','odoo:working']],
  ['Writer',['meta-ads:sign_in','klaviyo:had','odoo:working']],
 ]);
 assert.match(every.note,/signs in to it for that Agent/);
 const servers=analyst.config.mcp_servers;
 assert.deepEqual(Object.keys(servers).sort(),['klaviyo','meta-ads','odoo'],'an App switched off on the main Agent is not given');
 assert.equal(analyst.config.model,'y','the rest of the profile is kept');
 assert.deepEqual(servers['meta-ads'],{url:'https://mcp.facebook.com/ads',auth:'oauth',oauth:{redirect_uri:'https://gtm.example/api/apps/callback/meta-ads'},enabled:true});
 assert.deepEqual(analyst.tokens,[],'a browser sign-in\'s token is never copied');
 assert.match(servers.odoo.args.at(-1),new RegExp(`^builtin cd -- /work/${analyst_profile} \\|\\| exit 126; `),'the command server starts in the Analyst\'s own folder');
 assert.ok(analyst.env.includes('MCP_KLAVIYO_API_KEY=klaviyo-secret-value'),'the header key is copied');
 assert.ok(analyst.env.includes('GTMW_KEY_ODOO__0a1b2c3d__ODOO_KEY=b2Rvby1zZWNyZXQ='),'the command server\'s key is copied');
 assert.ok(analyst.env.includes('API_SERVER_KEY=run-key'),'the profile\'s own lines are kept');
 assert.ok(!analyst.env.includes('OTHER='),'a key no given App names is not copied');
 assert.equal(analyst.env_mode,'0o600');
 assert.ok(writer.env.includes('MCP_KLAVIYO_API_KEY=writer-own-key')&&!writer.env.includes('klaviyo-secret-value'),'an App the Agent has is left with its own key');
 // One act per App given, none for one the Agent had, each naming the Administrator.
 assert.deepEqual(recorded.slice(0,5).map(row=>[row[3],row[5],row[6]]),[
  [analyst_profile,'meta-ads','sign_in'],[analyst_profile,'klaviyo','working'],[analyst_profile,'odoo','working'],
  [writer_profile,'meta-ads','sign_in'],[writer_profile,'odoo','working'],
 ]);
 assert.ok(recorded.every(row=>['gtmworks_give_apps','gtmworks_make_agent'].includes(row[0])&&row[1]==='s'&&row[2]==='owner-1'));
 // Each Agent's Apps are asked into its next turn's reload, the ones it already had too so a second give retries a
 // request that failed, and its next Run has them, an open Conversation included (servers.py).
 assert.deepEqual(connects.slice(0,2),[[analyst_profile,['meta-ads','klaviyo','odoo']],[writer_profile,['klaviyo','odoo']]]);
 // No key and no token is in any answer.
 const said=JSON.stringify([one,every]);
 for(const secret of ['klaviyo-secret-value','b2Rvby1zZWNyZXQ=','meta-refresh-secret','run-key']) assert.ok(!said.includes(secret),`the answer holds no ${secret}`);
});

test('an Agent the main Agent makes starts with its Apps, and the make tool\'s answer names them', () => {
 const {made,made_home,made_acts}=run();
 assert.equal(made.success,true,JSON.stringify(made));
 assert.deepEqual(made.apps,[{app:'meta-ads',state:'sign_in'},{app:'klaviyo',state:'working'},{app:'odoo',state:'working'}]);
 assert.match(made.note,/on its next turn/);
 // Who sees the new Agent, and where an Administrator chooses (#1548): the plugin states gtmworks's rule, it reads no row.
 assert.equal(made.seen,'Only the Company\'s Administrators see Researcher until someone chooses who else does: tell the person so, and that they choose under "Who sees it" on the card under your reply here, or in Settings › Members.');
 assert.deepEqual(Object.keys(made_home.config.mcp_servers),['meta-ads','klaviyo','odoo']);
 assert.match(made_home.config.mcp_servers.odoo.args.at(-1),new RegExp(`^builtin cd -- /work/${made.profile} `));
 assert.ok(made_home.env.includes('MCP_KLAVIYO_API_KEY=klaviyo-secret-value'));
 assert.deepEqual(made_home.tokens,[]);
 // The make tool's own act comes first, naming the Administrator whose ask it was (#1353), then one per App given.
 assert.deepEqual(made_acts.map(row=>[row[0],row[3],row[4],row[5],row[6]]),[
  ['gtmworks_make_agent',made.profile,'Researcher','made',null],['gtmworks_give_apps',made.profile,'Researcher','meta-ads','sign_in'],['gtmworks_give_apps',made.profile,'Researcher','klaviyo','working'],
  ['gtmworks_give_apps',made.profile,'Researcher','odoo','working']]);
 // #2593: an App given as the make tool made the Agent says so, so the Activity log names the main Agent; a give asked
 // for by name says nothing of the kind.
 assert.deepEqual(made_acts.slice(1).map(row=>row[7]),['made','made','made']);
 assert.ok(run().recorded.slice(0,5).every(row=>row[7]==null),'a give asked for by name is not marked made');
 assert.ok(made_acts.every(row=>row[1]==='s'&&row[2]==='owner-1'),'each in the session, naming the Administrator');
 assert.ok(!JSON.stringify(made).includes('klaviyo-secret-value'));
});

test('a command server of a main Agent still on the Engine\'s default profile starts in the other Agent\'s folder', () => {
 const {moved_default,analyst_profile}=run();
 assert.equal(moved_default,`builtin cd -- /work/${analyst_profile} || exit 126; exec 'odoo-mcp'`);
});

// #2253: a reload request the Engine did not take is said, never hidden behind a promise of the next turn; a second give
// asks again, and its HAD Apps are asked too.
test('a reload request the Engine did not take is said, and giving the App again asks again', () => {
 const {one,every,made}=run(true);
 assert.equal(one.success,true,JSON.stringify(one));
 assert.equal(one.given[0].reload_error,undefined,'a sign-in-only give asks no reload');
 assert.ok(every.given.every(agent=>agent.reload_error),'every Agent whose working Apps were given says the request failed');
 assert.match(every.note,/did not take their reload request/);
 assert.doesNotMatch(every.note,/on its next turn/,'the failed request promises no next turn');
 assert.ok(made.reload_error,'a made Agent whose reload request failed says so');
 assert.doesNotMatch(made.note,/on its next turn/,'and its answer promises no next turn either');
});
