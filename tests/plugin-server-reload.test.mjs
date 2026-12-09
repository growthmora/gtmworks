import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// #2253: an App added, removed or changed reaches the Agent's open Conversations because the plugin reloads the
// profile's MCP servers at a turn boundary, as the Engine's own reload.mcp does: a server asked for that is live is
// stopped, every enabled entry is connected from disk (a newly added one included), and the Engine's own refresh gives
// the profile's cached sessions the new tools on their next turn. Over the plugin's Python with stand-ins for the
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
module('gateway.run', _profile_runtime_scope=lambda path: contextlib.nullcontext(), _gateway_runner_ref=lambda: runner)
module('gateway.session_authorities', served_profile_name=lambda path: 'ag-' + 'a' * 32)
module('tools.mcp_tool_discovery', reconcile_mcp_servers_with_config=lambda: calls.__setitem__('reconcile', calls['reconcile'] + 1))
module('tools.mcp_tool_lifecycle', shutdown_mcp_servers=lambda scope, names: calls['shutdown'].append([scope, sorted(names)]))
module('tools.mcp_tool_agent', reprobe_tool_availability=lambda: calls.__setitem__('reprobe', calls['reprobe'] + 1))
module('tools.mcp_tool_common', _core=types.SimpleNamespace(_mcp_registry_scope=lambda: 'the-profile'))
module('tools.mcp_oauth', suppress_interactive_oauth=lambda: contextlib.nullcontext())
module('hermes_constants', reset_hermes_home_override=lambda token: None, set_hermes_home_override=lambda home: None)

spec = importlib.util.spec_from_file_location('servers', plugin / 'servers.py')
servers = importlib.util.module_from_spec(spec)
spec.loader.exec_module(servers)
servers._live = lambda names: set(live)

home = '/' + 'ag-' + 'a' * 32
servers._restart(home, {'standin': 1.0}).join()
print(json.dumps(calls))
`;

const run=live=>{
 const ran=spawnSync('python3',['-c',script,plugin,JSON.stringify(live)],{encoding:'utf8'});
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
