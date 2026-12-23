import { test } from 'node:test';
import assert from 'node:assert/strict';
import { teamChatSender } from '../lib/team-chat-sends.mjs';
import { startUnknown } from '../lib/engine/runs.mjs';

// #2084, #2842: a Team chat send with files, tried again under its send key, is one Run. The files are put on the Engine once
// per process, a try made while the first is still staging waits for it, and a try that lost what the first staged (a
// restart, or more than the sender keeps) is told the outcome is unresolved when the Engine refuses the key for other words,
// as is every later try of the same files.
const file=(name,text)=>({name,type:'text/plain',body:new TextEncoder().encode(text)});
const brief=[file('brief.txt','Launch on Sunday')];

/** An Engine that numbers each staged file and keeps each key's first words, as the pinned Engine does. */
function engine({attachWait}={}) {
 const attached=[]; const runs=new Map();
 return {attached,runs,
  attach:async files=>{ await attachWait; const numbers=files.map(one=>attached.push(one.name)); return {state:'attached',refs:files.map((one,n)=>`@file:/a/${one.name}~${numbers[n]}`),paths:files.map((one,n)=>`/work/a/attachments/${one.name}~${numbers[n]}`)}; },
  start:key=>async ({refs,paths})=>{
   const words=`${refs.join('\n')}\n\nMessage from Omar: hi\n${paths.join('\n')}`;
   const first=runs.get(key);
   if(first&&first.words!==words) return {state:'keyConflict'};
   if(!first) runs.set(key,{run:`run-${runs.size+1}`,words});
   return runs.get(key).run;
  }};
}

test('a send tried again with its key names the files the first try staged, and is the same Run', async () => {
 const hermes=engine(); const send=teamChatSender();
 const first=await send({key:'a:1',files:brief,attach:hermes.attach,start:hermes.start('1')});
 const again=await send({key:'a:1',files:brief,attach:hermes.attach,start:hermes.start('1')});
 assert.deepEqual([first,again],[{state:'started',run:'run-1'},{state:'started',run:'run-1'}]);
 assert.equal(hermes.attached.length,1);
 assert.equal(hermes.runs.get('1').words,'@file:/a/brief.txt~1\n\nMessage from Omar: hi\n/work/a/attachments/brief.txt~1','the Run names each file\'s line and its copy\'s path, staged once');
});

test('two tries of one send at once stage the files once and start one Run', async () => {
 let open; const hermes=engine({attachWait:new Promise(resolve=>{ open=resolve; })}); const send=teamChatSender();
 const both=Promise.all([1,2].map(()=>send({key:'a:1',files:brief,attach:hermes.attach,start:hermes.start('1')})));
 open();
 assert.deepEqual(await both,[{state:'started',run:'run-1'},{state:'started',run:'run-1'}]);
 assert.deepEqual([hermes.attached.length,hermes.runs.size],[1,1]);
});

test('files of the same names, types and sizes but other bytes are another message', async () => {
 let open; const hermes=engine({attachWait:new Promise(resolve=>{ open=resolve; })}); const send=teamChatSender();
 const both=Promise.all([brief,[file('brief.txt','Launch on Monday')]].map(files=>send({key:'a:1',files,attach:hermes.attach,start:hermes.start('1')})));
 open();
 assert.deepEqual(await both,[{state:'started',run:'run-1'},{state:'failed'}]);
 assert.equal(hermes.attached.length,2);
});

test('a try that lost what the first staged is told the outcome is unresolved, every matching try after it too, and no second Run starts', async () => {
 const hermes=engine();
 await teamChatSender()({key:'a:1',files:brief,attach:hermes.attach,start:hermes.start('1')});
 // A restart: a new sender keeps nothing of the first. Its tries at once, and one after them, all hear the same.
 let open; const gate=new Promise(resolve=>{ open=resolve; });
 const slow=async files=>{ await gate; return hermes.attach(files); };
 const restarted=teamChatSender();
 const tries=Promise.all([1,2].map(()=>restarted({key:'a:1',files:brief,attach:slow,start:hermes.start('1')})));
 open();
 assert.deepEqual(await tries,[{state:'unresolved'},{state:'unresolved'}]);
 assert.deepEqual(await restarted({key:'a:1',files:brief,attach:hermes.attach,start:hermes.start('1')}),{state:'unresolved'});
 // Seen once, it holds: a later try is not asked of the Engine again, which may refuse it for room first.
 assert.deepEqual(await restarted({key:'a:1',files:brief,attach:hermes.attach,start:async()=>({state:'queueFull'})}),{state:'unresolved'});
 // More sends than the sender keeps: the first is let go.
 const send=teamChatSender({most:1});
 await send({key:'a:2',files:brief,attach:hermes.attach,start:hermes.start('2')});
 await send({key:'a:3',files:brief,attach:hermes.attach,start:hermes.start('3')});
 assert.deepEqual(await send({key:'a:2',files:brief,attach:hermes.attach,start:hermes.start('2')}),{state:'unresolved'});
 assert.equal(hermes.runs.size,3);
});

test('other files under a kept key fail; a refused or failed staging is not kept; no files stage nothing', async () => {
 const hermes=engine(); const send=teamChatSender();
 await send({key:'a:1',files:brief,attach:hermes.attach,start:hermes.start('1')});
 assert.deepEqual(await send({key:'a:1',files:[file('other.txt','x')],attach:hermes.attach,start:hermes.start('1')}),{state:'failed'});
 let tries=0;
 const refused=async()=>{ tries++; return {state:'refused'}; };
 assert.deepEqual(await send({key:'a:4',files:brief,attach:refused,start:hermes.start('4')}),{state:'filesRefused'});
 assert.deepEqual(await send({key:'a:4',files:brief,attach:async()=>({state:'unreachable'}),start:hermes.start('4')}),{state:'failed'});
 assert.deepEqual(await send({key:'a:4',files:brief,attach:hermes.attach,start:hermes.start('4')}),{state:'started',run:'run-2'});
 assert.equal(tries,1);
 const words=await send({key:'a:5',files:[],attach:()=>assert.fail('no files, no staging'),start:hermes.start('5')});
 assert.deepEqual(words,{state:'started',run:'run-3'});
 assert.deepEqual(await send({key:'a:6',files:[],attach:hermes.attach,start:async()=>({state:'keyConflict'})}),{state:'failed'});
});

// #4214: a start whose answer was lost may have made the Run, so the message is never told as not sent.
test('a start the Engine may have taken is unresolved, with files or without, and the same send asked again is its Run', async () => {
 const hermes=engine(); const send=teamChatSender();
 const lost=start=>{ let first=true; return async lines=>{ const run=await start(lines); if(first) { first=false; return startUnknown; } return run; }; };
 for(const [key,files] of [['1',[]],['2',brief]]) {
  const start=lost(hermes.start(key));
  assert.deepEqual(await send({key:`a:${key}`,files,attach:hermes.attach,start}),{state:'unresolved'});
  assert.deepEqual(await send({key:`a:${key}`,files,attach:hermes.attach,start}),{state:'started',run:`run-${key}`});
 }
 assert.equal(hermes.runs.size,2);
 assert.deepEqual(await send({key:'a:3',files:[],attach:hermes.attach,start:async()=>({state:'queueFull'})}),{state:'failed'},'refused before it was taken');
});
