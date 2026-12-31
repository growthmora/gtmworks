import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { planBoardServer } from '../addons/plan-board/app.mjs';
import { agentRole, cameThroughGate } from '../addons/plan-board/contract.mjs';
import { heard, triggerOf } from '../addons/plan-board/rules.mjs';
import { memberAgentReaches, memberAgentTools } from '../addons/plan-board/routes/agent.mjs';
import { managingAgentTools } from '../addons/plan-board/routes/managing.mjs';
import { automationStore } from '../addons/plan-board/store/automation.mjs';
import { managingStore } from '../addons/plan-board/store/managing.mjs';
import { timingLine } from '../addons/plan-board/timings.mjs';
import { memberAgentOf, memberPath, planBoardMemberAnswer, uploadSettledAs } from '../lib/plan-board-member-agent.mjs';

// #3421 (spec #3414, ADR 0068): an Agent added to a Plan board as a member works it as itself. Without a database: who the
// gate says a member Agent's request is, which routes such a request reaches (a board Member's card routes and its own,
// nothing of a board's settings, members or rules), how gtmworks's route maps the plugin's key and profile to the Agent,
// and the automation's "by <member>" and "by anyone except <member>". tests/plan-board-member-agents.spec.ts walks the
// whole through the gate with the store. And #3419's timing lines, as the Add-on writes them.
const key=randomBytes(32).toString('hex');
let port;
const company='10000000-0000-0000-0000-000000000001', agent='30000000-0000-4000-8000-000000000001';
const board='70000000-0000-4000-8000-000000000001', card='71000000-0000-4000-8000-000000000001';
const asAgent=(over={})=>Object.fromEntries(Object.entries({'x-gtmworks-gate':key,'x-gtmworks-person':agent,'x-gtmworks-company':company,'x-gtmworks-role':agentRole,
 'x-gtmworks-agent':agent,'x-gtmworks-session':'s1','x-forwarded-prefix':'/c/pq-learning/plan/addon',...over})
 .filter(([,value])=>value!==undefined));

const asked=[];
const answer=name=>async(by,...rest)=>{ asked.push([name,by,...rest]); return {id:'x'}; };
const store=new Proxy({watch:()=>()=>{}},{get:(target,name)=>name in target?target[name]:typeof name==='string'?answer(name):undefined});
let addon;
before(async()=>{ addon=planBoardServer({key,store}); await new Promise(resolve=>addon.listen(0,'127.0.0.1',resolve)); port=addon.address().port; });
after(()=>{ addon?.closeAllConnections(); addon?.close(); });
const ask=(method,path,headers=asAgent())=>fetch(`http://127.0.0.1:${port}${path}`,{method,headers:{...headers,...method==='GET'||method==='DELETE'?{}:{'content-type':'application/json'}},
 body:method==='GET'||method==='DELETE'?undefined:'{"name":"x"}'});

test('the gate passes a member Agent as itself, its person its own id, with its tool\'s session, with a mention an Agent\'s rule made (#5563), never with an act',()=>{
 const at=cameThroughGate(asAgent({'x-gtmworks-person':agent.toUpperCase(),'x-gtmworks-agent':agent.toUpperCase()}),key);
 assert.deepEqual([at?.person,at?.agent,at?.role,at?.session,at?.mention??null],[agent,agent,agentRole,'s1',null]);
 for(const [how,headers] of Object.entries({
  'a person who is not the Agent':asAgent({'x-gtmworks-person':'20000000-0000-0000-0000-000000000003'}),
  'no Agent':asAgent({'x-gtmworks-agent':undefined}),
  'an act':asAgent({'x-gtmworks-act':'31000000-0000-4000-8000-000000000001'}),
 })) assert.equal(cameThroughGate(headers,key),null,how);
 assert.equal(cameThroughGate(asAgent({'x-gtmworks-mention':'31000000-0000-4000-8000-000000000001'}),key)?.mention,'31000000-0000-4000-8000-000000000001');
 assert.equal(cameThroughGate(asAgent({'x-gtmworks-session':'no spaces allowed'}),key)?.session,null);
});

test('a member Agent reaches a board Member\'s card routes and its own; a board\'s settings, members, rules, lists and pages are the missing page',async()=>{
 asked.length=0;
 for(const [method,path] of [['GET','/api/agent/boards'],['GET',`/api/boards/${board}`],['GET',`/api/agent/cards/${card}`],['POST',`/api/agent/lists/${board}/cards`],
  ['PATCH',`/api/cards/${card}`],['POST',`/api/agent/cards/${card}/move`],['POST',`/api/cards/${card}/members`],['DELETE',`/api/cards/${card}/members/${agent}`],
  ['POST',`/api/cards/${card}/labels`],['PUT',`/api/cards/${card}/fields/${board}`],['PUT',`/api/cards/${card}/cover`],['POST',`/api/cards/${card}/checklists`],
  ['POST',`/api/checklists/${board}/items`],['PATCH',`/api/items/${board}`],['DELETE',`/api/items/${board}`],['POST',`/api/cards/${card}/comments`],['POST',`/api/cards/${card}/content`],
  // #5556: its content put on hold and taken off it, and it said to be another channel of a card, or no more.
  ['PUT',`/api/cards/${card}/content/hold`],['DELETE',`/api/cards/${card}/content/hold`],['PUT',`/api/cards/${card}/piece`],['DELETE',`/api/cards/${card}/piece`],
  // #5840: a channel of its Content section written.
  ['POST',`/api/cards/${card}/content/channels`],['PATCH',`/api/cards/${card}/content/channels/${board}`]]) {
  const got=await ask(method,path);
  assert.ok(got.status<300,`${method} ${path}: ${got.status}`);
 }
 // Each as the Agent itself, with its session, for nobody.
 for(const [,by] of asked) assert.deepEqual([by.person,by.agent,by.role,by.session,by.mention??null],[agent,agent,agentRole,'s1',null]);
 asked.length=0;
 for(const [method,path] of [['GET','/'],['GET',`/b/${board}`],['GET','/api/boards'],['POST','/api/boards'],['PATCH',`/api/boards/${board}`],
  ['POST',`/api/boards/${board}/members`],['DELETE',`/api/boards/${board}/members/${agent}`],['GET',`/api/boards/${board}/rules`],['POST',`/api/boards/${board}/rules`],
  ['POST',`/api/boards/${board}/lists`],['POST',`/api/boards/${board}/labels`],['DELETE',`/api/labels/${board}`],['DELETE',`/api/comments/${board}`],
  ['PUT',`/api/boards/${board}/content-reviewer`],['GET',`/api/boards/${board}/content`],['DELETE',`/api/cards/${card}/content`],['POST',`/api/cards/${card}/content/allow`],['POST',`/api/content/${card}/answer`],
  ['GET',`/api/boards/${board}/focus`],['PUT',`/api/boards/${board}/schedule-list`],['PUT',`/api/cards/${card}/piece/dates`],['PUT',`/api/boards/${board}/members/${agent}/manages`],['PATCH',`/api/lists/${board}`],['PATCH',`/api/rules/${board}`],
  ['GET','/api/agent/card'],['POST','/api/agent/comments'],['GET','/api/me/agents']]) {
  assert.equal((await ask(method,path)).status,404,`${method} ${path}`);
 }
 assert.deepEqual(asked,[]);
});

test('without "Manage this board" a member Agent reaches exactly what it reached before #5563; every other route it is answered on asks the board for the permission first (#5563)',async()=>{
 // What a member Agent reached on main before the permission (6ed5c750f, and #5555's), with #5556's four and #5840's two: the comparison is
 // to this list, written out, so a route added to either side fails here.
 const id='00000000-0000-4000-8000-000000000000', shape=path=>path.replaceAll(id,':id');
 const before=['GET /api/boards/:id','PATCH /api/cards/:id','POST /api/cards/:id/members','DELETE /api/cards/:id/members/:id','POST /api/cards/:id/labels','DELETE /api/cards/:id/labels/:id','PUT /api/cards/:id/fields/:id',
  'PUT /api/cards/:id/cover','DELETE /api/cards/:id/cover','POST /api/cards/:id/checklists','POST /api/checklists/:id/items','PATCH /api/items/:id','DELETE /api/items/:id','POST /api/cards/:id/comments','POST /api/cards/:id/content'];
 const channels=['PUT /api/cards/:id/content/hold','DELETE /api/cards/:id/content/hold','PUT /api/cards/:id/piece','DELETE /api/cards/:id/piece','POST /api/cards/:id/content/channels','PATCH /api/cards/:id/content/channels/:id'];
 assert.deepEqual(memberAgentReaches.map(([method,path])=>`${method} ${shape(path)}`),[...before,...channels]);
 const patterns=routes=>routes.map(([method,pattern])=>`${method} ${pattern.source.replaceAll('\\/','/').replace(/\([^)]*\)/g,':id').replace(/^\^|\$$/g,'')}`);
 assert.deepEqual(patterns(memberAgentTools),['GET /api/agent/boards','GET /api/agent/cards/:id','POST /api/agent/lists/:id/cards','POST /api/agent/cards/:id/move','POST /api/agent/cards/:id/attachments']);
 // The rest: the routes of managing, each refused with the permission off before it reads or writes anything of the board.
 const managing=['PATCH /api/agent/boards/:id','POST /api/agent/boards/:id/lists','PATCH /api/agent/lists/:id','GET /api/agent/boards/:id/rules','POST /api/agent/boards/:id/rules','GET /api/agent/boards/:id/rules/log','PATCH /api/agent/rules/:id','DELETE /api/agent/rules/:id'];
 assert.deepEqual(patterns(managingAgentTools),managing);
 const db={changes:[],notes:[],turns:new Map(),mirrors:new Set(),took:()=>{},gaveBack:()=>{},written:[],query:async text=>{
  if(/^\s*(insert|update|delete)/i.test(text)) { db.written.push(text); return []; }
  if(text.includes('"templateCategory"')) return [{id:board,name:'Board',visibility:'company',companyEditing:true,closedAt:null,madeAt:new Date(0),madeBy:agent}];
  if(text.includes('from plan_board.members')) return [{role:'member',manages:false}];
  return [{id:board,board,ok:true}];
 }};
 const run=(_by,work)=>work(db), stores={...managingStore({inCompany:run}),...automationStore({inCompany:run})};
 for(const [at,[method,,work]] of managingAgentTools.entries()) {
  const request=Object.assign(Readable.from([Buffer.from('{"name":"x"}')]),{headers:{'content-type':'application/json'}});
  await assert.rejects(work(stores,{person:agent,agent,company,role:agentRole},[board],request),error=>error.status===403&&error.message==='agentNotManager',`${method} ${managing[at]}`);
 }
 assert.deepEqual(db.written,[]);
});

test('the migrations of "Manage this board", of Focus and of the reviewer\'s reasons and comments only add what is empty until someone uses it: no board, list, card, rule, member or answer is written (#5563, #5556, #5838, #5839)',()=>{
 for(const [file,empty] of [['0047_agent_manages.sql',['manages_since','manages_by','maker']],['0048_focus.sql',['schedule_list','held_at','held_by','held_reason','piece']],
  ['0050_content_answers.sql',['content_reasons','reason_words','comments']]]) {
  const said=readFileSync(new URL(`../addons/plan-board/migrations/${file}`,import.meta.url),'utf8').replace(/--.*$/gm,'');
  const statements=said.replace(/'[^']*'/g,"''").split(';').map(one=>one.trim()).filter(Boolean);
  for(const one of statements) assert.match(one,/^(alter table|create index|comment on column) /,`${file}: ${one.slice(0,80)}`);
  // Each new column is empty; the one with a value says of every rule there is that a person made it.
  for(const [,column,rest] of said.matchAll(/add column (\w+) ([^,;]+)/g)) assert.equal(/default|not null/.test(rest),!empty.includes(column),`${file}: ${column}`);
 }
});

test('gtmworks\'s route maps a tool\'s path to the Add-on\'s, and nothing else',()=>{
 assert.equal(memberPath('GET',['boards']),'/api/agent/boards');
 assert.equal(memberPath('POST',['lists',board.toUpperCase(),'cards']),`/api/agent/lists/${board}/cards`);
 assert.equal(memberPath('DELETE',['cards',card,'members',agent]),`/api/cards/${card}/members/${agent}`);
 for(const [method,tool] of [['GET',['boards','x']],['DELETE',['boards',board]],['POST',['boards',board,'members']],['PUT',['boards',board,'members',agent,'manages']],['GET',['cards',card,'history']],['POST',['cards',card]]])
  assert.equal(memberPath(method,tool),null,`${method} ${tool.join('/')}`);
});

/** A database whose one function says which Agent a profile is. */
const dbWith=rows=>({rpc:async(name,{asked:profile})=>name==='plan_board_agent_member'?{data:rows.filter(row=>row.profile===profile),error:null}:{data:null,error:{message:'no'}}});
const lead={profile:'ag-'+'a'.repeat(32),agent_id:agent,company_id:company,slug:'pq-learning',turned_on:'2026-12-01T00:00:00Z'};
const engines={[company]:{key:'the-company-key'}};
const engine=async company=>engines[company]??null;
const headers=(over={})=>new Headers({authorization:'Bearer the-company-key','x-gtmworks-profile':lead.profile,...over});

test('a profile is its Agent only with its own Company\'s Engine key: another key, another profile, or a Plan board off is no Agent',async()=>{
 assert.equal((await memberAgentOf(dbWith([lead]),headers(),engine))?.agent_id,agent);
 assert.equal(await memberAgentOf(dbWith([lead]),headers({authorization:'Bearer another-company-key'}),engine),null);
 assert.equal(await memberAgentOf(dbWith([lead]),headers({'x-gtmworks-profile':'ag-'+'b'.repeat(32)}),engine),null);
 assert.equal(await memberAgentOf(dbWith([lead]),headers({'x-gtmworks-profile':'../co-x'}),engine),null);
 // The database's function answers no row while the Company's Plan board is off, or once the Agent is deleted.
 assert.equal(await memberAgentOf(dbWith([]),headers(),engine),null);
 assert.equal(await memberAgentOf({rpc:async()=>({data:null,error:{message:'down'}})},headers(),engine),'unavailable');
 // A profile two Agents share is the one of the key's Company, wherever it comes in the rows, and two of one Company are none.
 const other='10000000-0000-0000-0000-000000000002', twin={...lead,agent_id:'30000000-0000-4000-8000-000000000002',company_id:other};
 const both=async company=>({[company]:{key:'the-company-key'},[other]:{key:'the-other-key'}})[company]??null;
 assert.equal((await memberAgentOf(dbWith([twin,lead]),headers(),both))?.agent_id,agent);
 assert.equal((await memberAgentOf(dbWith([lead,twin]),headers({authorization:'Bearer the-other-key'}),both))?.agent_id,twin.agent_id);
 assert.equal(await memberAgentOf(dbWith([lead,{...lead,agent_id:twin.agent_id}]),headers(),both),null);
});

test('the route passes the Agent on as itself, its session and key with it, and refuses a request with no key or the wrong one',async()=>{
 const was={PLAN_BOARD_ADDRESS:process.env.PLAN_BOARD_ADDRESS,PLAN_BOARD_KEY:process.env.PLAN_BOARD_KEY};
 Object.assign(process.env,{PLAN_BOARD_ADDRESS:'http://127.0.0.1:9/',PLAN_BOARD_KEY:key});
 try {
  const sent=[];
  const fetching=async(url,init)=>{ sent.push({url:String(url),...init}); return new Response('{"id":"made"}',{status:201,headers:{'content-type':'application/json'}}); };
  const request=(over={},method='POST')=>new Request(`http://app/api/plan-board/member/lists/${board}/cards`,{method,headers:headers({'content-type':'application/json','x-gtmworks-session':'s9','x-plan-board-key':'k-12345678',...over}),body:method==='GET'?undefined:'{"name":"Brief"}'});
  const made=await planBoardMemberAnswer(request(),{tool:['lists',board,'cards'],db:dbWith([lead]),engine,fetching});
  assert.equal(made.status,201);
  assert.equal(sent.length,1);
  const passed=new Headers(sent[0].headers);
  assert.deepEqual([sent[0].url,passed.get('x-gtmworks-role'),passed.get('x-gtmworks-person'),passed.get('x-gtmworks-agent'),passed.get('x-gtmworks-session'),passed.get('x-plan-board-key'),sent[0].body],
   [`http://127.0.0.1:9/api/agent/lists/${board}/cards`,agentRole,agent,agent,'s9','k-12345678','{"name":"Brief"}']);
  assert.equal((await planBoardMemberAnswer(request({authorization:''}),{tool:['lists',board,'cards'],db:dbWith([lead]),engine,fetching})).status,401);
  assert.equal((await planBoardMemberAnswer(request({authorization:'Bearer wrong'}),{tool:['lists',board,'cards'],db:dbWith([lead]),engine,fetching})).status,403);
  assert.equal((await planBoardMemberAnswer(request(),{tool:['boards',board,'members'],db:dbWith([lead]),engine,fetching})).status,404);
  assert.equal(sent.length,1);
 } finally { for(const [name,value] of Object.entries(was)) if(value===undefined) delete process.env[name]; else process.env[name]=value; }
});

test('a trigger listens to anyone, one member, or anyone but one; "me" from before is its maker',()=>{
 const omar='20000000-0000-0000-0000-000000000001';
 const moved=person=>({kind:'card.moved',card,list:board,person,before:{list:card},after:{list:board},rule:null});
 const trigger=by=>triggerOf({kind:'card',event:'moved',list:board,by});
 assert.equal(trigger(`except:${omar.toUpperCase()}`).by,`except:${omar}`);
 assert.throws(()=>trigger('somebody'),/triggerInvalid/);
 assert.equal(heard(trigger(agent),moved(agent),omar),true);
 assert.equal(heard(trigger(agent),moved(omar),omar),false);
 assert.equal(heard(trigger(`except:${omar}`),moved(agent),omar),true);
 assert.equal(heard(trigger(`except:${omar}`),moved(omar),omar),false);
 assert.equal(heard(trigger('me'),moved(omar),omar),true);
 assert.equal(heard(trigger('anyone'),moved(agent),omar),true);
});

test('a timing line is one act in the shape of chat_opened: ids, known words and whole numbers alone (#3419)',()=>{
 const now=new Date('2026-12-15T10:00:00Z');
 assert.deepEqual(JSON.parse(timingLine({company},{event:'plan_opened',board,open:'cold',requests:12.4,ms:{firstCard:812.6,read:401.2,other:5}},{now})),
  {event:'plan_opened',at:now.toISOString(),company,board,open:'cold',requests:12,ms:{firstCard:813,read:401}});
 assert.deepEqual(JSON.parse(timingLine({company},{event:'plan_wrote',board,act:'tick',outcome:'failed',ms:{drawn:9,saved:320}},{now})),
  {event:'plan_wrote',at:now.toISOString(),company,board,act:'tick',outcome:'failed',ms:{drawn:9,saved:320}});
 assert.equal(JSON.parse(timingLine({company},{event:'card_opened',board:'not an id',ms:{description:40}},{now})).board,null);
 for(const act of [{event:'chat_opened',ms:{done:1}},{event:'plan_wrote',act:'rename',ms:{drawn:1}},{event:'card_opened',ms:{description:-1}},{event:'card_opened',ms:{}}])
  assert.equal(timingLine({company},act,{now}),null,JSON.stringify(act));
});

test('an attachment\'s file is taken back when the Add-on refused it or answered a repeat of its key, and kept on its 5xx, which may have committed (#3421)',()=>{
 assert.equal(uploadSettledAs(201),201);
 assert.equal(uploadSettledAs(200),400);
 assert.equal(uploadSettledAs(403),403);
 assert.equal(uploadSettledAs(503),503);
});
