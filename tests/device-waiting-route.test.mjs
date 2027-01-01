import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { companyAsked } from './screen-asked.mjs';
import { routePermissions } from '../lib/route-permissions.mjs';
import { waitingPath, waitingSaid } from '../desktop/src/address.mjs';

// #5797: what waits on a person in each of their Companies, as the Desktop program asks it: the Inbox's own list. The Inbox's
// count is the rows its read gives and the Tasks of every board its browser reads (app/approvals-count-pill.tsx).
const {GET:waiting}=await import('../app/api/device/v1/waiting/route.ts');
const {GET:inbox}=await import('../app/api/screens/inbox/route.ts');
const {GET:every}=await import('../app/api/board/every/route.ts');

const place=await companyAsked(); const {company,agent,profile,people,rows,down,functions,engine}=place;
after(()=>place.engine.close());
rows.waiting_items=[]; rows.kanban_cards=[];
const second=randomUUID(), at='2026-01-02T10:00:00.000Z', chat=randomUUID();
rows.companies.push({id:second,slug:'second',name:'Second Company',work_mode:null,logo:null});
rows.members.push({company_id:second,person_id:people.viewer,role:'owner',removed_at:null,people:{id:people.viewer,name:'Omid Vale',photo:null}});

const row=(/** @type {string} */ kind,/** @type {number} */ id,given={})=>({kind,id,title:`Item ${id}`,body:'never told',asked_by:'Mira',card_id:null,conversation_id:null,created_at:at,...given});
// `approval` is of a feature that is off: no part of the Inbox, so none of the answer.
/** @type {Record<string,object[]>} */
const given={[`${company} ${people.owner}`]:[row('agent_key',1,{title:'Nila',asked_by:''}),row('agent_question',7,{conversation_id:chat}),row('note',9,{conversation_id:chat}),row('approval',2)],
 [`${company} ${people.contributor}`]:[row('agent_question',8)],[`${second} ${people.viewer}`]:[row('agent_question',5)]};
functions.waiting_list=({c},who)=>given[`${c} ${who}`]??[];
functions.agent_questions_waiting=()=>[]; functions.agent_questions_done=()=>[];
functions.company_engine_target=()=>[{profile,profiles:[profile]}];

const {kanban}=engine.settings;
const asks=kanban.task({title:'Which day?',status:'blocked',assignee:profile}).id;
const stopped=kanban.task({title:'October report',status:'blocked',assignee:profile,consecutive_failures:2}).id;
kanban.task({title:'Under way',status:'running',assignee:profile});
kanban.makeBoard({slug:'client',name:'A client'});
const review=kanban.on('client')?.task({title:'An article',status:'review',assignee:profile}).id;

/** What the Inbox counts for a person in a Company. @param {string} who */
const counted=async who=>{
 const {body:{data}}=await place.ask(inbox,who,'?slug=saltmarsh'), {body:{cards}}=await place.ask(every,who,`?company=${company}`);
 return data.waiting.items.length+cards.filter((/** @type {any} */ card)=>card.waits?.mine).length;
};
const ask=(/** @type {string|null} */ who)=>place.ask(waiting,who,'');

test('the route is a signed-in person\'s, at the address the program asks',()=>{
 assert.deepEqual(routePermissions[`app${waitingPath}/route.ts`],{GET:'signedIn'});
});

test('each Role is answered the count its Inbox shows, and the program reads the answer',async()=>{
 const counts=/** @type {Record<string,number>} */({});
 for(const who of ['owner','manager','contributor','viewer']) {
  const {status,cache,body}=await ask(who), here=body.companies.find((/** @type {any} */ one)=>one.company==='saltmarsh');
  assert.deepEqual([status,cache,body.person],[200,'no-store',people[who]],who);
  assert.equal(here.count,await counted(who),who);
  assert.equal(here.things.length,here.count,who);
  assert.deepEqual(waitingSaid(JSON.stringify(body)),body,`${who}: the program reads it`);
  counts[who]=here.count;
 }
 // The question and the review wait on everyone who writes, the stopped Task on the Administrators and Managers.
 assert.deepEqual(counts,{owner:6,manager:3,contributor:3,viewer:0});
});

test('each thing says who asks, one line of what, since when and where the Inbox opens it, and nothing more',async()=>{
 const {body}=await ask('owner'), things=new Map(body.companies[0].things.map((/** @type {any} */ thing)=>[thing.key,thing]));
 assert.deepEqual(things.get('agent_key:1'),{key:'agent_key:1',who:'Nila',what:'No AI subscription or model key to run on',since:at,address:'/c/saltmarsh/settings?section=models#md-providers'});
 assert.deepEqual(things.get('agent_question:7'),{key:'agent_question:7',who:'Mira',what:'Item 7',since:at,address:'/c/saltmarsh/approvals'});
 assert.equal(things.get('note:9').address,`/c/saltmarsh/conversations/${chat}`);
 assert.equal(things.get(`task:default:${asks}`).address,`/c/saltmarsh/approvals?card=${asks}&board=default`);
 const task=things.get(`task:client:${review}`);
 assert.deepEqual([task.who,task.what,task.address],['Mira','An article',`/c/saltmarsh/approvals?card=${review}&board=client`]);
 assert.ok(Date.parse(task.since)>0);
 assert.ok(things.has(`task:default:${stopped}`));
 assert.doesNotMatch(JSON.stringify(body),new RegExp(`never told|${agent}|${profile}`));
});

test('a person is answered their own Companies alone, and one who is in none, or signed out, nothing',async()=>{
 const of=async(/** @type {string} */ who)=>(await ask(who)).body.companies.map((/** @type {any} */ one)=>[one.company,one.count]);
 assert.deepEqual(await of('viewer'),[['saltmarsh',0],['second',1]]);
 assert.deepEqual((await of('owner')).map((/** @type {any} */ [slug])=>slug),['saltmarsh']);
 assert.deepEqual((await of('stranger')).map((/** @type {any} */ [slug])=>slug),['elsewhere']);
 for(const who of ['left','guest']) assert.deepEqual(await of(who),[],who);
 assert.deepEqual(await ask(null),{status:401,cache:'no-store',body:{error:'signedOut'}});
});

test('what could not be read is never told as nothing',async t=>{
 t.mock.method(console,'error',()=>{});
 down.add('companies'); try { assert.deepEqual(await ask('owner'),{status:503,cache:'no-store',body:{error:'waitingUnread'}}); } finally { down.delete('companies'); }
 // One list of two: what was read is told, with no count.
 down.add('waiting_list'); try { const [here]=(await ask('owner')).body.companies; assert.deepEqual([here.count,here.unread,here.things.length],[null,['rows'],3]); } finally { down.delete('waiting_list'); }
 down.add('members'); try { const [here]=(await ask('owner')).body.companies; assert.deepEqual([here.count,here.unread,here.things.length],[null,['tasks'],3]); } finally { down.delete('members'); }
});
