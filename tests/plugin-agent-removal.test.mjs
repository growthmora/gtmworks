import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

// #1136 (spec #1124): the main Agent removes an Agent for an Administrator, after asking once. The plugin's Python is
// imported with a stand-in hermes_cli.profiles (the Engine's list and its delete) and its own store on a file of the
// test's, so the two-turn rule is held as the plugin keeps it: a first call removes nothing and says what goes for good;
// only a call in a later turn, one that began after gtmworks marked the session again for the Administrator's next
// message, removes, and only the Agent named first. A call in the same turn (even after the Administrator wrote again
// while it ran), a call naming another Agent, the main Agent itself and a session no Administrator asked in remove nothing.
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const plugin=join(root,'lib/engine/gtmworks-plugin');
const script=String.raw`
import importlib.util, json, pathlib, sqlite3, sys, time, types

plugin = pathlib.Path(sys.argv[1])
store = pathlib.Path(sys.argv[2]) / 'data.db'

storage = types.ModuleType('plugins.plugin_storage')
storage.plugin_db = lambda name: sqlite3.connect(str(store))
plugins = types.ModuleType('plugins')
plugins.plugin_storage = storage
sys.modules['plugins'] = plugins
sys.modules['plugins.plugin_storage'] = storage

class Profile:
    def __init__(self, name, display):
        self.name = name
        self.display_name = display

held = {}
deleted = []
def delete_profile(name, yes=False):
    assert yes
    deleted.append(name)
    held.pop(name)
profiles = types.ModuleType('hermes_cli.profiles')
profiles.list_profiles = lambda: list(held.values())
profiles.delete_profile = delete_profile
package = types.ModuleType('hermes_cli')
package.profiles = profiles
sys.modules['hermes_cli'] = package
sys.modules['hermes_cli.profiles'] = profiles

spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec)
sys.modules['gtmworks'] = module
spec.loader.exec_module(module)

writer, seo, main = 'ag-' + 'a' * 32, 'ag-' + 'b' * 32, 'co-' + 'c' * 32
for name, display in ((writer, 'Writer'), (seo, 'SEO'), (main, 'Lead')):
    held[name] = Profile(name, display)

admin = '20000000-0000-0000-0000-000000000001'
# Marks are told in seconds from the start of this run, as the asks are kept in the clock's own time.
started = time.time()
marked = {'s': -9.0}
def read(session):
    if session == 'unmarked':
        return None
    if session == 'signins':
        return {'person': admin, 'until': 9e9, 'tools': ['connections'], 'marked': started}
    return {'person': admin, 'until': 9e9, 'tools': ['make', 'connections'], 'marked': started + marked.get(session, 0)}
module.marks.read = read

def call(agent, session='s'):
    return json.loads(module.remove_agent({'agent': agent}, session_id=session))

turns = iter(range(1, 100))
def turn(marked_at=None):
    # A new message from the Administrator: gtmworks marks the session again, then its Run starts a turn.
    if marked_at is not None:
        marked['s'] = marked_at
    module._removal_turn(session_id='s', turn_id=f's:s:{next(turns)}')

out = {}
out['unmarked'] = call('Writer', 'unmarked')
out['signins'] = call('Writer', 'signins')
turn()
out['main'] = call('Lead')
out['unknown'] = call('Nobody')
out['first'] = call('Writer')
out['same_turn'] = call('Writer')
# The Administrator writes again while this turn is still running: the mark is newer, but the turn is the same one.
marked['s'] = 100.0
out['same_turn_after_message'] = call('Writer')
out['held_after_same_turn'] = writer in held
turn(200.0)
out['other'] = call('SEO')
out['held_after_other'] = [writer in held, seo in held]
turn(300.0)
out['writer_after_other'] = call('Writer')
out['held_after_writer_named_again'] = writer in held
# A new turn with no newer mark (no message from the Administrator started it) carries nothing out.
module._removal_turn(session_id='s', turn_id='s:s:unasked')
out['turn_without_message'] = call('Writer')
# A message sent before the removal was asked, whose turn comes after: no answer to it.
module.removals.ask('early', admin, writer, {'turn_id': 'early:1', 'marked': started - 9})
marked['early'] = -1.0
module._removal_turn(session_id='early', turn_id='early:2')
out['sent_before_asked'] = call('Writer', 'early')
turn(400.0)
out['confirmed'] = call('Writer')
out['deleted'] = deleted
out['again'] = call('Writer')
out['acts'] = module.acts.listed()
print(json.dumps(out))
`;

test('the main Agent asks once, and removes only the Agent named first, in a later turn of an Administrator\'s session', () => {
 const folder=mkdtempSync(join(tmpdir(),'plugin-removal-'));
 try {
  const run=spawnSync('python3',['-c',script,plugin,folder],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr||run.stdout);
  const out=JSON.parse(run.stdout);
  // Outside an Administrator's private Conversation with the main Agent, the tool refuses with a reason it can say.
  assert.equal(out.unmarked.success,false);
  assert.match(out.unmarked.error,/Only an Administrator of this Company can remove an Agent/);
  assert.equal(out.signins.success,false,'a mark for App sign-ins alone is no team mark');
  // The main Agent refuses to remove itself, and says why.
  assert.equal(out.main.success,false);
  assert.match(out.main.error,/main Agent/);
  assert.match(out.unknown.error,/No Agent named Nobody/);
  // The first call removes nothing: it says what goes for good and has the main Agent ask.
  assert.deepEqual([out.first.success,out.first.removed,out.first.agent],[true,false,'Writer']);
  assert.match(out.first.ask,/memory, Skills, Routines, keys and every Conversation with it/);
  // Asked and "confirmed" in the same turn, with no new message from the Administrator: nothing is removed.
  assert.equal(out.same_turn.removed,false);
  assert.match(out.same_turn.ask,/has not answered yet/);
  assert.equal(out.same_turn_after_message.removed,false,'a message sent while the turn runs does not make it a later turn');
  assert.equal(out.held_after_same_turn,true);
  // A later call naming another Agent removes nothing: it asks again, for that Agent.
  assert.deepEqual([out.other.removed,out.other.agent],[false,'SEO']);
  assert.deepEqual(out.held_after_other,[true,true]);
  // Naming the first Agent again after that is a new first call: the confirmation is for the Agent named last.
  assert.equal(out.writer_after_other.removed,false);
  assert.equal(out.held_after_writer_named_again,true);
  assert.equal(out.turn_without_message.removed,false,'a turn no new message started carries nothing out');
  assert.equal(out.sent_before_asked.removed,false,'a message sent before the ask is no answer to it');
  // After the Administrator's answer, in a later turn, the Agent named is removed and the act is kept.
  assert.deepEqual([out.confirmed.success,out.confirmed.removed,out.confirmed.agent],[true,true,'Writer']);
  assert.deepEqual(out.deleted,[`ag-${'a'.repeat(32)}`]);
  assert.match(out.again.error,/No Agent named Writer/);
  assert.equal(out.acts.length,1);
  assert.deepEqual([out.acts[0].tool,out.acts[0].agent_profile,out.acts[0].agent_name,out.acts[0].setting,out.acts[0].person,out.acts[0].session],
   ['gtmworks_remove_agent',`ag-${'a'.repeat(32)}`,'Writer','removed','20000000-0000-0000-0000-000000000001','s']);
 } finally { rmSync(folder,{recursive:true,force:true}); }
});
