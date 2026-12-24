import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { resolve } from 'node:path';

// The updater's question before an automatic update (#2119, #3096). Each stand-in takes the port the OS hands it (#2150),
// and the script is told that port as the line's third field; the fourth is the Engine's own live answer, as the updater
// read it through the gateway's control socket inside the Engine.
const answer=(t,seen,body,address)=>new Promise(resolve=>{
 const server=createServer((request,response)=>{
  seen.push({address,authorization:request.headers.authorization,path:request.url});
  response.writeHead(200,{'Content-Type':'application/json'});
  response.end(JSON.stringify(body));
 });
 t.after(()=>server.close());
 server.listen(0,address,()=>resolve(server));
});
const ask=async input=>{
 const run=spawn(process.execPath,[resolve('scripts/engines-busy.mjs')],{stdio:['pipe','pipe','pipe']});
 let out=''; run.stdout.on('data',chunk=>{ out+=chunk; });
 run.stdin.end(input);
 const status=await new Promise(resolve=>run.on('exit',resolve));
 assert.equal(status,0);
 return out;
};
// The gateway as the pinned Engine names itself on identify, before and after its active-work answer.
const gateway={kind:'hermes-gateway',pid:202,start_time:29429,hermes_home:'/opt/data'};
const live=(work,{before=gateway,after=gateway,home='/opt/data',...more}={})=>JSON.stringify({home,before,work,after,...more});

test('without a live answer (an updater from before #3096), engines-busy reads each Engine\'s saved count as before', async t => {
 const seen=[];
 const busy=await answer(t,seen,{gateway_busy:true,active_agents:2},'127.0.0.1');
 const idle=await answer(t,seen,{gateway_busy:false,active_agents:0},'127.0.0.2');
 const second=await answer(t,seen,{gateway_busy:true,active_agents:0},'127.0.0.3');
 const out=await ask(`127.0.0.1\tbusy-key\t${busy.address().port}\n127.0.0.3\tbusy-key\t${second.address().port}\n127.0.0.2\tidle-key\t${idle.address().port}\nno-such-engine.test\tdead-key\t${busy.address().port}\n`);
 // One line, the Engines joined, as the updater before #3096 reads it.
 assert.equal(out,'Engine 127.0.0.1: 2 Agents working; Engine 127.0.0.3: 1 Agent working\n');
 // The key reaches the Engine as its Bearer token, and no key is printed.
 assert.ok(seen.some(one=>one.address==='127.0.0.1'&&one.authorization==='Bearer busy-key'&&one.path==='/health/detailed'));
 assert.ok(seen.some(one=>one.address==='127.0.0.2'&&one.authorization==='Bearer idle-key'));
 assert.ok(!out.includes('busy-key')&&!out.includes('idle-key')&&!out.includes('dead-key'));
});

// The stale count: the gateway's saved snapshot says an Agent works, its own live loop says nothing runs.
test('a live idle answer from the gateway that serves the Engine outweighs a stale saved count, and is noted', async t => {
 const seen=[];
 const stale=await answer(t,seen,{gateway_busy:true,active_agents:1},'127.0.0.1');
 const out=await ask(`127.0.0.1\tkey\t${stale.address().port}\t${live({pid:202,active_agents:0,kinds:{}})}\n`);
 assert.equal(out,'Note: Engine 127.0.0.1 is idle on its live check, though its saved count says 1 Agent working\n');
});

// The opposite mismatch: live work the saved count leaves out (a background delegation, which active_agents never counts).
test('live work holds the update even when the saved count says none, a delegation included', async t => {
 const seen=[];
 const zero=await answer(t,seen,{gateway_busy:false,active_agents:0},'127.0.0.1');
 const other=await answer(t,seen,{gateway_busy:false,active_agents:0},'127.0.0.2');
 const out=await ask([
  `127.0.0.1\tkey\t${zero.address().port}\t${live({pid:202,active_agents:0,kinds:{delegation:1}})}`,
  `127.0.0.2\tkey\t${other.address().port}\t${live({pid:202,active_agents:2,kinds:{chat:1,cron:1}})}`,''].join('\n'));
 assert.equal(out,[
  'Engine 127.0.0.1: 1 Agent working (1 delegation, on its live check); Engine 127.0.0.2: 2 Agents working (1 chat, 1 cron, on its live check)',
  'Note: Engine 127.0.0.1\'s saved count says none, though its live check finds work; Engine 127.0.0.2\'s saved count says none, though its live check finds work',''].join('\n'));
});

// A live reply that is not proof of idle: none, unsupported (the verb unknown), malformed, or from another gateway.
test('a missing, malformed or mismatched live answer is not proof of idle, and the saved count says what is known', async t => {
 const seen=[];
 const zero=await answer(t,seen,{gateway_busy:false,active_agents:0},'127.0.0.1');
 const one=await answer(t,seen,{gateway_busy:true,active_agents:1},'127.0.0.2');
 const port=zero.address().port;
 const cases=[
  ['',/its live check did not answer/],
  ['not json',/its live check did not answer/],
  [live(null),/its live check did not answer/],
  [live({pid:202,active_agents:'0',kinds:{}}),/its live check answered in a form it does not know/],
  [live({pid:202,active_agents:0,kinds:null}),/its live check answered in a form it does not know/],
  [live({pid:999,active_agents:0,kinds:{}}),/its live check answered from another gateway/],
  [live({pid:202,active_agents:0,kinds:{}},{after:{...gateway,pid:303}}),/its live check answered from another gateway/],
  [live({pid:202,active_agents:0,kinds:{}},{after:{...gateway,start_time:1}}),/its live check answered from another gateway/],
  [live({pid:202,active_agents:0,kinds:{}},{home:'/opt/other'}),/its live check answered from another gateway/],
  [live({pid:202,active_agents:0,kinds:{}},{before:{...gateway,kind:'hermes-dashboard'}}),/its live check answered from another gateway/],
  [live({pid:202,active_agents:0,kinds:{}},{before:null}),/its live check did not answer/],
  // An identity with no pid or start time names no gateway, even when both sides of the comparison lack it alike.
  [live({active_agents:0,kinds:{}},{before:{kind:'hermes-gateway',hermes_home:'/opt/data'},after:{kind:'hermes-gateway',hermes_home:'/opt/data'}}),/its live check answered from another gateway/],
  [live({pid:null,active_agents:0,kinds:{}},{before:{...gateway,pid:null},after:{...gateway,pid:null}}),/its live check answered from another gateway/],
 ];
 for(const [reply,why] of cases) {
  const out=await ask(`127.0.0.1\tkey\t${port}\t${reply}\n`);
  assert.match(out,new RegExp(`^Unverified: Engine 127\\.0\\.0\\.1: ${why.source}, and its saved count alone is no proof it is idle\\n$`),reply);
 }
 const counted=await ask(`127.0.0.2\tkey\t${one.address().port}\tnot json\n`);
 assert.equal(counted,'Unverified: Engine 127.0.0.2: its live check did not answer, and its saved count says 1 Agent working\n');
 const silent=await ask(`no-such-engine.test\tkey\t${port}\t\n`);
 assert.equal(silent,'Unverified: Engine no-such-engine.test: neither its live check nor its health answered\n');
});

test('an Engine confirmed stopped holds nothing: an update cannot cut work on an Engine that is down', async t => {
 const seen=[];
 const stale=await answer(t,seen,{gateway_busy:true,active_agents:1},'127.0.0.1');
 assert.equal(await ask(`127.0.0.1\tkey\t${stale.address().port}\tstopped\n`),'');
 assert.deepEqual(seen,[],'a stopped Engine is not asked for its saved count');
});

test('nothing about the work itself is printed: only kinds and counts, never a goal, a session or a key', async t => {
 const seen=[];
 const zero=await answer(t,seen,{gateway_busy:false,active_agents:0},'127.0.0.1');
 const reply=live({pid:202,active_agents:1,kinds:{'chat":"secret goal':1,'chat':1}});
 const out=await ask(`127.0.0.1\tsecret-key\t${zero.address().port}\t${reply}\n`);
 assert.equal(out,'Engine 127.0.0.1: 2 Agents working (1 chat, 1 other, on its live check)\nNote: Engine 127.0.0.1\'s saved count says none, though its live check finds work\n');
 assert.ok(!out.includes('secret'));
});

// Any kind name adds to the count (#3116): one an object inherits (constructor) or one that sets its prototype
// (__proto__) is a kind like any other, so the Engine reads as working with the work it has.
test('a kind named constructor or __proto__ still counts, so an Engine with work never reads as idle', async t => {
 const seen=[];
 const zero=await answer(t,seen,{gateway_busy:false,active_agents:0},'127.0.0.1');
 const reply=live({pid:202,active_agents:0,kinds:{constructor:2,['__proto__']:1}});
 const out=await ask(`127.0.0.1\tkey\t${zero.address().port}\t${reply}\n`);
 assert.equal(out,'Engine 127.0.0.1: 3 Agents working (1 __proto__, 2 constructor, on its live check)\nNote: Engine 127.0.0.1\'s saved count says none, though its live check finds work\n');
});

// #4492: a private Conversation's Turn runs in the Engine's other process, which the gateway's own report does not see
// (docs/engine-probes/agents-update.md): the management listener's idle proof answers for it.
test('a private Conversation at work holds the update though the gateway runs nothing, and one that cannot be asked about is no proof of idle', async t => {
 const seen=[];
 const zero=await answer(t,seen,{gateway_busy:false,active_agents:0},'127.0.0.1');
 const says=async(work,management)=>ask(`127.0.0.1\tkey\t${zero.address().port}\t${live({pid:202,...work},{management})}\n`);
 const none={active_agents:0,kinds:{}};
 assert.equal(await says(none,{idle:true}),'');
 assert.equal(await says(none,{idle:false}),'Engine 127.0.0.1: 1 Agent working (1 conversation, on its live check)\n','the gateway\'s saved count is no signal that disagrees');
 assert.equal(await says({active_agents:1,kinds:{chat:1}},{idle:false}),
  'Engine 127.0.0.1: 2 Agents working (1 chat, 1 conversation, on its live check)\nNote: Engine 127.0.0.1\'s saved count says none, though its live check finds work\n');
 for(const unknown of [null,{idle:null},{}]) assert.equal(await says(none,unknown),'Unverified: Engine 127.0.0.1: its private Conversations could not be asked about, and its saved count alone is no proof it is idle\n');
});
