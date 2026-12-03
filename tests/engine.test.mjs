import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeHermes } from './fake-hermes.mjs';
import { hermesEngine as engineFor } from '../lib/engine/contract.mjs';

const connection=fake=>({address:fake.address,profile:'writer',key:'test-only-key'});
const message={conversation:'conversation-1',input:'Plan the launch post',idempotencyKey:'conversation-1:message-1'};

test('the Hermes driver starts one run per idempotency key, in the conversation session',async()=>{
 const fake=await fakeHermes();
 try {
  const engine=engineFor(connection(fake));
  const run=await engine.start(message);
  assert.equal(typeof run,'string');
  assert.equal(await engine.start(message),run);
  assert.deepEqual(fake.settings.runs.map(({session,input})=>({session,input})),[{session:'conversation-1',input:'Plan the launch post'}]);
 } finally { await fake.close(); }
});

test('the Hermes driver reads a slow run as running, then completed with the reply, session and usage',async()=>{
 const fake=await fakeHermes(); fake.settings.pendingReads=1;
 try {
  const engine=engineFor(connection(fake)); const run=await engine.start(message);
  assert.deepEqual(await engine.read(run),{state:'running',reply:null,session:'conversation-1',usage:null});
  assert.deepEqual(await engine.read(run),{state:'completed',reply:'Reply to: Plan the launch post',session:'conversation-1',usage:{input:14000,output:12}});
 } finally { await fake.close(); }
});

test('the Hermes driver reads a cancelled or interrupted run as stopped, and keeps its usage',async()=>{
 for(const ending of ['cancelled','interrupted']) {
  const fake=await fakeHermes(); fake.settings.ending=ending; fake.settings.usage={input_tokens:900,output_tokens:7};
  try {
   const engine=engineFor(connection(fake));
   assert.deepEqual(await engine.read(await engine.start(message)),{state:'stopped',reply:null,session:'conversation-1',usage:{input:900,output:7}});
  } finally { await fake.close(); }
 }
});

test('the Hermes driver reads failed, lost and unreachable runs in the contract states',async()=>{
 const fake=await fakeHermes(); fake.settings.ending='failed'; fake.settings.usage=undefined;
 try {
  const engine=engineFor(connection(fake)); const run=await engine.start(message);
  assert.deepEqual(await engine.read(run),{state:'failed',reply:null,session:'conversation-1',usage:null});
  assert.deepEqual(await engine.read('run_unknown'),{state:'lost',reply:null,session:null,usage:null});
  fake.settings.status=500;
  assert.deepEqual(await engine.read(run),{state:'unreachable',reply:null,session:null,usage:null});
  assert.equal(await engine.start({...message,idempotencyKey:'other'}),null);
 } finally { await fake.close(); }
});

// #708: every Run carries how the Agent hands a file in its reply, with no words of its own before it.
test('a Run with no instructions still carries how the Agent hands a file in its reply',async()=>{
 const fake=await fakeHermes();
 try {
  const engine=engineFor(connection(fake));
  await engine.start({...message,idempotencyKey:'no-instructions'});
  assert.equal(fake.settings.runs[0].instructions,`To give the person a file you made (a PDF, an image, a spreadsheet, a page, any kind of file), save it in your work folder (/work/writer) and put its full path on a line of its own in your reply, as MEDIA:/work/writer/<path to the file>. gtmworks attaches that file to your reply for the person to open and download, whatever its kind, up to 25 MB; this replaces any other note you have on which files come through. Never convert a file into images to send it, and write no other path to it in your reply. Only files inside your own work folder can be attached, and two kinds beside them, each by its path on a MEDIA: line of its own in the same way: a video video_generate made for you, by the path it returned, and an image image_generate made for you, as MEDIA:/opt/data/profiles/writer/cache/generated/images/<its file name>.`);
 } finally { await fake.close(); }
});

test('the Hermes driver stops a run with the profile key and says whether Hermes accepted it',async()=>{
 const real=globalThis.fetch; const called=[];
 globalThis.fetch=async(url,init)=>{ called.push({url:String(url),method:init?.method,authorization:init?.headers?.Authorization,redirect:init?.redirect}); return new Response('{"status":"stopping"}',{status:called.length===1?200:409}); };
 try {
  const engine=engineFor({address:'http://127.0.0.1:9',profile:'writer',key:'test-only-key'});
  assert.equal(await engine.stop('run_1'),true);
  assert.equal(await engine.stop('run_1'),false);
  assert.deepEqual(called[0],{url:'http://127.0.0.1:9/p/writer/v1/runs/run_1/stop',method:'POST',authorization:'Bearer test-only-key',redirect:'manual'});
  // A key is never sent over plain HTTP to a public address.
  assert.equal(await engineFor({address:'http://hermes.example.com',profile:'writer',key:'k'}).stop('run_1'),false);
  assert.equal(called.length,2);
 } finally { globalThis.fetch=real; }
});
