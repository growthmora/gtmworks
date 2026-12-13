import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// #2983: the Engine keeps a profile's Skill locks in its own skills/.usage.json (Hermes v0.23.0 tools/skill_usage.py):
// set_locked writes "locked": true or false, and a record made for anything else has no such key (_empty_record). The
// plugin's route reads that record, so gtmworks can tell a lock that never landed from one a person took off. The module is
// run with a stand-in profile scope and record file, so no Engine is needed.
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const plugin=join(root,'lib/engine/gtmworks-plugin');
const script=String.raw`
import contextlib, importlib.util, json, pathlib, sys, tempfile, types

spec = importlib.util.spec_from_file_location('skill_locks', pathlib.Path(sys.argv[1]) / 'skill_locks.py')
locks = importlib.util.module_from_spec(spec)
spec.loader.exec_module(locks)

home = pathlib.Path(tempfile.mkdtemp())
scoped = []
@contextlib.contextmanager
def scope(target):
    scoped.append(target)
    yield
engine = types.SimpleNamespace(scope=scope, file=lambda: home / '.usage.json')
target = 'ag-' + 'a' * 32
answers = {'none': locks.recorded(target, engine=engine)}
(home / '.usage.json').write_text(json.dumps({
    'company-knowledge': {'use_count': 3, 'locked': True},
    'business-lines': {'use_count': 0, 'locked': False},
    'task-drafts': {'use_count': 1, 'created_by': None},
    'broken': 'not a record'}))
answers['records'] = locks.recorded(target, engine=engine)
answers['space'] = locks.recorded('cs-' + 'b' * 32, engine=engine)
(home / '.usage.json').write_text('{not json')
try:
    locks.recorded(target, engine=engine)
    answers['corrupt'] = 'read'
except locks.Unreadable:
    answers['corrupt'] = 'unreadable'
(home / '.usage.json').write_text('[]')
try:
    locks.recorded(target, engine=engine)
    answers['list'] = 'read'
except locks.Unreadable:
    answers['list'] = 'unreadable'
refused = []
for name in ['default', 'writer', 'ag-' + 'A' * 32, '../ag-' + 'a' * 32]:
    try:
        locks.recorded(name, engine=engine)
    except ValueError:
        refused.append(name)
answers['refused'] = refused
answers['scoped'] = scoped
print(json.dumps(answers))
`;

test('the plugin reads which Skills a profile\'s own record holds locked or unlocked, leaving out one never locked', () => {
 const run=spawnSync('python3',['-c',script,plugin],{encoding:'utf8'});
 assert.equal(run.status,0,run.stderr||run.stdout);
 const answers=JSON.parse(run.stdout);
 assert.deepEqual(answers.none,{},'a profile with no record has no lock recorded');
 assert.deepEqual(answers.records,{'company-knowledge':true,'business-lines':false},'a record without the key, never locked, is left out');
 assert.deepEqual(answers.space,answers.records,'a Company\'s shared space is read the same way');
 assert.equal(answers.corrupt,'unreadable','a record that cannot be parsed is never read as "never locked"');
 assert.equal(answers.list,'unreadable');
 assert.equal(answers.refused.length,4,'only a Company\'s or an Agent\'s profile, or a shared space, is read');
 assert.deepEqual(answers.scoped,['ag-'+'a'.repeat(32),'ag-'+'a'.repeat(32),'cs-'+'b'.repeat(32),'ag-'+'a'.repeat(32),'ag-'+'a'.repeat(32)],'each read under the profile\'s own scope');
});

test('the route answers the record, a bad target 422 and an unreadable record 500', () => {
 const api=readFileSync(join(plugin,'dashboard/plugin_api.py'),'utf8');
 assert.match(api,/skill_locks = _beside\("skill_locks"\)/);
 assert.match(api,/@router\.get\("\/skill-locks"\)\ndef skill_lock_records\(target: str = Query\(min_length=1, max_length=64\)\):\n    try:\n        return \{"locks": skill_locks\.recorded\(target\)\}\n    except ValueError as error:\n        raise HTTPException\(status_code=422/);
 assert.match(api,/except skill_locks\.Unreadable as error:\n        raise HTTPException\(status_code=500/);
});
