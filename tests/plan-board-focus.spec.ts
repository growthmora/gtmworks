import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { test, expect, freshSeed, laneRowsAsync, laneRunAsync as query } from './fresh-seed';
import type { APIRequestContext, Browser, FrameLocator, Locator, Page } from '@playwright/test';
import { laneHermes } from './lane-hermes';
import { settled } from './settled';
import { signIn } from './sign-in';

// #5556: a Plan board's Focus shows its cards by whom they wait for, read from the reviewer's own submissions and answers;
// its Calendar shows the cards said to be one piece's channels as one entry while they are due at one minute, moved whole or
// not at all; and its keyword finds a card by its number and its list's name. Through gtmworks's gate against the real
// database, then in the browser at 1440 and 390 px, with Arabic, English and mixed text, by keyboard too.
const people={manager:'20000000-0000-0000-0000-000000000002',reviewer:'20000000-0000-0000-0000-000000000003',viewer:'20000000-0000-0000-0000-000000000004',multi:'20000000-0000-0000-0000-000000000005'};
const company='10000000-0000-0000-0000-000000000001';
const nour={id:'a5556000-0000-4000-8000-000000000001',name:'Nour',profile:'ag-a5556000000040008000000000000001'};
const frame='/c/pq-learning/plan', addon='/c/pq-learning/plan/addon';
const {en}=cataloguesOf('addons/plan-board/messages');
const fill=(said:string,...values:Array<string|number>)=>said.replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)]??''));
const wide={width:1440,height:900}, phone={width:390,height:844}, sizes=[wide,phone];
type Focus={reviewer:{id:string}|null,waiting:{submission:string,card:string}[],changes:{card:string,reasons:string[],note:string|null}[],hold:{card:string,reason:string,by:string}[],rejected:{card:string,allowed:boolean}[]};
type Submission={id:string,state:string,hold?:{reason:string,by:{id:string}}};

let fake:Awaited<ReturnType<typeof laneHermes>>;
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(nour.profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await query(`insert into public.hermes_agents(id,company_id,name,is_default,profile) values ('${nour.id}','${company}','${nour.name}',false,'${nour.profile}') on conflict (id) do nothing;
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${people.manager}','${nour.id}') on conflict do nothing;`);
});
test.afterAll(async()=>{ await fake?.close(); });

async function signedIn(browser:Browser,email:string,viewport=wide,timezoneId='Africa/Cairo') {
 const context=await browser.newContext({viewport,deviceScaleFactor:2,timezoneId});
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
/** The same, done: what it answered. */
async function done(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await call(request,method,path,body);
 expect(answer.status,`${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
 return answer.body;
}
/** One call of the member tools' route, as the plugin makes it from the Engine. */
async function tool(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`/api/plan-board/member/${path}`,{method,headers:{authorization:`Bearer ${fake.settings.key}`,'x-gtmworks-profile':nour.profile,...(body===undefined?{}:{'content-type':'application/json'})},data:body===undefined?undefined:JSON.stringify(body)});
 return {status:answer.status(),body:read(await answer.text())};
}
/** A private board of the Manager's with lists by name, the Contributor `reviewer` its Member and its content reviewer. */
async function boardWith(admin:APIRequestContext,name:string,names:string[]) {
 const board=(await done(admin,'POST','boards',{name,visibility:'private'})).id as string;
 await done(admin,'POST',`boards/${board}/members`,{person:people.reviewer,role:'member'});
 const lists:Record<string,string>={};
 for(const one of names) lists[one]=(await done(admin,'POST',`boards/${board}/lists`,{name:one})).id as string;
 await done(admin,'PUT',`boards/${board}/content-reviewer`,{person:people.reviewer});
 return {board,lists};
}
const cardIn=async(request:APIRequestContext,list:string,name:string,due?:string)=>(await done(request,'POST',`lists/${list}/cards`,{name,at:'end',...due?{due}:{}})).id as string;
const submitted=async(request:APIRequestContext,card:string,text='Ready',channel='Instagram')=>((await done(request,'POST',`cards/${card}/content`,{channels:[{name:channel,text}],checkedBy:'Sami'})).submissions as Submission[])[0].id;
const answer=(request:APIRequestContext,submission:string,given:string,more:Record<string,unknown>={})=>done(request,'POST',`content/${submission}/answer`,{answer:given,...more});
const focusOf=async(request:APIRequestContext,board:string)=>await done(request,'GET',`boards/${board}/focus`) as Focus;
const cardsOf=(focus:Focus)=>({waiting:focus.waiting.map(one=>one.card),changes:focus.changes.map(one=>one.card),hold:focus.hold.map(one=>one.card),rejected:focus.rejected.map(one=>one.card)});

/** A board with one card of each kind (#5556), each named, listed or ticked against what it is. */
async function everyKind(admin:APIRequestContext,reviewer:APIRequestContext,name:string) {
 const {board,lists}=await boardWith(admin,name,['First Ideas','Approved ✅','Ready to post']), [ideas,approved,schedule]=Object.values(lists);
 await done(admin,'PUT',`boards/${board}/schedule-list`,{list:schedule});
 const card:Record<string,string>={};
 for(const [kind,list,title] of [['waiting',approved,'Approved: course launch'],['changes',approved,'A reel of 30 seconds — final'],['again',ideas,'Carousel, second try'],['refused',ideas,'Meme about exams'],['hold',approved,'Autumn price'],
  ['changed',approved,'Story done'],['never',approved,'Accepted by everyone']]) card[kind]=await cardIn(admin,list,title);
 const by=reviewer;
 const pieces:Record<string,string>={};
 for(const kind of ['waiting','changes','again','refused','hold','changed']) pieces[kind]=await submitted(admin,card[kind]);
 await answer(by,pieces.changes,'changes',{reasons:['facts'],note:'The price is wrong'});
 await answer(by,pieces.again,'changes',{note:'Shorter'});
 pieces.again=await submitted(admin,card.again,'Shorter now');
 await answer(by,pieces.refused,'rejected',{note:'Not our tone'});
 await done(admin,'PUT',`cards/${card.hold}/content/hold`,{reason:'We wait for the new price'});
 await done(admin,'PATCH',`cards/${card.changed}`,{description:'New words'});
 // The ticks and the lists say otherwise: they are not read.
 for(const kind of ['waiting','never','changed']) await done(admin,'PATCH',`cards/${card[kind]}`,{complete:true});
 card.dated=await cardIn(admin,schedule,'Post of the week',new Date(Date.now()+3*86400000).toISOString());
 card.undated=await cardIn(admin,schedule,'Podcast, episode one');
 return {board,lists,card,pieces,schedule,approved,ideas};
}

test('one card of each kind is in the section its submission says or in none, whatever its list, title and ticks say, and what waits is the reviewer\'s own feed (#5556)',async({browser})=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'manager@example.com'), reviewer=await signedIn(browser,'reviewer@example.com');
 try {
  const {board,card,pieces}=await everyKind(admin.request,reviewer.request,'Every kind');
  const expected={waiting:[card.waiting,card.again],changes:[card.changes],hold:[card.hold],rejected:[card.refused]};
  for(const by of [admin.request,reviewer.request]) expect(cardsOf(await focusOf(by,board))).toEqual(expected);
  const focus=await focusOf(admin.request,board);
  expect(focus.changes[0]).toMatchObject({reasons:[en.contentReasonFacts],note:'The price is wrong'});
  expect(focus.hold[0]).toMatchObject({reason:'We wait for the new price',by:'Marta'});
  // The feed and the board's own number hold the same pieces in the same order.
  const feed=(await done(reviewer.request,'GET',`boards/${board}/content`)).waiting as {id:string}[];
  expect(focus.waiting.map(one=>one.submission)).toEqual(feed.map(one=>one.id));
  expect(feed.map(one=>one.id)).toEqual([pieces.waiting,pieces.again]);
  expect((await done(reviewer.request,'GET',`boards/${board}`)).content.waiting).toBe(2);
  // On hold it waits for nobody and is answered by nobody, and is not submitted over; off hold it waits as it was.
  expect(await call(reviewer.request,'POST',`content/${pieces.hold}/answer`,{answer:'accepted'})).toMatchObject({status:409});
  expect(await call(admin.request,'POST',`cards/${card.hold}/content`,{channels:[{name:'Instagram',text:'Again'}],checkedBy:'Sami'})).toEqual({status:409,body:{error:'contentOnHold'}});
  await done(admin.request,'DELETE',`cards/${card.hold}/content/hold`);
  expect(cardsOf(await focusOf(admin.request,board))).toMatchObject({waiting:[card.waiting,card.again,card.hold].sort((one,other)=>feedPlace(one)-feedPlace(other)),hold:[]});
  function feedPlace(one:string) { return ['waiting','hold','again'].findIndex(kind=>card[kind]===one); }
  // Accepted, it leaves Focus.
  await answer(reviewer.request,pieces.waiting,'accepted');
  expect(cardsOf(await focusOf(admin.request,board)).waiting).toEqual([card.hold,card.again]);
  // A board with no reviewer has no Focus.
  await done(admin.request,'PUT',`boards/${board}/content-reviewer`,{person:null});
  expect(await focusOf(admin.request,board)).toEqual({reviewer:null,waiting:[],changes:[],hold:[],rejected:[]});
 } finally { await reviewer.context.close(); await admin.context.close(); }
});

test('Focus records no answer, and a list, a title, a rule, a vote and an Agent put no card among the answered ones (#5556)',async({browser,request})=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'manager@example.com'), reviewer=await signedIn(browser,'reviewer@example.com');
 try {
  const {board,lists}=await boardWith(admin.request,'No other way',['Ideas','Approved']);
  await done(admin.request,'POST',`boards/${board}/members`,{agent:nour.id,role:'member'});
  await done(admin.request,'PATCH',`boards/${board}/features`,{feature:'voting',on:true});
  const card=await cardIn(admin.request,lists.Ideas,'Post'), piece=await submitted(admin.request,card);
  const waits=async(how:string)=>{ expect(cardsOf(await focusOf(admin.request,board)),how).toEqual({waiting:[card],changes:[],hold:[],rejected:[]});
   expect(await laneRowsAsync(`select answer from plan_board.content_submissions where card_id='${card}'`),how).toEqual([{answer:null}]); };
  await waits('submitted');
  await done(admin.request,'PATCH',`cards/${card}`,{list:lists.Approved,position:1});
  await waits('a list');
  await done(admin.request,'PATCH',`cards/${card}`,{name:'Accepted ✅'});
  await waits('a title');
  const rule=(await done(admin.request,'POST',`boards/${board}/rules`,{name:'Accept',trigger:{kind:'button',on:'card',icon:'check',zone:'UTC'},actions:[{do:'complete',on:true},{do:'comment',text:'Accepted'}]})).id as string;
  expect((await done(admin.request,'POST',`rules/${rule}/press`,{card})).outcome).toBe('done');
  await waits('a rule');
  await done(admin.request,'PUT',`cards/${card}/vote`);
  await done(reviewer.request,'PUT',`cards/${card}/vote`);
  await waits('a vote');
  for(const [method,path,body] of [['POST',`content/${piece}/answer`,{answer:'accepted'}],['PUT',`boards/${board}/focus`,{accepted:[card]}],['GET',`boards/${board}/focus`,undefined]] as const) expect((await tool(request,method,path,body)).status,`${method} ${path}`).toBe(404);
  expect((await tool(request,'POST',`cards/${card}/comments`,{body:'Accepted'})).status).toBe(201);
  expect((await tool(request,'POST',`cards/${card}/move`,{list:lists.Approved})).status).toBe(200);
  await waits('an Agent');
  // Focus is read alone: it takes no write from anyone, its reviewer among them.
  for(const by of [admin.request,reviewer.request]) for(const method of ['POST','PUT','PATCH','DELETE']) expect([404,405],method).toContain((await call(by,method,`boards/${board}/focus`,method==='DELETE'?undefined:{answer:'accepted',card})).status);
  await waits('Focus');

  // An Agent holds and releases, with its reason, and joins channels, as itself.
  const other=await cardIn(admin.request,lists.Ideas,'Post on X');
  expect((await tool(request,'PUT',`cards/${card}/content/hold`,{reason:'Waits for the price'})).body.submissions[0]).toMatchObject({state:'onHold',hold:{reason:'Waits for the price',by:{id:nour.id}}});
  expect((await focusOf(admin.request,board)).hold).toMatchObject([{card,reason:'Waits for the price',by:'Nour'}]);
  expect((await tool(request,'DELETE',`cards/${card}/content/hold`)).status).toBe(200);
  expect((await tool(request,'PUT',`cards/${other}/piece`,{of:card})).status).toBe(200);
  expect(await laneRowsAsync(`select count(distinct piece)::int as pieces,count(piece)::int as cards from plan_board.cards where id in ('${card}','${other}')`)).toEqual([{pieces:1,cards:2}]);
  const kinds=((await done(admin.request,'GET',`boards/${board}/activity`)) as {kind:string,person:{id:string}}[]).filter(one=>/content_(held|released)|piece/.test(one.kind));
  expect(kinds.map(one=>[one.kind,one.person.id])).toEqual([['card.piece_joined',nour.id],['card.content_released',nour.id],['card.content_held',nour.id]]);
 } finally { await reviewer.context.close(); await admin.context.close(); }
});

test('an Observer reads Focus and changes nothing: holding, joining channels and naming the schedule list are refused to an Observer and a Guest Observer on the server (#5556)',async({browser})=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'manager@example.com'), observer=await signedIn(browser,'multi@example.com'), member=await signedIn(browser,'reviewer@example.com'), guest=await browser.newContext();
 try {
  const {board,lists}=await boardWith(admin.request,'Observed',['Ready','Schedule']);
  await done(admin.request,'POST',`boards/${board}/members`,{person:people.multi,role:'observer'});
  const invited=await done(admin.request,'POST',`boards/${board}/guests`,{email:'focus.guest@example.com',role:'observer'});
  await guest.request.post('/join/submit',{form:{code:/#code=([a-f0-9]{64})$/.exec(invited.link)![1],name:'Focus Guest',email:'focus.guest@example.com',password:'guest-password-5556',confirm:'guest-password-5556',language:'en'},maxRedirects:0});
  expect((await call(guest.request,'GET','me')).body.role).toBe('guest');
  const due='2027-03-01T10:00:00.000Z', one=await cardIn(admin.request,lists.Ready,'One',due), two=await cardIn(admin.request,lists.Ready,'Two',due), held=await cardIn(admin.request,lists.Ready,'Held');
  await submitted(admin.request,one);
  await submitted(admin.request,held);
  await done(admin.request,'PUT',`cards/${held}/content/hold`,{reason:'Later'});
  await done(admin.request,'PUT',`cards/${two}/piece`,{of:one});
  const state=()=>laneRowsAsync(`select c.id,c.due_at,c.piece,s.held_at,s.held_reason,b.schedule_list from plan_board.cards c join plan_board.boards b on b.id=c.board_id left join plan_board.content_submissions s on s.card_id=c.id where c.board_id='${board}' order by c.id`);
  const was=await state(), dates={start:null,due:'2027-03-02T10:00:00.000Z',repeat:null,reminder:null,zone:'UTC'};
  for(const [who,by] of [['an Observer',observer.request],['a Guest Observer',guest.request]] as const) {
   expect(cardsOf(await focusOf(by,board)),who).toEqual({waiting:[one],changes:[],hold:[held],rejected:[]});
   for(const [method,path,body] of [['PUT',`cards/${one}/content/hold`,{reason:'Mine'}],['DELETE',`cards/${held}/content/hold`,undefined],['PUT',`cards/${held}/piece`,{of:one}],['DELETE',`cards/${two}/piece`,undefined],
    ['PUT',`cards/${one}/piece/dates`,{cards:[one,two].map(card=>({card,dates,due}))}],['PUT',`boards/${board}/schedule-list`,{list:lists.Schedule}]] as const) expect((await call(by,method,path,body)).status,`${who}: ${method} ${path}`).toBe(403);
  }
  // The schedule list is an Admin's to name, no Member's.
  expect((await call(member.request,'PUT',`boards/${board}/schedule-list`,{list:lists.Schedule})).status).toBe(403);
  expect(await state()).toEqual(was);
  // What is asked wrongly is refused with why.
  for(const reason of ['',' ',null,'x'.repeat(1001)]) expect((await call(admin.request,'PUT',`cards/${one}/content/hold`,{reason})).body.error).toBe('contentHoldReason');
  const {lists:others}=await boardWith(admin.request,'Another',['Inbox']), away=await cardIn(admin.request,others.Inbox,'Away');
  for(const of of [one,away,'x',null]) expect((await call(admin.request,'PUT',`cards/${one}/piece`,{of})).body.error,String(of)).toBe('pieceCardInvalid');
  for(const list of [others.Inbox,'x',1]) expect((await call(admin.request,'PUT',`boards/${board}/schedule-list`,{list})).body.error).toBe('listInvalid');
 } finally { for(const one of [admin,observer,member]) await one.context.close(); await guest.close(); }
});

/** The board's shown view, chosen from its switcher. */
async function showView(inner:FrameLocator,view:string) {
 await inner.locator('#views-button').click();
 await inner.locator(`.views-menu .views-item[data-view="${view}"]`).click();
 await expect(inner.locator('#views-button')).toHaveAttribute('aria-expanded','false');
}
const sectionOf=(inner:FrameLocator,name:string)=>inner.locator(`.focus-section[data-section="${name}"]`);
const count=(inner:FrameLocator,name:string)=>sectionOf(inner,name).locator('.focus-count');
/** Nothing of `region` runs out of it sideways. */
const fits=async(region:Locator)=>expect(await region.evaluate(one=>one.scrollWidth-one.clientWidth)).toBeLessThanOrEqual(1);

for(const viewport of sizes) test(`at ${viewport.width} px Focus shows each kind in its section, by keyboard too, follows the feed in another window with no reload, and says when it is empty (#5556)`,async({browser},testInfo)=>{
 test.setTimeout(150000);
 const admin=await signedIn(browser,'manager@example.com',viewport), reviewer=await signedIn(browser,'reviewer@example.com',viewport);
 const shot=(name:string)=>reviewer.page.screenshot({path:testInfo.outputPath(`${name}-${viewport.width}.png`)});
 try {
  // Empty first: a board whose reviewer was only named.
  const bare=await boardWith(admin.request,'A New board',['Ideas']);
  const {page,inner}=reviewer;
  await page.goto(`${frame}/b/${bare.board}`);
  await showView(inner,'focus');
  await settled(inner.locator('.focus-view'),'Focus');
  await expect(sectionOf(inner,'waiting').locator('.focus-title')).toHaveText(en.focusYours);
  await expect(sectionOf(inner,'waiting')).toContainText(en.contentNoneLeft);
  for(const name of ['waiting','changes','hold','rejected']) await expect(count(inner,name)).toHaveText('0');
  for(const name of ['scheduled','undated']) await expect(sectionOf(inner,name)).toHaveCount(0);
  await shot('focus-empty');

  const {board,card,schedule,approved}=await everyKind(admin.request,reviewer.request,'The Content plan');
  await page.goto(`${frame}/b/${board}`);
  await showView(inner,'focus');
  const focus=inner.locator('.focus-view');
  await settled(focus,'Focus');
  const listed=(name:string)=>sectionOf(inner,name).locator('.focus-card').evaluateAll(all=>all.map(one=>one.getAttribute('data-card-id')));
  await expect(count(inner,'waiting')).toHaveText('2');
  expect(await listed('waiting')).toEqual([card.waiting,card.again]);
  expect(await listed('changes')).toEqual([card.changes]);
  expect(await listed('scheduled')).toEqual([card.dated]);
  await expect(sectionOf(inner,'changes')).toContainText('The price is wrong');
  await expect(sectionOf(inner,'changes')).toContainText(en.contentReasonFacts);
  // The three closed until opened, each with its number, opened by the keyboard.
  for(const [name,shown] of [['hold',card.hold],['rejected',card.refused],['undated',card.undated]]) {
   const section=sectionOf(inner,name);
   await expect(count(inner,name)).toHaveText('1');
   await expect(section.locator('.focus-card')).toBeHidden();
   await section.locator('summary').focus();
   await page.keyboard.press('Enter');
   await expect(section.locator('.focus-card')).toBeVisible();
   expect(await listed(name)).toEqual([shown]);
  }
  await expect(sectionOf(inner,'hold')).toContainText('We wait for the new price');
  await expect(sectionOf(inner,'rejected')).toContainText('Not our tone');
  for(const none of [card.changed,card.never]) await expect(focus.locator(`[data-card-id="${none}"]`)).toHaveCount(0);
  await fits(inner.locator('.focus-scroll'));
  await shot('focus-full');
  if(viewport===phone) expect(await focus.locator('button:visible, summary:visible, a:visible').evaluateAll(all=>all.filter(one=>!one.closest('.view-bar')&&one.getBoundingClientRect().height<43.5).map(one=>one.textContent)),'each control is a finger\'s height').toEqual([]);

  // The Filter narrows the cards, never a section's number.
  await inner.locator('#filter-button').click();
  await inner.getByRole('searchbox',{name:en.filterKeyword}).fill('Carousel');
  await expect.poll(()=>listed('waiting')).toEqual([card.again]);
  await expect(count(inner,'waiting')).toHaveText('2');
  await expect(sectionOf(inner,'waiting')).toContainText(fill(en.focusHidden,1));
  await inner.getByRole('searchbox',{name:en.filterKeyword}).fill('');
  await page.keyboard.press('Escape');
  await expect.poll(()=>listed('waiting')).toEqual([card.waiting,card.again]);

  // A piece decided in the feed leaves Focus in another window, with no reload.
  const feed=await reviewer.context.newPage();
  await feed.goto(`${frame}/b/${board}/content`);
  const answering=feed.frameLocator('iframe[name="gw-plan"]');
  await settled(answering.locator('#content-feed'),'Review content');
  let loads=0;
  page.on('framenavigated',()=>{ loads++; });
  await answering.getByRole('button',{name:en.contentAccept,exact:true}).click();
  await expect(count(inner,'waiting')).toHaveText('1');
  expect(await listed('waiting')).toEqual([card.again]);
  expect(loads).toBe(0);
  await feed.close();

  // Any list renamed, moved and archived: the page follows, and what waits there goes with an archived one alone.
  await done(admin.request,'PATCH',`lists/${approved}`,{name:'Working on'});
  await expect(sectionOf(inner,'changes').locator('.focus-list')).toHaveText('Working on');
  await done(admin.request,'PATCH',`lists/${approved}`,{position:2});
  await done(admin.request,'PATCH',`lists/${approved}`,{archived:true});
  await expect(count(inner,'changes')).toHaveText('0');
  await expect(count(inner,'waiting')).toHaveText('1');

  // The schedule list renamed and moved is the same one; archived, its two sections go, and the page works on.
  await done(admin.request,'PATCH',`lists/${schedule}`,{name:'Out this week'});
  await done(admin.request,'PATCH',`lists/${schedule}`,{position:1});
  await expect(sectionOf(inner,'scheduled').locator('.focus-list')).toHaveText('Out this week');
  await expect(count(inner,'undated')).toHaveText('1');
  await done(admin.request,'PATCH',`lists/${schedule}`,{archived:true});
  for(const name of ['scheduled','undated']) await expect(sectionOf(inner,name)).toHaveCount(0);
  await expect(count(inner,'waiting')).toHaveText('1');

  // A card opens at its address by the keyboard.
  await sectionOf(inner,'waiting').locator('.focus-open').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/plan/c/${card.again}$`));
  await expect(inner.locator('.card-window')).toBeVisible();
 } finally { await reviewer.context.close(); await admin.context.close(); }
});

test('an Admin names the schedule list in the board menu, a Member puts a card on hold with why and takes it off, and an Observer sees Focus with nothing to change (#5556)',async({browser})=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'manager@example.com'), observer=await signedIn(browser,'multi@example.com');
 try {
  const {board,lists}=await boardWith(admin.request,'By hand',['Ready','Posting plan']);
  await done(admin.request,'POST',`boards/${board}/members`,{person:people.multi,role:'observer'});
  const card=await cardIn(admin.request,lists.Ready,'Post'), dated=await cardIn(admin.request,lists['Posting plan'],'Scheduled post','2027-03-01T10:00:00.000Z');
  await submitted(admin.request,card);
  const {page,inner}=admin;
  await page.goto(`${frame}/b/${board}`);
  await showView(inner,'focus');
  await settled(inner.locator('.focus-view'),'Focus');
  await expect(sectionOf(inner,'waiting').locator('.focus-title')).toHaveText(new RegExp(`^Waiting for .*Rita`));
  // Focus says what the schedule list is for, and opens the board menu there.
  await inner.locator('.focus-name-schedule button').click();
  const select=inner.locator('#schedule-list');
  await expect(select).toBeVisible();
  await select.selectOption({label:'Posting plan'});
  await inner.getByRole('button',{name:en.save,exact:true}).click();
  await expect(count(inner,'scheduled')).toHaveText('1');
  await expect(sectionOf(inner,'scheduled').locator('.focus-card')).toHaveAttribute('data-card-id',dated);
  await expect(select).toHaveValue(lists['Posting plan']);

  // On the card: a hold is not sent without its reason.
  await page.goto(`${frame}/c/${card}`);
  await inner.locator('[data-focus="content-hold"]').click();
  const reason=inner.locator('#content-hold-reason');
  await expect(reason).toBeFocused();
  await inner.locator('[data-focus="content-hold-send"]').click();
  expect((await focusOf(admin.request,board)).hold).toEqual([]);
  await reason.fill('We wait until Sunday');
  await inner.locator('[data-focus="content-hold-send"]').click();
  await expect(inner.locator('[data-focus="content-release"]')).toBeFocused();
  await expect(inner.locator('.card-window')).toContainText('We wait until Sunday');
  expect(cardsOf(await focusOf(admin.request,board))).toMatchObject({waiting:[],hold:[card]});

  // The Observer: the same Focus, and no control that changes a thing.
  await observer.page.goto(`${frame}/b/${board}`);
  await showView(observer.inner,'focus');
  await settled(observer.inner.locator('.focus-view'),'Focus');
  await expect(count(observer.inner,'hold')).toHaveText('1');
  await expect(observer.inner.locator('.focus-view input, .focus-view select, .focus-view .focus-feed, .focus-view .focus-name-schedule')).toHaveCount(0);
  await inner.locator('[data-focus="content-release"]').click();
  await expect(inner.locator('[data-focus="content-hold"]')).toBeFocused();
  await expect(count(observer.inner,'hold')).toHaveText('0');
  await expect(count(observer.inner,'waiting')).toHaveText('1');
  await observer.page.goto(`${frame}/c/${card}`);
  await expect(observer.inner.locator('.card-window')).toBeVisible();
  await expect(observer.inner.locator('[data-focus="content-hold"],[data-focus="content-release"],[data-focus="piece-leave"]')).toHaveCount(0);
 } finally { await observer.context.close(); await admin.context.close(); }
});

test('in the board menu, an Admin passes lists with the arrow keys and names only the one they save as the schedule list (#5891)',async({browser},testInfo)=>{
 const admin=await signedIn(browser,'manager@example.com'), {page,inner,request}=admin;
 try {
  const {board,lists}=await boardWith(request,'Lists by the arrows',['Ready','A schedule list with a name far longer than the panel of the board menu is wide','خطة النشر']);
  const order=['',...Object.values(lists)];
  const named=async()=>(await done(request,'GET',`boards/${board}`)).content.schedule as string|null;
  const history=async()=>(await done(request,'GET',`boards/${board}/activity`) as {kind:string}[]).filter(entry=>entry.kind==='board.schedule_list').length;
  const writes:string[]=[];
  page.on('request',sent=>{ if(sent.method()==='PUT'&&sent.url().endsWith('/schedule-list')) writes.push(sent.postData()??''); });
  await page.goto(`${frame}/b/${board}`);
  await inner.locator('#board-menu-button').click();
  await inner.locator('#menu-schedule').click();
  const choice=inner.getByRole('combobox',{name:en.scheduleList,exact:true}), save=inner.getByRole('button',{name:en.save,exact:true});
  expect(await choice.locator('option').evaluateAll(options=>options.map(option=>(option as HTMLOptionElement).value))).toEqual(order);
  await expect(save).toBeDisabled();

  // Over two lists to the third: each is only picked, and nothing is asked of the board until Save.
  await choice.focus();
  for(const at of [1,2,3]) { await page.keyboard.press('ArrowDown'); await expect(choice).toHaveValue(order[at]); await expect(choice).toBeFocused(); await expect(save).toBeEnabled(); }
  expect([writes,await named(),await history()]).toEqual([[],null,0]);
  await testInfo.attach('picked',{body:await page.screenshot({animations:'disabled'}),contentType:'image/png'});
  await page.keyboard.press('Tab');
  await expect(save).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(inner.getByRole('status').filter({hasText:en.scheduleSaved})).toBeVisible();
  await expect(save).toBeDisabled();
  await expect(choice).toBeFocused();
  expect([writes,await named(),await history()]).toEqual([[JSON.stringify({list:order[3]})],order[3],1]);

  // Up over every list to "None" and back: the one named is still named, and there is nothing to save.
  for(const at of [2,1,0]) { await page.keyboard.press('ArrowUp'); await expect(choice).toHaveValue(order[at]); }
  await expect(save).toBeEnabled();
  for(const at of [1,2,3]) { await page.keyboard.press('ArrowDown'); await expect(choice).toHaveValue(order[at]); }
  await expect(save).toBeDisabled();
  expect([writes.length,await named(),await history()]).toEqual([1,order[3],1]);

  // Named elsewhere meanwhile, the panel follows; a pick not yet saved stays, and is off once it is the one named.
  const elsewhere=(list:string)=>done(request,'PUT',`boards/${board}/schedule-list`,{list});
  await elsewhere(order[1]);
  await expect(choice).toHaveValue(order[1]);
  await expect(save).toBeDisabled();
  await choice.selectOption(order[2]);
  await elsewhere(order[3]);
  await expect(choice).toHaveValue(order[2]);
  await expect(save).toBeEnabled();
  // The keyboard on Save as it turns off goes to the select, not out of the menu.
  await save.focus();
  await elsewhere(order[2]);
  await expect(save).toBeDisabled();
  await expect(choice).toBeFocused();

  // A pick left without Save is gone when the panel is opened again, and so is one whose list was archived meanwhile.
  await choice.selectOption(order[1]);
  await inner.locator('#board-menu-back').click();
  await inner.locator('#menu-schedule').click();
  await expect(choice).toHaveValue(order[2]);
  await choice.selectOption(order[1]);
  await done(request,'PATCH',`lists/${order[1]}`,{archived:true});
  await expect(choice.locator('option')).toHaveCount(3);
  await expect(choice).toHaveValue(order[2]);
  await expect(save).toBeDisabled();
  await page.setViewportSize(phone);
  await testInfo.attach('phone',{body:await page.screenshot({animations:'disabled'}),contentType:'image/png'});
  const drawer=(await inner.locator('.board-menu').boundingBox())!, button=(await save.boundingBox())!;
  expect(button.x+button.width).toBeLessThanOrEqual(drawer.x+drawer.width);
  expect([writes.length,await named()]).toEqual([1,order[2]]);
 } finally { await admin.context.close(); }
});

/** A drag with the mouse from the middle of one element to another, in steps, as a person drags. */
async function drag(page:Page,from:Locator,to:Locator) {
 const start=(await from.boundingBox())!, end=(await to.boundingBox())!;
 const [x,y,toX,toY]=[start.x+start.width/2,start.y+start.height/2,end.x+end.width/2,end.y+end.height/2];
 await page.mouse.move(x,y);
 await page.mouse.down();
 for(let step=1;step<=12;step++) await page.mouse.move(x+(toX-x)*step/12,y+(toY-y)*step/12);
 await page.mouse.up();
}
/** A day this month, by its number, as the Calendar keys it, in Cairo. */
const month=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit'}).format(new Date());
const dayKey=(day:number)=>`${month}-${String(day).padStart(2,'0')}`;
const dueOf=async(...cards:string[])=>(await laneRowsAsync<{due:string}>(`select to_char(due_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI') as due from plan_board.cards where id in (${cards.map(card=>`'${card}'`).join(',')}) order by array_position(array[${cards.map(card=>`'${card}'`).join(',')}]::uuid[],id)`)).map(row=>row.due);

for(const viewport of sizes) test(`at ${viewport.width} px the Calendar shows two joined cards due at one minute as one entry in the person's own zone, and moves both or neither (#5556)`,async({browser},testInfo)=>{
 test.setTimeout(150000);
 const admin=await signedIn(browser,'manager@example.com',viewport,'Africa/Cairo');
 const shot=(name:string)=>admin.page.screenshot({path:testInfo.outputPath(`${name}-${viewport.width}.png`)});
 try {
  const {page,inner,request}=admin, {board,lists}=await boardWith(request,'The Calendar',['Ready','Schedule']);
  // Both people read the board in the middle of the cards' month: as a month begins, Cairo is in it hours before New York, whose Calendar opens on the month before (#5864).
  const midMonth=(by:Page)=>by.clock.setFixedTime(new Date(`${dayKey(13)}T12:00:00.000Z`));
  await midMonth(page);
  await done(request,'PUT',`boards/${board}/schedule-list`,{list:lists.Schedule});
  // Due at 23:30 UTC on the 12th: the 13th in Cairo, the 12th in New York.
  const late=`${dayKey(12)}T23:30:00.000Z`, title='Course launch in Spring';
  const one=await cardIn(request,lists.Ready,title,late), two=await cardIn(request,lists.Ready,title,late), same=await cardIn(request,lists.Ready,title,late), other=await cardIn(request,lists.Ready,'Reel',`${dayKey(12)}T23:31:00.000Z`);
  const undated=await cardIn(request,lists.Schedule,'No date yet');
  await submitted(request,one,'Text','Instagram');
  await submitted(request,two,'Text','LinkedIn');
  await page.goto(`${frame}/c/${two}`);
  // Joined on the card, by the keyboard.
  await inner.locator('.card-window [data-focus="actions"]').click();
  await inner.locator('[data-focus="piece-action"]').click();
  const number=((await done(request,'GET',`cards/${one}`)).number) as number;
  await inner.getByRole('searchbox',{name:en.searchCards}).fill(`#${number}`);
  await inner.locator(`[data-focus="piece-${one}"]`).focus();
  await page.keyboard.press('Enter');
  await expect(inner.locator('.card-piece')).toContainText('Instagram');
  await shot('card-channels');
  await done(request,'PUT',`cards/${other}/piece`,{of:one});

  await page.goto(`${frame}/b/${board}`);
  await showView(inner,'calendar');
  const cell=(day:number)=>inner.locator(`.calendar-view [data-day="${dayKey(day)}"]`), entry=inner.locator('.cal-piece');
  // One entry for the two joined at one minute; the third of that title, and the joined one a minute later, on their own.
  await expect(cell(13).locator('.cal-card')).toHaveCount(3);
  await expect(entry).toHaveCount(1);
  await expect(entry).toHaveAttribute('data-cards',`${one} ${two}`);
  await expect(entry.locator('.cal-open')).toHaveText(['Instagram','LinkedIn']);
  await expect(entry.locator('.cal-piece-name')).toHaveText(title);
  await expect(cell(12).locator('.cal-card')).toHaveCount(0);
  await expect(inner.locator('.calendar-undated')).toContainText('No date yet');
  await entry.evaluate(drawn=>drawn.scrollIntoView({block:'center'}));
  await shot('calendar-joined');
  // A press on a channel opens that card.
  await entry.getByRole('button',{name:/LinkedIn/}).click();
  await expect(page).toHaveURL(new RegExp(`/plan/c/${two}$`));
  await page.keyboard.press('Escape');
  await expect(inner.locator('.card-window')).toBeHidden();

  // In New York the same minute is the day before: still one entry.
  const west=await signedIn(browser,'manager@example.com',viewport,'America/New_York');
  try {
   await midMonth(west.page);
   await west.page.goto(`${frame}/b/${board}`);
   if(!await west.inner.locator('.calendar-view').isVisible()) await showView(west.inner,'calendar');
   await expect(west.inner.locator(`.calendar-view [data-day="${dayKey(12)}"] .cal-piece`)).toHaveAttribute('data-cards',`${one} ${two}`);
   await expect(west.inner.locator(`.calendar-view [data-day="${dayKey(13)}"] .cal-card`)).toHaveCount(0);
  } finally { await west.context.close(); }

  // A move that fails: every card on its old date, and the person told.
  const move=async(by:Locator)=>{ await by.focus(); await page.keyboard.press('Alt+ArrowRight'); };
  await page.route('**/piece/dates',route=>route.fulfill({status:409,contentType:'application/json',body:'{"error":"pieceChanged"}'}));
  if(viewport===wide) await drag(page,entry,cell(15)); else await move(entry.locator('.cal-open').first());
  await expect(inner.locator('body')).toContainText(en.pieceNotMoved);
  await expect(cell(13).locator('.cal-piece')).toHaveAttribute('data-cards',`${one} ${two}`);
  await shot('calendar-not-moved');
  await page.unroute('**/piece/dates');
  const was=late.slice(0,16);
  expect(await dueOf(one,two)).toEqual([was,was]);
  // The server itself moves none when one of them is due at another time by now.
  const dates={start:null,due:`${dayKey(20)}T10:00:00.000Z`,repeat:null,reminder:null,zone:'UTC'};
  expect(await call(request,'PUT',`cards/${one}/piece/dates`,{cards:[{card:one,dates,due:late},{card:two,dates,due:`${dayKey(11)}T10:00:00.000Z`}]})).toEqual({status:409,body:{error:'pieceChanged'}});
  expect(await call(request,'PUT',`cards/${one}/piece/dates`,{cards:[{card:one,dates,due:late},{card:same,dates,due:late}]})).toEqual({status:409,body:{error:'pieceChanged'}});
  expect(await dueOf(one,two,same)).toEqual([was,was,was]);

  // A card of the entry left out would take the piece apart: none is moved.
  expect(await call(request,'PUT',`cards/${one}/piece/dates`,{cards:[{card:one,dates,due:late}]})).toEqual({status:409,body:{error:'pieceChanged'}});
  // The Filter that shows one of the entry's cards shows the entry whole, so what is moved is whole too.
  await inner.locator('#filter-button').click();
  await inner.getByRole('searchbox',{name:en.filterKeyword}).fill(`#${number}`);
  await expect(inner.locator('.calendar-view .cal-card')).toHaveCount(1);
  await expect(cell(13).locator('.cal-piece')).toHaveAttribute('data-cards',`${one} ${two}`);
  await inner.getByRole('searchbox',{name:en.filterKeyword}).fill('');
  await page.keyboard.press('Escape');

  // One that is kept: both a day on (two, when dragged), at the same time of day, the card nobody joined where it was.
  const to=viewport===wide?15:14;
  if(viewport===wide) await drag(page,entry,cell(15)); else await move(entry.locator('.cal-open').first());
  await expect(cell(to).locator('.cal-piece')).toHaveAttribute('data-cards',`${one} ${two}`);
  await expect.poll(()=>dueOf(one,two,same)).toEqual([`${dayKey(to-1)}T23:30`,`${dayKey(to-1)}T23:30`,was]);
  await expect(cell(13).locator('.cal-card')).toHaveCount(2);

  // Undone on the card: two entries again.
  await page.goto(`${frame}/c/${two}`);
  await inner.locator('[data-focus="piece-leave"]').click();
  await expect(inner.locator('.card-piece')).toHaveCount(0);
  await page.goto(`${frame}/b/${board}`);
  await expect(cell(to).locator('.cal-card')).toHaveCount(2);
  await expect(entry).toHaveCount(0);
  expect((await done(request,'GET',`cards/${undated}`)).due).toBeNull();
 } finally { await admin.context.close(); }
});

for(const viewport of sizes) test(`at ${viewport.width} px a keyword in the Table finds a card by its title, its number alone and its list's name, in Arabic and English, and its row opens it (#5556)`,async({browser},testInfo)=>{
 test.setTimeout(120000);
 const admin=await signedIn(browser,'manager@example.com',viewport), reviewer=await signedIn(browser,'reviewer@example.com',viewport);
 try {
  const {page,inner,request}=admin, {board,lists}=await boardWith(request,'Find it',['Ready to post','جاهز للنشر']);
  const cards:string[]=[], names=['إطلاق الدورة','Reel for spring','Meme','Fourth','Fifth','Sixth','Seventh','Eighth','Ninth','Tenth','Eleventh','ستوري الافتتاح','A list of 12 lessons'];
  for(const [at,name] of names.entries()) cards.push(await cardIn(request,at%2?lists['جاهز للنشر']:lists['Ready to post'],name));
  const numbers=(await laneRowsAsync<{id:string,number:number}>(`select id,number from plan_board.cards where board_id='${board}'`));
  expect(numbers.find(one=>one.id===cards[11])!.number).toBe(12);
  // One on hold and one refused are found as any other.
  await submitted(request,cards[1]);
  await done(request,'PUT',`cards/${cards[1]}/content/hold`,{reason:'Later'});
  await answer(reviewer.request,await submitted(request,cards[2]),'rejected');

  await page.goto(`${frame}/b/${board}`);
  await showView(inner,'table');
  const rows=inner.locator('.board-table [data-row]');
  await expect(rows).toHaveCount(names.length);
  await inner.locator('#filter-button').click();
  const box=inner.getByRole('searchbox',{name:en.filterKeyword});
  const finds=async(keyword:string,at:number[])=>{ await box.fill(keyword); await expect.poll(async()=>(await rows.evaluateAll(all=>all.map(one=>one.getAttribute('data-row')))).sort(),{message:keyword}).toEqual(at.map(one=>cards[one]).sort()); };
  await finds('spring',[1]);
  await finds('الدورة',[0]);
  await finds('#12',[11]);
  // The number, beside the card whose text holds it.
  await finds('12',[11,12]);
  await finds('#1',[0]);
  await finds('ready to',names.map((_,at)=>at).filter(at=>at%2===0));
  await finds('للنشر',names.map((_,at)=>at).filter(at=>at%2===1));
  await finds('#2',[1]);
  await finds('meme',[2]);
  await finds('#12',[11]);
  await page.keyboard.press('Escape');
  await expect(rows.locator('.card-number')).toHaveText('#12');
  await page.screenshot({path:testInfo.outputPath(`table-number-${viewport.width}.png`)});
  await rows.locator('.row-name').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/plan/c/${cards[11]}(\\?|$)`));
 } finally { await reviewer.context.close(); await admin.context.close(); }
});
