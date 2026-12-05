import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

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

test('the sign-in of an App on the Agent\'s Apps screen still starts for an Administrator, and only for one', () => {
 assert.deepEqual(hook([
  ['admin',{action:'authorize',connectors:[{name:'meta-ads',mcp:true}]}],
  ['admin',{action:'authorize',connectors:[{name:' Meta-Ads ',mcp:true}]}],
  ['admin',{action:'enable',connectors:[{name:'switched-off',mcp:true}]}],
  ['member',{action:'authorize',connectors:[{name:'meta-ads',mcp:true}]}],
  ['',{action:'authorize',connectors:[{name:'meta-ads',mcp:true}]}],
 ]),[null,null,null,notOwner,notOwner]);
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
