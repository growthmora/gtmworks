import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// A Task's worker is ended by ending the process that runs its Agent. Its command in the work sandbox is reached by an `ssh`
// client, which the plugin (gtmworks-plugin/owned_commands.py) hands to Hermes's owner-death supervisor, as a local command
// is. It runs here with stand-ins for that supervisor's two calls and for the ssh backend's spawn and wait;
// scripts/check-engine-commands.py ends a real Engine process beside a real command.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin/owned_commands.py');
const script=String.raw`
import importlib.util, json, os, subprocess, sys, types

def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
    return module
owned = set()
stub('hermes_cli'); stub('hermes_cli.process_identity', own_process_groups=owned.update, release_process_groups=owned.difference_update)
class SSHEnvironment:
    def _wait_for_process(self, proc, fails=False):
        held = sorted(owned)
        proc.kill(); proc.wait()
        if fails:
            raise KeyboardInterrupt
        return held
def _popen_bash(cmd, stdin_data=None, **kwargs):
    return subprocess.Popen(cmd, **kwargs)
ssh = stub('terminal_backends.ssh', SSHEnvironment=SSHEnvironment, _popen_bash=_popen_bash)
stub('terminal_backends', ssh=ssh)
spec = importlib.util.spec_from_file_location('owned_commands', sys.argv[1]); module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
module.register()
module.register()
def run(fails):
    one, other = ssh._popen_bash(['sleep', '30']), ssh._popen_bash(['sleep', '30'])
    leads = [os.getpgid(proc.pid) == proc.pid for proc in (one, other)]
    both = owned == {one.pid, other.pid}
    try:
        held = SSHEnvironment()._wait_for_process(one, fails) == sorted({one.pid, other.pid})
    except KeyboardInterrupt:
        held = True
    left = owned == {other.pid}
    SSHEnvironment()._wait_for_process(other)
    return [leads, both, held, left, sorted(owned)]
print(json.dumps([run(False), run(True)]))
`;

test('a command in the sandbox is owned by the Engine process that waits for it, in a group of its own, and let go once it returned',()=>{
  const ran=spawnSync('python3',['-c',script,plugin],{encoding:'utf8',timeout:30000});
  assert.equal(ran.status,0,ran.stderr);
  const one=[[true,true],true,true,true,[]];
  assert.deepEqual(JSON.parse(ran.stdout),[one,one]);
});
