import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { test, expect, freshSeed, laneRowsAsync, laneRunAsync as query } from './fresh-seed';
import type { APIRequestContext, Browser } from '@playwright/test';
import { laneHermes } from './lane-hermes';
import { planBoardHostOf, planBoardKey } from './lane.mjs';
import { signIn } from './sign-in';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// #3421 (spec #3414, ADR 0068): a board's Admin adds a Company Agent to a Plan board as a Member or an Observer, and the
// Agent works its cards as itself with the plugin's member tools (lib/engine/gtmworks-plugin/board.py), which call
// gtmworks's route for them (app/api/plan-board/member, lib/plan-board-member-agent.mjs) with the Company's one Engine key
// and the profile they run in. Here the spec plays the plugin: it calls that route as the Engine does. Invariants 1 to 8
// of the spec are each a test below; the pull request says which line each one fails on when it is put back.
// tests/plugin-plan-member.test.mjs proves the plugin's side, tests/plan-board-member-agents.test.mjs the route's.
const people={omar:'20000000-0000-0000-0000-000000000001',manager:'20000000-0000-0000-0000-000000000002',reviewer:'20000000-0000-0000-0000-000000000003'};
const company='10000000-0000-0000-0000-000000000001';
const agentOf=(n:number,name:string)=>{ const id=`a3421000-0000-4000-8000-00000000000${n}`; return {id,name,profile:`ag-${id.replaceAll('-','')}`}; };
const nour=agentOf(1,'Nour'), sami=agentOf(2,'Sami'), tala=agentOf(3,'Tala');
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const {en,ar}=cataloguesOf('addons/plan-board/messages');
type Agent=typeof nour;
type Entry={kind:string,card:string|null,person:{id:string,name?:string},rule:{id:string}|null,before:Record<string,unknown>|null,after:Record<string,unknown>|null};

let fake:Awaited<ReturnType<typeof laneHermes>>;
// The gate's headers, read as the Add-on's own module: a static import would have Playwright compile contract.mjs to
// CommonJS, which another spec's native import of the Add-on's modules then could not read (plan-board-email.spec.ts).
let agentRole:typeof import('../addons/plan-board/contract.mjs').agentRole;
let gateHeaders:typeof import('../addons/plan-board/contract.mjs').gateHeaders;
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 ({agentRole,gateHeaders}=await import(pathToFileURL(resolve('addons/plan-board/contract.mjs')).href) as typeof import('../addons/plan-board/contract.mjs'));
 fake=await laneHermes();
 for(const one of [nour,sami,tala]) fake.settings.profiles.set(one.profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await agentsBack();
});
test.afterAll(async()=>{ await fake?.close(); });
/** The three Agents in the Company and the Manager's picks of them, put back after a case deletes one. */
async function agentsBack() {
 await query([nour,sami,tala].map(one=>`insert into public.hermes_agents(id,company_id,name,is_default,profile) values ('${one.id}','${company}','${one.name}',false,'${one.profile}') on conflict (id) do nothing;`).join('\n')
  // The Manager, who adds them below, is shown them, as an Administrator picks Agents for a Member (ADR 0033 item 5).
  +[nour,sami,tala].map(one=>`\ninsert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${people.manager}','${one.id}') on conflict do nothing;`).join('')
  +`\nupdate public.agent_looks set picked_colour='teal' where agent_id='${nour.id}';`);
}

async function signedIn(browser:Browser,email:string,path=frame) {
 const context=await browser.newContext({viewport:{width:1280,height:900}});
 const page=await context.newPage();
 await signIn(page,email,path);
 return {context,page,request:page.request};
}
function read(text:string) { try { return text?JSON.parse(text):null; } catch { return text; } }
/** One call of the Add-on's API through the gate, as a person's page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 return {status:answer.status(),body:read(await answer.text())};
}
/** One call of the member tools' route, as the plugin makes it from the Engine: the Company key and the profile alone. */
async function tool(request:APIRequestContext,agent:Agent,method:string,path:string,body?:unknown,headers:Record<string,string>={}) {
 const answer=await request.fetch(`/api/plan-board/member/${path}`,{method,headers:{authorization:`Bearer ${fake.settings.key}`,'x-gtmworks-profile':agent.profile,
  ...(body===undefined?{}:{'content-type':'application/json'}),...headers},data:body===undefined?undefined:JSON.stringify(body)});
 return {status:answer.status(),body:read(await answer.text())};
}
const turnedOn=async()=>String((await laneRowsAsync<{at:string}>(`select to_char(changed_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at from public.company_addons where company_id='${company}' and addon='plan-board'`))[0].at);
/**
 * A write that already passed the gate and reaches the Add-on now (Invariant 1): the headers the member route forwards
 * (lib/plan-board-member-agent.mjs), with the turn-on the gate read then.
 */
async function pastGate(agent:Agent,method:string,path:string,body:unknown,onSince:string) {
 const answer=await fetch(`http://${planBoardHostOf()}:8644/api/${path}`,{method,headers:{[gateHeaders.key]:planBoardKey,[gateHeaders.person]:agent.id,[gateHeaders.company]:company,
  [gateHeaders.role]:agentRole,[gateHeaders.agent]:agent.id,[gateHeaders.language]:'en',[gateHeaders.theme]:'device',[gateHeaders.prefix]:addon,[gateHeaders.onSince]:onSince,
  'content-type':'application/json'},body:JSON.stringify(body)});
 return {status:answer.status,body:read(await answer.text())};
}
const listOf=async(request:APIRequestContext,card:string)=>(await call(request,'GET',`cards/${card}`)).body.list.id as string;
const activityOf=async(request:APIRequestContext,board:string)=>(await call(request,'GET',`boards/${board}/activity`)).body as Entry[];
const runsOf=async(card:string)=>(await laneRowsAsync<{n:number}>(`select count(*)::int as n from public.plan_board_mentions where card_id='${card}'`))[0].n;
const sessionOf=async(card:string,agent:Agent)=>{
 let session:string|null=null;
 await expect.poll(async()=>(session=(await laneRowsAsync<{session:string|null}>(`select session from public.plan_board_mentions where card_id='${card}' and agent_id='${agent.id}' order by asked_at desc limit 1`))[0]?.session??null),{timeout:45000}).not.toBeNull();
 return session as unknown as string;
};
/** A board made by `request`'s person, with lists by name, and Agents on it with their roles. */
async function boardWith(request:APIRequestContext,name:string,lists:string[],agents:[Agent,'member'|'observer'][]=[],visibility='private') {
 const board=(await call(request,'POST','boards',{name,visibility})).body.id as string;
 const ids:Record<string,string>={};
 for(const list of lists) ids[list]=(await call(request,'POST',`boards/${board}/lists`,{name:list})).body.id as string;
 for(const [agent,role] of agents) expect((await call(request,'POST',`boards/${board}/members`,{agent:agent.id,role})).status).toBe(201);
 return {board,lists:ids};
}

test('Invariant 1, reach ends with membership: a removed or deleted Agent, or a Plan board turned off, writes nothing, a call already past the gate included',async({browser,request})=>{
 test.setTimeout(180000);
 const admin=await signedIn(browser,'manager@example.com');
 try {
  const {board,lists}=await boardWith(admin.request,'Reach ends',['Doing','Done'],[[nour,'member'],[tala,'member']]);
  const card=(await call(admin.request,'POST',`lists/${lists.Doing}/cards`,{name:'Draft'})).body.id as string;
  const move=(agent:Agent,to:string)=>tool(request,agent,'POST',`cards/${card}/move`,{list:to});
  // Control: a member Agent's move goes through, and one let through the gate a moment before is written too.
  expect((await move(nour,lists.Done)).status).toBe(200);
  expect(await listOf(admin.request,card)).toBe(lists.Done);
  const since=await turnedOn();
  expect((await pastGate(nour,'POST',`agent/cards/${card}/move`,{list:lists.Doing},since)).status).toBe(200);

  // Removed from the board: removed, then the call → refused; past the gate, then removed, then the write → refused.
  expect((await call(admin.request,'DELETE',`boards/${board}/members/${nour.id}`)).status).toBe(200);
  expect(await move(nour,lists.Done)).toEqual({status:404,body:{error:'notFound'}});
  expect((await pastGate(nour,'POST',`agent/cards/${card}/move`,{list:lists.Done},since)).status).toBe(404);
  expect((await pastGate(nour,'PATCH',`cards/${card}`,{name:'Renamed by a removed Agent'},since)).status).toBe(404);
  expect((await pastGate(nour,'POST',`cards/${card}/comments`,{body:'After removal'},since)).status).toBe(404);
  // Written, then removed: the write that came first stays, the one after is refused (above), and nothing else moved.
  expect(await listOf(admin.request,card)).toBe(lists.Doing);
  expect((await call(admin.request,'GET',`cards/${card}`)).body.name).toBe('Draft');

  // Deleted from the Company (gtmworks keeps no archived Agent: deleting is how an Agent ends, ADR 0068): through the
  // gate it is no Agent any more, and a write already past the gate is refused by the Add-on's own view of the Agents.
  expect((await move(tala,lists.Done)).status).toBe(200);
  await query(`delete from public.hermes_agents where id='${tala.id}'`);
  expect(await move(tala,lists.Doing)).toEqual({status:403,body:{error:'notAnAgent'}});
  expect((await pastGate(tala,'POST',`agent/cards/${card}/move`,{list:lists.Doing},since)).status).toBe(404);
  expect(await listOf(admin.request,card)).toBe(lists.Done);

  // The Plan board turned off: refused at the gate; a write let through before, under the turn-on it was let through
  // with, is refused by the Add-on even once the Plan board is on again (store/frame.mjs, plan_board_on).
  expect((await call(admin.request,'POST',`boards/${board}/members`,{agent:nour.id,role:'member'})).status).toBe(201);
  await query(`update public.company_addons set turned_on=false where company_id='${company}' and addon='plan-board'`);
  try { expect(await move(nour,lists.Doing)).toEqual({status:403,body:{error:'notAnAgent'}}); }
  finally { await query(`update public.company_addons set turned_on=true, changed_at=now() where company_id='${company}' and addon='plan-board'`); }
  expect((await pastGate(nour,'POST',`agent/cards/${card}/move`,{list:lists.Doing},since)).status).toBe(404);
  expect(await listOf(admin.request,card)).toBe(lists.Done);
  // Control again: on, and a member, the move goes through.
  expect((await move(nour,lists.Doing)).status).toBe(200);
 } finally { await agentsBack(); await admin.context.close(); }
});

test('Invariant 1, a mention\'s grant: an Agent mentioned on a board it is not on works for the Member only while it is the Company\'s',async({browser,request})=>{
 test.setTimeout(180000);
 const owner=await signedIn(browser,'omar@example.com');
 try {
  const {board,lists}=await boardWith(owner.request,'Grant ends',['Ideas']);
  const card=(await call(owner.request,'POST',`lists/${lists.Ideas}/cards`,{name:'Hook ideas'})).body.id as string;
  // Sami is on no board: the Owner's mention starts its Run, whose grant serves this card; the Run is kept working.
  fake.settings.planHold=true;
  expect((await call(owner.request,'POST',`cards/${card}/comments`,{body:`[@Sami](agent:${sami.id}) ideas please`})).status).toBe(201);
  await sessionOf(card,sami);
  const grant=await expect.poll(()=>fake.settings.planGrants.get(sami.profile)?.size??0,{timeout:45000}).toBeGreaterThan(0).then(()=>[...fake.settings.planGrants.get(sami.profile)!.values()][0].grant as string);
  const comment=(text:string)=>request.fetch('/api/plan-board/agent/comments',{method:'POST',headers:{authorization:`Bearer ${grant}`,'content-type':'application/json'},data:JSON.stringify({body:text,board,card})});
  // Control: while Sami is the Company's, the grant comments on the card.
  expect((await comment('Before deletion')).status()).toBe(201);
  // The Plan board turned off mid-Run: the grant reaches nothing while it is off.
  await query(`update public.company_addons set turned_on=false where company_id='${company}' and addon='plan-board'`);
  try { expect((await comment('While off')).status()).toBe(403); }
  finally { await query(`update public.company_addons set turned_on=true, changed_at=now() where company_id='${company}' and addon='plan-board'`); }
  // Deleted mid-Run: the grant reaches nothing at once.
  await query(`delete from public.hermes_agents where id='${sami.id}'`);
  expect((await comment('After deletion')).status()).toBe(403);
  const kept=((await call(owner.request,'GET',`cards/${card}/history`)).body.comments as Array<{body:string}>).map(one=>one.body);
  expect(kept).not.toContain('After deletion');
  expect(kept).not.toContain('While off');
 } finally {
  fake.settings.planHold=false; fake.settings.planRelease?.();
  await agentsBack();
  await owner.context.close();
 }
});

test('Invariant 2, reach is membership only: an Agent on one board reads and changes nothing on a Company or a public board it is not on',async({browser,request})=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'manager@example.com');
 try {
  await boardWith(admin.request,'Agent on A',['Doing'],[[nour,'member']]);
  for(const visibility of ['company','public']) {
   const {board,lists}=await boardWith(admin.request,`Open ${visibility}`,['Doing','Done'],[],visibility);
   expect((await call(admin.request,'PATCH',`boards/${board}`,{companyEditing:true})).status).toBe(200);
   const card=(await call(admin.request,'POST',`lists/${lists.Doing}/cards`,{name:'Open card'})).body.id as string;
   expect((await tool(request,nour,'GET',`boards/${board}`)).status).toBe(404);
   expect((await tool(request,nour,'GET',`cards/${card}`)).status).toBe(404);
   expect((await tool(request,nour,'POST',`cards/${card}/move`,{list:lists.Done})).status).toBe(404);
   expect((await tool(request,nour,'POST',`cards/${card}/comments`,{body:'Not mine'})).status).toBe(404);
   expect((await tool(request,nour,'POST',`lists/${lists.Doing}/cards`,{name:'Not mine',key:`open-${visibility}-0001`})).status).toBe(404);
   expect(await listOf(admin.request,card)).toBe(lists.Doing);
   // A person of the Company who is not on it does change it: the board is open, only not to an Agent.
   const reviewer=await signedIn(browser,'reviewer@example.com');
   try { expect((await call(reviewer.request,'PATCH',`cards/${card}`,{name:'Opened by a person'})).status).toBe(200); }
   finally { await reviewer.context.close(); }
  }
  // Its own boards are listed to it, the open ones it is not on are not.
  const listed=((await tool(request,nour,'GET','boards')).body as Array<{name:string}>).map(one=>one.name);
  expect(listed).toContain('Agent on A');
  expect(listed.filter(name=>name.startsWith('Open '))).toEqual([]);
 } finally { await admin.context.close(); }
});

test('Invariant 3, no unseen overwrite: a person\'s and an Agent\'s description saves, in both orders, never save over a newer text',async({browser,request})=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'manager@example.com');
 try {
  const {board,lists}=await boardWith(admin.request,'Descriptions',['Doing'],[[nour,'member']]);
  const card=(await call(admin.request,'POST',`lists/${lists.Doing}/cards`,{name:'Brief'})).body.id as string;
  const person=(description:string,opened:string)=>call(admin.request,'PATCH',`cards/${card}`,{description,opened});
  const agent=(description:string,opened:string)=>tool(request,nour,'PATCH',`cards/${card}`,{description,opened});
  // The Agent reads the card; it saves first; the person, who opened the empty text, is refused with the Agent's.
  expect((await tool(request,nour,'GET',`cards/${card}`)).body.card.description).toBe('');
  expect((await agent('Agent first','')).status).toBe(200);
  expect(await person('Person second','')).toEqual({status:409,body:{error:'descriptionChanged',description:'Agent first'}});
  // The person saves over the text they now hold; the Agent, which still holds the old one, is refused with it.
  expect((await person('Person, merged','Agent first')).status).toBe(200);
  expect(await agent('Agent again','Agent first')).toEqual({status:409,body:{error:'descriptionChanged',description:'Person, merged'}});
  // An Agent's save naming no text it read is refused before it is weighed.
  expect((await tool(request,nour,'PATCH',`cards/${card}`,{description:'Blind'})).body).toEqual({error:'openedMissing'});
  const described=(await activityOf(admin.request,board)).filter(entry=>entry.kind==='card.described').map(entry=>[entry.person.id,entry.after?.description]);
  expect(described.sort()).toEqual([[nour.id,'Agent first'],[people.manager,'Person, merged']].sort());
 } finally { await admin.context.close(); }
});

test('a person\'s description save over an Agent\'s newer text is refused, and the editor shows that text with the person\'s kept to save again',async({browser,request})=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'manager@example.com');
 try {
  const {lists}=await boardWith(admin.request,'Editor',['Doing'],[[nour,'member']]);
  const card=(await call(admin.request,'POST',`lists/${lists.Doing}/cards`,{name:'Brief'})).body.id as string;
  expect((await call(admin.request,'PATCH',`cards/${card}`,{description:'First'})).status).toBe(200);
  await admin.page.goto(`${frame}/c/${card}`);
  const inside=admin.page.frameLocator('iframe');
  await inside.locator('.edit-description').click();
  const area=inside.locator('.description-input');
  await area.fill('Mine');
  // The Agent saves while the person writes.
  expect((await tool(request,nour,'PATCH',`cards/${card}`,{description:'The Agent\'s',opened:'First'})).status).toBe(200);
  await inside.locator('[data-focus="description-save"]').click();
  await expect(inside.locator('.newer-description')).toContainText(en.descriptionNewer);
  await expect(inside.locator('.newer-description .markdown')).toHaveText('The Agent\'s');
  await expect(area).toHaveValue('Mine');
  expect((await call(admin.request,'GET',`cards/${card}`)).body.description).toBe('The Agent\'s');
  // Saved again, over the text now shown: the person's is kept.
  await inside.locator('[data-focus="description-save"]').click();
  await expect.poll(async()=>(await call(admin.request,'GET',`cards/${card}`)).body.description).toBe('Mine');
 } finally { await admin.context.close(); }
});

test('a description save that failed keeps the text it was opened on: saved again after a newer text came, it is refused, not put over it',async({browser,request})=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'manager@example.com');
 try {
  const {lists}=await boardWith(admin.request,'Retry',['Doing'],[[nour,'member']]);
  const card=(await call(admin.request,'POST',`lists/${lists.Doing}/cards`,{name:'Brief'})).body.id as string;
  expect((await call(admin.request,'PATCH',`cards/${card}`,{description:'First'})).status).toBe(200);
  await admin.page.goto(`${frame}/c/${card}`);
  const inside=admin.page.frameLocator('iframe');
  await inside.locator('.edit-description').click();
  await inside.locator('.description-input').fill('Mine');
  // The first save is lost on its way: the editor comes back with the person's text.
  let failed=0;
  await admin.context.route(url=>url.pathname.endsWith(`/api/cards/${card}`),async route=>{
   if(route.request().method()==='PATCH'&&failed++===0) await route.fulfill({status:500,contentType:'application/json',body:'{"error":"unavailable"}'});
   else await route.continue();
  });
  await inside.locator('[data-focus="description-save"]').click();
  await expect(inside.locator('.description-input')).toHaveValue('Mine');
  expect(failed).toBe(1);
  // The Agent saves meanwhile, and the page reads the card with the Agent's text.
  const reread=admin.page.waitForResponse(answer=>new URL(answer.url()).pathname.endsWith(`/api/cards/${card}/history`));
  expect((await tool(request,nour,'PATCH',`cards/${card}`,{description:'The Agent\'s',opened:'First'})).status).toBe(200);
  await reread;
  // Saved again: still the person's over "First", which is no longer the card's, so it is refused and the newer shown.
  await inside.locator('[data-focus="description-save"]').click();
  await expect(inside.locator('.newer-description .markdown')).toHaveText('The Agent\'s');
  await expect(inside.locator('.description-input')).toHaveValue('Mine');
  expect((await call(admin.request,'GET',`cards/${card}`)).body.description).toBe('The Agent\'s');
 } finally { await admin.context.close(); }
});

test('Invariant 4, role holds: an Observer Agent changes nothing, and a Member Agent never reaches the board\'s settings, members or rules',async({browser,request})=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'manager@example.com');
 try {
  const {board,lists}=await boardWith(admin.request,'Roles',['Doing','Done'],[[nour,'observer'],[sami,'member']]);
  const card=(await call(admin.request,'POST',`lists/${lists.Doing}/cards`,{name:'Card'})).body.id as string;
  const checklist=(await call(admin.request,'POST',`cards/${card}/checklists`,{name:'Steps'})).body.made.id as string;
  const item=(await call(admin.request,'POST',`checklists/${checklist}/items`,{name:'One'})).body.made.id as string;
  const label=(await call(admin.request,'GET',`boards/${board}`)).body.labels[0].id as string;
  // The Observer reads the board and the card.
  expect((await tool(request,nour,'GET',`boards/${board}`)).status).toBe(200);
  expect((await tool(request,nour,'GET',`cards/${card}`)).status).toBe(200);
  const writes:[string,string,unknown][]=[
   ['POST',`lists/${lists.Doing}/cards`,{name:'Made',key:'observer-make-01'}],['PATCH',`cards/${card}`,{name:'Renamed'}],
   ['POST',`cards/${card}/move`,{list:lists.Done}],['PATCH',`cards/${card}`,{archived:true}],['POST',`cards/${card}/labels`,{label}],
   ['POST',`cards/${card}/members`,{person:people.manager}],['PUT',`cards/${card}/cover`,{colour:'green'}],['POST',`cards/${card}/checklists`,{name:'More'}],
   ['POST',`checklists/${checklist}/items`,{name:'Two'}],['PATCH',`items/${item}`,{checked:true}],['DELETE',`items/${item}`,undefined],
   ['POST',`cards/${card}/comments`,{body:'Observed'}],['PATCH',`cards/${card}`,{description:'Observed',opened:''}],['PATCH',`cards/${card}`,{dates:{due:'2027-01-01T09:00:00Z'}}],
   ['DELETE',`cards/${card}/members/${people.manager}`,undefined],['DELETE',`cards/${card}/labels/${label}`,undefined],['DELETE',`cards/${card}/cover`,undefined],
  ];
  for(const [method,path,body] of writes) expect((await tool(request,nour,method,path,body)).status,`${method} ${path}`).toBe(403);
  // An attachment too: its file is refused with it.
  const attached=await request.fetch(`/api/plan-board/member/cards/${card}/attachments`,{method:'POST',data:Buffer.from('notes'),
   headers:{authorization:`Bearer ${fake.settings.key}`,'x-gtmworks-profile':nour.profile,'content-type':'text/plain','x-plan-board-upload':'notes.txt','x-plan-board-key':'observer-attach-1'}});
  expect(attached.status()).toBe(403);
  const after=(await call(admin.request,'GET',`cards/${card}`)).body;
  expect([after.name,after.list.id,after.labels,after.archived??false]).toEqual(['Card',lists.Doing,[],false]);
  // The Member Agent: the board's settings, its members and its rules are no tool's, and the Add-on's own routes refuse it.
  for(const [method,path,body] of [['PATCH',`boards/${board}`,{name:'Taken'}],['POST',`boards/${board}/members`,{person:people.reviewer,role:'member'}],
   ['DELETE',`boards/${board}/members/${people.manager}`,undefined],['POST',`boards/${board}/rules`,{name:'Mine',trigger:{kind:'card',event:'added',list:lists.Done},actions:[{do:'join'}]}],
   ['GET',`boards/${board}/rules`,undefined]] as [string,string,unknown][])
   expect((await tool(request,sami,method,path,body)).status,`${method} ${path}`).toBe(404);
  // And the Add-on itself refuses them to a member Agent let through its gate.
  const since=await turnedOn();
  for(const [method,path,body] of [['PATCH',`boards/${board}`,{name:'Taken'}],['POST',`boards/${board}/members`,{person:people.reviewer,role:'member'}],
   ['POST',`boards/${board}/rules`,{name:'Mine',trigger:{kind:'card',event:'added',list:lists.Done},actions:[{do:'join'}]}]] as [string,string,unknown][])
   expect((await pastGate(sami,method,path,body,since)).status,`${method} ${path}`).toBe(404);
  // An Agent is never made a board's Admin.
  expect(await call(admin.request,'PATCH',`boards/${board}/members/${sami.id}`,{role:'admin'})).toEqual({status:400,body:{error:'agentNotAdmin'}});
 } finally { await admin.context.close(); }
});

test('a rule\'s sender is anyone who reads the board: the Owner, Admin of every board with no member row, saves and turns on a rule by itself',async({browser})=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'manager@example.com');
 const owner=await signedIn(browser,'omar@example.com');
 try {
  const {board,lists}=await boardWith(admin.request,'Owner reads',['Doing'],[[nour,'member']]);
  expect((await laneRowsAsync<{n:number}>(`select count(*)::int as n from plan_board.members where board_id='${board}' and person_id='${people.omar}'`))[0].n).toBe(0);
  const made=await call(owner.request,'POST',`boards/${board}/rules`,{name:'Mine',trigger:{kind:'card',event:'added',list:lists.Doing,by:'me'},actions:[{do:'complete',on:true}]});
  expect([made.status,made.body.trigger?.by]).toEqual([201,people.omar]);
  expect((await call(owner.request,'PATCH',`rules/${made.body.id}`,{enabled:false})).status).toBe(200);
  expect((await call(owner.request,'PATCH',`rules/${made.body.id}`,{enabled:true})).status).toBe(200);
  // An Agent is a sender only as a member: one not on the board is refused.
  const off=await call(admin.request,'POST',`boards/${board}/rules`,{name:'Sami',trigger:{kind:'card',event:'added',list:lists.Doing,by:sami.id},actions:[{do:'complete',on:true}]});
  expect([off.status,off.body.error]).toEqual([400,'personInvalid']);
 } finally { await owner.context.close(); await admin.context.close(); }
});

test('Invariant 5, the move-back rule holds and keeps its owner: an Agent\'s move into Review done is put back; after another Admin\'s edit, the owner\'s own move stays',async({browser,request})=>{
 test.setTimeout(180000);
 const owner=await signedIn(browser,'omar@example.com');
 const admin=await signedIn(browser,'manager@example.com');
 try {
  const {board,lists}=await boardWith(owner.request,'Review',['Review','Review done','Parked'],[[nour,'member']]);
  expect((await call(owner.request,'POST',`boards/${board}/members`,{person:people.manager,role:'admin'})).status).toBe(201);
  // "Anyone except me", as the rule editor sends it, names Omar's own id.
  const rule=(await call(owner.request,'POST',`boards/${board}/rules`,{name:'Only I approve',trigger:{kind:'card',event:'added',list:lists['Review done'],by:`except:${people.omar}`},actions:[{do:'move',list:lists.Review,at:'top'}]})).body;
  expect(rule.trigger.by).toBe(`except:${people.omar}`);
  // "By me" is stored as its maker's id, so another Admin's edit below keeps it Omar's.
  const mine=(await call(owner.request,'POST',`boards/${board}/rules`,{name:'Mine',trigger:{kind:'card',event:'added',list:lists.Parked,by:'me'},actions:[{do:'complete',on:true}]})).body;
  expect(mine.trigger.by).toBe(people.omar);
  const logOf=async()=>(await call(owner.request,'GET',`boards/${board}/rules/log`)).body as Array<{card:string}>;
  const card=(await call(owner.request,'POST',`lists/${lists.Review}/cards`,{name:'Post'})).body.id as string;
  expect((await tool(request,nour,'POST',`cards/${card}/move`,{list:lists['Review done']})).status).toBe(200);
  await expect.poll(async()=>(await logOf()).filter(one=>one.card===card).length,{timeout:20000}).toBe(1);
  expect(await listOf(owner.request,card)).toBe(lists.Review);
  const moves=(await activityOf(owner.request,board)).filter(entry=>entry.card===card&&entry.kind==='card.moved');
  expect(moves.map(entry=>[entry.person.id,Boolean(entry.rule)])).toEqual([[people.omar,true],[nour.id,false]]);
  // Another Admin edits the rule: its "except" still names Omar.
  expect((await call(admin.request,'PATCH',`rules/${rule.id}`,{name:'Only Omar approves'})).status).toBe(200);
  expect((await call(admin.request,'PATCH',`rules/${mine.id}`,{name:'Omar\'s'})).status).toBe(200);
  const rules=(await call(owner.request,'GET',`boards/${board}/rules`)).body.rules as Array<{id:string,trigger:{by:string}}>;
  expect(rules.find(one=>one.id===rule.id)!.trigger.by).toBe(`except:${people.omar}`);
  expect(rules.find(one=>one.id===mine.id)!.trigger.by).toBe(people.omar);
  // Omar's own move stays; the Agent's, after it, is put back, so the pass that saw Omar's move has run.
  expect((await call(owner.request,'PATCH',`cards/${card}`,{list:lists['Review done'],position:1})).status).toBe(200);
  const other=(await call(owner.request,'POST',`lists/${lists.Review}/cards`,{name:'Other'})).body.id as string;
  expect((await tool(request,nour,'POST',`cards/${other}/move`,{list:lists['Review done']})).status).toBe(200);
  await expect.poll(async()=>(await logOf()).filter(one=>one.card===other).length,{timeout:20000}).toBe(1);
  expect(await listOf(owner.request,card)).toBe(lists['Review done']);
  expect((await logOf()).filter(one=>one.card===card)).toHaveLength(1);
 } finally { await Promise.all([owner.context.close(),admin.context.close()]); }
});

test('Invariant 6, no rule loop: an act in a Run a rule\'s mention started sets no rule\'s mention going, that rule\'s or another\'s',async({browser,request})=>{
 test.setTimeout(240000);
 const owner=await signedIn(browser,'omar@example.com');
 try {
  const {board,lists}=await boardWith(owner.request,'No loop',['Doing','X','Y'],[[nour,'member'],[sami,'member']]);
  const make=(name:string,list:string,agent:Agent)=>call(owner.request,'POST',`boards/${board}/rules`,{name,trigger:{kind:'card',event:'added',list},actions:[{do:'mention',agent:agent.id,text:'take this'},{do:'comment',text:`Into ${name}`}]});
  expect((await make('X',lists.X,nour)).status).toBe(201);
  const logOf=async()=>(await call(owner.request,'GET',`boards/${board}/rules/log`)).body as Array<{card:string,did:string[]}>;
  const card=(await call(owner.request,'POST',`lists/${lists.Doing}/cards`,{name:'Loop'})).body.id as string;
  // The person's move into X: one Run of Nour; Nour, in that Run, moves the card out and into X again.
  expect((await call(owner.request,'PATCH',`cards/${card}`,{list:lists.X,position:1})).status).toBe(200);
  const session=await sessionOf(card,nour);
  expect(await runsOf(card)).toBe(1);
  const asNour=(body:unknown)=>tool(request,nour,'POST',`cards/${card}/move`,body,{'x-gtmworks-session':session});
  expect((await asNour({list:lists.Doing})).status).toBe(200);
  expect((await asNour({list:lists.X})).status).toBe(200);
  // The rule's other action still runs for the Agent's move; its mention does not.
  await expect.poll(async()=>(await logOf()).filter(one=>one.card===card).length,{timeout:20000}).toBe(2);
  expect((await logOf()).find(one=>one.card===card)!.did).toEqual(['comment']);
  expect(await runsOf(card)).toBe(1);

  // Two rules, X mentions Nour and Y mentions Sami, each Agent moving the card to the other's list: one Run after the
  // first move, whatever the Agents then do.
  expect((await make('Y',lists.Y,sami)).status).toBe(201);
  const second=(await call(owner.request,'POST',`lists/${lists.Doing}/cards`,{name:'Ping-pong'})).body.id as string;
  expect((await call(owner.request,'PATCH',`cards/${second}`,{list:lists.X,position:1})).status).toBe(200);
  const nourSession=await sessionOf(second,nour);
  expect((await tool(request,nour,'POST',`cards/${second}/move`,{list:lists.Y},{'x-gtmworks-session':nourSession})).status).toBe(200);
  await expect.poll(async()=>(await logOf()).filter(one=>one.card===second).length,{timeout:20000}).toBe(2);
  expect(await runsOf(second)).toBe(1);
  // An Agent's comment mentioning another Agent starts no Run either.
  expect((await tool(request,nour,'POST',`cards/${second}/comments`,{body:`[@Sami](agent:${sami.id}) over to you`})).status).toBe(201);
  expect(await runsOf(second)).toBe(1);
 } finally { await owner.context.close(); }
});

test('Invariant 6, through a grant: a member Agent a rule mentioned answers by its grant, and no rule mentions or asks an Agent again',async({browser,request})=>{
 test.setTimeout(240000);
 const owner=await signedIn(browser,'omar@example.com');
 try {
  const {board,lists}=await boardWith(owner.request,'No loop by grant',['Doing'],[[nour,'member'],[sami,'member']]);
  const rule=(name:string,actions:unknown[])=>call(owner.request,'POST',`boards/${board}/rules`,{name,trigger:{kind:'card',event:'commentPosted',list:null},actions});
  expect((await rule('Ask Nour',[{do:'mention',agent:nour.id,text:'take this'},{do:'comment',text:'noted'}])).status).toBe(201);
  const card=(await call(owner.request,'POST',`lists/${lists.Doing}/cards`,{name:'By grant'})).body.id as string;
  const askedOf=async(agent:Agent)=>(await laneRowsAsync<{n:number}>(`select count(*)::int as n from public.plan_board_mentions where card_id='${card}' and agent_id='${agent.id}'`))[0].n;
  const logOf=async()=>((await call(owner.request,'GET',`boards/${board}/rules/log`)).body as Array<{card:string,did:string[]}>).filter(one=>one.card===card);
  // The person's comment: the rule mentions Nour, whose Run is kept working so its grant lasts.
  fake.settings.planHold=true;
  expect((await call(owner.request,'POST',`cards/${card}/comments`,{body:'Over to the team'})).status).toBe(201);
  await sessionOf(card,nour);
  const grant=await expect.poll(()=>[...(fake.settings.planGrants.get(nour.profile)?.values()??[])].find(one=>one.card===card)?.grant??null,{timeout:45000}).not.toBeNull()
   .then(()=>[...fake.settings.planGrants.get(nour.profile)!.values()].find(one=>one.card===card)!.grant as string);
  // A second rule, whose plain comment names Sami.
  expect((await rule('Name Sami',[{do:'comment',text:`[@Sami](agent:${sami.id}) have a look`}])).status).toBe(201);
  // Nour answers by its grant, as itself on its own board: in the rule's Run, so the first rule comments without its
  // mention, and the second's comment keeps Sami's name and asks Sami nothing.
  const answered=await request.fetch('/api/plan-board/agent/comments',{method:'POST',headers:{authorization:`Bearer ${grant}`,'content-type':'application/json'},data:JSON.stringify({body:'On it.',board,card})});
  expect(answered.status()).toBe(201);
  await expect.poll(async()=>(await logOf()).length,{timeout:20000}).toBe(3);
  expect((await logOf()).map(one=>one.did).sort()).toEqual([['comment'],['comment'],['mention','comment']].sort());
  expect([await askedOf(nour),await askedOf(sami)]).toEqual([1,0]);
  const said=((await call(owner.request,'GET',`cards/${card}/history`)).body.comments as Array<{body:string}>).map(one=>one.body);
  expect(said).toContain(`[@Sami](agent:${sami.id}) have a look`);
 } finally { fake.settings.planHold=false; fake.settings.planRelease?.(); await owner.context.close(); }
});

test('Invariant 7, one card per retry: the same make-card sent again before its answer came, and after, leaves one card',async({browser,request})=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'manager@example.com');
 try {
  const {board,lists}=await boardWith(admin.request,'Retries',['Doing'],[[nour,'member']]);
  const make=()=>tool(request,nour,'POST',`lists/${lists.Doing}/cards`,{name:'Once',key:'retry-key-0001'});
  // The first's answer is not back when the retry goes (the tool's timeout passed): both wait on one key.
  const [first,again]=await Promise.all([make(),make()]);
  const late=await make();
  const ids=new Set([first.body.id,again.body.id,late.body.id]);
  expect(ids.size).toBe(1);
  expect([first.status,again.status].sort()).toEqual([200,201]);
  expect([late.status,late.body.repeated]).toEqual([200,true]);
  const cards=(await call(admin.request,'GET',`boards/${board}`)).body.lists.find((one:{id:string})=>one.id===lists.Doing).cards as Array<{name:string}>;
  expect(cards.map(one=>one.name)).toEqual(['Once']);
  // Another key makes another card; the same key sent with other words answers the first card, made once.
  expect((await tool(request,nour,'POST',`lists/${lists.Doing}/cards`,{name:'Twice',key:'retry-key-0002'})).status).toBe(201);
  expect((await tool(request,nour,'POST',`lists/${lists.Doing}/cards`,{name:'Not once',key:'retry-key-0001'})).body).toMatchObject({id:first.body.id,repeated:true});
 } finally { await admin.context.close(); }
});

test('Invariant 8, the actor is right: a member Agent\'s comment is its own and rings the watchers\' bell, and mentioned by a person its move is its own',async({browser,request})=>{
 test.setTimeout(180000);
 const admin=await signedIn(browser,'manager@example.com');
 try {
  const {board,lists}=await boardWith(admin.request,'Actors',['Doing','Done'],[[nour,'member']]);
  const card=(await call(admin.request,'POST',`lists/${lists.Doing}/cards`,{name:'Watched'})).body.id as string;
  expect((await call(admin.request,'PUT',`cards/${card}/watch`,{watching:true})).status).toBe(200);
  const comment=(await tool(request,nour,'POST',`cards/${card}/comments`,{body:'My notes, no mention.'})).body.id as string;
  const history=(await call(admin.request,'GET',`cards/${card}/history`)).body.comments as Array<{id:string,agent:{id:string,name:string}|null,person:{id:string}|null}>;
  expect(history.find(one=>one.id===comment)).toMatchObject({agent:{id:nour.id,name:'Nour'}});
  await expect.poll(async()=>(await laneRowsAsync<{kind:string,actor:string}>(`select kind,actor_id::text as actor from plan_board.notifications where card_id='${card}' and person_id='${people.manager}'`)),{timeout:10000})
   .toContainEqual({kind:'commented',actor:nour.id});
  // The Agent itself is rung for nothing.
  expect((await laneRowsAsync<{n:number}>(`select count(*)::int as n from plan_board.notifications where person_id='${nour.id}'`))[0].n).toBe(0);
  // Drawn under its name and face on the person's card.
  await admin.page.goto(`${frame}/c/${card}`);
  const inside=admin.page.frameLocator('iframe');
  await expect(inside.locator(`[data-comment="${comment}"]`)).toContainText('Nour');
  await expect(inside.locator(`[data-comment="${comment}"]`)).toContainText('My notes, no mention.');

  // Mentioned by the Manager on its own board: in that Run the Agent acts as itself, its move and comment its own. The Run
  // is kept working, so its grant lasts.
  fake.settings.planHold=true;
  expect((await call(admin.request,'POST',`cards/${card}/comments`,{body:`[@Nour](agent:${nour.id}) move it when done`})).status).toBe(201);
  const session=await sessionOf(card,nour);
  expect((await tool(request,nour,'POST',`cards/${card}/move`,{list:lists.Done},{'x-gtmworks-session':session})).status).toBe(200);
  const moved=(await activityOf(admin.request,board)).find(entry=>entry.card===card&&entry.kind==='card.moved');
  expect(moved?.person.id).toBe(nour.id);
  // Through its mention's grant too: on a board it is a member of, its comment is its own, not the Manager's.
  const grant=await expect.poll(()=>[...(fake.settings.planGrants.get(nour.profile)?.values()??[])].find(one=>one.card===card)?.grant??null,{timeout:45000}).not.toBeNull()
   .then(()=>[...fake.settings.planGrants.get(nour.profile)!.values()].find(one=>one.card===card)!.grant as string);
  const answered=await request.fetch('/api/plan-board/agent/comments',{method:'POST',headers:{authorization:`Bearer ${grant}`,'content-type':'application/json'},data:JSON.stringify({body:'Done, as asked.',board,card})});
  expect(answered.status()).toBe(201);
  const own=((await call(admin.request,'GET',`cards/${card}/history`)).body.comments as Array<{body:string,agent:{id:string}|null,person:{id:string}|null}>).find(one=>one.body==='Done, as asked.');
  expect([own?.person?.id,own?.agent?.id]).toEqual([nour.id,nour.id]);
 } finally { fake.settings.planHold=false; fake.settings.planRelease?.(); await admin.context.close(); }
});

const fill=(said:string,...values:string[])=>said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');
for(const [language,t] of [['en',en],['ar',ar]] as const) {
 test(`the rule editor offers each member, an Agent too, and anyone except one, and says the rule's sender, in ${language==='en'?'English':'Arabic'}`,async({browser})=>{
  test.setTimeout(120000);
  await query(`update public.people set language='${language}' where id='${people.manager}'`);
  const admin=await signedIn(browser,'manager@example.com');
  try {
   const {board,lists}=await boardWith(admin.request,`Senders ${language}`,['Review','Review done'],[[nour,'member']]);
   const rule=(await call(admin.request,'POST',`boards/${board}/rules`,{name:'Not Nour',trigger:{kind:'card',event:'added',list:lists['Review done'],by:`except:${nour.id}`},actions:[{do:'move',list:lists.Review,at:'top'}]})).body;
   await admin.page.goto(`${frame}/b/${board}`);
   const inside=admin.page.frameLocator('iframe');
   await inside.locator('#automation-button').click();
   const panel=inside.locator('#automation-panel');
   await expect(panel.locator('.rule .rule-says')).toContainText(fill(t.ruleSaidByAnyoneExcept,fill(t.ruleWhenAdded,'Review done'),'Nour'));
   await panel.locator(`#rule-edit-${rule.id}`).click();
   const by=panel.locator('#rule-by');
   await expect(by.locator('option:checked')).toHaveText(fill(t.ruleByAnyoneExcept,'Nour'));
   const offered=await by.locator('option').allTextContents();
   for(const choice of [t.ruleByAnyone,t.ruleByMe,fill(t.ruleByMember,'Nour'),fill(t.ruleByAnyoneExcept,t.ruleMe),fill(t.ruleByAnyoneExcept,'Nour')]) expect(offered).toContain(choice);
   // Only Nour, then: saved and said so.
   await by.selectOption({label:fill(t.ruleByMember,'Nour')});
   await panel.locator('#rule-save').click();
   await expect(panel.locator('.rule .rule-says')).toContainText(fill(t.ruleSaidByMember,fill(t.ruleWhenAdded,'Review done'),'Nour'));
   expect(((await call(admin.request,'GET',`boards/${board}/rules`)).body.rules as Array<{id:string,trigger:{by:string}}>).find(one=>one.id===rule.id)!.trigger.by).toBe(nour.id);
   await admin.page.screenshot({path:test.info().outputPath(`rule-senders-${language}.png`)});
  } finally {
   await query(`update public.people set language='en' where id='${people.manager}'`);
   await admin.context.close();
  }
 });
}

for(const [language,t] of [['en',en],['ar',ar]] as const) {
 test(`an Admin adds an Agent from the members picker, and its card is drawn live and again after a dropped connection, in ${language==='en'?'English':'Arabic'}`,async({browser,request})=>{
  test.setTimeout(180000);
  await query(`update public.people set language='${language}' where id='${people.manager}'`);
  const admin=await signedIn(browser,'manager@example.com');
  try {
   const {board,lists}=await boardWith(admin.request,`Picker ${language}`,['Doing']);
   // The board's live connection, held here so it can be dropped and kept down.
   let down=false;
   const open:Array<{close:()=>Promise<void>}>=[];
   await admin.context.routeWebSocket(/\/plan\/addon\/live\?board=/,socket=>{
    if(down) { void socket.close().catch(()=>{}); return; }
    const server=socket.connectToServer();
    open.push({close:async()=>{ await server.close().catch(()=>{}); await socket.close().catch(()=>{}); }});
   });
   const page=admin.page, inside=page.frameLocator('iframe');
   await page.goto(`${frame}/b/${board}`);
   await expect(inside.locator('#live')).toHaveText(t.live);
   await inside.locator('#share-button').click();
   await inside.locator('#invite-who').fill('No');
   const offered=inside.locator('#invite-found [role="option"]',{hasText:'Nour'});
   await expect(offered).toContainText(t.memberAgent);
   await expect(offered.locator('.face')).toBeVisible();
   await offered.click();
   // An Agent is a Member or an Observer, never an Admin.
   await expect(inside.locator('#invite-role option')).toHaveText([t.roleMember,t.roleObserver]);
   await inside.locator('#invite-button').click();
   await expect(inside.locator(`#share li[data-member="${nour.id}"][data-agent]`)).toContainText('Nour');
   await expect(inside.locator(`#share li[data-member="${nour.id}"] .face`)).toBeVisible();
   await page.screenshot({path:test.info().outputPath(`plan-board-member-agent-${language}.png`)});
   await page.keyboard.press('Escape');
   await inside.locator('body').evaluate(()=>{ (window as unknown as {stayed:boolean}).stayed=true; });

   // Its card, made with the tool, is drawn on the open board without a reload.
   const made=(await tool(request,nour,'POST',`lists/${lists.Doing}/cards`,{name:`Live ${language}`,key:`live-${language}-0001`})).body.id as string;
   await expect(inside.locator(`.card[data-card="${made}"]`)).toContainText(`Live ${language}`);
   // Dropped and kept down while the Agent makes another: nothing reaches the board; back, it is drawn, with no reload.
   down=true;
   await Promise.all(open.splice(0).map(socket=>socket.close()));
   await expect(inside.locator('#live')).toHaveText(t.liveReconnecting);
   const later=(await tool(request,nour,'POST',`lists/${lists.Doing}/cards`,{name:`After ${language}`,key:`after-${language}-0001`})).body.id as string;
   await expect(inside.locator(`.card[data-card="${later}"]`)).toHaveCount(0);
   down=false;
   await expect(inside.locator('#live')).toHaveText(t.live,{timeout:20000});
   await expect(inside.locator(`.card[data-card="${later}"]`)).toContainText(`After ${language}`,{timeout:20000});
   expect(await inside.locator('body').evaluate(()=>(window as unknown as {stayed?:boolean}).stayed===true)).toBe(true);
  } finally { await admin.context.close(); await query(`update public.people set language='en' where id='${people.manager}'`); }
 });
}

test('benchmark: a member Agent\'s make-card to the card drawn on a person\'s open board of 200 cards, with a rule\'s pass beside it',async({browser,request})=>{
 test.setTimeout(600000);
 const admin=await signedIn(browser,'manager@example.com');
 try {
  const lists=Array.from({length:8},(_,n)=>`List ${n+1}`);
  const {board,lists:ids}=await boardWith(admin.request,'Benchmark',lists,[[nour,'member']]);
  for(const name of lists) for(let n=0;n<25;n++) await call(admin.request,'POST',`lists/${ids[name]}/cards`,{name:`${name}.${n+1}`});
  const label=(await call(admin.request,'GET',`boards/${board}`)).body.labels[0].id as string;
  // A rule on the list the Agent makes cards in: each card made there is labelled, in the rule's pass.
  expect((await call(admin.request,'POST',`boards/${board}/rules`,{name:'Label new',trigger:{kind:'card',event:'added',list:ids['List 1']},actions:[{do:'label',label}]})).status).toBe(201);
  const page=admin.page, inside=page.frameLocator('iframe');
  await page.goto(`${frame}/b/${board}`);
  await expect(inside.locator('.card[data-card]').first()).toBeVisible();
  const drawn:number[]=[], ruled:number[]=[];
  for(let n=0;n<20;n++) {
   const started=Date.now();
   const made=(await tool(request,nour,'POST',`lists/${ids['List 1']}/cards`,{name:`Bench ${n}`,key:`bench-key-${String(n).padStart(4,'0')}`})).body.id as string;
   await expect(inside.locator(`.card[data-card="${made}"]`)).toBeAttached({timeout:30000});
   drawn.push(Date.now()-started);
   await expect(inside.locator(`.card[data-card="${made}"] .front-labels`).first()).toBeAttached({timeout:30000});
   ruled.push(Date.now()-started);
  }
  const p=(values:number[],at:number)=>[...values].sort((a,b)=>a-b)[Math.ceil(at*values.length)-1];
  const line=`make-card → drawn: median ${p(drawn,0.5)} ms, p95 ${p(drawn,0.95)} ms; → the rule's label drawn: median ${p(ruled,0.5)} ms, p95 ${p(ruled,0.95)} ms (n=${drawn.length})`;
  console.log(line);
  test.info().annotations.push({type:'benchmark',description:line});
  // A proposal, not a gate (spec #3414): the line above goes in the pull request; the run fails only far past it.
  expect(p(drawn,0.95)).toBeLessThan(10000);
 } finally { await admin.context.close(); }
});
