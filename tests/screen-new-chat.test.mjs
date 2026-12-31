import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { rpcAnswers, withDriver } from './engine-records.mjs';
import { companyAsked } from './screen-asked.mjs';

// #5784: what a new chat is drawn from is one read, which its page calls and GET /api/screens/new-chat answers.
const {GET}=await import('../app/api/screens/new-chat/route.ts');
const {landedRead}=await import('../lib/screen-read.ts');
const {newChatScreen}=await import('../app/c/[slug]/chat/[[...agent]]/screen-read.ts');
const {routePermissions}=await import('../lib/route-permissions.mjs');

const place=await companyAsked(); const {company,agent,profile,people,rows,down,functions,engine}=place;
after(()=>engine.close());
// What the database tells a Member of the Agents: who sees one (none for an Agent they do not see), their profiles, faces and keys.
const of=(/** @type {string} */ at,/** @type {string|null} */ person)=>rows.members.some(row=>row.company_id===at&&row.person_id===person);
Object.assign(functions,{
 agent_audience:(/** @type {any} */ {c,agent:one},/** @type {string|null} */ person)=>of(c,person)&&rows.hermes_agents.some(row=>row.id===one&&row.company_id===c)?[{others:true,everyone:true}]:[],
 company_engine_target:(/** @type {any} */ {c},/** @type {string|null} */ person)=>of(c,person)?[{profile,profiles:[profile]}]:[],
 agent_face_states:()=>[],ready_role_looks:()=>[],company_key_profiles:()=>[{profile,kind:'space',agent:null,name:null}],
});
// A second Agent the main one made at the Administrator's request, and the Manager's Conversation with the main one.
const writer=randomUUID();
rows.hermes_agents.push({id:writer,company_id:company,connection_id:randomUUID(),name:'Basil',is_default:false,requested_by:people.owner,requester_opened_at:null,created_at:'2026-01-03T09:00:00.000Z',requester:{name:'Nour Adel'}});
const spoken=(/** @type {string} */ who,/** @type {string} */ of)=>({id:randomUUID(),company_id:company,agent_id:of,agent_name:'x',hermes_session_id:'s-1',person_id:people[who],lead_opening:false,created_at:'2026-01-02T10:00:00.000Z'});
rows.conversations.push(spoken('manager',writer));

const ask=(/** @type {string|null} */ who,query='')=>place.ask(GET,who,`?slug=saltmarsh${query}`);
const missing={status:200,cache:'no-store',body:{kind:'missing'}};

test('the route is in the permission table',()=>assert.deepEqual(routePermissions['app/api/screens/new-chat/route.ts'],{GET:'public'}));

test('each Role is answered the main Agent\'s new chat, and only an Administrator the roles to add',async()=>{
 for(const role of ['owner','manager','contributor','viewer']) {
  const answer=await ask(role); const {kind,person,data}=answer.body;
  assert.deepEqual([answer.status,answer.cache,kind,person,data.company,data.agent.id,data.lead],[200,'no-store','screen',people[role],company,agent,agent],role);
  assert.deepEqual([data.writer,data.owner,Array.isArray(data.roles)],[role!=='viewer',role==='owner',role==='owner'],role);
  // Whom to ask for an Agent is told to everyone but an Administrator.
  assert.deepEqual(data.empty,role==='owner'?{state:'main',reader:'owner',owners:[]}:{state:'main',reader:'member',owners:['Nour Adel']},role);
  assert.deepEqual([data.details.of.agent,data.details.of.name,data.details.of.role,data.gallery,data.newAgent],[agent,'Mira',role,null,false],role);
 }
});

test('an Agent of the address is the one opened: new to who never wrote to it, with the picker for who did',async()=>{
 const {body:{data:fresh}}=await ask('owner',`&agent=${writer}`);
 assert.deepEqual([fresh.agent.name,fresh.isNew,fresh.empty.state,fresh.agent.made,fresh.agents],['Basil',true,'new',{at:'2026-01-03T09:00:00.000Z',by:'Nour Adel',mine:true},[]]);
 const {body:{data:known}}=await ask('manager',`&agent=${writer}`);
 assert.deepEqual([known.isNew,known.empty.state,known.agents.map((/** @type {any} */ one)=>[one.agent.name,one.empty.state])],[false,'known',[['Mira','main'],['Basil','known']]]);
});

test('the gallery and the hint for a new Agent are an Administrator\'s alone',async()=>{
 const {body:{data}}=await ask('owner','&new=ready&back=chat&q=ads&cat=ads');
 assert.deepEqual([data.newAgent,data.back,data.gallery.company,data.gallery.query,data.gallery.category,data.gallery.roles.length>0],[true,true,'Saltmarsh','ads','ads',true]);
 assert.deepEqual([(await ask('owner','&new=agent')).body.data.newAgent,(await ask('owner','&new=agent')).body.data.gallery],[true,null]);
 for(const role of ['manager','contributor','viewer']) { const other=(await ask(role,'&new=ready')).body.data; assert.deepEqual([other.newAgent,other.gallery,other.roles],[false,null,null],role); }
});

test('the address\'s own values are read as the page reads them',async()=>{
 const {body:{data}}=await ask('owner',`&agent=${writer}&project=p-1&tab=files&first=team&invites=2`);
 assert.deepEqual([data.project,data.tab,data.first,data.invites],['p-1','files','team',2]);
 // A project is an Agent's own, and its id the Engine's.
 assert.equal((await ask('owner','&project=p-1')).body.data.project,null);
 assert.equal((await ask('owner',`&agent=${writer}&project=${encodeURIComponent('../x')}`)).body.data.project,null);
});

test('a signed-out reader is sent to sign in, with the way back to the Agent they asked for',async()=>{
 for(const [query,back] of [['','/c/saltmarsh/chat'],[`&agent=${writer}`,`/c/saltmarsh/chat/${writer}`]])
  assert.deepEqual(await ask(null,query),{status:200,cache:'no-store',body:{kind:'go',to:`/sign-in?next=${encodeURIComponent(back)}`}});
});

test('a removed Member is sent where they are told so',async()=>
 assert.deepEqual((await ask('left')).body,{kind:'go',to:'/no-company?removed=Saltmarsh'}));

test('an Administrator of a new Company with a model is sent to the Conversation its main Agent opened',async()=>{
 const id=randomUUID(), written=rows.conversations.splice(0); rpcAnswers.set('open_lead_conversation',()=>id);
 const having=(/** @type {boolean} */ set,query='')=>withDriver({keys:'providers.keys',signIns:'providers.signIns'},{keys:async()=>({state:'found',keys:[{provider:'openrouter',set}]}),signIns:async()=>({state:'found',signIns:{}})},()=>ask('owner',query));
 try {
  assert.deepEqual((await having(true)).body,{kind:'go',to:`/c/saltmarsh/conversations/${id}`});
  assert.deepEqual((await having(true,'&first=team&invites=2')).body,{kind:'go',to:`/c/saltmarsh/conversations/${id}?first=team&invites=2`});
  for(const answer of [await having(false),await having(true,'&new=agent'),await having(true,'&say=learn')]) assert.equal(answer.body.kind,'screen');
 } finally { rows.conversations.push(...written); rpcAnswers.delete('open_lead_conversation'); }
});

test('a person of another Company, an address of none, and an Agent that is not there are "not found"',async()=>{
 assert.deepEqual(await ask('stranger'),missing);
 for(const query of [`&agent=${randomUUID()}`,'&agent=no-id',`&agent=${writer}&agent=${agent}`]) assert.deepEqual(await ask('owner',query),missing,query);
 for(const query of ['?slug=nowhere','']) assert.deepEqual(await place.ask(GET,'owner',query),missing,query);
 // Removed between the list of Agents and the read of whom it works with (#5232).
 const audience=functions.agent_audience; functions.agent_audience=()=>[];
 try { assert.deepEqual(await ask('viewer',`&agent=${writer}`),missing); } finally { functions.agent_audience=audience; }
});

test('a read that failed is 503, and never signed out or "not found"',async t=>{
 t.mock.method(console,'error',()=>{});
 for(const [who,query,names] of /** @type {const} */([['owner','',['session_person','companies','members','hermes_agents','conversations']],['viewer',`&agent=${writer}`,['agent_audience']],['left','',['removed_company']]])) for(const name of names) {
  down.add(name);
  try { assert.deepEqual(await ask(who,query),{status:503,cache:'no-store',body:{error:'screenUnread'}},name); } finally { down.delete(name); }
 }
});

test('a Company with no Agent is a new chat with nobody in it',async()=>{
 const held=rows.hermes_agents.splice(0);
 try { const {data}=(await ask('owner')).body; assert.deepEqual([data.agent,data.lead,data.details,data.empty],[null,null,null,{state:'known',example:null}]); } finally { rows.hermes_agents.push(...held); }
});

test('every value of the read is one JSON carries unchanged',async()=>{
 for(const who of ['owner','manager','contributor','viewer','left','stranger',null]) for(const parts of [undefined,[writer]]) for(const asked of [{},{new:'ready',q:'ads',role:'x',back:'chat'},{project:'p-1',tab:'activity',first:'alone',invites:'1'}]) {
  const landed=await place.as(who,()=>newChatScreen({slug:'saltmarsh',agent:parts,asked}).then(landedRead));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(landed)),landed,`${who} ${JSON.stringify(asked)}`);
 }
});
