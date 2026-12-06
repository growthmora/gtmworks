import test from 'node:test';
import assert from 'node:assert/strict';
import { startConversationTurn } from '../lib/conversation-start.mjs';

// #1500: a hand-off from the queue above the box asked again under its send key (`again`), its first asking's answer
// lost. The server answers a key it remembers with the Turn it started; one it does not know it never sends, however long
// the asking took on its way: the first may still be on its way, or have been taken before a restart or before the key
// was let go after ten minutes, and the Engine's socket carries no key to say. Nothing reaches the Engine or the database.
const conversation='30000000-0000-0000-0000-000000000001';
const refusing={from(){ throw new Error('the database was read'); },rpc(){ throw new Error('the database was read'); }};
const send=(sendKey,again)=>startConversationTurn(refusing,refusing,{company:'c',person:'p',conversation,message:'REPLY queued',sendKey,idle:true,...(again?{again:true}:{})});
const unknown={state:'refused',error:'queueUnknown',status:409};

test('a hand-off asked again under a key the server does not know is unknown, never sent, whatever the delay',async()=>{
 // Asked again at once, or an hour on, past the ten minutes a key is kept: a delay on the way changes nothing.
 const realNow=Date.now;
 try {
  assert.deepEqual(await send(crypto.randomUUID(),true),unknown);
  Date.now=()=>realNow()+60*60*1000;
  assert.deepEqual(await send(crypto.randomUUID(),true),unknown);
 } finally { Date.now=realNow; }
});

test('a first hand-off says nothing of being asked again, and is sent',async()=>{
 await assert.rejects(send(crypto.randomUUID(),false),/the database was read/);
});
