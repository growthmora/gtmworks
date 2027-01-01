import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// An Agent attaches a picture for its sub-agent by its path in the work sandbox, which Hermes reads on the Engine's own disk:
// it was not there, and the sub-agent started on the words alone (gtmworks-plugin/helper_images.py). The hook runs here on a
// real work folder, with stand-ins for Hermes's picture cache; scripts/check-engine-commands.py asks the pinned Engine's.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const script=String.raw`
import importlib.util, json, os, pathlib, sys, time, types

plugin, root = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
work, home = root / 'work', root / 'profiles' / ('ag-' + 'a' * 32)
cache = home / 'cache' / 'images'
os.environ['GTMWORKS_WORK_FOLDER'] = str(work)
def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
    return module
def kept(data, ext='.jpg'):
    if not data.startswith(b'\x89PNG'):
        raise ValueError('Refusing to cache non-image data')
    cache.mkdir(parents=True, exist_ok=True)
    path = cache / ('img_0' + ext)
    path.write_bytes(data)
    return str(path)
def swept(folder, pattern, seconds):
    for path in pathlib.Path(folder).glob(pattern):
        if path.stat().st_mtime < time.time() - seconds:
            path.unlink()
stub('hermes_cli', profiles=stub('hermes_cli.profiles')); stub('hermes_cli.config', read_user_config_raw=lambda path: {}, load_config_readonly=lambda: {})
stub('hermes_constants', get_hermes_home=lambda: home); stub('utils', unlink_files_older_than=swept)
stub('gateway'); stub('gateway.platforms'); stub('gateway.platforms.base', cache_image_from_bytes=kept)
spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec); sys.modules['gtmworks'] = module; spec.loader.exec_module(module)

def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True); path.write_bytes(data)
    return path
one, two = b'\x89PNG one', b'\x89PNG two'
write(work / 'ag' / 'Łódź chart.png', one); write(work / 'ag' / 'two.png', two); write(work / 'ag' / 'notes.png', b'words')
secret = write(root / 'secret.png', b'\x89PNG secret')
(work / 'ag' / 'out.png').symlink_to(secret); (work / 'out').symlink_to(root)
sent = write(cache / 'img_sent.png', b'\x89PNG sent')
def call(args):
    before = json.dumps(args)
    said = module._pre_tool_call(tool_name='delegate_task', args=args, session_id='s', task_id='t')
    assert json.dumps(args) == before, 'the call the Agent wrote is changed in place'
    return said
def read(images):
    return [[pathlib.Path(one).read_bytes().decode('latin1'), pathlib.Path(one).parent == cache, pathlib.Path(one).name] for one in images]
said, a, b = {}, '/work/ag/Łódź chart.png', '/work/ag/two.png'
given = call({'goal': 'Review it', 'images': [a, b]})
said['one'] = [given['action'], sorted(given['args']), read(given['args']['images'])]
given = call({'tasks': [{'goal': 'Review the first', 'images': [a]}, {'goal': 'No picture'}, {'goal': 'Review both', 'group': 'g', 'images': [b, a]}]})
tasks = given['args']['tasks']
said['several'] = [given['action'], sorted(given['args']), [read(task.get('images', [])) for task in tasks], [{key: task[key] for key in task if key != 'images'} for task in tasks]]
said['written as text'] = read(call({'tasks': json.dumps([{'goal': 'Review it', 'images': b}])})['args']['tasks'][0]['images'])
said['copies'] = len(list(cache.glob('helper_*')))
plain = ['https://example.com/a.png', 'data:image/png;base64,AAAA', str(sent)]
said['as written'] = [call(args) for args in ({'goal': 'x'}, {'goal': 'x', 'images': plain}, {'tasks': [{'goal': 'x', 'images': plain}]}, {'tasks': 'no list'},
                                             {'action': 'stop', 'subagent_id': '1', 'images': ['/work/ag/gone.png']}, {'goal': 'x', 'images': [5]})]
said['mixed'] = call({'goal': 'x', 'images': [plain[0], b]})['args']['images'][0]
said['refused'] = [call(args) for args in ({'goal': 'x', 'images': [a, '/work/ag/gone.png']}, {'tasks': [{'goal': 'x', 'images': ['/work/ag/out.png']}]},
                                          {'goal': 'x', 'images': ['/work/out/secret.png']}, {'goal': 'x', 'images': ['/work/../secret.png']}, {'goal': 'x', 'images': ['/work/ag/notes.png']},
                                          {'goal': 'x', 'images': ['/tmp/shot.png']}, {'goal': 'x', 'images': ['two.png']})]
old = time.time() - 25 * 3600
for path in cache.iterdir():
    os.utime(path, (old, old))
call({'goal': 'x', 'images': [b]})
said['a day later'] = sorted(path.name.split('_')[-1] for path in cache.iterdir())
print(json.dumps(said))
`;
const folder=mkdtempSync(join(tmpdir(),'helper-images-'));
const ran=spawnSync('python3',['-c',script,plugin,folder],{encoding:'utf8'});
rmSync(folder,{recursive:true,force:true});
const said=ran.status===0?JSON.parse(ran.stdout):{};
const copyOf=(bytes,name,found)=>{ assert.equal(found[0],bytes); assert.ok(found[1],'in the profile’s own picture cache'); assert.match(found[2],name); };
const first=found=>copyOf('\x89PNG one',/^helper_[0-9a-f]+_Łódź-chart\.png$/,found), second=found=>copyOf('\x89PNG two',/^helper_[0-9a-f]+_two\.png$/,found);

test('a picture of the work folder reaches the sub-agent, in the one-task and the several-tasks form',()=>{
  assert.equal(ran.status,0,ran.stderr);
  const [action,keys,images]=said.one;
  assert.deepEqual([action,keys,images.length],['modify',['images'],2]); first(images[0]); second(images[1]);
  const [several,changed,tasks,rest]=said.several;
  assert.deepEqual([several,changed,tasks.map(one=>one.length)],['modify',['tasks'],[1,0,2]]);
  first(tasks[0][0]); second(tasks[2][0]); first(tasks[2][1]);
  assert.deepEqual(rest,[{goal:'Review the first'},{goal:'No picture'},{goal:'Review both',group:'g'}],'the rest of each task is as the Agent wrote it');
  second(said['written as text'][0]);
});

test('a web address, a data address and a picture the Engine has go on as written, and so does a call with none to read',()=>{
  assert.deepEqual(said['as written'],Array(6).fill(null));
  assert.equal(said.mixed,'https://example.com/a.png');
});

test('a picture that cannot be read stops the call and is named: missing, a link out, no picture, or not in the work folder',()=>{
  const names=['/work/ag/gone.png','/work/ag/out.png','/work/out/secret.png','/work/../secret.png','/work/ag/notes.png','/tmp/shot.png','two.png'];
  assert.deepEqual(said.refused.map(one=>one.action),names.map(()=>'block'));
  for(const [index,name] of names.entries()) assert.ok(said.refused[index].message.includes(`: ${name}. `),said.refused[index].message);
});

test('the same picture is kept once, and a copy older than a day goes when the next picture is put there',()=>{
  assert.equal(said.copies,2);
  assert.deepEqual(said['a day later'],['sent.png','two.png'],'a picture a person sent is not the plugin’s to remove');
});
