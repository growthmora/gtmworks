import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing, withDriver, withNoEngine } from './engine-records.mjs';
import { startConversationTurn } from '../lib/conversation-start.mjs';
import { forgetTurns } from '../lib/engine/turns.mjs';
import { companyProfile, profileConfig } from '../lib/agent-toolsets.mjs';
import { provideProfile } from '../lib/engine/agents.mjs';

// #3028 (was #2925): a first send refused before the Engine took it leaves no empty Conversation. The send's check
// (start_engine_conversation) writes a new Conversation's row and says so (`made`); a refusal after it, whether the
// Engine could not be found, could not open the session or did not take the message, lets that row go through the
// server's drop_unsent_conversation, so the sidebar lists no "Lead · 7:09 AM" with nothing in it. A send in a Conversation
// that already had its row, refused the same way, keeps it; a send that went keeps it too.
const company='10000000-0000-0000-0000-000000003028';
const person='20000000-0000-0000-0000-000000003028';
const lead='a3028000-0000-0000-0000-00000000000a';
after(()=>forgetTurns());

/** The sender's database, as start_engine_conversation answers a send that wrote the row (`made`) or found it. */
function reader(session,made) {
 return {
  from:()=>{ const chain={select:()=>chain,eq:()=>chain,is:()=>chain,in:()=>chain,maybeSingle:async()=>({data:{id:lead},error:null}),then:(/** @type {any} */ done)=>done({data:[{id:lead,name:'Lead',is_default:true}],error:null})}; return chain; },
  rpc:async(/** @type {string} */ name,/** @type {any} */ args)=>{
   if(name==='start_engine_conversation') return {data:{state:'engine',agent:args?.agent??lead,session,note:null,owner:false,made},error:null};
   if(name==='company_app_agents') return {data:[{agent:lead,name:'Lead',profile:companyProfile(company),main:true,own:true}],error:null};
   return {data:null,error:null};
  }};
}
/** The service-role client, keeping each drop_unsent_conversation it was asked. */
function server() {
 /** @type {any[]} */
 const dropped=[];
 return {dropped,rpc:async(/** @type {string} */ name,/** @type {any} */ args)=>{ if(name==='drop_unsent_conversation') dropped.push(args); return {data:true,error:null}; }};
}
const send=(/** @type {string} */ conversation,/** @type {string} */ key)=>({company,person,conversation,agent:lead,message:'Plan this week',sendKey:key});
const turns={open:'turns.open',send:'turns.send'};
/** A fake Engine serving the Company, with its main Agent's profile. */
async function serving() {
 const fake=await engineServing(company);
 const main=companyProfile(company);
 assert.equal((await provideProfile({address:fake.address,managementAddress:fake.managementAddress,profile:'default',key:'test-only-key'},{name:main,soul:'',config:profileConfig(main)})).state,'configured');
 return fake;
}

test('a first send the Engine could not open lets its new row go, and the words are refused to stay in the box', async () => {
 const fake=await serving();
 try {
  const service=server(); const conversation=crypto.randomUUID();
  const answer=await withDriver(turns,{open:async()=>({state:'unreachable'})},()=>startConversationTurn(reader(`gtmworks-${crypto.randomUUID()}`,true),service,send(conversation,'k1')));
  assert.deepEqual(answer,{state:'refused',error:'conversationHermesFailed',status:502});
  assert.deepEqual(service.dropped,[{conversation,person}]);
 } finally { await fake.close(); }
});

test('a first send whose message the Engine did not take lets its new row go', async () => {
 const fake=await serving();
 try {
  const service=server(); const conversation=crypto.randomUUID();
  const answer=await withDriver(turns,{send:async()=>({state:'unreachable'})},()=>startConversationTurn(reader(`gtmworks-${crypto.randomUUID()}`,true),service,send(conversation,'k2')));
  assert.deepEqual(answer,{state:'refused',error:'conversationHermesFailed',status:502});
  assert.deepEqual(service.dropped,[{conversation,person}]);
 } finally { await fake.close(); }
});

test('a first send while the Company has no Engine lets its new row go', async () => {
 const fake=await serving();
 try {
  const service=server(); const conversation=crypto.randomUUID();
  const answer=await withNoEngine(company,()=>startConversationTurn(reader(`gtmworks-${crypto.randomUUID()}`,true),service,send(conversation,'k3')));
  assert.equal(answer.state,'refused');
  assert.deepEqual(service.dropped,[{conversation,person}]);
 } finally { await fake.close(); }
});

test('a refused send in a Conversation that had its row keeps it, and a first send that went keeps its own', async () => {
 const fake=await serving();
 try {
  const service=server();
  const refused=await withDriver(turns,{open:async()=>({state:'unreachable'})},()=>startConversationTurn(reader(`gtmworks-${crypto.randomUUID()}`,false),service,send(crypto.randomUUID(),'k4')));
  assert.equal(refused.state,'refused');
  const went=await startConversationTurn(reader(`gtmworks-${crypto.randomUUID()}`,true),service,send(crypto.randomUUID(),'k5'));
  assert.equal(went.state,'started',JSON.stringify(went));
  assert.deepEqual(service.dropped,[],'no row was let go');
 } finally { await fake.close(); }
});
