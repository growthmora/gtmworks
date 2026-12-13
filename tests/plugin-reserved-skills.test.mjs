import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { sharedSkillNames } from '../lib/shared-skills.mjs';
import { reservedSkillNames } from '../lib/engine/skills.mjs';

// #2983 (vault decision 0192, option a): a profile's own Skill, or a hub Skill, holding a name gtmworks reserves for a shared
// Skill hides the shared one from that profile's sessions (docs/engine-probes/locked-skills.md question 6). The plugin
// renames it to <name>-own, never over a Skill or folder already there, its text kept but its front matter's name, its lock
// taken off and its hub tracking dropped; the reserved name's own lock record stays, so an Administrator's unlock is kept.
// The module runs with a stand-in profile scope, Skills folder, lock record and hub record, so no Engine is needed.
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const plugin=join(root,'lib/engine/gtmworks-plugin');
const script=String.raw`
import contextlib, importlib.util, json, os, pathlib, sys, tempfile, types

spec = importlib.util.spec_from_file_location('reserved', pathlib.Path(sys.argv[1]) / 'reserved.py')
reserved = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reserved)

home = pathlib.Path(tempfile.mkdtemp())
skills = home / 'skills'
def write(folder, text):
    (skills / folder).mkdir(parents=True, exist_ok=True)
    (skills / folder / 'SKILL.md').write_text(text, encoding='utf-8')

class Hub:
    installed = {'task-drafts': {'source': 'skills-sh'}}
    def get_installed(self, name): return self.installed.get(name)
    def record_uninstall(self, name): self.installed.pop(name, None)

scoped = []
@contextlib.contextmanager
def scope(target):
    scoped.append(target)
    yield
@contextlib.contextmanager
def held(*_):
    yield
engine = types.SimpleNamespace(scope=scope, root=lambda: skills, locks=held, usage_file=lambda: skills / '.usage.json',
                               usage_lock=held, hub=Hub)

mine = '﻿---\nname: task-drafts\ndescription: My own drafts rule\n---\nKeep drafts in drafts/.\n'
write('task-drafts', mine)
(skills / 'task-drafts' / 'references').mkdir()
(skills / 'task-drafts' / 'references' / 'notes.md').write_text('a note', encoding='utf-8')
# A Skill already called task-drafts-own and a stray folder task-drafts-own-2: neither is written over.
write('task-drafts-own', '---\nname: task-drafts-own\ndescription: Taken\n---\nTaken.\n')
(skills / 'task-drafts-own-2').mkdir()
# A Skill whose folder differs but whose front matter takes the name: the Engine keys its records by that name.
write('notes/lines', '---\nname: business-lines  # an Agent\'s copy\ndescription: An Agent wrote this\n---\nOur lines.\n')
# An example inside a Skill's own support folder is part of that Skill, not a Skill the Engine finds.
write('report/templates/task-drafts', '---\nname: task-drafts\ndescription: An example\n---\nExample.\n')
write('report', '---\nname: report\ndescription: Unrelated\n---\nReport.\n')
(skills / '.hub').mkdir()
write('.archive/task-drafts', '---\nname: task-drafts\ndescription: archived\n---\nOld.\n')
(skills / '.usage.json').write_text(json.dumps({
    'task-drafts': {'use_count': 4, 'locked': False},
    'business-lines': {'use_count': 1, 'locked': True},
    'report': {'use_count': 2}}), encoding='utf-8')

target = 'ag-' + 'a' * 32
first = reserved.rename(target, ['company-knowledge', 'business-lines', 'task-drafts'], engine=engine)
usage = json.loads((skills / '.usage.json').read_text(encoding='utf-8'))
answers = {
    'first': first,
    'own3': (skills / 'task-drafts-own-3' / 'SKILL.md').read_text(encoding='utf-8'),
    'note': (skills / 'task-drafts-own-3' / 'references' / 'notes.md').read_text(encoding='utf-8'),
    'taken': (skills / 'task-drafts-own' / 'SKILL.md').read_text(encoding='utf-8'),
    'stray': [p.name for p in (skills / 'task-drafts-own-2').iterdir()],
    'gone': (skills / 'task-drafts').exists(),
    'lines': (skills / 'notes' / 'business-lines-own' / 'SKILL.md').read_text(encoding='utf-8'),
    'archived': (skills / '.archive' / 'task-drafts' / 'SKILL.md').exists(),
    'usage': usage,
    'hub': Hub.installed,
    # Answered again until the worker says it logged them (#3126).
    'unlogged': reserved.rename(target, ['task-drafts', 'business-lines'], engine=engine),
    'logged': reserved.acknowledge(target, first['renamed'], engine=engine),
    'again': reserved.rename(target, ['task-drafts', 'business-lines'], engine=engine),
}
refused = []
for t, names in [('default', ['task-drafts']), (target, ['report']), (target, []), ('cs-' + 'b' * 32, 'task-drafts')]:
    try:
        reserved.rename(t, names, engine=engine)
    except ValueError:
        refused.append(t)
answers['refused'] = len(refused)
# A rename that stops part way is put back, byte for byte, so the next start renames it once: a SKILL.md whose new text
# cannot be written (a folder stands where its new text is written first), then a lock record that cannot be read.
ours = b'---\r\nname: company-knowledge\r\ndescription: Mine\r\n---\r\nOurs.\r\n'
(skills / 'company-knowledge').mkdir()
(skills / 'company-knowledge' / 'SKILL.md').write_bytes(ours)
# A file of the Skill's own whose name a fixed temporary name could have taken is kept.
(skills / 'company-knowledge' / 'SKILL.md.gtmworks').write_bytes(b'Mine too.')
os.chmod(skills / 'company-knowledge' / 'SKILL.md', 0o644)
# The new text's write fails where it is moved over SKILL.md (as a full disk would): the real write is reached.
real_replace = reserved.os.replace
refusals = []
def refuse(src, dst):
    if str(src).endswith('.gtmworks') and pathlib.Path(dst).parent.name.startswith('company-knowledge') and not refusals:
        refusals.append(dst)
        raise OSError(27, 'File too large')
    return real_replace(src, dst)
reserved.os.replace = refuse
def attempt(names=['company-knowledge']):
    return [reserved.rename(target, names, engine=engine), (skills / 'company-knowledge' / 'SKILL.md').read_bytes() == ours, (skills / 'company-knowledge-own').exists()]
# A Skill renamed beside one that cannot be is still renamed and reported.
write('drafts2', '---\nname: task-drafts\ndescription: Another copy\n---\nMore.\n')
answers['unwritten'] = attempt(['task-drafts', 'company-knowledge'])
reserved.acknowledge(target, answers['unwritten'][0]['renamed'], engine=engine)
answers['example'] = (skills / 'report' / 'templates' / 'task-drafts' / 'SKILL.md').read_text(encoding='utf-8')
reserved.os.replace = real_replace
answers['writeRefused'] = len(refusals)
answers['leftover'] = sorted(p.name for p in (skills / 'company-knowledge').iterdir())
# The new text's write itself stops part way (half written, then the disk is full): SKILL.md is untouched and the half
# written file is removed.
real_fdopen = reserved.os.fdopen
class Half:
    def __init__(self, out): self.out = out
    def __enter__(self): return self
    def __exit__(self, *exc): self.out.close()
    def write(self, data):
        self.out.write(data[:len(data) // 2])
        self.out.flush()
        raise OSError(28, 'No space left on device')
reserved.os.fdopen = lambda fd, mode: Half(real_fdopen(fd, mode))
answers['halfWritten'] = attempt()
reserved.os.fdopen = real_fdopen
answers['halfLeftover'] = sorted(p.name for p in (skills / 'company-knowledge').iterdir())
records = (skills / '.usage.json').read_text(encoding='utf-8')
(skills / '.usage.json').write_text('{not json', encoding='utf-8')
answers['unrecorded'] = attempt()
(skills / '.usage.json').write_text(records, encoding='utf-8')
answers['retried'] = reserved.rename(target, ['company-knowledge'], engine=engine)
answers['crlf'] = (skills / 'company-knowledge-own' / 'SKILL.md').read_bytes().decode('utf-8')
answers['kept'] = (skills / 'company-knowledge-own' / 'SKILL.md.gtmworks').read_bytes().decode('utf-8')
answers['mode'] = oct((skills / 'company-knowledge-own' / 'SKILL.md').stat().st_mode & 0o777)
answers['after'] = sorted(p.name for p in (skills / 'company-knowledge-own').iterdir())
answers['scoped'] = sorted(set(scoped))
print(json.dumps(answers))
`;

test('a profile\'s own or hub Skill on a reserved name is renamed, its text kept, nothing written over, its lock off, and a second call renames nothing', () => {
 const run=spawnSync('python3',['-c',script,plugin],{encoding:'utf8'});
 assert.equal(run.status,0,run.stderr||run.stdout);
 const a=JSON.parse(run.stdout);
 assert.deepEqual(a.first,{renamed:[{from:'business-lines',to:'business-lines-own'},{from:'task-drafts',to:'task-drafts-own-3'}],unfinished:[]});
 assert.equal(a.own3,'﻿---\nname: task-drafts-own-3\ndescription: My own drafts rule\n---\nKeep drafts in drafts/.\n','only the name line changes');
 assert.equal(a.note,'a note','every other file moves with it');
 assert.equal(a.taken,'---\nname: task-drafts-own\ndescription: Taken\n---\nTaken.\n','a Skill already on the next name is not written over');
 assert.deepEqual(a.stray,[],'nor a folder there');
 assert.equal(a.gone,false,'the reserved name is free for the shared Skill');
 assert.equal(a.lines,'---\nname: business-lines-own\ndescription: An Agent wrote this\n---\nOur lines.\n','a Skill holding the name by its front matter alone');
 assert.equal(a.archived,true,'the Engine\'s own record folders are not Skills');
 assert.deepEqual(a.usage['task-drafts-own-3'],{use_count:4,locked:false},'the renamed Skill\'s lock is off');
 assert.deepEqual(a.usage['business-lines-own'],{use_count:1,locked:false});
 assert.deepEqual(a.usage['task-drafts'],{use_count:4,locked:false},'the reserved name\'s record stays: an Administrator\'s unlock is kept');
 assert.deepEqual(a.usage['business-lines'],{use_count:1,locked:true},'the Engine keys a record by the Skill\'s front matter name (tools/skill_usage.py read_skill_name), and the reserved name\'s own record stays');
 assert.deepEqual(a.usage.report,{use_count:2},'an unrelated Skill is untouched');
 assert.deepEqual(a.hub,{},'a renamed hub Skill is no longer the hub\'s, so no update brings the name back');
 assert.deepEqual(a.unlogged,a.first,'a rename the worker has not logged is answered again, and nothing is renamed twice');
 assert.equal(a.logged,2);
 assert.deepEqual(a.again,{renamed:[],unfinished:[]},'a second start renames nothing');
 assert.deepEqual(a.unwritten,[{renamed:[{from:'task-drafts',to:'task-drafts-own-4'}],unfinished:['company-knowledge']},true,false],'a SKILL.md whose new text could not be written is left whole, in its folder, and the rename beside it is kept');
 assert.deepEqual(a.unrecorded,[{renamed:[],unfinished:['company-knowledge']},true,false],'a lock record that could not be read leaves the Skill in its folder, its text as it was');
 assert.equal(a.example,'---\nname: task-drafts\ndescription: An example\n---\nExample.\n','an example in a Skill\'s support folder is not a Skill');
 assert.equal(a.writeRefused,1,'the new text\'s real write was reached and refused');
 assert.deepEqual(a.leftover,['SKILL.md','SKILL.md.gtmworks'],'a failed write leaves no file of its own behind');
 assert.equal(a.kept,'Mine too.','a Skill\'s own file on the name a fixed temporary file would take is kept');
 assert.equal(a.mode,'0o644','the new SKILL.md keeps the old one\'s mode');
 assert.deepEqual(a.after,['SKILL.md','SKILL.md.gtmworks']);
 assert.deepEqual(a.halfWritten,[{renamed:[],unfinished:['company-knowledge']},true,false],'a write that stops part way leaves SKILL.md byte for byte, in its folder');
 assert.deepEqual(a.halfLeftover,['SKILL.md','SKILL.md.gtmworks'],'and removes the half written file');
 assert.deepEqual(a.retried,{renamed:[{from:'company-knowledge',to:'company-knowledge-own'}],unfinished:[]},'and the next start renames it once');
 assert.equal(a.crlf,'---\r\nname: company-knowledge-own\r\ndescription: Mine\r\n---\r\nOurs.\r\n','every byte but the name kept, line ends included');
 assert.equal(a.refused,4,'only a reserved name, on a Company\'s or an Agent\'s profile or a shared space');
 assert.deepEqual(a.scoped,['ag-'+'a'.repeat(32)]);
 assert.deepEqual([...sharedSkillNames],['company-knowledge','business-lines','task-drafts'],'the plugin reserves the same names (reserved.py RESERVED)');
 assert.deepEqual(reservedSkillNames,[...sharedSkillNames],'the Engine side checks the same names (lib/engine/skills.mjs)');
 assert.match(readFileSync(join(plugin,'reserved.py'),'utf8'),/^RESERVED = \("company-knowledge", "business-lines", "task-drafts"\)$/m);
});

// #3126: an Engine that stops between two steps of a rename (no roll-back runs: the process ends) leaves the rename to the
// next start, which finishes it from the record the plugin wrote on the Engine side before the first step: the Skill is
// renamed, unlocked and untracked by the hub, and no stop after the folder move leaves the hub tracking the reserved name.
// The finished rename is answered at every start until the worker says it logged it, and never after.
const crashing=String.raw`
import contextlib, importlib.util, json, os, pathlib, sys, types

spec = importlib.util.spec_from_file_location('reserved', pathlib.Path(sys.argv[1]) / 'reserved.py')
reserved = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reserved)
home = pathlib.Path(sys.argv[2])
skills = home / 'skills'
hub_file = home / 'hub.json'

class Hub:
    def _read(self): return json.loads(hub_file.read_text(encoding='utf-8'))
    def get_installed(self, name): return self._read().get(name)
    def record_uninstall(self, name):
        data = self._read(); data.pop(name, None)
        hub_file.write_text(json.dumps(data), encoding='utf-8')

@contextlib.contextmanager
def scope(target):
    yield
@contextlib.contextmanager
def held(*_):
    yield
engine = types.SimpleNamespace(scope=scope, root=lambda: skills, locks=held, usage_file=lambda: skills / '.usage.json',
                               usage_lock=held, hub=Hub)
target = 'ag-' + 'a' * 32
action, step, nth = sys.argv[3], sys.argv[4], int(sys.argv[5])
if action == 'setup':
    (skills / 'task-drafts' / 'references').mkdir(parents=True)
    (skills / 'task-drafts' / 'SKILL.md').write_text('---\nname: task-drafts\ndescription: Mine\n---\nMine.\n', encoding='utf-8')
    (skills / 'task-drafts' / 'references' / 'notes.md').write_text('a note', encoding='utf-8')
    (skills / '.usage.json').write_text(json.dumps({'task-drafts': {'use_count': 3, 'locked': True}}), encoding='utf-8')
    hub_file.write_text(json.dumps({'task-drafts': {'source': 'skills-sh'}}), encoding='utf-8')
    if step == 'long':
        # A front matter longer than 4000 characters, which the Engine takes: it bounds the description, not the rest.
        (skills / 'task-drafts' / 'SKILL.md').write_text('---\nname: task-drafts\ndescription: Mine\nnotes: ' + 'x' * 5000 + '\n---\nMine.\n', encoding='utf-8')
    sys.exit(0)
if action == 'collide':
    # Two Skills on the reserved name, both written down and stopped before their moves, and the first's new name taken
    # by a Skill made since: the first is given a name neither that Skill nor the second rename holds.
    for folder in ('task-drafts', 'drafts'):
        (skills / folder).mkdir(parents=True)
        (skills / folder / 'SKILL.md').write_text(f'---\nname: task-drafts\ndescription: {folder}\n---\n{folder}.\n', encoding='utf-8')
    (skills / 'task-drafts-own').mkdir()
    (skills / 'task-drafts-own' / 'SKILL.md').write_text('---\nname: task-drafts-own\ndescription: Made since\n---\nNew.\n', encoding='utf-8')
    (skills / '.usage.json').write_text('{}', encoding='utf-8')
    hub_file.write_text('{}', encoding='utf-8')
    reserved._record(skills, [
        {'from': 'task-drafts', 'to': 'task-drafts-own', 'origin': 'task-drafts', 'keys': ['task-drafts']},
        {'from': 'task-drafts', 'to': 'task-drafts-own-2', 'origin': 'drafts', 'keys': ['task-drafts', 'drafts']}])
    start = reserved.rename(target, ['task-drafts'], engine=engine)
    print(json.dumps({'start': start, 'folders': sorted(p.name for p in skills.iterdir() if p.is_dir()),
                      'texts': {p.name: (p / 'SKILL.md').read_text(encoding='utf-8') for p in skills.iterdir() if p.is_dir()}}))
    sys.exit(0)
if action == 'crash':
    # The process ends right after the step's nth call, as an Engine stopped there would: nothing after it runs.
    # A step is one of the plugin's own, or Path.rename, the folder move itself, which the code before #3126 made too.
    owner = pathlib.Path if step == 'Path.rename' else reserved
    real = getattr(owner, step.split('.')[-1])
    calls = []
    def stop(*args, **kwargs):
        out = real(*args, **kwargs)
        calls.append(1)
        if len(calls) == nth:
            moved = not (skills / 'task-drafts').exists()
            print(json.dumps({'moved': moved, 'hub': Hub()._read()}))
            sys.stdout.flush()
            os._exit(9)
        return out
    setattr(owner, step.split('.')[-1], stop)
    reserved.rename(target, ['task-drafts'], engine=engine)
    print(json.dumps({'finished': True}))
    sys.exit(0)
answer = {'start': reserved.rename(target, ['task-drafts'], engine=engine)}
answer['folders'] = sorted(p.name for p in skills.iterdir() if p.is_dir())
own = skills / 'task-drafts-own'
answer['text'] = (own / 'SKILL.md').read_text(encoding='utf-8') if own.is_dir() else None
answer['note'] = (own / 'references' / 'notes.md').read_text(encoding='utf-8') if own.is_dir() else None
answer['usage'] = json.loads((skills / '.usage.json').read_text(encoding='utf-8'))
answer['hub'] = Hub()._read()
answer['again'] = reserved.rename(target, ['task-drafts'], engine=engine)
reserved.acknowledge(target, answer['again']['renamed'], engine=engine)
answer['acknowledged'] = reserved.rename(target, ['task-drafts'], engine=engine)
answer['kept'] = reserved.kept(target, engine=engine)
print(json.dumps(answer))
`;

for(const [step,nth] of [['_record',1],['_unlock',1],['_untrack',1],['_rename_text',1],['_move_folder',1],['_record',2],['Path.rename',1]]) {
 test(`a rename the Engine stops after ${step} (call ${nth}) is finished at the next start, unlocked, untracked by the hub, and answered until it is logged`, async () => {
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const home=mkdtempSync(join(tmpdir(),'reserved-crash-'));
  const run=(...args)=>spawnSync('python3',['-c',crashing,plugin,home,...args],{encoding:'utf8'});
  assert.equal(run('setup','-','0').status,0);
  const crashed=run('crash',step,String(nth));
  assert.equal(crashed.status,9,`the step was reached and the process stopped there: ${crashed.stderr||crashed.stdout}`);
  const at=JSON.parse(crashed.stdout);
  if(at.moved) assert.equal('task-drafts' in at.hub,false,'a stop after the folder move never leaves the hub tracking the reserved name');
  const next=run('resume','-','0');
  assert.equal(next.status,0,next.stderr||next.stdout);
  const a=JSON.parse(next.stdout);
  assert.deepEqual(a.start,{renamed:[{from:'task-drafts',to:'task-drafts-own'}],unfinished:[]},'the next start finishes the rename and answers it');
  assert.deepEqual(a.folders,['task-drafts-own'],'the Skill holds the new name only');
  assert.equal(a.text,'---\nname: task-drafts-own\ndescription: Mine\n---\nMine.\n');
  assert.equal(a.note,'a note');
  assert.deepEqual(a.usage['task-drafts-own'],{use_count:3,locked:false},'unlocked');
  assert.deepEqual(a.hub,{},'untracked by the hub');
  assert.deepEqual(a.again,a.start,'answered again until the worker says it logged it');
  assert.deepEqual(a.acknowledged,{renamed:[],unfinished:[]},'and never after');
  assert.deepEqual(a.kept,{renamed:[],unfinished:[]});
 });
}

// #3126 (review): the Skill a stopped rename moved is found under its new name whatever the length of its front matter,
// so its rename is finished and answered for the Activity log, not dropped.
test('a rename stopped after the move of a Skill with a long front matter is still finished and answered', async () => {
 const { mkdtempSync } = await import('node:fs');
 const { tmpdir } = await import('node:os');
 const home=mkdtempSync(join(tmpdir(),'reserved-long-'));
 const run=(...args)=>spawnSync('python3',['-c',crashing,plugin,home,...args],{encoding:'utf8'});
 assert.equal(run('setup','long','0').status,0);
 assert.equal(run('crash','Path.rename','1').status,9);
 const next=run('resume','-','0');
 assert.equal(next.status,0,next.stderr||next.stdout);
 const a=JSON.parse(next.stdout);
 assert.deepEqual(a.start,{renamed:[{from:'task-drafts',to:'task-drafts-own'}],unfinished:[]});
 assert.deepEqual(a.folders,['task-drafts-own']);
});

// #3126 (review): a rename whose new name was taken since it was written down is given the next free name, never one
// another written rename goes to, so the second is not counted done without its Skill moving.
test('a written rename whose new name was taken meanwhile is given a name no other written rename goes to', async () => {
 const { mkdtempSync, mkdirSync } = await import('node:fs');
 const { tmpdir } = await import('node:os');
 const home=mkdtempSync(join(tmpdir(),'reserved-collide-'));
 mkdirSync(join(home,'skills'));
 const run=spawnSync('python3',['-c',crashing,plugin,home,'collide','-','0'],{encoding:'utf8'});
 assert.equal(run.status,0,run.stderr||run.stdout);
 const a=JSON.parse(run.stdout);
 assert.deepEqual(a.start,{renamed:[{from:'task-drafts',to:'task-drafts-own-3'},{from:'task-drafts',to:'task-drafts-own-2'}],unfinished:[]});
 assert.deepEqual(a.folders,['task-drafts-own','task-drafts-own-2','task-drafts-own-3'],'both Skills moved off the reserved name');
 assert.match(a.texts['task-drafts-own-3'],/^---\nname: task-drafts-own-3\ndescription: task-drafts\n/);
 assert.match(a.texts['task-drafts-own-2'],/^---\nname: task-drafts-own-2\ndescription: drafts\n/);
 assert.match(a.texts['task-drafts-own'],/Made since/,'the Skill made since is not written over');
});

// #3158: the Engine's own Skills routes retarget tools.skill_manager_tool's module-global SKILLS_DIR for one request under
// its lock (v0.23.0 hermes_cli/web_server_profiles.py _profile_scope), and its _skills_dir() answers that global whenever it
// differs from its import-time value. The start writes the Company's shared space through those routes while it renames on
// each profile, so a rename read under the home contextvar alone (_config_profile_scope) took the space's folder and renamed
// the shared company-knowledge away. The plugin's own _engine() runs here against stand-in Hermes modules with v0.23.0's
// semantics, while a request on the space holds the Engine's scope.
const renameBesideSpaceWrite=String.raw`
import contextlib, contextvars, importlib.util, json, pathlib, sys, tempfile, threading, time, types

base = pathlib.Path(tempfile.mkdtemp())
launch = base / 'launch'
profiles = base / 'profiles'
company, space = 'co-' + 'c' * 32, 'cs-' + 'c' * 32

def module(name, **attrs):
    made = types.ModuleType(name)
    made.__dict__.update(attrs)
    sys.modules[name] = made
    return made

override = contextvars.ContextVar('home', default=None)
def get_hermes_home():
    return pathlib.Path(override.get() or launch)
module('hermes_constants', get_hermes_home=get_hermes_home)
module('tools')
locked = []
# v0.23.0 tools/skill_manager_tool.py: SKILLS_DIR bound at import, _skills_dir() and the per-Skill lock path read through it.
mgr = module('tools.skill_manager_tool', SKILLS_DIR=launch / 'skills')
_AT_IMPORT = mgr.SKILLS_DIR
def _skills_dir():
    configured = pathlib.Path(mgr.SKILLS_DIR)
    return configured if configured != _AT_IMPORT else get_hermes_home() / 'skills'
@contextlib.contextmanager
def _skill_mutation_locks(names):
    locked.extend(str(_skills_dir() / '.locks' / name) for name in names)
    yield
mgr._skills_dir, mgr._skill_mutation_locks = _skills_dir, _skill_mutation_locks
tool = module('tools.skills_tool', HERMES_HOME=launch, SKILLS_DIR=launch / 'skills')
@contextlib.contextmanager
def _usage_file_lock():
    yield
module('tools.skill_usage', _usage_file=lambda: get_hermes_home() / 'skills' / '.usage.json', _usage_file_lock=_usage_file_lock)
class HubLockFile:
    def get_installed(self, name): return None
    def record_uninstall(self, name): pass
module('tools.skills_hub', HubLockFile=HubLockFile)
module('hermes_cli')
# v0.23.0 hermes_cli/web_server_profiles.py: the contextvar-only scope, and the scope the Skills routes use, which also
# retargets both skill modules' globals under the Engine's lock.
_SKILLS_PROFILE_LOCK = threading.RLock()
# The checkpoint the space write waits on before it ends: the rename on the Company's profile is waiting for the Engine's
# lock (the Skills routes' scope), or has finished (a scope that never takes it).
proceed = threading.Event()
@contextlib.contextmanager
def _config_profile_scope(profile):
    token = override.set(str(profiles / profile))
    try:
        yield profiles / profile
    finally:
        override.reset(token)
@contextlib.contextmanager
def _profile_scope(profile):
    with _config_profile_scope(profile) as scoped:
        if profile == company:
            proceed.set()
        with _SKILLS_PROFILE_LOCK:
            saved = [(m.HERMES_HOME if hasattr(m, 'HERMES_HOME') else None, m.SKILLS_DIR) for m in (tool, mgr)]
            for m in (tool, mgr):
                m.HERMES_HOME, m.SKILLS_DIR = scoped, scoped / 'skills'
            try:
                yield scoped
            finally:
                for m, (home, skills_dir) in zip((tool, mgr), saved):
                    m.HERMES_HOME, m.SKILLS_DIR = home, skills_dir
module('hermes_cli.web_server_profiles', _config_profile_scope=_config_profile_scope, _profile_scope=_profile_scope,
       _SKILLS_PROFILE_LOCK=_SKILLS_PROFILE_LOCK)

def write(profile, folder, name):
    (profiles / profile / 'skills' / folder).mkdir(parents=True, exist_ok=True)
    (profiles / profile / 'skills' / folder / 'SKILL.md').write_text(f'---\nname: {name}\ndescription: x\n---\nText.\n', encoding='utf-8')
# The space holds gtmworks's shared Skill; the Company's profile holds an Agent's own Skill on a reserved name.
write(space, 'company-knowledge', 'company-knowledge')
write(company, 'business-lines', 'business-lines')

spec = importlib.util.spec_from_file_location('reserved', pathlib.Path(sys.argv[1]) / 'reserved.py')
reserved = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reserved)

# A write to the space through the Engine's own Skills route is in flight while the start renames on the Company's profile.
entered, release = threading.Event(), threading.Event()
# The write holds the space's scope until the rename waits for the Engine's lock or is done, so the rename always meets it.
def route():
    with _profile_scope(space):
        entered.set()
        release.set() if proceed.wait(5) else None
writer = threading.Thread(target=route)
writer.start()
assert entered.wait(5), 'the space write is in flight'
answer = reserved.rename(company, ['company-knowledge', 'business-lines', 'task-drafts'])
proceed.set()
writer.join()
assert release.is_set(), 'the space write held its scope until the rename met it'
print(json.dumps({
    'answer': answer,
    'space': sorted(p.name for p in (profiles / space / 'skills').iterdir()),
    'company': sorted(p.name for p in (profiles / company / 'skills').iterdir() if not p.name.startswith('.')),
    'locks': sorted({pathlib.Path(p).relative_to(profiles).parts[0] for p in locked}),
    'restored': str(mgr.SKILLS_DIR) == str(launch / 'skills'),
}))
`;

test('a rename on a profile while the Engine writes the shared space renames in that profile alone, and the space keeps its shared Skills (#3158)', () => {
 const run=spawnSync('python3',['-c',renameBesideSpaceWrite,plugin],{encoding:'utf8'});
 assert.equal(run.status,0,run.stderr||run.stdout);
 const a=JSON.parse(run.stdout);
 assert.deepEqual(a.space,['company-knowledge'],'the shared Skill stays in the space under its name');
 assert.deepEqual(a.answer,{renamed:[{from:'business-lines',to:'business-lines-own'}],unfinished:[]},'only the profile\'s own Skill is renamed');
 assert.deepEqual(a.company,['business-lines-own']);
 assert.deepEqual(a.locks,['co-'+'c'.repeat(32)],'the per-Skill locks taken are the profile\'s own');
 assert.equal(a.restored,true,'the Engine\'s globals are put back after the rename');
});
