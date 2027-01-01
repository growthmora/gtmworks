import { readFileSync } from 'node:fs';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { test, expect, freshSeed, laneRowsAsync, laneRunAsync as query } from './fresh-seed';
import type { APIRequestContext, Browser, FrameLocator, Page } from '@playwright/test';
import { laneHermes } from './lane-hermes';
import { settled } from './settled';
import { signIn } from './sign-in';

// #5555: a Plan board's Admin names the one person who reviews its content; a Member, a person or an Agent, submits a
// card's finished content; and the reviewer answers one piece at a time in "Review content", a page of its own. Through
// gtmworks's gate and against the real database and storage: who may answer, what waits, what an answer does and does not
// do; then in the browser at 1440 and 390 px, with Arabic, English and mixed text, by keyboard too.
const people={omar:'20000000-0000-0000-0000-000000000001',manager:'20000000-0000-0000-0000-000000000002',reviewer:'20000000-0000-0000-0000-000000000003',
 viewer:'20000000-0000-0000-0000-000000000004',multi:'20000000-0000-0000-0000-000000000005'};
const company='10000000-0000-0000-0000-000000000001';
const nour={id:'a5555000-0000-4000-8000-000000000001',name:'Nour',profile:'ag-a5555000000040008000000000000001'};
const frame='/c/pq-learning/plan', addon='/c/pq-learning/plan/addon';
const {en}=cataloguesOf('addons/plan-board/messages');
const fill=(said:string,...values:Array<string|number>)=>said.replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)]??''));
const clip=readFileSync('tests/fixtures/plan-board-content.mp4');
const arabic='خصم 20% على كل الدورات 🎉\nاحجز مكانك قبل يوم Friday — link in bio', english='Spring intake is open.\nSix short courses, one price.';
type Attachment={id:string,name:string,file:string,type:string};
type Submission={id:string,version:number,state:string,changed:boolean,allowed:boolean,channels:{name:string,text:string,attachments:string[]}[],answer:{answer:string,reasons:string[],note:string|null,said?:string,by:{id:string,name:string},at:string}|null};
type Waiting={id:string,version:number,card:string,channels:{name:string,text:string,attachments:Attachment[]}[]};

let fake:Awaited<ReturnType<typeof laneHermes>>;
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(nour.profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await query(`insert into public.hermes_agents(id,company_id,name,is_default,profile) values ('${nour.id}','${company}','${nour.name}',false,'${nour.profile}') on conflict (id) do nothing;
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${people.manager}','${nour.id}') on conflict do nothing;`);
});
test.afterAll(async()=>{ await fake?.close(); });

const wide={width:1440,height:900}, phone={width:390,height:844};
async function signedIn(browser:Browser,email:string,viewport=wide) {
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
/** One call of the member tools' route, as the plugin makes it from the Engine. */
async function tool(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`/api/plan-board/member/${path}`,{method,headers:{authorization:`Bearer ${fake.settings.key}`,'x-gtmworks-profile':nour.profile,...(body===undefined?{}:{'content-type':'application/json'})},data:body===undefined?undefined:JSON.stringify(body)});
 return {status:answer.status(),body:read(await answer.text())};
}
async function attach(request:APIRequestContext,card:string,name:string,type:string,data:Buffer) {
 const answer=await request.fetch(`${addon}/api/cards/${card}/attachments`,{method:'POST',headers:{'content-type':type,'x-plan-board-upload':encodeURIComponent(name)},data});
 expect(answer.status(),name).toBe(201);
 const listed=(await call(request,'GET',`cards/${card}`)).body.attachments as Attachment[];
 return listed.find(one=>one.name===name)!;
}
/** A picture of one colour with its number, as its own PNG. */
async function pictures(page:Page,count:number) {
 const colours=['#1558bc','#803fa5','#216e4e','#9e4c00','#ae2e24','#206a83'], made:Buffer[]=[];
 const paper=await page.context().newPage();
 for(let at=0;at<count;at++) {
  await paper.setViewportSize(at%2?{width:480,height:300}:{width:360,height:450});
  await paper.setContent(`<body style="margin:0;height:100vh;display:grid;place-items:center;background:${colours[at%6]};color:#fff;font:700 96px sans-serif">${at+1}</body>`);
  made.push(await paper.screenshot({scale:'css'}));
 }
 await paper.close();
 return made;
}
/** A private board of the Manager's with a list, the Contributor `reviewer` its Member and its content reviewer. */
async function boardWith(admin:APIRequestContext,name:string) {
 const board=(await call(admin,'POST','boards',{name,visibility:'private'})).body.id as string;
 expect((await call(admin,'POST',`boards/${board}/members`,{person:people.reviewer,role:'member'})).status).toBe(201);
 const list=(await call(admin,'POST',`boards/${board}/lists`,{name:'Ready'})).body.id as string;
 expect((await call(admin,'PUT',`boards/${board}/content-reviewer`,{person:people.reviewer})).body.reviewer.id).toBe(people.reviewer);
 return {board,list};
}
const cardIn=async(request:APIRequestContext,list:string,name:string)=>(await call(request,'POST',`lists/${list}/cards`,{name})).body.id as string;
/** A card's content submitted, and its newest submission's id. */
async function submitted(request:APIRequestContext,card:string,channels:unknown[]=[{name:'Instagram',text:'Ready'}]) {
 const made=await call(request,'POST',`cards/${card}/content`,{channels,checkedBy:'Sami'});
 expect(made.status,JSON.stringify(made.body)).toBe(201);
 return (made.body.submissions as Submission[])[0].id;
}
const contentOf=async(request:APIRequestContext,card:string)=>(await call(request,'GET',`cards/${card}/content`)).body as {submissions:Submission[],may:{submit:boolean,takeBack:boolean,allow:boolean}};
const waitingOn=async(request:APIRequestContext,board:string)=>(await call(request,'GET',`boards/${board}/content`)).body.waiting as Waiting[];
const answer=(request:APIRequestContext,submission:string,given:string,more:Record<string,unknown>={})=>call(request,'POST',`content/${submission}/answer`,{answer:given,...more});

test('through the gate, only the board\'s named reviewer answers: an Admin, another Member, an Observer, a Guest, an Agent and a rule do not, nor someone replaced or taken off the board (#5555)',async({browser,request})=>{
 test.setTimeout(180000);
 const admin=await signedIn(browser,'manager@example.com'), reviewer=await signedIn(browser,'reviewer@example.com'), member=await signedIn(browser,'multi@example.com');
 const observer=await signedIn(browser,'viewer@example.com'), owner=await signedIn(browser,'omar@example.com'), guest=await browser.newContext();
 try {
  const board=(await call(admin.request,'POST','boards',{name:'Who answers',visibility:'private'})).body.id as string;
  const list=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ready'})).body.id as string, done=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Done'})).body.id as string;
  for(const [person,role] of [[people.reviewer,'member'],[people.multi,'member'],[people.viewer,'observer']]) expect((await call(admin.request,'POST',`boards/${board}/members`,{person,role})).status).toBe(201);
  expect((await call(admin.request,'POST',`boards/${board}/members`,{agent:nour.id,role:'member'})).status).toBe(201);
  const invited=await call(admin.request,'POST',`boards/${board}/guests`,{email:'content.guest@example.com',role:'member'});
  const secret=/#code=([a-f0-9]{64})$/.exec(invited.body.link)![1];
  await guest.request.post('/join/submit',{form:{code:secret,name:'Content Guest',email:'content.guest@example.com',password:'guest-password-5555',confirm:'guest-password-5555',language:'en'},maxRedirects:0});
  expect((await call(guest.request,'GET','me')).body.role).toBe('guest');

  // Nothing is submitted until a reviewer is named, by a board Admin alone, and never an Agent, an Observer or a Guest.
  const card=await cardIn(admin.request,list,'Post'), body={channels:[{name:'Instagram',text:'Ready'}],checkedBy:'Sami'};
  expect(await call(member.request,'POST',`cards/${card}/content`,body)).toEqual({status:409,body:{error:'contentNoReviewer'}});
  expect((await call(admin.request,'GET',`boards/${board}`)).body.content).toEqual({reviewer:null,submitted:false,waiting:0,schedule:null});
  const guestId=(await laneRowsAsync<{id:string}>(`select g.person_id as id from public.company_guests g join auth.users u on u.id=g.person_id where u.email='content.guest@example.com'`))[0].id;
  for(const person of [nour.id,people.viewer,guestId,'x']) expect(await call(admin.request,'PUT',`boards/${board}/content-reviewer`,{person}),person).toEqual({status:400,body:{error:'contentReviewerInvalid'}});
  for(const other of [reviewer,member,observer]) expect((await call(other.request,'PUT',`boards/${board}/content-reviewer`,{person:people.multi})).status).toBe(403);
  expect((await tool(request,'PUT',`boards/${board}/content-reviewer`,{person:people.multi})).status).toBe(404);
  expect((await call(admin.request,'PUT',`boards/${board}/content-reviewer`,{person:people.reviewer})).status).toBe(200);

  // An Observer submits nothing. A Member does, and only the reviewer reads what waits or answers it.
  expect((await call(observer.request,'POST',`cards/${card}/content`,body)).status).toBe(403);
  const piece=await submitted(member.request,card);
  const refused={status:403,body:{error:'contentReviewerOnly'}};
  for(const [who,by] of [['a board Admin',admin.request],['an Administrator',owner.request],['a Member',member.request],['an Observer',observer.request],['a Guest',guest.request]] as const) {
   // Whoever may write nothing on the board, a Company Viewer, is refused for that first.
   expect(await answer(by,piece,'accepted'),who).toEqual(who==='an Observer'?{status:403,body:{error:'readOnly'}}:refused);
   expect(await call(by,'GET',`boards/${board}/content`),who).toEqual(refused);
  }
  // The Agent, a Member of the board: its tools' route has no way to an answer, and what waits is not its to read.
  for(const path of [`content/${piece}/answer`,`cards/${card}/content/allow`]) expect((await tool(request,'POST',path,{answer:'accepted'})).status,path).toBe(404);
  expect((await tool(request,'GET',`boards/${board}/content`)).status).toBe(404);
  // A rule is given no act that answers, one of the reviewer's own making among them.
  expect((await call(admin.request,'PATCH',`boards/${board}/members/${people.reviewer}`,{role:'admin'})).status).toBe(200);
  const onDone={kind:'card',event:'added',list:done};
  for(const act of [{do:'content',answer:'accepted'},{do:'contentAnswer',answer:'accepted'},{do:'accept'}]) expect((await call(reviewer.request,'POST',`boards/${board}/rules`,{name:'Accept it',trigger:onDone,actions:[act]})).status,JSON.stringify(act)).toBe(400);
  expect((await contentOf(member.request,card)).submissions[0]).toMatchObject({state:'waiting',answer:null});

  // Replaced, and taken off the board: from then on they answer nothing. The new reviewer does.
  expect((await call(admin.request,'PUT',`boards/${board}/content-reviewer`,{person:people.multi})).status).toBe(200);
  expect(await answer(reviewer.request,piece,'accepted')).toEqual(refused);
  expect((await call(admin.request,'PUT',`boards/${board}/content-reviewer`,{person:people.reviewer})).status).toBe(200);
  expect((await call(admin.request,'DELETE',`boards/${board}/members/${people.reviewer}`)).status).toBe(200);
  expect((await answer(reviewer.request,piece,'accepted')).status).toBe(404);
  expect((await call(admin.request,'GET',`boards/${board}`)).body.content.reviewer).toBeNull();
  // Made an Observer, the reviewer answers nothing either.
  expect((await call(admin.request,'PUT',`boards/${board}/content-reviewer`,{person:people.multi})).status).toBe(200);
  expect((await call(admin.request,'PATCH',`boards/${board}/members/${people.multi}`,{role:'observer'})).status).toBe(200);
  expect(await answer(member.request,piece,'accepted')).toEqual(refused);
  expect((await contentOf(admin.request,card)).submissions[0]).toMatchObject({state:'waiting',answer:null});
 } finally { for(const one of [admin,reviewer,member,observer,owner]) await one.context.close(); await guest.close(); }
});

test('through the gate, a submission keeps what was submitted or is refused with its reason, and only a card\'s newest one that is still what the card holds waits (#5555)',async({browser})=>{
 test.setTimeout(180000);
 const admin=await signedIn(browser,'manager@example.com'), reviewer=await signedIn(browser,'reviewer@example.com');
 try {
  const {board,list}=await boardWith(admin.request,'What waits');
  const card=await cardIn(admin.request,list,'Post'), [one,two]=await pictures(admin.page,2);
  const first=await attach(admin.request,card,'one.png','image/png',one), second=await attach(admin.request,card,'two.png','image/png',two);
  const notes=await attach(admin.request,card,'notes.txt','text/plain',Buffer.from('notes')), video=await attach(admin.request,card,'reel.mp4','video/mp4',clip);
  expect((await call(admin.request,'POST',`cards/${card}/attachments`,{url:'https://example.com/a.png'})).status).toBe(201);
  const link=((await call(admin.request,'GET',`cards/${card}`)).body.attachments as (Attachment&{url:string|null})[]).find(file=>file.url)!;
  const other=await cardIn(admin.request,list,'Another'), elsewhere=await attach(admin.request,other,'else.png','image/png',one);
  const send=(channels:unknown,checkedBy:unknown='Sami')=>call(admin.request,'POST',`cards/${card}/content`,{channels,checkedBy});
  for(const [channels,error] of [[[],'contentNoChannels'],[[{name:'Instagram',text:'  '}],'contentNoText'],[[{name:'',text:'Hi'}],'contentChannelName'],[[{name:'X',text:'a'},{name:'x',text:'b'}],'contentChannelTwice'],
   [[{name:'X',text:'a',attachments:[elsewhere.id]}],'contentAttachmentMissing'],[[{name:'X',text:'a',attachments:[link.id]}],'contentAttachmentLink'],[[{name:'X',text:'a',attachments:[notes.id]}],'contentAttachmentKind'],
   [[{name:'X',text:'a',attachments:[first.id,first.id]}],'contentAttachmentTwice']] as const) {
   const refused=await send(channels);
   expect([refused.status,refused.body.error],error).toEqual([400,error]);
  }
  expect((await send([{name:'X',text:'a'}],' ')).body.error).toBe('contentNotChecked');
  expect((await contentOf(admin.request,card)).submissions).toEqual([]);

  // Kept as submitted, the pictures in the order given, each channel its own.
  const channels=[{name:'Instagram',text:arabic,attachments:[second.id,video.id,first.id]},{name:'LinkedIn',text:english,attachments:[first.id]}];
  let piece=await submitted(admin.request,card,channels);
  const [shown]=await waitingOn(reviewer.request,board);
  expect(shown).toMatchObject({id:piece,version:1,card,checkedBy:'Sami'});
  expect(shown.channels.map(channel=>[channel.name,channel.text,channel.attachments.map(file=>file.name)])).toEqual([['Instagram',arabic,['two.png','reel.mp4','one.png']],['LinkedIn',english,['one.png']]]);

  // The description changed between opening and answering: refused, off the feed, and the team is told on the card.
  const changed={status:409,body:{error:'contentChanged'}};
  expect((await call(admin.request,'PATCH',`cards/${card}`,{description:'New words'})).status).toBe(200);
  expect(await answer(reviewer.request,piece,'accepted')).toEqual(changed);
  expect((await contentOf(admin.request,card)).submissions[0]).toMatchObject({state:'changed',answer:null});
  // A name, a list, a date, a label and a comment are not the content: it still waits.
  piece=await submitted(admin.request,card,channels);
  const doing=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Approved'})).body.id as string;
  for(const change of [{name:'Approved ✅'},{list:doing,position:1000}]) expect((await call(admin.request,'PATCH',`cards/${card}`,change)).status).toBe(200);
  expect((await call(admin.request,'POST',`cards/${card}/comments`,{body:'Approved'})).status).toBe(201);
  expect((await waitingOn(reviewer.request,board)).map(at=>at.id)).toEqual([piece]);
  // A submitted picture deleted: refused the same way. One that was not submitted changes nothing.
  expect((await call(admin.request,'DELETE',`attachments/${notes.id}`)).status).toBe(200);
  expect(await waitingOn(reviewer.request,board)).toHaveLength(1);
  expect((await call(admin.request,'DELETE',`attachments/${second.id}`)).status).toBe(200);
  expect(await answer(reviewer.request,piece,'accepted')).toEqual(changed);

  // One of each: never submitted, taken back, archived, decided, changed since, replaced by a newer one. Only what waits is in the feed and the count, the oldest first.
  const made:Record<string,string>={}, asked:Record<string,string>={};
  for(const name of ['Never','Taken back','Archived','Decided','Changed','Replaced','Waits']) made[name]=await cardIn(admin.request,list,`${name} approved`);
  for(const name of Object.keys(made).slice(1)) asked[name]=await submitted(admin.request,made[name]);
  expect((await call(admin.request,'DELETE',`cards/${made['Taken back']}/content`)).status).toBe(200);
  expect((await call(admin.request,'PATCH',`cards/${made.Archived}`,{archived:true})).status).toBe(200);
  expect((await answer(reviewer.request,asked.Decided,'accepted')).status).toBe(200);
  expect((await call(admin.request,'PATCH',`cards/${made.Changed}`,{description:'Later'})).status).toBe(200);
  const newer=await submitted(admin.request,made.Replaced,[{name:'Instagram',text:'Better'}]);
  await call(admin.request,'PATCH',`cards/${made.Never}`,{complete:true});
  // Restored, the archived one is submitted again: it does not come back by itself.
  expect((await call(admin.request,'PATCH',`cards/${made.Archived}`,{archived:false})).status).toBe(200);
  expect((await contentOf(admin.request,made.Archived)).submissions[0]).toMatchObject({state:'changed',answer:null});
  expect((await waitingOn(reviewer.request,board)).map(at=>at.id)).toEqual([asked.Waits,newer]);
  expect((await call(reviewer.request,'GET',`boards/${board}`)).body.content).toMatchObject({waiting:2});
  expect((await call(admin.request,'GET',`boards/${board}`)).body.content).toMatchObject({waiting:0});
  // Moved to another board, a piece waits for that board's reviewer, and for nobody while it has none.
  const away=(await call(admin.request,'POST','boards',{name:'Another board',visibility:'private'})).body.id as string, there=(await call(admin.request,'POST',`boards/${away}/lists`,{name:'Ready'})).body.id as string;
  expect((await call(admin.request,'PATCH',`cards/${made.Waits}`,{board:away,list:there,position:1000})).status).toBe(200);
  expect((await waitingOn(reviewer.request,board)).map(at=>at.id)).toEqual([newer]);
  expect((await answer(reviewer.request,asked.Waits,'accepted')).status).toBe(404);
  expect((await call(admin.request,'PUT',`boards/${away}/content-reviewer`,{person:people.manager})).status).toBe(200);
  expect((await waitingOn(admin.request,away)).map(at=>at.id)).toEqual([asked.Waits]);
  for(const name of ['Taken back','Archived','Changed','Replaced']) expect(await answer(reviewer.request,asked[name],'accepted'),name).toEqual(changed);
 } finally { await admin.context.close(); await reviewer.context.close(); }
});

test('through the gate, an answer is kept once with its reasons and note or neither, moves and schedules nothing, and is read by the team, by the Agent that submitted and in the submitter\'s notifications (#5555)',async({browser,request})=>{
 test.setTimeout(180000);
 const admin=await signedIn(browser,'manager@example.com'), reviewer=await signedIn(browser,'reviewer@example.com');
 try {
  const {board,list}=await boardWith(admin.request,'What an answer does');
  expect((await call(admin.request,'POST',`boards/${board}/members`,{agent:nour.id,role:'member'})).status).toBe(201);
  const start='2026-12-01T09:00:00.000Z', due='2026-12-05T09:00:00.000Z';
  const standing=async(card:string)=>{ const now=(await call(admin.request,'GET',`cards/${card}`)).body; return {list:now.list.id,start:now.start,due:now.due,complete:now.complete,labels:now.labels,members:now.members,name:now.name}; };
  const outside=async()=>(await laneRowsAsync<{mentions:number,runs:number}>(`select (select count(*)::int from public.plan_board_mentions) as mentions,(select count(*)::int from plan_board.rule_runs) as runs`))[0];
  const cards:Record<string,string>={};
  for(const given of ['accepted','changes','rejected']) {
   const card=cards[given]=await cardIn(admin.request,list,given);
   expect((await call(admin.request,'PATCH',`cards/${card}`,{dates:{start,due,repeat:null,reminder:null}})).status).toBe(200);
   const piece=await submitted(admin.request,card), before=await standing(card), sent=await outside();
   expect(before).toMatchObject({list,start,due});
   const said=given==='accepted'?{}:{reasons:['picture','wording'],note:'The first picture is not clear, change it before Friday'};
   // Two windows at once, and the same answer sent again: one is kept.
   const both=await Promise.all([answer(reviewer.request,piece,given,said),answer(reviewer.request,piece,given,said)]);
   expect(both.map(one=>[one.status,one.body.repeated]).sort()).toEqual([[200,false],[200,true]]);
   expect((await answer(reviewer.request,piece,given,said)).body.repeated).toBe(true);
   // Another answer to the piece already answered is refused, and changes nothing.
   expect(await answer(reviewer.request,piece,given==='accepted'?'rejected':'accepted')).toEqual({status:409,body:{error:'contentChanged'}});
   const [kept]=(await contentOf(admin.request,card)).submissions;
   expect(kept.answer).toMatchObject({answer:given,reasons:given==='accepted'?[]:[en.contentReasonWording,en.contentReasonPicture],note:said.note??null,by:{id:people.reviewer}});
   expect(await standing(card)).toEqual(before);
   expect(await outside()).toEqual(sent);
   const entries=((await call(admin.request,'GET',`boards/${board}/activity`)).body as {kind:string,card:string}[]).filter(entry=>entry.card===card).map(entry=>entry.kind);
   expect(entries.filter(kind=>kind==='card.content_answered')).toHaveLength(1);
  }
  // Two different answers at once: one is kept, the other refused.
  const raced=await cardIn(admin.request,list,'Raced'), race=await submitted(admin.request,raced);
  expect((await Promise.all([answer(reviewer.request,race,'accepted'),answer(reviewer.request,race,'rejected')])).map(one=>one.status).sort()).toEqual([200,409]);
  // The submitter is told of each.
  const told=(await call(admin.request,'GET','notifications')).body;
  expect(JSON.stringify(told).match(/contentAnswered/g)?.length).toBeGreaterThanOrEqual(4);

  // Request changes with neither a reason nor a note is an answer, on the first try and on a retry, and the Agent is told no reason was given.
  const bare=await cardIn(admin.request,list,'No reason');
  expect((await tool(request,'POST',`cards/${bare}/content`,{channels:[{name:'Instagram',text:arabic}],checkedBy:'Nour'})).status).toBe(201);
  const agents=(await contentOf(admin.request,bare)).submissions[0].id;
  expect((await answer(reviewer.request,agents,'changes')).body).toMatchObject({answer:'changes',repeated:false});
  expect((await answer(reviewer.request,agents,'changes',{reasons:[],note:null})).body).toMatchObject({answer:'changes',repeated:true});
  const seen=(await tool(request,'GET',`cards/${bare}`)).body.content;
  expect(seen.submissions[0]).toMatchObject({state:'changes',channels:[{name:'Instagram',text:arabic}],answer:{answer:'changes',reasons:[],note:null,said:'The reviewer gave no reason.'}});
  // Only a new submission comes back after a request for changes, an Agent's among them; its answer reads back with its words.
  expect(await waitingOn(reviewer.request,board)).toEqual([]);
  expect((await tool(request,'POST',`cards/${bare}/content`,{channels:[{name:'Instagram',text:'Second try'}],checkedBy:'Nour'})).status).toBe(201);
  const [again]=await waitingOn(reviewer.request,board);
  expect(again).toMatchObject({version:2,card:bare});
  expect((await answer(reviewer.request,again.id,'changes',{reasons:['tone'],note:'A little calmer'})).status).toBe(200);
  expect((await tool(request,'GET',`cards/${bare}`)).body.content.submissions[0].answer).toMatchObject({reasons:[en.contentReasonTone],note:'A little calmer'});

  // A rejected card keeps everything and is not submitted again until the reviewer allows it, which nobody else does.
  const card=cards.rejected;
  expect((await call(admin.request,'POST',`cards/${card}/content`,{channels:[{name:'X',text:'Again'}],checkedBy:'Sami'})).body.error).toBe('contentRejected');
  expect((await call(admin.request,'POST',`cards/${card}/content/allow`,{})).body.error).toBe('contentReviewerOnly');
  // Not while the board is closed, which changes nothing of it.
  expect((await call(admin.request,'PATCH',`boards/${board}`,{closed:true})).status).toBe(200);
  expect(await call(reviewer.request,'POST',`cards/${card}/content/allow`,{})).toMatchObject({status:409,body:{error:'boardClosed'}});
  expect((await call(admin.request,'PATCH',`boards/${board}`,{closed:false})).status).toBe(200);
  expect((await call(reviewer.request,'POST',`cards/${card}/content/allow`,{})).status).toBe(200);
  await submitted(admin.request,card,[{name:'X',text:'Again'}]);
  expect((await contentOf(admin.request,card)).submissions.map(one=>[one.version,one.state])).toEqual([[2,'waiting'],[1,'rejected']]);
  // As many channels as it takes, each at its longest, in letters JSON writes longest: a person's page and an Agent's tool both send it.
  const long=Array.from({length:10},(_,at)=>({name:`Channel ${at}`,text:'🙂'.repeat(16384)})), body=JSON.stringify({channels:long,checkedBy:'Sami'}).replace(/[\ud800-\udfff]/g,half=>`\\u${half.charCodeAt(0).toString(16)}`);
  const full=await cardIn(admin.request,list,'Long');
  expect((await admin.request.fetch(`${addon}/api/cards/${full}/content`,{method:'POST',headers:{'content-type':'application/json'},data:body})).status()).toBe(201);
  expect((await request.fetch(`/api/plan-board/member/cards/${full}/content`,{method:'POST',headers:{authorization:`Bearer ${fake.settings.key}`,'x-gtmworks-profile':nour.profile,'content-type':'application/json'},data:body})).status()).toBe(200);
  // What is no answer is refused whole.
  const [last]=await waitingOn(reviewer.request,board);
  for(const body of [{answer:'maybe'},{answer:'changes',reasons:['other']},{answer:'accepted',reasons:['tone']},{answer:'changes',note:5}]) expect((await call(reviewer.request,'POST',`content/${last.id}/answer`,body)).body.error).toBe('contentAnswerInvalid');
 } finally { await admin.context.close(); await reviewer.context.close(); }
});

type Told={kind:string,read:boolean,card:{id:string}|null,actor:{name:string|null}|null,about:{submission?:string}};
/** What a person is told of a submission of the card, the newest first. */
const toldOf=async(request:APIRequestContext,card:string)=>((await call(request,'GET','notifications')).body.notifications as Told[]).filter(note=>note.kind==='contentSubmitted'&&note.card?.id===card);

test('a card\'s content submitted tells the board\'s reviewer as named then, once for each submission, and nobody else, and pressing it in the Inbox opens that piece first in Review content (#5809)',async({browser,request})=>{
 test.setTimeout(180000);
 const admin=await signedIn(browser,'manager@example.com'), reviewer=await signedIn(browser,'reviewer@example.com'), member=await signedIn(browser,'multi@example.com');
 try {
  const {board,list}=await boardWith(admin.request,'Who is told');
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.multi,role:'member'})).status).toBe(201);
  expect((await call(admin.request,'POST',`boards/${board}/members`,{agent:nour.id,role:'member'})).status).toBe(201);
  const earlier=await cardIn(admin.request,list,'Earlier'), card=await cardIn(admin.request,list,'Told');
  await submitted(admin.request,earlier,[{name:'Instagram',text:'The older piece'}]);
  // An Agent submits, twice the same: one unread notification, by the Agent's name.
  const send=(text:string)=>tool(request,'POST',`cards/${card}/content`,{channels:[{name:'Instagram',text}],checkedBy:'Nour'});
  expect((await send('First try')).status).toBe(201);
  const first=(await contentOf(admin.request,card)).submissions[0].id;
  expect(await toldOf(reviewer.request,card)).toMatchObject([{read:false,actor:{name:nour.name},about:{submission:first}}]);
  expect((await send('First try')).body.repeated).toBe(true);
  expect(await toldOf(reviewer.request,card)).toHaveLength(1);
  // Changes asked for, and a corrected version: one more, about the new submission.
  expect((await answer(reviewer.request,first,'changes')).status).toBe(200);
  expect((await send('Second try')).status).toBe(201);
  const second=(await contentOf(admin.request,card)).submissions[0].id;
  expect((await toldOf(reviewer.request,card)).map(note=>note.about.submission)).toEqual([second,first]);
  // Nobody but the reviewer, who is told nothing of what they submit by hand.
  for(const other of [admin,member]) expect(await toldOf(other.request,card)).toEqual([]);
  const own=await cardIn(admin.request,list,'By the reviewer');
  await submitted(reviewer.request,own);
  expect(await toldOf(reviewer.request,own)).toEqual([]);

  // In the Inbox it says who submitted what, and opens that piece, though an older one waits; the rest follow, the oldest first.
  const {page,inner}=reviewer;
  await page.goto('/c/pq-learning/approvals?view=updates');
  const row=page.locator('.inbox-card').filter({hasText:'Nour submitted Told for your review'}).first();
  await row.getByRole('link',{name:'Open Review content'}).click();
  await expect(page).toHaveURL(new RegExp(`/plan/b/${board}/content\\?piece=${second}$`));
  await settled(inner.locator('#content-feed'),'Review content');
  await expect(inner.locator('.content-page')).toHaveAttribute('data-submission',second);
  await expect(inner.locator('.content-text')).toHaveText('Second try');
  await expect(inner.locator('#content-left')).toHaveText(fill(en.contentLeft,3));
  await loaded(inner);
  await inner.locator('#content-accept').click();
  await expect(inner.locator('.content-text')).toHaveText('The older piece');
  // Answered, its notification opens the feed as it is now.
  await page.goto(`${frame}/b/${board}/content?piece=${second}`);
  await settled(inner.locator('#content-feed'),'Review content');
  await expect(inner.locator('.content-text')).toHaveText('The older piece');

  // Another reviewer is told of what is submitted from then on.
  expect((await call(admin.request,'PUT',`boards/${board}/content-reviewer`,{person:people.multi})).status).toBe(200);
  const later=await cardIn(admin.request,list,'Later');
  await submitted(admin.request,later);
  expect(await toldOf(member.request,later)).toHaveLength(1);
  expect(await toldOf(reviewer.request,later)).toEqual([]);
 } finally { for(const one of [admin,reviewer,member]) await one.context.close(); }
});

test('an attached MP4 is read a range at a time from the Company\'s own storage by whoever reads the board, and by nobody else (#5555)',async({browser,request})=>{
 const admin=await signedIn(browser,'manager@example.com'), reviewer=await signedIn(browser,'reviewer@example.com'), stranger=await signedIn(browser,'multi@example.com');
 try {
  const {list}=await boardWith(admin.request,'Video'), card=await cardIn(admin.request,list,'Reel'), video=await attach(admin.request,card,'reel.mp4','video/mp4',clip);
  const ask=(by:APIRequestContext,range?:string)=>by.fetch(`${addon}/api/files/${video.file}?play`,{headers:range?{range}:{},maxRedirects:0});
  const whole=await ask(reviewer.request);
  expect([whole.status(),whole.headers()['content-type'],whole.headers()['accept-ranges']]).toEqual([200,'video/mp4','bytes']);
  // Never kept by the browser, whose next person may be someone who may not read it.
  expect(whole.headers()['cache-control']).toBe('private, no-store');
  expect((await whole.body()).equals(clip)).toBe(true);
  const part=await ask(reviewer.request,'bytes=100-299');
  expect([part.status(),part.headers()['content-range']]).toEqual([206,`bytes 100-299/${clip.length}`]);
  expect((await part.body()).equals(clip.subarray(100,300))).toBe(true);
  expect((await ask(reviewer.request,`bytes=${clip.length+5}-`)).status()).toBe(416);
  // The board is private: another Member of the Company who is not on it reads no byte, nor does someone signed out.
  for(const by of [stranger.request,request]) for(const range of [undefined,'bytes=0-9']) {
   const refused=await ask(by,range);
   expect([200,206]).not.toContain(refused.status());
   expect((await refused.body()).includes(clip.subarray(0,10))).toBe(false);
  }
 } finally { for(const one of [admin,reviewer,stranger]) await one.context.close(); }
});

/** The feed on the page, once it has read. */
async function feedOpen(page:Page,inner:FrameLocator,board:string) {
 await page.goto(`${frame}/b/${board}/content`);
 await settled(inner.locator('#content-feed'),'Review content');
}
const loaded=(inner:FrameLocator)=>expect(inner.locator('#content-accept')).toBeEnabled();

for(const [width,viewport] of [[1440,wide],[390,phone]] as const) {
 test(`the reviewer opens Review content from the board at ${width} px, sees each piece as its audience will, and accepts, requests changes and rejects until none is left (#5555)`,async({browser},testInfo)=>{
  test.setTimeout(240000);
  const admin=await signedIn(browser,'manager@example.com'), reviewer=await signedIn(browser,'reviewer@example.com',viewport);
  const {page,inner}=reviewer, shot=async(name:string)=>{ await testInfo.attach(`${name}-${width}`,{body:await page.screenshot({animations:'disabled'}),contentType:'image/png'}); };
  try {
   const {board,list}=await boardWith(admin.request,`Launch week ${width}`);
   const album=await cardIn(admin.request,list,'Album'), reel=await cardIn(admin.request,list,'Reel'), text=await cardIn(admin.request,list,'Text');
   const files:Attachment[]=[];
   for(const [at,data] of (await pictures(admin.page,6)).entries()) files.push(await attach(admin.request,album,`slide-${at+1}.png`,'image/png',data));
   const order=[3,1,2,6,5,4].map(n=>files[n-1]), video=await attach(admin.request,reel,'reel.mp4','video/mp4',clip);
   await call(admin.request,'POST',`cards/${album}/comments`,{body:'A team note nobody outside reads'});
   const first=await submitted(admin.request,album,[{name:'Instagram',text:arabic,attachments:order.map(file=>file.id)},{name:'LinkedIn',text:english,attachments:[files[0].id]}]);
   await submitted(admin.request,reel,[{name:'TikTok',text:'Watch the video before Friday',attachments:[video.id]}]);
   await submitted(admin.request,text,[{name:'X',text:'One line'}]);

   // From the board's head, with the number waiting; the Admin who is not the reviewer has no such button.
   await page.goto(`${frame}/b/${board}`);
   const button=inner.getByRole('link',{name:fill(en.contentReviewCount,3)});
   await expect(button).toBeVisible();
   if(width===390) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
   await shot('board');
   await button.click();
   await settled(inner.locator('#content-feed'),'Review content');
   await expect(page).toHaveURL(new RegExp(`/plan/b/${board}/content$`));
   await expect(inner.locator('#content-left')).toHaveText(fill(en.contentLeft,3));

   // Two channels, both in sight before the answers; the other one says it was not opened. Six pictures in the submitted order.
   const tabs=inner.getByRole('tab');
   await expect(tabs).toHaveCount(2);
   await expect(inner.getByRole('tab',{name:/LinkedIn/})).toBeInViewport();
   await expect(tabs.nth(0)).toHaveAttribute('data-opened','true');
   await expect(tabs.nth(1)).toHaveAttribute('data-opened','false');
   await expect(tabs.nth(1)).toContainText(en.contentNotOpened);
   const panel=inner.getByRole('tabpanel');
   await expect(panel.locator('.content-text')).toHaveText(arabic);
   await expect(panel.locator('.content-text')).toHaveCSS('direction','rtl');
   expect(await panel.locator('img').evaluateAll(images=>images.map(image=>image.getAttribute('alt')))).toEqual(order.map(file=>file.name));
   await expect(inner.locator('#content-feed')).not.toContainText('A team note');
   await loaded(inner);
   await shot('feed-album');
   if(width===390) expect(await inner.locator('#content-feed button:visible, #content-feed .content-back').evaluateAll(all=>all.filter(one=>{ const box=one.getBoundingClientRect(); return box.width<44||box.height<44; }).map(one=>one.textContent)),'each control is a finger\'s 44 px target').toEqual([]);
   await expect(panel.locator('.content-place')).toHaveText(fill(en.contentPlace,1,6));
   await inner.getByRole('button',{name:en.contentNext}).click();
   await expect(panel.locator('.content-place')).toHaveText(fill(en.contentPlace,2,6));
   await expect(panel.locator(`img[alt="${order[1].name}"]`)).toBeInViewport();
   // By the keyboard: the tabs by their arrows, and the pictures by theirs.
   await tabs.nth(0).focus();
   await page.keyboard.press('ArrowRight');
   await expect(tabs.nth(1)).toBeFocused();
   await expect(tabs.nth(1)).toHaveAttribute('data-opened','true');
   await expect(inner.getByRole('tabpanel').locator('.content-text')).toHaveText(english);
   await page.keyboard.press('ArrowLeft');
   await panel.locator('.content-track').focus();
   await page.keyboard.press('ArrowRight');
   await expect(panel.locator('.content-place')).toHaveText(fill(en.contentPlace,3,6));
   // A step stopped half-way (the browser says the scroll ended while it is still on its way) is finished: the next step counts from it.
   await panel.locator('.content-track').evaluate(async(track:HTMLElement)=>{
    const next=track.parentElement!.querySelector<HTMLElement>('.content-step.next')!, drawn=()=>new Promise(requestAnimationFrame), from=track.scrollLeft;
    next.click();
    while(track.scrollLeft===from) await drawn();
    track.dispatchEvent(new Event('scrollend')); next.click();
   });
   await expect.poll(()=>panel.locator('.content-track').evaluate(track=>Math.round(track.scrollLeft/track.clientWidth))).toBe(4);
   await expect(panel.locator('.content-place')).toHaveText(fill(en.contentPlace,5,6));

   // Request changes: several reasons and an Arabic note as one answer, by the keyboard. A save that fails keeps them, and Try again saves once.
   const note='غيّروا الصورة الأولى، والسعر is wrong';
   for(const reason of [en.contentReasonPicture,en.contentReasonFacts]) { await inner.getByRole('button',{name:reason,exact:true}).focus(); await page.keyboard.press('Space'); }
   await inner.getByLabel(en.contentNote).fill(note);
   // A reload before the save keeps the note and the reasons on this device.
   await page.reload();
   await settled(inner.locator('#content-feed'),'Review content');
   await expect(inner.getByLabel(en.contentNote)).toHaveValue(note);
   await expect(inner.getByRole('button',{name:en.contentReasonPicture,exact:true})).toHaveAttribute('aria-pressed','true');
   let failing=true, sent=0;
   await page.route(`**/api/content/*/answer`,route=>{ sent++; return failing?route.abort():route.continue(); });
   await inner.getByRole('button',{name:en.contentRequestChanges}).focus();
   await page.keyboard.press('Enter');
   await expect(inner.locator('#content-problem')).toHaveText(en.contentNotSaved);
   await expect(inner.getByLabel(en.contentNote)).toHaveValue(note);
   await expect(inner.locator('.content-page')).toHaveAttribute('data-submission',first);
   await shot('feed-not-saved');
   failing=false;
   await inner.getByRole('button',{name:en.tryAgain}).click();
   await expect(inner.locator('#content-left')).toHaveText(fill(en.contentLeft,2));
   expect(sent).toBe(2);
   const [kept]=(await contentOf(admin.request,album)).submissions;
   expect(kept.answer).toMatchObject({answer:'changes',reasons:[en.contentReasonFacts,en.contentReasonPicture],note});

   // The video never starts by itself; it plays and is sought in; accepted by one press.
   const player=inner.locator('video');
   await loaded(inner);
   expect(await player.evaluate((one:HTMLVideoElement)=>[one.paused,one.autoplay,one.controls,one.muted])).toEqual([true,false,true,false]);
   await player.evaluate(async(one:HTMLVideoElement)=>{ await one.play(); });
   await expect.poll(()=>player.evaluate((one:HTMLVideoElement)=>one.currentTime)).toBeGreaterThan(0.2);
   await player.evaluate((one:HTMLVideoElement)=>{ one.pause(); one.currentTime=6; });
   await expect.poll(()=>player.evaluate((one:HTMLVideoElement)=>!one.seeking&&one.currentTime>=5.9&&one.readyState>=2)).toBe(true);
   await shot('feed-video');
   // By the keyboard on a computer, by a press on a phone, as Reject below.
   const press=async(name:string)=>{ const one=inner.getByRole('button',{name,exact:true}); if(width===1440) { await one.focus(); await page.keyboard.press('Enter'); } else await one.click(); };
   await press(en.contentAccept);
   await expect(inner.locator('#content-left')).toHaveText(fill(en.contentLeft,1));
   await expect(inner.getByRole('heading',{level:1})).toBeFocused();

   // Rejected by one press; then none is left, with the way back to the board.
   await press(en.contentReject);
   await expect(inner.getByRole('heading',{name:en.contentNoneLeft})).toBeVisible();
   await shot('feed-none-left');
   expect((await contentOf(admin.request,reel)).submissions[0].answer).toMatchObject({answer:'accepted',reasons:[],note:null});
   expect((await contentOf(admin.request,text)).submissions[0].answer).toMatchObject({answer:'rejected',reasons:[],note:null});
   await inner.locator('.content-back').click();
   await expect(inner.getByRole('link',{name:fill(en.contentReviewCount,0)})).toBeVisible();

   // The answer reads back on the card as written, and the reviewer allows the rejected one there.
   await page.goto(`${frame}/c/${album}`);
   const section=inner.locator('.card-content');
   await expect(section.locator('.content-note')).toHaveText(note);
   await expect(section.locator('.content-reasons li')).toHaveText([en.contentReasonFacts,en.contentReasonPicture]);
   await section.scrollIntoViewIfNeeded();
   await shot('card-answer');
   await page.goto(`${frame}/c/${text}`);
   await expect(section).toContainText(en.contentNoReason);
   await section.getByRole('button',{name:en.contentAllow}).click();
   await expect(section).toContainText(en.contentRejectedAllowed);
  } finally { await admin.context.close(); await reviewer.context.close(); }
 });
}

test('in the feed, Accept waits for every picture, a piece that changed says so and keeps the words, a bare request for changes is saved on a retry, and a reviewer replaced meanwhile answers nothing (#5555)',async({browser},testInfo)=>{
 test.setTimeout(180000);
 const admin=await signedIn(browser,'manager@example.com'), reviewer=await signedIn(browser,'reviewer@example.com');
 const {page,inner}=reviewer;
 try {
  const {board,list}=await boardWith(admin.request,'Careful'), card=await cardIn(admin.request,list,'Post');
  const [data]=await pictures(admin.page,1), picture=await attach(admin.request,card,'cover.png','image/png',data), reel=await attach(admin.request,card,'reel.mp4','video/mp4',clip);
  await submitted(admin.request,card,[{name:'Instagram',text:'First'},{name:'LinkedIn',text:'Second',attachments:[picture.id,reel.id]}]);
  // Another piece waits behind it, so the version that takes its place comes after that one.
  const behind=await cardIn(admin.request,list,'Behind');
  await submitted(admin.request,behind,[{name:'X',text:'Behind it'}]);
  // The other channel's picture and video do not load: both say so, Accept is off and names the channel, and Try again brings each.
  let broken=true;
  await page.route(url=>[picture.file,reel.file].some(file=>url.pathname.endsWith(file)),route=>broken?route.abort():route.continue());
  await feedOpen(page,inner,board);
  const accept=inner.getByRole('button',{name:en.contentAccept,exact:true});
  await expect(inner.locator('#content-media-state')).toContainText('LinkedIn');
  await expect(accept).toBeDisabled();
  await expect(accept).toHaveCSS('opacity','0.45');
  await inner.getByRole('tab',{name:/LinkedIn/}).click();
  const failed=inner.locator('.content-media-failed');
  await expect(failed).toHaveCount(2);
  await expect(failed.first()).toContainText('cover.png');
  await testInfo.attach('feed-picture-failed',{body:await page.screenshot({animations:'disabled'}),contentType:'image/png'});
  broken=false;
  await failed.first().getByRole('button',{name:en.tryAgain}).click();
  await expect(failed).toHaveCount(1);
  await expect(accept).toBeDisabled();
  await inner.getByRole('button',{name:en.contentNext}).click();
  await failed.getByRole('button',{name:en.tryAgain}).click();
  await expect(accept).toBeEnabled();

  // The team changes it while it is open: the feed says so, saves nothing, and keeps the note for the version that takes its place, behind the other piece.
  await inner.getByLabel(en.contentNote).fill('For the next version');
  expect((await call(admin.request,'PATCH',`cards/${card}`,{description:'New'})).status).toBe(200);
  await submitted(admin.request,card,[{name:'Instagram',text:'Better'}]);
  await inner.getByRole('button',{name:en.contentRequestChanges}).click();
  await expect(inner.locator('#content-changed')).toContainText(en.contentChanged);
  await testInfo.attach('feed-changed',{body:await page.screenshot({animations:'disabled'}),contentType:'image/png'});
  await inner.getByRole('button',{name:en.contentSeeNow}).click();
  await expect(inner.getByRole('tabpanel').locator('.content-text')).toHaveText('Behind it');
  await expect(inner.getByLabel(en.contentNote)).toHaveValue('');
  await accept.click();
  await expect(inner.getByRole('tabpanel').locator('.content-text')).toHaveText('Better');
  await expect(inner.getByLabel(en.contentNote)).toHaveValue('For the next version');
  expect((await contentOf(admin.request,card)).submissions.map(one=>one.answer)).toEqual([null,null]);

  // Neither a reason nor a word: said to be optional, refused by nothing, and saved on the retry after a failed save.
  await inner.getByLabel(en.contentNote).fill('');
  await expect(inner.locator('#content-optional')).toHaveText(en.contentOptional);
  let failing=true, letGo=()=>{};
  const held=new Promise<void>(done=>{ letGo=done; });
  await page.route('**/api/content/*/answer',async route=>{ if(!failing) return route.continue(); await held; return route.fulfill({status:500,contentType:'application/json',body:'{}'}); });
  await inner.getByRole('button',{name:en.contentRequestChanges}).click();
  // While it is being saved nothing of the answer changes, so no word is written that the save would lose.
  await expect(inner.getByLabel(en.contentNote)).not.toBeEditable();
  await expect(inner.getByRole('button',{name:en.contentReasonTone,exact:true})).toBeDisabled();
  letGo();
  await expect(inner.locator('#content-problem')).toHaveText(en.contentNotSaved);
  await expect(inner.getByLabel(en.contentNote)).toBeEditable();
  await expect(inner.getByRole('button',{name:en.contentReasonTone,exact:true})).toBeEnabled();
  failing=false;
  await inner.getByRole('button',{name:en.tryAgain}).click();
  await expect(inner.getByRole('heading',{name:en.contentNoneLeft})).toBeVisible();
  expect((await contentOf(admin.request,card)).submissions[0].answer).toMatchObject({answer:'changes',reasons:[],note:null});

  // Replaced as reviewer while a piece is open: the page says so and nothing is saved.
  const last=await cardIn(admin.request,list,'Last');
  await submitted(admin.request,last);
  await feedOpen(page,inner,board);
  await loaded(inner);
  expect((await call(admin.request,'PUT',`boards/${board}/content-reviewer`,{person:people.manager})).status).toBe(200);
  await accept.click();
  await expect(inner.getByRole('heading',{name:en.contentNotReviewer})).toBeVisible();
  expect((await contentOf(admin.request,last)).submissions[0].answer).toBeNull();
 } finally { await admin.context.close(); await reviewer.context.close(); }
});

test('a board Admin names the reviewer in the board menu, a card is submitted from its own page, and the team sees the answer there as it is given (#5555)',async({browser},testInfo)=>{
 test.setTimeout(180000);
 const admin=await signedIn(browser,'manager@example.com'), reviewer=await signedIn(browser,'reviewer@example.com');
 const {page,inner}=admin, shot=async(name:string)=>{ await testInfo.attach(name,{body:await page.screenshot({animations:'disabled'}),contentType:'image/png'}); };
 try {
  const board=(await call(admin.request,'POST','boards',{name:'By hand',visibility:'private'})).body.id as string;
  for(const add of [{person:people.reviewer,role:'member'},{person:people.viewer,role:'observer'},{agent:nour.id,role:'member'}]) expect((await call(admin.request,'POST',`boards/${board}/members`,add)).status).toBe(201);
  const list=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ready'})).body.id as string, card=await cardIn(admin.request,list,'Post');
  const [one,two]=await pictures(admin.page,2);
  await attach(admin.request,card,'one.png','image/png',one); await attach(admin.request,card,'two.png','image/png',two);
  // No reviewer: neither the card nor the board's head says a word of it.
  await page.goto(`${frame}/c/${card}`);
  await expect(inner.locator('.card-window')).toContainText('one.png');
  await expect(inner.locator('.card-content')).toHaveCount(0);
  await expect(inner.locator('#review-content')).toHaveCount(0);

  await page.goto(`${frame}/b/${board}`);
  await inner.locator('#board-menu-button').click();
  await inner.locator('#menu-content').click();
  const choice=inner.getByRole('combobox',{name:en.contentReviewer,exact:true});
  // The people who may be chosen: no Agent and no Observer.
  await expect(choice.locator('option')).toHaveCount(3);
  await expect(choice).not.toContainText(nour.name);
  await choice.selectOption(people.reviewer);
  await inner.getByRole('button',{name:en.save,exact:true}).click();
  await expect.poll(async()=>(await call(admin.request,'GET',`boards/${board}`)).body.content.reviewer?.id).toBe(people.reviewer);
  await shot('reviewer-named');
  await expect(inner.locator('#review-content')).toHaveCount(0);

  // The card's channels are written on it, then submitted: refused in words first, then two of them with their pictures in the order pressed (#5840).
  await page.goto(`${frame}/c/${card}`);
  const section=inner.locator('.card-content'), editor=section.locator('.content-editor'), checked=section.getByLabel(en.contentCheckedBy), form=section.locator('.content-submit');
  const write=async(name:string,text:string,files:string[]=[])=>{
   await editor.getByLabel(en.contentChannel,{exact:true}).fill(name);
   await editor.getByLabel(en.contentText,{exact:true}).fill(text);
   if(files.length) await editor.getByRole('button',{name:en.contentFromCard}).click();
   for(const file of files) await editor.getByRole('button',{name:fill(en.contentFileAdd,file)}).click();
  };
  await section.getByRole('button',{name:en.contentSubmit}).click();
  const extra=await attach(admin.request,card,'extra.png','image/png',one);
  await expect(inner.locator('.card-window')).toContainText('extra.png');
  await write('Instagram','   ',['extra.png','two.png','one.png']);
  // Left by a reload and opened again, what was written is there; a picture deleted meanwhile leaves it too.
  await page.reload();
  await expect(editor.getByLabel(en.contentChannel,{exact:true})).toHaveValue('Instagram');
  expect((await call(reviewer.request,'DELETE',`attachments/${extra.id}`)).status).toBe(200);
  await expect(editor.locator('.content-form-chosen li')).toHaveCount(2);
  await editor.getByRole('button',{name:en.save,exact:true}).click();
  await expect(section.locator('.content-channel')).toHaveCount(1);
  await section.getByRole('button',{name:en.contentSubmit}).click();
  await checked.fill('Sami');
  await form.getByRole('button',{name:en.contentSubmit}).click();
  await expect(form.getByRole('alert')).toHaveText(fill(en.contentNoText,'Instagram'));
  await section.getByRole('button',{name:fill(en.contentChannelEdit,'Instagram')}).click();
  await editor.getByLabel(en.contentText,{exact:true}).fill(arabic);
  await editor.getByRole('button',{name:en.save,exact:true}).click();
  await section.getByRole('button',{name:en.contentAddChannel}).click();
  await write('LinkedIn',english,['two.png','one.png']);
  await shot('channel-form');
  await editor.getByRole('button',{name:en.save,exact:true}).click();
  await expect(section.locator('.content-channel')).toHaveCount(2);
  await expect(checked).toHaveValue('Sami');
  await form.getByRole('button',{name:en.contentSubmit}).click();
  await expect(form).toHaveCount(0);
  await expect(section.locator('.content-state')).toHaveAttribute('data-state','waiting');
  const [waits]=await waitingOn(reviewer.request,board);
  expect(waits.channels.map(channel=>[channel.name,channel.text,channel.attachments.map(file=>file.name)])).toEqual([['Instagram',arabic,['two.png','one.png']],['LinkedIn',english,['two.png','one.png']]]);

  // Answered elsewhere, the open card shows it without a reload; changed after, it says it must be submitted again.
  expect((await answer(reviewer.request,waits.id,'changes')).status).toBe(200);
  await expect(section.locator('.content-state')).toHaveAttribute('data-state','changes');
  await expect(section).toContainText(en.contentNoReason);
  await section.scrollIntoViewIfNeeded();
  await shot('card-no-reason');
  await section.getByRole('button',{name:en.contentSubmitAgain}).click();
  await checked.fill('Sami');
  // Its answer comes late, after a teammate submitted a newer one: until then the form sends nothing more and the card says it is busy, and the newer one stays.
  let letGo=()=>{};
  const late=new Promise<void>(done=>{ letGo=done; });
  await page.route(`**/api/cards/${card}/content`,async route=>{ if(route.request().method()!=='POST') return route.continue(); const response=await route.fetch(); await late; return route.fulfill({response}); });
  await form.getByRole('button',{name:en.contentSubmit}).click();
  await expect(form.getByRole('button',{name:en.contentSubmitting})).toBeDisabled();
  await expect(inner.locator('.card-window')).toHaveAttribute('aria-busy','true');
  await expect.poll(async()=>(await waitingOn(reviewer.request,board)).map(at=>at.version)).toEqual([2]);
  await submitted(reviewer.request,card,[{name:'Instagram',text:'A newer one'}]);
  await expect(section.locator('.content-submission').first()).toHaveAttribute('data-version','3');
  letGo();
  await expect(form).toHaveCount(0);
  await settled(inner.locator('.card-window'),'the open card');
  await expect(section.locator('.content-submission').first()).toHaveAttribute('data-version','3');
  await expect(section.locator('.content-state')).toHaveAttribute('data-state','waiting');
  expect((await call(reviewer.request,'PATCH',`cards/${card}`,{description:'Edited by a teammate'})).status).toBe(200);
  await expect(section).toContainText(en.contentStateChanged);
 } finally { await admin.context.close(); await reviewer.context.close(); }
});

test('in the board menu, an Admin passes people with the arrow keys and names only the one they save (#5887)',async({browser},testInfo)=>{
 const admin=await signedIn(browser,'manager@example.com'), {page,inner}=admin;
 try {
  const board=(await call(admin.request,'POST','boards',{name:'By the arrows',visibility:'private'})).body.id as string;
  for(const person of [people.reviewer,people.multi]) expect((await call(admin.request,'POST',`boards/${board}/members`,{person,role:'member'})).status).toBe(201);
  const named=async()=>((await call(admin.request,'GET',`boards/${board}`)).body.content.reviewer?.id??null) as string|null;
  const history=async()=>((await call(admin.request,'GET',`boards/${board}/activity`)).body as {kind:string}[]).filter(entry=>entry.kind==='board.content_reviewer').length;
  const writes:string[]=[];
  page.on('request',sent=>{ if(sent.method()==='PUT'&&sent.url().endsWith('/content-reviewer')) writes.push(sent.postData()??''); });
  await page.goto(`${frame}/b/${board}`);
  await inner.locator('#board-menu-button').click();
  await inner.locator('#menu-content').click();
  const choice=inner.getByRole('combobox',{name:en.contentReviewer,exact:true}), save=inner.getByRole('button',{name:en.save,exact:true});
  await expect(choice.locator('option')).toHaveCount(4);
  await expect(save).toBeDisabled();
  const order=await choice.locator('option').evaluateAll(options=>options.map(option=>(option as HTMLOptionElement).value));

  // Over two people to the third: each is only picked, and nothing is asked of the board until Save.
  await choice.focus();
  for(const at of [1,2,3]) { await page.keyboard.press('ArrowDown'); await expect(choice).toHaveValue(order[at]); await expect(choice).toBeFocused(); await expect(save).toBeEnabled(); }
  expect([writes,await named(),await history()]).toEqual([[],null,0]);
  await testInfo.attach('picked',{body:await page.screenshot({animations:'disabled'}),contentType:'image/png'});
  await page.keyboard.press('Tab');
  await expect(save).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(inner.getByRole('status').filter({hasText:en.contentReviewerSaved})).toBeVisible();
  await expect(save).toBeDisabled();
  await expect(choice).toBeFocused();
  expect([writes,await named(),await history()]).toEqual([[JSON.stringify({person:order[3]})],order[3],1]);

  // Up over everyone to "No one yet" and back: the one named is still named, and there is nothing to save.
  for(const at of [2,1,0]) { await page.keyboard.press('ArrowUp'); await expect(choice).toHaveValue(order[at]); }
  await expect(save).toBeEnabled();
  for(const at of [1,2,3]) { await page.keyboard.press('ArrowDown'); await expect(choice).toHaveValue(order[at]); }
  await expect(save).toBeDisabled();
  // Named elsewhere meanwhile, the panel follows; a pick not yet saved stays, and is off once it is the one named.
  const elsewhere=async(person:string)=>expect((await call(admin.request,'PUT',`boards/${board}/content-reviewer`,{person})).status).toBe(200);
  await elsewhere(order[1]);
  await expect(choice).toHaveValue(order[1]);
  await expect(save).toBeDisabled();
  await choice.selectOption(order[2]);
  await elsewhere(order[3]);
  await expect(choice).toHaveValue(order[2]);
  await expect(save).toBeEnabled();
  await elsewhere(order[2]);
  await expect(save).toBeDisabled();
  await elsewhere(order[3]);
  await expect(choice).toHaveValue(order[3]);
  // A pick left without Save is gone when the panel is opened again.
  await page.keyboard.press('ArrowUp');
  await inner.locator('#board-menu-back').click();
  await inner.locator('#menu-content').click();
  await expect(choice).toHaveValue(order[3]);
  await page.setViewportSize(phone);
  await testInfo.attach('phone',{body:await page.screenshot({animations:'disabled'}),contentType:'image/png'});
  expect([writes.length,await named(),await history()]).toEqual([1,order[3],5]);
 } finally { await admin.context.close(); }
});
