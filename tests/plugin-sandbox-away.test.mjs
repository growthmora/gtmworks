import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The connection to the work sandbox lost under a command read as the command's own end, with no word of it
// (gtmworks-plugin/sandbox_away.py).
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const told=(tool,answer)=>{
  const ran=spawnSync('python3',['-B','-c','import json,sys; sys.path.insert(0,sys.argv[1]); import sandbox_away; print(json.dumps(sandbox_away.told(*json.load(sys.stdin))))',plugin],{encoding:'utf8',input:JSON.stringify([tool,JSON.stringify(answer)])});
  assert.equal(ran.status,0,ran.stderr);
  return JSON.parse(JSON.parse(ran.stdout)??'null');
};

test('a command cut with its connection says so, beside what it printed',()=>{
  const cut={output:'page 3 of 9',exit_code:255,error:null};
  const {exit_code_meaning:meaning,...rest}=told('terminal',cut);
  assert.deepEqual(rest,cut);
  assert.match(meaning,/it was cut: what it printed and made may not be whole, or it did not start\. Look at what is there, then run it again\./);
});

test('every other answer is left as it is',()=>{
  assert.equal(told('terminal',{output:'',exit_code:1,error:null}),null);
  assert.equal(told('terminal',{output:'',exit_code:255,error:'Command timed out'}),null);
  assert.equal(told('terminal',{output:'',exit_code:255,error:null,exit_code_meaning:'its own'}),null);
  assert.equal(told('process',{output:'',exit_code:255,error:null}),null);
});

test('code that found no sandbox is not told to install Python',()=>{
  const {error,...rest}=told('execute_code',{status:'error',error:'Python 3 is not available in the ssh terminal environment. Install Python to use execute_code with remote backends.',tool_calls_made:0});
  assert.deepEqual(rest,{status:'error',tool_calls_made:0});
  assert.match(error,/^The work sandbox did not answer, so the code did not run\./);
  assert.equal(told('execute_code',{status:'error',error:'NameError: x',tool_calls_made:0}),null);
});

test('a picture that is not there is told as that',()=>{
  const said="Error analyzing image: sandbox returned non-image data for '/work/a/łódź 1.png': Only base64 data is allowed";
  const answer=told('vision_analyze',{success:false,error:said,analysis:`There was a problem. Error: ${said}`});
  assert.deepEqual(answer,{success:false,error:"There is no such file in the work sandbox, or it cannot be read: '/work/a/łódź 1.png'",analysis:"There is no such file in the work sandbox, or it cannot be read: '/work/a/łódź 1.png'"});
  assert.equal(told('vision_analyze',{success:true,analysis:'a cat'}),null);
  // The other tools that read a file out of the sandbox say the same of one that is not there.
  for(const [tool,path] of [['video_analyze','/work/a/clip.mp4'],['image_generate','/work/a/logo.png'],['video_generate','/work/a/voice.wav']]) {
    assert.equal(told(tool,{success:false,error:`Could not read it: sandbox returned non-image data for '${path}': Only base64 data is allowed`}).error,`There is no such file in the work sandbox, or it cannot be read: '${path}'`);
    assert.equal(told(tool,{success:true}),null);
  }
});
