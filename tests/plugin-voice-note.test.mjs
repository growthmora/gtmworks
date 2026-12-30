import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

// An Agent's voice note (#4567, voice_note.py), over the plugin's own Python with Hermes's speech played by the test: the
// words alone reach it, and what it answers is what the chat draws. docs/engine-probes/voice-and-reactions/ asks the same
// of the pinned Engine.
const out=(()=>{
 const ran=spawnSync('python3',['-c',String.raw`
import importlib.machinery, importlib.util, json, pathlib, sys, tempfile
sys.path.insert(0, 'lib/engine')
package = importlib.machinery.ModuleSpec('gtmworks_plugin', None, is_package=True)
package.submodule_search_locations = ['lib/engine/gtmworks-plugin']
sys.modules['gtmworks_plugin'] = importlib.util.module_from_spec(package)
voice = importlib.import_module('gtmworks_plugin.voice_note'); surface = importlib.import_module('gtmworks_plugin.surface')
folder = pathlib.Path(tempfile.mkdtemp()); elsewhere = pathlib.Path(tempfile.mkdtemp())
asked = []
def made(*names, at=folder):
    def speak(*args, **kwargs):
        asked.append([list(args), kwargs])
        paths = [at / name for name in names]
        for path in paths: path.write_bytes(b'ID3')
        return json.dumps({'success': True, 'file_path': str(paths[0]), 'file_paths': [str(one) for one in paths]})
    return speak
def failed(error): return lambda text: json.dumps({'success': False, 'error': error})
def broken(text): raise RuntimeError('/opt/data/secret')
def send(args, platform='tui', speak=made('tts_1.mp3')): return json.loads(voice.send(args, platform=platform, speak=speak, folder=lambda: str(folder)))
said = {
 'one': send({'text': 'Good morning'}), 'team': send({'text': 'صباح الخير'}, 'cli'), 'long': send({'text': 'long'}, speak=made('tts_2.part01.mp3', 'tts_2.part02.mp3')),
 'routine': send({'text': 'brief'}, 'cron'),
}
spoken = list(asked); asked.clear()
said['refused'] = [send(args) for args in ({'text': 'x', 'output_path': '/opt/data/x.mp3'}, {'text': 'x', 'speed': 2}, {'text': 'x', 'voice_id': 'other'}, {'text': ' '}, {'text': 3}, {}, None)]
said['nowhere'] = [send({'text': 'x'}, one) for one in ('api_server', 'subagent', '')]
said['asked_when_refused'] = len(asked)
said['outside'] = send({'text': 'x'}, speak=made('tts_3.mp3', at=elsewhere))
said['faults'] = [send({'text': 'x'}, speak=one) for one in (failed('No TTS provider available. Enable Edge TTS'), failed('ELEVENLABS_API_KEY not set'), failed('TTS generation failed (openai): 500 at /opt/data/x'), broken, lambda text: 'not json')]
surface.began('s1', 'cli'); during = surface.platform_of('s1'); surface.ended('s1')
print(json.dumps({'said': said, 'spoken': spoken, 'folder': str(folder), 'schema': voice.SCHEMA, 'platform': [during, surface.platform_of('s1')]}))
`],{encoding:'utf8'});
 assert.equal(ran.status,0,ran.stderr);
 return JSON.parse(ran.stdout);
})();

test('the words alone reach Hermes\'s speech, in Arabic and in English, so the voice and its speed are the saved ones',()=>{
 assert.deepEqual(out.spoken.slice(0,2),[[['Good morning'],{}],[['صباح الخير'],{}]]);
 assert.deepEqual(Object.keys(out.schema.parameters.properties),['text']);
});
test('a chat is answered with the sound\'s name, which the chat draws, and its path, for the Agent\'s own work; a Routine with the line that hands it over',()=>{
 const {one,team,long,routine}=out.said;
 assert.deepEqual([one.voice_note,team.voice_note,long.voice_note],[['tts_1.mp3'],['tts_1.mp3'],['tts_2.part01.mp3','tts_2.part02.mp3']]);
 assert.deepEqual([one.files,long.files],[[`${out.folder}/tts_1.mp3`],[`${out.folder}/tts_2.part01.mp3`,`${out.folder}/tts_2.part02.mp3`]]);
 assert.deepEqual(routine.lines,[`MEDIA:${out.folder}/tts_1.mp3`]);
});
test('a path, a speed or a voice from the Agent is refused before anything is spoken, and so is a place with no sound',()=>{
 for(const answer of [...out.said.refused,...out.said.nowhere]) assert.equal(answer.success,false);
 assert.match(out.said.refused[0].error,/a path, a voice or a speed is not taken/);
 assert.equal(out.said.asked_when_refused,0);
});
test('a sound outside the profile\'s audio folder is no voice note',()=>assert.equal(out.said.outside.success,false));
test('a voice that is not set up, or fails, is one plain line that sends the Agent to answer in writing, with nothing of the Engine in it',()=>{
 const [none,key,...rest]=out.said.faults;
 for(const answer of [none,key]) assert.match(answer.error,/^No voice is set up for you/);
 for(const answer of rest) assert.match(answer.error,/^The voice did not answer/);
 for(const {success,error} of out.said.faults) { assert.equal(success,false); assert.match(error,/answer in writing\.$/); assert.doesNotMatch(error,/\n|\/opt|_KEY|TTS/); }
});
test('the place a turn is read is known while it runs, and let go at its end',()=>assert.deepEqual(out.platform,['cli','']));
test('the Agent is told to send one only when a person asks or its instructions say so',()=>assert.match(out.schema.description,/Only when a person asks for one or your instructions say so/));
