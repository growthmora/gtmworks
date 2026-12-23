import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openTurn, openTurns, sendTurn, stoppableTurn, stopTurn, turnEvents } from '../lib/engine/turns.mjs';
import { startLost } from '../lib/engine/turns/events.mjs';
import { fake, connection, until, read, ended, liveOf, onTheFakeEngine } from './conversation-turns-helpers.mjs';

// The socket holder (lib/engine/turns.mjs) on the Hermes wire fake: a Turn that ends before it begins (#4183). The Engine
// starts a session's Agent after it took the message, and a Turn stopped or failed in that time never sends message.start
// (docs/engine-probes/conversation-socket.md, section 22). Every message ends, and none is left working for ever.

onTheFakeEngine();
const opened=async()=>{ const conversation=randomUUID(); const {session}=await openTurns(connection,{conversation,session:null}); return {conversation,session}; };
const ends=conversation=>turnEvents(conversation,0).filter(event=>event.kind==='end').map(event=>[event.turn,event.outcome]);

test('Stop before the Agent has started ends the Turn stopped: nothing of it runs, and the next message does',async()=>{
 const {conversation}=await opened();
 let start=()=>{}; fake.settings.chat.startLater=()=>new Promise(resolve=>{ start=resolve; });
 const sent=await sendTurn({conversation,text:'CALL skills_list {}\nREPLY never wanted'});
 assert.equal(openTurn(conversation),sent.turn);
 assert.equal(await stopTurn({conversation,turn:sent.turn}),'stopped');
 assert.equal(openTurn(conversation),null); assert.equal(stoppableTurn(conversation),null);
 start();
 const next=await sendTurn({conversation,text:'REPLY the next one'});
 await until(()=>ends(conversation).length===2,'both to end');
 assert.deepEqual(ends(conversation),[[sent.turn,'stopped'],[next.turn,'done']]);
 assert.ok(!read(conversation).some(line=>line.startsWith('skills_list')||line.includes('wanted')),read(conversation).join(' | '));
});

test('a Stop that reaches the Engine as the Turn begins stops that Turn, once',async()=>{
 const {conversation,session}=await opened();
 fake.settings.chat.startLater=async()=>{};
 const sent=await sendTurn({conversation,text:'DELAY 1\nREPLY never seen'});
 await until(()=>liveOf(session).running,'the Turn to begin');
 assert.equal(await stopTurn({conversation,turn:sent.turn}),'stopped');
 await ended(conversation);
 assert.deepEqual(ends(conversation),[[sent.turn,'stopped']]);
});

test('an Agent the Engine cannot start ends its message failed, by its cause, and a later one goes once it can',async()=>{
 const {conversation}=await opened();
 fake.settings.chat.cannotStart='No Anthropic credentials found. Run \'hermes auth add anthropic\' to sign in, or set ANTHROPIC_TOKEN / ANTHROPIC_API_KEY.';
 const sent=await sendTurn({conversation,text:'REPLY never'});
 await ended(conversation);
 assert.deepEqual(ends(conversation),[[sent.turn,'failed']]);
 assert.equal(turnEvents(conversation,0).findLast(event=>event.kind==='end').cause,'key');
 assert.equal(openTurn(conversation),null);
 fake.settings.chat.cannotStart=null;
 const next=await sendTurn({conversation,text:'REPLY now it can'});
 await ended(conversation,2);
 assert.deepEqual(ends(conversation).at(-1),[next.turn,'done']);
});

test('a message the Engine let go with one error event and no end is ended failed; an error beside a Turn still starting ends nothing',async()=>{
 const was=startLost.wait; startLost.wait=20;
 try {
  const {conversation,session}=await opened();
  // Let go from elsewhere: another client of the Engine interrupts the session before the Turn begins.
  fake.settings.chat.startLater=()=>new Promise(()=>{});
  const sent=await sendTurn({conversation,text:'REPLY never'});
  const chat=liveOf(session); chat.starting=null; chat.running=false;
  fake.settings.chat.error(chat,'Session no longer running before the agent was ready');
  await ended(conversation);
  assert.deepEqual(ends(conversation),[[sent.turn,'failed']]);
  // The Engine still starts this one's Agent while it says a model could not be switched: the Turn goes on.
  let start=()=>{}; fake.settings.chat.startLater=()=>new Promise(resolve=>{ start=resolve; });
  const next=await sendTurn({conversation,text:'REPLY all the same'});
  fake.settings.chat.error(chat,'Could not switch to configured model');
  await new Promise(resolve=>setTimeout(resolve,150));
  assert.equal(openTurn(conversation),next.turn);
  start();
  await ended(conversation,2);
  assert.deepEqual(ends(conversation).at(-1),[next.turn,'done']);
 } finally { startLost.wait=was; }
});
