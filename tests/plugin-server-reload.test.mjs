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
for prefix in ('gateway', 'tools'):
    package = types.ModuleType(prefix)
    package.__path__ = []
    sys.modules[prefix] = package
management = len(sys.argv) > 3 and sys.argv[3] == 'management'
module('gateway.run', _profile_runtime_scope=lambda path: contextlib.nullcontext(), _gateway_runner_ref=lambda: None if management else runner)
module('gateway.session_authorities', served_profile_name=lambda path: 'ag-' + 'a' * 32)
module('tools.mcp_tool_discovery', reconcile_mcp_servers_with_config=lambda: calls.__setitem__('reconcile', calls['reconcile'] + 1))
module('tools.mcp_tool_lifecycle', shutdown_mcp_servers=lambda scope, names: calls['shutdown'].append([scope, sorted(names)]))
module('tools.mcp_tool_agent', reprobe_tool_availability=lambda: calls.__setitem__('reprobe', calls['reprobe'] + 1))
module('tools.mcp_tool_common', _core=types.SimpleNamespace(_mcp_registry_scope=lambda: 'the-profile'))
module('tools.mcp_oauth', suppress_interactive_oauth=lambda: contextlib.nullcontext())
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
module('tools')
module('tools.mcp_tool_agent', refresh_agent_mcp_tools=lambda agent, enabled_override: taken.append([agent.session_id, enabled_override]))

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
