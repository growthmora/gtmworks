import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

// In a private Conversation the team tools act only in a Turn a person's own message started (#5086, ADR 0085): a Turn the Engine
// starts by itself is refused, whatever started it and whatever its words, and says to ask the person again. The plugin's
// Python runs with stand-ins for the Engine's modules, its hooks called in the order it registers them;
// docs/engine-probes/own-turn.md asks the same of the pinned Engine, where the message's own record is the Engine's.
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const script=String.raw`
import contextvars, importlib.util, json, pathlib, sqlite3, sys, time, types
plugin, dbpath = pathlib.Path(sys.argv[1]), sys.argv[2]
def stub(name, **values):
    module = types.ModuleType(name)
    module.__dict__.update(values)
    sys.modules[name] = module
    return module
class Profile:
    def __init__(self, name, display):
        self.name, self.display_name, self.description = name, display, ''
held = {'ag-' + 'a' * 32: Profile('ag-' + 'a' * 32, 'Writer')}
stub('hermes_cli', profiles=stub('hermes_cli.profiles', list_profiles=lambda: list(held.values()), delete_profile=lambda name, yes=False: held.pop(name)))
stub('hermes_constants', get_hermes_home=lambda: pathlib.Path('/x/co-' + 'c' * 32))
stub('plugins')
stub('plugins.plugin_storage', plugin_db=lambda name: sqlite3.connect(dbpath))
viewer = contextvars.ContextVar('viewer_turn', default=None)
stub('gateway', session_ingress=stub('gateway.session_ingress', admission_author=contextvars.ContextVar('admission_author', default=None), viewer_turn=viewer))
spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec)
sys.modules['gtmworks'] = module
spec.loader.exec_module(module)
module._profile = lambda: 'co-' + 'c' * 32
module.routines.listed = lambda name: []
module.app_sign_ins.prune = lambda: None
person = '20000000-0000-0000-0000-000000000001'
own = (module.presses.began, module._removal_turn)
count = iter(range(1, 100))
def mark():
    time.sleep(0.002)
    module.marks.mark('s', person, tools=['make'])
def turn(words, sent, **more):
    """A Turn as the Engine begins it: a message sent on the chat's socket was written as it was sent, and says so."""
    at = f's:{next(count)}'
    message = {'role': 'user', 'content': words, **({'_row_id': 7, '_submit_row_session_id': 's'} if sent else {}), **more}
    before = [{'role': 'user', 'content': 'earlier', '_submit_row_session_id': 's'}, {'role': 'assistant', 'content': 'yes'}]
    for call in own:
        call(session_id='s', turn_id=at, user_message=words, conversation_history=[*before, message], platform='tui')
    return at
tools = {'read': (module.read_team, {}), 'make': (module.make_agent, {'name': 'New', 'speciality': 'x', 'instructions': 'x'}),
         'setting': (module.change_agent_setting, {'agent': 'Writer', 'setting': 'instructions', 'value': 'x'}),
         'give': (module.give_apps, {'agent': 'Writer', 'app': 'all'}), 'remove': (module.remove_agent, {'agent': 'Writer'}),
         'routine': (module.add_routine, {'agent': 'Writer', 'name': 'x', 'instructions': 'x', 'schedule': '0 9 * * *'})}
def call(name):
    tool, args = tools[name]
    return json.loads(tool(args, session_id='s'))
def may(): return call('read')['success']
out = {}
mark(); turn('Read the team.', True); out['own message'] = may()
mark(); out['another message waiting'] = may()
out['engine'] = {}
starts = {'a background command': '[IMPORTANT: Background process proc_1 completed (exit code 0).]\nOutput: built',
          'a sub-agent': '[ASYNC DELEGATION BATCH COMPLETE \u2014 deleg_1]\nSummary: done',
          'a Task': '[kanban] Task t_1 completed', 'a goal': '[Continuing toward your standing goal]\nGoal: read the team',
          'the words of the last message': 'Read the team.', 'words of any other kind': 'Now read it.'}
for name, words in starts.items():
    mark(); turn(words, False); before = may(); mark()
    out['engine'][name] = [before, may()]
out['says'] = {name: call(name) for name in tools}
out['still there'] = len(held)
turn('Mine again', True); out['next own message'] = may()
turn('A message another process of the Engine runs', False); out['sent, no record'] = may()
viewer.set(object()); turn('A message another process of the Engine runs', False); out['sent through its queue'] = may(); viewer.set(None)
turn([{'type': 'text', 'text': 'look'}, {'type': 'image_url', 'image_url': {'url': 'x'}}], True); out['with an image'] = may()
# Asked in the person's Turn, a removal is not carried out by a Turn the Engine starts; their own next message still answers it.
mark(); turn('Remove the Writer', True); out['asked'] = call('remove')['removed']
mark(); turn('[ASYNC DELEGATION BATCH COMPLETE]', False); out['not answered by itself'] = [call('remove')['success'], len(held)]
mark(); turn('Yes', True); out['answered'] = [call('remove').get('removed'), len(held)]
# The right ends with its Turn, and a Turn whose start was not seen has none.
at = turn('Mine', True); module.presses.ended('s', 'another'); out['another Turn ended'] = may()
module.presses.ended('s', at); out['the Turn ended'] = may()
module.marks.mark('unseen', person, tools=['make']); out['unseen'] = json.loads(module.read_team({}, session_id='unseen'))['success']
print(json.dumps(out))
`;

test('in a private Conversation the team tools act only in a Turn a person\'s own message started, and otherwise have the Agent ask again', () => {
 const folder=mkdtempSync(join(tmpdir(),'own-turn-'));
 try {
  const ran=spawnSync('python3',['-c',script,join(root,'lib/engine/gtmworks-plugin'),join(folder,'data.db')],{encoding:'utf8'});
  assert.equal(ran.status,0,ran.stderr);
  const {says,...out}=JSON.parse(ran.stdout);
  assert.deepEqual(out,{'own message':true,'another message waiting':true,
   engine:{'a background command':[false,false],'a sub-agent':[false,false],'a Task':[false,false],'a goal':[false,false],'the words of the last message':[false,false],'words of any other kind':[false,false]},
   'still there':1,'next own message':true,'sent, no record':false,'sent through its queue':true,'with an image':true,
   asked:false,'not answered by itself':[false,1],answered:[true,0],'another Turn ended':true,'the Turn ended':false,unseen:false});
  for(const [tool,answer] of Object.entries(says)) {
   assert.equal(answer.success,false,tool);
   assert.match(answer.error,/what you were about to do/,tool);
   assert.match(answer.error,/ask(s)? for it again in a new message/,tool);
   assert.match(answer.error,/Do not call (it|this tool) again in this turn/,tool);
  }
 } finally { rmSync(folder,{recursive:true,force:true}); }
});
