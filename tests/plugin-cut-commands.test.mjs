import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The connection to the work sandbox lost under a command read as the command's own end, with no word of it
// (gtmworks-plugin/cut_commands.py).
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const told=(tool,answer)=>{
  const ran=spawnSync('python3',['-B','-c','import json,sys; sys.path.insert(0,sys.argv[1]); import cut_commands; print(json.dumps(cut_commands.told(*json.load(sys.stdin))))',plugin],{encoding:'utf8',input:JSON.stringify([tool,JSON.stringify(answer)])});
  assert.equal(ran.status,0,ran.stderr);
  return JSON.parse(JSON.parse(ran.stdout)??'null');
};

test('a command cut with its connection says so, beside what it printed',()=>{
  const cut={output:'صفحة 3 من 9',exit_code:255,error:null};
  const {exit_code_meaning:meaning,...rest}=told('terminal',cut);
  assert.deepEqual(rest,cut);
  assert.match(meaning,/it was cut half way: what it printed and made may not be whole\. Look at what is there, then run it again\./);
});

test('every other answer is left as it is',()=>{
  assert.equal(told('terminal',{output:'',exit_code:1,error:null}),null);
  assert.equal(told('terminal',{output:'',exit_code:255,error:'Command timed out'}),null);
  assert.equal(told('terminal',{output:'',exit_code:255,error:null,exit_code_meaning:'its own'}),null);
  assert.equal(told('process',{output:'',exit_code:255,error:null}),null);
});
