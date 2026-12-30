import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Where an Agent's code works is read from the environment Hermes keeps of its terminal, which a sub-agent's cd could leave
// elsewhere. The plugin's middleware (gtmworks-plugin/code_shell.py) gives each run of code a shell of its own and says in it
// where the task works. It runs here with stand-ins for Hermes's chain of shells, scope, resolver and terminal;
// scripts/check-engine-commands.py asks the pinned Engine's own.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin/code_shell.py');
const script=String.raw`
import contextlib, importlib.util, json, sys, types

def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
    return module
held, ran = [], []
@contextlib.contextmanager
def shell_state_scope(chain):
    held.append(chain)
    try:
        yield
    finally:
        held.pop()
def shells():
    return [['run' if one.startswith('code:') else one for one in chain] for chain in held]
class Env:
    def _task_snapshot_path(self, task):
        return '/tmp/hermes-snap-1-2.sh'
    def execute(self, command, cwd, timeout):
        ran.append([command, cwd, shells()])
stub('terminal_backends.environment', shell_state_scope=shell_state_scope)
stub('terminal_backends.lifecycle', ensure_task_env=lambda task: Env())
paths = stub('terminal_backends.workspace_paths', _terminal_env_type_for_task=lambda task: 'local' if task == 'here' else 'ssh',
             _resolve_path_for_task=lambda path, task: '/work/' + task)
stub('terminal_backends', workspace_paths=paths)
stub('tools'); stub('tools.terminal_tool', _shell_state_chain=lambda task: ('child', 'parent') if task == 'child' else ())
spec = importlib.util.spec_from_file_location('code_shell', sys.argv[1]); module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
run = module.wrapped()
def call(tool, task):
    del ran[:]
    inside = run(tool_name=tool, args={'n': 1}, task_id=task, next_call=lambda args: [shells(), args])
    return [ran[:1], inside, ran[1:]]
print(json.dumps([call(tool, task) for tool, task in json.loads(sys.argv[2])]))
`;

test('an Agent\'s code runs in a shell of its own, after a command in it says where its task works, and the shell goes after',()=>{
  const calls=[['execute_code','child'],['execute_code','parent'],['execute_code','here'],['read_file','child']];
  const ran=spawnSync('python3',['-c',script,plugin,JSON.stringify(calls)],{encoding:'utf8'});
  assert.equal(ran.status,0,ran.stderr);
  const gone=['rm -f /tmp/hermes-snap-1-2.sh /tmp/hermes-folder-1-2','/',[]];
  assert.deepEqual(JSON.parse(ran.stdout),[
    [[['true','/work/child',[['run','child','parent']]]],[[['run','child','parent']],{n:1}],[gone]],
    [[['true','/work/parent',[['run']]]],[[['run']],{n:1}],[gone]],
    [[],[[],{n:1}],[]],
    [[],[[],{n:1}],[]],
  ]);
});
