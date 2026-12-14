import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { companyProfile, profileConfig } from '../lib/agent-toolsets.mjs';
import { provideProfile } from '../lib/engine/agents.mjs';
import { startConversationTurn } from '../lib/conversation-start.mjs';
import { forgetTurns, turnEvents } from '../lib/engine/turns.mjs';

// #3371: asked in an Administrator's Conversation with Lead to put a Routine's result "in the team chat so Mona sees it
// too", Lead said Mona would read it, though Mona (a Contributor) may not talk to that Agent. The Conversation marks Lead's
// session before each Turn with the Company's Members and the Agents each may talk to — gtmworks's own rule,
// agent_visible_to, read from the Members' side (lib/agent-seers.mjs teamMembers) — and the plugin's read tool answers
// exactly that mark (tests/plugin-read-team.test.mjs). Here the send on the fake Engine writes the mark, so the answer to
// "will Mona see it?" is true: Mona is among the Agent's readers only when the Agent is one she may talk to.
const company='10000000-0000-0000-0000-000000003371';
const person='20000000-0000-0000-0000-000000003371';
const lead='a3371000-0000-0000-0000-00000000000a';
const writer='a3371000-0000-0000-0000-00000000000b';
const ads='a3371000-0000-0000-0000-00000000000c';
after(()=>forgetTurns());

/** The sender's database, as start_engine_conversation and the Members' read answer it: Lead, Writer and Ads, Omar an
 * Administrator and Mona a Contributor chosen for Ads alone. Each query answers its table as a Supabase read resolves. */
function reader(session) {
 const rows={
  hermes_agents: [{id:lead,name:'Lead',is_default:true},{id:writer,name:'Writer',is_default:false},{id:ads,name:'Ads',is_default:false}],
  members: [{person_id:'p-omar',role:'owner',people:{name:'Omar'}},{person_id:'p-mona',role:'contributor',people:{name:'Mona'}}],
  member_agent_access: [{person_id:'p-mona',agent_id:ads}],
 };
 /** @param {string} table */
 const from=table=>{
  let range=[0,999];
  const answer=()=>({data:(rows[table]??[]).slice(range[0],range[1]+1),error:null});
  const chain={select:()=>chain,eq:()=>chain,is:()=>chain,neq:()=>chain,in:()=>chain,order:()=>chain,limit:()=>chain,
   range:(from,to)=>{range=[from,to];return chain;},
   maybeSingle:async()=>({data:(rows[table]??[])[0]??null,error:null}),
   single:async()=>({data:(rows[table]??[])[0]??null,error:null}),
   then:(ok,no)=>Promise.resolve(answer()).then(ok,no)};
  return chain;
 };
 return {from,rpc:async(/** @type {string} */ name,/** @type {any} */ args)=>{
  if(name==='start_engine_conversation') return {data:{state:'engine',agent:args?.agent??lead,session,note:null,owner:true,made:false},error:null};
  if(name==='company_app_agents') return {data:[{agent:lead,name:'Lead',profile:companyProfile(company),main:true,own:true}],error:null};
  return {data:null,error:null};
 }};
}
const service={rpc:async()=>({error:null})};
const install=fake=>({address:fake.address,managementAddress:fake.managementAddress,profile:'default',key:'test-only-key'});

test('asked "will Mona see it?", the Conversation marks Lead\'s session with the Members and the Agents each may talk to, so the answer is true', async () => {
 const fake=await engineServing(company);
 try {
  const main=companyProfile(company);
  assert.equal((await provideProfile(install(fake),{name:main,soul:'',config:profileConfig(main)})).state,'configured');
  const session=`gtmworks-${crypto.randomUUID()}`;
  fake.settings.sessions.set(session,{profile:main,messages:[]});
  const conversation=crypto.randomUUID();
  const started=await startConversationTurn(reader(session),service,{company,person,conversation,agent:lead,
   message:'Put the weekly report in the team chat so Mona sees it too.',sendKey:'members'});
  assert.equal(started.state,'started',JSON.stringify(started));
  // The mark the plugin's read tool answers from (#3371): the Company's Members, each with a Role and the Agents they may
  // talk to, as agent_visible_to decides. Lead is every Member's; Ads is Mona's; Writer is nobody's but an Administrator's.
  const mark=fake.settings.ownerSessions.get(main)?.get(session);
  assert.ok(mark,`Lead's session is marked: ${JSON.stringify([...fake.settings.managementRequests].slice(-3))}`);
  assert.deepEqual(mark.members,[
   {name:'Omar',role:'Administrator',agents:['Lead','Ads','Writer']},
   {name:'Mona',role:'Contributor',agents:['Lead','Ads']},
  ]);
  const readers=agent=>mark.members.filter(member=>member.agents.includes(agent)).map(member=>member.name);
  assert.deepEqual(readers('Writer'),['Omar'],'Mona cannot talk to Writer, so she does not read its team chat');
  assert.deepEqual(readers('Ads'),['Omar','Mona'],'an Agent chosen for Mona is one she reads');
  // The Turn ends, so nothing is left running on the fake.
  const of=()=>turnEvents(conversation,0).filter(event=>event.turn===(started.state==='started'?started.run:''));
  for(const ends=Date.now()+5000;!of().some(event=>event.kind==='end');) { if(Date.now()>ends) assert.fail('the Turn did not end'); await new Promise(resolve=>setTimeout(resolve,5)); }
 } finally { await fake.close(); }
});
