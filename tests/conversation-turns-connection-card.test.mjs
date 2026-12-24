import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { leaveApps, openTurns, sendTurn, turnEvents } from '../lib/engine/turns.mjs';
import { fake, connection, until, onTheFakeEngine } from './conversation-turns-helpers.mjs';

// The box that connects an App (#4561, ADR 0083): Hermes's own connection card (tui_gateway's connection_callback, on every
// socket session), held by the Turn's holder as one more request its page draws. A card for anything else is answered with
// Continue as it arrives, as before the box (#1511), so no Turn waits ten minutes on a card nobody sees.

onTheFakeEngine();
const box='CALL manage_connections {"action":"enable","connectors":[{"name":"canva","mcp":true}]}\nREPLY done';
/** A Turn whose Agent opened Canva's box: the Conversation, the Turn and the request its page answers. */
async function opened() {
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 const {turn}=await sendTurn({conversation,text:box});
 const asked=await until(()=>turnEvents(conversation,0).find(event=>event.kind==='asking'),'the box');
 const ended=()=>until(()=>turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===turn),'the Turn\'s end');
 return {conversation,turn,asked,ended};
}

test('a box is a request the Turn waits on, and it closes by itself once the Agent has the App',async()=>{
 const {turn,asked,ended,conversation}=await opened();
 assert.deepEqual([asked.turn,asked.ask.kind,asked.ask.apps],[turn,'apps',['canva']]);
 assert.equal(fake.settings.chat.cards.size,1,'the Engine\'s card is left open for the press');
 const profile=connection.profile??'default';
 const config=profile==='default'?fake.settings.defaultConfig:fake.settings.profiles.get(profile).config;
 config.mcp_servers={...config.mcp_servers,canva:{url:'https://mcp.canva.com/mcp',enabled:true}};
 assert.equal((await ended()).outcome,'done');
 assert.deepEqual(turnEvents(conversation,0).find(event=>event.kind==='settled')?.settled,{id:asked.ask.id,kind:'apps',connected:['canva']});
 delete config.mcp_servers.canva;
 assert.equal(await leaveApps({conversation,turn,request:asked.ask.id}),'gone','nothing is left to answer');
});

test('"Not now" closes the box and the Turn goes on; a box of another Turn, Conversation or request is gone',async()=>{
 const {conversation,turn,asked,ended}=await opened();
 for(const wrong of [{conversation:randomUUID(),turn,request:asked.ask.id},{conversation,turn:randomUUID(),request:asked.ask.id},{conversation,turn,request:'op-other'}]) assert.equal(await leaveApps(wrong),'gone');
 assert.equal(await leaveApps({conversation,turn,request:asked.ask.id}),'answered');
 assert.equal((await ended()).outcome,'done');
 assert.equal(fake.settings.chat.cards.size,0,'no card is left open');
});

test('a card for anything but an App\'s box is answered with Continue at once, and the Turn ends',async()=>{
 const answers=[];
 fake.settings.chat.tools.set('manage_connections',{
  card:()=>({targets:[{name:'check-app',kind:'mcp',action:'authorize',state:'initiated',connect_url:'https://vendor.example/authorize?state=s1'}]}),
  run:(_args,{card})=>{ answers.push(card); return {status:'settled',targets:[{name:'check-app',state:'initiated'}]}; },
 });
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'CALL manage_connections {"action":"authorize","connectors":[{"name":"check-app","mcp":true}]}\nREPLY asked'});
 const end=await until(()=>turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===sent.turn),'the Turn\'s end');
 assert.equal(end.outcome,'done');
 assert.deepEqual(answers,[{settled_by:'continue'}]);
 assert.equal(turnEvents(conversation,0).some(event=>event.kind==='asking'),false,'no page is asked for a press');
 assert.equal(fake.settings.chat.cards.size,0,'no card is left open');
});
