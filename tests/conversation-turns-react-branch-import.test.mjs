import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { branchTurns, heldSession, importSession, openTurn, openTurns, reactTurn, sendTurn, turnEvents, turnSettled } from '../lib/engine/turns.mjs';
import { fake, connection, PROFILE, read, ended, claudeLog, codexLog, leftOnDisk, onTheFakeEngine } from './conversation-turns-helpers.mjs';

// The socket holder (lib/engine/turns.mjs, #1473) on the Hermes wire fake (tests/conversation-turns-helpers.mjs). What
// a person does to a Conversation's session besides a message: a reaction on a row (#1492), a branch of it (#1491) and
// a session brought from another app (#1498).

onTheFakeEngine();

// #1492: a person's reaction on a message of their Conversation, kept by the Engine on the message's own row.
test('a reaction on a reply is kept on its row of the session, replaced by another, taken off, and starts no Turn',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'REPLY Here are the three subject lines.'});
 // The Turn's last event is the model that served it, which the Engine's session.info names after the Turn's end (#1953):
 // the events are counted once it has come, so it is not read as a Turn the reactions began.
 assert.ok((await turnSettled(conversation,sent.turn))?.served,'the Turn has settled');
 const rows=fake.settings.sessions.get(session).messages;
 const reply=rows.findLast(row=>row.role==='assistant'&&row.content);
 const turns=turnEvents(conversation,0).length;
 assert.deepEqual(await reactTurn({conversation,row:reply.id,emoji:'👍'}),{state:'reacted',reactions:[{emoji:'👍',author:'user'}]});
 assert.deepEqual(reply.display_metadata.reactions.map(({emoji,author})=>({emoji,author})),[{emoji:'👍',author:'user'}]);
 assert.deepEqual(await reactTurn({conversation,row:reply.id,emoji:'❤️'}),{state:'reacted',reactions:[{emoji:'❤️',author:'user'}]});
 assert.deepEqual(await reactTurn({conversation,row:reply.id,emoji:null}),{state:'reacted',reactions:[]});
 assert.equal(reply.display_metadata,undefined,'nothing is left on the row');
 assert.equal(turnEvents(conversation,0).length,turns,'no Turn began');
 assert.equal(openTurn(conversation),null);
});

test('a reaction on a row that is not the Conversation\'s session is refused, and one on a Conversation not open is not sent',async()=>{
 const conversation=randomUUID(); const other=randomUUID();
 await openTurns(connection,{conversation,session:null});
 const {session:theirs}=await openTurns(connection,{conversation:other,session:null});
 await sendTurn({conversation:other,text:'REPLY theirs'});
 await ended(other);
 const row=fake.settings.sessions.get(theirs).messages.findLast(each=>each.role==='assistant').id;
 assert.deepEqual(await reactTurn({conversation,row,emoji:'👍'}),{state:'missing'});
 assert.equal(fake.settings.sessions.get(theirs).messages.find(each=>each.id===row).display_metadata,undefined);
 assert.deepEqual(await reactTurn({conversation:randomUUID(),row,emoji:'👍'}),{state:'notOpen'});
});

test('opened only to react, a session the Engine does not hold is missing, and none is made for it',async()=>{
 const conversation=randomUUID(); const sessions=fake.settings.sessions.size;
 assert.deepEqual(await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`,resumeOnly:true}),{state:'missing'});
 assert.equal(fake.settings.sessions.size,sessions);
 assert.equal(heldSession(conversation),null);
});

test('a branch is a new session with the messages up to the reply; its own Turn leaves the original as it was, and a branch asked again is the same',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'REPLY the first reply'}); await ended(conversation);
 await sendTurn({conversation,text:'REPLY the second reply'}); await ended(conversation,2);
 const person=randomUUID(), branch=randomUUID();
 // Up to the first reply: the person's message and the reply, the two rows a person reads.
 const branched=await branchTurns({conversation,person,branch,count:2,name:'First · branch'});
 assert.equal(branched.state,'branched');
 assert.notEqual(branched.session,session);
 const copied=fake.settings.sessions.get(branched.session);
 assert.deepEqual(copied.messages.map(row=>`${row.role} ${row.content}`),['user REPLY the first reply','assistant the first reply']);
 assert.equal(copied.parent_session_id,session);
 assert.equal((await branchTurns({conversation,person,branch,count:2,name:'First · branch'})).session,branched.session,'the same branch asked again is the same');
 // The branch's own Conversation takes its Turn on its own session; the original's holds none of it.
 const child=randomUUID();
 assert.equal((await openTurns(connection,{conversation:child,session:branched.session})).made,false);
 await sendTurn({conversation:child,text:'REPLY only in the branch'}); await ended(child);
 assert.ok(!fake.settings.sessions.get(session).messages.some(row=>String(row.content).includes('only in the branch')));
 assert.equal(fake.settings.sessions.get(branched.session).messages.at(-1).content,'only in the branch');
});

// The fake Engine answers a key asked again with its branch whatever session asks (the widest the Engine could key them):
// the same branch id from another Conversation, or from another person, is still a branch of its own (#1678).
test('the same branch id asked of another Conversation or by another person never answers the first branch',async()=>{
 const person=randomUUID(), branch=randomUUID();
 const sessions=[];
 for(const asker of [person,person,randomUUID()]) {
  const conversation=randomUUID();
  const {session}=await openTurns(connection,{conversation,session:null});
  await sendTurn({conversation,text:'REPLY a reply'}); await ended(conversation);
  const made=await branchTurns({conversation,person:asker,branch,count:2});
  assert.equal(made.state,'branched');
  assert.equal(fake.settings.sessions.get(made.session).parent_session_id,session,'the branch is of the Conversation that asked');
  sessions.push(made.session);
 }
 assert.equal(new Set(sessions).size,3);
});

// In one Conversation too: the person is part of the branch's key, not only the Conversation (#1820 review).
test('the same branch id asked in one Conversation by another person never answers the first person\'s branch',async()=>{
 const branch=randomUUID(); const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'REPLY a reply'}); await ended(conversation);
 const first=await branchTurns({conversation,person:randomUUID(),branch,count:2});
 const second=await branchTurns({conversation,person:randomUUID(),branch,count:2});
 assert.equal(first.state,'branched'); assert.equal(second.state,'branched');
 assert.notEqual(second.session,first.session);
});

test('a branch of a Conversation not open, or with nothing to carry, makes nothing',async()=>{
 assert.equal((await branchTurns({conversation:randomUUID(),person:randomUUID(),branch:randomUUID(),count:1})).state,'notOpen');
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 assert.equal((await branchTurns({conversation,person:randomUUID(),branch:randomUUID(),count:1})).state,'empty');
});

test('a Claude Code or Codex log is imported into the Agent\'s profile by the Engine, and its Conversation goes on as a Turn',async()=>{
 const imported=await importSession(connection,{source:'claude',data:claudeLog(`c-${randomUUID()}`)});
 assert.equal(imported.state,'imported');
 assert.equal(imported.again,false);
 const stored=fake.settings.sessions.get(imported.session);
 assert.equal(stored.profile,PROFILE,'into the Agent\'s own profile');
 assert.deepEqual(stored.messages.map(row=>`${row.role} ${row.content}`),['user Review the pricing page copy','assistant Shorten the headline.']);
 assert.deepEqual(leftOnDisk(),[],'the uploaded log is not left where the Engine lists it');
 const conversation=randomUUID();
 const opened=await openTurns(connection,{conversation,session:imported.session});
 assert.deepEqual(opened,{state:'open',session:imported.session,made:false});
 await sendTurn({conversation,text:'REPLY Carried on.'});
 await ended(conversation);
 assert.deepEqual(read(conversation).at(-1),'end done');
 assert.equal(fake.settings.sessions.get(imported.session).messages.at(-1).content,'Carried on.');
 const codex=await importSession(connection,{source:'codex',data:codexLog()});
 assert.equal(codex.state,'imported');
 assert.equal(fake.settings.sessions.get(codex.session).source,'codex-cli');
});

test('the same foreign session imported again is the profile\'s first import, said as again',async()=>{
 const id=`c-${randomUUID()}`;
 const first=await importSession(connection,{source:'claude',data:claudeLog(id)});
 const second=await importSession(connection,{source:'claude',data:claudeLog(id)});
 assert.deepEqual(second,{state:'imported',session:first.state==='imported'?first.session:'',again:true});
});

test('an import whose answer comes back unreadable is unknown, not unreachable, and the same log again is the import it made',async()=>{
 const id=`c-${randomUUID()}`;
 fake.settings.foreignAnswerLost=true;
 assert.deepEqual(await importSession(connection,{source:'claude',data:claudeLog(id)}),{state:'unknown'});
 const again=await importSession(connection,{source:'claude',data:claudeLog(id)});
 assert.equal(again.state==='imported'&&again.again,true,'the retry is given the import the lost answer made');
 assert.deepEqual(leftOnDisk(),[]);
});

test('a file that is not a session is refused as such, and nothing is left on the Engine\'s disk',async()=>{
 assert.deepEqual(await importSession(connection,{source:'claude',data:new TextEncoder().encode('just some notes\n')}),{state:'notSession'});
 assert.deepEqual(await importSession(connection,{source:'claude',data:codexLog()}),{state:'notSession'},'a Codex log said to be Claude Code\'s');
 assert.deepEqual(await importSession(connection,{source:'codex',data:new Uint8Array()}),{state:'notSession'});
 assert.deepEqual(leftOnDisk(),[]);
 assert.deepEqual(await importSession({...connection,managementAddress:'http://127.0.0.1:9'},{source:'claude',data:claudeLog()}),{state:'unreachable'});
});
