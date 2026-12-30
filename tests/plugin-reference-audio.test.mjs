import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Off the local terminal backend Hermes reads a video's reference images and videos out of the work sandbox, and refuses a
// path in `reference_audio_urls`. gtmworks's plugin reads the audio with the same reader, ahead of Hermes's own check
// (gtmworks-plugin/reference_audio.py). Its Python runs here with stand-ins for the Engine's modules.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const script=String.raw`
import importlib.util, json, pathlib, sys, types

def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
    return module

checked, read, local = [], [], [False]
class ImageResolutionError(Exception):
    pass
async def resolve(source, task_id, *, permitted=('image',)):
    if source.startswith(('http://', 'https://', 'data:')):
        return source
    read.append([source, task_id, list(permitted)])
    if 'missing' in source:
        raise ImageResolutionError('not found')
    return 'data:audio/wav;base64,AAAA'
def run(coroutine):
    try:
        coroutine.send(None)
    except StopIteration as done:
        return done.value
def hermes(media, task_id):
    checked.append([list(media.get('reference_audio_urls') or []), task_id])
    return None

video = stub('tools.video_generation_tool', _confine_reference_media=hermes)
stub('tools', video_generation_tool=video)
stub('tools.context', run_async=run)
stub('tools.image_source', ImageResolutionError=ImageResolutionError, resolve_local_source_to_data_url=resolve,
     _is_local_terminal_backend=lambda: local[0])
spec = importlib.util.spec_from_file_location('reference_audio', pathlib.Path(sys.argv[1]) / 'reference_audio.py')
reference_audio = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reference_audio)

def call(*audios):
    checked.clear(); read.clear()
    media = {'reference_audio_urls': list(audios)} if audios else {}
    answer = video._confine_reference_media(media, 'task')
    return {'answer': json.loads(answer) if answer else None, 'read': list(read), 'checked': list(checked), 'media': media}

reference_audio.register()
once = video._confine_reference_media
reference_audio.register()
said = {'once': video._confine_reference_media is once and once is not hermes}
said['path'] = call('/work/a/voice.wav', 'https://example.com/b.mp3')
said['missing'] = call('/work/a/missing.wav')
said['none'] = call()
local[0] = True
said['local'] = call('/work/a/voice.wav')
print(json.dumps(said))
`;

test('a video\'s reference audio that is a file in the work sandbox is read for the provider',()=>{
 const run=spawnSync('python3',['-c',script,plugin],{encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);
 const said=JSON.parse(run.stdout);
 assert.equal(said.once,true);
 // A path is read as audio for this call's task, a URL is left as it is, and Hermes's own check still runs.
 assert.deepEqual(said.path.read,[['/work/a/voice.wav','task',['audio']]]);
 assert.deepEqual(said.path.media.reference_audio_urls,['data:audio/wav;base64,AAAA','https://example.com/b.mp3']);
 assert.deepEqual(said.path.checked,[[said.path.media.reference_audio_urls,'task']]);
 assert.equal(said.path.answer,null);
 // A file the reader refuses ends the call with its path and why, and nothing goes on.
 assert.deepEqual(said.missing.answer,{error:'Could not read the reference audio /work/a/missing.wav: not found'});
 assert.deepEqual(said.missing.checked,[]);
 // A call with no audio, and an Engine whose terminal is its own machine, are as Hermes has them.
 assert.deepEqual(said.none.read,[]);
 assert.deepEqual(said.none.checked,[[[],'task']]);
 assert.deepEqual(said.local.read,[]);
 assert.deepEqual(said.local.media.reference_audio_urls,['/work/a/voice.wav']);
});
