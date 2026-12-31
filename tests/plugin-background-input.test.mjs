import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Hermes gives a program left running on a non-local backend no input, with pty=true too, and says only to pass it up
// front. gtmworks's plugin adds to that one refusal how to type into a program with tmux, on a tmux server of the Agent's
// own, as every Agent of a Company is one user of one sandbox (gtmworks-plugin/background_input.py).
// scripts/check-engine-commands.py asks the pinned Engine's own.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const refusal='Process stdin not available: it runs on a non-local terminal backend (or was recovered after a restart), which has no live stdin.';
const said=result=>{
 const run=spawnSync('python3',['-c',`import importlib.util, json, sys
spec = importlib.util.spec_from_file_location('background_input', sys.argv[1] + '/background_input.py')
module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
print(json.dumps(module.said(sys.argv[2], 'ag-one')))`,plugin,result],{encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);
 return JSON.parse(run.stdout);
};

test('input refused to a program left running says how to type into one, on the Agent\'s own tmux server',()=>{
 const answer=JSON.parse(said(JSON.stringify({status:'error',error:refusal})));
 assert.equal(answer.status,'error');
 assert.ok(answer.error.startsWith(`${refusal} To type into a program here`));
 for(const command of ['new-session -d -s NAME','send-keys -t NAME \'WORDS\' Enter','capture-pane -p -t NAME','kill-session -t NAME'])
  assert.ok(answer.error.includes(`\`tmux -L agent-ag-one ${command}\``),command);
 // Any other answer is left as it is.
 for(const other of [{status:'ok',bytes_written:2},{status:'error',error:'No process with ID x'},{status:'already_exited',error:'Process has already finished'}])
  assert.equal(said(JSON.stringify(other)),null);
 assert.equal(said('not JSON'),null);
});
