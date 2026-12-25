import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

// #5081: which messages of a Team chat wait for a person's answer now, as gtmworks's plugin keeps them from the Engine's own
// hooks (waiting.py). The plugin's Python on real SQLite files, with a stand-in of the Engine's store whose sessions are a
// line; docs/engine-probes/waiting-prompts.md asks the same of the pinned Engine.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const script=String.raw`
import contextlib, importlib, json, pathlib, sqlite3, sys, types
package = types.ModuleType('gtmworks_plugin'); package.__path__ = [sys.argv[1]]; sys.modules['gtmworks_plugin'] = package
root = pathlib.Path(sys.argv[2])
for name in ('plugins', 'plugins.plugin_storage'): sys.modules[name] = types.ModuleType(name)
sys.modules['plugins.plugin_storage'].plugin_db = lambda name: sqlite3.connect(root / 'data.db')
waiting = importlib.import_module('gtmworks_plugin.waiting')
session_store = importlib.import_module('gtmworks_plugin.session_store')
state = sqlite3.connect(root / 'state.db')
state.execute('CREATE TABLE messages (id INTEGER PRIMARY KEY, session_id TEXT, role TEXT, content TEXT, platform_message_id TEXT)')
def said(session, role, words, uid=None):
    state.execute('INSERT INTO messages (session_id, role, content, platform_message_id) VALUES (?, ?, ?, ?)', (session, role, words, uid)); state.commit()
next_of = {}
class Held:
    def tip(self, session): return self.tip(next_of[session]) if session in next_of else session
    def lineage(self, session): return [*[old for old, new in next_of.items() if new == session], session]
    @contextlib.contextmanager
    def reading(self): yield state
session_store.acquire = lambda home=None: Held(); session_store.release = lambda held: None
hooks = {}
waiting.register(types.SimpleNamespace(register_hook=lambda name, call: hooks.setdefault(name, call)))
def opens(session, kind, prompt): hooks['on_session_prompt'](session_id=session, kind=kind, prompt_id=prompt, execution_generation=3, params={'question': 'Which price?'}, new_field=1)
def settles(prompt): hooks['on_session_prompt_settled'](session_id='x', kind='clarify', prompt_id=prompt, execution_generation=3, reason='settled')
out = {'none': waiting.now()}
said('chat', 'user', 'What is the price?', 'bot:aaaaaaaaaaaaaaaa1'); said('chat', 'assistant', ''); said('chat', 'tool', 'read')
opens('chat', 'clarify', 'p1'); opens('chat', 'clarify', 'p1'); out['asked'] = waiting.now()
opens('chat', 'secret', 'p2'); opens('private', 'approval', 'p3')
said('routine', 'user', 'Every Monday'); opens('routine', 'approval', 'p4'); out['not kept'] = waiting.now()
settles('p1'); settles('never'); out['settled'] = waiting.now()
# The session was compacted in the middle of its Turn: it goes on in another of its line, with rows no message came as.
next_of['chat'] = 'chat-2'; said('chat-2', 'user', '[CONTEXT COMPACTION]'); opens('chat-2', 'approval', 'p5'); out['compacted'] = waiting.now(); settles('p5')
said('chat-2', 'user', 'And in Cairo?', 'bot:bbbbbbbbbbbbbbbb2'); opens('chat', 'approval', 'p6'); out['next'] = waiting.now()
kept = sqlite3.connect(root / 'data.db'); out['words'] = 'price' in json.dumps(kept.execute('SELECT * FROM open_prompts').fetchall())
kept.execute('UPDATE open_prompts SET opened = opened - 86401'); kept.commit(); out['a day later'] = waiting.now()
print(json.dumps(out))
`;

test('a Team chat\'s message waits for as long as its question or Permission request is open, and nothing asked is kept',()=>{
 const folder=mkdtempSync(join(tmpdir(),'waiting-'));
 try {
  const ran=spawnSync('python3',['-c',script,plugin,folder],{encoding:'utf8'});
  assert.equal(ran.status,0,ran.stderr);
  const first={prompt:'p1',delivery:'aaaaaaaaaaaaaaaa1'};
  assert.deepEqual(JSON.parse(ran.stdout),{none:[],asked:[first],'not kept':[first],settled:[],compacted:[{prompt:'p5',delivery:'aaaaaaaaaaaaaaaa1'}],
   next:[{prompt:'p6',delivery:'bbbbbbbbbbbbbbbb2'}],words:false,'a day later':[]});
 } finally { rmSync(folder,{recursive:true,force:true}); }
});
