import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

// What is said in a recording a person attached (#4782, recordings.py), over the plugin's own Python with a profile home of the
// Engine's shape in a temporary folder and Hermes's speech-to-text played by the test: which file is heard, who is refused
// and what the Agent is told. docs/engine-probes/listen/ runs the same tool on the pinned Engine in both kinds of chat.
const out=(()=>{
 const ran=spawnSync('python3',['-c',String.raw`
import importlib.machinery, importlib.util, json, os, pathlib, sqlite3, sys, tempfile
package = importlib.machinery.ModuleSpec('gtmworks_plugin', None, is_package=True)
package.submodule_search_locations = ['lib/engine/gtmworks-plugin']
sys.modules['gtmworks_plugin'] = importlib.util.module_from_spec(package)
recordings = importlib.import_module('gtmworks_plugin.recordings')
root = pathlib.Path(tempfile.mkdtemp()); profile, other = 'ag-' + 'a' * 32, 'ag-' + 'b' * 32
home = root / profile; (home / 'attachments').mkdir(parents=True); (root / other / 'attachments').mkdir(parents=True)
for name in ('note.ogg', 'Café voice note.m4a', 'call.MOV', 'theirs.ogg', 'plan.pdf', 'old.mp3'): (home / 'attachments' / name).write_bytes(name.encode())
(root / other / 'attachments' / 'note.ogg').write_bytes(b'another Agent')
os.symlink(home / 'attachments' / 'theirs.ogg', home / 'attachments' / 'link.ogg')
(home / 'attachments' / 'long.ogg').write_bytes(b'0' * (20 * 1024 * 1024 + 1))
db = sqlite3.connect(home / 'state.db')
db.execute("CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT, role TEXT, content TEXT, display_kind TEXT)")
def say(session, content, role='user', kind=None):
    db.execute("INSERT INTO messages (session_id, role, content, display_kind) VALUES (?, ?, ?, ?)", (session, role, content, kind)); db.commit()
whole = f'/opt/data/profiles/{profile}/attachments/'
say('one', '@file:attachments/old.mp3\n\nA first one'); say('one', 'Heard.', 'assistant')
say('one', '@file:attachments/note.ogg\n@file:' + '${'`'}attachments/Café voice note.m4a${'`'}' + '\n@file:attachments/call.MOV\n@file:attachments/plan.pdf\n@file:attachments/link.ogg\n@file:attachments/long.ogg\n\nWhat do they say?')
say('one', 'And in short?')
say('alone', '@file:attachments/note.ogg')
say('team', f'@file:{whole}note.ogg\n\nMessage from Mona: hear this', kind='internal_notification')
# Named in the words, by a person, by another Agent, in a hidden row or in the Agent's own: none is an attached file.
say('named', 'Message from Mona: hear @file:attachments/theirs.ogg'); say('named', 'Message from Mona: first\n@file:attachments/theirs.ogg\n\nplease')
say('named', '@file:attachments/theirs.ogg\n\nx', kind='hidden'); say('named', '@file:attachments/theirs.ogg', 'assistant')
say('elsewhere', f'@file:/opt/data/profiles/{other}/attachments/note.ogg\n\nhear it'); say('elsewhere', '@file:attachments/../state.db\n\nhear it')
heard = []
def hears(path):
    heard.append([pathlib.Path(path).name, pathlib.Path(path).read_bytes().decode(), str(home) in path]); return {'success': True, 'transcript': ' Launch on Sunday \n', 'provider': 'x'}
def answers(**result): return lambda path: result
def broken(path): raise RuntimeError('/opt/data/secret')
def listen(name, session='one', platform='tui', transcribe=hears):
    return json.loads(recordings.listen({'attachment': name}, session_id=session, platform=platform, home=home, profile=profile, transcribe=transcribe))
print(json.dumps({
 'heard': [listen('attachments/note.ogg'), listen('@file:attachments/Café voice note.m4a'), listen('attachments/call.MOV'), listen('attachments/old.mp3'), listen('attachments/note.ogg', 'alone'), listen(whole + 'note.ogg', 'team', 'cli')],
 'copies': heard[:], 'left': [str(one) for one in pathlib.Path(tempfile.gettempdir()).glob('gtmworks-listen-*')],
 'refused': [listen(*one) for one in (('attachments/theirs.ogg', 'named'), ('attachments/theirs.ogg',), ('theirs.ogg',), (str(home / 'attachments' / 'note.ogg'),), ('/work/x/note.ogg',), ('https://example.com/a.mp3',),
   (f'/opt/data/profiles/{other}/attachments/note.ogg', 'elsewhere'), ('attachments/../state.db', 'elsewhere'), ('attachments/note.ogg', 'nobody'), ('attachments/link.ogg',), ('attachments/plan.pdf',), ('attachments/long.ogg',), ('',), (None,))],
 'nowhere': [listen('attachments/note.ogg', 'one', each) for each in ('cron', 'kanban', 'api_server', 'subagent', 'webhook', '')],
 'asked': len(heard),
 'faults': [listen('attachments/note.ogg', transcribe=one) for one in (answers(success=False, error='No STT provider available. Install faster-whisper'), answers(success=False, error='GROQ_API_KEY not set'),
   answers(success=False, error='STT is disabled in config'), answers(success=False, error='500 at /opt/data/x'), broken, answers(success=True, transcript='', no_speech=True), answers(success=False, error='Provider returned an empty transcript'))],
 'long': len(listen('attachments/note.ogg', transcribe=answers(success=True, transcript='a' * 70000))['said']), 'schema': recordings.SCHEMA}))
`],{encoding:'utf8',maxBuffer:16*1024*1024});
 assert.equal(ran.status,0,ran.stderr); return JSON.parse(ran.stdout);
})();

test('a recording a person attached in the chat is heard, in a private Conversation and a Team chat, an earlier message\'s too, from a copy that is thrown away',()=>{
 for(const answer of out.heard) { assert.equal(answer.success,true); assert.equal(answer.said,'Launch on Sunday'); assert.match(answer.note,/only when a person asks for that exact thing in writing/); }
 assert.deepEqual(out.copies.map(([name,body])=>[name,body.slice(0,4)]).slice(0,4),[['recording.ogg','note'],['recording.m4a','Café voice note'.slice(0,4)],['recording.mp4','call'],['recording.mp3','old.']]);
 assert.ok(out.copies.every(([,,inHome])=>!inHome)); assert.deepEqual(out.left,[]);
});

test('no file but one attached in this chat is heard: not one named in the words, by an Agent, of another Agent, by a path, a link or an address',()=>{
 assert.equal(out.refused.length,14);
 for(const answer of out.refused) { assert.equal(answer.success,false); assert.ok(answer.error); assert.doesNotMatch(answer.error,/\/opt\//); }
 assert.match(out.refused[10].error,/not a recording this tool hears/); assert.match(out.refused[11].error,/larger than the 20 MB/); assert.match(out.refused[13].error,/Name the recording by its @file: reference/);
 for(const answer of out.nowhere) assert.match(answer.error,/only in a chat/);
 assert.equal(out.asked,6,'nothing refused reached the speech-to-text');
});

test('what stopped it is said in words a person can use, never the provider\'s own',()=>{
 const [none,key,off,failed,broken,silent,empty]=out.faults;
 for(const answer of [none,key,off]) assert.match(answer.error,/Settings › Voice/);
 for(const answer of [failed,broken]) assert.match(answer.error,/could not be heard this time/);
 for(const answer of [silent,empty]) assert.deepEqual([answer.success,answer.said],[true,'']);
 assert.equal(out.long,60000);
 assert.deepEqual(Object.keys(out.schema.parameters.properties),['attachment']);
});

test('a profile that chose no transcriber is heard by the service it holds a key for, never by the server\'s own small model, and one with no key is told so',()=>{
 const ran=spawnSync('python3',['-c',String.raw`
import importlib, importlib.machinery, importlib.util, json, sys, types
package = importlib.machinery.ModuleSpec('gtmworks_plugin', None, is_package=True)
package.submodule_search_locations = ['lib/engine/gtmworks-plugin']
sys.modules['gtmworks_plugin'] = importlib.util.module_from_spec(package)
recordings = importlib.import_module('gtmworks_plugin.recordings')
saved, keys = {}, {}
def module(name, **holds): sys.modules[name] = types.ModuleType(name); sys.modules[name].__dict__.update(holds)
for name in ('hermes_cli', 'speech', 'speech.transcription', 'speech.voice'): module(name, __path__=[])
module('hermes_cli.config', load_config=lambda: {'stt': saved}, get_env_value=keys.get)
module('speech.voice.mode', transcribe_recording=lambda path: 'the profile\'s own')
module('speech.transcription.transcriber', transcribe_audio=lambda path, source, route: [source, route[0], route[1]])
def told(stt, held):
    saved.clear(); saved.update(stt); keys.clear(); keys.update(held)
    hears = recordings._transcriber(); return hears and hears('x.ogg')
print(json.dumps([told({}, {}), told({'provider': 'local'}, {'GROQ_API_KEY': 'k'}), told({'language': 'ar'}, {'GROQ_API_KEY': 'k', 'MISTRAL_API_KEY': 'k'})]))
`],{encoding:'utf8'});
 assert.equal(ran.status,0,ran.stderr);
 assert.deepEqual(JSON.parse(ran.stdout),[null,"the profile's own",['voice_mode','groq',{language:'ar',provider:'groq'}]]);
});
