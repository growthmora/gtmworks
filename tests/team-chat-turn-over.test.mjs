import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { onTheFakeEngine, until, fake, connection, KEY, PROFILE } from './conversation-turns-helpers.mjs';
import { watchTeamChat, teamChatKey, forgetWatches } from '../lib/engine/turns.mjs';
import { chatOf } from '../lib/engine/turns/chats.mjs';
import { begin, ended as endTurn } from '../lib/engine/turns/events.mjs';
import { teamChatLines } from '../lib/team-chat-live.mjs';

// #4607: a Team chat's live read and a Turn that was over before it looked. A busy server takes every frame of a short Turn in
// one go, so the Turn has ended by the time its reader wakes on its start; here it begins and ends in one step.
onTheFakeEngine();
test.after(()=>forgetWatches());
const agent=randomUUID(), company=randomUUID();

test('a page waiting for the next Turn is told the end of each one that was over before it looked, then follows the one after',async()=>{
 const made=await fetch(`${fake.address}/p/${PROFILE}/api/sessions`,{method:'POST',headers:{authorization:`Bearer ${KEY}`,'content-type':'application/json'},body:JSON.stringify({title:'Bot Chat'})});
 const chat=(await made.json()).session.id;
 fake.settings.botChats.set(PROFILE,{id:chat,title:'Bot Chat'});
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 const stop=new AbortController(); const lines=[];
 const page=(async()=>{ for await(const line of teamChatLines(agent,stop.signal)) lines.push(line); })();
 try {
  await new Promise(resolve=>setTimeout(resolve,20));
  const held=chatOf(teamChatKey(agent));
  begin(held); const first=held.turn; endTurn(held,'done');
  begin(held); const second=held.turn; endTurn(held,'done');
  await new Promise(resolve=>setTimeout(resolve,50));
  assert.deepEqual(lines,[{end:'ended',run:first},{end:'ended',run:second}],'neither Turn is skipped, and neither is told twice');
  begin(held); const third=held.turn;
  await until(()=>lines.length===3,'the open Turn to be followed');
  assert.equal(lines[2].run,third);
  endTurn(held,'done');
  await until(()=>lines.length===4,'its end');
  assert.deepEqual(lines[3],{end:'ended',run:third});
 } finally { stop.abort(); await page; reader.leave(); }
});

// Ten people sending at once: the page is told a Turn is open, and before it takes the next line that Turn ends and two
// more begin behind it. The start of a Turn lets go the events of those before it, but never an end this page has not read: it
// would wait for it for ever, saying the Agent is thinking and keeping the reply that is in off the page.
test('a page still taking a Turn\'s first line when that Turn ends and two more begin is told its end',async()=>{
 const reader=watchTeamChat(connection,{agent,company});
 const held=chatOf(teamChatKey(agent)); const stop=new AbortController();
 await until(()=>held.attached,'the watch to attach');
 begin(held); const first=held.turn;
 const lines=teamChatLines(agent,stop.signal);
 try {
  assert.equal((await lines.next()).value.run,first,'the open Turn is drawn');
  endTurn(held,'done');
  begin(held); endTurn(held,'done');
  begin(held); const last=held.turn;
  const told=async()=>{ for(;;) { const next=await Promise.race([lines.next(),new Promise(resolve=>setTimeout(()=>resolve({value:{end:'never told'}}),1000).unref())]); if('end' in next.value) return next.value; } };
  assert.deepEqual(await told(),{end:'ended',run:first});
  const ends=(async()=>{ for(;;) { const end=await told(); if(end.run===last||!('run' in end)) return end; } })();
  await new Promise(resolve=>setTimeout(resolve,20)); endTurn(held,'done');
  assert.deepEqual(await ends,{end:'ended',run:last});
 } finally { stop.abort(); await lines.return(undefined); reader.leave(); }
 assert.equal(held.readers.size,0,'the place it held in the chat\'s events is let go with it');
});
