import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { attachTeamChatFiles, openTurn, openTurns, sendTurn } from '../lib/engine/turns.mjs';
import { linkKey, linkOf } from '../lib/engine/turns/socket.mjs';
import { warmTurns } from '../lib/engine/turns/handover.mjs';
import { bodyLimit } from '../lib/engine/transport.mjs';
import { fake, connection, KEY, PROFILE, until, read, ended, liveOf, onTheFakeEngine } from './conversation-turns-helpers.mjs';

// The socket holder (lib/engine/turns/) on the Hermes wire fake: a Conversation whose stored transcript is longer than one
// frame gtmworks takes (`bodyLimit`, #5442). The Engine answers a `session.resume` with the whole transcript unless it is
// asked to leave it out, and an answer past the limit is dropped, so nothing could be sent in a long Conversation.

onTheFakeEngine();

const long='a long reply '.repeat(Math.ceil(bodyLimit/13)+1);
const transcript=()=>[{role:'user',content:'The first message',timestamp:1},{role:'assistant',content:long,timestamp:2}];
/** A stored session longer than a frame, which no socket holds. */
const longSession=(profile=PROFILE)=>{ const session=`local-${randomUUID()}`; fake.settings.sessions.set(session,{profile,messages:transcript()}); return session; };

test('a message sent in a Conversation longer than one frame starts its Turn, and is answered',async()=>{
 const conversation=randomUUID(); const session=longSession();
 assert.deepEqual(await openTurns(connection,{conversation,session}),{state:'open',session,made:false});
 const sent=await sendTurn({conversation,text:'REPLY still here'});
 assert.equal(sent.state,'started');
 await ended(conversation);
 assert.deepEqual(read(conversation),['turn','still ','here','end done']);
});

test('a Turn in a Conversation longer than one frame is followed to its end after the socket dropped',async()=>{
 const conversation=randomUUID(); const {session}=await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'DELAY 1\nREPLY after the drop'});
 await until(()=>liveOf(session)?.running,'the Turn to run');
 fake.settings.sessions.get(session).messages.unshift(...transcript());
 for(const socket of fake.settings.chat.sockets) socket.terminate();
 await until(()=>fake.settings.chat.sockets.size===0,'the socket to drop');
 await until(()=>liveOf(session).sockets.size===1,'the session to be attached again');
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation);
 assert.deepEqual(read(conversation),['turn','after ','the ','drop','end done']);
 assert.equal(openTurn(conversation),null); assert.equal(sent.state,'started');
});

test('a file is put on a Team chat longer than one frame',async()=>{
 const profile='ag-3a000000000000000000000000005442'; const work=`/opt/data/work/${profile}`;
 fake.settings.profiles.set(profile,{...fake.settings.profiles.get(PROFILE)});
 fake.settings.files.set(work,[]);
 const made=await fetch(`${fake.address}/p/${profile}/api/sessions`,{method:'POST',headers:{authorization:`Bearer ${KEY}`,'content-type':'application/json'},body:JSON.stringify({title:'Bot Chat'})});
 const chat=(await made.json()).session.id;
 fake.settings.botChats.set(profile,{id:chat,title:'Bot Chat'});
 fake.settings.sessions.get(chat).messages.push(...transcript());
 const sent=await attachTeamChatFiles({...connection,profile},{session:chat,files:[{name:'brief.txt',type:'text/plain',body:new TextEncoder().encode('Launch on Sunday.')}]});
 assert.deepEqual(sent,{state:'attached',refs:[`@file:/opt/data/profiles/${profile}/attachments/brief.txt`],paths:[`/work/${profile}/attachments/brief.txt`]});
});

test('a process that takes over attaches to a Conversation longer than one frame before it takes it',async()=>{
 const session=longSession(); const key=linkKey(connection);
 await warmTurns(new Map([[key,connection]]),[{link:key,profile:PROFILE,stored:session}]);
 assert.equal(/** @type {any} */(linkOf(connection)).warm?.get(session),liveOf(session).live);
});

test('a frame dropped for its size writes one line with its length, and none of its text',async context=>{
 const said=context.mock.method(console,'error',()=>{});
 await openTurns(connection,{conversation:randomUUID(),session:null});
 const event=JSON.stringify({jsonrpc:'2.0',method:'event',params:{type:'message.delta',session_id:'x',payload:{text:long}}});
 for(const socket of fake.settings.chat.sockets) socket.send(event);
 await until(()=>said.mock.callCount()>0,'the line');
 assert.deepEqual(said.mock.calls.map(call=>call.arguments),[[JSON.stringify({event:'engine_frame_dropped',length:event.length,limit:bodyLimit})]]);
});
