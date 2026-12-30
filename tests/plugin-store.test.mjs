import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// #4962: Hermes answers `database is locked` at once to one of several first openings of a profile's new store, so the plugin
// opens it in one place, which tries again. That the pinned Engine does it, and no longer fails, is `./ci.sh plugin-store`.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const script=String.raw`
import importlib, json, sqlite3, sys, types
package = types.ModuleType('gtmworks_plugin'); package.__path__ = [sys.argv[1]]; sys.modules['gtmworks_plugin'] = package
marks, store = (importlib.import_module('gtmworks_plugin.' + name) for name in ('marks', 'store'))
now, asked, answers = [0.0], [], []
def plugin_db(name):
    asked.append(name)
    said = answers.pop(0) if len(answers) > 1 else answers[0]
    if said:
        raise sqlite3.OperationalError(said)
    return sqlite3.connect(':memory:')
sys.modules['plugins'] = types.ModuleType('plugins')
sys.modules['plugins.plugin_storage'] = types.ModuleType('plugins.plugin_storage')
sys.modules['plugins.plugin_storage'].plugin_db = plugin_db
def sleep(seconds):
    now[0] += seconds
store.time = types.SimpleNamespace(monotonic=lambda: now[0], sleep=sleep)
def opening(*said):
    now[0], asked[:], answers[:] = 0.0, [], said
    try:
        marks.mark('s', 'p')
        end = 'marked'
    except sqlite3.OperationalError as error:
        end = str(error)
    return {'end': end, 'tries': len(asked), 'waited': now[0], 'names': sorted(set(asked))}
print(json.dumps({'free': opening(None), 'locked': opening('database is locked', 'database is locked', None),
                  'other': opening('disk I/O error', None), 'never': opening('database is locked')}))
`;

test('a new store that is locked as it is first opened is opened again, for as long as a locked store is waited for',()=>{
 const ran=spawnSync('python3',['-c',script,plugin],{encoding:'utf8'});
 assert.equal(ran.status,0,ran.stderr);
 const {free,locked,other,never}=JSON.parse(ran.stdout);
 assert.deepEqual(free,{end:'marked',tries:1,waited:0,names:['gtmworks']});
 assert.deepEqual([locked.end,locked.tries],['marked',3]);
 assert.deepEqual([other.end,other.tries],['disk I/O error',1],'another fault is told at once');
 assert.equal(never.end,'database is locked');
 assert.ok(never.waited>=5&&never.waited<6,`it gave up after ${never.waited} s`);
});

test('no file of the plugin but its opener opens the store',()=>{
 const files=readdirSync(plugin,{recursive:true}).filter(file=>file.endsWith('.py'));
 assert.ok(files.includes(join('dashboard','plugin_api.py')));
 assert.deepEqual(files.filter(file=>/\bplugin_storage\b|\bplugin_db\(/.test(readFileSync(join(plugin,file),'utf8').replace(/"""[\s\S]*?"""/g,''))),['store.py']);
});
