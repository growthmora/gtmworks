import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { leaveBox, openTurns, sendTurn, turnEvents } from '../lib/engine/turns.mjs';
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
 assert.deepEqual([asked.turn,asked.ask.kind,asked.ask.apps],[turn,'box',['canva']]);
 assert.equal(fake.settings.chat.cards.size,1,'the Engine\'s card is left open for the press');
 const profile=connection.profile??'default';
 const config=profile==='default'?fake.settings.defaultConfig:fake.settings.profiles.get(profile).config;
 config.mcp_servers={...config.mcp_servers,canva:{url:'https://mcp.canva.com/mcp',enabled:true}};
 assert.equal((await ended()).outcome,'done');
 assert.deepEqual(turnEvents(conversation,0).find(event=>event.kind==='settled')?.settled,{id:asked.ask.id,kind:'box',connected:['canva']});
 delete config.mcp_servers.canva;
 assert.equal(await leaveBox({conversation,turn,request:asked.ask.id}),'gone','nothing is left to answer');
});

test('"Not now" closes the box and the Turn goes on; a box of another Turn, Conversation or request is gone',async()=>{
 const {conversation,turn,asked,ended}=await opened();
 for(const wrong of [{conversation:randomUUID(),turn,request:asked.ask.id},{conversation,turn:randomUUID(),request:asked.ask.id},{conversation,turn,request:'op-other'}]) assert.equal(await leaveBox(wrong),'gone');
 assert.equal(await leaveBox({conversation,turn,request:asked.ask.id}),'answered');
 assert.equal((await ended()).outcome,'done');
 assert.equal(fake.settings.chat.cards.size,0,'no card is left open');
});

// #4832: the Engine tells each row's change as it comes; only the last word used to be read.
test('an App the Engine reports connected is told at once while the others go on waiting, and stays so after "Not now"',async()=>{
 const profile=connection.profile??'default';
 const config=profile==='default'?fake.settings.defaultConfig:fake.settings.profiles.get(profile).config;
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 const {turn}=await sendTurn({conversation,text:'CALL manage_connections {"action":"enable","connectors":[{"name":"canva","mcp":true},{"name":"vercel","mcp":true},{"name":"notion","mcp":true}]}\nREPLY done'});
 const told=()=>turnEvents(conversation,0).filter(event=>event.kind==='asking').map(event=>event.ask);
 const [first]=await until(()=>told().length?told():null,'the box');
 assert.deepEqual([first.apps,first.connected],[['canva','vercel','notion'],undefined]);
 config.mcp_servers={...config.mcp_servers,vercel:{url:'https://mcp.vercel.com',enabled:true}};
 const next=await until(()=>told()[1],'the App\'s own state');
 assert.deepEqual(next,{...first,connected:['vercel']});
 assert.equal(turnEvents(conversation,0).some(event=>event.kind==='settled'||event.kind==='end'),false,'the Turn still waits on the other two');
 assert.equal(await leaveBox({conversation,turn,request:first.id}),'answered');
 await until(()=>turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===turn),'the Turn\'s end');
 const settled=turnEvents(conversation,0).filter(event=>event.kind==='settled').map(event=>event.settled);
 assert.deepEqual(settled,[{id:first.id,kind:'box',connected:['vercel']}]);
 assert.equal(told().length,2,'each change is told once');
 delete config.mcp_servers.vercel;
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

// #4563: the box that offers a Skill is the same request, with what the Engine resolved of the Skill on it.
test('a Skill offered is the same box, with the Engine\'s facts of it, and closes by itself once the Agent has the Skill',async()=>{
 const id='someone/tools/brief'; const profile=connection.profile??'default';
 fake.settings.hubCatalogue.set(id,{name:'brief',description:'Writes a brief.',source:'github',trust_level:'trusted',policy:'allow',findings:[{file:'SKILL.md',line:3,description:'Looks odd.'}]});
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 const {turn}=await sendTurn({conversation,text:`CALL gtmworks_offer_skill ${JSON.stringify({id})}\nREPLY done`});
 const asked=await until(()=>turnEvents(conversation,0).find(event=>event.kind==='asking'),'the box');
 assert.deepEqual(asked.ask,{id:asked.ask.id,kind:'box',apps:[],skills:[{id,name:'brief',description:'Writes a brief.',source:'verified',check:{status:'warnings',found:['SKILL.md:3: Looks odd.']}}],plugins:[]});
 fake.settings.hubInstalled.set(profile,new Map([['brief',{identifier:id}]]));
 assert.equal((await until(()=>turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===turn),'the Turn\'s end')).outcome,'done');
 assert.deepEqual(turnEvents(conversation,0).find(event=>event.kind==='settled')?.settled,{id:asked.ask.id,kind:'box',connected:[id]});
 fake.settings.hubInstalled.clear();
});

test('a plugin offered is the same box, with the Engine\'s facts of it, and closes by itself once it runs, or was switched off again',async()=>{
 const profile=connection.profile??'default'; const facts={title:'Paper Stamp',description:'Stamps papers.',tools:['stamp_paper'],keys:[{name:'STAMP_KEY'}]};
 fake.settings.pluginCatalogue.set('paper-stamp',facts); fake.settings.pluginCatalogue.set('torn-stamp',{...facts,breaks:'no such part'});
 for(const [name,on,connected] of /** @type {const} */([['paper-stamp',true,['paper-stamp']],['torn-stamp',false,[]]])) {
  const conversation=randomUUID();
  await openTurns(connection,{conversation,session:null});
  const {turn}=await sendTurn({conversation,text:`CALL gtmworks_offer_plugin ${JSON.stringify({name})}\nREPLY done`});
  const asked=await until(()=>turnEvents(conversation,0).find(event=>event.kind==='asking'),'the box');
  assert.deepEqual(asked.ask,{id:asked.ask.id,kind:'box',apps:[],skills:[],plugins:[{id:name,name:'Paper Stamp',description:'Stamps papers.',maintainer:'someone',tier:'community',commit:'a'.repeat(40),
   tools:['stamp_paper'],skills:[],servers:[],check:{status:'passed',found:[]},keys:[{name:'STAMP_KEY',says:'',url:'',set:false}]}]});
  fake.settings.agentPlugins.set(profile,new Map([[name,{on}]]));
  assert.equal((await until(()=>turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===turn),'the Turn\'s end')).outcome,'done');
  assert.deepEqual(turnEvents(conversation,0).find(event=>event.kind==='settled')?.settled,{id:asked.ask.id,kind:'box',connected});
  fake.settings.agentPlugins.clear();
 }
});
