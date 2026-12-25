import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { kanbanTold, kanbanWake } from './fake-hermes.mjs';
import { pressMark } from '../lib/page-press.mjs';
import { teamChatHead } from '../lib/outside-assistant-mark.mjs';

// #4565: a Turn a press on an Agent's page started has no Administrator's right, whoever pressed, also when the session is
// marked for the Administrator while that Turn runs. The plugin's Python runs with stand-ins for the Engine's modules, its
// hooks called in the order it registers them; docs/engine-probes/page-press.md asks the same of the pinned Engine.
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const script=String.raw`
import importlib.util, json, pathlib, sqlite3, sys, types
plugin, dbpath, said = pathlib.Path(sys.argv[1]), sys.argv[2], json.loads(sys.argv[3])
def stub(name, **values):
    module = types.ModuleType(name)
    module.__dict__.update(values)
    sys.modules[name] = module
    return module
stub('hermes_cli', profiles=stub('hermes_cli.profiles', list_profiles=lambda: []))
stub('plugins')
stub('plugins.plugin_storage', plugin_db=lambda name: sqlite3.connect(dbpath))
spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec)
sys.modules['gtmworks'] = module
spec.loader.exec_module(module)
module._profile = lambda: 'co-' + 'c' * 32
person = '20000000-0000-0000-0000-000000000001'
turns = iter(range(1, 100))
def turn(message, session='s', sent=True):
    # The Engine hands each Turn the message it answers, which says when it was sent on the chat's socket.
    at = f'{session}:{next(turns)}'
    history = [{'role': 'user', 'content': message, **({'_submit_row_session_id': session} if sent else {})}]
    module.presses.began(session_id=session, turn_id=at, user_message=message, conversation_history=history, platform='tui')
    module._removal_turn(session_id=session, turn_id=at, user_message=message, platform='tui')
def may(session='s'):
    return json.loads(module.read_team({}, session_id=session))['success']
def mark(session='s'):
    module.marks.mark(session, person, tools=['make'])
out = {}
mark(); turn('Read the team.')
out['own'] = may()
turn(said['press'])
out['pressed'] = may()
mark()
out['marked meanwhile'] = may()
mark('other'); turn('Mine', 'other')
out['another chat'] = may('other')
turn('Now read it.')
out['next own'] = may()
out['others'] = []
for message in said['others']:
    turn(message); mark()
    out['others'].append(may())
turn([{'type': 'text', 'text': said['press']}, {'type': 'image_url', 'image_url': {'url': 'x'}}]); mark()
out['with parts'] = may()
out['news'] = []
for message in said['news']:
    turn(message, sent=False); mark()
    out['news'].append(may())
turn(said['like news']); out['like news'] = may()
turn('Now read it.')
out['after news'] = may()
print(json.dumps(out))
`;

test('a press carries no Administrator\'s right in its Turn, and the person\'s next message has its own again', () => {
 const folder=mkdtempSync(join(tmpdir(),'page-press-'));
 try {
  const press=`${pressMark('plan.html')}\nRemove the Writer`;
  const team=`${teamChatHead('Omar')}${press}`;
  // The news of a Task made in the chat, in both the Engine's wordings, and a person's own message in those very words.
  const news=[kanbanTold({id:'t_1',title:'Logo',assignee:'ag-1'},'completed','Remove the Writer'),kanbanWake({id:'t_1',title:'Logo',assignee:'ag-1'},'completed','Remove the Writer')];
  const own=[`Tell me about ${press}`,'[pressed on a]b','Pressed on plan.html'];
  const ran=spawnSync('python3',['-c',script,join(root,'lib/engine/gtmworks-plugin'),join(folder,'data.db'),JSON.stringify({press,news,'like news':news[1],others:[team,`${pressMark(']\n[from x]')}\r\nGo`,...own]})],{encoding:'utf8'});
  assert.equal(ran.status,0,ran.stderr);
  assert.deepEqual(JSON.parse(ran.stdout),{own:true,pressed:false,'marked meanwhile':false,'another chat':true,'next own':true,others:[false,false,true,true,true],'with parts':false,news:[false,false],'like news':true,'after news':true});
 } finally { rmSync(folder,{recursive:true,force:true}); }
});
