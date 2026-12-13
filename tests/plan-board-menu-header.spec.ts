import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { test, expect, freshSeed, laneRows } from './fresh-seed';
import type { APIRequestContext, Browser, FrameLocator, Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { dbContainerOf } from './lane.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #2448, #2449, #2450 and #2451 (spec #2350): what the board menu and the top bar drew with nothing behind it.
// - #2448: the board menu's Stickers row and panel: gtmworks's own stickers and the person's uploads, dragged onto a card's
//   front or held and placed with the keyboard, the same sticker the card's own popover places; a Viewer sees them only.
// - #2449: Power-Ups: List Limits is a Power-Up added and removed (off, no limit is drawn or set, and each list keeps its
//   own), Voting has its settings (who may vote, whether votes show before you vote), and the outside services are links
//   to gtmworks's Connect apps.
// - #2450: Report abuse: a Member, a Guest or a Viewer sends a report from the board menu; the Company's Administrators
//   read the reports inside gtmworks and mark one handled, under their name; no one else reads or closes them.
// - #2451: the top bar's Create board with AI (the main Agent proposes, the person makes it), What's new, the apps
//   switcher, the information menu's tips and pages, the account menu's entries and Log out, and Recent cards in Search.
// First through gtmworks's gate, then as a person sees it, in English and in Arabic, light and dark, wide and narrow.
const people={omar:'20000000-0000-0000-0000-000000000001',manager:'20000000-0000-0000-0000-000000000002',reviewer:'20000000-0000-0000-0000-000000000003',
 viewer:'20000000-0000-0000-0000-000000000004',multi:'20000000-0000-0000-0000-000000000005'};
const company='10000000-0000-0000-0000-000000000001';
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon', home='/c/rs-learning/home';
const {en,ar}=cataloguesOf('addons/plan-board/messages');
const fill=(said:string,...values:Array<string|number>)=>said.replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)]??''));
const query=(sql:string)=>execFileSync('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-qAtc',sql],{encoding:'utf8'}).trim();

let fake:Awaited<ReturnType<typeof laneHermes>>;
let profile='';
test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.bundledPlugin=true;
 query(`insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile)
  select 'a2451000-0000-4000-8000-000000000001','${company}',gen_random_uuid(),'Lead',true,'co-10000000000000000000000000000001'
  where not exists(select 1 from public.hermes_agents where company_id='${company}' and is_default)`);
 profile=String(laneRows(`select profile from public.hermes_agents where company_id='${company}' and is_default`)[0].profile);
 if(!fake.settings.profiles.has(profile)) fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.ending='completed'; fake.settings.failure=undefined;
});
test.afterAll(async()=>{ await fake?.close(); });

async function signedIn(browser:Browser,email:string,path=frame,options:{width?:number,colorScheme?:'light'|'dark'}={}) {
 const context=await browser.newContext({viewport:{width:options.width??1440,height:900},colorScheme:options.colorScheme??'light'});
 const page=await context.newPage();
 await signIn(page,email,path);
 return {context,page,request:page.request};
}
function read(text:string) { try { return text?JSON.parse(text):null; } catch { return text; } }
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 return {status:answer.status(),body:read(await answer.text())};
}
/** A board act as the Create menu reads it. */
type BoardAct={id:string,state:string,suggestion:unknown};
/** The person's newest board act, as the Create menu reads it, once its Run ended. */
const boardActEnded=async(request:APIRequestContext)=>{
 const seen:{act:BoardAct|null}={act:null};
 await expect.poll(async()=>{ seen.act=(await call(request,'GET','board-acts')).body.act; return seen.act?.state; },{timeout:45000}).toMatch(/^(completed|failed|refused|noModel)$/);
 return seen.act as BoardAct;
};
const inside=(page:Page)=>page.frameLocator('iframe');
/**
 * Waits until a button of the top bar opens its menu when pressed. page/menus.js is the page's last module and wires
 * each button as it runs, marking it with `data-menu`; the board is drawn by an earlier one, so a button pressed as soon
 * as the board shows can do nothing, and the menu it should open never appears (#3091).
 */
const menusReady=(inner:FrameLocator,button:string,menu:string)=>expect(inner.locator(`#${button}`)).toHaveAttribute('data-menu',menu);
async function openPanel(inner:FrameLocator,t:Record<string,string>,item:string) {
 if(!await inner.locator('#board-menu').isVisible()) await inner.getByRole('button',{name:t.boardMenu,exact:true}).click();
 else if(await inner.locator('#board-menu-back').isVisible()) await inner.locator('#board-menu-back').click();
 await inner.locator(`#menu-${item}`).click();
}

test('through the gate: reports reach the Administrators alone, List Limits and Voting follow their Power-Up settings, Recent cards are the person\'s own, and a board the main Agent proposes is made by the person',async({browser})=>{
 test.setTimeout(240000);
 const admin=await signedIn(browser,'reviewer@example.com',home);
 const member=await signedIn(browser,'manager@example.com',home);
 const viewer=await signedIn(browser,'viewer@example.com',home);
 const owner=await signedIn(browser,'omar@example.com',home);
 const outsider=await signedIn(browser,'multi@example.com',home);
 try {
  const board=(await call(admin.request,'POST','boards',{name:'Menu and header',visibility:'company'})).body.id as string;
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.viewer,role:'observer'})).status).toBe(201);
  const list=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(admin.request,'POST',`lists/${list}/cards`,{name:'Launch post'})).body.id as string;

  // #2450: a Member and a Viewer report; a bad report is refused and writes nothing.
  for(const [body,reason] of [[{reason:'nope',text:'x'},'reportReasonInvalid'],[{reason:'spam',text:'   '},'reportMissing'],[{reason:'spam',text:'x'.repeat(2001)},'reportTooLong']] as const) {
   expect(await call(member.request,'POST',`boards/${board}/abuse-reports`,body),JSON.stringify(body).slice(0,40)).toEqual({status:400,body:{error:reason}});
  }
  expect(query(`select count(*) from plan_board.abuse_reports where board_id='${board}'`)).toBe('0');
  expect(await call(member.request,'POST',`boards/${board}/abuse-reports`,{reason:'spam',text:'Selling followers.',card})).toEqual({status:201,body:{sent:true}});
  expect((await call(viewer.request,'POST',`boards/${board}/abuse-reports`,{reason:'harassment',text:'Rude comment.'})).status).toBe(201);
  // Only the Company's Administrators read the reports and close them: an Admin of the board who is not one is refused.
  for(const who of [member,viewer,admin]) {
   expect(await call(who.request,'GET','abuse-reports')).toEqual({status:403,body:{error:'adminOnly'}});
  }
  const reports=(await call(owner.request,'GET','abuse-reports')).body as Array<{id:string,reason:string,text:string,person:{id:string},card:{name:string}|null,handled:unknown}>;
  expect(reports.map(report=>[report.reason,report.text,report.card?.name??null,report.person.id,report.handled])).toEqual([
   ['harassment','Rude comment.',null,people.viewer,null],['spam','Selling followers.','Launch post',people.manager,null]]);
  expect(await call(member.request,'POST',`abuse-reports/${reports[0].id}/handled`)).toEqual({status:403,body:{error:'adminOnly'}});
  expect((await call(owner.request,'POST',`abuse-reports/${reports[0].id}/handled`)).status).toBe(200);
  expect(query(`select handled_by from plan_board.abuse_reports where id='${reports[0].id}'`)).toBe(people.omar);
  // Handled, it goes after the open ones.
  expect(((await call(owner.request,'GET','abuse-reports')).body as typeof reports).map(report=>[report.text,report.handled===null])).toEqual([
   ['Selling followers.',true],['Rude comment.',false]]);
  // Nothing is mailed: the report is a row the Administrators read, nothing else.
  expect(query(`select count(*) from plan_board.abuse_reports where company_id='${company}'`)).toBe('2');
  // The queue page shows 50 at a time, the open ones first, and links the older ones: none is out of the Administrators' reach.
  query(`insert into plan_board.abuse_reports(company_id,board_id,person_id,reason,body,made_at)
   select '${company}','${board}','${people.manager}','other','Paged report '||n,now()+make_interval(secs=>n) from generate_series(1,50) n`);
  try {
   const first=await owner.request.get(`${addon}/abuse-reports`).then(answer=>answer.text());
   expect(first).toContain('Paged report 50');
   expect(first).not.toContain('Selling followers.');
   const older=/id="abuse-reports-older" href="([^"]+)"/.exec(first)?.[1];
   expect(older).toBeTruthy();
   const next=await owner.request.get(`${addon}/${older!.replace(/&amp;/g,'&')}`).then(answer=>answer.text());
   expect(next).toContain('Selling followers.');
   expect(next).toContain('Rude comment.');
   expect(next).not.toContain('Paged report');
   expect(next).toContain('id="abuse-reports-first"');
   expect(next).not.toContain('id="abuse-reports-older"');
   expect((await owner.request.get(`${addon}/abuse-reports?before=nope`)).status()).toBe(404);
   // A cursor of the right shape that names no report is the missing page too, not the first page again.
   expect((await owner.request.get(`${addon}/abuse-reports?before=00000000-0000-4000-8000-000000000000`)).status()).toBe(404);
  } finally { query(`delete from plan_board.abuse_reports where body like 'Paged report %'`); }

  // #2449: List Limits off (as a new board starts): no limit is set, and none is drawn on the list.
  expect(await call(admin.request,'PATCH',`lists/${list}`,{cardLimit:3})).toEqual({status:403,body:{error:'featureOff'}});
  expect((await call(admin.request,'PATCH',`boards/${board}/features`,{feature:'listLimits',on:true})).status).toBe(200);
  expect((await call(admin.request,'PATCH',`lists/${list}`,{cardLimit:3})).status).toBe(200);
  expect((await call(admin.request,'PATCH',`boards/${board}/features`,{feature:'listLimits',on:false})).status).toBe(200);
  // Removed, the list keeps its limit for when it is added again.
  expect(query(`select card_limit from plan_board.lists where id='${list}'`)).toBe('3');
  expect((await call(member.request,'PATCH',`boards/${board}/features`,{feature:'listLimits',on:true})).status).toBe(403);
  // Voting: the board's members vote; with "Members of the Company" any Member who reads the board does; never a Viewer.
  // A Member of the Company who reads the board but is not on it votes only once the board lets the Company vote; a
  // Company Administrator administers every board, so votes as its Admins do.
  expect(await call(outsider.request,'PUT',`cards/${card}/vote`)).toEqual({status:403,body:{error:'voteRefused'}});
  expect((await call(owner.request,'PUT',`cards/${card}/vote`)).body.voters).toEqual([people.omar]);
  expect((await call(admin.request,'PATCH',`boards/${board}`,{votingFrom:'company'})).status).toBe(200);
  expect((await call(outsider.request,'PUT',`cards/${card}/vote`)).body.voters).toEqual([people.omar,people.multi]);
  // The board narrows who votes again: that Member votes no more, and still takes back the vote they gave.
  expect((await call(admin.request,'PATCH',`boards/${board}`,{votingFrom:'members'})).status).toBe(200);
  expect((await call(outsider.request,'DELETE',`cards/${card}/vote`)).body.voters).toEqual([people.omar]);
  expect(await call(outsider.request,'PUT',`cards/${card}/vote`)).toEqual({status:403,body:{error:'voteRefused'}});
  expect((await call(admin.request,'PATCH',`boards/${board}`,{votingFrom:'company'})).status).toBe(200);
  expect(await call(viewer.request,'PUT',`cards/${card}/vote`)).toEqual({status:403,body:{error:'readOnly'}});
  for(const body of [{votingFrom:'everyone'},{votesHidden:'yes'}]) expect((await call(admin.request,'PATCH',`boards/${board}`,body)).status,JSON.stringify(body)).toBe(400);
  expect((await call(admin.request,'PATCH',`boards/${board}`,{votesHidden:true})).status).toBe(200);
  expect((await call(admin.request,'GET',`boards/${board}`)).body.settings).toMatchObject({votingFrom:'company',votesHidden:true});
  // #2825: with Hide votes on, a person who has not voted reads no voters of the card from a board read or a card's answer,
  // not only none on screen; once they vote they read every voter, and taking the vote back hides them again. Off, every
  // reader reads them all.
  const votersOf=async(who:typeof member)=>((await call(who.request,'GET',`boards/${board}`)).body.lists as Array<{cards:Array<{id:string,voters:string[]}>}>)
   .flatMap(one=>one.cards).find(one=>one.id===card)?.voters;
  expect(await votersOf(member)).toEqual([]);
  expect(await votersOf(owner)).toEqual([people.omar]);
  expect((await call(member.request,'PUT',`cards/${card}/vote`)).body.voters).toEqual([people.omar,people.manager]);
  expect(await votersOf(member)).toEqual([people.omar,people.manager]);
  expect(await votersOf(admin)).toEqual([]);
  expect((await call(member.request,'DELETE',`cards/${card}/vote`)).body.voters).toEqual([]);
  expect((await call(admin.request,'PATCH',`boards/${board}`,{votesHidden:false})).status).toBe(200);
  expect(await votersOf(member)).toEqual([people.omar]);
  expect(await votersOf(admin)).toEqual([people.omar]);
  expect((await call(admin.request,'PATCH',`boards/${board}`,{votesHidden:true})).status).toBe(200);

  // #2451: Recent cards: the cards the person opened, newest first, only while they still read them.
  const second=(await call(admin.request,'POST',`lists/${list}/cards`,{name:'Newsletter'})).body.id as string;
  const secret=(await call(admin.request,'POST','boards',{name:'Private',visibility:'private'})).body.id as string;
  expect((await call(admin.request,'POST',`boards/${secret}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  const hidden=(await call(admin.request,'POST',`lists/${(await call(admin.request,'POST',`boards/${secret}/lists`,{name:'Hush'})).body.id}/cards`,{name:'Secret plan'})).body.id as string;
  for(const id of [card,hidden,second]) expect((await call(member.request,'POST',`cards/${id}/viewed`)).status).toBe(200);
  const recent=async(who:typeof member)=>((await call(who.request,'GET','me/recent-cards')).body as Array<{name:string}>).map(one=>one.name);
  expect(await recent(member)).toEqual(['Newsletter','Secret plan','Launch post']);
  expect(await recent(admin)).toEqual([]);
  expect((await call(admin.request,'DELETE',`boards/${secret}/members/${people.manager}`)).status).toBe(200);
  expect(await recent(member)).toEqual(['Newsletter','Launch post']);
  // A card moved to another board keeps its place in Recent cards, even once the board it left is deleted.
  const old=(await call(admin.request,'POST','boards',{name:'Old home',visibility:'company'})).body.id as string;
  const travelling=(await call(admin.request,'POST',`lists/${(await call(admin.request,'POST',`boards/${old}/lists`,{name:'Here'})).body.id}/cards`,{name:'Travelling card'})).body.id as string;
  expect((await call(member.request,'POST',`cards/${travelling}/viewed`)).status).toBe(200);
  expect((await call(admin.request,'PATCH',`cards/${travelling}`,{board,list,position:1})).status).toBe(200);
  expect((await call(admin.request,'PATCH',`boards/${old}`,{closed:true})).status).toBe(200);
  expect((await call(admin.request,'DELETE',`boards/${old}`)).status).toBe(200);
  expect(await recent(member)).toEqual(['Travelling card','Newsletter','Launch post']);

  // #2451: Create board with AI. A Viewer is not offered it and is refused.
  expect(await call(viewer.request,'POST','board-acts',{prompt:'A board'})).toEqual({status:403,body:{error:'readOnly'}});
  expect(await call(member.request,'POST','board-acts',{prompt:'  '})).toEqual({status:400,body:{error:'promptMissing'}});
  const asked=(await call(member.request,'POST','board-acts',{prompt:'A content calendar for our December campaigns'})).body;
  expect(asked).toMatchObject({act:'board',card:null,list:null});
  // Asked again while it waits, the one waiting is the answer.
  expect((await call(member.request,'POST','board-acts',{prompt:'Another'})).body.id).toBe(asked.id);
  const proposed=await boardActEnded(member.request);
  expect(proposed.state).toBe('completed');
  expect(proposed.suggestion).toEqual({name:'December campaigns',lists:[{name:'Ideas',cards:[{name:'Gift guide post',description:'A post of our December picks.'},{name:'Year in review',description:''}]},
   {name:'Doing',cards:[{name:'Newsletter',description:''}]},{name:'Done',cards:[]}]});
  // Offered to the person who asked, and to no one else; nothing is made until they make it.
  expect((await call(admin.request,'GET','board-acts')).body.act).toBe(null);
  expect(await call(admin.request,'POST',`acts/${asked.id}/add`)).toMatchObject({status:404});
  expect(query(`select count(*) from plan_board.boards where name='December campaigns'`)).toBe('0');
  const made=(await call(member.request,'POST',`acts/${asked.id}/add`)).body.board as {id:string,name:string};
  expect(made.name).toBe('December campaigns');
  expect((await call(member.request,'GET',`boards/${made.id}/members`)).body.members.map((one:{id:string,role:string})=>[one.id,one.role])).toEqual([[people.manager,'admin']]);
  expect(laneRows(`select l.name as list,c.name as card,c.description,c.created_by as by from plan_board.lists l left join plan_board.cards c on c.list_id=l.id
   where l.board_id='${made.id}' order by l.position,c.position`)).toEqual([
   {list:'Ideas',card:'Gift guide post',description:'A post of our December picks.',by:people.manager},{list:'Ideas',card:'Year in review',description:'',by:people.manager},
   {list:'Doing',card:'Newsletter',description:'',by:people.manager},{list:'Done',card:null,description:null,by:null}]);
  // Recorded under the person's own name, as a board they made by hand.
  expect(query(`select person_id from plan_board.activity where board_id='${made.id}' and kind='board.created'`)).toBe(people.manager);
  expect(query(`select decision||','||(suggestion is null) from plan_board.agent_acts where id='${asked.id}'`)).toBe('added,true');
  // A Run that fails, and one that ends with nothing to propose, each say so; dismissed, nothing is made.
  const failing=(await call(member.request,'POST','board-acts',{prompt:'please fail'})).body.id as string;
  expect((await boardActEnded(member.request)).state).toBe('failed');
  expect((await call(member.request,'POST',`acts/${failing}/dismiss`)).status).toBe(200);
  const empty=(await call(member.request,'POST','board-acts',{prompt:'Please propose nothing'})).body.id as string;
  const nothing=await boardActEnded(member.request);
  expect([nothing.state,nothing.suggestion]).toEqual(['completed',null]);
  expect(await call(member.request,'POST',`acts/${empty}/add`)).toEqual({status:409,body:{error:'nothingSuggested'}});
  expect((await call(member.request,'POST',`acts/${empty}/dismiss`)).status).toBe(200);
 } finally {
  for(const one of [admin,member,viewer,owner,outsider]) await one.context.close();
 }
});

for(const language of ['en','ar'] as const) {
 const t=language==='en'?en:ar;
 test(`a person uses the board menu's Stickers, Report abuse and Power-Ups and the top bar's menus, in ${language==='en'?'English':'Arabic'}`,async({browser})=>{
  test.setTimeout(240000);
  query(`update public.people set language='${language}' where id in ('${people.manager}','${people.omar}','${people.viewer}')`);
  const admin=await signedIn(browser,'reviewer@example.com',home);
  const board=(await call(admin.request,'POST','boards',{name:`Stickers ${language}`,visibility:'company'})).body.id as string;
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.viewer,role:'observer'})).status).toBe(201);
  const list=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(admin.request,'POST',`lists/${list}/cards`,{name:'Launch post'})).body.id as string;
  const other=(await call(admin.request,'POST',`lists/${list}/cards`,{name:'Second'})).body.id as string;
  const member=await signedIn(browser,'manager@example.com',`${frame}/b/${board}`);
  const viewer=await signedIn(browser,'viewer@example.com',`${frame}/b/${board}`);
  const owner=await signedIn(browser,'omar@example.com',home);
  try {
   const inner=inside(member.page);
   const front=(id:string)=>inner.locator(`[data-card="${id}"]`).first();
   await expect(front(card)).toBeVisible();

   // #2448: the Stickers row opens the panel; a sticker dragged onto a card's front lands where it was dropped.
   await openPanel(inner,t,'stickers');
   // The panel is drawn again once the person's own uploads are read: dragged before, the sticker would be redrawn mid-drag.
   await expect(inner.locator('.board-stickers .empty').filter({hasText:/^…$/})).toHaveCount(0);
   await inner.locator('#board-sticker-star').dragTo(front(card));
   await expect(front(card).locator('.stickers img')).toHaveCount(1);
   // The front shows the sticker as it is placed, before its write is saved: the row is waited for.
   await expect.poll(()=>(laneRows(`select sticker from plan_board.card_stickers where card_id='${card}'`) as Array<{sticker:string}>).map(one=>one.sticker)).toEqual(['star']);
   const placed=laneRows(`select sticker,x,y from plan_board.card_stickers where card_id='${card}'`) as Array<{sticker:string,x:number,y:number}>;
   expect(placed[0].x).toBeGreaterThan(0);
   // With the keyboard: the sticker held, then the card chosen with Enter.
   await inner.locator('#board-sticker-heart').focus();
   await inner.locator('#board-sticker-heart').press('Enter');
   await expect(inner.locator('#board-sticker-held')).toBeVisible();
   await front(other).focus();
   await front(other).press('Enter');
   await expect(front(other).locator('.stickers img')).toHaveCount(1);
   await expect.poll(()=>laneRows(`select sticker from plan_board.card_stickers where card_id='${other}'`)).toEqual([{sticker:'heart'}]);
   // The same record the card's own popover places: the card reads it.
   expect(((await call(member.request,'GET',`cards/${other}`)).body.stickers as Array<{sticker:string}>).map(one=>one.sticker)).toEqual(['heart']);
   if(language==='en') await member.page.screenshot({path:test.info().outputPath('plan-board-stickers-panel-en.png')});

   // A Viewer sees the stickers and places none.
   const seen=inside(viewer.page);
   await openPanel(seen,t,'stickers');
   await expect(seen.getByText(t.boardStickersViewer)).toBeVisible();
   await expect(seen.locator('#board-sticker-star')).toBeDisabled();

   // #2450: Report abuse, from the board menu: a reason and what is wrong; sent, it says so.
   await openPanel(inner,t,'report');
   await inner.locator('#abuse-report-send').click();
   await expect(inner.locator('#abuse-report-problem')).toHaveText(t.reportMissing);
   await inner.locator('#abuse-report-inappropriate').check();
   await inner.locator('#abuse-report-text').fill(`A card with an offensive picture (${language}).`);
   await inner.locator('#abuse-report-send').click();
   await expect(inner.locator('#abuse-report-sent')).toHaveText(t.reportSent);
   // The Company's Administrator reads it inside gtmworks and marks it handled.
   await owner.page.goto(`${frame}/abuse-reports`);
   const reports=inside(owner.page);
   const report=reports.locator('li.abuse-report').filter({hasText:`A card with an offensive picture (${language}).`});
   await expect(report).toBeVisible();
   await report.getByRole('button').click();
   await expect(reports.getByText(t.reportMarkedHandled)).toBeVisible();
   expect(query(`select handled_by from plan_board.abuse_reports where body='A card with an offensive picture (${language}).'`)).toBe(people.omar);
   // A Member is not shown the page.
   expect((await member.request.get(`${addon}/abuse-reports`)).status()).toBe(404);

   // #2449: Power-Ups: List Limits added from the directory, then the list's menu offers a card limit; outside services link to Connect apps.
   await inner.getByRole('button',{name:t.close,exact:true}).first().click();
   await expect(inner.locator('#board-menu')).toBeHidden();
   await inner.locator('#power-ups-button').click();
   await inner.locator('#power-ups-add').click();
   await expect(inner.locator('#outside-slack')).toHaveAttribute('href',/\/settings\?section=apps$/);
   await expect(inner.locator('#outside-slack')).toHaveAttribute('target','_top');
   expect(await admin.request.get(`${addon}/b/${board}`).then(answer=>answer.status())).toBe(200);
   await inner.locator('#power-ups-close').click();
   expect((await call(admin.request,'PATCH',`boards/${board}/features`,{feature:'listLimits',on:true})).status).toBe(200);
   expect((await call(admin.request,'PATCH',`lists/${list}`,{cardLimit:1})).status).toBe(200);
   await member.page.reload();
   await expect(inner.locator('.list').first().getByText(t.overLimit)).toBeVisible();
   expect((await call(admin.request,'PATCH',`boards/${board}/features`,{feature:'listLimits',on:false})).status).toBe(200);
   await member.page.reload();
   await expect(front(card)).toBeVisible();
   await expect(inner.getByText(t.overLimit)).toHaveCount(0);

   // #2451: the top bar. The apps switcher names the Plan board as where the person is.
   await menusReady(inner,'tb-apps','apps');
   await inner.locator('#tb-apps').click();
   await expect(inner.locator('#menu-pop')).toBeVisible();
   await expect(inner.locator('#apps-here')).toHaveAttribute('aria-current','page');
   await expect(inner.locator('#menu-pop a[href="views"]')).toHaveText(t.appWorkspace);
   await inner.locator('#apps-power-ups').click();
   await expect(inner.locator('#power-ups-popover')).toBeVisible();
   await inner.locator('#power-ups-popover-backdrop').click({position:{x:5,y:5}});
   await expect(inner.locator('#power-ups-popover')).toHaveCount(0);
   // What's new: gtmworks's own entries, in the person's language.
   await inner.locator('#tb-news').click();
   await expect(inner.locator('#news-list li').first()).toBeVisible();
   const entries=await member.request.get('/api/whats-new').then(answer=>answer.json()) as {entries:Array<{date:string,issue:number,en:{title:string},ar:{title:string}}>};
   const newest=[...entries.entries].sort((a,b)=>b.date.localeCompare(a.date)||b.issue-a.issue)[0];
   await expect(inner.locator('#news-list .menu-news-title').first()).toHaveText(newest[language].title);
   // The information menu: a tip, another one, and its Help, Privacy and More pages.
   await inner.locator('#tb-info').click();
   await expect(inner.locator('#menu-tip')).toHaveText(t.tip1);
   await inner.locator('#menu-new-tip').click();
   await expect(inner.locator('#menu-tip')).toHaveText(t.tip2);
   await expect(inner.locator('#menu-help')).toHaveAttribute('href','help');
   await expect(inner.locator('#menu-privacy')).toHaveAttribute('href','privacy');
   if(language==='en') await member.page.screenshot({path:test.info().outputPath('plan-board-info-menu-en.png')});
   // The account menu: the person's name, and each entry a real page.
   await inner.locator('#tb-account').click();
   await expect(inner.locator('#menu-person-name')).toHaveText(query(`select name from public.people where id='${people.manager}'`));
   for(const [href,word] of [['switch','switchAccounts'],['profile','profileVis'],['help','helpItem']]) await expect(inner.locator(`#menu-pop a[href="${href}"]`)).toHaveText(t[word]);
   await expect(inner.locator('#menu-pop a[target="_top"]').filter({hasText:t.manageAccount})).toHaveAttribute('href',/\/c\/rs-learning\/settings\?section=account$/);
   await expect(inner.locator('#menu-pop').getByText(/Create Workspace|اعمل مساحة عمل/)).toHaveCount(0);
   await inner.locator('#menu-pop a[href="switch"]').click();
   await expect(inner.locator('#switch-companies')).toBeVisible();
   await member.page.goto(`${frame}/b/${board}`);

   // Search: the cards the person opened lately, newest first.
   await front(other).click();
   await expect(inner.locator('.card-window')).toHaveAttribute('data-open-card',other);
   await expect.poll(()=>query(`select count(*) from plan_board.card_views where person_id='${people.manager}' and card_id='${other}'`)).toBe('1');
   await member.page.goto(`${frame}/b/${board}`);
   await inner.locator('#search-q').click();
   await expect(inner.locator('#search-recent-cards li').first()).toContainText('Second');

   // Create board with AI: described, proposed by the main Agent, made by the person; a Viewer is not offered it.
   await menusReady(inner,'tb-create','create');
   await inner.locator('#tb-create').click();
   await inner.locator('#menu-create-ai').click();
   await inner.locator('#ai-text').fill('A content calendar for our December campaigns');
   await inner.locator('#ai-generate').click();
   await expect(inner.locator('#ai-proposal')).toBeVisible({timeout:45000});
   await expect(inner.locator('#ai-name')).toHaveText('December campaigns');
   await expect(inner.locator('#ai-lists > li')).toHaveCount(3);
   if(language==='en') await member.page.screenshot({path:test.info().outputPath('plan-board-create-ai-en.png')});
   await inner.locator('#ai-make').click();
   // Made, the new board opens as a new page. The board left has an Ideas list too, so the new one is known by its name:
   // a press made before the new page shows lands on the one about to go, and its menu goes with it (#3091).
   await expect(inner.locator('#board-name')).toHaveText('December campaigns',{timeout:15000});
   await expect(inner.locator('.list .list-name').first()).toHaveText('Ideas',{timeout:15000});
   expect(query(`select made_by from plan_board.boards where name='December campaigns' order by made_at desc limit 1`)).toBe(people.manager);
   // The Viewer's Create menu, once it is wired and open, offers no Create board with AI (#3074): a press made before
   // page/menus.js wires the button opens nothing, and the missing item would prove nothing.
   await menusReady(seen,'tb-create','create');
   await seen.locator('#tb-create').click();
   await expect(seen.locator('#menu-pop')).toBeVisible();
   await expect(seen.locator('#menu-create-ai')).toHaveCount(0);

   // Log out: gtmworks's sign-in, in the whole window.
   await menusReady(inner,'tb-account','account');
   await inner.locator('#tb-account').click();
   await inner.locator('#menu-log-out').click();
   await expect(member.page).toHaveURL(/\/sign-in/);
  } finally {
   for(const one of [admin,member,viewer,owner]) await one.context.close();
   query(`update public.people set language='en' where id in ('${people.manager}','${people.omar}','${people.viewer}')`);
  }
 });
}

test('the new menus and panels in light and dark, wide and narrow, in English and in Arabic',async({browser})=>{
 test.setTimeout(180000);
 const admin=await signedIn(browser,'reviewer@example.com',home);
 const board=(await call(admin.request,'POST','boards',{name:'Looks',visibility:'company'})).body.id as string;
 await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ideas'});
 await admin.context.close();
 try {
  for(const language of ['en','ar'] as const) for(const colorScheme of ['light','dark'] as const) for(const width of [1440,390]) {
   const t=language==='en'?en:ar;
   query(`update public.people set language='${language}',theme='${colorScheme}' where id='${people.reviewer}'`);
   const at=await signedIn(browser,'reviewer@example.com',`${frame}/b/${board}`,{width,colorScheme});
   const inner=inside(at.page);
   try {
    await openPanel(inner,t,'stickers');
    await at.page.screenshot({path:test.info().outputPath(`plan-board-stickers-${language}-${colorScheme}-${width}.png`)});
    await openPanel(inner,t,'report');
    await at.page.screenshot({path:test.info().outputPath(`plan-board-report-${language}-${colorScheme}-${width}.png`)});
    await inner.getByRole('button',{name:t.close,exact:true}).first().click();
    // #2449: the board's Power-Ups, its own features and the outside services' links.
    await inner.getByRole('button',{name:t.boardMenu,exact:true}).click();
    await expect(inner.locator('#menu-features')).toBeVisible();
    await at.page.screenshot({path:test.info().outputPath(`plan-board-power-ups-row-${language}-${colorScheme}-${width}.png`)});
    await inner.locator('#menu-features').click();
    await expect(inner.locator('#power-ups-directory')).toBeVisible();
    await at.page.screenshot({path:test.info().outputPath(`plan-board-power-ups-${language}-${colorScheme}-${width}.png`)});
    await inner.locator('#power-ups-close').click();
    for(const button of ['tb-apps','tb-news','tb-info','tb-account']) {
     if(!await inner.locator(`#${button}`).isVisible()) continue;
     await inner.locator(`#${button}`).click();
     const pop=await inner.locator('#menu-pop').boundingBox();
     const opener=await inner.locator(`#${button}`).boundingBox();
     // Inside the window, never wider than it, and under its button: never over the top bar, however long it is.
     expect(pop!.y).toBeGreaterThanOrEqual(opener!.y+opener!.height);
     expect(pop!.y+pop!.height).toBeLessThanOrEqual(at.page.viewportSize()!.height);
     expect(pop!.x).toBeGreaterThanOrEqual(0);
     expect(pop!.x+pop!.width).toBeLessThanOrEqual(width);
     await at.page.screenshot({path:test.info().outputPath(`plan-board-${button}-${language}-${colorScheme}-${width}.png`)});
     await inner.locator('#menu-pop .menu-close').click();
    }
   } finally { await at.context.close(); }
  }
 } finally { query(`update public.people set language='en',theme='device' where id='${people.reviewer}'`); }
 expect(fill(en.boardProposedCount,4,3)).toBe('4 lists, 3 cards');
});
