import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { companyProfile, profileConfig } from '../lib/agent-toolsets.mjs';
import { provideProfile } from '../lib/engine/agents.mjs';
import { adoptAgentActs, madeAgentTool } from '../lib/agent-acts.mjs';
import { isEngineReadBatch } from './fake-hermes.mjs';
import { companyEngine } from '../lib/engine/handle.mjs';
import { spaceOfCompany } from '../lib/engine-read-plans.mjs';
import { joinsWithoutRight, startConversationTurn } from '../lib/conversation-start.mjs';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { markTeamChatMessage, teamChatWordsJoin } from '../lib/team-chat-writer.mjs';
import { forgetTurns, turnEvents } from '../lib/engine/turns.mjs';
import { forgetOlderPlugins } from '../lib/engine/older-plugin.mjs';

// #3903: the main Agent's Administrator mark follows each Turn's writer. After an Administrator writes in a Contributor's
// Conversation, the Contributor's next Turn has the mark cleared, so the main Agent's team tools refuse it.
const company='10000000-0000-0000-0000-000000003903';
const owner='20000000-0000-0000-0000-000000003901';
const contributor='20000000-0000-0000-0000-000000003902';
const lead='a3903000-0000-0000-0000-00000000000a';
const asked={name:'Ads',speciality:'Runs the ads.',instructions:'You run the ads.'};
after(()=>forgetTurns());
const install=fake=>({address:fake.address,managementAddress:fake.managementAddress,profile:'default',key:'test-only-key'});
const reader=(fake,session,admin,manager=admin)=>({
 from:(/** @type {string} */ table)=>{ if(table==='provider_order') return {select:()=>({eq:async()=>({data:[],error:null})})}; const chain={select:()=>chain,eq:()=>chain,is:()=>chain,maybeSingle:async()=>({data:{id:lead},error:null}),then:(/** @type {any} */ done)=>done({data:[{id:lead,name:'Lead',is_default:true}],error:null})}; return chain; },
 rpc:async(/** @type {string} */ name,/** @type {any} */ args)=>{
  if(name==='start_engine_conversation') return {data:{state:'engine',agent:args?.agent??lead,session,note:null,owner:admin,made:false},error:null};
  if(name==='is_company_owner') return {data:admin,error:null};
  if(name==='can_manage_company') return {data:manager,error:null};
  if(name==='company_app_agents') return {data:[{agent:lead,name:'Lead',profile:companyProfile(company),main:true,own:true}],error:null};
  if(name==='company_engine_target') return {data:[{profile:companyProfile(company),profiles:[companyProfile(company)]}],error:null};
  if(name==='company_key_profiles') return {data:[{profile:spaceOfCompany(company),kind:'space',agent:null,name:null}],error:null};
  if(name==='company_engine_profile') return {data:companyProfile(company),error:null};
  return {data:null,error:null};
 },
});
const service={rpc:async()=>({error:null})};
async function send(fake,who,session,message,key,pressed) {
 const conversation=`c-${session}`;
 const started=await startConversationTurn(reader(fake,session,who===owner),service,{company,person:who,conversation,agent:lead,message,sendKey:key,...(pressed?{pressed}:{})});
 assert.equal(started.state,'started',JSON.stringify(started));
 const turn=started.state==='started'?started.run:'';
 const of=()=>turnEvents(conversation,0).filter(event=>event.turn===turn);
 for(const ends=Date.now()+5000;!of().some(event=>event.kind==='end');) { if(Date.now()>ends) assert.fail('the Turn did not end'); await new Promise(resolve=>setTimeout(resolve,5)); }
 return {conversation,session};
}

async function until(done,why) { for(const ends=Date.now()+5000;!done();) { if(Date.now()>ends) assert.fail(why); await new Promise(resolve=>setTimeout(resolve,5)); } }

test('an Administrator\'s mark is cleared before the Contributor\'s next Turn, so the main Agent\'s team tools refuse it', async () => {
 const fake=await engineServing(company);
 try {
  const main=companyProfile(company);
  assert.equal((await provideProfile(install(fake),{name:main,soul:'',config:profileConfig(main)})).state,'configured');
  const session=`gtmworks-${crypto.randomUUID()}`;
  fake.settings.sessions.set(session,{profile:main,messages:[]});
  const madeAsk={name:'Admin Made',speciality:'Runs the Administrator\'s work.'};
  const first=await send(fake,owner,session,`CALL ${madeAgentTool} ${JSON.stringify(madeAsk)}\nREPLY Made.`,'k1');
  const marks=fake.settings.ownerSessions.get(main);
  assert.equal(marks?.get(session)?.person,owner,'the Administrator\'s Turn is marked as theirs');
  assert.equal(fake.settings.agentsMade.length,1,'the Administrator\'s Turn made an Agent');
  assert.deepEqual(fake.settings.settingActs.map(act=>[act.tool,act.person,act.session,act.setting]),
   [[madeAgentTool,owner,session,'made']],'the main Agent\'s act is kept naming the Administrator');
  // The Activity log read of that session names the Administrator who wrote the act.
  const logged=[];
  const logService={rpc:async(name,args)=>{ logged.push({name,args});
   if(name==='adopt_engine_agents') return {data:['a3903000-0000-0000-0000-00000000000b'],error:null};
   return {data:null,error:null};
  }};
  const on=(await companyEngine(company))?.on(main);
  assert.ok(on,'the Engine serves the main Agent\'s plugin');
  const acts=await adoptAgentActs(logService,{company,from:{on,session}});
  assert.deepEqual(acts.added,['a3903000-0000-0000-0000-00000000000b']);
  assert.deepEqual(logged.map(call=>[call.name,call.args.owner]),[['adopt_engine_agents',owner]],'the Activity log names the Administrator');
  await send(fake,contributor,session,`CALL ${madeAgentTool} ${JSON.stringify(asked)}\nREPLY done`,'k2');
  assert.equal(marks?.get(session),undefined,'the Contributor\'s next Turn is not marked an Administrator\'s');
  const told=fake.settings.sessions.get(session)?.messages.filter(message=>message.role==='tool'&&message.tool_name===madeAgentTool).at(-1);
  assert.ok(told,'the main Agent called the make tool');
  assert.match(String(told.content),/Only an Administrator of this Company can make an Agent/,'and the plugin refused it');
  assert.equal(fake.settings.agentsMade.length,1,'no Agent was made for a Contributor');
  assert.equal(fake.settings.settingActs.length,1,'and the Contributor\'s refused call kept no act');
  assert.ok(first.conversation,'the Conversation is shared by both Turns');
 } finally { await fake.close(); }
});

// #4565: the words of a press are the Agent's own, so an Administrator's press takes the mark their last message left off.
test('a press on an Agent\'s page carries no Administrator\'s right, also when an Administrator pressed', async () => {
 const fake=await engineServing(company);
 try {
  const main=companyProfile(company);
  assert.equal((await provideProfile(install(fake),{name:main,soul:'',config:profileConfig(main)})).state,'configured');
  const session=`gtmworks-${crypto.randomUUID()}`;
  fake.settings.sessions.set(session,{profile:main,messages:[]});
  const given=async count=>until(()=>fake.settings.ownerModels.length>=count,'the mark was given no models');
  await send(fake,owner,session,'REPLY Hello.','p1'); await given(1);
  const marks=fake.settings.ownerSessions.get(main);
  assert.equal(marks?.get(session)?.person,owner);
  await send(fake,owner,session,`CALL ${madeAgentTool} ${JSON.stringify(asked)}\nREPLY done`,'p2','plan.html');
  assert.equal(marks?.get(session),undefined,'the press left no mark');
  const messages=fake.settings.sessions.get(session)?.messages??[];
  assert.match(String(messages.filter(message=>message.role==='tool').at(-1)?.content),/Only an Administrator of this Company can make an Agent/);
  assert.equal(fake.settings.agentsMade.length,0);
  assert.match(String(messages.filter(message=>message.role==='user').at(-1)?.content),/^\[pressed on plan\.html\]\nCALL /,'the Agent is told it was pressed');
  // Their own next message has the right again.
  await send(fake,owner,session,`CALL ${madeAgentTool} ${JSON.stringify(asked)}\nREPLY done`,'p3');
  assert.equal(fake.settings.agentsMade.length,1);
  await given(2);
 } finally { await fake.close(); }
});

// What the Company's Providers offer is asked of every Agent's sign-ins and of each provider's own model list, which can wait
// on a provider that does not answer. Every message read it, one call after another, before the Engine was given the words
// (#4379). It is for a chat that is not on its Agent's model, and for the settings tool of an Administrator's main Agent.
test('a message to an Agent on its own model reads nothing the Providers offer, and an Administrator\'s to the main Agent reads it in one call', async () => {
 const fake=await engineServing(company);
 try {
  const main=companyProfile(company);
  assert.equal((await provideProfile(install(fake),{name:main,soul:'',config:profileConfig(main)})).state,'configured');
  const session=`gtmworks-${crypto.randomUUID()}`;
  fake.settings.sessions.set(session,{profile:main,messages:[]});
  const offers=/^\/api\/(?:model\/options|providers\/oauth|credentials\/pool|env)\b/;
  const asked=async(who,key)=>{
   fake.settings.managed.length=0; fake.settings.batches.length=0;
   const given=fake.settings.ownerModels.length;
   await send(fake,who,session,'REPLY done',key);
   // The Administrator's mark is given the models after the message has gone (#4510).
   if(who===owner) await until(()=>fake.settings.ownerModels.length>given,'the mark was given no models');
   return {alone:fake.settings.managed.map(call=>String(call.path)).filter(path=>offers.test(path)),together:fake.settings.batches.filter(paths=>paths.some(path=>offers.test(path))).length,
    lists:fake.settings.batches.flat().filter(path=>path.startsWith('/api/model/options')).length};
  };
  assert.deepEqual(await asked(contributor,'k1'),{alone:[],together:0,lists:0});
  // No key here shares a provider with a subscription, so no model list is needed to say what is offered.
  assert.deepEqual(await asked(owner,'k2'),{alone:[],together:1,lists:0});
 } finally { await fake.close(); }
});

// #4510: read of every provider the Company signed in to, the list took a busy Engine seconds, and each message to the main
// Agent waited for it, though one tool alone chooses from it.
test('a message to the main Agent does not wait for the models offered: its mark is given them after, and the profile list is read once', async () => {
 const fake=await engineServing(company);
 /** @type {()=>void} */ let letGo=()=>{}; const held=new Promise(resolve=>{ letGo=()=>resolve(undefined); });
 try {
  const main=companyProfile(company);
  assert.equal((await provideProfile(install(fake),{name:main,soul:'',config:profileConfig(main)})).state,'configured');
  const session=`gtmworks-${crypto.randomUUID()}`;
  fake.settings.sessions.set(session,{profile:main,messages:[]});
  fake.settings.managed.length=0;
  fake.settings.managedDelay=(method,path)=>isEngineReadBatch({method,path})?held:null;
  await send(fake,owner,session,'REPLY done','k4');
  const mark=()=>fake.settings.ownerSessions.get(main)?.get(session);
  assert.equal(typeof mark()?.pending,'number','the Turn ran and ended while the models were still being read');
  assert.deepEqual(fake.settings.ownerModels,[]);
  assert.equal(fake.settings.managed.filter(call=>String(call.path)==='/api/profiles').length,1,'whether the Engine holds the Agent, and its model, in one read');
  // Another person's message takes the mark off while the list is still on its way: it does not bring the mark back.
  await send(fake,contributor,session,'REPLY done','k5');
  assert.equal(mark(),undefined);
  letGo(); fake.settings.managedDelay=null;
  await until(()=>fake.settings.managed.some(call=>String(call.path).startsWith('/api/plugins/gtmworks/owner-sessions/offered')),'the models did not reach the plugin');
  assert.equal(mark(),undefined); assert.deepEqual(fake.settings.ownerModels,[]);
 } finally { letGo(); await fake.close(); }
});

test('a plugin of an earlier release, which waits for no models, has them with the mark before the message goes', async () => {
 const fake=await engineServing(company);
 try {
  const main=companyProfile(company);
  assert.equal((await provideProfile(install(fake),{name:main,soul:'',config:profileConfig(main)})).state,'configured');
  const session=`gtmworks-${crypto.randomUUID()}`;
  fake.settings.sessions.set(session,{profile:main,messages:[]});
  assert.equal((await provideProfile(install(fake),{name:spaceOfCompany(company),soul:'',config:profileConfig(spaceOfCompany(company))})).state,'configured');
  fake.settings.earlierPlugin={revision:'0123456789ab',lacks:['/owner-sessions/offered']}; forgetOlderPlugins();
  await send(fake,owner,session,'REPLY done','k6');
  assert.deepEqual(fake.settings.ownerModels.at(-1),{session,access:[]});
  assert.equal(fake.settings.managed.some(call=>String(call.path).startsWith('/api/plugins/gtmworks/owner-sessions/offered')),false);
 } finally { await fake.close(); }
});

// #4491: with a plugin of an earlier release that cannot take a mark off one session, the Contributor's Turn would run as the
// Administrator's: nothing is sent, and they are told that it needs the newer version.
test('a mark the Agents\' earlier plugin cannot clear never passes to a Contributor: their message is not sent', async () => {
 const fake=await engineServing(company);
 try {
  const main=companyProfile(company);
  assert.equal((await provideProfile(install(fake),{name:main,soul:'',config:profileConfig(main)})).state,'configured');
  const session=`gtmworks-${crypto.randomUUID()}`;
  fake.settings.sessions.set(session,{profile:main,messages:[]});
  await send(fake,owner,session,'REPLY Hello.','k3');
  for(const earlier of [{lacks:['DELETE /owner-sessions']},{lacks:[],refuses:['DELETE /owner-sessions']}]) {
   fake.settings.earlierPlugin={revision:'0123456789ab',...earlier}; forgetOlderPlugins();
   const held=fake.settings.sessions.get(session)?.messages.length;
   const started=await startConversationTurn(reader(fake,session,false),service,{company,person:contributor,conversation:`c-${session}`,agent:lead,message:'Make one.',sendKey:crypto.randomUUID()});
   assert.deepEqual([started.state,started.state==='refused'&&started.error],['refused','agentsOlder'],JSON.stringify(earlier));
   assert.equal(fake.settings.sessions.get(session)?.messages.length,held,'nothing was sent');
  }
  // A session no Administrator wrote in has no mark to clear: a Contributor's own Conversation goes on.
  const own=`gtmworks-${crypto.randomUUID()}`; fake.settings.sessions.set(own,{profile:main,messages:[]});
  await send(fake,contributor,own,'REPLY Hello.','k4');
 } finally { await fake.close(); }
});

// The mark is the session's and a running Turn's tools read it, so two people writing at one time in a Conversation (#3903)
// each changed the other's right: a Member's running Turn could make Agents as the Administrator who wrote meanwhile.
test('no message changes the mark under someone else\'s running Turn: it waits, and the Turn keeps its own right', async () => {
 const fake=await engineServing(company);
 try {
  const main=companyProfile(company);
  assert.equal((await provideProfile(install(fake),{name:main,soul:'',config:profileConfig(main)})).state,'configured');
  const session=`gtmworks-${crypto.randomUUID()}`, conversation=`c-${session}`;
  fake.settings.sessions.set(session,{profile:main,messages:[]});
  const say=(/** @type {string} */ who,/** @type {string} */ message,/** @type {string} */ sendKey,idle=false)=>startConversationTurn(reader(fake,session,who===owner),service,{company,person:who,conversation,agent:lead,message,sendKey,...(idle?{idle}:{})});
  const release=()=>{ for(const held of fake.settings.chat.live.values()) fake.settings.chat.release(held.live); };
  const ended=(/** @type {{run?:string}} */ turn)=>until(()=>turnEvents(conversation,0).some(event=>event.turn===turn.run&&event.kind==='end'),'the Turn did not end');
  const marked=()=>fake.settings.ownerSessions.get(main)?.get(session)?.person;
  const call=`CALL ${madeAgentTool} ${JSON.stringify(asked)}\nREPLY done`;

  // A Member's Turn runs when an Administrator writes.
  const members=await say(contributor,`DELAY 9\n${call}`,'w1');
  assert.equal(members.state,'started');
  assert.deepEqual(await say(owner,'REPLY Hello.','w2'),{state:'refused',error:'conversationOthersTurn',status:409});
  // From the queue above the box it waits for the Turn, as behind any other.
  assert.deepEqual(await say(owner,'REPLY Hello.','w3',true),{state:'refused',error:'queueBusy',status:409});
  assert.equal(marked(),undefined,'the running Turn has no right it did not begin with');
  release(); await ended(/** @type {any} */(members));
  assert.equal(fake.settings.agentsMade.length,0,'a Member\'s Turn made no Agent');

  // An Administrator's Turn runs when the Member writes: it keeps its right to its end.
  const admins=await say(owner,`DELAY 9\n${call}`,'w4');
  assert.equal(admins.state,'started',JSON.stringify(admins));
  assert.equal((await say(contributor,'REPLY Hi.','w5')).state,'refused');
  assert.equal(marked(),owner);
  // The same person's next message goes, as before, and waits in the Engine's own queue.
  const next=await say(owner,'REPLY Also this.','w6');
  assert.equal(next.state==='started'&&next.queued,true,JSON.stringify(next));
  release(); await ended(/** @type {any} */(admins)); await ended(/** @type {any} */(next));
  assert.equal(fake.settings.agentsMade.length,1,'the Administrator\'s Turn made its Agent');

  // Two people who write in the same moment: one goes, and the mark is that one's.
  const both=await Promise.all([say(owner,'DELAY 9\nREPLY a','w7'),say(contributor,'DELAY 9\nREPLY b','w8')]);
  assert.deepEqual(both.map(one=>one.state).sort(),['refused','started']);
  assert.equal(marked(),both[0].state==='started'?owner:undefined);
  release(); await ended(/** @type {any} */(both.find(one=>one.state==='started')));
 } finally { await fake.close(); }
});

test('words a Member sends into an Administrator\'s running Turn take its right away before they reach it', async () => {
 const fake=await engineServing(company);
 try {
  const main=companyProfile(company);
  assert.equal((await provideProfile(install(fake),{name:main,soul:'',config:profileConfig(main)})).state,'configured');
  const session=`gtmworks-${crypto.randomUUID()}`, conversation=`c-${session}`;
  fake.settings.sessions.set(session,{profile:main,messages:[]});
  const started=await startConversationTurn(reader(fake,session,true),service,{company,person:owner,conversation,agent:lead,message:'DELAY 9\nREPLY done',sendKey:'s1'});
  assert.equal(started.state,'started');
  const engine=(await companyEngine(company))?.on(main); assert.ok(engine);
  const marked=()=>fake.settings.ownerSessions.get(main)?.get(session)?.person;
  assert.equal(await joinsWithoutRight(reader(fake,session,true),engine,{company,person:owner,conversation}),true);
  assert.equal(marked(),owner,'the Administrator steers their own Turn and it keeps its right');
  assert.equal(await joinsWithoutRight(reader(fake,session,false),engine,{company,person:contributor,conversation}),true);
  assert.equal(marked(),undefined,'a Member\'s words leave the Turn no right');
  for(const held of fake.settings.chat.live.values()) fake.settings.chat.release(held.live);
  await until(()=>turnEvents(conversation,0).some(event=>event.kind==='end'),'the Turn did not end');
 } finally { await fake.close(); }
});

test('an answer in the main Agent\'s Team chat brings no right with it, and is not sent when that could not be made sure of (#4607)', async () => {
 const fake=await engineServing(company);
 try {
  const main=companyProfile(company);
  assert.equal((await provideProfile(install(fake),{name:main,soul:'',config:profileConfig(main)})).state,'configured');
  const engine=(await companyEngine(company))?.on(main); assert.ok(engine);
  const own=`gtmworks-${crypto.randomUUID()}`, key=crypto.randomUUID();
  await markTeamChatMessage(reader(fake,'',true),{engine,company,person:owner,sendKey:key});
  await engine.plugin.markOwner({session:own,person:owner,tools:['make']});
  const marked=()=>[...fake.settings.ownerSessions.get(main)?.keys()??[]];
  assert.deepEqual(marked(),[`team-chat:${key}`,own]);
  assert.equal(await teamChatWordsJoin(reader(fake,'',true),{engine,company,person:owner}),true);
  assert.equal(marked().length,2,'an Administrator\'s answer leaves the right where it is');
  assert.equal(await teamChatWordsJoin(reader(fake,'',false),{engine,company,person:contributor}),true);
  assert.deepEqual(marked(),[own],'another person\'s takes it off the Team chat, and off no private Conversation');
  assert.equal(await teamChatWordsJoin(reader(fake,'',false),{engine:/** @type {any} */({profile:main,plugin:{ownerSessions:async()=>({state:'unreachable'})}}),company,person:contributor}),false);
  assert.equal(await teamChatWordsJoin(reader(fake,'',false),{engine:/** @type {any} */({profile:main,plugin:{ownerSessions:async()=>({state:'found',sessions:[{session:`team-chat:${key}`,person:owner,until:1}]}),forgetOwnerSession:async()=>({state:'failed'})}}),company,person:contributor}),false);
  assert.equal(await teamChatWordsJoin(reader(fake,'',false),{engine:/** @type {any} */({profile:`ag-${'a'.repeat(32)}`}),company,person:contributor}),true,'another Agent has no team tools');
 } finally { await fake.close(); }
});

// The one place an answer goes to a Team chat from asks it first: a second one is written here with its own check.
test('every answer to a question of a Team chat is sent from one place, which asks that first (#4607)', () => {
 const root=resolve(import.meta.dirname,'..');
 const files=['app','lib'].flatMap(folder=>readdirSync(join(root,folder),{recursive:true}).map(String).filter(name=>/\.(?:mjs|ts|tsx)$/.test(name)).map(name=>`${folder}/${name}`));
 const sends=files.filter(name=>/\.teamChat\.answer\(/.test(readFileSync(join(root,name),'utf8')));
 assert.deepEqual(sends,['lib/team-chat.ts']);
 const answer=/export async function answerTeamChat[\s\S]*?\n}\n/.exec(readFileSync(join(root,'lib/team-chat.ts'),'utf8'))?.[0]??'';
 const asks=answer.indexOf('await teamChatWordsJoin('), goes=answer.indexOf('teamChat.answer(agent,{prompt,...(answer');
 assert.ok(asks>0&&goes>asks);
});

test('a Manager\'s message to the main Agent is marked for its Pause alone, in place of an Administrator\'s mark (#5938)', async () => {
 const fake=await engineServing(company);
 try {
  const main=companyProfile(company), manager='20000000-0000-0000-0000-000000005938';
  assert.equal((await provideProfile(install(fake),{name:main,soul:'',config:profileConfig(main)})).state,'configured');
  const session=`gtmworks-${crypto.randomUUID()}`, key=crypto.randomUUID();
  fake.settings.sessions.set(session,{profile:main,messages:[]});
  const mark=of=>{ const held=fake.settings.ownerSessions.get(main)?.get(of); return held?[held.person,held.tools]:undefined; };
  const say=async(who,admin,manages,sendKey)=>{
   const conversation=`c-${session}`;
   const started=await startConversationTurn(reader(fake,session,admin,manages),service,{company,person:who,conversation,agent:lead,message:'REPLY done',sendKey});
   assert.equal(started.state,'started',JSON.stringify(started));
   await until(()=>turnEvents(conversation,0).some(event=>event.turn===started.run&&event.kind==='end'),'the Turn did not end');
  };
  await say(owner,true,true,'m1'); assert.deepEqual(mark(session),[owner,['make','pause']]);
  await say(manager,false,true,'m2'); assert.deepEqual(mark(session),[manager,['connections','pause']]);
  await say(contributor,false,false,'m3'); assert.equal(mark(session),undefined);
  const engine=(await companyEngine(company))?.on(main); assert.ok(engine);
  await markTeamChatMessage(reader(fake,'',false,true),{engine,company,person:manager,agent:lead,sendKey:key});
  assert.deepEqual(mark(`team-chat:${key}`),[manager,['connections','pause']]);
 } finally { await fake.close(); }
});
