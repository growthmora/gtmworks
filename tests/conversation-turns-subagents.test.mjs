import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { followSubagents, forgetTurns, openTurns, sendTurn, subagents, turnEvents } from '../lib/engine/turns.mjs';
import { fake, connection, until, ended, liveOf, handOver, subOf, onTheFakeEngine } from './conversation-turns-helpers.mjs';

// The socket holder (lib/engine/turns.mjs, #1473) on the Hermes wire fake (tests/conversation-turns-helpers.mjs). A
// sub-agent a Turn hands work to (#1488, the probe's section 8, lines 16.1 to 16.5): delegate_task answers at once, and
// the sub-agent's events come on the Conversation's session after the Turn ended.

onTheFakeEngine();

test('a sub-agent is followed after the Turn that handed it work ends: its Steps as they come, then how it ended',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 const goal='Draft three ideas\nDELAY 1\nCALL skills_list {"category":"ideas"}\nCALL web_search {"query":"/etc/passwd"}\nREPLY Three ideas are in ideas.md.';
 await sendTurn({conversation,text:handOver(goal)});
 await ended(conversation);
 const [sub]=subagents(conversation);
 assert.deepEqual(sub,{id:sub.id,goal,state:'working',lines:[],count:0},'known as working from the Turn that handed it over');
 fake.settings.chat.release(sub.id);
 const done=await until(()=>subOf(conversation,sub.id)?.state==='done'&&subOf(conversation,sub.id),'the sub-agent to end');
 // A preview that names a path is not drawn, as a Step's is not.
 assert.deepEqual(done.lines,[{tool:'skills_list',preview:'ideas'},{tool:'web_search',preview:null}]);
 assert.equal(done.count,2);
 assert.equal(done.summary,'Three ideas are in ideas.md.');
 assert.equal(typeof done.seconds,'number');
 // Then the Engine begins a Turn of its own that answers the result.
 await ended(conversation,2);
});

test('a reader of the sub-agents reads each change as it comes, and its read ends once none works',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:handOver('one\nDELAY 1\nCALL skills_list {}\nREPLY done one')});
 await ended(conversation);
 const id=subagents(conversation)[0].id;
 const seen=[];
 const reading=(async()=>{ for await(const views of followSubagents(conversation,new AbortController().signal)) seen.push(views.map(view=>`${view.state} ${view.count}`).join()); })();
 await until(()=>seen.length,'the first view');
 fake.settings.chat.release(id);
 await reading;
 assert.equal(seen[0],'working 0');
 assert.equal(seen.at(-1),'done 1');
 // The read ends once the Engine's own Turn that answers the result began, so a page that reads on finds it open.
 assert.equal(turnEvents(conversation,0).filter(event=>event.kind==='turn').length,2);
});

test('a sub-agent that ends while its person\'s next Turn is open: the read waits for the Engine\'s Turn that answers the result',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:handOver('slow\nDELAY 1\nREPLY late')});
 await ended(conversation);
 const id=subagents(conversation)[0].id;
 const seen=[]; let lastAtEnd=null;
 const reading=(async()=>{
  for await(const views of followSubagents(conversation,new AbortController().signal)) seen.push(views.map(view=>view.state).join());
  lastAtEnd=turnEvents(conversation,0).filter(event=>event.kind==='turn').at(-1)?.turn;
 })();
 await until(()=>seen.length,'the first view');
 // The person's next Turn, held open while the sub-agent ends.
 const {turn:mine}=await sendTurn({conversation,text:'DELAY 1\nREPLY mine'});
 const live=liveOf(session).live;
 await until(()=>fake.settings.chat.held.has(live),'the person\'s Turn to be held');
 fake.settings.chat.release(id);
 await until(()=>seen.at(-1)==='done','the sub-agent to end');
 fake.settings.chat.release(live);
 await reading;
 assert.ok(lastAtEnd&&lastAtEnd!==mine,'the read ended once the Engine\'s own Turn began, after the person\'s');
});

test('a read that comes back after the Engine\'s answering Turn began and ended ends at once',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:handOver('quick\nDELAY 1\nREPLY soon')});
 await ended(conversation);
 const id=subagents(conversation)[0].id;
 const views=followSubagents(conversation,new AbortController().signal);
 assert.equal((await views.next()).value[0].state,'working');
 fake.settings.chat.release(id);
 assert.equal((await views.next()).value[0].state,'done');
 // Away while the Engine's Turn begins and ends: the read still knows it began.
 await ended(conversation,2);
 const at=Date.now();
 assert.equal((await views.next()).done,true);
 assert.ok(Date.now()-at<5000,'not held for the wait meant for a Turn yet to begin');
});

test('a sub-agent still working when the Conversation moves to another session is let go, and its reader told',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:handOver('slow\nDELAY 1\nREPLY late')});
 await ended(conversation);
 const id=subagents(conversation)[0].id;
 const seen=[];
 const reading=(async()=>{ for await(const views of followSubagents(conversation,new AbortController().signal)) seen.push(views.length); })();
 await until(()=>seen.length,'the first view');
 const other=randomUUID();
 const opened=await openTurns(connection,{conversation:other,session:null});
 assert.equal((await openTurns(connection,{conversation,session:opened.session})).state,'open');
 await reading;
 assert.deepEqual(seen,[1,0]);
 assert.deepEqual(subagents(conversation),[]);
 fake.settings.chat.release(id);
});

test('a sub-agent still working when the Engine restarts is let go, and its reader told',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:handOver('slow\nDELAY 1\nREPLY late')});
 await ended(conversation);
 const seen=[];
 const reading=(async()=>{ for await(const views of followSubagents(conversation,new AbortController().signal)) seen.push(views.length); })();
 await until(()=>seen.length,'the first view');
 fake.settings.chat.restart();
 await reading;
 assert.deepEqual(seen,[1,0]);
 assert.deepEqual(subagents(conversation),[]);
});

test('a sub-agent that fails is told as failed, and a reader of a Conversation with none ends at once',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:handOver('broken\nFAIL\nREPLY could not')});
 await ended(conversation);
 await until(()=>subagents(conversation)[0]?.state==='failed','the sub-agent to fail');
 const none=[];
 for await(const views of followSubagents(randomUUID(),new AbortController().signal)) none.push(views);
 assert.deepEqual(none,[[]]);
});

test('a sub-agent working when the socket drops is followed again once it comes back, with no Turn open',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:handOver('slow\nDELAY 1\nCALL skills_list {}\nREPLY back')});
 await ended(conversation);
 const id=subagents(conversation)[0].id;
 for(const ws of fake.settings.chat.sockets) ws.terminate();
 await until(()=>fake.settings.chat.sockets.size===0,'the socket to close');
 await until(()=>fake.settings.chat.sockets.size===1,'the holder to open it again');
 fake.settings.chat.release(id);
 const done=await until(()=>subOf(conversation,id)?.state==='done'&&subOf(conversation,id),'the sub-agent to end');
 assert.deepEqual(done.lines,[{tool:'skills_list',preview:null}]);
});

// #3534 review: the page reads a Conversation where gtmworks's plugin says its next Turn belongs, past any sub-agent's
// session. A resume the Engine took to another session of the line (an empty, unmarked sub-agent's row newer than the
// Conversation's continuation stops the Engine's walk at the parent) opens nothing, so no Turn is written where the page
// does not read; once the Engine lands where the page reads, the Conversation opens there. This is the guard behind the
// plugin's restored marks (#3558): a dashboard that serves no such route leaves the resume as the Engine takes it.
test('a Conversation the Engine would resume short of where its page reads opens nothing, and opens on its continuation once they agree',async()=>{
 fake.settings.pluginMarksGone=true;
 const conversation=randomUUID(); const parent=`gtmworks-${randomUUID()}`; const continuation=`gtmworks-${randomUUID()}`; const late=`gtmworks-${randomUUID()}`;
 const rows=name=>[{role:'user',content:`${name} question`,timestamp:1},{role:'assistant',content:`${name} answer`,timestamp:2}];
 fake.settings.sessions.set(parent,{profile:connection.profile,started_at:1,messages:rows('parent')});
 fake.settings.sessions.set(continuation,{profile:connection.profile,source:'api_server',parent_session_id:parent,started_at:2,messages:rows('continuation')});
 const sibling={profile:connection.profile,source:'subagent',parent_session_id:parent,started_at:9,messages:[]};
 fake.settings.sessions.set(late,sibling);
 fake.settings.chat.resumeWalks=true;
 try {
  assert.deepEqual(await openTurns(connection,{conversation,session:parent}),{state:'unreachable'},'the Engine resumes the parent, the page reads the continuation');
  sibling.delegate_from=parent;
  const opened=await openTurns(connection,{conversation,session:parent});
  assert.equal(opened.state,'open');
  assert.equal(opened.state==='open'&&opened.session,continuation,'the Turn is written where the page reads');
 } finally { fake.settings.chat.resumeWalks=false; fake.settings.pluginMarksGone=false; }
});

// #3558: a Conversation whose sub-agent's row lost the Engine's _delegate_from mark took no new message: the Engine's resume
// walked into the sub-agent's session and gtmworks refused to open it. gtmworks's plugin gives the row its mark back before
// the resume (gtmworks-plugin/session_reads.py restore_marks), so the resume lands on the Conversation's own session, and
// the next message starts a Turn written there.
test('after a sub-agent whose row lost its mark ran, a new message starts a Turn written to the Conversation\'s own session',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 fake.settings.chat.markless=true;
 fake.settings.chat.resumeWalks=true;
 try {
  await sendTurn({conversation,text:handOver('critic\nREPLY The draft reads well.')});
  await ended(conversation);
  const sub=subagents(conversation)[0];
  await until(()=>subOf(conversation,sub.id)?.state==='done','the sub-agent to end');
  await ended(conversation,2);
  const child=[...fake.settings.sessions].find(([,row])=>row.source==='subagent'&&row.parent_session_id===session);
  assert.ok(child,'the sub-agent wrote its own session under the Conversation\'s');
  assert.equal(child[1].delegate_from,undefined,'its row lost the mark');
  assert.ok(child[1].messages.length>0,'and holds rows, so the Engine\'s walk would land in it');
  // gtmworks starts again, as a deploy does: the next message resumes the stored session.
  forgetTurns();
  const asks=(fake.settings.sessionMarkAsks??[]).length;
  const opened=await openTurns(connection,{conversation,session});
  assert.deepEqual(opened,{state:'open',session,made:false},'the resume lands on the Conversation\'s own session');
  assert.ok((fake.settings.sessionMarkAsks??[]).length>asks,'the plugin was asked first');
  assert.equal(child[1].delegate_from,session,'the row has its mark back, naming its parent');
  const before=fake.settings.sessions.get(session).messages.length; const childRows=child[1].messages.length;
  const sent=await sendTurn({conversation,text:'REPLY Thanks, noted.'});
  assert.equal(sent.state,'started');
  // What this process follows of the Conversation began again with it.
  await ended(conversation);
  const rows=fake.settings.sessions.get(session).messages;
  assert.ok(rows.length>before,'the Turn is written to the Conversation\'s session');
  assert.ok(rows.some(row=>row.role==='assistant'&&String(row.content).includes('Thanks, noted.')));
  assert.equal(child[1].messages.length,childRows,'and nothing to the sub-agent\'s');
 } finally { fake.settings.chat.markless=false; fake.settings.chat.resumeWalks=false; }
});
