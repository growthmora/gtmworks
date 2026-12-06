import test from 'node:test';
import assert from 'node:assert/strict';
import { handOffSlack, keysKept, startConversationTurn } from '../lib/conversation-start.mjs';

// #1500: a hand-off from the queue above the box asked again under its send key says how long ago it began (`ago`). The
// server's memory of send keys lives in its process: a key it never saw is sent now only when that memory is older than
// the hand-off and still keeps keys that old; otherwise the Engine may have taken it (a restart, or a key let go after
// ten minutes) and it is refused as unknown, for its person to decide. Nothing reaches the Engine or the database then.
const conversation='30000000-0000-0000-0000-000000000001';
const refusing={from(){ throw new Error('the database was read'); },rpc(){ throw new Error('the database was read'); }};
const send=(ago)=>startConversationTurn(refusing,refusing,{company:'c',person:'p',conversation,message:'REPLY queued',sendKey:crypto.randomUUID(),idle:true,...(ago!==undefined?{ago}:{})});
const unknown={state:'refused',error:'queueUnknown',status:409};

test('a hand-off asked again after the server restarted is unknown, never sent a second time',async()=>{
 const since=keysKept.since;
 try {
  // The process began keeping keys five seconds ago; the hand-off began a minute ago, before that.
  keysKept.since=()=>Date.now()-5000;
  assert.deepEqual(await send(60000),unknown);
  // Begun within the time the asking may take on its way of the restart, it is counted for a restart too.
  assert.deepEqual(await send(0),unknown);
 } finally { keysKept.since=since; }
});

test('a hand-off asked again near or past the ten minutes the server keeps keys is unknown: the asking may arrive after its key went',async()=>{
 const since=keysKept.since;
 try {
  keysKept.since=()=>Date.now()-60*60*1000;
  assert.deepEqual(await send(10*60*1000),unknown);
  // Left the browser within ten minutes, but within the time the asking may take on its way of their end.
  assert.deepEqual(await send(10*60*1000-handOffSlack),unknown);
  assert.deepEqual(await send(10*60*1000-1000),unknown);
 } finally { keysKept.since=since; }
});

test('a hand-off the server never saw, asked again while it has kept keys since before it began, is sent now',async()=>{
 const since=keysKept.since;
 try {
  keysKept.since=()=>Date.now()-60*60*1000;
  // Sent on: it goes on to open the Conversation's session, which reads the database.
  await assert.rejects(send(60000),/the database was read/);
  // Asked again just short of the ten minutes less the time on the way, the key's going cannot have passed it.
  await assert.rejects(send(10*60*1000-handOffSlack-1),/the database was read/);
  // A first hand-off says no `ago`, and is sent whatever the server's memory.
  keysKept.since=()=>Date.now();
  await assert.rejects(send(undefined),/the database was read/);
 } finally { keysKept.since=since; }
});
