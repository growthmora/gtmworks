import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openTurns, sendTurn, turnEvents } from '../lib/engine/turns.mjs';
import { fake, connection, until, onTheFakeEngine } from './conversation-turns-helpers.mjs';

// #1511: on the Engine's socket, `manage_connections` opens a connection card for its sign-in (tui_gateway's
// connection_callback, on every socket session) and waits up to ten minutes for the card's answer. gtmworks draws no such
// card, so its holder answers each one with Continue as the card arrives: the tool returns at once, the sign-in itself goes
// on (tools/connectors/mcp.py: "the card closed, not the authorization"), and gtmworks's plugin puts the link back in the
// tool's answer (lib/engine/gtmworks-plugin/connections.py), so the Agent says it as on the Run API.

onTheFakeEngine();

test('a connection card a Turn\'s tool opens is answered with Continue at once, and the Turn ends',async()=>{
 const answers=[];
 fake.settings.chat.tools.set('manage_connections',{
  card:()=>({targets:[{name:'check-app',kind:'mcp',state:'initiated',connect_url:'https://vendor.example/authorize?state=s1'}]}),
  run:(_args,{card})=>{ answers.push(card); return {status:'settled',targets:[{name:'check-app',state:'initiated'}]}; },
 });
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'CALL manage_connections {"action":"authorize","connectors":[{"name":"check-app","mcp":true}]}\nREPLY asked'});
 const end=await until(()=>turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===sent.turn),'the Turn\'s end');
 assert.equal(end.outcome,'done');
 assert.deepEqual(answers,[{settled_by:'continue'}]);
 assert.equal(fake.settings.chat.cards.size,0,'no card is left open');
});
