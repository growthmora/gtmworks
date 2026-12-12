import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openTurn, openTurns, sendTurn, turnEvents } from '../lib/engine/turns.mjs';
import { turnLines } from '../lib/conversation-live.mjs';
import { chatOf } from '../lib/open-turns.mjs';
import { kanbanWake } from './fake-hermes.mjs';
import { connection, until, fake, onTheFakeEngine } from './conversation-turns-helpers.mjs';

// A send while the Engine's gateway runs a Turn of its own in the Conversation's session (#2882, a Kanban wake): the socket
// forwards it to the gateway's queue (tui_gateway/owner_forward.py) and is told nothing of the Turn it waits behind. The
// live read does not draw it as the Turn running, so the page keeps it waiting its turn, until its own Turn begins.

onTheFakeEngine();

test('a send forwarded behind the gateway\'s own Turn is queued, and the live read draws it only once its Turn begins (#2882)',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 fake.settings.chat.wake(session,kanbanWake({id:'t_1',title:'Plan the March ads',assignee:'ads'},'crashed'));
 const sent=await sendTurn({conversation,text:'Is the file updated yet?'});
 assert.equal(sent.state,'queued');
 assert.equal(openTurn(conversation),sent.turn);
 const lines=[]; const stop=new AbortController();
 const reading=(async()=>{ for await(const line of turnLines(conversation,stop.signal,[])) { lines.push(line); if('end' in line) break; } })();
 try {
  // Held behind the gateway's Turn: nothing says its Turn runs.
  await new Promise(resolve=>setTimeout(resolve,300));
  assert.deepEqual(lines.filter(line=>'run' in line&&!('end' in line)),[]);
  fake.settings.chat.wakeEnd(session,'The task is being tried again.');
  await until(()=>turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===sent.turn),'the forwarded Turn to end');
  await reading;
 } finally { stop.abort(); }
 const views=lines.filter(line=>'run' in line&&!('end' in line));
 assert.ok(views.length>0&&views.every(line=>line.run===sent.turn&&typeof line.began==='number'),JSON.stringify(lines));
 assert.equal(lines.at(-1).run,sent.turn);
});

// CodeRabbit on #3034: a dev server's reload keeps the Conversations the holder held (lib/open-turns.mjs), made before
// `forwarded` was part of one; such a Conversation's forwarded send still begins and ends its Turn.
test('a Conversation held from before forwarded sends were marked still takes one, and its Turn begins and ends',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 delete chatOf(conversation).forwarded;
 fake.settings.chat.wake(session,kanbanWake({id:'t_2',title:'Plan the April ads',assignee:'ads'},'crashed'));
 const sent=await sendTurn({conversation,text:'Is the file updated yet?'});
 assert.equal(sent.state,'queued');
 fake.settings.chat.wakeEnd(session,'The task is being tried again.');
 await until(()=>turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===sent.turn),'the forwarded Turn to end');
 assert.ok(turnEvents(conversation,0).some(event=>event.kind==='turn'&&event.turn===sent.turn));
});
