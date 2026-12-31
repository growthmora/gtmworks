import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Off the local terminal backend the pinned Engine writes its kernel's runner with the inline cap, 50 KB, so what an
// Agent's code printed past it was dropped and the result said nothing was. gtmworks's plugin writes it with the kernel's
// own cap (gtmworks-plugin/code_output.py). Its Python runs here with stand-ins for the Engine's modules: a runner
// template that clips as the Engine's cell source does, formatted as the Engine formats it, then run;
// scripts/check-engine-commands.py asks the pinned Engine's own.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const script=String.raw`
import importlib.util, json, pathlib, sys, types

def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
    return module

TEMPLATE = '''_CAPTURE_LIMIT = {capture_limit}
{cell_source}
'''
CELL = '''def _clip(text):
    return (text, False) if len(text) <= _CAPTURE_LIMIT else (text[:_CAPTURE_LIMIT], True)
'''
remote = stub('tools.code_kernel_remote', REMOTE_KERNEL_RUNNER_SOURCE=TEMPLATE)
kernel = stub('tools.code_kernel', _RUNNER_CAPTURE_BYTES=200)
stub('tools', code_kernel=kernel, code_kernel_remote=remote)
spec = importlib.util.spec_from_file_location('code_output', pathlib.Path(sys.argv[1]) / 'code_output.py')
code_output = importlib.util.module_from_spec(spec)
spec.loader.exec_module(code_output)

def clip(text):
    runner = {}
    exec(remote.REMOTE_KERNEL_RUNNER_SOURCE.format(cell_source=CELL, capture_limit=50), runner)
    return list(runner['_clip'](text))

said = {'before': clip('a' * 120)}
code_output.ready('terminal')
said = {**said, 'other_tool': remote.REMOTE_KERNEL_RUNNER_SOURCE == TEMPLATE}
code_output.ready('execute_code')
once = remote.REMOTE_KERNEL_RUNNER_SOURCE
code_output.ready('execute_code')
said['once'] = remote.REMOTE_KERNEL_RUNNER_SOURCE == once != TEMPLATE
said['kept'] = clip('a' * 120)
said['past'] = clip('a' * 207)
remote.REMOTE_KERNEL_RUNNER_SOURCE = 'no placeholder'
code_output.ready('execute_code')
said['other'] = remote.REMOTE_KERNEL_RUNNER_SOURCE
print(json.dumps(said))
`;

test('what an Agent\'s code prints in the work sandbox is not cut at the inline cap',()=>{
 const run=spawnSync('python3',['-c',script,plugin],{encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);
 const said=JSON.parse(run.stdout);
 // The Engine as it is cuts at the cap it formats the runner with.
 assert.deepEqual(said.before,['a'.repeat(50),true]);
 // Only a code call writes the runner anew. With the plugin the kernel's own cap holds, and past it the output says how much was not kept.
 assert.equal(said.other_tool,true);
 assert.equal(said.once,true);
 assert.deepEqual(said.kept,['a'.repeat(120),false]);
 assert.deepEqual(said.past,[`${'a'.repeat(200)}\n[... 7 more characters were printed and not kept ...]\n`,true]);
 // An Engine whose runner is another shape is left as it is.
 assert.equal(said.other,'no placeholder');
});
