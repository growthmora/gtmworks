import { agentRole, gateHeaders } from '../addons/plan-board/contract.mjs';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { test, expect, freshSeed, laneHeld, laneRowsAsync, laneRunAsync as query, laneWaits } from './fresh-seed';
import type { APIRequestContext, Browser, FrameLocator } from '@playwright/test';
import { laneHermes } from './lane-hermes';
import { planBoardHostOf, planBoardKey } from './lane.mjs';
import { connectOutsideAssistant, outsideAssistantTokens } from './outside-assistant';
import { signIn } from './sign-in';

// #5563 (ADR 0106): a board's Admin lets one Agent manage the board. The Agent then shapes its lists, its own rules and
// buttons and how it shows, as itself, and nothing more; its rules run as it, on that board alone; and taking it back ends
// all of it at once, for a call on its way and a rule due too. Through gtmworks's gate and the member tools' route, against
// the real database; then given and taken in the Share window at 1440 and 390 px, by keyboard.
const people={omar:'20000000-0000-0000-0000-000000000001',manager:'20000000-0000-0000-0000-000000000002',reviewer:'20000000-0000-0000-0000-000000000003',viewer:'20000000-0000-0000-0000-000000000004'};
const company='10000000-0000-0000-0000-000000000001';
const agentOf=(n:number,name:string)=>{ const id=`a5563000-0000-4000-8000-00000000000${n}`; return {id,name,profile:`ag-${id.replaceAll('-','')}`}; };
const nour=agentOf(1,'Nour'), sami=agentOf(2,'Sami'), tala=agentOf(3,'Tala'), long=agentOf(4,'منسقة حملات الربيع لكل القنوات Spring campaigns coordinator for every channel');
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const {en}=cataloguesOf('addons/plan-board/messages');
const fill=(said:string,...values:Array<string|number>)=>said.replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)]??''));
type Agent=typeof nour;
type Rule={id:string,name:string,enabled:boolean,stopped:string|null,maker:{id:string,name:string},trigger:Record<string,unknown>};
type Run={rule:string,card:string|null,outcome:string,why:string|null,did:string[],maker:string|null,pressedBy:string|null};
type Entry={kind:string,card:string|null,person:{id:string,name?:string},before:Record<string,unknown>|null,after:Record<string,unknown>|null};

let fake:Awaited<ReturnType<typeof laneHermes>>;
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 for(const one of [nour,sami,tala,long]) fake.settings.profiles.set(one.profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await agentsBack();
});
test.afterAll(async()=>{ await fake?.close(); });
/** The Agents in the Company and the Manager's picks of them, put back after a case deletes one. */
const agentsBack=()=>query([nour,sami,tala,long].map(one=>`insert into public.hermes_agents(id,company_id,name,is_default,profile) values ('${one.id}','${company}','${one.name}',false,'${one.profile}') on conflict (id) do nothing;
 insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${people.manager}','${one.id}') on conflict do nothing;`).join('\n'));

async function signedIn(browser:Browser,email:string,viewport={width:1440,height:900}) {
 const context=await browser.newContext({viewport,deviceScaleFactor:2});
 const page=await context.newPage();
 await signIn(page,email,frame);
 return {context,page,request:page.request,inner:page.frameLocator('iframe[name="gw-plan"]')};
}
function read(text:string) { try { return text?JSON.parse(text):null; } catch { return text; } }
/** One call of the Add-on's API through the gate, as a person's page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body),maxRedirects:0});
 return {status:answer.status(),body:read(await answer.text())};
}
/** One call of the member tools' route, as the plugin makes it from the Engine: the Company key and the profile alone. */
async function tool(request:APIRequestContext,agent:Agent,method:string,path:string,body?:unknown,headers:Record<string,string>={}) {
 const answer=await request.fetch(`/api/plan-board/member/${path}`,{method,headers:{authorization:`Bearer ${fake.settings.key}`,'x-gtmworks-profile':agent.profile,
  ...(body===undefined?{}:{'content-type':'application/json'}),...headers},data:body===undefined?undefined:JSON.stringify(body)});
 return {status:answer.status(),body:read(await answer.text())};
}
/** One call the Add-on takes from its own gate as `agent`, whatever gtmworks's route would let through. */
async function pastGate(agent:Agent,method:string,path:string,body?:unknown) {
 const answer=await fetch(`http://${planBoardHostOf()}:8644/api/${path}`,{method,headers:{[gateHeaders.key]:planBoardKey,[gateHeaders.person]:agent.id,[gateHeaders.company]:company,
  [gateHeaders.role]:agentRole,[gateHeaders.agent]:agent.id,[gateHeaders.prefix]:addon,...(body===undefined?{}:{'content-type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});
 return {status:answer.status,body:read(await answer.text())};
}
/** A private board made by `request`'s person, with lists by name, and Agents on it as Members. */
async function boardWith(request:APIRequestContext,name:string,lists:string[],agents:Agent[]) {
 const board=(await call(request,'POST','boards',{name,visibility:'private'})).body.id as string;
 const ids:Record<string,string>={};
 for(const list of lists) ids[list]=(await call(request,'POST',`boards/${board}/lists`,{name:list})).body.id as string;
 for(const agent of agents) expect((await call(request,'POST',`boards/${board}/members`,{agent:agent.id,role:'member'})).status).toBe(201);
 return {board,lists:ids};
}
const manages=(request:APIRequestContext,board:string,agent:Agent,on:boolean)=>call(request,'PUT',`boards/${board}/members/${agent.id}/manages`,{on});
const cardIn=async(request:APIRequestContext,list:string,name:string)=>(await call(request,'POST',`lists/${list}/cards`,{name})).body.id as string;
const listOf=async(request:APIRequestContext,card:string)=>(await call(request,'GET',`cards/${card}`)).body.list.id as string;
const rulesOf=async(request:APIRequestContext,board:string)=>(await call(request,'GET',`boards/${board}/rules`)).body.rules as Rule[];
const logOf=async(request:APIRequestContext,board:string)=>(await call(request,'GET',`boards/${board}/rules/log`)).body as Run[];
const activityOf=async(request:APIRequestContext,board:string)=>(await call(request,'GET',`boards/${board}/activity`)).body as Entry[];
const runsOf=async(card:string)=>(await laneRowsAsync<{agent:string}>(`select agent_id as agent from public.plan_board_mentions where card_id='${card}'`)).map(row=>row.agent);
const sessionOf=async(card:string,agent:Agent)=>{
 let session:string|null=null;
 await expect.poll(async()=>(session=(await laneRowsAsync<{session:string|null}>(`select session from public.plan_board_mentions where card_id='${card}' and agent_id='${agent.id}'`))[0]?.session??null),{timeout:45000}).not.toBeNull();
 return session as unknown as string;
};
const button={kind:'button',on:'card',icon:'check',zone:'UTC'};
const missing={status:403,body:{error:'agentNotManager'}};
/** Every act the permission allows on a board, in an order each can be done in, given its list and a rule there the Agent made. */
const actsOn=(board:string,list:string,rule:string):[string,string,unknown][]=>[
 ['POST',`boards/${board}/lists`,{name:'Approved'}],['PATCH',`lists/${list}`,{name:'Under review'}],['PATCH',`lists/${list}`,{after:null}],
 ['GET',`boards/${board}/rules`,undefined],['GET',`boards/${board}/rules/log`,undefined],['POST',`boards/${board}/rules`,{name:'Done',trigger:button,actions:[{do:'complete',on:true}]}],
 ['PATCH',`rules/${rule}`,{name:'Finish'}],['PATCH',`rules/${rule}`,{enabled:false}],['PATCH',`rules/${rule}`,{enabled:true}],['DELETE',`rules/${rule}`,undefined],
 ['PATCH',`boards/${board}`,{name:'Launch, shaped'}],['PATCH',`boards/${board}`,{description:'Shaped by its Agent'}],['PATCH',`boards/${board}`,{showComplete:false}],
 ['PATCH',`boards/${board}`,{covers:false}],['PATCH',`boards/${board}`,{cardCounts:true}]];

test('off, a member Agent is refused every act of managing; on, each works on that board, and is refused on another board it is on and for another Agent on the first (#5563)',async({browser,request})=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'manager@example.com');
 try {
  const first=await boardWith(admin.request,'Launch',['Doing','Review'],[nour,sami]), second=await boardWith(admin.request,'Second',['Doing','Review'],[nour]);
  const aRule=async(board:string)=>(await call(admin.request,'POST',`boards/${board}/rules`,{name:'A person\'s',trigger:button,actions:[{do:'complete',on:true}]})).body.id as string;
  const theirs=await aRule(first.board), elsewhere=await aRule(second.board);
  const members=async()=>((await call(admin.request,'GET',`boards/${first.board}/members`)).body.members as Array<{id:string,manages?:boolean}>).filter(one=>one.manages).map(one=>one.id);
  expect(await members()).toEqual([]);
  expect((await tool(request,nour,'GET','boards')).body.map((one:{manages:boolean})=>one.manages).filter(Boolean)).toEqual([]);
  // Off: each is refused with what is missing, and the board is as it was.
  for(const [method,path,body] of actsOn(first.board,first.lists.Review,theirs)) expect(await tool(request,nour,method,path,body),`off: ${method} ${path}`).toEqual(missing);

  // On, by the board's Admin: said on its row, by whom and when, and by its tool that lists its boards.
  expect(await manages(admin.request,first.board,nour,true)).toEqual({status:200,body:{id:nour.id,manages:true}});
  const row=((await call(admin.request,'GET',`boards/${first.board}/members`)).body.members as Array<{id:string,manages:boolean,managing:{by:string,at:string}}>).find(one=>one.id===nour.id)!;
  expect([row.manages,row.managing.by,Date.now()-Date.parse(row.managing.at)<120000]).toEqual([true,'مدير',true]);
  expect(((await tool(request,nour,'GET','boards')).body as Array<{id:string,manages:boolean}>).filter(one=>[first.board,second.board].includes(one.id)).map(one=>[one.id,one.manages]).sort())
   .toEqual([[first.board,true],[second.board,false]].sort());
  const made=await tool(request,nour,'POST',`boards/${first.board}/rules`,{name:'Mine',trigger:button,actions:[{do:'complete',on:true}]});
  expect([made.status,made.body.maker.id]).toEqual([201,nour.id]);
  // Another Agent on this board, and this Agent on another board it is a Member of: refused each.
  for(const [method,path,body] of actsOn(first.board,first.lists.Review,made.body.id)) expect(await tool(request,sami,method,path,body),`another Agent: ${method} ${path}`).toEqual(missing);
  for(const [method,path,body] of actsOn(second.board,second.lists.Review,elsewhere)) expect(await tool(request,nour,method,path,body),`another board: ${method} ${path}`).toEqual(missing);
  // Here, each is done.
  for(const [method,path,body] of actsOn(first.board,first.lists.Review,made.body.id)) expect((await tool(request,nour,method,path,body)).status,`on: ${method} ${path}`).toBeLessThan(300);
  const shaped=(await call(admin.request,'GET',`boards/${first.board}`)).body;
  expect([shaped.name,shaped.description,shaped.settings.showComplete,shaped.settings.covers,shaped.settings.cardCounts]).toEqual(['Launch, shaped','Shaped by its Agent',false,false,true]);
  expect(shaped.lists.map((list:{name:string})=>list.name)).toEqual(['Under review','Doing','Approved']);
  expect((await rulesOf(admin.request,first.board)).map(rule=>[rule.name,rule.maker.id])).toEqual([['A person\'s',people.manager],['Done',nour.id]]);
  // Card aging is a board feature an Admin turns on; its look is then the Agent's to choose.
  expect(await tool(request,nour,'PATCH',`boards/${first.board}`,{cardAging:'wear'})).toEqual({status:403,body:{error:'featureOff'}});
  expect((await call(admin.request,'PATCH',`boards/${first.board}/features`,{feature:'cardAging',on:true})).status).toBe(200);
  expect((await tool(request,nour,'PATCH',`boards/${first.board}`,{cardAging:'wear'})).status).toBe(200);

  // The board's activity: the Admin gave it, and every change under it names the Agent.
  const entries=await activityOf(admin.request,first.board);
  expect(entries.filter(one=>one.kind==='member.manages_given').map(one=>[one.person.id,(one.after as {person:string}).person])).toEqual([[people.manager,nour.id]]);
  const byAgent=['list.renamed','list.moved','board.renamed','board.described','board.setting','rule.changed','rule.deleted'];
  for(const kind of byAgent) expect(entries.filter(one=>one.kind===kind).map(one=>one.person.id),kind).toEqual(entries.filter(one=>one.kind===kind).map(()=>nour.id));
  for(const kind of byAgent) expect(entries.some(one=>one.kind===kind),kind).toBe(true);
  expect(entries.find(one=>one.kind==='list.created'&&(one.after as {name:string}).name==='Approved')?.person.id).toBe(nour.id);
  // Nothing was changed on the second board.
  expect((await activityOf(admin.request,second.board)).filter(one=>one.person.id===nour.id)).toEqual([]);
 } finally { await admin.context.close(); }
});

test('only a signed-in Admin of the board gives it or takes it back: a board Member, an Observer, a Guest, an Agent, a rule and an outside assistant are refused on the server (#5563)',async({browser,request})=>{
 test.setTimeout(180000);
 const admin=await signedIn(browser,'manager@example.com'), member=await signedIn(browser,'reviewer@example.com'), observer=await signedIn(browser,'viewer@example.com'), guest=await browser.newContext();
 const flow=await outsideAssistantTokens(browser,'manager@example.com');
 try {
  const {board,lists}=await boardWith(admin.request,'Who gives',['Doing'],[nour,sami]);
  for(const [person,role] of [[people.reviewer,'member'],[people.viewer,'observer']]) expect((await call(admin.request,'POST',`boards/${board}/members`,{person,role})).status).toBe(201);
  const invited=await call(admin.request,'POST',`boards/${board}/guests`,{email:'manages.guest@example.com',role:'member'});
  await guest.request.post('/join/submit',{form:{code:/#code=([a-f0-9]{64})$/.exec(invited.body.link)![1],name:'Manages Guest',email:'manages.guest@example.com',password:'guest-password-5563',confirm:'guest-password-5563',language:'en'},maxRedirects:0});
  expect((await call(guest.request,'GET','me')).body.role).toBe('guest');
  const given=async()=>(await laneRowsAsync<{on:boolean}>(`select manages_since is not null as on from plan_board.members where board_id='${board}' and person_id='${nour.id}'`))[0].on;
  // Refused while it is off, to give it, and while it is on, to take it back: a manager itself gives it to no other Agent.
  for(const on of [true,false]) {
   if(!on) expect((await manages(admin.request,board,nour,true)).status).toBe(200);
   for(const [who,by] of [['a Member',member.request],['an Observer',observer.request],['a Guest',guest.request]] as const) expect((await manages(by,board,nour,on)).status,who).toBe(403);
   for(const target of [nour,sami]) {
    const path=`boards/${board}/members/${target.id}/manages`;
    expect((await tool(request,nour,'PUT',path,{on})).status,'an Agent, by its tools').toBe(404);
    expect((await pastGate(nour,'PUT',path,{on})).status,'an Agent, past the gate').toBe(404);
   }
   // An outside assistant has no tool for it, and its token opens nothing of the Plan board, though it is the Admin's own.
   const client=await connectOutsideAssistant(flow.tokens.access_token);
   try {
    expect((await client.listTools()).tools.filter(one=>/plan|manage|board_member/i.test(one.name)).map(one=>one.name)).toEqual([]);
    expect((await client.callTool({name:'plan_board_manages',arguments:{board,agent:nour.id,on}}).then(answer=>answer.isError===true,()=>true))).toBe(true);
   } finally { await client.close(); }
   const byToken=await request.fetch(`${addon}/api/boards/${board}/members/${nour.id}/manages`,{method:'PUT',headers:{authorization:`Bearer ${flow.tokens.access_token}`,'content-type':'application/json'},data:JSON.stringify({on}),maxRedirects:0});
   expect(byToken.ok(),`${byToken.status()}`).toBe(false);
   // A rule has no act that gives it, one an Admin or a managing Agent makes.
   for(const act of [{do:'manages',person:nour.id,on},{do:'member',person:nour.id,manages:on,role:'admin'}]) {
    const asked={name:'Give it',trigger:{kind:'card',event:'added',list:lists.Doing},actions:[act]};
    const saved=[await call(admin.request,'POST',`boards/${board}/rules`,asked),await tool(request,nour,'POST',`boards/${board}/rules`,asked)];
    for(const one of saved) if(one.status<300) expect(JSON.stringify(one.body.actions)).not.toContain('manages');
    if(act.do==='manages') expect(saved.map(one=>one.status)).toEqual([400,on?403:400]);
   }
   expect(await given()).toBe(!on);
  }
  // A person is never let manage it so, and an Observer Agent not until it is a Member.
  expect(await call(admin.request,'PUT',`boards/${board}/members/${people.reviewer}/manages`,{on:true})).toEqual({status:400,body:{error:'managesAgentsOnly'}});
  expect((await call(admin.request,'PATCH',`boards/${board}/members/${sami.id}`,{role:'observer'})).status).toBe(200);
  expect(await manages(admin.request,board,sami,true)).toEqual({status:409,body:{error:'managesMembersOnly'}});
  // Another Admin takes it back.
  expect((await call(admin.request,'PATCH',`boards/${board}/members/${people.reviewer}`,{role:'admin'})).status).toBe(200);
  expect((await manages(member.request,board,nour,false)).body.manages).toBe(false);
  expect((await activityOf(admin.request,board)).filter(one=>one.kind.startsWith('member.manages')).map(one=>[one.kind,one.person.id])).toEqual([['member.manages_taken',people.reviewer],['member.manages_given',people.manager]]);
 } finally { for(const one of [admin,member,observer,flow]) await one.context.close(); await guest.close(); }
});

/** What the permission does not cover, by what is asked of the board (`other`: another board the Agent is a Member of). */
const kept:Record<string,(at:{board:string,list:string,other:string})=>[string,string,unknown][]>={
 'members and roles':({board})=>[['POST',`boards/${board}/members`,{person:people.reviewer,role:'member'}],['PATCH',`boards/${board}/members/${people.manager}`,{role:'observer'}],['PATCH',`boards/${board}/members/${nour.id}`,{role:'admin'}],
  ['DELETE',`boards/${board}/members/${sami.id}`,undefined],['POST',`boards/${board}/guests`,{email:'x@example.com',role:'member'}]],
 'visibility':({board})=>[['PATCH',`boards/${board}`,{visibility:'public'}]],
 'who may comment':({board})=>[['PATCH',`boards/${board}`,{commenting:'members'}]],
 'who may add members':({board})=>[['PATCH',`boards/${board}`,{inviting:'admins'}]],
 'Company editing':({board})=>[['PATCH',`boards/${board}`,{companyEditing:true}]],
 'naming a content reviewer':({board})=>[['PUT',`boards/${board}/content-reviewer`,{person:people.manager}],['PATCH',`boards/${board}`,{contentReviewer:people.manager}]],
 'closing or deleting the board':({board})=>[['PATCH',`boards/${board}`,{closed:true}],['DELETE',`boards/${board}`,undefined]],
 'archiving or deleting a list':({board,list})=>[['PATCH',`lists/${list}`,{archived:true}],['DELETE',`lists/${list}`,undefined],['POST',`lists/${list}/archive-cards`,{}],['POST',`boards/${board}/archived`,{act:'delete',lists:[list]}]],
 'moving a list to another board':({list,other})=>[['PATCH',`lists/${list}`,{board:other,position:1}],['PATCH',`lists/${list}`,{board:other}],['PATCH',`lists/${list}`,{after:null,board:other}]],
 'any setting not on the list':({board,list})=>[['PATCH',`boards/${board}`,{description:'x',scheduleList:list}],['PATCH',`boards/${board}`,{aSettingAddedLater:true}],['PATCH',`boards/${board}`,{background:'blue'}],['PUT',`boards/${board}/schedule-list`,{list}],
  ['PATCH',`boards/${board}/features`,{feature:'voting',on:true}],['PATCH',`lists/${list}`,{colour:'red'}],['PATCH',`lists/${list}`,{cardLimit:3}]],
};
for(const [what,asks] of Object.entries(kept)) test(`an Agent that manages the board is refused ${what} (#5563)`,async({browser,request})=>{
 const admin=await signedIn(browser,'manager@example.com');
 try {
  const {board,lists}=await boardWith(admin.request,'Not covered',['Doing'],[nour,sami]), {board:other}=await boardWith(admin.request,'Other',[],[nour]);
  for(const one of [board,other]) expect((await manages(admin.request,one,nour,true)).status).toBe(200);
  const state=async()=>JSON.stringify([await laneRowsAsync(`select * from plan_board.boards where id in ('${board}','${other}') order by id`),await laneRowsAsync(`select * from plan_board.lists where board_id in ('${board}','${other}') order by id`),
   await laneRowsAsync(`select * from plan_board.members where board_id in ('${board}','${other}') order by board_id,person_id`),await laneRowsAsync(`select * from plan_board.content_reviewers where board_id in ('${board}','${other}')`),
   await laneRowsAsync(`select count(*)::int as n from plan_board.activity where board_id in ('${board}','${other}')`)]);
  const was=await state();
  for(const [method,path,body] of asks({board,list:lists.Doing,other})) {
   // By its tools' route; and past it, on the Add-on's routes for Agents and for people alike.
   const answers=[await tool(request,nour,method,path,body),await pastGate(nour,method,`agent/${path}`,body),await pastGate(nour,method,path,body)];
   for(const answer of answers) expect([403,404],`${method} ${path} ${JSON.stringify(body)}: ${JSON.stringify(answer)}`).toContain(answer.status);
  }
  expect(await state()).toBe(was);
 } finally { await admin.context.close(); }
});

test('a button the Agent made moves the card and mentions another Agent of the board in one press by a person: the log names both, and one Run is asked for (#5563)',async({browser,request})=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'manager@example.com'), member=await signedIn(browser,'reviewer@example.com');
 try {
  const {board,lists}=await boardWith(admin.request,'Hand over',['Doing','Review'],[nour,sami]);
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.reviewer,role:'member'})).status).toBe(201);
  expect((await manages(admin.request,board,nour,true)).status).toBe(200);
  const made=await tool(request,nour,'POST',`boards/${board}/rules`,{name:'Send to Sami',trigger:button,actions:[{do:'move',list:lists.Review,at:'top'},{do:'mention',agent:sami.id,text:'review this'}]});
  expect(made.status,JSON.stringify(made.body)).toBe(201);
  const card=await cardIn(admin.request,lists.Doing,'Post');
  // The presser was never let see Sami in their Chat: the Agent asks it, not they.
  expect((await call(member.request,'POST',`rules/${made.body.id}/press`,{card})).body).toMatchObject({outcome:'done',did:['move','mention']});
  expect(await listOf(admin.request,card)).toBe(lists.Review);
  expect(await logOf(admin.request,board)).toMatchObject([{rule:made.body.id,card,outcome:'done',maker:'Nour',pressedBy:'مراجع'}]);
  expect(await laneRowsAsync(`select agent_id as agent,person_id as person,asked_by_agent as by from public.plan_board_mentions where card_id='${card}'`)).toEqual([{agent:sami.id,person:null,by:nour.id}]);
  // What it did is the Agent's: the move, and the comment that asks.
  expect((await activityOf(admin.request,board)).filter(one=>one.card===card&&one.kind==='card.moved').map(one=>one.person.id)).toEqual([nour.id]);
  const comments=(await call(admin.request,'GET',`cards/${card}/history`)).body.comments as Array<{agent:{id:string}|null,body:string}>;
  // Sami's own answer may stand there already: its Run starts when the worker comes to it.
  expect(comments.filter(one=>one.agent?.id!==sami.id).map(one=>[one.agent?.id,one.body])).toEqual([[nour.id,`[@Sami](agent:${sami.id}) review this`]]);
  // The Run starts, and Sami acts in it as itself.
  const session=await sessionOf(card,sami);
  expect((await tool(request,sami,'POST',`cards/${card}/move`,{list:lists.Doing},{'x-gtmworks-session':session})).status).toBe(200);
  expect((await activityOf(admin.request,board)).filter(one=>one.card===card&&one.kind==='card.moved').map(one=>one.person.id)).toEqual([sami.id,nour.id]);
 } finally { await member.context.close(); await admin.context.close(); }
});

test('two rules an Agent made, each mentioning an Agent on the other\'s act, start one Run and no chain (#5563)',async({browser,request})=>{
 test.setTimeout(180000);
 const admin=await signedIn(browser,'manager@example.com');
 try {
  const {board,lists}=await boardWith(admin.request,'No chain',['Doing','X','Y'],[nour,sami,tala]);
  expect((await manages(admin.request,board,nour,true)).status).toBe(200);
  const rule=async(name:string,list:string,agent:Agent)=>(await tool(request,nour,'POST',`boards/${board}/rules`,{name,trigger:{kind:'card',event:'added',list},actions:[{do:'mention',agent:agent.id,text:'take this'},{do:'comment',text:`Into ${name}`}]})).status;
  expect([await rule('X',lists.X,sami),await rule('Y',lists.Y,tala)]).toEqual([201,201]);
  const card=await cardIn(admin.request,lists.Doing,'Ping-pong');
  expect((await call(admin.request,'PATCH',`cards/${card}`,{list:lists.X,position:1})).status).toBe(200);
  const session=await sessionOf(card,sami);
  // Sami, in the Run the first rule asked for, moves the card to the other's list, then back to the first's.
  const runs=async()=>(await logOf(admin.request,board)).filter(one=>one.card===card);
  for(const [at,list] of [lists.Y,lists.X].entries()) {
   expect((await tool(request,sami,'POST',`cards/${card}/move`,{list},{'x-gtmworks-session':session})).status).toBe(200);
   await expect.poll(async()=>(await runs()).length,{timeout:20000}).toBe(at+2);
  }
  expect((await runs()).map(one=>one.did)).toEqual([['comment'],['comment'],['mention','comment']]);
  // Nor does a due date set in that Run set a person's rule's mention going when it comes due.
  expect((await call(admin.request,'POST',`boards/${board}/rules`,{name:'Due soon',trigger:{kind:'due',amount:1,unit:'days',zone:'UTC'},actions:[{do:'mention',agent:tala.id,text:'take this'},{do:'comment',text:'Due soon'}]})).status).toBe(201);
  expect((await tool(request,sami,'PATCH',`cards/${card}`,{dates:{start:null,due:new Date(Date.now()+12*3600000).toISOString(),repeat:null,reminder:null}},{'x-gtmworks-session':session})).status).toBe(200);
  await expect.poll(async()=>(await runs()).map(one=>one.did),{timeout:20000}).toEqual([['comment'],['comment'],['comment'],['mention','comment']]);
  expect(await runsOf(card)).toEqual([sami.id]);
 } finally { await admin.context.close(); }
});

test('a rule that names an Agent not on the board, or another board, is refused as it is saved, and one of which that comes true later fails with why and changes nothing (#5563)',async({browser,request})=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'manager@example.com');
 try {
  const {board,lists}=await boardWith(admin.request,'Own board',['Doing','Review'],[nour,sami]), other=await boardWith(admin.request,'Another',['Inbox'],[nour]);
  for(const one of [board,other.board]) expect((await manages(admin.request,one,nour,true)).status).toBe(200);
  const make=(name:string,actions:unknown[])=>tool(request,nour,'POST',`boards/${board}/rules`,{name,trigger:button,actions});
  expect(await make('Tala',[{do:'mention',agent:tala.id,text:'hi'}])).toEqual({status:400,body:{error:'agentNotOnBoard'}});
  // It manages the other board too, and still no rule of this one reaches it.
  for(const act of [{do:'move',list:other.lists.Inbox,board:other.board,at:'top'},{do:'copy',list:other.lists.Inbox,board:other.board,at:'top'}])
   expect((await make('Away',[act])).body.error,act.do).toBe('agentOtherBoard');
  expect((await make('Away',[{do:'move',list:other.lists.Inbox,at:'top'}])).body.error).toBe('listInvalid');

  const mention=(await make('Ask Sami',[{do:'move',list:lists.Review,at:'top'},{do:'mention',agent:sami.id,text:'hi'}])).body.id as string, move=(await make('Send',[{do:'complete',on:true},{do:'move',list:lists.Review,at:'top'}])).body.id as string;
  const card=await cardIn(admin.request,lists.Doing,'Post');
  const press=async(rule:string)=>(await call(admin.request,'POST',`rules/${rule}/press`,{card})).body;
  const seen=async()=>{ const {list,complete}=(await call(admin.request,'GET',`cards/${card}`)).body; return [list.id,complete,await runsOf(card)]; };
  // Sami taken off the board: the press fails with why, the card not moved and nobody asked.
  expect((await call(admin.request,'DELETE',`boards/${board}/members/${sami.id}`)).status).toBe(200);
  expect(await press(mention)).toMatchObject({outcome:'failed',why:'agentNotOnBoard',did:[]});
  expect(await seen()).toEqual([lists.Doing,false,[]]);
  // Its list moved to another board by the Admin: the same.
  expect((await call(admin.request,'PATCH',`lists/${lists.Review}`,{board:other.board,position:1})).status).toBe(200);
  expect(await press(move)).toMatchObject({outcome:'failed',did:[]});
  expect(await seen()).toEqual([lists.Doing,false,[]]);
  const [last]=await logOf(admin.request,board);
  expect([last.outcome,Boolean(last.why)]).toEqual(['failed',true]);
 } finally { await admin.context.close(); }
});

test('an Agent that manages the board changes, turns on, turns off and deletes only the rules it made, never a person\'s or another Agent\'s (#5563)',async({browser,request})=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'manager@example.com');
 try {
  const {board,lists}=await boardWith(admin.request,'Whose rules',['Doing','Done'],[nour,sami]);
  for(const agent of [nour,sami]) expect((await manages(admin.request,board,agent,true)).status).toBe(200);
  const asked=(name:string)=>({name,trigger:button,actions:[{do:'complete',on:true}]});
  const people=(await call(admin.request,'POST',`boards/${board}/rules`,asked('A person\'s'))).body.id as string, off=(await call(admin.request,'POST',`boards/${board}/rules`,{...asked('A person\'s, off'),enabled:false})).body.id as string;
  const samis=(await tool(request,sami,'POST',`boards/${board}/rules`,asked('Sami\'s'))).body.id as string, samisOff=(await tool(request,sami,'POST',`boards/${board}/rules`,{...asked('Sami\'s, off'),enabled:false})).body.id as string;
  const was=await rulesOf(admin.request,board);
  for(const [on,isOff] of [[people,off],[samis,samisOff]]) for(const [method,rule,body] of [['PATCH',on,{name:'Taken'}],['PATCH',on,{trigger:button,actions:[{do:'join'}]}],['PATCH',on,{enabled:false}],['PATCH',isOff,{enabled:true}],['DELETE',on,undefined]] as const)
   expect(await tool(request,nour,method,`rules/${rule}`,body),`${method} ${JSON.stringify(body)}`).toEqual({status:403,body:{error:'ruleNotYours'}});
  // It reads them, and they stay as they were.
  expect(((await tool(request,nour,'GET',`boards/${board}/rules`)).body.rules as Rule[]).map(rule=>rule.name)).toEqual(was.map(rule=>rule.name));
  expect(await rulesOf(admin.request,board)).toEqual(was);

  // A person's rule runs as it did, and is not stopped as the Agent's are: its log names its own maker.
  const heard=(await call(admin.request,'POST',`boards/${board}/rules`,{name:'Close it',trigger:{kind:'card',event:'added',list:lists.Done},actions:[{do:'complete',on:true}]})).body.id as string;
  for(const agent of [nour,sami]) expect((await manages(admin.request,board,agent,false)).status).toBe(200);
  expect((await rulesOf(admin.request,board)).map(rule=>[rule.name,rule.stopped])).toEqual([['A person\'s',null],['A person\'s, off',null],['Sami\'s','agentNotManager'],['Sami\'s, off',null],['Close it',null]]);
  const card=await cardIn(admin.request,lists.Doing,'Post');
  expect((await call(admin.request,'PATCH',`cards/${card}`,{list:lists.Done,position:1})).status).toBe(200);
  await expect.poll(async()=>(await logOf(admin.request,board)).filter(one=>one.rule===heard).map(one=>[one.outcome,one.maker]),{timeout:20000}).toEqual([['done','مدير']]);
  expect((await call(admin.request,'GET',`cards/${card}`)).body.complete).toBe(true);
 } finally { await admin.context.close(); }
});

test('taken back between two calls the second is refused, and so is one that was waiting for the board\'s lock (#5563)',async({browser,request})=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'manager@example.com');
 try {
  const {board,lists}=await boardWith(admin.request,'Between calls',['Doing'],[nour]);
  expect((await manages(admin.request,board,nour,true)).status).toBe(200);
  const add=(name:string)=>tool(request,nour,'POST',`boards/${board}/lists`,{name});
  expect((await add('First')).status).toBe(201);
  expect((await manages(admin.request,board,nour,false)).status).toBe(200);
  expect(await add('Second')).toEqual(missing);
  // Each kind of act waits for the board, is let go once it was taken back, and is refused.
  for(const [method,path,body] of [['POST',`boards/${board}/lists`,{name:'Third'}],['PATCH',`lists/${lists.Doing}`,{name:'Third'}],['PATCH',`boards/${board}`,{name:'Third'}],
   ['POST',`boards/${board}/rules`,{name:'Third',trigger:button,actions:[{do:'complete',on:true}]}]] as const) {
   expect((await manages(admin.request,board,nour,true)).status).toBe(200);
   expect(await laneWaits(`select id from plan_board.boards where id='${board}' for update`,()=>tool(request,nour,method,path,body),
    run=>run(`update plan_board.members set manages_since=null,manages_by=null where board_id='${board}' and person_id='${nour.id}'`)),`${method} ${path}`).toEqual(missing);
  }
  // A list moved meanwhile to a board the Agent only works on: the permission read is not that board's.
  const other=await boardWith(admin.request,'Moved to',['There'],[nour]);
  expect((await manages(admin.request,board,nour,true)).status).toBe(200);
  const gone=(await add('Going')).body.id as string;
  expect(await laneWaits(`select id from plan_board.boards where id='${board}' for update`,()=>tool(request,nour,'PATCH',`lists/${gone}`,{name:'Third'}),
   run=>run(`update plan_board.lists set board_id='${other.board}' where id='${gone}'`))).toEqual({status:409,body:{error:'changed'}});
  // What its rule asked of another Agent is withdrawn too, while no Run has started on it: asked in the moment the
  // take-back waits for the board, so the worker has no time to start it first.
  expect((await laneWaits(`select id from plan_board.boards where id='${board}' for update; insert into public.plan_board_mentions(company_id,board_id,card_id,comment_id,agent_id,asked_by_agent,started_at,session,run,input,profile)
   select '${company}','${board}',gen_random_uuid(),gen_random_uuid(),'${sami.id}','${nour.id}',null,null,null,null,null`,()=>manages(admin.request,board,nour,false))).status).toBe(200);
  expect(await laneRowsAsync(`select withdrawn_at is not null as withdrawn from public.plan_board_mentions where board_id='${board}'`)).toEqual([{withdrawn:true}]);
  const read=(await call(admin.request,'GET',`boards/${board}`)).body;
  expect([read.name,read.lists.map((list:{name:string})=>list.name),await rulesOf(admin.request,board)]).toEqual(['Between calls',['Doing','First'],[]]);
 } finally { await admin.context.close(); }
});

test('taken back with a scheduled rule due, a card event unread and a button on an open page, none of the three changes anything, each says why it stopped, and giving it again starts none (#5563)',async({browser,request})=>{
 test.setTimeout(180000);
 const admin=await signedIn(browser,'manager@example.com');
 try {
  const {board,lists}=await boardWith(admin.request,'All three',['Doing','Review','Weekly'],[nour]);
  expect((await manages(admin.request,board,nour,true)).status).toBe(200);
  const make=async(name:string,trigger:unknown)=>{ const made=await tool(request,nour,'POST',`boards/${board}/rules`,{name,trigger,actions:[{do:'comment',text:`By ${name}`}]}); expect(made.status,JSON.stringify(made.body)).toBe(201); return made.body.id as string; };
  const scheduled=await make('Scheduled',{kind:'schedule',every:'day',time:'09:00',zone:'UTC',list:lists.Weekly}), event=await make('Event',{kind:'card',event:'added',list:lists.Review}), pressed=await make('Pressed',button);
  const weekly=await cardIn(admin.request,lists.Weekly,'Weekly post'), card=await cardIn(admin.request,lists.Doing,'Post');
  // An open page the news has not reached: its live stream stays silent, so the button stands there as it was drawn.
  await admin.page.routeWebSocket(()=>true,()=>{});
  await admin.page.goto(`${frame}/c/${card}`);
  const onCard=admin.inner.locator(`#button-${pressed}`);
  await expect(onCard).toBeVisible();
  // The passes that would run the scheduled rule and the event's are held where each asks for its run; both come due.
  const running=(rule:string,at='')=>`select pg_advisory_xact_lock(hashtext('plan_board.rule_run'),hashtext('${rule}:${at}'))`;
  await laneHeld(`${running(scheduled)};${running(event,card)}`,async held=>{
   await query(`update plan_board.rules set next_at=now()-interval '1 second' where id='${scheduled}'`);
   expect((await call(admin.request,'PATCH',`cards/${card}`,{list:lists.Review,position:1})).status).toBe(200);
   await expect.poll(async()=>(await laneRowsAsync<{n:number}>(`select count(*)::int as n from pg_stat_activity where ${held.pid}=any(pg_blocking_pids(pid))`))[0].n,{timeout:20000}).toBeGreaterThan(0);
   expect((await manages(admin.request,board,nour,false)).body.manages).toBe(false);
  });
  // The button pressed on the page open since before.
  await onCard.click();
  await expect(admin.inner.locator('.button-said,.notice').first()).toContainText(en.buttonOff);
  const runs=await logOf(admin.request,board);
  expect(runs.map(one=>[one.rule,one.outcome,one.why]).sort()).toEqual([scheduled,event,pressed].map(rule=>[rule,'stopped','agentNotManager']).sort());
  expect((await rulesOf(admin.request,board)).map(rule=>[rule.id,rule.stopped])).toEqual([scheduled,event,pressed].map(rule=>[rule,'agentNotManager']));
  for(const one of [weekly,card]) expect((await call(admin.request,'GET',`cards/${one}/history`)).body.comments).toEqual([]);
  expect((await activityOf(admin.request,board)).filter(one=>one.kind==='rule.stopped').map(one=>one.after?.why)).toEqual(['agentNotManager','agentNotManager','agentNotManager']);

  // Given again, none starts by itself: an event it hears, its time come, and its button pressed do nothing.
  expect((await manages(admin.request,board,nour,true)).status).toBe(200);
  const control=(await call(admin.request,'POST',`boards/${board}/rules`,{name:'Control',trigger:{kind:'card',event:'added',list:lists.Review},actions:[{do:'complete',on:true}]})).body.id as string;
  await query(`update plan_board.rules set next_at=now()-interval '1 second' where id='${scheduled}'`);
  const second=await cardIn(admin.request,lists.Review,'Second');
  expect(await call(admin.request,'POST',`rules/${pressed}/press`,{card:second})).toEqual({status:409,body:{error:'buttonOff'}});
  await expect.poll(async()=>(await logOf(admin.request,board)).filter(one=>one.rule===control).length,{timeout:20000}).toBe(1);
  expect((await logOf(admin.request,board)).filter(one=>one.rule!==control)).toHaveLength(3);
  expect((await rulesOf(admin.request,board)).filter(rule=>rule.id!==control).map(rule=>rule.stopped)).toEqual(['agentNotManager','agentNotManager','agentNotManager']);

  // An Admin turns one on and becomes its maker: it runs as them from then on, and goes with the Agent no more.
  expect((await call(admin.request,'PATCH',`rules/${event}`,{enabled:true})).body).toMatchObject({stopped:null,maker:{id:people.manager}});
  expect((await manages(admin.request,board,nour,false)).status).toBe(200);
  const third=await cardIn(admin.request,lists.Review,'Third');
  await expect.poll(async()=>(await logOf(admin.request,board)).filter(one=>one.rule===event&&one.card===third).map(one=>[one.outcome,one.maker]),{timeout:20000}).toEqual([['done','مدير']]);
 } finally { await admin.context.close(); }
});

test('the Agent taken off the board, made an Observer or removed from the Company ends it the same way, and it does not come back with the Agent (#5563)',async({browser,request})=>{
 test.setTimeout(180000);
 const admin=await signedIn(browser,'manager@example.com');
 try {
  const ends:[string,(board:string)=>Promise<unknown>,((board:string)=>Promise<unknown>)|null,number][]=[
   ['taken off the board',board=>call(admin.request,'DELETE',`boards/${board}/members/${nour.id}`),board=>call(admin.request,'POST',`boards/${board}/members`,{agent:nour.id,role:'member'}),404],
   ['made an Observer',board=>call(admin.request,'PATCH',`boards/${board}/members/${nour.id}`,{role:'observer'}),board=>call(admin.request,'PATCH',`boards/${board}/members/${nour.id}`,{role:'member'}),403],
   ['removed from the Company',()=>query(`delete from public.hermes_agents where id='${nour.id}'`),null,403]];
  for(const [how,end,back,refused] of ends) {
   const {board,lists}=await boardWith(admin.request,`Ends: ${how}`,['Doing','Review'],[nour]);
   expect((await manages(admin.request,board,nour,true)).status).toBe(200);
   const made=(await tool(request,nour,'POST',`boards/${board}/rules`,{name:'On arrival',trigger:{kind:'card',event:'added',list:lists.Review},actions:[{do:'complete',on:true}]})).body.id as string;
   const pressed=(await tool(request,nour,'POST',`boards/${board}/rules`,{name:'Pressed',trigger:button,actions:[{do:'complete',on:true}]})).body.id as string;
   await end(board);
   const card=await cardIn(admin.request,lists.Review,'After');
   expect((await tool(request,nour,'POST',`boards/${board}/lists`,{name:'No'})).status,how).toBe(refused);
   const press=await call(admin.request,'POST',`rules/${pressed}/press`,{card});
   expect(press.status===409||press.body.outcome==='stopped',`${how}: ${JSON.stringify(press)}`).toBe(true);
   await expect.poll(async()=>(await rulesOf(admin.request,board)).map(rule=>rule.stopped),{message:how,timeout:20000}).toEqual(['agentNotManager','agentNotManager']);
   expect((await call(admin.request,'GET',`cards/${card}`)).body.complete,how).toBe(false);
   expect((await rulesOf(admin.request,board)).map(rule=>rule.id)).toEqual([made,pressed]);
   // The Agent back as a Member: without it, its rules still stopped. One removed from the Company never comes back: its
   // id is spent (adopt_engine_agents).
   if(!back) continue;
   await back(board);
   await expect.poll(async()=>(await tool(request,nour,'POST',`boards/${board}/lists`,{name:'No'})).body,{message:how,timeout:20000}).toEqual(missing.body);
   expect((await rulesOf(admin.request,board)).map(rule=>rule.stopped)).toEqual(['agentNotManager','agentNotManager']);
  }
 } finally { await agentsBack(); await admin.context.close(); }
});

/** The Share window opened, on a phone from the board's menu, and the Agent's permission there. */
async function shared(inner:FrameLocator,agent:Agent,phone:boolean) {
 if(phone) { await inner.locator('#board-menu-button').click(); await inner.locator('#menu-share').click(); }
 else await inner.locator('#share-button').click();
 const row=inner.locator(`#managing-${agent.id}`);
 await expect(row).toBeVisible();
 return {row,panel:inner.locator(`#managing-panel-${agent.id}`),set:inner.locator(`#managing-set-${agent.id}`)};
}
for(const viewport of [{width:1440,height:900},{width:390,height:844}]) test(`at ${viewport.width} px an Admin reads what "Manage this board" allows, gives it and takes it back by keyboard, and a stopped rule says why (#5563)`,async({browser,request},testInfo)=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'manager@example.com',viewport);
 const shot=async(name:string)=>{ await admin.page.screenshot({path:testInfo.outputPath(`${name}-${viewport.width}.png`)}); };
 try {
  const {board,lists}=await boardWith(admin.request,'خطة إطلاق Spring launch',['أفكار','Ready to post'],[long,nour]);
  await admin.page.goto(`${frame}/b/${board}`);
  const {inner,page}=admin, {row,panel,set}=await shared(inner,long,viewport.width<400);
  // Off for every Agent; read before it is turned on: what it allows and what it does not.
  for(const one of [long,nour]) await expect(inner.locator(`#managing-${one.id}`)).toHaveText(new RegExp(`${en.managing}\\s*${en.settingOff}`));
  await row.focus();
  await page.keyboard.press('Enter');
  await expect(row).toHaveAttribute('aria-expanded','true');
  for(const said of [en.managingAllows,en.managingLists,en.managingRules,en.managingShown,en.managingRefuses,en.managingNotPeople,en.managingNotOthers,en.managingNotLists]) await expect(panel).toContainText(said);
  await shot('manage-off');
  await expect(row).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(set).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(row).toHaveText(new RegExp(`${en.managing}\\s*${en.settingOn}`));
  await expect(panel).toContainText(/Given by مدير/);
  await expect(panel).toContainText(en.managingEnds);
  await expect(inner.locator(`#managing-${nour.id}`)).toHaveAttribute('data-manages','false');
  // Nothing of the row runs out of the window, long name and all.
  expect(await inner.locator('#share').evaluate(dialog=>dialog.scrollWidth-dialog.clientWidth)).toBeLessThanOrEqual(0);
  await shot('manage-on');

  // The Agent shapes the board, seen on the page open here.
  expect((await tool(request,long,'POST',`boards/${board}/lists`,{name:'قيد المراجعة Review'})).status).toBe(201);
  expect((await tool(request,long,'POST',`boards/${board}/rules`,{name:'أرسل للمراجعة Send to review',trigger:button,actions:[{do:'move',list:lists['Ready to post'],at:'top'}]})).status).toBe(201);
  await set.focus();
  await page.keyboard.press('Enter');
  await expect(row).toHaveText(new RegExp(`${en.managing}\\s*${en.settingOff}`));
  await expect(set).toHaveText(fill(en.managingGive,long.name));
  await page.keyboard.press('Escape');
  await expect(inner.locator('#share')).toBeHidden();
  await expect(inner.locator('.list')).toHaveCount(3);

  // The Agent's button is on the board's Automation, stopped, with why.
  if(viewport.width>400) await inner.locator('#automation-button').click();
  else { await inner.locator('#board-menu-button').click(); await inner.locator('#menu-automation').click(); }
  await inner.locator('[data-auv="cardBtns"]').click();
  const stopped=inner.locator('.rule[data-state="stopped"]');
  await expect(stopped.locator('.rule-stopped')).toHaveText(en.ruleStoppedManages);
  await expect(stopped).toContainText('أرسل للمراجعة Send to review');
  await shot('rule-stopped');
  await inner.locator('[data-auv="activity"]').click();
  await expect(inner.locator('#automation-panel')).toContainText(en.ruleNoLongerManages);
  // What the rule did reads as lines of words, a long maker's name beside it and all.
  expect((await inner.locator('.rule-log li p').first().boundingBox())!.width).toBeGreaterThan(180);
  await shot('rule-log');
 } finally { await admin.context.close(); }
});
