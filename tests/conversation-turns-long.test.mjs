import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { attachTeamChatFiles, branchTurns, forgetTurns, openTurn, openTurns, rerunTurn, scheduledRetry, sendTurn, turnRow } from '../lib/engine/turns.mjs';
import { linkKey, linkOf, ready } from '../lib/engine/turns/socket.mjs';
import { giveTurns, holdTurns, packRecord, takeTurns, unpackRecord, warmTurns } from '../lib/engine/turns/handover.mjs';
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
/** The rows of a Conversation as long as that one is in people's hands: many messages, none of them long. */
const manyRows=()=>Array.from({length:240},(_,at)=>{
 const id=++fake.settings.chat.rows; const words=at%2?'a long reply '.repeat(3000):`Message ${at/2}`;
 return {role:at%2?'assistant':'user',content:words,timestamp:at+1,id,row_id:id,message_uid:randomUUID()};
});
/** A Conversation opened on a stored session of many rows, longer than a frame. */
const longConversation=async()=>{
 const conversation=randomUUID(); const session=longSession(); fake.settings.sessions.get(session).messages=manyRows();
 assert.ok(JSON.stringify(fake.settings.sessions.get(session).messages).length>bodyLimit);
 assert.equal((await openTurns(connection,{conversation,session})).state,'open');
 return {conversation,session};
};
const rowsOf=session=>fake.settings.sessions.get(session).messages;
const words=session=>rowsOf(session).filter(row=>row.role==='user').map(row=>row.content);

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

// #5444: what follows reads the session a page at a time, or asks for an answer without the transcript.
test('Regenerate runs the last message again in a Conversation longer than one frame, and Rerun an earlier one, its first too',async()=>{
 const {conversation,session}=await longConversation();
 const last=await rerunTurn({conversation,row:rowsOf(session).at(-2).id,text:'REPLY regenerated',latest:true});
 assert.equal(last.state,'started');
 await ended(conversation);
 assert.equal(rowsOf(session).length,240); assert.equal(rowsOf(session).at(-1).content,'regenerated');
 // One that is not the newest is never cut by Regenerate.
 assert.deepEqual(await rerunTurn({conversation,row:rowsOf(session)[20].id,text:'REPLY no',latest:true}),{state:'missing'});
 const earlier=await rerunTurn({conversation,row:rowsOf(session)[20].id,text:'REPLY from the eleventh'});
 assert.equal(earlier.state,'started');
 await ended(conversation,2);
 assert.deepEqual(words(session).slice(-2),['Message 9','REPLY from the eleventh']);
 // The Engine asks a consent of its own to cut the session to nothing: that no message stands before it is read to the start.
 assert.equal((await rerunTurn({conversation,row:rowsOf(session)[0].id,text:'REPLY from the start'})).state,'started');
 await until(()=>words(session).length===1&&!openTurn(conversation),'the session to be cut to its first message');
 assert.deepEqual(words(session),['REPLY from the start']);
});

test('a Rerun finds its message though the Engine compacted the session between two pages of the read',async()=>{
 const {conversation,session}=await longConversation(); const {chat}=fake.settings; const row=rowsOf(session)[100].id;
 // The first page was read of the whole session, the second is of what the compaction left.
 chat.beforeRows=()=>{ rowsOf(session).splice(120,100); };
 assert.equal((await rerunTurn({conversation,row,text:'REPLY found'})).state,'started');
 await ended(conversation);
 assert.deepEqual(words(session).slice(-2),['Message 49','REPLY found']);
});

test('a Rerun finds its message though the Engine wrote it on another row while the session was read',async()=>{
 const {conversation,session}=await longConversation(); const {chat}=fake.settings; const message=rowsOf(session)[100]; const told=message.id;
 // The row it was on is left, not active.
 chat.beforeRows=()=>{ (fake.settings.sessions.get(session).dropped??=[]).push({...message}); message.id=message.row_id=++chat.rows; };
 assert.equal((await rerunTurn({conversation,row:told,text:'REPLY found again'})).state,'started');
 await ended(conversation);
 assert.deepEqual(words(session).slice(-2),['Message 49','REPLY found again']);
});

test('a retry at a limit\'s reset is sent in a Conversation longer than one frame',async()=>{
 const {conversation,session}=await longConversation();
 await sendTurn({conversation,text:'LIMIT 1\nREPLY after the reset'});
 await ended(conversation);
 assert.ok(scheduledRetry(conversation));
 await until(()=>rowsOf(session).at(-1).content==='after the reset','the retry to be answered');
 assert.equal(rowsOf(session).length,242);
});

test('a branch of a Conversation longer than one frame is answered with its session, which holds what was asked for and no more',async()=>{
 const {conversation,session}=await longConversation();
 const branch={conversation,person:randomUUID(),branch:randomUUID(),count:230,name:'A long branch'};
 const made=await branchTurns(branch);
 assert.equal(made.state,'branched');
 if(made.state!=='branched') return;
 assert.equal(made.count,230);
 assert.deepEqual(rowsOf(made.session).map(row=>row.content),rowsOf(session).slice(0,230).map(row=>row.content));
 // Asked again, it is the same branch: none is made twice.
 const held=fake.settings.sessions.size;
 assert.deepEqual(await branchTurns(branch),made);
 assert.equal(fake.settings.sessions.size,held);
});

test('a queued message\'s row, and who wrote it, is learned in a Conversation longer than one frame',async()=>{
 const {conversation,session}=await longConversation(); const told=[];
 const first=await sendTurn({conversation,text:'DELAY 1\nREPLY first'});
 await until(()=>openTurn(conversation)===first.turn,'the first Turn to open');
 const second=await sendTurn({conversation,text:'REPLY second',onRow:(row,uid)=>told.push([row,uid])});
 assert.equal(second.state,'queued');
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation,2);
 await until(()=>told.some(([,uid])=>uid),'the row and its uid to be told');
 const row=rowsOf(session).find(each=>each.content==='REPLY second');
 assert.deepEqual(told,[[row.id,undefined],[row.id,row.message_uid]]);
 assert.equal(turnRow(conversation,second.turn),row.id);
});

test('a takeover whose socket dropped after it attached beforehand is sent the rest of a running Turn, to its end',async()=>{
 const conversation=randomUUID(); const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'DELAY 1\nREPLY after the takeover'});
 await until(()=>liveOf(session)?.running&&openTurn(conversation),'the Turn to run');
 const places=new Map([[linkKey(connection),connection]]);
 const record=unpackRecord(packRecord(await giveTurns()));
 // The process that gave is gone, and this one is the new one from here on.
 forgetTurns();
 await until(()=>fake.settings.chat.sockets.size===0,'the first process to be gone');
 await warmTurns(places,[{link:linkKey(connection),profile:PROFILE,stored:session}]);
 assert.equal(liveOf(session).sockets.size,1);
 const link=/** @type {any} */(linkOf(connection)); const before=link.socket;
 for(const socket of fake.settings.chat.sockets) socket.terminate();
 await until(()=>link.socket!==before,'the drop to be heard');
 assert.equal(await ready(link),true);
 await takeTurns(places,record,()=>()=>{}).caught; holdTurns('claiming');
 assert.equal(liveOf(session).sockets.size,1,'the Engine sends the session to the new socket');
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation);
 assert.equal(read(conversation).at(-1),'end done');
 assert.equal(read(conversation).filter(each=>each.trim()&&!each.startsWith('end')&&each!=='turn').join(''),'after the takeover');
});

test('a frame dropped for its size writes one line with its length, and none of its text',async context=>{
 const said=context.mock.method(console,'error',()=>{});
 await openTurns(connection,{conversation:randomUUID(),session:null});
 const event=JSON.stringify({jsonrpc:'2.0',method:'event',params:{type:'message.delta',session_id:'x',payload:{text:long}}});
 for(const socket of fake.settings.chat.sockets) socket.send(event);
 await until(()=>said.mock.callCount()>0,'the line');
 assert.deepEqual(said.mock.calls.map(call=>call.arguments),[[JSON.stringify({event:'engine_frame_dropped',length:event.length,limit:bodyLimit})]]);
});
