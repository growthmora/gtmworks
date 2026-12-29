import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

// #5505: the row of the message a Team chat's Turn works on is one a summary finds (live_message.py), over the plugin's own Python
// with the Engine's tests of a kind played here. docs/engine-probes/team-chat-summary asks the same of the pinned Engine.
const out=(()=>{
 const ran=spawnSync('python3',['-c',String.raw`
import copy, importlib.machinery, importlib.util, json, sqlite3, sys, types
package = importlib.machinery.ModuleSpec('gtmworks_plugin', None, is_package=True)
package.submodule_search_locations = ['lib/engine/gtmworks-plugin']
sys.modules['gtmworks_plugin'] = importlib.util.module_from_spec(package)
live = importlib.import_module('gtmworks_plugin.live_message')
# session_rules/turns.py _is_actionable_user_turn.
passed_over = lambda row: bool(row.get('display_kind') and row.get('display_kind') != 'steer')
def rows(kind='internal_notification'):
    return [{'role': 'user', 'message_uid': 'a', 'display_kind': 'internal_notification'}, {'role': 'assistant', 'message_uid': 'x'},
            {'role': 'user', 'message_uid': 'b', 'display_kind': kind}, {'role': 'tool', 'message_uid': 'y'}, {'role': 'user', 'message_uid': 's', 'display_kind': 'steer'}]
agent = lambda uid='b': (lambda session: types.SimpleNamespace(_current_turn_message_uid=uid))
def ask(kind='internal_notification', platform='cli', session='s', agent_of=agent()):
    held = rows(kind)
    return [live.make_live(held, session, platform, agent_of=agent_of), [passed_over(row) for row in held if row['role'] == 'user']]
def broken(session): raise RuntimeError('gone')
held = rows(); live.make_live(held, 's', 'cli', agent_of=agent()); live.make_live(held, 's', 'cli', agent_of=agent())
kind = copy.deepcopy(held[2])['display_kind']
db = sqlite3.connect(':memory:'); db.execute('CREATE TABLE m (kind TEXT)'); db.execute('INSERT INTO m VALUES (?)', (kind,))
print(json.dumps({
 'asked': {name: ask(name) for name in ('internal_notification', 'process_complete', 'async_delegation_complete', 'hidden', None)},
 'elsewhere': [ask(platform='tui'), ask(session=''), ask(agent_of=lambda session: None), ask(agent_of=agent('z')), ask(agent_of=broken)],
 'none': live.make_live(None, 's', 'cli', agent_of=agent()),
 'copied': passed_over({'display_kind': kind}), 'same': kind == 'internal_notification' and kind in {'internal_notification'},
 'stored': db.execute('SELECT kind, typeof(kind) FROM m WHERE kind IS ?', ('internal_notification',)).fetchall(), 'wire': json.loads(json.dumps(kind)),
}))
`],{encoding:'utf8'});
 assert.equal(ran.status,0,ran.stderr);
 return JSON.parse(ran.stdout);
})();

test('the row of the message the Turn works on is no longer passed over, and an earlier one is left alone',()=>{
 for(const kind of ['internal_notification','process_complete','async_delegation_complete']) assert.deepEqual(out.asked[kind],[true,[true,false,false]],kind);
 assert.deepEqual(out.asked.hidden,[false,[true,true,false]],'a message hidden from people stays as it is');
 assert.deepEqual(out.asked.null,[false,[true,false,false]]);
});
test('its kind is the same wherever it is compared, copied or written',()=>{
 assert.deepEqual([out.copied,out.same,out.wire],[false,true,'internal_notification']);
 assert.deepEqual(out.stored,[['internal_notification','text']]);
});
test('another chat, a session with no Agent at work or a fault changes nothing and never stops the Turn',()=>{
 for(const each of out.elsewhere) assert.deepEqual(each,[false,[true,true,false]]);
 assert.equal(out.none,false);
});
