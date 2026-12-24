import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { loopbackBack } from '../lib/app-loopback.mjs';

// #1361: Hermes's own connections tool starts nothing on the Nous portal, whoever asks, an Administrator included (Omar,
// vault decision 0125: hosted connectors are locked). The plugin's pre_tool_call hook refuses by what the call asks for,
// not by a sentence in the prompt. Which of the tool's calls reach the portal is read from the pinned Engine's source
// (docs/engine-probes/connections-tool.md, "With a route out"):
// - every hosted action, `display`, `status` (the default), `connect`, `reconnect` and `rename`: each first creates a guest
//   Nous identity where the profile has none (tools/connectors/managed.py run_managed_action, managed_client
//   creates_guest=True; `rename` reads the portal's accounts, _rename_result), then calls the connector gateway;
// - an MCP action (`install`, `enable`, `authorize`) naming a server neither in the catalogue nor in the profile: the tool
//   asks the connector gateway whether the name is a hosted connector (tools/connectors/mcp.py validate_mcp_names,
//   tools/connectors/targets.py hosted_names), as it did for `canva_mcp` on the install.
// An App already on the Agent's Apps screen (an entry of its profile's mcp_servers) is still signed in with `authorize`
// and `"mcp": true`, in an Administrator's session only. The plugin's Python runs on a real profile folder, with
// stand-ins for the Engine's own modules, so no Engine is needed.
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const plugin=join(root,'lib/engine/gtmworks-plugin');
const script=String.raw`
import importlib.util, json, pathlib, sys, tempfile, types
import yaml

plugin = pathlib.Path(sys.argv[1])
home = pathlib.Path(tempfile.mkdtemp()) / ('co-' + 'c' * 32)
home.mkdir()
(home / 'config.yaml').write_text(yaml.safe_dump({'model': 'x', 'mcp_servers': {
    'meta-ads': {'url': 'https://mcp.facebook.com/ads', 'auth': 'oauth', 'enabled': True},
    'pasted': {'url': 'https://pasted.example/mcp', 'auth': 'oauth', 'oauth': {'redirect_uri': 'http://127.0.0.1:47613/callback'}, 'enabled': True},
    'switched-off': {'url': 'https://off.example/mcp', 'enabled': False},
}}), encoding='utf-8')

def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
    return module

stub('hermes_cli', profiles=stub('hermes_cli.profiles'))
stub('hermes_cli.config', read_user_config_raw=lambda path: yaml.safe_load(pathlib.Path(path).read_text(encoding='utf-8')) if pathlib.Path(path).exists() else {})
stub('hermes_constants', get_hermes_home=lambda: home)
stub('utils')

spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec)
sys.modules['gtmworks'] = module
spec.loader.exec_module(module)
marks = {'admin': {'person': 'owner-1', 'tools': ['connections']}}
module.marks.read = lambda session: marks.get(session)

answers = []
for session, args in json.loads(sys.argv[2]):
    answer = module._pre_tool_call(tool_name='manage_connections', args=args, session_id=session)
    answers.append(answer['message'] if answer else None)
print(json.dumps(answers))
`;
const hook=calls=>{
 const run=spawnSync('python3',['-c',script,plugin,JSON.stringify(calls)],{encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);
 return JSON.parse(run.stdout);
};
const hosted=/Apps are connected on the Apps screen only, by an Administrator/;
const notOwner='Only an Administrator of this Company can connect an App. Ask an Administrator to connect it on the Apps screen.';

test('connect and reconnect of a hosted connector are refused in an Administrator\'s session, in words the Agent can pass on', () => {
 const answers=hook([
  ['admin',{action:'connect',connectors:['canva_mcp']}],
  ['admin',{action:'connect',connectors:[{name:'gmail',alias:'work'}]}],
  ['admin',{action:'reconnect',connectors:['canva_mcp']}],
  ['admin',{action:'reconnect',connectors:['gmail'],force:true}],
  ['admin',{action:'CONNECT ',connectors:'canva_mcp'}],
 ]);
 for(const answer of answers) assert.match(answer??'',hosted);
 assert.match(answers[0],/ask an Administrator to add it there/);
});

test('every other call that reaches the Nous portal is refused too, whoever asks', () => {
 const calls=[
  {action:'status'},
  {action:'status',connectors:['canva_mcp']},
  {},
  {action:'display',connectors:['gmail']},
  {action:'rename',connectors:[{name:'gmail',alias:'work',to:'home'}]},
  // An MCP action naming a server the profile does not have: the tool asks the connector gateway about it.
  {action:'authorize',connectors:[{name:'canva_mcp',mcp:true}]},
  {action:'install',connectors:[{name:'canva_mcp',mcp:true}]},
  {action:'enable',connectors:[{name:'canva_mcp',mcp:true}]},
  // A bare name is a hosted connector, whatever the action.
  {action:'authorize',connectors:['meta-ads']},
  // One App of the screen does not carry another that is not.
  {action:'authorize',connectors:[{name:'meta-ads',mcp:true},{name:'canva_mcp',mcp:true}]},
  {action:'nonsense',connectors:['gmail']},
 ];
 for(const session of ['admin','member','']) {
  hook(calls.map(args=>[session,args])).forEach((answer,at)=>assert.match(answer??'',hosted,`${session}: ${JSON.stringify(calls[at])}`));
 }
});

test('a refused call that is not about a missing App tells the Agent its own App waits for a sign-in, never to add it', () => {
 // #3336: a Run's `status` named no App, and the refusal's "ask an Administrator to add it" went on to the person for an
 // App that is on the screen, waiting for one Sign in. The profile's own Apps are named, the waiting one with what to do.
 const [status,missing,bare]=hook([
  ['admin',{action:'status'}],
  ['admin',{action:'status',connectors:['canva_mcp']}],
  ['admin',{action:'authorize',connectors:['meta-ads']}],
 ]);
 assert.match(status,/Apps are connected on the Apps screen only, by an Administrator/);
 assert.match(status,/meta-ads/);
 assert.match(status,/"meta-ads" is on the Apps screen and waits for a sign-in/);
 assert.match(status,/"Sign in" for this Agent there/);
 assert.match(status,/action "authorize" and "mcp": true/);
 assert.doesNotMatch(status,/ask an Administrator to add/);
 // A name that is not one of the profile's Apps still gets the words that say so, and the sign-in of a bare name that is
 // on the screen is told how it starts instead of being sent to add it again.
 assert.match(missing,/ask an Administrator to add it there/);
 assert.match(bare,/"meta-ads" is on the Apps screen and waits for a sign-in/);
 assert.doesNotMatch(bare,/ask an Administrator to add/);
});

test('the sign-in of an App on the Agent\'s Apps screen still starts for an Administrator, and only for one', () => {
 assert.deepEqual(hook([
  ['admin',{action:'authorize',connectors:[{name:'meta-ads',mcp:true}]}],
  ['admin',{action:'authorize',connectors:[{name:' Meta-Ads ',mcp:true}]}],
  ['admin',{action:'enable',connectors:[{name:'switched-off',mcp:true}]}],
  ['member',{action:'authorize',connectors:[{name:'meta-ads',mcp:true}]}],
  ['',{action:'authorize',connectors:[{name:'meta-ads',mcp:true}]}],
 ]),[null,null,null,notOwner,notOwner]);
});

test('an App whose vendor takes only a loopback way back is signed in to on the Apps screen, and the tool says so', () => {
 // #4621: its last page does not open, and its address is pasted on the App's page: a link given in a chat leads nowhere.
 const [authorize,status]=hook([
  ['admin',{action:'authorize',connectors:[{name:'Pasted',mcp:true}]}],
  ['admin',{action:'status'}],
 ]);
 assert.match(authorize,/does not take a sign-in started from a conversation.*opens the App on the Apps screen and signs in there/);
 assert.match(status,/"pasted" is on the Apps screen and waits for a sign-in: an Administrator of this Company presses "Sign in" for this Agent there\. Do not/);
 // Before anyone has signed in there, only the vendor's refusal says so: the tool's answer is given the same words.
 const refused={name:'refused',kind:'mcp',action:'authorize',state:'failed',detail:'Registration failed: 400 {"error":"invalid_redirect_uri"}'};
 const unregistered={name:'other',kind:'mcp',action:'authorize',state:'failed',detail:'Registration failed: 403 Forbidden'};
 const [alone,beside,none]=transform([
  ['manage_connections',JSON.stringify({status:'settled',targets:[refused]})],
  // Another App of the same call has started: its link is given back, and it is not told to start on the Apps screen.
  ['manage_connections',JSON.stringify({status:'settled',targets:[refused,unregistered,{name:'check-app',kind:'mcp',action:'authorize',state:'not_connected'}]})],
  ['manage_connections',JSON.stringify({status:'settled',targets:[unregistered]})],
 ]).map(answer=>answer&&JSON.parse(answer));
 assert.deepEqual(alone,{status:'settled',targets:[{...refused,note:authorize}]});
 assert.equal(beside.status,'initiated');
 assert.deepEqual(beside.targets.slice(0,2),[{...refused,note:authorize},unregistered]);
 assert.deepEqual([beside.targets[2].state,/^https:/.test(beside.targets[2].connect_url),beside.targets[2].note],['initiated',true,undefined]);
 assert.equal(none,null);
});

test('the plugin and the app know a refused way back, and a loopback one, by the same words', () => {
 // Two languages, one rule (#4621): lib/engine/apps.mjs and lib/app-loopback.mjs hold the other copy.
 const python=readFileSync(`${plugin}/connections.py`,'utf8'), app=readFileSync(join(root,'lib/engine/apps.mjs'),'utf8');
 assert.equal(python.match(/^REFUSED_BACK = re\.compile\(r"(.*)", re\.I\)$/m)?.[1],app.match(/^const refusedWayBack=\/(.*)\/i;$/m)?.[1]);
 assert.ok(loopbackBack.startsWith(python.match(/^LOOPBACK = "(.*)"$/m)?.[1]??'none'));
});

test('the plugin\'s prompt section says the same, so the Agent does not try a hosted connector', async () => {
 const { connectingRule }=await import('../lib/agent-toolsets.mjs');
 assert.match(connectingRule,/Never use a hosted connector: no name without "mcp": true, and no action but "authorize"/);
 assert.match(connectingRule,/only on the Apps screen/);
});

test('connections.py still loads on its own, as the dashboard\'s route loads it, so the Owner marks and the relay answer', () => {
 // dashboard/plugin_api.py _beside loads the file outside the plugin's package: an import of a sibling at its top would fail
 // there, the route would not mount, and no Administrator's session could be marked (#1361's install proof).
 const run=spawnSync('python3',['-c',String.raw`
import importlib.util, pathlib, sys
spec = importlib.util.spec_from_file_location('gtmworks_plugin_connections', pathlib.Path(sys.argv[1]) / 'connections.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
print(callable(module.relay) and callable(module.refusal))
`,plugin],{encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);
 assert.equal(run.stdout.trim(),'True');
});

// #1511: on the Engine's socket the tool's sign-in answer carries no link (its card had it, and gtmworks's holder answered
// the card with Continue: lib/engine/turns/connections.mjs). The plugin's transform_tool_result hook puts each waiting
// sign-in's link back, from the flows the tool left waiting in the gateway's process, with the Run API's own note, so the
// Agent says it as on the Run API. An answer that has its link already, and a sign-in of another profile, are left alone.
const linked=String.raw`
import importlib.util, json, pathlib, sys, tempfile, types
plugin = pathlib.Path(sys.argv[1])
home = str(pathlib.Path(tempfile.mkdtemp()) / ('co-' + 'c' * 32))
pathlib.Path(home).mkdir()
def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
    return module
class Flow:
    def __init__(self, url, status='pending'):
        self.url, self.status = url, status
    def snapshot(self):
        return {'status': self.status, 'authorization_url': self.url}
import threading
stub('tui_gateway')
stub('tui_gateway.mcp_oauth_sessions', _sessions_lock=threading.Lock(), _sessions={
    'f1': {'server_name': 'check-app', 'hermes_home': home, 'flow': Flow('https://vendor.example/authorize?state=new'), 'created_at': 2},
    'f0': {'server_name': 'check-app', 'hermes_home': home, 'flow': Flow('https://vendor.example/authorize?state=old'), 'created_at': 1},
    'f2': {'server_name': 'done-app', 'hermes_home': home, 'flow': Flow('https://vendor.example/authorize?state=d', 'approved'), 'created_at': 3},
    'f3': {'server_name': 'other-app', 'hermes_home': '/elsewhere', 'flow': Flow('https://vendor.example/authorize?state=x'), 'created_at': 4},
})
stub('hermes_cli', profiles=stub('hermes_cli.profiles'))
stub('hermes_cli.config', read_user_config_raw=lambda path: {})
stub('hermes_constants', get_hermes_home=lambda: pathlib.Path(home), hermes_home_key=lambda value: str(pathlib.Path(value)) if value else '')
stub('utils')
spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec)
sys.modules['gtmworks'] = module
spec.loader.exec_module(module)
out = []
for name, result in json.loads(sys.argv[2]):
    out.append(module._transform_tool_result(tool_name=name, args={}, result=result))
print(json.dumps(out))
`;
const transform=calls=>{
 const run=spawnSync('python3',['-c',linked,plugin,JSON.stringify(calls)],{encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);
 return JSON.parse(run.stdout);
};

test('a sign-in answer with no link gets each waiting sign-in\'s link back, with the Run API\'s own note', () => {
 // Continue settles the operation: the Engine marks every target not yet resolved not_connected (v0.23.0
 // tools/connectors/operation.py settle), though its sign-in still waits for the person.
 const settled=JSON.stringify({status:'settled',settled_by:'continue',targets:[{name:'check-app',kind:'mcp',action:'authorize',state:'not_connected'},{name:'done-app',kind:'mcp',action:'authorize',state:'connected'},{name:'other-app',kind:'mcp',action:'authorize',state:'not_connected'}],note:'Settled once'});
 const [given]=transform([['manage_connections',settled]]);
 const answer=JSON.parse(given);
 assert.equal(answer.status,'initiated');
 assert.deepEqual(answer.targets.map(target=>target.connect_url??null),['https://vendor.example/authorize?state=new',null,null]);
 assert.match(answer.note,/Show any connect_url to the user/);
 // A sign-in still waiting is initiated, as on the Run API, so the page's read keeps it for the vendor's way back
 // (lib/company-apps.mjs noteToolSignIns); the others keep the Engine's state.
 assert.deepEqual(answer.targets.map(target=>target.state),['initiated','connected','not_connected']);
});

test('an answer that has its link already, another tool\'s, and one with no waiting sign-in are left as they are', () => {
 const linkedAlready=JSON.stringify({status:'initiated',targets:[{name:'check-app',connect_url:'https://vendor.example/authorize?state=run'}]});
 assert.deepEqual(transform([
  ['manage_connections',linkedAlready],
  ['terminal',JSON.stringify({targets:[{name:'check-app'}]})],
  ['manage_connections',JSON.stringify({status:'settled',targets:[{name:'unknown-app'}]})],
  ['manage_connections','not json'],
 ]),[null,null,null,null]);
});
