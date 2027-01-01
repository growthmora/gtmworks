import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { companyAsked, provesScreen } from './screen-asked.mjs';

// #5790: Numbers and the Activity log are each drawn from one read, whose page draws its head first and the rest as it
// arrives, and which GET /api/screens/numbers and GET /api/screens/log answer whole.
const {GET:numbers}=await import('../app/api/screens/numbers/route.ts');
const {GET:log}=await import('../app/api/screens/log/route.ts');
const {numbersScreen}=await import('../app/c/[slug]/numbers/screen-read.ts');
const {logScreen}=await import('../app/c/[slug]/log/screen-read.ts');
const {wholeRead}=await import('../lib/screen-read.ts');
const {linesType}=await import('../lib/page-read.mjs');
const {NextRequest}=await import('next/server.js');
const {numbersTiles}=await import('../lib/numbers-tiles.mjs');
const {createRoutine}=await import('../lib/engine/routines.mjs');

const place=await companyAsked(); const {company,agent,people,rows,down,engine}=place;
after(()=>engine.close());
const {agent:reach,at}=place.ownAgent('Reach');
const {routine}=/** @type {any} */(await createRoutine(at,{name:'Leads',prompt:'Check the leads',schedule:'0 9 * * *'}));
const hidden=randomUUID(), today=new Date(), ago=(/** @type {number} */ minutes)=>new Date(today.getTime()-minutes*60_000).toISOString();
const row=(/** @type {number} */ id,/** @type {object} */ said)=>({id,company_id:company,created_at:ago(id),actor_kind:'person',actor_id:people.owner,actor_name:null,subject:'company',card_id:null,person_id:null,agent_id:null,action:'other',details:{},body:null,source:'company_audit',source_id:id,via:null,...said});
const byAgent={actor_kind:'agent',actor_id:agent,subject:'agent',agent_id:agent};
rows.company_log.push(
 row(1,{...byAgent,action:'agent_skill_improved',details:{skill:'weekly-report'}}),
 row(2,{action:'company_knowledge_changed'}),row(3,{action:'company_knowledge_changed'}),
 // The Agent this link gives is hidden from every reader here.
 row(4,{subject:'member',action:'invite_link_made',details:{label:'Spring hires',role:'viewer',agents:[agent,hidden]}}),
 row(5,{subject:'agent',agent_id:reach,action:'routine_paused',details:{routine_id:routine.id,routine:'Leads'}}),
 row(6,{subject:'agent',agent_id:reach,action:'routine_paused',details:{routine_id:'abcdef123456',routine:'Gone'}}),
 row(7,{actor_id:people.left,subject:'member',action:'invite_link_cancelled',details:{label:'Old link',role:'viewer'}}),
);
rows.company_knowledge_edits=[{company_id:company,audit_id:2,old_text:'We ship on Sunday',new_text:'We ship on Monday'}]; rows.numbers_layouts=[];

const asked={};
provesScreen(place,{screen:'numbers',GET:numbers,query:'&period=30',back:'/c/saltmarsh/numbers?period=30',reads:[async()=>wholeRead(await numbersScreen({slug:'saltmarsh'}))]});
provesScreen(place,{screen:'log',GET:log,query:'&who=s&period=7&tz=UTC',back:'/c/saltmarsh/log?who=s&period=7&tz=UTC',unread:['company_log'],
 reads:[asked,{who:`p:${people.owner}`,from:'2026-01-02',to:'2026-01-03',tz:'UTC'}].map(asked=>async()=>wholeRead(await logScreen({slug:'saltmarsh',asked})))});

const data=async(/** @type {any} */ route,/** @type {string} */ who,query='')=>(await place.ask(route,who,`?slug=saltmarsh${query}`)).body.data;
const ids=(/** @type {{id:number}[]} */ entries)=>entries.map(entry=>entry.id);

test('Numbers gives the Agents\' own acts of the week to every Role, and the layout of the figures to those who see money',async()=>{
 for(const role of ['owner','manager','contributor','viewer']) {
  const drawn=await data(numbers,role);
  assert.deepEqual([drawn.company,drawn.period,drawn.role,ids(drawn.week.logged),drawn.week.unlisted,drawn.week.unread],[company,'7',role,[1],0,false]);
  assert.deepEqual(drawn.week.logged[0].who,{kind:'agent',id:agent,name:'Mira',face:agent});
  assert.deepEqual(drawn.layout,['owner','manager'].includes(role)?{order:[...numbersTiles],hidden:[],revision:0}:null,role);
 }
 assert.equal((await data(numbers,'owner','&period=30')).period,'30');
 assert.equal((await data(numbers,'owner','&period=30&period=7')).period,'7','written twice, it is no value, as the page takes it');
});

test('a part Numbers could not read is said unread, in its place',async()=>{
 down.add('company_log'); try { assert.equal((await data(numbers,'owner')).week.unread,true); } finally { down.delete('company_log'); }
 down.add('numbers_layouts'); try { assert.equal((await data(numbers,'owner')).layout.revision,-1); } finally { down.delete('numbers_layouts'); }
 assert.deepEqual((await data(numbers,'owner')).waiting,{items:[],unread:true},'the fake database has no waiting_list');
});

test('the log gives each row as its line says it, and whom it is filtered by',async()=>{
 const drawn=await data(log,'viewer');
 assert.deepEqual([ids(drawn.entries),drawn.count,drawn.total,drawn.next,drawn.below,drawn.filter],[[1,2,3,4,5,6,7],7,7,null,false,{who:'all',kind:'all',period:'all'}]);
 assert.deepEqual(drawn.people.map((/** @type {any} */ one)=>one.name).sort(),['Lina Park','Nour Adel','Omid Vale','Sam Reed']);
 assert.deepEqual([drawn.former,drawn.agents],[[{id:people.left,name:'Tess Moor'}],[{id:agent,name:'Mira'},{id:reach,name:'Reach'}]]);
 // A row holds more than its line says: what the line leaves out is not in the answer.
 assert.equal(JSON.stringify(drawn).includes(hidden),false,'an Agent hidden from the reader');
 // A Routine the Engine no longer holds keeps its words and loses its link.
 assert.deepEqual(drawn.entries.slice(4,6).map((/** @type {any} */ entry)=>entry.link?.id??null),[routine.id,null]);
});

test('a knowledge edit\'s text is for those who may read the Company knowledge',async()=>{
 const texts=async(/** @type {string} */ who)=>(await data(log,who)).entries.slice(1,3).map((/** @type {any} */ entry)=>entry.knowledge??null);
 for(const role of ['owner','manager','contributor']) assert.deepEqual(await texts(role),[{old:'We ship on Sunday',new:'We ship on Monday'},'older'],role);
 assert.deepEqual(await texts('viewer'),[null,null]);
 down.add('company_knowledge_edits'); try { assert.deepEqual(await texts('owner'),[null,null]); } finally { down.delete('company_knowledge_edits'); }
});

test('the log\'s filters and its older page are read from the address as the page reads them',async()=>{
 const filtered=async(/** @type {string} */ query)=>{ const {entries,filter,below}=await data(log,'owner',query); return [ids(entries),filter,below]; };
 assert.deepEqual(await filtered(`&who=p:${people.left}`),[[7],{who:`p:${people.left}`,kind:'all',period:'all'},false]);
 assert.deepEqual(await filtered('&from=2026-01-03&to=2026-01-02&tz=UTC'),[[],{who:'all',kind:'all',period:'range',from:'2026-01-02',to:'2026-01-03',zone:'UTC'},false]);
 assert.deepEqual((await filtered('&period=7&tz=UTC'))[1],{who:'all',kind:'all',period:'7',zone:'UTC'});
 assert.deepEqual(await filtered(`&before=${encodeURIComponent(`${ago(5)}~5`)}`),[[6,7],{who:'all',kind:'all',period:'all'},true]);
 assert.deepEqual((await filtered('&who=s&who=s'))[1],{who:'all',kind:'all',period:'all'},'written twice, it is no value');
});

test('the page is given its head before the rest is read',async()=>{
 for(const read of [()=>numbersScreen({slug:'saltmarsh'}),()=>logScreen({slug:'saltmarsh',asked})]) {
  const given=/** @type {any} */(await place.as('owner',read));
  assert.equal(given.data.role,'owner'); assert.ok(given.rest instanceof Promise); await given.rest;
 }
});

test('the Device app is answered the head on a line of its own, and the rest, or that it could not be read, on the next',async t=>{
 t.mock.method(console,'error',()=>{});
 const lines=async(/** @type {any} */ route)=>place.as('owner',async()=>{
  const answer=await route(new NextRequest('http://app.test/api/screens/asked?slug=saltmarsh',{headers:{accept:linesType}}));
  assert.deepEqual([answer.status,answer.headers.get('content-type'),answer.headers.get('cache-control'),answer.headers.get('x-accel-buffering')],[200,linesType,'no-store','no']);
  return (await answer.text()).trimEnd().split('\n').map((/** @type {string} */ line)=>JSON.parse(line));
 });
 for(const [route,screen] of /** @type {const} */([[numbers,'numbers'],[log,'log']])) {
  const [head,rest,...more]=await lines(route);
  assert.deepEqual([head.kind,head.person,Object.keys(rest),more],['screen',people.owner,['part','value'],[]],screen);
  assert.deepEqual([head.coming,rest.part],[['rest'],'rest']);
  assert.deepEqual(Object.keys({...head.data,...rest.value}).filter(name=>name!=='rest').sort(),Object.keys(await data(route,'owner')).sort(),`${screen}: the two lines are the whole answer`);
 }
 down.add('company_log');
 try { const [head,rest]=await lines(log); assert.deepEqual([head.kind,rest],['screen',{part:'rest'}]); } finally { down.delete('company_log'); }
});
