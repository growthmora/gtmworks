import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forgetListeners } from '../lib/engine/transport.mjs';
import { fakeHermes, noProviderError, creditExhaustedError, apiKeyRefusedError, signInRefusedError, modelMissingError, failedRunText, usageLimitFirstError, usageLimitError } from './fake-hermes.mjs';
import { startRun, readRun, startNotReached, startUnknown } from '../lib/engine/runs.mjs';
import { hermesEngine as engineFor } from '../lib/engine/contract.mjs';

const connection=fake=>({address:fake.address,profile:'writer',key:'test-only-key'});

test('a message starts one run in the conversation session of the chosen profile',async()=>{
 const fake=await fakeHermes();
 try {
  const message={...connection(fake),input:'Plan the launch post',sessionKey:'conversation-1',idempotencyKey:'conversation-1:message-1'};
  const first=await startRun(message);
  assert.equal(typeof first,'string');
  assert.equal(await startRun(message),first);
  assert.equal(fake.settings.runs.length,1);
  const sent=fake.settings.requests.filter(request=>request.method==='POST');
  assert.deepEqual(sent.map(request=>request.path),['/p/writer/v1/runs','/p/writer/v1/runs']);
  assert.ok(sent.every(request=>request.authorization==='Bearer test-only-key'&&request.session==='conversation-1'&&request.idempotency==='conversation-1:message-1'));
  assert.equal(fake.settings.runs[0].input,'Plan the launch post');
 } finally { await fake.close(); }
});

// A Member's note travels as the run's own instructions (Hermes v0.23.0 /v1/runs `instructions`, an ephemeral prompt),
// never inside the message; a run without a note sends no instructions at all.
test('a run carries the sender\'s instructions only when it has them',async()=>{
 const fake=await fakeHermes();
 try {
  await startRun({...connection(fake),input:'Plan the week',instructions:'Answer in short points.',sessionKey:'s',idempotencyKey:'k1'});
  await startRun({...connection(fake),input:'And the next',sessionKey:'s',idempotencyKey:'k2'});
  assert.deepEqual(fake.settings.runs.map(run=>[run.input,run.instructions]),[['Plan the week','Answer in short points.'],['And the next',undefined]]);
 } finally { await fake.close(); }
});

test('a run is read as pending until Hermes reports its terminal status, output and session',async()=>{
 const fake=await fakeHermes(); fake.settings.pendingReads=1;
 try {
  const run=await startRun({...connection(fake),input:'Hello',sessionKey:'s',idempotencyKey:'k'});
  assert.deepEqual(await readRun({...connection(fake),run}),{status:'running',output:null,session:'s',usage:null});
  assert.deepEqual(await readRun({...connection(fake),run}),{status:'completed',output:'Reply to: Hello',session:'s',usage:{input:14000,output:12}});
  fake.settings.status=500;
  assert.deepEqual(await readRun({...connection(fake),run}),{status:'unreachable',output:null,session:null,usage:null});
 } finally { await fake.close(); }
});

// A start whose answers are lost (the driver asks twice) may have started the run: it is unknown, never "not started",
// and asking again with the same key and body replays that run. The same key with another body is refused, as the pinned release refuses it.
test('a lost start answer is unknown, and the same key with another body is refused',async()=>{
 const fake=await fakeHermes(); fake.settings.loseStarts=2;
 try {
  const start={...connection(fake),input:'Plan the week',instructions:'Answer in short points.',sessionKey:'s',idempotencyKey:'k'};
  assert.equal(await startRun(start),startUnknown);
  assert.equal(fake.settings.runs.length,1);
  const run=await startRun(start);
  assert.equal(run,fake.settings.runs[0].id);
  // The pinned release answers 409 idempotency_key_conflict (api_server_runs.py 558): the caller decides what it knows (#708, #882).
  assert.deepEqual(await startRun({...start,instructions:'Changed note.'}),{state:'keyConflict'});
  assert.equal(fake.settings.runs.length,1);
 } finally { await fake.close(); }
});

// A start the Engine answers late is answered when the Engine closes, not cut off (#1272): every browser spec file of a
// lane starts its own fake Engine at one address, and a start whose answer a close cut was asked again by the app, under
// the same key, of the next file's Engine, which ran the earlier file's message on its own accounts.
test('a start answered late is answered with its Run when the Engine closes, and nothing is asked again',async()=>{
 const fake=await fakeHermes(); fake.settings.startDelay=60000;
 let closed=false;
 try {
  const started=startRun({...connection(fake),input:'Plan the December campaign',sessionKey:'s',idempotencyKey:'k'});
  for(const until=Date.now()+5000;!fake.settings.runs.length;) { assert.ok(Date.now()<until,'the start reached the Engine'); await new Promise(resolve=>setTimeout(resolve,5)); }
  // A second start has reached the Engine and is still being read when the close begins: it is answered too.
  fake.settings.answerDelay=300;
  const during=startRun({...connection(fake),input:'And the newsletter',sessionKey:'s2',idempotencyKey:'k2'});
  for(const until=Date.now()+5000;fake.settings.openNow<2;) { assert.ok(Date.now()<until,'the second start reached the Engine'); await new Promise(resolve=>setTimeout(resolve,5)); }
  const began=Date.now();
  await fake.close(); closed=true;
  assert.equal(await started,fake.settings.runs[0].id);
  assert.equal(await during,fake.settings.runs[1].id);
  assert.ok(Date.now()-began<5000,'the close does not wait out the delay');
  assert.equal(fake.settings.runs.length,fake.settings.requests.filter(request=>request.method==='POST').length);
 } finally { if(!closed) await fake.close(); }
});

// Only the first attempt can prove a run did not start. Once an answer was lost, a later refusal or a closed
// connection proves nothing about the run the first attempt may have started; a gateway's 502, 503 or 504 never does.
test('after a lost answer every failure is unknown, and a gateway error is never a refusal',async()=>{
 const real=globalThis.fetch;
 const failing=code=>Object.assign(new TypeError('fetch failed'),{cause:{code}});
 const start={address:'http://127.0.0.1:8642',profile:'writer',key:'test-only-key',input:'Hello',sessionKey:'s',idempotencyKey:'k'};
 // Each scripted list starts on a listener with no health kept (the backoff has its own tests, engine-transport.test.mjs).
 const answers=list=>{ forgetListeners(); const queue=[...list]; globalThis.fetch=async()=>{ const next=queue.shift(); if(next instanceof Error) throw next; return new Response(JSON.stringify({error:{message:'x'}}),{status:next}); }; };
 try {
  answers([failing('UND_ERR_SOCKET'),failing('ECONNREFUSED')]); assert.equal(await startRun(start),startUnknown);
  answers([failing('UND_ERR_SOCKET'),400]); assert.equal(await startRun(start),startUnknown);
  for(const status of [502,503,504]) { answers([status,status]); assert.equal(await startRun(start),startUnknown,String(status)); }
  answers([failing('ECONNREFUSED')]); assert.equal(await startRun(start),startNotReached,'a first start nothing connected to never reached Hermes');
  answers([409]); assert.equal(await startRun(start),null);
 } finally { globalThis.fetch=real; }
});

test('a refused Hermes starts no run, and one nothing connects to is never reached',async()=>{
 const fake=await fakeHermes(); const input={...connection(fake),input:'Hello',sessionKey:'s',idempotencyKey:'k'};
 try {
  assert.equal(await startRun({...input,key:'wrong'}),null);
  // Hermes's own error answer is a refusal; a gateway's 502, 503 or 504 is not (next test).
  fake.settings.status=500;
  assert.equal(await startRun(input),null);
 } finally { await fake.close(); }
 // A Hermes nothing can connect to starts no run. (A request on a socket the closed fake dropped after an earlier answer
 // is unknown instead: whether it reached Hermes cannot be told.)
 const gone=await fakeHermes(); const address=gone.address; await gone.close();
 assert.equal(await startRun({...input,address}),startNotReached);
 // The same Hermes on a retry proves nothing: an earlier attempt may have reached it.
 assert.equal(await startRun({...input,address,retry:true}),startUnknown);
});

test('a key is never sent to Hermes over plain HTTP on a public address',async()=>{
 const real=globalThis.fetch; const called=[];
 globalThis.fetch=async(...args)=>{ called.push(String(args[0])); return new Response('{}',{status:202}); };
 try {
  const exposed={address:'http://hermes.example.com',profile:'writer',key:'test-only-key'};
  assert.equal(await startRun({...exposed,input:'Hello',sessionKey:'s',idempotencyKey:'k'}),null);
  assert.deepEqual(await readRun({...exposed,run:'run_1'}),{status:'unreachable',output:null,session:null,usage:null});
  assert.deepEqual(called,[]);
 } finally { globalThis.fetch=real; }
});

test('a run Hermes no longer knows is read as lost, not as unreachable',async()=>{
 const fake=await fakeHermes();
 try {
  assert.deepEqual(await readRun({...connection(fake),run:'run_unknown'}),{status:'lost',output:null,session:null,usage:null});
 } finally { await fake.close(); }
 // Any other 404 (a wrong address, a proxy) is not Hermes forgetting the run: it stays open.
 const real=globalThis.fetch;
 globalThis.fetch=async()=>new Response('<html>Not Found</html>',{status:404});
 try { assert.deepEqual(await readRun({address:'http://127.0.0.1:9',profile:'writer',key:'k',run:'run_1'}),{status:'unreachable',output:null,session:null,usage:null}); }
 finally { globalThis.fetch=real; }
});

test('a run that failed because the Engine has no model provider says so; any other failure does not',async()=>{
 const fake=await fakeHermes(); fake.settings.ending='failed'; fake.settings.failure=noProviderError;
 try {
  // The pinned release's record for a failure before the turn began carries a plain "couldn't connect" line in output;
  // the AuthError's own words ride on the run.failed event's error, which is where the cause is read (#1101).
  const start={...connection(fake),input:'Hello',sessionId:'s',idempotencyKey:'k'};
  const run=await startRun(start);
  assert.deepEqual(await readRun({...connection(fake),run}),{status:'failed',output:null,session:'s',usage:null,noModel:true});
  assert.equal((await engineFor(connection(fake)).read(run)).noModel,true);
  // Another Run, failed at model resolution for a refused key: its event names no provider cause, and neither does the record.
  fake.settings.failure='⚠️ Provider authentication failed: HTTP 401: invalid x-api-key';
  const other=await startRun({...start,idempotencyKey:'k2'});
  assert.equal((await readRun({...connection(fake),run:other})).noModel,undefined);
  assert.equal((await engineFor(connection(fake)).read(other)).noModel,undefined);
 } finally { await fake.close(); }
});

test('a run that failed for no credit, a refused key or sign-in, a missing model or no account left says which; any other failure does not',async()=>{
 const fake=await fakeHermes(); fake.settings.ending='failed';
 try {
  const run=await startRun({...connection(fake),input:'Hello',sessionKey:'s',idempotencyKey:'k'});
  for(const [sentence,reason] of [[creditExhaustedError,'credit'],[apiKeyRefusedError,'key'],[signInRefusedError,'key'],[modelMissingError,'model'],
   // #622: every account of the model, and the Fallback model's when there is one, ran out (the pinned Engine's
   // exhausted rate-limit copy, agent/turn_failure_copy.py), after one attempt or several.
   [fake.settings.noAccountText,'access'],['Claude is rate-limiting requests right now — it looks temporarily unavailable.','access']]) {
   fake.settings.failure=sentence;
   assert.equal((await readRun({...connection(fake),run})).modelRefused,reason);
   assert.equal((await engineFor(connection(fake)).read(run)).modelRefused,reason);
  }
  fake.settings.failure=failedRunText;
  assert.equal((await readRun({...connection(fake),run})).modelRefused,undefined);
  assert.equal((await engineFor(connection(fake)).read(run)).modelRefused,undefined);
 } finally { await fake.close(); }
});

// #644: a completed Run names the model that answered it (`served`, the pinned Engine's runtime pair, which names the
// Fallback model after a move to it) and the model the Run named (`chosen`), or none when it ran on its profile's own.
test('a completed run names the model that answered it and the one it was asked to run on',async()=>{
 const fake=await fakeHermes();
 fake.settings.profiles.set('writer',{soul:'',provider:'openai-codex',model:'gpt-5.5',key:'test-only-key',config:{fallback_providers:[{provider:'anthropic',model:'claude-sonnet-4-6'}]},credentials:{}});
 fake.settings.defaultPool['openai-codex']=[{id:'c0dex1',label:'a',auth_type:'oauth',source:'device_code',priority:0,access_token:'t'}];
 fake.settings.defaultPool.anthropic=[{id:'c1aude',label:'b',auth_type:'oauth',source:'claude_code',priority:0,access_token:'t'}];
 try {
  const own=await startRun({...connection(fake),input:'Hello',sessionKey:'s',idempotencyKey:'k1'});
  const read=await engineFor(connection(fake)).read(own);
  assert.deepEqual([read.served,read.chosen],[{provider:'openai-codex',model:'gpt-5.5'},undefined]);
  // Every ChatGPT account ran out: the Fallback model answered a Run that named ChatGPT.
  fake.settings.outOfQuota.add('c0dex1');
  const moved=await startRun({...connection(fake),input:'Hello',model:{provider:'openai-codex',model:'gpt-5.5'},sessionKey:'s',idempotencyKey:'k2'});
  const after=await engineFor(connection(fake)).read(moved);
  assert.deepEqual([after.served,after.chosen],[{provider:'anthropic',model:'claude-sonnet-4-6'},{provider:'openai-codex',model:'gpt-5.5'}]);
  // A Run still running, or one that failed, names neither.
  fake.settings.ending='failed';
  const failed=await engineFor(connection(fake)).read(await startRun({...connection(fake),input:'Hello',sessionKey:'s',idempotencyKey:'k3'}));
  assert.deepEqual([failed.served,failed.chosen],[undefined,undefined]);
 } finally { await fake.close(); }
});

// #642: a ChatGPT account's HTTP 429 usage_limit_reached, in both of the pinned Engine's texts for it (measured): the
// Run that met it, and every later Run, which the Engine fails at once. Each is no access, with when the usage resets;
// a usage limit that names no reset, or a short rate limit, names none.
test('a run that failed on a usage limit is no access, with when the limit resets when the Engine names it',async()=>{
 const fake=await fakeHermes(); fake.settings.ending='failed';
 try {
  const run=await startRun({...connection(fake),input:'Hello',sessionKey:'s',idempotencyKey:'k'});
  for(const [sentence,seconds] of [[usageLimitFirstError,(120*60+58)*60],[usageLimitError,121*3600],
   ['⏱️ The AI model service\'s usage limit is reached; it resets in ~45 min. Use /retry after that, or /model to switch models.',45*60]]) {
   fake.settings.failure=sentence;
   const before=Date.now();
   for(const read of [await readRun({...connection(fake),run}),await engineFor(connection(fake)).read(run)]) {
    assert.equal(read.modelRefused,'access',sentence);
    const at=Date.parse(read.resetsAt??'');
    assert.ok(at>=before+seconds*1000-1000&&at<=Date.now()+seconds*1000+1000,`${sentence}: ${read.resetsAt}`);
   }
  }
  fake.settings.failure='⚠️ Something went wrong and I couldn\'t finish this reply. Your plan\'s usage limit has been reached. Please wait until it resets.\nUse /retry to try again.';
  assert.equal((await readRun({...connection(fake),run})).modelRefused,'access');
  assert.equal((await readRun({...connection(fake),run})).resetsAt,undefined);
  fake.settings.failure='⏱️ The AI model service is rate-limiting requests. Wait a moment, then use /retry.';
  assert.equal((await readRun({...connection(fake),run})).modelRefused,undefined);
  assert.equal((await readRun({...connection(fake),run})).resetsAt,undefined);
 } finally { await fake.close(); }
});

test('a Hermes answer larger than the limit is not read to its end, and its run is failed',async()=>{
 const real=globalThis.fetch; let pulled=0;
 const chunk=new Uint8Array(64*1024).fill(32);
 // A chunked body with no Content-Length that never ends.
 globalThis.fetch=async()=>new Response(new ReadableStream({pull(controller){ pulled++; controller.enqueue(pulled===1?new TextEncoder().encode('{"status":"completed","output":"'):chunk); }}),{status:200});
 try {
  assert.deepEqual(await readRun({address:'http://127.0.0.1:9',profile:'writer',key:'k',run:'run_1'}),{status:'failed',output:null,session:null,usage:null});
  assert.ok(pulled<=4*16+2,`read ${pulled} chunks`);
 } finally { globalThis.fetch=real; }
});

// A failed Run's cause is read from its event stream under the request's own time: a stream that answered and then
// stalls names no cause, and never holds the read that asked for the Run (#1101).
test('a failed Run whose event body stalls after its head names no cause and does not hold its read',async()=>{
 const { createServer }=await import('node:http');
 const server=createServer((request,response)=>{
  if(String(request.url).endsWith('/events')) {
   response.writeHead(200,{'Content-Type':'text/event-stream'});
   response.write('data: {"seq":0,"event":"tool.started"}\n\n');
   return;
  }
  response.writeHead(200,{'Content-Type':'application/json'});
  response.end(JSON.stringify({status:'failed',output:'The model call was refused.'}));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve(undefined)));
 try {
  const address=`http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */(server.address()).port}`;
  const began=Date.now();
  const read=await readRun({address,profile:'writer',key:'test-only-key',run:'run_1'});
  assert.equal(read.status,'failed');
  assert.ok(Date.now()-began<8000,'the stalled body did not hold the read');
 } finally { server.closeAllConnections(); server.close(); }
});


// A Run the Engine queued by delivery (a Team chat Turn's) records the provider's answer alone and no output (measured on
// the pinned release): the status in it names the cause, and a rate limit or an unnamed error names none.
test('a failed delivery Run says which cause its provider\'s answer names',async()=>{
 const { createServer }=await import('node:http');
 let error='';
 const server=createServer((request,response)=>{
  if(String(request.url).endsWith('/events')) {
   response.writeHead(200,{'Content-Type':'text/event-stream'});
   return void response.end(`data: ${JSON.stringify({seq:0,event:'run.failed',error})}\n\n`);
  }
  response.writeHead(200,{'Content-Type':'application/json'});
  response.end(JSON.stringify({status:'failed',error,delivery_id:'0'.repeat(32)}));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve(undefined)));
 try {
  const address=`http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */(server.address()).port}`;
  for(const [said,cause] of [['HTTP 401: Incorrect API key provided','key'],['HTTP 403: Forbidden','key'],['HTTP 402: Insufficient credits','credit'],
   ['HTTP 404: The model `gpt-9` does not exist or you do not have access to it.','model'],['HTTP 400: gpt-9 is not a valid model ID','model'],
   ['HTTP 429: You exceeded your current quota, please check your plan and billing details.','credit'],
   ['HTTP 429: Too many requests',undefined],['HTTP 500: upstream error',undefined],['The tool could not sign in: unauthorized',undefined]]) {
   error=/** @type {string} */(said);
   assert.equal((await readRun({address,profile:'writer',key:'test-only-key',run:'run_1'})).modelRefused,cause,error);
  }
 } finally { server.closeAllConnections(); server.close(); }
});
