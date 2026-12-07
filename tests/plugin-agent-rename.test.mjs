import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// #1569: an Agent renamed from its page in Settings. The plugin's route calls Hermes's own set_profile_display_name for
// the Agent's profile, never changing its id, after checking the name as the make tool does. The plugin's module is
// imported with a stand-in hermes_cli.profiles that records every call, so no Engine is needed for the rules.
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const plugin=join(root,'lib/engine/gtmworks-plugin');
const own='ag-'+'a'.repeat(32), other='ag-'+'b'.repeat(32), main='co-'+'c'.repeat(32);
const script=String.raw`
import importlib.util, json, pathlib, sys, types

plugin = pathlib.Path(sys.argv[1])
own, other, main = sys.argv[2], sys.argv[3], sys.argv[4]

class Profile:
    def __init__(self, name, display):
        self.name = name
        self.display_name = display

shown = {own: 'FAQ Tuesday', other: 'Writer', main: None}
calls = []
module = types.ModuleType('hermes_cli.profiles')
module.list_profiles = lambda: [Profile(name, display) for name, display in shown.items()]
def set_profile_display_name(name, display):
    calls.append([name, display])
    shown[name] = display
module.set_profile_display_name = set_profile_display_name
package = types.ModuleType('hermes_cli')
package.profiles = module
sys.modules['hermes_cli'] = package
sys.modules['hermes_cli.profiles'] = module

spec = importlib.util.spec_from_file_location('names', plugin / 'names.py')
names = importlib.util.module_from_spec(spec)
spec.loader.exec_module(names)

def attempt(target, name):
    try:
        return {'ok': names.rename(target, name)}
    except names.Invalid as error:
        return {'invalid': error.code}
    except names.Taken:
        return {'taken': True}
    except names.Unknown:
        return {'missing': True}

said = {
    'renamed': attempt(own, '  Docs Desk '),
    'calls_after_rename': [list(call) for call in calls],
    'again': attempt(own, 'Docs Desk'),
    'main': attempt(main, 'Lead'),
    'empty': attempt(own, '   '),
    'long': attempt(own, 'x' * 65),
    'secret': attempt(own, 'sk-' + 'A' * 30),
    'taken': attempt(own, 'writer'),
    'taken_by_id': attempt(own, other),
    'missing': attempt('ag-' + 'd' * 32, 'Someone'),
    'not_a_profile': attempt('default', 'Someone'),
    'calls': calls,
    'shown': shown,
}
print(json.dumps(said))
`;
const run=()=>{
 const ran=spawnSync('python3',['-c',script,plugin,own,other,main],{encoding:'utf8'});
 assert.equal(ran.status,0,ran.stderr||ran.stdout);
 return JSON.parse(ran.stdout);
};

test('a rename writes the Agent\'s name to show with Hermes\'s own function and keeps its profile id', () => {
 const said=run();
 assert.deepEqual(said.renamed,{ok:{profile:own,old:'FAQ Tuesday',name:'Docs Desk'}});
 assert.deepEqual(said.calls_after_rename,[[own,'Docs Desk']],'one call, on the Agent\'s own profile, with the trimmed name');
 assert.deepEqual(said.again,{ok:{profile:own,old:'Docs Desk',name:'Docs Desk'}},'the name it has already is no second write');
 assert.deepEqual(said.main,{ok:{profile:main,old:null,name:'Lead'}},'the main Agent\'s profile, which showed no name, is named too');
 assert.deepEqual(said.calls,[[own,'Docs Desk'],[main,'Lead']]);
 assert.deepEqual(Object.keys(said.shown),[own,other,main],'no profile was added, removed or renamed by id');
});

test('an empty, too long, secret-like or taken name, or a profile that is not an Agent\'s, changes nothing', () => {
 const said=run();
 assert.deepEqual(said.empty,{invalid:'empty'});
 assert.deepEqual(said.long,{invalid:'tooLong'});
 assert.deepEqual(said.secret,{invalid:'secret'});
 assert.deepEqual(said.taken,{taken:true},'another profile\'s name, compared without case');
 assert.deepEqual(said.taken_by_id,{taken:true},'another profile\'s id');
 assert.deepEqual(said.missing,{missing:true});
 assert.deepEqual(said.not_a_profile,{invalid:'profile'});
 assert.equal(said.calls.length,2,'only the two renames above wrote');
});

test('the plugin\'s route answers each refusal with its code', () => {
 const api=readFileSync(join(plugin,'dashboard/plugin_api.py'),'utf8');
 assert.match(api,/names = _beside\("names"\)/);
 assert.match(api,/@router\.post\("\/agent-names"\)\ndef agent_name\(body: AgentName\):\n    try:\n        return \{"ok": True, \*\*names\.rename\(body\.target, body\.name\)\}/);
 assert.match(api,/except names\.Invalid as error:\n        raise HTTPException\(status_code=422, detail=\{"code": error\.code/);
 assert.match(api,/except names\.Taken:\n        raise HTTPException\(status_code=409, detail=\{"code": "taken"\}\)/);
 assert.match(api,/except names\.Unknown:\n        raise HTTPException\(status_code=404, detail=\{"code": "missing"\}\)/);
});
