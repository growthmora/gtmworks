import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// #2253: an App added, removed or changed reaches the Agent's open Conversations because the plugin reloads the
// profile's MCP servers at a turn boundary, as the Engine's own reload.mcp does: a server asked for that is live is
// stopped, every enabled entry is connected from disk (a newly added one included), and the Engine's own refresh gives
// the profile's cached sessions the new tools on their next turn. #4450: a private Conversation's session is held by the
// management process, not the gateway, and the Team chat keeps the servers it was made with, so each has a refresh of its
// own. Over the plugin's Python with stand-ins for the
// Engine's modules; the probe docs/engine-probes/app-reload/ is the same on the pinned Engine.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const script=String.raw`
import contextlib, importlib.util, json, pathlib, sys, types

plugin = pathlib.Path(sys.argv[1])
calls = {'shutdown': [], 'reconcile': 0, 'reprobe': 0, 'refresh': []}
live = set(json.loads(sys.argv[2]))

def module(name, **values):
    made = types.ModuleType(name)
    for key, value in values.items():
        setattr(made, key, value)
    sys.modules[name] = made
    return made

class Runner:
    config = types.SimpleNamespace(multiplex_profiles=True)
    def _mcp_reload_refresh_cached_agents(self, multiplex, profile):
        calls['refresh'].append([multiplex, profile])

runner = Runner()
for prefix in ('gateway', 'tools', 'tools.mcp', 'tools.mcp.auth', 'agent'):
    package = types.ModuleType(prefix)
    package.__path__ = []
    sys.modules[prefix] = package
management = len(sys.argv) > 3 and sys.argv[3] == 'management'
module('gateway.run', _profile_runtime_scope=lambda path: contextlib.nullcontext(), _gateway_runner_ref=lambda: None if management else runner)
module('gateway.session_authorities', served_profile_name=lambda path: 'ag-' + 'a' * 32)
module('tools.mcp.runtime', reconcile_mcp_servers_with_config=lambda: calls.__setitem__('reconcile', calls['reconcile'] + 1), shutdown_mcp_servers=lambda scope, names: calls['shutdown'].append([scope, sorted(names)]))
module('agent.tool_snapshot', reprobe_tool_availability=lambda: calls.__setitem__('reprobe', calls['reprobe'] + 1))
module('tools.mcp.models', _mcp_registry_scope=lambda: 'the-profile')
module('tools.mcp.auth.flows', suppress_interactive_oauth=lambda: contextlib.nullcontext())
module('hermes_constants', reset_hermes_home_override=lambda token: None, set_hermes_home_override=lambda home: None)

def live_sessions(home):
    calls['refresh'].append(['live', home])
    if calls['refresh'] == [['live', home]] and sys.argv[4] == 'fails':
        raise RuntimeError('the refresh failed')
if management:
    module('tui_gateway.server', _refresh_live_sessions=live_sessions)

package = types.ModuleType('gtmworks_plugin'); package.__path__ = [str(plugin)]; sys.modules['gtmworks_plugin'] = package
servers = importlib.import_module('gtmworks_plugin.servers')
servers._live = lambda names: set(live)

home = '/' + 'ag-' + 'a' * 32
servers._restart(home, {'standin': 1.0}).join()
calls['done'] = bool(servers._applied)
print(json.dumps(calls))
`;

const run=(live,...process)=>{
 const ran=spawnSync('python3',['-c',script,plugin,JSON.stringify(live),...process],{encoding:'utf8'});
 assert.equal(ran.status,0,ran.stderr);
 return JSON.parse(ran.stdout);
};

test('a live asked server is stopped, every entry connected and the cached agents refreshed', () => {
 const calls=run(['standin']);
 assert.deepEqual(calls.shutdown,[['the-profile',['standin']]],'the live server is stopped before the reconcile');
 assert.equal(calls.reconcile,1,'the reconcile connects every enabled entry, the asked one with its new definition');
 assert.equal(calls.reprobe,1,'the tool availability is probed again, as the Engine reload does');
 assert.deepEqual(calls.refresh,[[true,'ag-'+'a'.repeat(32)]],'the Engine\'s own refresh reaches this profile\'s cached sessions');
});

test('a server not live here yet, an App just added, is connected by the reconcile and the agents refreshed', () => {
 const calls=run([]);
 assert.deepEqual(calls.shutdown,[],'nothing is stopped');
 assert.equal(calls.reconcile,1,'the added server is connected from its entry');
 assert.equal(calls.reprobe,1);
 assert.deepEqual(calls.refresh,[[true,'ag-'+'a'.repeat(32)]]);
});

// The management process (#4450): it has no gateway runner, and holds the private Conversations' sessions.
test('in the management process the private Conversations\' own sessions are refreshed, that profile\'s alone', () => {
 const calls=run([],'management','works');
 assert.deepEqual(calls.refresh,[['live','/ag-'+'a'.repeat(32)]]);
 assert.equal(calls.done,true);
});
test('a refresh that failed leaves the reload asked, so the next turn makes it again', () => {
 assert.equal(run([],'management','fails').done,false);
});

// The Team chat's turn (#4450): the Engine's own refresh works out the servers of now from the chat's kept policy; the
// agent of the turn's session takes them, and no other.
const chat=String.raw`
import importlib.util, json, pathlib, sys, types

given = json.loads(sys.argv[2])
taken = []

def module(name, **values):
    made = types.ModuleType(name)
    made.__path__ = []
    for key, value in values.items():
        setattr(made, key, value)
    sys.modules[name] = made

class Policy:
    ignore_user_config = False
    def __init__(self, servers, source='cli'): self.servers, self.source = servers, source
    def config(self, authority, secrets): return {}

def session(route, platform):
    return types.SimpleNamespace(route=route, source=types.SimpleNamespace(platform=platform, chat_id=route))

def agent(name): return types.SimpleNamespace(session_id=name, enabled_toolsets=given['had'])

authority = types.SimpleNamespace(sessions={'chat': session('chat', 'local'), 'other': session('other', 'local'), 'run': session('run', 'api_server')})
runner = types.SimpleNamespace(_agent_cache={name: (agent(name), 'signature') for name in authority.sessions})
module('gateway')
module('gateway.config', Platform=types.SimpleNamespace(LOCAL='local'))
module('gateway.run', _gateway_runner_ref=lambda: runner)
module('gateway.session_authorities', active_authority=lambda runner: authority)
module('gateway.session_local', load_profile_config=lambda home: {'servers': given['now']})
module('gateway.session_policy', SURFACES=('cli',), policy_for_source=lambda runner, source: Policy([], given.get('source', 'cli')),
       policy_turn_toolsets=lambda authority, policy, config, session: ['web', *policy.servers])
module('gateway.session_policy_refresh', refreshed_policy=lambda policy, live, terminal, mcp_only: (Policy(live['servers']), {}, set()))
module('agent')
module('agent.tool_snapshot', refresh_agent_mcp_tools=lambda agent, enabled_override: taken.append([agent.session_id, enabled_override]))

module('box')
module('box.agent_plugins', toolsets=lambda: set(given.get('plugins', [])))
spec = importlib.util.spec_from_file_location('box.servers', pathlib.Path(sys.argv[1]) / 'servers.py')
servers = importlib.util.module_from_spec(spec)
spec.loader.exec_module(servers)
servers._restart_asked = lambda home, wait: None
servers.turn_started('/home', (given['session'], 'turn'))
print(json.dumps(taken))
`;
const chatTurn=given=>{
 const ran=spawnSync('python3',['-c',chat,plugin,JSON.stringify({session:'chat',...given})],{encoding:'utf8'});
 assert.equal(ran.status,0,ran.stderr);
 assert.equal(ran.stderr,'','nothing was logged as failed');
 return JSON.parse(ran.stdout);
};
test('a Team chat\'s turn takes the servers its Agent has on now, an App added since included and one removed left out', () => {
 assert.deepEqual(chatTurn({had:['web'],now:['miro']}),[['chat',['web','miro']]]);
 assert.deepEqual(chatTurn({had:['web','miro'],now:[]}),[['chat',['web']]]);
});
test('and what the plugins its Agent has now add (#4564), one switched off since left out', () => {
 assert.deepEqual(chatTurn({had:['web'],now:['miro'],plugins:['stamp','miro']}),[['chat',['web','miro','stamp']]]);
 assert.deepEqual(chatTurn({had:['web','stamp'],now:[]}),[['chat',['web']]]);
});
test('a Team chat that has its Agent\'s servers already keeps its tools as they are, and a Run\'s session is left to the Engine', () => {
 assert.deepEqual(chatTurn({had:['web','miro'],now:['miro']}),[]);
 assert.deepEqual(chatTurn({session:'run',had:['web'],now:['miro']}),[]);
 assert.deepEqual(chatTurn({source:'cron',had:['web'],now:['miro']}),[],'a session the Engine\'s own refresh passes over is passed over');
});

// #5851: a server the Engine marked as being connected, whose pass is over and left the mark, is let go of and connected
// at the turn's start. The Engine takes such a server for one on its way and never tries it again by itself.
const stuck=String.raw`
import asyncio, importlib, json, pathlib, sys, threading, types

given = json.loads(sys.argv[2])
plugin = pathlib.Path(sys.argv[1])
package = types.ModuleType('gtmworks_plugin'); package.__path__ = [str(plugin)]; sys.modules['gtmworks_plugin'] = package
servers = importlib.import_module('gtmworks_plugin.servers')

keys = {name: tuple(key) for name, key in given['connecting'].items()}
held = types.SimpleNamespace(lock=threading.RLock(), connecting=set(keys.values()), lazy_configs={tuple(key): {} for key in given.get('lazy', [])},
                             scope_keys={key: key[0] for name, key in keys.items() if name != 'sign-in'})
released = []

class Lock:
    def release(self): released.append(True)

unavailable = object()
def take():
    if given['lock'] == 'fails': raise RuntimeError('the Engine renamed it')
    if given['lock'] == 'ends':  # the pass that held the lock took its mark off as it ended
        held.connecting.clear()
    return {'held': None, 'unavailable': unavailable}.get(given['lock'], Lock())

for name in ('tools', 'tools.mcp'):
    made = types.ModuleType(name); made.__path__ = []; sys.modules[name] = made
models = types.ModuleType('tools.mcp.models')
models.get_runtime_store, models._profile_scope, models._key_name, models._LOCK_UNAVAILABLE = lambda: held, lambda: '/mine', lambda key: key[1], unavailable
if given.get('loaded', True):
    sys.modules['tools.mcp.models'] = models
loop = asyncio.new_event_loop()
threading.Thread(target=loop.run_forever, daemon=True).start()
async def _discover_all(): await asyncio.sleep(60)
async def serving(): await asyncio.sleep(60)
asyncio.run_coroutine_threadsafe(_discover_all() if given.get('pass') else serving(), loop)
asyncio.run_coroutine_threadsafe(asyncio.sleep(0), loop).result()
runtime = types.ModuleType('tools.mcp.runtime')
runtime._running_loop, runtime._try_acquire_mcp_discovery_lock = lambda: loop, take
sys.modules['tools.mcp.runtime'] = runtime

asked = []
servers.pending = lambda: given.get('pending', {})
servers._take_servers = lambda home, session: None
servers._restart = lambda home, wanted: asked.append([home, sorted(wanted)])
servers.turn_started('/mine', ('session', 'turn'))
print(json.dumps({'reloaded': asked, 'connecting': sorted(key[1] for key in held.connecting), 'released': len(released)}))
`;
const letGo=given=>{
 const ran=spawnSync('python3',['-c',stuck,plugin,JSON.stringify({connecting:{odoo:['/mine','odoo']},lock:'free',...given})],{encoding:'utf8'});
 assert.equal(ran.status,0,ran.stderr);
 return {...JSON.parse(ran.stdout),said:ran.stderr};
};
test('a server the Engine left half connected is connected at the turn\'s start, and said in the log', () => {
 const {said,...done}=letGo({});
 assert.deepEqual(done,{reloaded:[['/mine',['odoo']]],connecting:[],released:1});
 assert.match(said,/MCP server\(s\) odoo were left half connected/);
});
test('one still being connected is left to the pass that connects it', () => {
 const left={reloaded:[],connecting:['odoo'],said:''};
 assert.deepEqual(letGo({lock:'held'}),{...left,released:0},'a pass holds the profile\'s discovery lock');
 assert.deepEqual(letGo({lock:'unavailable'}),{...left,released:0},'a lock that cannot be taken says nothing');
 assert.deepEqual(letGo({pass:true}),{...left,released:1},'a pass with no lock is at work on the loop');
 assert.deepEqual(letGo({lock:'ends'}),{...left,connecting:[],released:1},'a pass that ended meanwhile took its own mark off');
});
test('another profile\'s server, one that starts at its first use and an open sign-in are not touched', () => {
 assert.deepEqual(letGo({connecting:{theirs:['/theirs','theirs'],lazy:['/mine','lazy'],'sign-in':['/mine/apart','sign-in']},lazy:[['/mine','lazy']]}),
  {reloaded:[],connecting:['lazy','sign-in','theirs'],released:0,said:''});
});
test('a look that fails holds back none of the reloads that were asked', () => {
 const {said,...done}=letGo({lock:'fails',pending:{miro:4e9}});
 assert.deepEqual(done,{reloaded:[['/mine',['miro']]],connecting:['odoo'],released:0});
 assert.match(said,/could not be looked at/);
});
test('a process that never loaded the Engine\'s servers looks at none', () => {
 assert.deepEqual(letGo({loaded:false}),{reloaded:[],connecting:['odoo'],released:0,said:''});
});
