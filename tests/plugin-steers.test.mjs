import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

// A steer the running Turn has read is told to its chat (gtmworks-plugin/steers.py), over a stand-in for the Engine's chat
// socket and its open sessions.
const script=String.raw`
import importlib.util, json, sys, types
spec = importlib.util.spec_from_file_location('steers', sys.argv[1] + '/steers.py')
steers = importlib.util.module_from_spec(spec); spec.loader.exec_module(steers)
told = []
steers.read(session_id='s1', text='x', stage='before_request')  # a process with no chat socket
server = types.ModuleType('tui_gateway.server')
server._sessions = {'live-1': {'agent': types.SimpleNamespace(session_id='s1')}, 'live-2': {'agent': types.SimpleNamespace(session_id='s2')}, 'live-3': {'agent': None}}
server._emit = lambda event, sid, payload: told.append([event, sid, payload])
sys.modules['tui_gateway.server'] = server
steers.read(session_id='s1', text='x', stage='before_request')
steers.read(session_id='', text='x', stage='after_tools')
print(json.dumps(told))
`;

test('the chat whose Agent read the steer is told, and no other',()=>{
 const ran=spawnSync('python3',['-c',script,`${process.cwd()}/lib/engine/gtmworks-plugin`],{encoding:'utf8'});
 assert.equal(ran.status,0,ran.stderr);
 assert.deepEqual(JSON.parse(ran.stdout),[['gtmworks.steer_read','live-1',{}]]);
});
