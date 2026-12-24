import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// A Company's Agents share one Screen. An Agent that finds it taken was answered with the X server's own error, which says
// to remove the lock of the one that runs (gtmworks-plugin/screen_turns.py). The hook runs here with stand-ins for Hermes's
// own Screen; scripts/check-engine-commands.py asks the pinned Engine's.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const script=String.raw`
import importlib.util, json, os, pathlib, sys, tempfile, time, types

plugin = pathlib.Path(sys.argv[1])
def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
    return module
homes = pathlib.Path(tempfile.mkdtemp()); me, other = 'ag-' + 'a' * 32, 'ag-' + 'b' * 32
stub('hermes_cli', profiles=stub('hermes_cli.profiles')); stub('hermes_cli.config', read_user_config_raw=lambda path: {}, load_config_readonly=lambda: {})
stub('hermes_constants', get_hermes_home=lambda: homes / me); stub('utils')
now = dict(display=None, up=[], person=False, where='terminal', asked=0, idle=200, did=[])
class Terminal:
    def execute(self, command, timeout=None):
        now['asked'] += 1
        return {'output': '\n'.join(now['up']), 'returncode': 0}
stub('tools'); stub('tools.bot_desktop',
    placement=stub('tools.bot_desktop.placement', TERMINAL='terminal', resolve=lambda: types.SimpleNamespace(where=now['where']), terminal_environment=lambda: Terminal()),
    runtime=stub('tools.bot_desktop.runtime', published_env=lambda: {'DISPLAY': now['display']} if now['display'] else {}, idle_stop_seconds=lambda: 1800.0, HUMAN_LEASE_ABANDONED_WINDOWS=4),
    sandbox_host=stub('tools.bot_desktop.sandbox_host', stop=lambda env, name: now['did'].append(['stop', name])),
    lease=stub('tools.bot_desktop.lease', human_holds=lambda home: home == str(homes / other) and now['person'], release=lambda profile_key: now['did'].append(['release', profile_key == str(homes / other)])))
spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec); sys.modules['gtmworks'] = module; spec.loader.exec_module(module)
used = homes / other / 'bot-desktop' / 'activity'; used.parent.mkdir(parents=True); used.touch()
answers = []
for change in json.load(sys.stdin):
    now.update(change, asked=0, did=[]); os.utime(used, (time.time() - now['idle'],) * 2)
    answer = module._pre_tool_call(tool_name=change.get('tool', 'computer_use'), args={'action': 'capture'}, session_id='s', task_id='t')
    answers.append([answer and answer['message'], now['asked'], now['did']])
print(json.dumps([other, answers]))
`;
const ran=spawnSync('python3',['-c',script,plugin],{encoding:'utf8',input:JSON.stringify([
  {up:['ag-'+'b'.repeat(32)]},{person:true},{person:false,display:':20'},{display:null,up:[]},{up:['ag-'+'a'.repeat(32)]},{up:['ag-'+'b'.repeat(32)],where:'gateway'},{where:'terminal',tool:'terminal'},
  {idle:1900},{person:true},{idle:7300},
  {idle:200,person:false,up:['ssh:','Could','not','resolve','hostname','sandbox:']},
])});
const [other,answers]=ran.status===0?JSON.parse(ran.stdout):[null,[]];

test('an Agent that finds the Screen taken is told so, when it is free again, and to leave it be',()=>{
  assert.equal(ran.status,0,ran.stderr);
  assert.match(answers[0][0],/^Your Company has one Screen, and another Agent has it now, so yours was not started\. It was last used 3 minutes ago, and it is free once nobody has used it for 30 minutes\. Do not stop its programs or remove its lock/);
  assert.match(answers[1][0],/A person is using it there now\./);
  assert.ok(!answers[0][0].includes(other),'the other Agent is not named: this one’s reader may not be shown it');
});

test('every other call goes on, and only one that would start a Screen asks the sandbox',()=>{
  assert.deepEqual(answers.slice(2,7),[[null,0,[]],[null,1,[]],[null,1,[]],[null,0,[]],[null,0,[]]]);
});

test('a Screen nobody has used for as long as Hermes allows is put to sleep, and a person’s only once they are surely gone',()=>{
  assert.deepEqual(answers[7],[null,1,[['stop',other]]]);
  assert.match(answers[8][0],/A person is using it there now\./);
  assert.deepEqual(answers[8][2],[]);
  assert.deepEqual(answers[9],[null,1,[['stop',other],['release',true]]]);
});

test('a sandbox that does not answer is nobody at the Screen',()=>{ assert.deepEqual(answers[10],[null,1,[]]); });
