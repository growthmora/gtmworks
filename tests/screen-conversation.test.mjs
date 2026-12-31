import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { rpcAnswers, rpcsAsked, withDriver } from './engine-records.mjs';
import { companyAsked } from './screen-asked.mjs';

// #5784: what a Conversation is drawn from is one read, which its page calls and GET /api/screens/conversation answers.
const {GET}=await import('../app/api/screens/conversation/route.ts');
const {landedRead}=await import('../lib/screen-read.ts');
const {conversationScreen}=await import('../app/c/[slug]/conversations/[id]/screen-read.ts');
const {routePermissions}=await import('../lib/route-permissions.mjs');

const place=await companyAsked(); const {company,agent,profile,people,rows,functions,down,engine}=place;
after(()=>engine.close());
// What the database tells a Member of the Agents: who sees one (none for an Agent they do not see), their profiles, faces and keys.
const of=(/** @type {string} */ at,/** @type {string|null} */ person)=>rows.members.some(row=>row.company_id===at&&row.person_id===person);
Object.assign(functions,{
 agent_audience:(/** @type {any} */ {c,agent:one},/** @type {string|null} */ person)=>of(c,person)&&rows.hermes_agents.some(row=>row.id===one&&row.company_id===c)?[{others:true,everyone:true}]:[],
 company_engine_target:(/** @type {any} */ {c},/** @type {string|null} */ person)=>of(c,person)?[{profile,profiles:[profile]}]:[],
 agent_face_states:()=>[],ready_role_looks:()=>[],company_key_profiles:()=>[{profile,kind:'space',agent:null,name:null}],
});
/** Each one's own Conversation, by Role; the Contributor's with no message yet, the Administrator's archived. */
const chats=/** @type {Record<string,string>} */(Object.fromEntries(['owner','manager','contributor','viewer'].map(who=>[who,randomUUID()])));
const chat=(/** @type {string} */ id,/** @type {string} */ who,/** @type {string|null} */ session)=>({id,company_id:company,agent_id:agent,agent_name:'Mira',hermes_session_id:session,person_id:people[who],lead_opening:false,
 created_at:'2026-01-02T10:00:00.000Z',last_message_at:null,pinned_at:null,read_at:null,snoozed_at:null,snoozed_until:null});
for(const [who,id] of Object.entries(chats)) {
 rows.conversations.push(chat(id,who,who==='contributor'?null:`s-${who}`));
 if(who!=='contributor') engine.settings.sessions.set(`s-${who}`,{profile,messages:[{id:1,role:'user',content:`Plan of the ${who}`,timestamp:1000}]});
}
engine.settings.archivedSessions.add(`${profile}:s-owner`);
rows.company_log.push({id:'l1',company_id:company,created_at:'2026-01-02T10:00:00.000Z',actor_kind:'person',actor_id:people.owner,actor_name:'Nour Adel',subject:'Mira',card_id:null,person_id:null,agent_id:agent,action:'agent_attached',details:null,body:null,source:'company_audit',source_id:1,via:null});

const at=(/** @type {string} */ id,rest='')=>`?slug=saltmarsh&id=${id}${rest}`;
const ask=(/** @type {string|null} */ who,/** @type {string} */ query)=>place.ask(GET,who,query);
const missing={status:200,cache:'no-store',body:{kind:'missing'}};

test('the route is in the permission table',()=>assert.deepEqual(routePermissions['app/api/screens/conversation/route.ts'],{GET:'public'}));

test('each Role is answered its own Conversation, with what it may do in it',async()=>{
 const may=/** @type {Record<string,unknown[]>} */({owner:[true,true,true,'now'],manager:[true,true,false,'now'],contributor:[true,true,false,null],viewer:[true,false,false,null]});
 for(const [role,id] of Object.entries(chats)) {
  const answer=await ask(role,at(id)); const {kind,person,data}=answer.body;
  assert.deepEqual([answer.status,answer.cache,kind,person,data.company,data.frame.conversation.id,data.agent.id,data.agent.main],[200,'no-store','screen',people[role],company,id,agent,true],role);
  assert.deepEqual([data.mine,data.writer,data.owner,data.chooses],may[role],role);
  // The Engine's own title and archived mark; one with no message yet goes by its Agent's name.
  assert.deepEqual([data.title,data.archived],role==='contributor'?['Mira',false]:[`Plan of the ${role}`,role==='owner'],role);
  // The details are here in the answer, and the messages are the browser's own read.
  assert.deepEqual([data.details.of.agent,data.details.of.name,data.details.of.role,data.details.of.own,data.details.log.entries.length,data.messages],[agent,'Mira',role,true,1,null],role);
 }
});

test('an Administrator reads another person\'s; every other Role is told "not found"',async()=>{
 const {body:{data}}=await ask('owner',at(chats.viewer));
 assert.deepEqual([data.mine,data.acts,data.writer,data.owner,data.chooses,data.details.of.own],[false,true,true,true,null,false]);
 for(const role of ['manager','contributor','viewer']) assert.deepEqual(await ask(role,at(chats.owner)),missing,role);
});

test('the address\'s own values are read as the page reads them',async()=>{
 const {body:{data}}=await ask('owner',at(chats.owner,'&tab=files&first=team&invites=2'));
 assert.deepEqual([data.tab,data.details.tab,data.first,data.invites],['files','files','team',2]);
 const plain=(await ask('owner',at(chats.owner,'&tab=nothing&first=else&invites=x'))).body.data;
 assert.deepEqual([plain.tab,plain.first,plain.invites],['activity',null,0]);
});

test('a signed-out reader is sent to sign in, with the way back',async()=>
 assert.deepEqual(await ask(null,at(chats.owner)),{status:200,cache:'no-store',body:{kind:'go',to:`/sign-in?next=${encodeURIComponent(`/c/saltmarsh/conversations/${chats.owner}`)}`}}));

test('a removed Member is sent where they are told so',async()=>
 assert.deepEqual((await ask('left',at(chats.owner))).body,{kind:'go',to:'/no-company?removed=Saltmarsh'}));

test('a person of another Company, one that is not there, and one of another Company are "not found"',async()=>{
 assert.deepEqual(await ask('stranger',at(chats.owner)),missing);
 for(const query of [at(randomUUID()),at('no-id'),'?slug=saltmarsh',`?slug=nowhere&id=${chats.owner}`,'']) assert.deepEqual(await ask('owner',query),missing,query);
 // A Conversation the person may read in their other Company is not at this Company's address.
 const other=randomUUID(), moved={...chat(other,'owner','s-other'),company_id:rows.companies[1].id};
 rows.conversations.push(moved); rows.members.push({...rows.members[0],company_id:moved.company_id});
 try { assert.deepEqual(await ask('owner',at(other)),missing); } finally { rows.conversations.pop(); rows.members.pop(); }
});

test('a read that failed is 503, and never signed out or "not found"',async t=>{
 t.mock.method(console,'error',()=>{});
 for(const [who,query,names] of /** @type {const} */([['owner',at(chats.owner),['session_person','companies','members','conversations','hermes_agents']],['owner',at(chats.viewer),['is_company_owner']],['left',at(chats.owner),['removed_company']]])) for(const name of names) {
  down.add(name);
  try { assert.deepEqual(await ask(who,query),{status:503,cache:'no-store',body:{error:'screenUnread'}},name); } finally { down.delete(name); }
 }
 // The Agent's log alone unread is told as that in its details, never as an empty log, and the Conversation is answered (#5845).
 down.add('company_log');
 try { const {status,body:{data}}=await ask('owner',at(chats.owner)); assert.deepEqual([status,data.frame.conversation.agent_name,data.details.unread,data.details.log],[200,'Mira',true,{entries:[],count:0}]); } finally { down.delete('company_log'); }
});

test('an Agent that left the Company leaves its Conversation, with no details',async()=>{
 const id=randomUUID(); rows.conversations.push({...chat(id,'owner','s-owner'),agent_id:null});
 try { const {data}=(await ask('owner',at(id))).body; assert.deepEqual([data.agent,data.details,data.frame.conversation.agent_name],[null,null,'Mira']); } finally { rows.conversations.pop(); }
});

test('an Administrator\'s empty Conversation with the main Agent is opened by it once the Company has a model',async()=>{
 const id=randomUUID(); const written=rows.conversations.splice(0); rows.conversations.push(chat(id,'owner',null));
 rpcAnswers.set('open_lead_conversation',()=>id);
 const opened=()=>rpcsAsked.filter(({name})=>name==='open_lead_conversation').length, before=opened();
 const having=(/** @type {boolean} */ set)=>withDriver({keys:'providers.keys',signIns:'providers.signIns'},{keys:async()=>({state:'found',keys:[{provider:'openrouter',set}]}),signIns:async()=>({state:'found',signIns:{}})},()=>ask('owner',at(id)));
 try {
  // No model: nothing is opened, and the box asks the browser to say so.
  assert.equal((await having(false)).body.data.asksModel,true); assert.equal(opened(),before);
  assert.equal((await having(true)).body.data.asksModel,false); assert.equal(opened(),before+1);
 } finally { rows.conversations.splice(0); rows.conversations.push(...written); rpcAnswers.delete('open_lead_conversation'); }
});

test('every value of the read is one JSON carries unchanged',async()=>{
 for(const [who,id] of [...Object.entries(chats),['owner',chats.viewer],['left',chats.owner],['stranger',chats.owner],[null,chats.owner]]) for(const asked of [{},{tab:'activity',first:'team',invites:'2'}]) for(const withMessages of [false,true]) {
  const landed=await place.as(who,()=>conversationScreen({slug:'saltmarsh',id:/** @type {string} */(id),asked},{withMessages}).then(landedRead));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(landed)),landed,`${who} ${withMessages}`);
 }
});
