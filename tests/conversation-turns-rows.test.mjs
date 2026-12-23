import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openTurn, openTurns, rerunTurn, sendTurn, stopTurn, turnEvents } from '../lib/engine/turns.mjs';
import { turnLines } from '../lib/conversation-live.mjs';
import { fake, connection, until, rows, liveOf, onTheFakeEngine } from './conversation-turns-helpers.mjs';

// The socket holder (lib/engine/turns.mjs, #1473) on the Hermes wire fake (tests/conversation-turns-helpers.mjs).
// The Engine writes a session's rows again in the middle of a Turn (#4477), as it does after a model switch: the person's
// message is on a new row with its own uid, and is known by it.

onTheFakeEngine();

const people=session=>fake.settings.sessions.get(session).messages.filter(row=>row.role==='user');
const endOf=(conversation,turn)=>until(()=>turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===turn),'the Turn to end');
const release=session=>fake.settings.chat.release(liveOf(session).live);
// The lines a page that opens the Conversation now is told, until it is told `line`.
async function told(conversation,line) {
 const stop=new AbortController(); const timer=setTimeout(()=>stop.abort(),5000); const lines=[];
 try { for await(const each of turnLines(conversation,stop.signal,[],{sends:true})) { lines.push(each); if(line(each)) return lines; } }
 finally { clearTimeout(timer); stop.abort(); }
 return assert.fail(`never told: ${JSON.stringify(lines)}`);
}

test('a page is told the message of the open Turn by its own uid, which the row it is on after a rewrite still has',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'DELAY 1\nREPLY done'});
 await until(()=>fake.settings.chat.held.has(liveOf(session).live),'the Turn to be held');
 const before=people(session)[0];
 // A page following before the uid is known is told it once it is; the rewrite changes nothing of what it holds.
 const first=await told(conversation,line=>!!line.sent?.uid);
 assert.deepEqual([first.at(-1).sent.row,first.at(-1).sent.uid],[before.id,before.message_uid]);
 fake.settings.chat.rewriteRows(session);
 const now=people(session)[0];
 assert.notEqual(now.id,before.id);
 // A page opened again after the rewrite, and one that reads the Turn's end.
 const again=await told(conversation,line=>!!line.sent);
 assert.equal(again.at(-1).sent.uid,now.message_uid);
 release(session);
 const end=await endOf(conversation,sent.turn);
 assert.deepEqual([end.row,end.uid],[before.id,now.message_uid]);
});

test('the same words sent twice are told as two messages, each by its own uid',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const one=await sendTurn({conversation,text:'DELAY 1\nREPLY done'});
 await until(()=>fake.settings.chat.held.has(liveOf(session).live),'the first Turn to be held');
 await told(conversation,line=>!!line.sent?.uid);
 release(session);
 await endOf(conversation,one.turn);
 const two=await sendTurn({conversation,text:'DELAY 1\nREPLY done'});
 await until(()=>fake.settings.chat.held.has(liveOf(session).live),'the second Turn to be held');
 fake.settings.chat.rewriteRows(session);
 await told(conversation,line=>line.sent?.turn===two.turn&&!!line.sent.uid);
 release(session);
 const ends=[await endOf(conversation,one.turn),await endOf(conversation,two.turn)];
 assert.deepEqual(ends.map(end=>end.uid),people(session).map(row=>row.message_uid));
 assert.notEqual(ends[0].uid,ends[1].uid);
});

test('an edit of the message a rewrite moved, named by the row the page drew it on, cuts it on the row it is on now',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const first=await sendTurn({conversation,text:'one\nREPLY first'}); await endOf(conversation,first.turn);
 const second=await sendTurn({conversation,text:'two\nDELAY 1\nREPLY never'});
 await until(()=>fake.settings.chat.held.has(liveOf(session).live),'the Turn to be held');
 const drawn=people(session)[1].id;
 fake.settings.chat.rewriteRows(session);
 const now=people(session)[1].id;
 // The open Turn is stopped, as an edit in Hermes Desktop does, and the message run again with its new words.
 const done=await rerunTurn({conversation,row:drawn,text:'two, edited\nREPLY after the edit'});
 assert.equal(done.state,'started');
 await endOf(conversation,second.turn); await endOf(conversation,done.turn);
 assert.equal(fake.settings.chat.submitted.at(-1).params.truncate_before_row_id,now);
 assert.deepEqual(rows(session),['user REPLY first','assistant first','user REPLY after the edit','assistant after the edit']);
});

test('a rate limit\'s retry cuts the message on the row it is on now',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'LIMIT 1\nREPLY after the reset'});
 const failed=await endOf(conversation,sent.turn);
 assert.ok(failed.retry,'the retry is scheduled');
 fake.settings.chat.rewriteRows(session);
 const now=people(session)[0].id;
 await endOf(conversation,failed.retry.turn);
 assert.equal(fake.settings.chat.submitted.at(-1).params.truncate_before_row_id,now);
 assert.deepEqual(rows(session),['user REPLY after the reset','assistant after the reset']);
});

test('a retry cancelled ends naming its message by its uid, and a uid the plugin did not tell at first is asked again',async t=>{
 fake.settings.pluginRowsGone=true; t.after(()=>{ fake.settings.pluginRowsGone=false; });
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const asks=fake.settings.sessionRowAsks?.length??0;
 const sent=await sendTurn({conversation,text:'LIMIT 60\nREPLY never'});
 await until(()=>(fake.settings.sessionRowAsks?.length??0)>asks,'the uid to be asked');
 fake.settings.pluginRowsGone=false;
 const uid=people(session)[0].message_uid;
 const failed=await until(()=>turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===sent.turn&&event.uid),'the Turn\'s end to name the uid');
 assert.equal(failed.uid,uid);
 assert.equal(await stopTurn({conversation,turn:failed.retry.turn}),'stopped');
 assert.equal((await endOf(conversation,failed.retry.turn)).uid,uid);
});

test('where the plugin cannot tell a message\'s uid it is known by its row, and its Turn runs as before',async t=>{
 fake.settings.pluginRowsGone=true; t.after(()=>{ fake.settings.pluginRowsGone=false; });
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const asks=fake.settings.sessionRowAsks?.length??0;
 const sent=await sendTurn({conversation,text:'DELAY 1\nREPLY done'});
 await until(()=>(fake.settings.sessionRowAsks?.length??0)>asks,'the uid to be asked');
 const lines=await told(conversation,line=>!!line.sent);
 assert.equal(lines.at(-1).sent.row,people(session)[0].id);
 assert.equal('uid' in lines.at(-1).sent,false);
 await stopTurn({conversation,turn:sent.turn});
 const end=await endOf(conversation,sent.turn);
 assert.deepEqual([end.row,'uid' in end,openTurn(conversation)],[people(session)[0].id,false,null]);
});
