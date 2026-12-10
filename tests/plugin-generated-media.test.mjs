import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// #2396: an image or video Hermes's own image_generate/video_generate makes stays in the profile's cache on the Engine's
// disk, which the Agent's terminal, file tools and Apps in the work sandbox cannot read; and the install keeps the ssh
// backend's file sync off (scripts/engine-managed.yml, #393). The plugin's transform_tool_result hook copies that one file
// into the Agent's own folder of the work folder through the Library's own upload (library.py), and names the work folder's
// path in Hermes's own agent_visible_image field; Hermes's post_tool_call is observer-only. A copy that
// fails leaves the result as Hermes gave it, with one line saying the file is not in the work folder. The plugin's Python
// runs on a real profile home and work folder, with `sh -c` standing in for ssh and stand-ins for the Engine's modules.
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const plugin=join(root,'lib/engine/gtmworks-plugin');
const script=String.raw`
import asyncio, importlib.util, json, pathlib, shlex, subprocess, sys, threading, time, types

plugin = pathlib.Path(sys.argv[1])
root = pathlib.Path(sys.argv[2])
work = pathlib.Path(sys.argv[3])
work.mkdir()
profile = 'ag-' + 'a' * 32
home = root / 'profiles' / profile
images = home / 'cache' / 'generated' / 'images'
videos = home / 'cache' / 'generated' / 'videos'
for folder in (images, videos, home / 'memories'):
    folder.mkdir(parents=True)
image = images / 'openai_codex_20261209_133807.png'
video = videos / 'openrouter_20261209_133807.mp4'
stopped_image = images / 'openai_codex_20261209_133900.png'
image.write_bytes(b'\x89PNG\r\n\x1a\n' + b'image')
video.write_bytes(b'\x00\x00\x00\x18' + b'video')
stopped_image.write_bytes(b'\x89PNG\r\n\x1a\n' + b'stopped')
memory = home / 'memories' / 'MEMORY.md'
memory.write_text('another profile\'s note', encoding='utf-8')

def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
    return module

stub('hermes_cli', profiles=stub('hermes_cli.profiles'))
settings = {'plugins': {'hook_callback_timeout': 10}}
stub('hermes_cli.config', read_user_config_raw=lambda path: {}, load_config_readonly=lambda: settings)
stub('hermes_constants', get_hermes_home=lambda: home)
stub('utils')

spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec)
sys.modules['gtmworks'] = module
spec.loader.exec_module(module)
module.generated.WORK = str(work)
said = {'deadline': module.generated._deadline()}
settings['plugins']['hook_callback_timeout'] = -5
said['deadline_negative'] = module.generated._deadline()
settings['plugins']['hook_callback_timeout'] = 0
said['deadline_zero'] = module.generated._deadline()
settings['plugins']['hook_callback_timeout'] = 0.05
said['deadline_tiny'] = module.generated._deadline()
# The copies below that must succeed get a long hook deadline, so a starved runner cannot cut them (#2472); the 10 above is
# only what the deadline arithmetic is read at.
settings['plugins']['hook_callback_timeout'] = 120
real_dial = module.generated.library._dial

async def sandbox(target, timeout=None):
    return ['sh', '-c']

async def stopped(target, timeout=None):
    return ['false']

module.generated.library._dial = sandbox

def hooked(tool, result):
    return module._transform_tool_result(tool_name=tool, result=result)

def made(field, path):
    return json.dumps({'success': True, field: str(path), 'host_image': str(path),
                       'agent_visible_image': '/home/pn/.hermes/cache/generated/images/' + path.name,
                       'model': 'gpt-image-2'}, indent=2)

said.update({'image_engine': str(image), 'video_engine': str(video)})
image_result = made('image', image)
said['image'] = hooked('image_generate', image_result)
said['image_again'] = hooked('image_generate', said['image'])
said['video'] = hooked('video_generate', made('video', video))
module.generated.library._dial = stopped
said['stopped_before'] = made('image', stopped_image)
said['stopped'] = hooked('image_generate', said['stopped_before'])
module.generated.library._dial = sandbox
said['outside'] = hooked('image_generate', made('image', memory))
said['failed'] = hooked('image_generate', json.dumps({'success': False, 'image': None, 'error': 'no key'}))

# A deadline is proved by what it cut, never by how long the cut took: a runner that pauses this process for a few
# milliseconds (the deadline below is 25 ms) must not fail the case (#2472). Each stall waits on the test's own event, so
# the only way the hook can come back while it is still held is the hook's own deadline.
release = threading.Event()
stall_ended = threading.Event()

def slow_engine(target):
    try:
        release.wait(30)
    finally:
        stall_ended.set()
    raise RuntimeError('the workspace never answered')

settings['plugins']['hook_callback_timeout'] = 0.05
module.generated.library._dial = real_dial
module.generated.library._engine = slow_engine
said['slow_before'] = made('image', stopped_image)
# What the dial is given to wait is read, not timed: the copy hands the dial what is left of the configured deadline, and
# library._dial joins its thread for exactly that, so a deadline of one second, or a join of one, shows here.
joined = []
real_join = threading.Thread.join

def recording_join(self, timeout=None):
    joined.append(timeout)
    return real_join(self, timeout)

threading.Thread.join = recording_join
try:
    said['slow'] = hooked('image_generate', said['slow_before'])
finally:
    threading.Thread.join = real_join
said['slow_joined'] = joined
said['slow_still_held'] = not stall_ended.is_set()
release.set()

# A script's shell and its child, as pids it writes whole (renamed into place) when it has started, then waits on the child.
def hold_script(pids):
    return f'sleep 30 & printf "%s %s" "$$" "$!" > {shlex.quote(str(pids))}.part && mv {shlex.quote(str(pids))}.part {shlex.quote(str(pids))}; wait'

def alive(pid):
    shown = subprocess.run(['ps', '-o', 'stat=', '-p', str(pid)], capture_output=True, text=True).stdout.strip()
    return bool(shown) and not shown.startswith('Z')

def members_of(pids):
    return pids.read_text().split() if pids.exists() else []

def leftover(members):
    # SIGKILL is delivered at once but the processes leave the table a moment later, so wait for it a little.
    settle = time.monotonic() + 10
    while any(alive(int(pid)) for pid in members) and time.monotonic() < settle:
        time.sleep(0.01)
    return [pid for pid in members if alive(int(pid))]

# The hook's deadline cuts a slow sandbox script and the result gets the failure line. The deadline is 25 ms, so whether the
# script had started by then depends on the runner: nothing here counts on it, and what did start must be gone.
hook_pids = root / 'hook-script-pids'

async def slow_upload(profile, folder, name, size, chunks, timeout=120, **kwargs):
    await module.generated.library._run(['sh', '-c'], hold_script(hook_pids), timeout=timeout)

async def folders_there(*args, **kwargs):
    return None

module.generated.library._dial = sandbox
module.generated.library.make = folders_there
module.generated.library.upload = slow_upload
said['script_before'] = made('image', stopped_image)
said['script'] = hooked('image_generate', said['script_before'])
said['script_hook_alive'] = leftover(members_of(hook_pids))

# The kill itself, with no clock in it: the script runs until it has written its pids, however long a busy runner takes,
# and is then stopped the way the deadline stops it (library._run kills the script's whole session on any exit).
tree_pids = root / 'tree-pids'

async def stop_a_running_script():
    running = asyncio.ensure_future(module.generated.library._run(['sh', '-c'], hold_script(tree_pids), timeout=120))
    until = time.monotonic() + 120
    while len(members_of(tree_pids)) != 2 and time.monotonic() < until:
        await asyncio.sleep(0.01)
    said['script_started'] = len(members_of(tree_pids)) == 2
    running.cancel()
    try:
        await running
    except asyncio.CancelledError:
        pass

asyncio.run(stop_a_running_script())
said['script_alive'] = leftover(members_of(tree_pids))

# The same, when the deadline lands while the process is being started: the spy cuts the call just after the process is
# forked and before asyncio has answered the start, the moment a busy runner can take the deadline to (#2472). The start
# must finish and the script's session be stopped, or its children run on after the caller was told the copy failed.
start_pids = root / 'start-pids'
real_spawn = asyncio.create_subprocess_exec
started = []
cut = {}

async def spy(*args, **kwargs):
    asyncio.get_running_loop().call_soon(cut['running'].cancel)
    process = await real_spawn(*args, **kwargs)
    started.append(process)
    return process

async def cut_while_starting():
    asyncio.create_subprocess_exec = spy
    try:
        cut['running'] = asyncio.ensure_future(module.generated.library._run(['sh', '-c'], hold_script(start_pids), timeout=120))
        try:
            await cut['running']
        except asyncio.CancelledError:
            pass
    finally:
        asyncio.create_subprocess_exec = real_spawn

asyncio.run(cut_while_starting())
said['start_cut_started'] = len(started)
said['start_cut_returncode_set'] = bool(started) and started[0].returncode is not None
said['start_cut_alive'] = leftover(members_of(start_pids))
print(json.dumps(said))
`;
const profile=`ag-${'a'.repeat(32)}`;
// One run of the plugin's Python serves every case below, as a fixture of the file: each case reads its own keys of what
// it said, and the folder is removed once the file is done.
let ran;
before(()=>{
 const folder=mkdtempSync(join(tmpdir(),'plugin-generated-'));
 ran={folder};
 const work=join(folder,'work');
 const python=spawnSync('python3',['-c',script,plugin,folder,work],{encoding:'utf8'});
 assert.equal(python.status,0,python.stderr||python.stdout);
 ran={folder,work,said:JSON.parse(python.stdout)};
});
after(()=>{ if (ran) rmSync(ran.folder,{recursive:true,force:true}); });

test('an image the Agent generated is copied into its work folder and named there as agent_visible_image', () => {
 const {work,said}=ran;
 const result=JSON.parse(said.image);
 const copied=`${work}/${profile}/generated/images/openai_codex_20261209_133807.png`;
 assert.equal(result.agent_visible_image,copied,'the sandbox path Hermes defines, now a file of the work folder');
 assert.equal(result.image,said.image_engine,'the Engine path is kept');
 assert.equal(result.host_image,result.image,'the host path is kept too');
 assert.equal(result.model,'gpt-image-2','every other field is kept');
 assert.equal(said.image_again,null,'a second transform writes nothing more');
 assert.equal(said.deadline,5,'the copy stops below Hermes\'s own hook deadline');
 assert.equal(said.deadline_negative,24,'a negative setting is Hermes\'s 30 s default, not no cap');
 assert.equal(said.deadline_zero,115,'a zero setting is Hermes\'s no-timeout path');
 assert.ok(Math.abs(said.deadline_tiny-0.025)<1e-9,`a tiny hook deadline keeps the copy below it (${said.deadline_tiny})`);
 assert.deepEqual(readFileSync(copied),Buffer.from('\x89PNG\r\n\x1a\nimage','binary'),'the same bytes');
 // An Agent's terminal, and an App in the sandbox, open it as an ordinary file of /work.
 const listed=spawnSync('sh',['-c',`ls -la ${JSON.stringify(copied)}`],{encoding:'utf8'});
 assert.equal(listed.status,0,listed.stderr);
 assert.match(listed.stdout.trim(),/openai_codex_20261209_133807\.png$/);
 assert.deepEqual(readFileSync(copied),Buffer.from('\x89PNG\r\n\x1a\nimage','binary'));
});

test('a video the Agent generated is copied too, and an image outside its generated folder or a failed call is not', () => {
 const {work,said}=ran;
 const video=JSON.parse(said.video);
 const copied=`${work}/${profile}/generated/videos/openrouter_20261209_133807.mp4`;
 assert.equal(video.video,said.video_engine,'the Engine path is kept');
 assert.equal(video.agent_visible_image,copied);
 assert.deepEqual(readFileSync(copied),Buffer.from('\x00\x00\x00\x18video','binary'));
 // A path outside the profile's own generated folder is never copied, though the file exists.
 assert.ok(said.outside.includes('"agent_visible_image": "/home/pn/.hermes/cache/generated/images/MEMORY.md"'),'Hermes\'s own field is left');
 assert.match(said.outside,/The generated file is not in your work folder/);
 assert.equal(existsSync(`${work}/${profile}/generated/images/MEMORY.md`),false);
 // A call that failed saved nothing, so it gets no line.
 assert.equal(said.failed,null);
});

test('a copy that fails leaves the tool result as Hermes returned it, with one line saying the file is not in the work folder', () => {
 const {work,said}=ran;
 assert.equal(said.stopped,said.stopped_before+'\nThe generated file is not in your work folder, so your terminal and Apps cannot open it.','Hermes\'s answer is kept whole, plus the one line');
 assert.equal(existsSync(`${work}/${profile}/generated/images/openai_codex_20261209_133900.png`),false,'nothing was written');
 // A workspace dial that stalls on its thread inside Hermes's hook deadline comes back as the same line, not an abandoned callback.
 assert.equal(said.slow,said.slow_before+'\nThe generated file is not in your work folder, so your terminal and Apps cannot open it.','the deadline keeps the failure line');
 assert.equal(said.slow_joined.length,1,'the copy waits for the dial once');
 assert.ok(said.slow_joined[0]>=0&&said.slow_joined[0]<=said.deadline_tiny,`the dial is joined for what is left of the configured deadline, at most ${said.deadline_tiny} s (${said.slow_joined[0]} s)`);
 assert.equal(said.slow_still_held,true,'the stalled dial was cut by the hook deadline: the hook came back while the dial was still held');
 assert.equal(said.script,said.script_before+'\nThe generated file is not in your work folder, so your terminal and Apps cannot open it.','a slow sandbox script is cut through filled');
 assert.deepEqual(said.script_hook_alive,[],'whatever of the script had started when the hook deadline cut it is gone');
 assert.equal(said.script_started,true,'the script ran to the point of writing its pids before it was stopped');
 assert.equal(said.start_cut_started,1,'a call cut while its process was being started still gets the process back, to stop it');
 assert.equal(said.start_cut_returncode_set,true,'and the process is stopped before the call ends');
 assert.deepEqual(said.start_cut_alive,[],'and nothing of its tree runs on');
 assert.deepEqual(said.script_alive,[],'a running script\'s whole tree (its shell and its child) is killed when library._run is stopped');
});

test('the install still copies nothing between the Engine and the sandbox but the file the Agent generated', () => {
 const managed=readFileSync(join(root,'scripts/engine-managed.yml'),'utf8');
 assert.match(managed,/^\s*ssh_sync_files: false$/m,'the ssh backend\'s own sync stays off');
 assert.match(managed,/#2396, lib\/engine\/gtmworks-plugin\/generated\.py/,'the one file is the plugin\'s copy');
});
