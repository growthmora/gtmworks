import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { test, expect, freshSeed, laneRows } from './fresh-seed';
import type { APIRequestContext, Browser, Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { dbContainerOf } from './lane.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #1392 (spec #1365 stories 29, 66, 78 and 81): a board's Admin makes automation rules, a trigger (a card added, made or
// moved into a list, by anyone or by its maker; a day and time; a due date near) and its actions (move or copy, to a list of
// its board or another; mark complete; mark the due date complete; remove; join; leave; set a date; sort, up or down; add
// a label or a member; post a comment; mention an Agent). The Add-on runs
// them on its own clock as the rule's maker, with no quota, each run a line of the automation log and each change it
// made an activity entry naming it. A rule's own change starts no rule. A rule whose maker left the board or the Company
// stops and says why. "Mention an Agent" offers only the Agents picked for the maker and starts the Agent as the maker's
// own mention does (#1384). The list menu's automations are rules. First through the gate, then in the browser, in
// English and in Arabic right to left.
const people={omar:'20000000-0000-0000-0000-000000000001',manager:'20000000-0000-0000-0000-000000000002',reviewer:'20000000-0000-0000-0000-000000000003',viewer:'20000000-0000-0000-0000-000000000004'};
const company='10000000-0000-0000-0000-000000000001';
const nour='a1392000-0000-4000-8000-000000000001', profile=`ag-${nour.replaceAll('-','')}`;
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const {en,ar}=cataloguesOf('addons/plan-board/messages');
const query=(sql:string)=>execFileSync('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-qc',sql],{encoding:'utf8'});
const fill=(said:string,...values:string[])=>said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');
type Run={rule:string,ruleName:string,card:string|null,cardName:string|null,outcome:string,why:string|null,did:string[]};
type Entry={kind:string,card:string|null,person:{id:string},rule:{id:string,name:string}|null,before:Record<string,unknown>|null,after:Record<string,unknown>|null};

let fake:Awaited<ReturnType<typeof laneHermes>>;
test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.bundledPlugin=true;
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 // Nour is picked for the Contributor (مراجع) alone; the Manager (مدير) is not shown her.
 query(`insert into public.hermes_agents(id,company_id,name,speciality,is_default,profile) values ('${nour}','${company}','Nour','Reviews the posts.',false,'${profile}');
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${people.reviewer}','${nour}');
  update public.agent_looks set picked_colour='slate' where agent_id='${nour}';`);
});
test.afterAll(async()=>{ await fake?.close(); });

async function signedIn(browser:Browser,email:string) {
 const context=await browser.newContext({viewport:{width:1400,height:900}});
 const page=await context.newPage();
 await signIn(page,email,frame);
 return {context,page,request:page.request};
}
/** One call of the Add-on's API through the gate, as its page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 return {status:answer.status(),body:read(await answer.text())};
}
function read(text:string) { try { return text?JSON.parse(text):null; } catch { return text; } }
const logOf=async(request:APIRequestContext,board:string)=>(await call(request,'GET',`boards/${board}/rules/log`)).body as Run[];
/** A card as its own read gives it, its labels, members and list by their ids. */
const cardOf=async(request:APIRequestContext,card:string)=>{
 const read=(await call(request,'GET',`cards/${card}`)).body;
 return {...read,labels:read.labels.map((one:{id:string})=>one.id),members:read.members.map((one:{id:string})=>one.id),list:read.list.id};
};
const inside=(page:Page)=>page.frameLocator('iframe');

test('through the gate, a board\'s Admin makes rules of every trigger and action, and a card rule runs as its maker on what reaches its list (#1392)',async({browser})=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'reviewer@example.com');
 const member=await signedIn(browser,'manager@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 try {
  const board=(await call(admin.request,'POST','boards',{name:'Rules',visibility:'company'})).body.id as string;
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  const [ideas,review,done]=await Promise.all(['Ideas','Review','Done'].map(async name=>(await call(admin.request,'POST',`boards/${board}/lists`,{name})).body.id as string));
  const ready=(await call(admin.request,'POST',`boards/${board}/labels`,{name:'Ready',colour:'green'})).body.id as string;
  const make=(body:unknown,by=admin.request)=>call(by,'POST',`boards/${board}/rules`,body);

  // Only the board's Admins make rules; a Member and a Company Viewer read them.
  const onReview={kind:'card',event:'added',list:review};
  expect(await make({name:'Mine',trigger:onReview,actions:[{do:'join'}]},member.request)).toEqual({status:403,body:{error:'adminOnly'}});
  expect((await call(viewer.request,'GET',`boards/${board}/rules`)).status).toBe(200);
  // What is refused: no action, an action or a trigger of its own, a list or a label of another board, a person who
  // does not read it, an Agent not picked for the maker, an empty message, a day of the week that is none.
  expect(await make({name:'X',trigger:onReview,actions:[]})).toEqual({status:400,body:{error:'actionsInvalid'}});
  expect(await make({name:'X',trigger:onReview,actions:[{do:'archiveEverything'}]})).toEqual({status:400,body:{error:'actionInvalid'}});
  expect(await make({name:'X',trigger:{kind:'webhook'},actions:[{do:'join'}]})).toEqual({status:400,body:{error:'triggerInvalid'}});
  const elsewhere=(await call(admin.request,'POST','boards',{name:'Elsewhere'})).body.id as string;
  const otherList=(await call(admin.request,'POST',`boards/${elsewhere}/lists`,{name:'There'})).body.id as string;
  expect(await make({name:'X',trigger:onReview,actions:[{do:'move',list:otherList,at:'top'}]})).toEqual({status:400,body:{error:'listInvalid'}});
  expect(await make({name:'X',trigger:{kind:'card',event:'added',list:otherList},actions:[{do:'join'}]})).toEqual({status:400,body:{error:'listInvalid'}});
  expect(await make({name:'X',trigger:onReview,actions:[{do:'move',board:elsewhere,list:review,at:'top'}]})).toEqual({status:400,body:{error:'listInvalid'}});
  expect(await make({name:'X',trigger:onReview,actions:[{do:'comment',text:'   '}]})).toEqual({status:400,body:{error:'messageMissing'}});
  expect(await make({name:'X',trigger:{kind:'schedule',every:'week',days:[7],time:'09:00',zone:'Africa/Cairo',list:review},actions:[{do:'sort',by:'due'}]})).toEqual({status:400,body:{error:'daysInvalid'}});
  expect(await make({name:'X',trigger:{kind:'schedule',every:'day',time:'25:00',zone:'Africa/Cairo',list:review},actions:[{do:'sort',by:'due'}]})).toEqual({status:400,body:{error:'timeInvalid'}});
  expect(await make({name:'X',trigger:onReview,actions:[{do:'mention',agent:'00000000-0000-4000-8000-000000000000',text:'Hi'}]})).toEqual({status:400,body:{error:'agentInvalid'}});

  // One rule with ten actions of every card kind: the card added to Review is labelled, given the Manager and its maker,
  // a due date two days on, a comment, the Agent's mention, sorted with its list, then copied to Done and marked complete.
  const rule=await make({name:'Hand-off',trigger:onReview,actions:[
   {do:'label',label:ready},{do:'member',person:people.manager},{do:'join'},{do:'dates',which:'due',on:'later',amount:2,unit:'days',zone:'UTC'},
   {do:'comment',text:'Ready for review'},{do:'mention',agent:nour,text:'please review this'},{do:'sort',by:'name'},
   {do:'copy',list:done,at:'top',comments:true},{do:'complete',on:true},{do:'dueComplete',on:true}]});
  expect(rule.status).toBe(201);
  expect(rule.body).toMatchObject({name:'Hand-off',enabled:true,stopped:null,list:review,maker:{id:people.reviewer,name:'مراجع'}});
  const read=(await call(member.request,'GET',`boards/${board}/rules`)).body;
  expect(read.rules.map((one:{id:string})=>one.id)).toEqual([rule.body.id]);
  // The Member is offered no Agent that is not picked for them.
  expect(read.agents.map((one:{id:string})=>one.id)).not.toContain(nour);

  // A card the Member made in Ideas and moved to Review: the rule runs a few seconds later, as its maker.
  const card=(await call(member.request,'POST',`lists/${ideas}/cards`,{name:'Reel'})).body.id as string;
  expect((await call(member.request,'PATCH',`cards/${card}`,{list:review,position:1000})).status).toBe(200);
  await expect.poll(async()=>(await logOf(admin.request,board)).length,{timeout:20000}).toBe(1);
  const [ran]=await logOf(admin.request,board);
  expect(ran).toMatchObject({rule:rule.body.id,ruleName:'Hand-off',card,outcome:'done',why:null,did:['label','member','join','dates','comment','mention','sort','copy','complete','dueComplete']});
  const after=await cardOf(admin.request,card);
  expect([after.labels,after.members.sort(),after.complete,after.list]).toEqual([[ready],[people.manager,people.reviewer].sort(),true,review]);
  expect(Math.abs(new Date(after.due).getTime()-Date.now()-2*86_400_000)).toBeLessThan(60_000);
  // Its copy at the top of Done; its comments its maker's, one mentioning Nour, which starts Nour as their mention would.
  const history=(await call(admin.request,'GET',`cards/${card}/history`)).body;
  const said=history.comments.filter((one:{agent:unknown})=>!one.agent).map((one:{body:string,person:{id:string}})=>[one.body,one.person.id]);
  // Both are of one run, one moment: in either order.
  expect(said.sort()).toEqual([['Ready for review',people.reviewer],[`[@Nour](agent:${nour}) please review this`,people.reviewer]]);
  await expect.poll(async()=>((await call(admin.request,'GET',`cards/${card}/history`)).body.comments as Array<{agent:{id:string}|null,body:string}>).find(one=>one.agent?.id===nour)?.body??null,{timeout:45000})
   .toBe('Read “Reel” in Review. My notes are attached.');
  const contents=(await call(admin.request,'GET',`boards/${board}`)).body;
  const doneCards=contents.lists.find((one:{id:string})=>one.id===done).cards;
  expect(doneCards.map((one:{name:string})=>one.name)).toEqual(['Reel']);
  // Copied with its comments: each still by whom it was written, and the mention starts no Agent again.
  const copied=(await call(admin.request,'GET',`cards/${doneCards[0].id}/history`)).body.comments as Array<{body:string,person:{id:string}}>;
  expect(copied.map(one=>[one.body,one.person.id]).sort()).toEqual(said);
  expect(laneRows(`select count(*)::int as n from public.plan_board_mentions where card_id='${doneCards[0].id}'`)[0].n).toBe(0);
  // Each change is an activity entry of its maker that names the rule (a sort of a list of one card changes nothing, and
  // the due date already complete is not marked again).
  const entries=(await call(admin.request,'GET',`boards/${board}/activity`)).body as Entry[];
  const byRule=entries.filter(entry=>entry.rule).map(entry=>entry.kind);
  expect(new Set(byRule)).toEqual(new Set(['card.label_added','card.member_added','card.due_changed','comment.added','card.created','card.completed']));
  expect(entries.filter(entry=>entry.rule).every(entry=>entry.person.id===people.reviewer&&entry.rule?.name==='Hand-off')).toBe(true);
  expect(entries.find(entry=>entry.kind==='rule.made')).toMatchObject({person:{id:people.reviewer},after:{rule:rule.body.id,name:'Hand-off'}});
  // The copy the rule made in Done starts no rule: a rule's change sets none going.
  expect(await logOf(admin.request,board)).toHaveLength(1);

  // Two rules that would pass a card back and forth: the rule's move starts no other rule, so it stops after one.
  await call(admin.request,'PATCH',`rules/${rule.body.id}`,{enabled:false});
  const there=await make({name:'To Ideas',trigger:{kind:'card',event:'created',list:done},actions:[{do:'move',list:ideas,at:'bottom'}]});
  const back=await make({name:'Back to Done',trigger:{kind:'card',event:'moved',list:ideas},actions:[{do:'move',list:done,at:'bottom'}]});
  const bounced=(await call(member.request,'POST',`lists/${done}/cards`,{name:'Bounce'})).body.id as string;
  await expect.poll(async()=>(await cardOf(admin.request,bounced)).list,{timeout:20000}).toBe(ideas);
  await expect.poll(async()=>(await logOf(admin.request,board)).filter(one=>one.rule===there.body.id).length,{timeout:20000}).toBe(1);
  // Once the other rule has read the board past the rule's move, it has not run.
  await expect.poll(()=>laneRows(`select r.seen>=(select max(a.id) from plan_board.activity a where a.board_id=r.board_id) as read from plan_board.rules r where r.id='${back.body.id}'`)[0].read,{timeout:20000}).toBe(true);
  expect((await logOf(admin.request,board)).filter(one=>one.rule===back.body.id)).toEqual([]);
  expect((await cardOf(admin.request,bounced)).list).toBe(ideas);
  // A person's own move into Ideas does start it.
  expect((await call(member.request,'PATCH',`cards/${bounced}`,{list:review,position:5})).status).toBe(200);
  expect((await call(member.request,'PATCH',`cards/${bounced}`,{list:ideas,position:5})).status).toBe(200);
  await expect.poll(async()=>(await cardOf(admin.request,bounced)).list,{timeout:20000}).toBe(done);

  // A run that is refused changes nothing: the label put on first is undone with the start date after its due date.
  await call(admin.request,'DELETE',`rules/${there.body.id}`);
  await call(admin.request,'DELETE',`rules/${back.body.id}`);
  // The card has its due date before it reaches Ideas, so the rule cannot hear it any sooner.
  const failing=await make({name:'Too late',trigger:{kind:'card',event:'moved',list:ideas},actions:[{do:'label',label:ready},{do:'dates',which:'start',amount:30,unit:'days',zone:'UTC'}]});
  const dated=(await call(member.request,'POST',`lists/${review}/cards`,{name:'Dated'})).body.id as string;
  const tomorrow=new Date(Date.now()+86_400_000).toISOString();
  expect((await call(member.request,'PATCH',`cards/${dated}`,{dates:{start:null,due:tomorrow,repeat:null,reminder:null}})).status).toBe(200);
  expect((await call(member.request,'PATCH',`cards/${dated}`,{list:ideas,position:1})).status).toBe(200);
  await expect.poll(async()=>(await logOf(admin.request,board)).find(one=>one.rule===failing.body.id)??null,{timeout:20000})
   .toMatchObject({card:dated,outcome:'failed',why:'startAfterDue',did:[]});
  expect((await cardOf(admin.request,dated)).labels).toEqual([]);

  // By its maker alone, and to another board: the Member's card made in Done stays; the Admin's own is joined, labelled,
  // the label and its maker taken off again, and moved to the top of a list of their other board.
  await call(admin.request,'PATCH',`rules/${failing.body.id}`,{enabled:false});
  const mine=await make({name:'Mine away',trigger:{kind:'card',event:'created',list:done,by:'me'},actions:[
   {do:'join'},{do:'label',label:ready},{do:'remove',what:'label',label:ready},{do:'leave'},{do:'move',board:elsewhere,list:otherList,at:'top'}]});
  expect(mine.status).toBe(201);
  const theirsCard=(await call(member.request,'POST',`lists/${done}/cards`,{name:'Theirs'})).body.id as string;
  const ownCard=(await call(admin.request,'POST',`lists/${done}/cards`,{name:'Own'})).body.id as string;
  await expect.poll(async()=>(await logOf(admin.request,board)).filter(one=>one.rule===mine.body.id).map(one=>[one.card,one.outcome]),{timeout:20000}).toEqual([[ownCard,'done']]);
  const away=await cardOf(admin.request,ownCard);
  expect([away.list,away.labels,away.members]).toEqual([otherList,[],[]]);
  expect((await cardOf(admin.request,theirsCard)).list).toBe(done);
  // The log still names the card that left for a board of its own.
  expect((await logOf(admin.request,board)).find(one=>one.rule===mine.body.id)?.cardName).toBe('Own');

  // A checklist, a file attachment or a link removed by exactly its title, and nothing else; one of a title the card
  // has not, and the log says nothing matched.
  await call(admin.request,'PATCH',`rules/${mine.body.id}`,{enabled:false});
  expect(await make({name:'X',trigger:onReview,actions:[{do:'remove',what:'link',title:'  '}]})).toEqual({status:400,body:{error:'titleInvalid'}});
  const tidy=await make({name:'Tidy',trigger:{kind:'card',event:'moved',list:done},actions:[
   {do:'remove',what:'checklist',title:'Steps'},{do:'remove',what:'link',title:'The brief'},{do:'remove',what:'attachment',title:'Other'}]});
  expect(tidy.status).toBe(201);
  const kept=(await call(member.request,'POST',`lists/${ideas}/cards`,{name:'Tidy me'})).body.id as string;
  for(const name of ['Steps','Other']) expect((await call(member.request,'POST',`cards/${kept}/checklists`,{name})).status).toBe(201);
  for(const [url,name] of [['https://example.com/brief','The brief'],['https://example.com/other','Other']]) expect((await call(member.request,'POST',`cards/${kept}/attachments`,{url,name})).status).toBe(201);
  expect((await call(member.request,'PATCH',`cards/${kept}`,{list:done,position:1})).status).toBe(200);
  await expect.poll(async()=>(await logOf(admin.request,board)).find(one=>one.rule===tidy.body.id)??null,{timeout:20000}).toMatchObject({outcome:'done',did:['remove','remove','removeNothing']});
  const tidied=await cardOf(admin.request,kept);
  expect([tidied.checklists.map((one:{name:string})=>one.name),tidied.attachments.map((one:{name:string})=>one.name)]).toEqual([['Other'],['Other']]);
  await call(admin.request,'DELETE',`rules/${tidy.body.id}`);

  // Deleted, a rule is gone with its log; each is an activity entry.
  expect((await call(member.request,'DELETE',`rules/${failing.body.id}`)).status).toBe(403);
  expect((await call(admin.request,'DELETE',`rules/${failing.body.id}`)).status).toBe(200);
  expect((await logOf(admin.request,board)).filter(one=>one.rule===failing.body.id)).toEqual([]);
  const kinds=((await call(admin.request,'GET',`boards/${board}/activity`)).body as Entry[]).filter(entry=>entry.kind.startsWith('rule.')).map(entry=>entry.kind);
  expect(kinds.filter(kind=>kind==='rule.deleted')).toHaveLength(4);
 } finally { for(const one of [admin,member,viewer]) await one.context.close(); }
});

test('through the gate, calendar and due rules run on the Add-on\'s clock, and a rule whose maker leaves the board or the Company stops and says why (#1392)',async({browser})=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'reviewer@example.com');
 const member=await signedIn(browser,'manager@example.com');
 try {
  const board=(await call(admin.request,'POST','boards',{name:'Clock',visibility:'private'})).body.id as string;
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.manager,role:'admin'})).status).toBe(201);
  const list=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'This week'})).body.id as string;
  const urgent=(await call(admin.request,'POST',`boards/${board}/labels`,{name:'Soon',colour:'red'})).body.id as string;
  const names=['Zebra','Apple','Mango'];
  const cards:string[]=[];
  for(const name of names) cards.push((await call(admin.request,'POST',`lists/${list}/cards`,{name})).body.id);

  // Every Monday at 09:00 in Cairo: it runs next on a Monday at 09:00 on Cairo's clock, whichever offset that day has.
  const monday=await call(member.request,'POST',`boards/${board}/rules`,{name:'Monday sort',trigger:{kind:'schedule',every:'week',days:[1],time:'09:00',zone:'Africa/Cairo',list},actions:[{do:'sort',by:'name'}]});
  expect(monday.status).toBe(201);
  const next=new Date(monday.body.nextAt);
  const cairo=(at:Date)=>new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Cairo',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(at);
  expect(cairo(next)).toBe('Mon 09:00');
  expect(next.getTime()).toBeGreaterThan(Date.now());
  // Saved again as it is, its keys in another order, by another Admin: nothing changed, so its maker stays.
  const resent=await call(admin.request,'PATCH',`rules/${monday.body.id}`,{trigger:{list,zone:'Africa/Cairo',time:'09:00',days:[1],every:'week',kind:'schedule'},actions:[{order:'asc',by:'name',do:'sort'}]});
  expect([resent.status,resent.body.maker.id]).toEqual([200,people.manager]);
  // Its time come, it sorts the list by name, and runs again a week on.
  query(`update plan_board.rules set next_at=now()-interval '1 second' where id='${monday.body.id}'`);
  await expect.poll(async()=>(await logOf(admin.request,board)).filter(one=>one.rule===monday.body.id).length,{timeout:20000}).toBe(1);
  expect((await logOf(admin.request,board))[0]).toMatchObject({card:null,outcome:'done',did:['sort']});
  const sorted=(await call(admin.request,'GET',`boards/${board}`)).body.lists[0].cards.map((one:{name:string})=>one.name);
  expect(sorted).toEqual(['Apple','Mango','Zebra']);
  const again=new Date(((await call(admin.request,'GET',`boards/${board}/rules`)).body.rules[0]).nextAt);
  expect(again.getTime()-next.getTime()).toBe(0);

  // A sort by the date written in the titles and then by name, and one by a Custom Field's number, largest first.
  const dated=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Dated'})).body.id as string;
  const byName:Record<string,string>={};
  for(const name of ['Undated B','Post 2027-01-05','Undated A','Post 03/01/2027','Post 31/04/2027']) byName[name]=(await call(admin.request,'POST',`lists/${dated}/cards`,{name})).body.id;
  const order=async()=>((await call(admin.request,'GET',`boards/${board}`)).body.lists.find((one:{id:string})=>one.id===dated).cards as Array<{name:string}>).map(one=>one.name);
  const once={kind:'schedule',every:'once',date:'2099-01-01',time:'09:00',zone:'UTC',list:dated};
  const titles=await call(member.request,'POST',`boards/${board}/rules`,{name:'By date',trigger:once,actions:[{do:'sort',by:'titleDate',order:'asc',then:{by:'name',order:'asc'}}]});
  expect(titles.status).toBe(201);
  query(`update plan_board.rules set next_at=now()-interval '1 second' where id='${titles.body.id}'`);
  await expect.poll(order,{timeout:20000}).toEqual(['Post 03/01/2027','Post 2027-01-05','Post 31/04/2027','Undated A','Undated B']);
  expect((await call(admin.request,'PATCH',`boards/${board}/features`,{feature:'customFields',on:true})).status).toBe(200);
  const reach=(await call(admin.request,'POST',`boards/${board}/fields`,{name:'Reach',kind:'number'})).body.id as string;
  expect(await call(member.request,'POST',`boards/${board}/rules`,{name:'X',trigger:once,actions:[{do:'sort',by:'field',order:'desc'}]})).toEqual({status:400,body:{error:'fieldInvalid'}});
  for(const [name,value] of [['Undated A',5],['Post 2027-01-05',40],['Undated B',12]] as const) expect((await call(admin.request,'PUT',`cards/${byName[name]}/fields/${reach}`,{value})).status).toBe(200);
  const reached=await call(member.request,'POST',`boards/${board}/rules`,{name:'By reach',trigger:once,actions:[{do:'sort',by:'field',field:reach,order:'desc'}]});
  expect(reached.status).toBe(201);
  query(`update plan_board.rules set next_at=now()-interval '1 second' where id='${reached.body.id}'`);
  await expect.poll(order,{timeout:20000}).toEqual(['Post 2027-01-05','Undated B','Undated A','Post 03/01/2027','Post 31/04/2027']);

  // Every day, on each card of the list: each is marked complete. A card of another board mirrored into the list is that
  // board's, and is left as it is: the run is done on the list's own cards, not refused for the mirror.
  const elsewhere=(await call(admin.request,'POST','boards',{name:'Elsewhere',visibility:'private'})).body.id as string;
  const theirList=(await call(admin.request,'POST',`boards/${elsewhere}/lists`,{name:'Ideas'})).body.id as string;
  const original=(await call(admin.request,'POST',`lists/${theirList}/cards`,{name:'Shared post'})).body.id as string;
  const mirror=await call(admin.request,'POST',`cards/${original}/mirror`,{board,list,position:1});
  expect(mirror.status).toBe(201);
  const daily=await call(member.request,'POST',`boards/${board}/rules`,{name:'Close the day',trigger:{kind:'schedule',every:'day',time:'18:00',zone:'UTC',list},actions:[{do:'complete',on:true}]});
  query(`update plan_board.rules set next_at=now()-interval '1 second' where id='${daily.body.id}'`);
  await expect.poll(async()=>(await logOf(admin.request,board)).filter(one=>one.rule===daily.body.id).length,{timeout:20000}).toBe(1);
  expect((await logOf(admin.request,board)).find(one=>one.rule===daily.body.id)).toMatchObject({outcome:'done',did:['complete','complete','complete']});
  for(const card of cards) expect((await cardOf(admin.request,card)).complete).toBe(true);
  expect((await cardOf(admin.request,original)).complete).toBe(false);
  expect((await call(admin.request,'PATCH',`cards/${mirror.body.id}`,{archived:true})).status).toBe(200);
  // A list moved to another board is no longer this board's rule's to change: its run fails, saying why, and the card the
  // list took with it is left as it is.
  const leaving=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Leaving'})).body.id as string;
  const left=(await call(admin.request,'POST',`lists/${leaving}/cards`,{name:'Gone with it'})).body.id as string;
  const away=await call(member.request,'POST',`boards/${board}/rules`,{name:'Close the leaving',trigger:{kind:'schedule',every:'day',time:'18:00',zone:'UTC',list:leaving},actions:[{do:'complete',on:true}]});
  expect(away.status).toBe(201);
  expect((await call(admin.request,'PATCH',`lists/${leaving}`,{board:elsewhere,position:1})).status).toBe(200);
  query(`update plan_board.rules set next_at=now()-interval '1 second' where id='${away.body.id}'`);
  await expect.poll(async()=>(await logOf(admin.request,board)).find(one=>one.rule===away.body.id),{timeout:20000}).toMatchObject({outcome:'failed',why:'listGone'});
  expect((await cardOf(admin.request,left)).complete).toBe(false);
  await call(member.request,'PATCH',`rules/${away.body.id}`,{enabled:false});
  await call(member.request,'PATCH',`rules/${daily.body.id}`,{enabled:false});
  for(const card of cards) await call(admin.request,'PATCH',`cards/${card}`,{complete:false});

  // A due date a day away: labelled once, and not again on the next passes.
  const due=await call(member.request,'POST',`boards/${board}/rules`,{name:'Due soon',trigger:{kind:'due',amount:1,unit:'days',zone:'UTC'},actions:[{do:'label',label:urgent},
   // The due date it sets, still within its day, does not set it going again: a rule's change sets no rule going.
   {do:'dates',which:'due',on:'later',amount:2,unit:'hours',zone:'UTC'}]});
  expect((await call(admin.request,'PATCH',`cards/${cards[0]}`,{dates:{start:null,due:new Date(Date.now()+3*3600_000).toISOString(),repeat:null,reminder:null}})).status).toBe(200);
  expect((await call(admin.request,'PATCH',`cards/${cards[1]}`,{dates:{start:null,due:new Date(Date.now()+5*86_400_000).toISOString(),repeat:null,reminder:null}})).status).toBe(200);
  await expect.poll(async()=>(await cardOf(admin.request,cards[0])).labels,{timeout:20000}).toEqual([urgent]);
  await call(admin.request,'DELETE',`cards/${cards[0]}/labels/${urgent}`);
  // A third card due soon is labelled on a later pass, which leaves the first as it is now.
  expect((await call(admin.request,'PATCH',`cards/${cards[2]}`,{dates:{start:null,due:new Date(Date.now()+2*3600_000).toISOString(),repeat:null,reminder:null}})).status).toBe(200);
  await expect.poll(async()=>(await cardOf(admin.request,cards[2])).labels,{timeout:20000}).toEqual([urgent]);
  expect((await cardOf(admin.request,cards[0])).labels).toEqual([]);
  expect((await cardOf(admin.request,cards[1])).labels).toEqual([]);
  expect((await logOf(admin.request,board)).filter(one=>one.rule===due.body.id).map(one=>one.card)).toEqual([cards[2],cards[0]]);

  // The Manager, the rules' maker, is taken off the board: the next time a rule of theirs would run, it stops and says why.
  expect((await call(admin.request,'DELETE',`boards/${board}/members/${people.manager}`)).status).toBe(200);
  query(`update plan_board.rules set next_at=now()-interval '1 second' where id='${monday.body.id}'`);
  await expect.poll(async()=>((await call(admin.request,'GET',`boards/${board}/rules`)).body.rules as Array<{id:string,stopped:string|null}>).find(one=>one.id===monday.body.id)?.stopped,{timeout:20000}).toBe('leftBoard');
  expect((await logOf(admin.request,board)).find(one=>one.rule===monday.body.id)).toMatchObject({outcome:'stopped',why:'leftBoard'});
  const stopped=((await call(admin.request,'GET',`boards/${board}/activity`)).body as Entry[]).find(entry=>entry.kind==='rule.stopped'&&entry.after?.rule===monday.body.id);
  expect(stopped).toMatchObject({person:{id:people.manager},after:{rule:monday.body.id,name:'Monday sort',why:'leftBoard'}});
  // Their due rule, with nothing to run on, stops too on the Add-on's next pass, not only when it would next run.
  await expect.poll(async()=>((await call(admin.request,'GET',`boards/${board}/rules`)).body.rules as Array<{id:string,stopped:string|null}>).find(one=>one.id===due.body.id)?.stopped,{timeout:20000}).toBe('leftBoard');
  // Turned on again by an Admin, it runs as them.
  const turned=await call(admin.request,'PATCH',`rules/${monday.body.id}`,{enabled:true});
  expect(turned.body).toMatchObject({enabled:true,stopped:null,maker:{id:people.reviewer}});

  // A rule whose maker left the Company stops too, saying so.
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.manager,role:'admin'})).status).toBe(201);
  const theirs=await call(member.request,'POST',`boards/${board}/rules`,{name:'Theirs',trigger:{kind:'card',event:'created',list},actions:[{do:'join'}]});
  query(`update public.members set removed_at=now() where company_id='${company}' and person_id='${people.manager}'`);
  try {
   await call(admin.request,'POST',`lists/${list}/cards`,{name:'After they left'});
   await expect.poll(async()=>((await call(admin.request,'GET',`boards/${board}/rules`)).body.rules as Array<{id:string,stopped:string|null}>).find(one=>one.id===theirs.body.id)?.stopped,{timeout:20000}).toBe('leftCompany');
   expect((await logOf(admin.request,board))[0]).toMatchObject({rule:theirs.body.id,outcome:'stopped',why:'leftCompany'});
  } finally { query(`update public.members set removed_at=null where company_id='${company}' and person_id='${people.manager}'`); }
  // Nothing counts the runs: there is no quota.
  expect(laneRows(`select count(*)::int as n from plan_board.rule_runs where board_id='${board}'`)[0].n).toBeGreaterThanOrEqual(5);
 } finally { for(const one of [admin,member]) await one.context.close(); }
});

for(const [language,t] of [['en',en],['ar',ar]] as const) {
 test(`a board Admin makes the list's automations from its menu, mentioning an Agent, and the rule runs when a card reaches the list, in ${language==='en'?'English':'Arabic'} (#1392)`,async({browser})=>{
  test.setTimeout(120000);
  query(`update public.people set language='${language}' where id in ('${people.reviewer}','${people.manager}')`);
  const admin=await signedIn(browser,'reviewer@example.com');
  const member=await signedIn(browser,'manager@example.com');
  try {
   const board=(await call(admin.request,'POST','boards',{name:`Plan ${language}`,visibility:'private'})).body.id as string;
   expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
   const ideas=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
   const review=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Review'})).body.id as string;
   await call(admin.request,'POST',`boards/${board}/labels`,{name:'Ready',colour:'green'});
   const card=(await call(admin.request,'POST',`lists/${ideas}/cards`,{name:'Launch post'})).body.id as string;

   await admin.page.goto(`${frame}/b/${board}`);
   const inner=inside(admin.page);
   await expect(inner.locator('html')).toHaveAttribute('dir',language==='ar'?'rtl':'ltr');
   // The Review list's menu: its automations, each opening the rule editor with its rule ready.
   await inner.locator(`[data-list="${review}"] .list-menu-button`).click();
   const menu=inner.getByRole('menu',{name:fill(t.listActions,'Review')});
   await expect(menu.getByRole('menuitem',{name:t.ruleSortDaily})).toBeVisible();
   await expect(menu.getByRole('menuitem',{name:t.ruleSortMonday})).toBeVisible();
   await menu.getByRole('menuitem',{name:t.ruleWhenAddedHere}).click();
   const panel=inner.getByRole('dialog',{name:t.automation});
   await expect(panel.locator('#rule-name')).toHaveValue(fill(t.ruleWhenAddedNamed,'Review'));
   await expect(panel.locator('#rule-event')).toHaveValue('added');
   await expect(panel.locator('#rule-list')).toHaveValue(review);
   await expect(panel.locator('#rule-by')).toHaveValue('anyone');
   // Read right to left in Arabic: the side menu opens at the panel's start side.
   // Measured until it holds: a redraw replaces the panel's nodes, and a box read from one that was just replaced is null.
   await expect(async()=>{
    const sideBox=await panel.locator('.au-side').boundingBox(), panelBox=await panel.boundingBox();
    expect(sideBox).not.toBeNull(); expect(panelBox).not.toBeNull();
    if(language==='ar') expect(Math.abs(sideBox!.x+sideBox!.width-panelBox!.x-panelBox!.width)).toBeLessThan(2); else expect(Math.abs(sideBox!.x-panelBox!.x)).toBeLessThan(2);
   }).toPass();
   // Its action: mention an Agent, offered only those picked for the Admin, with a message; and a label.
   await panel.locator('#rule-action-0-remove').click();
   await panel.locator('#rule-add-action').click();
   await panel.locator('[data-cat="content"]').click();
   const mention=panel.locator('#pick-action-1-agent').locator('xpath=ancestor::div[contains(@class,"au-sent")]');
   await mention.locator('#pick-action-1-agent').selectOption({label:'Nour'});
   await mention.locator('#pick-action-1-text').fill('please review this post');
   await mention.locator('.go').click();
   await expect(panel.locator('#rule-action-0-agent option')).toHaveText(['Nour']);
   await expect(panel.locator('#rule-action-0-text')).toHaveValue('please review this post');
   await panel.locator('#rule-add-action').click();
   await panel.locator('[data-cat="addremove"]').click();
   const labelRow=panel.locator('#pick-action-0-label').locator('xpath=ancestor::div[contains(@class,"au-sent")]');
   await labelRow.locator('#pick-action-0-label').selectOption({label:'Ready'});
   await labelRow.locator('.go').click();
   await expect(panel.locator('#rule-action-1-label option:checked')).toHaveText('Ready');
   await panel.locator('#rule-save').click();
   await expect(panel.getByText(t.ruleMadeRunning)).toBeVisible();
   const rule=panel.locator('.rule');
   await expect(rule).toHaveCount(1);
   await expect(rule.locator('.rule-says')).toHaveText(`${fill(t.ruleWhenAdded,'Review')}: ${fill(t.ruleMention,'Nour','please review this post')}${t.ruleJoiner}${fill(t.ruleLabel,'Ready')}`);
   await expect(rule.getByRole('switch')).toHaveText(t.ruleIsOn);
   await expect(rule.locator('.note')).toHaveText(fill(t.ruleMadeBy,'مراجع'));

   // The Member moves the card into Review: the rule labels it and mentions Nour as the Admin; Nour answers.
   await member.page.goto(`${frame}/b/${board}`);
   expect((await call(member.request,'PATCH',`cards/${card}`,{list:review,position:1000})).status).toBe(200);
   const front=inside(member.page).locator(`.card[data-card="${card}"]`);
   await expect(front.locator('.front-labels li')).toHaveCount(1,{timeout:20000});
   await expect(rule.locator('.note')).toContainText(fill(t.ruleMadeByRan,'مراجع','').trim());
   // Its log, in the Activity view: the run that reached the card.
   await panel.locator('[data-auv="activity"]').click();
   await expect(panel.locator('.rule-log li p')).toHaveText([fill(t.ruleRanOn,fill(t.ruleWhenAddedNamed,'Review'),'Launch post',`${t.ruleDoMention}${t.ruleJoiner}${t.ruleDoLabel}`)],{timeout:20000});
   await panel.locator('#automation-close').click();
   await member.page.goto(`${frame}/c/${card}`);
   const open=inside(member.page).getByRole('dialog',{name:'Launch post'});
   await expect(open.locator('.comment').filter({hasText:'please review this post'})).toHaveCount(1);
   await expect(open.locator('.comment').filter({hasText:'Read “Launch post” in Review. My notes are attached.'})).toHaveCount(1,{timeout:45000});

   // The Monday sort from the list's menu asks only how, and saves a calendar rule of the list, at 09:00 on the Admin's clock.
   await inner.locator(`[data-list="${review}"] .list-menu-button`).click();
   await inner.getByRole('menuitem',{name:t.ruleSortMonday}).click();
   const picker=inner.getByRole('dialog',{name:t.ruleSortMonday.replace(/…$/,'')});
   await picker.locator('#rule-sort-by').selectOption('name');
   await picker.locator('#rule-sort-order').selectOption('desc');
   await picker.locator('#rule-sort-save').click();
   await expect(panel.getByText(t.ruleMadeRunning)).toBeVisible();
   // The panel opens on the Scheduled view, the side menu's current page marked: the one rule it lists.
   await expect(panel.locator('.au-side [aria-current="page"]')).toHaveText(t.rulesScheduled);
   await expect(rule).toHaveCount(1);
   const weekday=new Intl.DateTimeFormat(language==='ar'?'ar-EG':'en',{weekday:'long',timeZone:'UTC'}).format(new Date(Date.UTC(2023,0,2)));
   await expect(rule.first().locator('.rule-says')).toHaveText(`${fill(t.ruleOnList,fill(t.ruleEveryWeek,weekday,'09:00'),'Review')}: ${fill(t.ruleSort,t.ruleSortName,t.ruleDescending)}`);
   // Its editor says whose clock its time is on.
   const zone=await admin.page.evaluate(()=>Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC');
   await rule.first().getByRole('button',{name:t.ruleEdit}).click();
   await expect(panel.locator('#rule-every')).toHaveValue('week');
   await expect(panel.locator('#rule-day-1')).toBeChecked();
   await expect(panel.locator('#rule-zone')).toHaveText(fill(t.ruleZone,zone));
   // A rule's sort sorts its trigger's list: the editor offers no second list that would be ignored.
   await expect(panel.locator('#rule-action-0-list')).toHaveCount(0);
   // On the last working day of each month instead: the editor says which days are working days on that clock.
   await panel.locator('#rule-every').selectOption('month');
   await panel.locator('#rule-month-on').selectOption('lastWorking');
   const day=(n:number)=>new Intl.DateTimeFormat(language==='ar'?'ar-EG':'en',{weekday:'long',timeZone:'UTC'}).format(new Date(Date.UTC(2023,0,1+n)));
   // Read as the Add-on reads it, an ES module of its own: a static import would hand a transformed copy to every later
   // file of this worker that loads the Add-on's store.
   const {workdays}=await import(pathToFileURL(resolve('addons/plan-board/public/workdays.mjs')).href) as typeof import('../addons/plan-board/public/workdays.mjs');
   const week=workdays(zone);
   await expect(panel.locator('#rule-workdays')).toHaveText(fill(t.ruleWorkdaysAre,day(week[0]),day(week[4]),zone));
   // Its action can set the due date to tomorrow at 18:00: a day asks no amount.
   await panel.locator('#rule-action-0-remove').click();
   await panel.locator('#rule-add-action').click();
   await panel.locator('[data-cat="dates"]').click();
   await panel.locator('#pick-action-0-on').selectOption('tomorrow');
   await panel.locator('#pick-action-0-time').fill('18:00');
   await panel.locator('#pick-action-0-on').locator('xpath=ancestor::div[contains(@class,"au-sent")]').locator('.go').click();
   await expect(panel.locator('#rule-action-0-amount')).toHaveCount(0);
   await panel.locator('#rule-cancel').click();

   // Turned off from its switch, and the board's Activity says each change, the rule's own by its name.
   await rule.first().getByRole('switch').click();
   await expect(rule.first().getByRole('switch')).toHaveText(t.ruleIsOff);
   await panel.locator('#automation-close').click();
   await inner.getByRole('button',{name:t.boardMenu,exact:true}).click();
   await inner.locator('#menu-activity').click();
   const shown=inner.locator('#activity-list li p');
   await expect(shown.filter({hasText:fill(t.didRuleMade,'مراجع','','',fill(t.ruleWhenAddedNamed,'Review'))})).toHaveCount(1);
   await expect(shown.filter({hasText:fill(t.didRuleOff,'مراجع','','',fill(t.ruleSortMondayNamed,'Review'))})).toHaveCount(1);
   await expect(shown.filter({hasText:fill(t.byRuleSaid,fill(t.didCardLabelAdded,'مراجع','Launch post','','Ready'),fill(t.ruleWhenAddedNamed,'Review'))})).toHaveCount(1);
   await admin.page.screenshot({path:test.info().outputPath(`automation-${language}.png`)});

   // A Member reads the rules and changes none.
   await member.page.goto(`${frame}/b/${board}`);
   const theirs=inside(member.page);
   // Automation in the board's head opens the same panel.
   await theirs.locator('#automation-button').click();
   await expect(theirs.getByText(t.rulesAdminsOnly)).toBeVisible();
   await expect(theirs.locator('#rule-new')).toHaveCount(0);
   await expect(theirs.locator('.rule').first().getByRole('switch')).toBeDisabled();
  } finally {
   query(`update public.people set language='en' where id in ('${people.reviewer}','${people.manager}')`);
   for(const one of [admin,member]) await one.context.close();
  }
 });
}
