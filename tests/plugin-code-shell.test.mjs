import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Where an Agent's code works is read from the environment Hermes keeps of its terminal, which a sub-agent's cd could leave
// elsewhere. The plugin's middleware (gtmworks-plugin/code_shell.py) runs one command in the task's own folder and shell
// before the code. It runs here with stand-ins for Hermes's chain of shells, scope, resolver and terminal;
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
class Env:
    def execute(self, command, cwd, timeout):
        ran.append([command, cwd, list(held)])
paths = stub('terminal_backends.workspace_paths', _terminal_env_type_for_task={'here': 'local'}.get,
             _resolve_path_for_task=lambda path, task: '/work/' + task)
stub('terminal_backends.environment', shell_state_scope=shell_state_scope)
stub('terminal_backends.lifecycle', ensure_task_env=lambda task: Env())
stub('terminal_backends', workspace_paths=paths)
stub('tools'); stub('tools.terminal_tool', _shell_state_chain=lambda task: ('child', 'parent') if task == 'child' else ())
paths._terminal_env_type_for_task = lambda task: 'local' if task == 'here' else 'ssh'
spec = importlib.util.spec_from_file_location('code_shell', sys.argv[1]); module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
run = module.wrapped()
def call(tool, task):
    del ran[:]
    return run(tool_name=tool, args={'n': 1}, task_id=task, next_call=lambda args: [list(ran), list(held), args])
print(json.dumps([call(tool, task) for tool, task in json.loads(sys.argv[2])]))
`;

test('before an Agent\'s code a command says where its task works, in the task\'s own shell, which the code then runs in',()=>{
  const calls=[['execute_code','child'],['execute_code','parent'],['execute_code','here'],['read_file','child']];
  const ran=spawnSync('python3',['-c',script,plugin,JSON.stringify(calls)],{encoding:'utf8'});
  assert.equal(ran.status,0,ran.stderr);
  const shell=[['child','parent']];
  assert.deepEqual(JSON.parse(ran.stdout),[
    [[['true','/work/child',shell]],shell,{n:1}],
    [[['true','/work/parent',[]]],[],{n:1}],
    [[],[],{n:1}],
    [[],[],{n:1}],
  ]);
});
