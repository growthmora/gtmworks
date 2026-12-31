import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { companyAsked, provesScreen } from './screen-asked.mjs';

// #5790: the Inbox and Home are each drawn from one read, and an address of a Company that moved is answered by one; the
// page (app/c/[slug]/[[...section]]/page.tsx) calls them, and GET /api/screens/inbox, home and section answer them.
const {GET:inbox}=await import('../app/api/screens/inbox/route.ts');
const {GET:home}=await import('../app/api/screens/home/route.ts');
const {GET:section}=await import('../app/api/screens/section/route.ts');
const {inboxScreen}=await import('../app/c/[slug]/[[...section]]/inbox-read.ts');
const {homeScreen}=await import('../app/c/[slug]/[[...section]]/home-read.ts');
const {sectionScreen}=await import('../app/c/[slug]/[[...section]]/section-read.ts');

const place=await companyAsked(); const {company,agent,people,rows,down,functions}=place;
after(()=>place.engine.close());
/** Runs `work` with the Plan board's Add-on made and on for the Company. @template T @param {()=>Promise<T>} work */
const withPlan=async work=>{
 Object.assign(process.env,{PLAN_BOARD_ADDRESS:'http://127.0.0.1:9',PLAN_BOARD_KEY:'a'.repeat(64)}); functions.addons_on=()=>['plan-board'];
 try { return await work(); } finally { delete process.env.PLAN_BOARD_ADDRESS; delete process.env.PLAN_BOARD_KEY; delete functions.addons_on; }
};

const at='2026-01-02T10:00:00.000Z';
const row=(/** @type {string} */ kind,/** @type {number} */ id)=>({kind,id,title:`Item ${id}`,body:'',asked_by:'Mira',card_id:null,conversation_id:null,created_at:at});
const question={id:7,version:1,agent:{id:agent,name:'Mira'},question:'Which day?',facts:[],answers:['Sunday','Monday'],pick:'Sunday',reason:'Fewer mails',asked_at:at,state:'open'};
// The Administrator has a key to give and a question left for them; every other Member has nothing.
functions.waiting_list=(_,who)=>who===people.owner?[row('agent_key',1),row('agent_question',7),row('approval',2)]:[];
functions.agent_questions_waiting=(_,who)=>who===people.owner?[{card:question}]:[];
functions.agent_questions_done=()=>[];
rows.waiting_items.push({...row('agent_key',3),company_id:company,person_id:people.owner,resolved_at:at,agent_rule_id:null,channel_message_id:null,note_id:null});

const asked={};
provesScreen(place,{screen:'inbox',GET:inbox,query:'&card=t_1a2b3c4d&view=done',back:'/c/saltmarsh/approvals?card=t_1a2b3c4d',
 reads:[()=>inboxScreen({slug:'saltmarsh',asked}),()=>inboxScreen({slug:'saltmarsh',view:'done',asked})]});
provesScreen(place,{screen:'home',GET:home,query:'',back:'/c/saltmarsh/home',reads:[()=>homeScreen({slug:'saltmarsh',asked})]});
provesScreen(place,{screen:'section',GET:section,query:'&path=skills&section=x&app=meta&message=saved',back:'/c/saltmarsh/skills?section=x&app=meta',
 reads:['skills','chats','work','gone'].map(path=>()=>sectionScreen({slug:'saltmarsh',section:path,asked}))});

const data=async(/** @type {any} */ route,/** @type {string} */ who,query='')=>(await place.ask(route,who,`?slug=saltmarsh${query}`)).body.data;

test('the Inbox gives the reader their own rows and questions, and Done its count, with its items in its own view alone',async()=>{
 const owner=await data(inbox,'owner'), viewer=await data(inbox,'viewer');
 assert.deepEqual(owner,{company,writer:true,plan:false,view:null,waiting:{items:[row('agent_key',1),row('agent_question',7)],questions:[question],unread:false},done:{count:1,more:false,unread:false,items:[]}});
 assert.deepEqual(viewer,{company,writer:false,plan:false,view:null,waiting:{items:[],questions:[],unread:false},done:{count:0,more:false,unread:false,items:[]}});
 const done=await data(inbox,'owner','&view=done');
 assert.deepEqual([done.view,done.done.items],['done',[{...row('agent_key',3),resolved_at:at}]]);
});

test('Mentions and Board updates are views only where the Company has the Plan board',async()=>{
 const views=async()=>Promise.all(['','&view=mentions','&view=updates','&view=else','&view=mentions&view=done'].map(async query=>(await data(inbox,'owner',query)).view));
 assert.deepEqual(await views(),[null,null,null,null,null]);
 await withPlan(async()=>{ assert.deepEqual(await views(),[null,'mentions','updates',null,null]); assert.equal((await data(inbox,'owner')).plan,true); });
});

test('a list the Inbox or Home could not read is said unread, in its place',async()=>{
 for(const name of ['waiting_list','agent_questions_waiting']) { down.add(name); try { assert.equal((await data(inbox,'owner')).waiting.unread,true,name); } finally { down.delete(name); } }
 down.add('waiting_items'); try { assert.equal((await data(inbox,'owner')).done.unread,true); } finally { down.delete('waiting_items'); }
 down.add('waiting_list'); try { assert.equal((await data(home,'owner')).waiting,null); } finally { down.delete('waiting_list'); }
});

test('Home gives the Company\'s Agents, the reader\'s Role and how many rows wait on them',async()=>{
 const drawn=(/** @type {string} */ role,/** @type {number} */ waiting)=>({company:{id:company,name:'Saltmarsh'},role,agents:[{id:agent,name:'Mira'}],waiting});
 assert.deepEqual(await data(home,'owner'),drawn('owner',2));
 assert.deepEqual(await data(home,'viewer'),drawn('viewer',0));
});

const leads=async(/** @type {string|null} */ who,/** @type {string} */ query)=>(await place.ask(section,who,`?slug=saltmarsh${query}`)).body;
const go=(/** @type {string} */ to)=>({kind:'go',to:`/c/saltmarsh/${to}`});
test('an address that moved is sent to its new place',async()=>{
 // The board's old addresses move before anyone is asked who they are.
 for(const who of ['viewer',null]) {
  assert.deepEqual(await leads(who,'&path=projects'),go('work/kanban'));
  assert.deepEqual(await leads(who,'&path=work/board'),go('work/kanban'));
  assert.deepEqual(await leads(who,'&path=work/board/12&card=t_1a2b3c4d'),go('work/kanban?card=t_1a2b3c4d'));
 }
 assert.deepEqual(await leads('viewer','&path=history'),go('log'));
 assert.deepEqual(await leads('viewer','&path=connections'),go('settings?section=apps'));
 assert.deepEqual(await leads('viewer','&path=recurring'),go('settings?section=routines'));
 assert.deepEqual(await leads('viewer','&path=settings/members'),go('settings?section=members'));
});

test('Usage opens in Settings for those who may see it, and is "not found" for the others',async()=>{
 for(const role of ['owner','manager']) assert.deepEqual(await leads(role,'&path=usage'),go('settings?section=usage&period=30'));
 for(const role of ['contributor','viewer']) assert.deepEqual(await leads(role,'&path=usage'),{kind:'missing'});
});

test('a Company opens on its main Agent\'s Team chat, and on a new chat while it has no Agent',async t=>{
 assert.deepEqual(await leads('viewer',''),go(`team/${agent}`));
 assert.deepEqual(await leads('viewer','&path=chats'),go(`team/${agent}`));
 const [mira]=rows.hermes_agents.splice(0);
 try { assert.deepEqual(await leads('viewer',''),go('chat')); } finally { rows.hermes_agents.push(mira); }
 t.mock.method(console,'error',()=>{});
 down.add('hermes_agents'); try { assert.equal((await place.ask(section,'viewer','?slug=saltmarsh')).status,503); } finally { down.delete('hermes_agents'); }
});

test('Work opens the Kanban board, and the Plan board where the Company has it',async()=>{
 assert.deepEqual(await leads('viewer','&path=work'),go('work/kanban'));
 await withPlan(async()=>assert.deepEqual(await leads('viewer','&path=work'),go('plan')));
});

test('a section with a screen is named, and one that is gone is "not found"',async()=>{
 assert.deepEqual((await leads('viewer','&path=work/kanban')).data,{section:'work/kanban',company:{id:company,name:'Saltmarsh'},role:'viewer'});
 assert.deepEqual(await leads('owner','&path=reports'),{kind:'missing'});
});
