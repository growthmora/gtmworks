import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { companyAsked } from './screen-asked.mjs';

// #5781: what All conversations is drawn from is one read, which its page calls and GET /api/screens/conversations answers.
const {GET}=await import('../app/api/screens/conversations/route.ts');
const {conversationsScreen}=await import('../app/c/[slug]/conversations/screen-read.ts');
const {drawnFrom}=await import('../lib/screen-read.ts');
const {routePermissions}=await import('../lib/route-permissions.mjs');

const place=await companyAsked(); const {company,agent,profile,people,rows,down,engine}=place;
after(()=>engine.close());
// The Administrator's two, one of them archived and one of them named by its Agent alone; the Viewer's; one of who left.
const chats=/** @type {Record<string,string>} */({plan:randomUUID(),old:randomUUID(),viewer:randomUUID(),left:randomUUID()});
const chat=(/** @type {string} */ name,/** @type {string} */ who,/** @type {string|null} */ session)=>({id:chats[name],company_id:company,agent_id:agent,agent_name:'Mira',hermes_session_id:session,person_id:people[who],
 created_at:'2026-01-02T10:00:00.000Z',last_message_at:null,pinned_at:null,read_at:null,snoozed_at:null,snoozed_until:null});
rows.conversations.push(chat('plan','owner','s-plan'),chat('old','owner','s-old'),chat('viewer','viewer',null),chat('left','left',null));
engine.settings.sessions.set('s-plan',{profile,messages:[{id:1,role:'user',content:'Plan the spring launch',timestamp:1000}]});
engine.settings.sessions.set('s-old',{profile,messages:[{id:1,role:'user',content:'Last year',timestamp:900}]});
engine.settings.archivedSessions.add(`${profile}:s-old`);

const ask=(/** @type {string|null} */ who,query='?slug=saltmarsh')=>place.ask(GET,who,query);
const listed=(/** @type {any} */ answer)=>answer.body.data.first.items.map((/** @type {any} */ item)=>item.id);

test('the route is in the permission table',()=>assert.deepEqual(routePermissions['app/api/screens/conversations/route.ts'],{GET:'public'}));

test('each Role is answered its own screen: the choice of people is an Administrator\'s, the import a writer\'s',async()=>{
 for(const role of ['owner','manager','contributor','viewer']) {
  const answer=await ask(role); const {kind,person,data}=answer.body;
  assert.deepEqual([answer.status,answer.cache,kind,person,data.company,data.tab],[200,'no-store','screen',people[role],company,'current'],role);
  assert.deepEqual(data.lead,role==='viewer'?null:{id:agent,name:'Mira'},role);
  // The Members by name, then who left; no other Role is told them.
  assert.deepEqual(data.people?.map((/** @type {any} */ one)=>[one.name,one.former===true])??null,role==='owner'?[['Lina Park',false],['Nour Adel',false],['Omid Vale',false],['Sam Reed',false],['Tess Moor',true]]:null,role);
  assert.deepEqual(listed(answer),{owner:[chats.plan],viewer:[chats.viewer]}[role]??[],role);
 }
});

test('the address\'s tab is read as the page reads it',async()=>{
 const archived=await ask('owner','?slug=saltmarsh&tab=archived'), both=await ask('owner','?slug=saltmarsh&tab=both'), other=await ask('owner','?slug=saltmarsh&tab=else');
 assert.deepEqual([archived.body.data.tab,listed(archived)],['archived',[chats.old]]);
 assert.deepEqual([both.body.data.tab,listed(both)],['both',[chats.plan,chats.old]]);
 assert.deepEqual([other.body.data.tab,listed(other)],['current',[chats.plan]]);
 // Written twice, it is a list to the page, which draws Current.
 assert.equal((await ask('owner','?slug=saltmarsh&tab=archived&tab=both')).body.data.tab,'current');
});

test('a signed-out reader is sent to sign in, with the way back to the tab they asked for',async()=>{
 for(const [query,back] of [['','/c/saltmarsh/conversations'],['&tab=both','/c/saltmarsh/conversations?tab=both'],['&tab=else','/c/saltmarsh/conversations']])
  assert.deepEqual(await ask(null,`?slug=saltmarsh${query}`),{status:200,cache:'no-store',body:{kind:'go',to:`/sign-in?next=${encodeURIComponent(back)}`}});
});

test('a removed Member is sent where they are told so',async()=>
 assert.deepEqual((await ask('left')).body,{kind:'go',to:'/no-company?removed=Saltmarsh'}));

test('a person of another Company, and an address of none, is "not found"',async()=>{
 for(const query of ['?slug=saltmarsh','?slug=nowhere','']) assert.deepEqual(await ask('stranger',query),{status:200,cache:'no-store',body:{kind:'missing'}},query);
});

test('a read that failed is 503, and never signed out or "not found"',async t=>{
 t.mock.method(console,'error',()=>{});
 for(const name of ['session_person','companies','members']) {
  down.add(name);
  try { assert.deepEqual(await ask('owner'),{status:503,cache:'no-store',body:{error:'screenUnread'}},name); } finally { down.delete(name); }
 }
 // The list alone unread is the screen's own to say, in the list's place with Try again, as the page draws it.
 down.add('conversations');
 try { const {status,body}=await ask('owner'); assert.deepEqual([status,body.kind,body.data.first],[200,'screen',null]); } finally { down.delete('conversations'); }
});

test('every value of the read is one JSON carries unchanged',async()=>{
 for(const who of ['owner','manager','contributor','viewer','left','stranger',null]) for(const tab of [undefined,'archived','both']) {
  const read=await place.as(who,()=>conversationsScreen({slug:'saltmarsh',tab}));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(read)),read,`${who} ${tab}`);
 }
});

test('one request asks who is signed in, and their own row, once',async()=>{
 await ask('viewer');
 const times=(/** @type {string} */ name)=>place.asked().filter(asked=>asked===name).length;
 // `people` is read for their own row, and again for the names of the list's owners.
 assert.deepEqual([times('session_person'),times('people')],[1,2]);
});

test('the page takes the same read as Next\'s redirect, its "not found", or what to draw',()=>{
 const digest=(/** @type {any} */ read)=>{ try { drawnFrom(read); } catch(error) { return /** @type {any} */(error).digest; } };
 assert.match(digest({kind:'go',to:'/sign-in?next=x'}),/^NEXT_REDIRECT;.*;\/sign-in\?next=x;307;/);
 assert.match(digest({kind:'missing'}),/;404$/);
 const read=/** @type {const} */({kind:'screen',person:'p',data:{}}); assert.equal(drawnFrom(read),read);
});
