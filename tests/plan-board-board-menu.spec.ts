import { test, expect, freshSeed, laneRowsAsync, laneRunAsync as query } from './fresh-seed';
import type { APIRequestContext, Browser, FrameLocator } from '@playwright/test';
import { settled } from './settled';
import { signIn } from './sign-in';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';

const catalogues=cataloguesOf('addons/plan-board/messages');

// #1381 (spec #1365 stories 17, 18, 20, 21 and 22): the board menu. Its settings (who may comment, who may add members,
// Company editing, the complete status on card fronts, covers, card counts, card aging) change what the board does for
// every role; a board is renamed in place, described, starred (first in the person's boards), watched, copied with or
// without its cards, closed, reopened and, once closed, deleted; its Activity panel has All and Comments; its Archived
// items are searched, restored, deleted, one or many at once. First at the Add-on's HTTP interface through gtmworks's
// gate, then as a person sees it, in English.
const people={
 omar:'20000000-0000-0000-0000-000000000001', manager:'20000000-0000-0000-0000-000000000002', reviewer:'20000000-0000-0000-0000-000000000003',
 viewer:'20000000-0000-0000-0000-000000000004', multi:'20000000-0000-0000-0000-000000000005', agent1:'30000000-0000-0000-0000-000000000001',
};
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
// A person who only calls the Add-on's API signs in at gtmworks's home: the Plan board's page is of no use to the test,
// and each page load asks the gate's sign-in and Role checks for the Add-on's 54 files (#2216).
const home='/c/rs-learning/home';
const en=catalogues.en;
const fill=(said:string,...values:Array<string|number>)=>said.replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)]??''));

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string,path=frame) {
 const context=await browser.newContext({viewport:{width:1400,height:900}});
 const page=await context.newPage();
 await signIn(page,email,path);
 return {context,page,request:page.request};
}
/** An answer's body: its JSON, or its text when it is none. */
function readText(text:string) { try { return text?JSON.parse(text):null; } catch { return text; } }
/** One call of the Add-on's API through the gate, as its page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 const text=await answer.text();
 return {status:answer.status(),body:readText(text)};
}
const activityCount=async (board:string)=>Number((await laneRowsAsync(`select count(*)::int as n from plan_board.activity where board_id='${board}'`))[0].n);
type Entry={kind:string,card:string|null,before:Record<string,unknown>|null,after:Record<string,unknown>|null,person:{id:string,name:string},listName:string|null,cardName:string|null,subjectName:string|null};
const activity=async(request:APIRequestContext,board:string)=>(await call(request,'GET',`boards/${board}/activity`)).body as Entry[];

test('through the gate, each board setting changes what every role may do, and a refused change leaves no activity',async({browser})=>{
 const admin=await signedIn(browser,'reviewer@example.com',home);
 const member=await signedIn(browser,'manager@example.com',home);
 const observer=await signedIn(browser,'multi@example.com',home);
 const viewer=await signedIn(browser,'viewer@example.com',home);
 const owner=await signedIn(browser,'omar@example.com',home);
 const outsider=await signedIn(browser,'agent1@example.com',home);
 try {
  const board=(await call(admin.request,'POST','boards',{name:'Settings'})).body.id as string;
  for(const [person,role] of [[people.manager,'member'],[people.multi,'observer'],[people.viewer,'observer']]) {
   expect((await call(admin.request,'POST',`boards/${board}/members`,{person,role})).status).toBe(201);
  }
  // As it was made: what a board did before this ticket.
  expect((await call(admin.request,'GET',`boards/${board}`)).body.settings)
   .toEqual({commenting:'members',addingMembers:'admins',companyEditing:false,showComplete:true,covers:true,cardCounts:false,cardAging:'off',votingFrom:'members',votesHidden:false});

  // Every refusal first: none of them writes anything.
  const before=(await activityCount(board));
  const refusals:Array<[typeof admin,string,string,unknown,number,unknown]>=[
   [observer,'PATCH',`boards/${board}`,{name:'No'},403,{error:'readOnly'}],
   [viewer,'PATCH',`boards/${board}`,{name:'No'},403,{error:'readOnly'}],
   [outsider,'PATCH',`boards/${board}`,{description:'No'},403,{error:'readOnly'}],
   [member,'PATCH',`boards/${board}`,{commenting:'disabled'},403,{error:'adminOnly'}],
   [member,'PATCH',`boards/${board}`,{closed:true},403,{error:'adminOnly'}],
   [admin,'PATCH',`boards/${board}`,{cardAging:'rot'},400,{error:'settingInvalid'}],
   [admin,'PATCH',`boards/${board}`,{covers:'yes'},400,{error:'settingInvalid'}],
   [admin,'PATCH',`boards/${board}`,{covers:false,cardCounts:true},400,{error:'oneChange'}],
   [admin,'PATCH',`boards/${board}`,{name:'   '},400,{error:'nameMissing'}],
   [admin,'PATCH',`boards/${board}`,{description:7},400,{error:'descriptionInvalid'}],
   [admin,'DELETE',`boards/${board}`,undefined,409,{error:'notClosed'}],
   [member,'DELETE',`boards/${board}`,undefined,403,{error:'adminOnly'}],
   [outsider,'POST',`boards/${board}/join`,undefined,403,{error:'readOnly'}],
   // Joining unasked is Company editing's alone: a Company Administrator, who acts as Admin, joins no board without it.
   [owner,'POST',`boards/${board}/join`,undefined,403,{error:'readOnly'}],
   [viewer,'POST',`boards/${board}/copy`,{name:'Mine'},403,{error:'readOnly'}],
   [admin,'POST',`boards/${board}/copy`,{name:''},400,{error:'nameMissing'}],
   [admin,'POST',`boards/${board}/copy`,{name:'C',cards:'all'},400,{error:'cardsInvalid'}],
   [admin,'PUT',`boards/${board}/star`,{starred:'yes'},400,{error:'starredInvalid'}],
   [member,'POST',`boards/${board}/members`,{person:people.agent1,role:'observer'},403,{error:'adminOnly'}],
   [member,'GET',`boards/${board}/people?q=agent1@example.com`,undefined,403,{error:'adminOnly'}],
  ];
  for(const [who,method,path,body,status,said] of refusals) {
   const answer=await call(who.request,method,path,body);
   expect([answer.status,answer.body],`${method} ${path} ${JSON.stringify(body)}`).toEqual([status,said]);
  }
  expect((await activityCount(board))).toBe(before);

  // Its name and description: changed by a Member, each an entry with its before and after.
  expect((await call(member.request,'PATCH',`boards/${board}`,{name:'  Content   plan '})).body).toEqual({id:board,name:'Content plan'});
  expect((await call(member.request,'PATCH',`boards/${board}`,{description:'The plan for December.\n'})).body).toEqual({id:board,description:'The plan for December.'});

  // Who may comment, for each role: its Admin, Member, Observer, Company Viewer (who only reads, whatever the setting), a
  // Member of the Company not on it, and a Company Administrator not on it.
  const roles=[admin,member,observer,viewer,outsider,owner];
  const comments=async()=>Promise.all(roles.map(async who=>(await call(who.request,'GET',`boards/${board}`)).body.you.mayComment));
  expect(await comments()).toEqual([true,true,false,false,false,true]);
  for(const [commenting,may] of [['disabled',[false,false,false,false,false,false]],['observers',[true,true,true,false,false,true]],
   ['company',[true,true,true,false,true,true]],['public',[true,true,true,false,true,true]],['members',[true,true,false,false,false,true]]] as const) {
   expect((await call(admin.request,'PATCH',`boards/${board}`,{commenting})).status).toBe(200);
   expect(await comments(),commenting).toEqual(may);
  }

  // Who may add and remove members: its Admins, or its Members too; a Member adds no Admin and removes no Admin.
  expect((await call(admin.request,'PATCH',`boards/${board}`,{addingMembers:'members'})).status).toBe(200);
  expect((await call(member.request,'GET',`boards/${board}/members`)).body.you.mayAdd).toBe(true);
  expect((await call(observer.request,'GET',`boards/${board}/members`)).body.you.mayAdd).toBe(false);
  expect((await call(member.request,'GET',`boards/${board}/people?q=agent1@example.com`)).body.map((one:{id:string})=>one.id)).toEqual([people.agent1]);
  expect((await call(member.request,'POST',`boards/${board}/members`,{person:people.agent1,role:'admin'})).body).toEqual({error:'adminOnly'});
  expect((await call(member.request,'POST',`boards/${board}/members`,{person:people.agent1,role:'observer'})).status).toBe(201);
  expect((await call(member.request,'DELETE',`boards/${board}/members/${people.reviewer}`)).body).toEqual({error:'adminOnly'});
  expect((await call(observer.request,'POST',`boards/${board}/members`,{email:'omar@example.com',role:'observer'})).body).toEqual({error:'adminOnly'});
  expect((await call(member.request,'DELETE',`boards/${board}/members/${people.agent1}`)).status).toBe(200);
  expect((await call(admin.request,'PATCH',`boards/${board}`,{addingMembers:'admins'})).status).toBe(200);
  expect((await call(member.request,'POST',`boards/${board}/members`,{person:people.agent1,role:'observer'})).body).toEqual({error:'adminOnly'});

  // Company editing: a Member of the Company who reads the board changes it and joins it unasked; a Viewer stays an
  // Observer, a private board stays its members', and turned off it is read only again.
  const list=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  expect((await call(outsider.request,'POST',`boards/${board}/lists`,{name:'Theirs'})).body).toEqual({error:'readOnly'});
  expect((await call(admin.request,'PATCH',`boards/${board}`,{companyEditing:true})).status).toBe(200);
  expect((await call(outsider.request,'GET',`boards/${board}`)).body.you).toMatchObject({role:'member',member:false});
  expect((await call(outsider.request,'POST',`lists/${list}/cards`,{name:'From the Company'})).status).toBe(201);
  expect((await call(viewer.request,'POST',`lists/${list}/cards`,{name:'No'})).body).toEqual({error:'readOnly'});
  expect((await call(admin.request,'PATCH',`boards/${board}`,{visibility:'private'})).status).toBe(200);
  expect((await call(outsider.request,'GET',`boards/${board}`)).status).toBe(404);
  expect((await call(admin.request,'PATCH',`boards/${board}`,{visibility:'company'})).status).toBe(200);
  expect((await call(admin.request,'PATCH',`boards/${board}`,{companyEditing:false})).status).toBe(200);
  expect((await call(outsider.request,'POST',`lists/${list}/cards`,{name:'No'})).body).toEqual({error:'readOnly'});
  expect((await call(admin.request,'PATCH',`boards/${board}`,{companyEditing:true})).status).toBe(200);
  expect((await call(outsider.request,'POST',`boards/${board}/join`)).body).toEqual({board,role:'member'});
  expect((await call(outsider.request,'POST',`boards/${board}/join`)).body).toEqual({error:'alreadyMember'});
  expect((await call(admin.request,'GET',`boards/${board}/members`)).body.members.map((one:{id:string,role:string})=>[one.id,one.role]))
   .toContainEqual([people.agent1,'member']);

  // What card fronts and list heads show is each board's, read by everyone on it.
  for(const body of [{showComplete:false},{covers:false},{cardCounts:true}]) expect((await call(admin.request,'PATCH',`boards/${board}`,body)).status).toBe(200);
  // Card aging is a board feature (#1386): its style is set only while it is on, and it is turned off as a feature.
  expect(await call(admin.request,'PATCH',`boards/${board}`,{cardAging:'wear'})).toEqual({status:403,body:{error:'featureOff'}});
  expect((await call(admin.request,'PATCH',`boards/${board}/features`,{feature:'cardAging',on:true})).status).toBe(200);
  expect(await call(admin.request,'PATCH',`boards/${board}`,{cardAging:'off'})).toEqual({status:400,body:{error:'settingInvalid'}});
  expect((await call(admin.request,'PATCH',`boards/${board}`,{cardAging:'wear'})).status).toBe(200);
  expect((await call(viewer.request,'GET',`boards/${board}`)).body.settings)
   .toEqual({commenting:'members',addingMembers:'admins',companyEditing:true,showComplete:false,covers:false,cardCounts:true,cardAging:'wear',votingFrom:'members',votesHidden:false});
  // A setting set to what it is writes nothing.
  const settled=(await activityCount(board));
  expect((await call(admin.request,'PATCH',`boards/${board}`,{cardAging:'wear'})).status).toBe(200);
  expect((await activityCount(board))).toBe(settled);

  // Every change is an entry, newest first, with the names the Activity panel writes it with.
  const entries=(await activity(admin.request,board)).map(entry=>[entry.kind,entry.before,entry.after]);
  expect(entries.slice(0,6)).toEqual([
   ['board.setting',{cardAging:'fade'},{cardAging:'wear'}],['board.feature',{feature:'cardAging',on:false},{feature:'cardAging',on:true,cardAging:'fade'}],
   ['board.setting',{cardCounts:false},{cardCounts:true}],
   ['board.setting',{covers:true},{covers:false}],['board.setting',{showComplete:true},{showComplete:false}],
   ['member.joined',null,{person:people.agent1,role:'member'}],
  ]);
  expect(entries).toContainEqual(['board.renamed',{name:'Settings'},{name:'Content plan'}]);
  expect(entries).toContainEqual(['board.described',{description:''},{description:'The plan for December.'}]);
  const joined=(await activity(admin.request,board)).find(entry=>entry.kind==='member.joined')!;
  expect([joined.person.id,joined.subjectName]).toEqual([people.agent1,(await laneRowsAsync(`select name from public.people where id='${people.agent1}'`))[0].name]);
  const made=(await activity(admin.request,board)).find(entry=>entry.kind==='card.created')!;
  expect([made.cardName,made.listName]).toEqual(['From the Company','Ideas']);
  // The Comments tab reads comments alone: there are none yet (#1376 adds them).
  expect((await call(admin.request,'GET',`boards/${board}/activity?only=comments`)).body).toEqual([]);
 } finally { await Promise.all([admin,member,observer,viewer,owner,outsider].map(one=>one.context.close())); }
});

test('through the gate, a board is starred, watched, copied with or without its cards, closed, reopened and deleted once closed',async({browser})=>{
 const admin=await signedIn(browser,'reviewer@example.com');
 const member=await signedIn(browser,'manager@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 try {
  const first=(await call(admin.request,'POST','boards',{name:'Alpha plan'})).body.id as string;
  const board=(await call(admin.request,'POST','boards',{name:'Omega plan',visibility:'company'})).body.id as string;
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  const ideas=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body;
  const done=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Done'})).body;
  const gone=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Gone'})).body;
  for(const name of ['One','Two']) await call(admin.request,'POST',`lists/${ideas.id}/cards`,{name});
  const archivedCard=(await call(admin.request,'POST',`lists/${done.id}/cards`,{name:'Old'})).body.id;
  await call(admin.request,'POST',`lists/${done.id}/archive-cards`,{which:'all'});
  await call(admin.request,'PATCH',`lists/${gone.id}`,{archived:true});
  await call(admin.request,'PATCH',`lists/${ideas.id}`,{colour:'teal'});
  await call(admin.request,'PATCH',`boards/${board}`,{cardCounts:true});
  await call(admin.request,'PATCH',`boards/${board}`,{description:'Kept'});

  // A star is each person's own and puts the board first in their boards; a Viewer stars and watches too.
  const order=async(request:APIRequestContext)=>(await call(request,'GET','boards')).body.map((one:{name:string})=>one.name).filter((name:string)=>/^(Alpha|Omega) plan$/.test(name));
  expect(await order(viewer.request)).toEqual(['Alpha plan','Omega plan']);
  expect((await call(viewer.request,'PUT',`boards/${board}/star`,{starred:true})).body).toEqual({id:board,starred:true});
  expect(await order(viewer.request)).toEqual(['Omega plan','Alpha plan']);
  expect((await call(viewer.request,'GET','boards')).body.find((one:{id:string})=>one.id===board).starred).toBe(true);
  expect(await order(admin.request)).toEqual(['Alpha plan','Omega plan']);
  expect((await call(viewer.request,'PUT',`boards/${board}/watch`,{watching:true})).body).toEqual({id:board,watching:true});
  expect((await call(viewer.request,'GET',`boards/${board}`)).body.you).toMatchObject({starred:true,watching:true});
  expect((await call(admin.request,'GET',`boards/${board}`)).body.you).toMatchObject({starred:false,watching:false});
  expect((await activity(admin.request,board))[0]).toMatchObject({kind:'board.watched',person:{id:people.viewer},after:{watching:true}});
  expect((await call(viewer.request,'PUT',`boards/${board}/star`,{starred:false})).status).toBe(200);
  expect(await order(viewer.request)).toEqual(['Alpha plan','Omega plan']);

  // A copy with its cards, and one without, by a Member of the Company who reads it: its maker its Admin, its open lists
  // in order with what is set on them, its settings and description; nothing archived.
  const copied=(await call(member.request,'POST',`boards/${board}/copy`,{name:'Omega copy',visibility:'private'})).body;
  expect([copied.name,copied.visibility]).toEqual(['Omega copy','private']);
  const copy=(await call(member.request,'GET',`boards/${copied.id}`)).body;
  expect(copy.lists.map((list:{name:string,colour:string|null,cards:Array<{name:string}>})=>[list.name,list.colour,list.cards.map(card=>card.name)]))
   .toEqual([['Ideas','teal',['One','Two']],['Done',null,[]]]);
  expect([copy.description,copy.settings.cardCounts,copy.you.role,copy.archivedLists]).toEqual(['Kept',true,'admin',[]]);
  expect((await call(member.request,'GET',`boards/${copied.id}/archived`)).body).toEqual({cards:[],lists:[]});
  const bare=(await call(admin.request,'POST',`boards/${board}/copy`,{name:'Omega bare',cards:false})).body;
  expect(bare.visibility,'a copy is seen by whom its board is').toBe('company');
  // A private board's copy stays private unless another audience is chosen.
  const hidden=(await call(admin.request,'POST','boards',{name:'Hidden plan',visibility:'private'})).body.id as string;
  expect((await call(admin.request,'POST',`boards/${hidden}/copy`,{name:'Hidden copy'})).body.visibility).toBe('private');
  // Closed, a private board's page tells a Member of the Company not on it that it takes no request, with no form.
  expect((await call(admin.request,'PATCH',`boards/${hidden}`,{closed:true})).status).toBe(200);
  const closedPage=await (await member.request.get(`${addon}/b/${hidden}`)).text();
  expect([closedPage.includes(en.closedNoRequests),closedPage.includes('/ask"')]).toEqual([true,false]);
  expect((await call(admin.request,'GET',`boards/${bare.id}`)).body.lists.map((list:{name:string,cards:unknown[]})=>[list.name,list.cards.length])).toEqual([['Ideas',0],['Done',0]]);
  const copyEntries=(await activity(member.request,copied.id)).map(entry=>[entry.kind,entry.after?.copiedFrom]);
  expect(copyEntries.at(-1)).toEqual(['board.created',board]);
  expect(copyEntries.filter(([kind])=>kind==='list.created').map(([,from])=>from)).toEqual([done.id,ideas.id]);
  expect(copyEntries.filter(([kind])=>kind==='card.created')).toHaveLength(2);
  // Its labels are entries of their own on the bare copy too (#1683): its creation, its two lists, and each label.
  expect((await activityCount(bare.id))).toBe(3+copy.labels.length);

  // Closed by its Admin: read by everyone as it was, changed by no one, out of the boards list and in the closed ones.
  const link=(await call(admin.request,'PUT',`boards/${board}/link`,{role:'member'})).body.token as string;
  expect((await call(admin.request,'PATCH',`boards/${board}`,{closed:true})).body).toEqual({id:board,closed:true});
  // Nobody joins it, by its link or by asking, and nobody leaves it, while it is closed; its link's page says so.
  const origin=new URL(admin.page.url()).origin;
  const before=(await activityCount(board));
  expect(await (await viewer.request.get(`${addon}/join/${link}`)).text()).toContain(en.closedInvitation);
  const joined=await viewer.request.post(`${addon}/join/${link}`,{maxRedirects:0,headers:{origin}});
  expect([joined.status(),joined.headers().location?.endsWith(`join/${link}`)]).toEqual([303,true]);
  expect((await call(viewer.request,'POST',`boards/${board}/requests`)).body).toEqual({error:'boardClosed'});
  expect((await call(member.request,'DELETE',`boards/${board}/members/${people.manager}`)).body).toEqual({error:'boardClosed'});
  expect((await laneRowsAsync(`select count(*)::int as n from plan_board.members where board_id='${board}'`))).toEqual([{n:2}]);
  expect((await activityCount(board))).toBe(before);
  const closed=(await call(member.request,'GET',`boards/${board}`)).body;
  expect([closed.closed,closed.you.mayComment,closed.lists.length]).toEqual([true,false,2]);
  for(const [method,path,body] of [['POST',`boards/${board}/lists`,{name:'No'}],['PATCH',`lists/${ideas.id}`,{name:'No'}],['POST',`lists/${ideas.id}/cards`,{name:'No'}],
   ['PATCH',`boards/${board}`,{name:'No'}],['POST',`boards/${board}/archived`,{act:'restore',cards:[archivedCard]}]] as const) {
   expect((await call(member.request,method,path,body)).body,`${method} ${path}`).toEqual({error:'boardClosed'});
  }
  expect((await call(admin.request,'PATCH',`boards/${board}`,{cardCounts:false})).body).toEqual({error:'boardClosed'});
  expect((await call(admin.request,'GET','boards')).body.map((one:{id:string})=>one.id)).not.toContain(board);
  expect((await call(member.request,'GET','boards?closed=1')).body.map((one:{id:string})=>one.id)).toContain(board);
  expect((await call(member.request,'PATCH',`boards/${board}`,{closed:false})).body).toEqual({error:'adminOnly'});
  // Reopened, it is changed again; closed once more, its Admin deletes it with everything on it.
  expect((await call(admin.request,'PATCH',`boards/${board}`,{closed:false})).body).toEqual({id:board,closed:false});
  expect((await call(member.request,'POST',`boards/${board}/lists`,{name:'After'})).status).toBe(201);
  expect((await activity(admin.request,board)).slice(0,3).map(entry=>entry.kind)).toEqual(['list.created','board.reopened','board.closed']);
  expect((await call(admin.request,'PATCH',`boards/${board}`,{closed:true})).status).toBe(200);
  expect((await call(member.request,'DELETE',`boards/${board}`)).body).toEqual({error:'adminOnly'});
  expect((await call(admin.request,'DELETE',`boards/${board}`)).body).toEqual({id:board});
  expect((await call(admin.request,'GET',`boards/${board}`)).status).toBe(404);
  expect((await laneRowsAsync(`select (select count(*) from plan_board.lists where board_id='${board}')::int as lists,(select count(*) from plan_board.cards where board_id='${board}')::int as cards,
   (select count(*) from plan_board.activity where board_id='${board}')::int as activity,(select count(*) from plan_board.board_watchers where board_id='${board}')::int as watchers`)))
   .toEqual([{lists:0,cards:0,activity:0,watchers:0}]);
  // The other board and the copies stay.
  expect((await call(admin.request,'GET',`boards/${first}`)).status).toBe(200);
  expect((await call(member.request,'GET',`boards/${copied.id}`)).status).toBe(200);
 } finally { await Promise.all([admin,member,viewer].map(one=>one.context.close())); }
});

test('a copy whose Visibility was not chosen keeps the board private when its Admin makes it private while Copy is open (#1690)',async({browser})=>{
 const admin=await signedIn(browser,'reviewer@example.com');
 const member=await signedIn(browser,'manager@example.com');
 try {
  const board=(await call(admin.request,'POST','boards',{name:'Changing audience',visibility:'company'})).body.id as string;
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  await member.page.goto(`${frame}/b/${board}`);
  const inner=member.page.frameLocator('iframe');
  // The Member opens Copy, which shows the audience the board has then.
  await openPanel(inner,en,'copy');
  await expect(inner.locator('#copy-board-visibility')).toHaveValue('company');
  // Its Admin makes it private while the form is open, and the Member chooses no audience of their own.
  expect((await call(admin.request,'PATCH',`boards/${board}`,{visibility:'private'})).status).toBe(200);
  await inner.locator('#copy-board-name').fill('Changed audience copy');
  await inner.locator('#copy-board-button').click();
  await expect(inner.getByRole('button',{name:fill(en.boardNameSwitches,'Changed audience copy')})).toBeVisible();
  // The copy is private, as the store reads the source when the copy is made, not the company the form still showed.
  expect((await laneRowsAsync("select visibility from plan_board.boards where name='Changed audience copy'"))).toEqual([{visibility:'private'}]);
 } finally { await Promise.all([admin.context.close(),member.context.close()]); }
});

test('while a board is being copied the panel says so, and a second press makes no second copy',async({browser})=>{
 const admin=await signedIn(browser,'reviewer@example.com');
 try {
  const board=(await call(admin.request,'POST','boards',{name:'A year of posts'})).body.id as string;
  await admin.page.goto(`${frame}/b/${board}`);
  const inner=admin.page.frameLocator('iframe');
  // The copy of a large board, which takes seconds, is stood in for by an answer held back.
  let asked=0; let answer=()=>{}; const held=new Promise<void>(resolve=>{ answer=resolve; });
  await admin.page.route(`**/plan/addon/api/boards/${board}/copy`,async route=>{ asked++; await held; await route.continue(); });
  await openPanel(inner,en,'copy');
  // The old name is chosen whole, so the new one is typed over it (#5218).
  await expect(inner.locator('#copy-board-name')).toHaveValue('A year of posts');
  await expect(inner.locator('#copy-board-name')).toBeFocused();
  await inner.locator('#copy-board-name').pressSequentially('Next year');
  await inner.locator('#copy-board-button').click();
  await expect(inner.getByText(en.copyBoardWorking)).toBeVisible();
  await expect(inner.locator('#copy-board-button')).toBeDisabled();
  await inner.locator('#copy-board-name').press('Enter');
  await inner.locator('#copy-board-button').click({force:true});
  answer();
  await expect(inner.locator('#board-name')).toHaveText('Next year');
  expect(asked).toBe(1);
  expect(await laneRowsAsync("select count(*)::int as n from plan_board.boards where name='Next year'")).toEqual([{n:1}]);
 } finally { await admin.context.close(); }
});

test('through the gate, a board\'s archived items are searched, restored and deleted, one or many at once, each an activity entry',async({browser})=>{
 const admin=await signedIn(browser,'reviewer@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 try {
  const board=(await call(admin.request,'POST','boards',{name:'Archive'})).body.id as string;
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.viewer,role:'observer'})).status).toBe(201);
  const a=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Drafts'})).body.id as string;
  const b=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Shelved ideas'})).body.id as string;
  const cards:Record<string,string>={};
  for(const name of ['Reel one','Reel two','Story','Post']) cards[name]=(await call(admin.request,'POST',`lists/${a}/cards`,{name})).body.id;
  cards.Shelved=(await call(admin.request,'POST',`lists/${b}/cards`,{name:'Shelved reel'})).body.id;
  await call(admin.request,'POST',`lists/${b}/archive-cards`,{which:'all'});
  await call(admin.request,'POST',`lists/${a}/archive-cards`,{which:'all'});
  await call(admin.request,'PATCH',`lists/${b}`,{archived:true});

  const archived=async(q='')=>(await call(viewer.request,'GET',`boards/${board}/archived${q?`?q=${encodeURIComponent(q)}`:''}`)).body;
  const all=await archived();
  expect(all.cards.map((card:{name:string,listName:string,listArchived:boolean})=>[card.name,card.listName,card.listArchived]).sort())
   .toEqual([['Post','Drafts',false],['Reel one','Drafts',false],['Reel two','Drafts',false],['Shelved reel','Shelved ideas',true],['Story','Drafts',false]]);
  expect(all.lists.map((list:{name:string})=>list.name)).toEqual(['Shelved ideas']);
  // Searched by name, in any case.
  expect((await archived('REEL')).cards.map((card:{name:string})=>card.name).sort()).toEqual(['Reel one','Reel two','Shelved reel']);
  expect((await archived('shelved')).lists.map((list:{name:string})=>list.name)).toEqual(['Shelved ideas']);
  expect(await archived('nothing like it')).toEqual({cards:[],lists:[]});

  // Refused, leaving no activity: an Observer's act, an act not offered, a list deleted, nothing chosen, an id not one.
  const before=(await activityCount(board));
  for(const [who,body,status,said] of [[viewer,{act:'restore',cards:[cards.Story]},403,'readOnly'],[admin,{act:'burn',cards:[cards.Story]},400,'actInvalid'],
   [admin,{act:'delete',lists:[b]},400,'actInvalid'],[admin,{act:'restore'},400,'itemsInvalid'],[admin,{act:'restore',cards:['x']},400,'itemsInvalid']] as const) {
   expect((await call(who.request,'POST',`boards/${board}/archived`,body)).body,JSON.stringify(body)).toEqual({error:said});
   expect((await call(who.request,'POST',`boards/${board}/archived`,body)).status).toBe(status);
  }
  expect((await activityCount(board))).toBe(before);

  // One card restored, where it was in its list; one deleted for good.
  expect((await call(admin.request,'POST',`boards/${board}/archived`,{act:'restore',cards:[cards.Story]})).body).toEqual({act:'restore',lists:[],cards:[cards.Story],waiting:[]});
  expect((await call(admin.request,'POST',`boards/${board}/archived`,{act:'delete',cards:[cards.Post]})).body).toEqual({act:'delete',lists:[],cards:[cards.Post],waiting:[]});
  // Many at once: a card whose list is archived waits for its list; with its list, both come back.
  const many=(await call(admin.request,'POST',`boards/${board}/archived`,{act:'restore',cards:[cards['Reel one'],cards.Shelved]})).body;
  expect(many).toEqual({act:'restore',lists:[],cards:[cards['Reel one']],waiting:[cards.Shelved]});
  expect((await call(admin.request,'POST',`boards/${board}/archived`,{act:'restore',lists:[b],cards:[cards.Shelved]})).body)
   .toEqual({act:'restore',lists:[b],cards:[cards.Shelved],waiting:[]});
  // Deleting a card already gone acts on nothing.
  expect((await call(admin.request,'POST',`boards/${board}/archived`,{act:'delete',cards:[cards.Post,cards['Reel two']]})).body.cards).toEqual([cards['Reel two']]);
  const read=(await call(admin.request,'GET',`boards/${board}`)).body;
  expect(read.lists.map((list:{name:string,cards:Array<{name:string}>})=>[list.name,list.cards.map(card=>card.name)])).toEqual([['Drafts',['Reel one','Story']],['Shelved ideas',['Shelved reel']]]);
  expect(await archived()).toEqual({cards:[],lists:[]});
  expect((await laneRowsAsync(`select count(*)::int as n from plan_board.cards where id in ('${cards.Post}','${cards['Reel two']}')`))).toEqual([{n:0}]);
  const entries=(await activity(admin.request,board)).slice(0,6).map(entry=>[entry.kind,entry.card??entry.listName,entry.cardName??entry.before?.name??null]);
  expect(entries).toEqual([
   ['card.deleted',cards['Reel two'],'Reel two'],['card.restored',cards.Shelved,'Shelved reel'],['list.restored','Shelved ideas',null],
   ['card.restored',cards['Reel one'],'Reel one'],['card.deleted',cards.Post,'Post'],['card.restored',cards.Story,'Story'],
  ]);

  // A list moved to a board the reader does not read is named there as it is now, and here no more: its new names stay
  // on the board it went to.
  const away=(await call(admin.request,'POST','boards',{name:'Away',visibility:'private'})).body.id as string;
  const leaving=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Leaving'})).body.id as string;
  const goer=(await call(admin.request,'POST',`lists/${leaving}/cards`,{name:'Goer'})).body.id as string;
  expect((await call(admin.request,'PATCH',`lists/${leaving}`,{board:away,position:1})).status).toBe(200);
  expect((await call(admin.request,'PATCH',`lists/${leaving}`,{name:'Secret list'})).status).toBe(200);
  expect((await call(admin.request,'PATCH',`cards/${goer}`,{name:'Secret card'})).status).toBe(200);
  const left=await activity(viewer.request,board);
  expect(JSON.stringify(left)).not.toContain('Secret');
  expect(left.find(entry=>entry.card===goer)).toMatchObject({kind:'card.created',cardName:null,listName:null,after:{name:'Goer'}});
 } finally { await Promise.all([admin.context.close(),viewer.context.close()]); }
});

// A board of a year has more archived cards than one read gives: the panel says so and reads on, and Select all is of those shown.
test('the archive goes past its first thousand cards, each once, and an act on more than that reaches them all',async({browser})=>{
 const admin=await signedIn(browser,'reviewer@example.com');
 try {
  const board=(await call(admin.request,'POST','boards',{name:'Long archive'})).body.id as string;
  const list=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Published'})).body.id as string;
  const card=(await call(admin.request,'POST',`lists/${list}/cards`,{name:'Post 0'})).body.id as string;
  // All archived in one press, so all at one time: the cursor tells them apart by their id.
  await query(`insert into plan_board.cards(company_id,board_id,list_id,name,position,created_by) select company_id,board_id,list_id,'Post '||n,position+n*1024,created_by from plan_board.cards,generate_series(1,1002) n where id='${card}'`);
  await call(admin.request,'POST',`lists/${list}/archive-cards`,{which:'all'});
  const first=(await call(admin.request,'GET',`boards/${board}/archived`)).body;
  const rest=(await call(admin.request,'GET',`boards/${board}/archived?after=${encodeURIComponent(first.next)}`)).body;
  expect([first.cards.length,rest.cards.length,rest.next]).toEqual([1000,3,undefined]);
  expect(new Set([...first.cards,...rest.cards].map((one:{id:string})=>one.id)).size).toBe(1003);
  await admin.page.goto(`${frame}/b/${board}`);
  const inner=admin.page.frameLocator('iframe');
  await openPanel(inner,en,'archived');
  await expect(inner.locator('.archive-items li')).toHaveCount(1000);
  await expect(inner.getByText(en.selectAllShown)).toBeVisible();
  await inner.getByRole('button',{name:fill(en.archivedMore,1000)}).click();
  await expect(inner.locator('.archive-items li')).toHaveCount(1003);
  await inner.locator('#archive-all').check();
  await expect(inner.getByText(fill(en.chosenCount,1003))).toBeVisible();
  await inner.locator('#restore-chosen').click();
  await expect(inner.getByText(fill(en.restoredCount,1003))).toBeVisible({timeout:30_000});
  expect((await laneRowsAsync(`select count(*)::int as n from plan_board.cards where board_id='${board}' and archived_at is not null`))).toEqual([{n:0}]);
 } finally { await admin.context.close(); }
});

test('the archive shows, chooses and confirms only the current search\'s results (#1690)',async({browser})=>{
 const admin=await signedIn(browser,'reviewer@example.com');
 try {
  const board=(await call(admin.request,'POST','boards',{name:'Searched archive'})).body.id as string;
  const list=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Drafts'})).body.id as string;
  for(const name of ['Reel one','Reel two','Story']) expect((await call(admin.request,'POST',`lists/${list}/cards`,{name})).status).toBe(201);
  await call(admin.request,'POST',`lists/${list}/archive-cards`,{which:'all'});
  await admin.page.goto(`${frame}/b/${board}`);
  const inner=admin.page.frameLocator('iframe');
  const items=inner.locator('.archive-items li');
  const search=inner.getByRole('searchbox',{name:en.searchArchive});
  await openPanel(inner,en,'archived');
  await expect(items).toHaveCount(3);

  // A search's results, its choices and its confirmation are its own: another search takes none of them.
  await search.fill('reel');
  await expect(items).toHaveCount(2);
  await inner.locator('#archive-all').check();
  await expect(inner.getByText(fill(en.chosenCount,2))).toBeVisible();
  await inner.locator('#delete-chosen').click();
  await expect(inner.getByText(fill(en.deleteCardsSure,2))).toBeVisible();
  await search.fill('story');
  await expect(inner.getByText(fill(en.deleteCardsSure,2))).toHaveCount(0);
  await expect(inner.locator('#delete-chosen')).toHaveCount(0);
  await expect(items).toHaveCount(1);
  await expect(items).toContainText('Story');
  await expect(items).not.toContainText('Reel');

  // An answer to the search before this one, arriving after it, is dropped: the results stay this search's alone.
  let release=()=>{}, reached=()=>{};
  const held=new Promise<void>(resolve=>{ release=resolve; }), asked=new Promise<void>(resolve=>{ reached=resolve; });
  let holding=true;
  await admin.page.route(`**/api/boards/${board}/archived*`,async route=>{
   if(!holding||!route.request().url().includes('q=reel')) { await route.continue(); return; }
   holding=false; reached();
   const stale=await route.fetch();
   await held;
   await route.fulfill({response:stale});
  });
  await search.fill('reel');
  await asked;
  // Nothing of the search before is offered while this one's own results are on the way: no items and no Select all.
  await expect(items).toHaveCount(0);
  await expect(inner.locator('#archive-all')).toHaveCount(0);
  await search.fill('story');
  await expect(items).toHaveCount(1);
  const arrived=admin.page.waitForEvent('requestfinished',request=>request.url().includes('q=reel'));
  release();
  await arrived;
  // Drawn again from what the page kept: the answer for the search before is not part of this one's results.
  await inner.locator('#archive-lists').click();
  await inner.locator('#archive-cards').click();
  await expect(items).toHaveCount(1);
  await expect(items).toContainText('Story');
  await expect(items).not.toContainText('Reel');

  // What is chosen now, and deleted, is the current search's one card: the other search's stay.
  await inner.locator('#archive-all').check();
  await expect(inner.getByText(fill(en.chosenCount,1))).toBeVisible();
  await inner.locator('#delete-chosen').click();
  await inner.locator('#confirm-delete').click();
  await expect(inner.getByText(en.noArchivedMatch)).toBeVisible();
  expect((await laneRowsAsync(`select name from plan_board.cards where board_id='${board}' and archived_at is not null order by name`))).toEqual([{name:'Reel one'},{name:'Reel two'}]);
 } finally {
  await admin.context.close();
 }
});

/** The board's menu opened at one of its panels. */
async function openPanel(inner:FrameLocator,t:Record<string,string>,item:string) {
 // Power-Ups is a dialog of its own over the board (#2361): it is closed before the board's menu is opened.
 if(await inner.locator('#power-ups-backdrop').isVisible()) await inner.locator('#power-ups-close').click();
 if(!await inner.locator('#board-menu').isVisible()) await inner.getByRole('button',{name:t.boardMenu,exact:true}).click();
 else if(await inner.locator('#board-menu-back').isVisible()) await inner.locator('#board-menu-back').click();
 await inner.locator(`#menu-${item}`).click();
}
const listNames=async(inner:FrameLocator)=>inner.locator('.list .list-name').allInnerTexts();

const t=en;
test(`an Admin uses the board menu and sees each change as it was recorded`,async({browser})=>{
 const admin=await signedIn(browser,'reviewer@example.com');
 const member=await signedIn(browser,'manager@example.com');
 try {
  const name=`Menu en`;
  const board=(await call(admin.request,'POST','boards',{name})).body.id as string;
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  const ideas=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const done=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Done'})).body.id as string;
  const cards:Record<string,string>={};
  for(const card of ['Fresh','Stale','Finished']) cards[card]=(await call(admin.request,'POST',`lists/${ideas}/cards`,{name:card})).body.id;
  for(const card of ['Old reel','Old story']) cards[card]=(await call(admin.request,'POST',`lists/${done}/cards`,{name:card})).body.id;
  await call(admin.request,'POST',`lists/${done}/archive-cards`,{which:'all'});
  // A complete card (the card front's own ticket marks it) and one nobody changed for three weeks.
  await query(`update plan_board.cards set complete=true where id='${cards.Finished}';
   update plan_board.cards set created_at=now()-interval '21 days' where id='${cards.Stale}';
   update plan_board.activity set at=now()-interval '21 days' where card_id='${cards.Stale}'`);

  const page=admin.page;
  await page.goto(`${frame}/b/${board}`);
  const inner=page.frameLocator('iframe');
  await expect(inner.locator('html')).toHaveAttribute('lang','en');
  await expect.poll(()=>listNames(inner)).toEqual(['Ideas','Done']);
  const card=(named:string)=>inner.locator('.card',{hasText:named});
  // The complete status shows on a front, as the board's setting says by default: its box checked (#1378).
  await expect(card('Finished').getByRole('checkbox',{name:fill(t.markComplete,'Finished')})).toHaveAttribute('aria-checked','true');

  // Renamed in place, from the board menu (#4547: the name itself opens the switcher).
  await inner.locator('#board-menu-button').click();
  await inner.getByRole('button',{name:t.renameBoard,exact:true}).click();
  await inner.getByRole('textbox',{name:t.boardName}).fill(`${name} renamed`);
  await inner.getByRole('textbox',{name:t.boardName}).press('Enter');
  await expect(inner.getByRole('button',{name:fill(t.boardNameSwitches,`${name} renamed`)})).toBeVisible();
  // Starred: first in the Boards switcher, marked.
  await inner.getByRole('button',{name:t.starBoard,exact:true}).first().click();
  await expect(inner.locator('#star-button')).toHaveAttribute('aria-pressed','true');
  await inner.getByRole('button',{name:fill(t.boardNameSwitches,`${name} renamed`)}).click();
  await expect(inner.locator('#switcher a').first()).toHaveAttribute('aria-label',fill(t.openStarredBoard,`${name} renamed`));
  await page.keyboard.press('Escape');

  // About: its description saved. The board's people, which About reads once, are held so that their read draws the
  // panel again while the description is saved.
  let releasePeople=()=>{}, releaseSave=()=>{};
  const peopleHeld=new Promise<void>(resolve=>{ releasePeople=resolve; }), saveHeld=new Promise<void>(resolve=>{ releaseSave=resolve; });
  const peopleRead=`**/api/boards/${board}/members`, saved=`**/api/boards/${board}`;
  await page.route(peopleRead,async route=>{ await peopleHeld; await route.continue(); });
  await page.route(saved,async route=>{ if(route.request().method()==='PATCH') await saveHeld; await route.continue(); });
  await openPanel(inner,t,'about');
  await expect(inner.getByRole('dialog',{name:t.aboutBoard})).toBeVisible();
  // What is typed stays, with its caret, while a change from someone else draws the panel again.
  const description=inner.getByRole('textbox',{name:t.description});
  await description.fill('What we post');
  const meanwhile=await call(member.request,'POST',`lists/${done}/cards`,{name:'Meanwhile'});
  expect(meanwhile.status).toBe(201);
  await expect(inner.locator('.card',{hasText:'Meanwhile'})).toBeVisible();
  await expect(description).toHaveValue('What we post');
  await expect(description).toBeFocused();
  await page.keyboard.type(' in December.');
  await expect(description).toHaveValue('What we post in December.');
  // Saved while the people's read draws the panel again: the box drawn meanwhile counts what was sent as saved, so a
  // description a Member changes after it shows.
  await inner.locator('#save-description').click();
  releasePeople();
  await expect(inner.locator('.about-admins')).toContainText('مراجع');
  releaseSave();
  await expect(inner.getByText(t.descriptionSaved)).toBeVisible();
  await page.unroute(peopleRead);
  await page.unroute(saved);
  expect((await call(member.request,'PATCH',`boards/${board}`,{description:'What we post in December, and when.'})).status).toBe(200);
  await expect(description).toHaveValue('What we post in December, and when.');

  // Settings: card counts on, the complete status off, card aging set to fade. Card aging is a board feature (#1386):
  // its style is offered in Settings once the board features panel turns it on, and fade is the style it starts with.
  await openPanel(inner,t,'settings');
  await inner.locator('#setting-cardCounts').check();
  await expect(inner.locator('.list',{has:inner.locator('.list-name:text-is("Ideas")')}).locator('.count')).toHaveText('3');
  await inner.locator('#setting-showComplete').uncheck();
  await expect(card('Finished').locator('.front-complete')).toHaveCount(0);
  await expect(inner.locator('#setting-cardAging')).toHaveCount(0);
  await openPanel(inner,t,'features');
  await inner.locator('#feature-cardAging').click();
  await expect(inner.locator('#feature-cardAging')).toHaveAttribute('aria-pressed','true');
  await openPanel(inner,t,'settings');
  await expect(inner.locator('#setting-cardAging').getByRole('radio',{name:t.agingFade})).toBeChecked();
  // Its style chosen in Settings: wear, then fade again, each an entry.
  await inner.locator('#setting-cardAging').getByRole('radio',{name:t.agingWear}).check();
  await expect.poll(async()=>(await call(admin.request,'GET',`boards/${board}`)).body.settings.cardAging).toBe('wear');
  await inner.locator('#setting-cardAging').getByRole('radio',{name:t.agingFade}).check();
  await expect.poll(async()=>(await call(admin.request,'GET',`boards/${board}`)).body.settings.cardAging).toBe('fade');
  await expect(card('Stale')).toHaveAttribute('data-age','2');
  // Its surface fades into its list; its words keep their full colour, as readable as a fresh card's.
  const look=(name:string)=>card(name).evaluate(element=>{ const style=getComputedStyle(element); return {opacity:style.opacity,color:style.color,background:style.backgroundColor}; });
  // Read again until neither card is being drawn anew (the setting's save redraws the board when it is answered).
  await expect.poll(async()=>{
   const [stale,fresh]=[await look('Stale'),await look('Fresh')];
   return {opacity:stale.opacity,sameColour:Boolean(fresh.color)&&stale.color===fresh.color,otherSurface:Boolean(fresh.background)&&stale.background!==fresh.background};
  }).toEqual({opacity:'1',sameColour:true,otherSurface:true});
  expect(await card('Fresh').getAttribute('data-age')).toBeNull();
  await inner.locator('#setting-commenting').getByRole('radio',{name:t.commentingObservers}).check();
  await expect.poll(async()=>(await call(admin.request,'GET',`boards/${board}`)).body.settings)
   .toEqual({commenting:'observers',addingMembers:'admins',companyEditing:false,showComplete:false,covers:true,cardCounts:true,cardAging:'fade',votingFrom:'members',votesHidden:false});
  // A Member reads the settings and changes none.
  await member.page.goto(`${frame}/b/${board}`);
  const theirs=member.page.frameLocator('iframe');
  await openPanel(theirs,t,'settings');
  await expect(theirs.getByText(t.settingsAdminsOnly)).toBeVisible();
  await expect(theirs.locator('#setting-cardCounts')).toBeDisabled();
  await expect(theirs.locator('.list',{has:theirs.locator('.list-name:text-is("Ideas")')}).locator('.count')).toHaveText('3');

  // Watch, from the menu.
  await openPanel(inner,t,'about');
  await inner.locator('#board-menu-back').click();
  await inner.locator('#menu-watch').click();
  await expect(inner.locator('#menu-watch')).toHaveAttribute('aria-checked','true');

  // Activity: All in words, and Comments, none yet.
  await openPanel(inner,t,'activity');
  await settled(inner.locator('#activity-list'),'the board\'s Activity');
  const shown=inner.locator('#activity-list li p');
  await expect(shown.first()).toHaveText(fill(t.didBoardWatched,'مراجع'));
  await expect(shown.filter({hasText:fill(t.didBoardRenamed,'مراجع','','',name)})).toHaveCount(1);
  await expect(shown.filter({hasText:fill(t.didCardCreated,'مراجع','Fresh','Ideas')})).toHaveCount(1);
  await expect(shown.filter({hasText:fill(t.didFeatureOn,'مراجع','','',t.featureCardAging)})).toHaveCount(1);
  await expect(shown.filter({hasText:fill(t.didBoardSetting,'مراجع','','',t.settingCardAging,t.agingFade)})).toHaveCount(1);
  await inner.getByRole('tab',{name:t.activityComments}).click();
  await expect(inner.getByText(t.noComments)).toBeVisible();

  // Archived items: searched, one restored, one deleted after its confirmation.
  await openPanel(inner,t,'archived');
  await expect(inner.locator('.archive-items li')).toHaveCount(2);
  await inner.getByRole('searchbox',{name:t.searchArchive}).fill('REEL');
  await expect(inner.locator('.archive-items li')).toHaveCount(1);
  await inner.getByRole('searchbox',{name:t.searchArchive}).fill('');
  await expect(inner.locator('.archive-items li')).toHaveCount(2);
  await inner.getByRole('button',{name:fill(t.restoreCard,'Old reel')}).click();
  await expect(inner.locator('.list',{has:inner.locator('.list-name:text-is("Done")')}).locator('.card',{hasText:'Old reel'})).toBeVisible();
  await inner.getByRole('button',{name:fill(t.deleteCard,'Old story')}).click();
  await expect(inner.getByText(fill(t.deleteCardsSure,1))).toBeVisible();
  await inner.locator('#confirm-delete').click();
  await expect(inner.getByText(t.noArchivedCards)).toBeVisible();
  expect((await laneRowsAsync(`select count(*)::int as n from plan_board.cards where id='${cards['Old story']}'`))).toEqual([{n:0}]);
  // Many at once: both lists' cards archived from their menus, then all chosen and restored together.
  await call(admin.request,'POST',`lists/${done}/archive-cards`,{which:'all'});
  await call(admin.request,'POST',`lists/${ideas}/archive-cards`,{which:'complete'});
  // Done's two (the card restored above and the one added while the description was typed) and Ideas' complete one.
  await expect(inner.locator('.archive-items li')).toHaveCount(3);
  await inner.locator('#archive-all').check();
  await expect(inner.getByText(fill(t.chosenCount,3))).toBeVisible();
  await inner.locator('#restore-chosen').click();
  await expect(inner.getByText(t.noArchivedCards)).toBeVisible();
  await expect(card('Finished')).toBeVisible();
  await page.screenshot({path:test.info().outputPath(`plan-board-menu-en.png`)});
  // The menu opens under the ⋯ that opened it, its end at the button's end (the new look, #3704), its back arrow on the
  // left and its close on the right, each 4 px in from the menu's own side.
  const box=(await inner.locator('#board-menu').boundingBox())!, opener=(await inner.locator('#board-menu-button').boundingBox())!;
  expect(Math.abs(opener.x+opener.width-(box.x+box.width))).toBeLessThan(2);
  const back=(await inner.locator('#board-menu-back').boundingBox())!, close=(await inner.locator('#board-menu .close').boundingBox())!;
  expect(Math.abs(back.x-box.x-4)).toBeLessThan(2);
  expect(Math.abs(box.x+box.width-(close.x+close.width)-4)).toBeLessThan(2);

  // Copied without its cards: the copy opens, with the lists and none of the cards.
  await openPanel(inner,t,'copy');
  await inner.locator('#copy-board-name').fill(`${name} copy`);
  await inner.locator('#copy-board-cards').uncheck();
  await inner.locator('#copy-board-button').click();
  await expect(inner.getByRole('button',{name:fill(t.boardNameSwitches,`${name} copy`)})).toBeVisible();
  await expect.poll(()=>listNames(inner)).toEqual(['Ideas','Done']);
  await expect(inner.locator('.card')).toHaveCount(0);

  // Closed: the board says so, read only, for its Member too; reopened from the banner; closed again and deleted.
  await page.goto(`${frame}/b/${board}`);
  await openPanel(inner,t,'close');
  await inner.locator('#close-board-button').click();
  await expect(inner.locator('#closed-banner')).toContainText(t.boardClosedSaid);
  await expect(inner.getByRole('button',{name:`+ ${t.addCard}`})).toHaveCount(0);
  await member.page.reload();
  await expect(theirs.locator('#closed-banner')).toHaveText(t.boardClosedSaid);
  await expect(theirs.locator('#reopen-board')).toHaveCount(0);
  await inner.locator('#reopen-board').click();
  await expect(inner.locator('#closed-banner')).toBeHidden();
  await expect(inner.getByRole('button',{name:`+ ${t.addCard}`}).first()).toBeVisible();
  await openPanel(inner,t,'close');
  await inner.locator('#close-board-button').click();
  await inner.locator('#delete-board').click();
  await expect(inner.getByText(t.deleteBoardSaid)).toBeVisible();
  await inner.locator('#delete-board-button').click();
  await expect(inner.getByRole('heading',{name:t.planBoards})).toBeVisible();
  await expect(inner.getByRole('link',{name:fill(t.openBoard,`${name} renamed`)})).toHaveCount(0);
  expect((await laneRowsAsync(`select count(*)::int as n from plan_board.boards where id='${board}'`))).toEqual([{n:0}]);
 } finally {
  await Promise.all([admin.context.close(),member.context.close()]);
 }
});

test('through the gate, a copied board keeps its labels, and each card copied with it keeps its dates, members and labels (#1683)',async({browser})=>{
 const admin=await signedIn(browser,'reviewer@example.com');
 try {
  const board=(await call(admin.request,'POST','boards',{name:'Copy source'})).body.id as string;
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  const list=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const kept=(await call(admin.request,'POST',`lists/${list}/cards`,{name:'Kept'})).body.id as string;
  const done=(await call(admin.request,'POST',`lists/${list}/cards`,{name:'Done'})).body.id as string;
  // Two labels of its own after the six a board starts with, both on one card.
  const video=(await call(admin.request,'POST',`boards/${board}/labels`,{name:'Video',colour:'sky_bold'})).body.id as string;
  const pink=(await call(admin.request,'POST',`boards/${board}/labels`,{name:'Pink',colour:'pink_subtle'})).body.id as string;
  expect((await call(admin.request,'POST',`cards/${kept}/labels`,{label:video})).status).toBe(200);
  expect((await call(admin.request,'POST',`cards/${kept}/labels`,{label:pink})).status).toBe(200);
  // A member, a start, a due date, a weekly repeat with the zone it was set in and a reminder; and one card marked done.
  expect((await call(admin.request,'POST',`cards/${kept}/members`,{person:people.manager})).status).toBe(200);
  expect((await call(admin.request,'PATCH',`cards/${kept}`,{dates:{start:'2026-12-17T09:00:00.000Z',due:'2026-12-20T09:00:00.000Z',repeat:'weekly',reminder:60,zone:'Africa/Cairo'}})).status).toBe(200);
  expect((await call(admin.request,'PATCH',`cards/${done}`,{dates:{start:null,due:'2026-12-21T09:00:00.000Z',repeat:null,reminder:null,zone:null}})).status).toBe(200);
  expect((await call(admin.request,'PATCH',`cards/${done}`,{complete:true,due:'2026-12-21T09:00:00.000Z'})).body.complete).toBe(true);
  const source=(await call(admin.request,'GET',`boards/${board}`)).body;
  const wanted=source.labels.map((one:{name:string,colour:string})=>[one.name,one.colour]);
  // Copied without its cards: its labels come, in their order, each an entry, and there are no cards.
  const bare=(await call(admin.request,'POST',`boards/${board}/copy`,{name:'Bare copy',cards:false})).body.id as string;
  let read=(await call(admin.request,'GET',`boards/${bare}`)).body;
  expect(read.labels.map((one:{name:string,colour:string})=>[one.name,one.colour])).toEqual(wanted);
  expect(read.lists.map((one:{name:string,cards:unknown[]})=>[one.name,one.cards.length])).toEqual([['Ideas',0]]);
  expect((await activity(admin.request,bare)).filter(entry=>entry.kind==='label.created').map(entry=>[entry.after?.name,entry.after?.colour]).reverse()).toEqual(wanted);
  // Copied with its cards: each keeps its dates, its members who read the copy, and its labels as the copy's own.
  const copied=(await call(admin.request,'POST',`boards/${board}/copy`,{name:'Copy',cards:true})).body.id as string;
  read=(await call(admin.request,'GET',`boards/${copied}`)).body;
  expect(read.labels.map((one:{name:string,colour:string})=>[one.name,one.colour])).toEqual(wanted);
  const [theirKept,theirDone]=read.lists[0].cards;
  const sourceKept=source.lists[0].cards.find((one:{name:string})=>one.name==='Kept');
  expect(theirKept).toMatchObject({name:'Kept',start:sourceKept.start,due:sourceKept.due,repeat:sourceKept.repeat,reminder:sourceKept.reminder,complete:false,members:[people.manager]});
  expect(theirKept.labels.map((id:string)=>read.labels.find((one:{id:string})=>one.id===id)?.name)).toEqual(['Video','Pink']);
  expect(theirDone).toMatchObject({name:'Done',complete:true});
  expect((await laneRowsAsync(`select repeat_zone from plan_board.cards where id='${theirKept.id}'`))).toEqual([{repeat_zone:'Africa/Cairo'}]);
  // Each label made on the copy is an entry, as a list's move records the labels it makes on the board it goes to.
  expect((await activity(admin.request,copied)).filter(entry=>entry.kind==='label.created')).toHaveLength(wanted.length);
 } finally { await admin.context.close(); }
});

test('a Member of the Company joins a board whose Company editing is on with one press, and its Members add members when it lets them',async({browser})=>{
 const admin=await signedIn(browser,'reviewer@example.com');
 const outsider=await signedIn(browser,'agent1@example.com');
 try {
  const board=(await call(admin.request,'POST','boards',{name:'Open to the Company'})).body.id as string;
  await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ideas'});
  expect((await call(admin.request,'PATCH',`boards/${board}`,{companyEditing:true})).status).toBe(200);
  expect((await call(admin.request,'PATCH',`boards/${board}`,{addingMembers:'members'})).status).toBe(200);
  await outsider.page.goto(`${frame}/b/${board}`);
  const inner=outsider.page.frameLocator('iframe');
  // Not on it, they change it already, and join it unasked.
  await expect(inner.getByRole('button',{name:`+ ${en.addCard}`})).toBeVisible();
  await expect(inner.locator('#ask-button')).toHaveCount(0);
  await inner.locator('#join-button').click();
  await expect(inner.locator('#join-button')).toHaveCount(0);
  await expect(inner.locator('#your-role')).toHaveText(fill(en.yourRole,en.roleMember));
  // As a Member of a board that lets its Members add members, they invite someone, never as Admin.
  await inner.getByRole('button',{name:en.share,exact:true}).click();
  await expect(inner.locator('#invite-role option')).toHaveText([en.roleMember,en.roleObserver]);
  await inner.locator('#invite-who').fill('مدير');
  await inner.locator('#invite-found').getByRole('option',{name:'مدير'}).click();
  await inner.locator('#invite-button').click();
  await expect.poll(async()=>(await call(admin.request,'GET',`boards/${board}/members`)).body.members.map((one:{id:string})=>one.id)).toContain(people.manager);
 } finally { await Promise.all([admin.context.close(),outsider.context.close()]); }
});
