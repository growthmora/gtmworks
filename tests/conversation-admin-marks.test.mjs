import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { companyProfile, profileConfig } from '../lib/agent-toolsets.mjs';
import { provideProfile } from '../lib/engine/agents.mjs';
import { adoptAgentActs, madeAgentTool } from '../lib/agent-acts.mjs';
import { companyEngine } from '../lib/engine/handle.mjs';
import { startConversationTurn } from '../lib/conversation-start.mjs';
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
const reader=(fake,session,admin)=>({
 from:(/** @type {string} */ table)=>{ if(table==='provider_order') return {select:()=>({eq:async()=>({data:[],error:null})})}; const chain={select:()=>chain,eq:()=>chain,is:()=>chain,maybeSingle:async()=>({data:{id:lead},error:null}),then:(/** @type {any} */ done)=>done({data:[{id:lead,name:'Lead',is_default:true}],error:null})}; return chain; },
 rpc:async(/** @type {string} */ name,/** @type {any} */ args)=>{
  if(name==='start_engine_conversation') return {data:{state:'engine',agent:args?.agent??lead,session,note:null,owner:admin,made:false},error:null};
  if(name==='is_company_owner') return {data:admin,error:null};
  if(name==='company_app_agents') return {data:[{agent:lead,name:'Lead',profile:companyProfile(company),main:true,own:true}],error:null};
  if(name==='company_engine_target') return {data:[{profile:companyProfile(company),profiles:[companyProfile(company)]}],error:null};
  if(name==='company_key_profiles') return {data:[{profile:companyProfile(company),kind:'space',agent:null,name:null}],error:null};
  if(name==='company_engine_profile') return {data:companyProfile(company),error:null};
  return {data:null,error:null};
 },
});
const service={rpc:async()=>({error:null})};
async function send(fake,who,session,message,key) {
 const conversation=`c-${session}`;
 const started=await startConversationTurn(reader(fake,session,who===owner),service,{company,person:who,conversation,agent:lead,message,sendKey:key});
 assert.equal(started.state,'started',JSON.stringify(started));
 const turn=started.state==='started'?started.run:'';
 const of=()=>turnEvents(conversation,0).filter(event=>event.turn===turn);
 for(const ends=Date.now()+5000;!of().some(event=>event.kind==='end');) { if(Date.now()>ends) assert.fail('the Turn did not end'); await new Promise(resolve=>setTimeout(resolve,5)); }
 return {conversation,session};
}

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
   await send(fake,who,session,'REPLY done',key);
   return {alone:fake.settings.managed.map(call=>String(call.path)).filter(path=>offers.test(path)),together:fake.settings.batches.filter(paths=>paths.some(path=>offers.test(path))).length,
    lists:fake.settings.batches.flat().filter(path=>path.startsWith('/api/model/options')).length};
  };
  assert.deepEqual(await asked(contributor,'k1'),{alone:[],together:0,lists:0});
  // No key here shares a provider with a subscription, so no model list is needed to say what is offered.
  assert.deepEqual(await asked(owner,'k2'),{alone:[],together:1,lists:0});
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
