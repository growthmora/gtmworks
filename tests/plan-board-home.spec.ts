import { test, expect, freshSeed, laneRows } from './fresh-seed';
import type { APIRequestContext, Browser, Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { dbContainerOf } from './lane.mjs';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { signIn } from './sign-in';

// #1395 (spec #1365): a person's Home, their cards, their activity, the theme and the accessibility settings of the
// reading. Home shows the boards they viewed lately and those they starred above the Company's boards, each a tile on its
// background; their cards are every open Plan card they are a member of, sorted by due date or by board and filtered by a
// keyword, a board, Card status, Dates and Activity; their activity is what they did across the boards. Each shows only
// what the person may see now. The Plan board follows gtmworks's own theme, and colour-blind friendly mode, set in
// Accessibility, marks every label with its pattern. First at the Add-on's HTTP interface through gtmworks's gate, then
// as a person sees it, in English and in Arabic.
const people={owner:'20000000-0000-0000-0000-000000000001',manager:'20000000-0000-0000-0000-000000000002',reviewer:'20000000-0000-0000-0000-000000000003',multi:'20000000-0000-0000-0000-000000000005'};
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const catalogues=cataloguesOf('addons/plan-board/messages');
const en=catalogues.en;
const ar=catalogues.ar;
const query=(sql:string)=>execFileSync('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-qc',sql],{encoding:'utf8'});
const fill=(said:string,...values:string[])=>said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string,path=frame,options:{viewport?:{width:number,height:number},colorScheme?:'light'|'dark'}={}) {
 const context=await browser.newContext({viewport:options.viewport??{width:1400,height:900},colorScheme:options.colorScheme});
 const page=await context.newPage();
 await signIn(page,email,path);
 return {context,page,request:page.request};
}
/** One call of the Add-on's API through the gate, as its page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 const text=await answer.text();
 return {status:answer.status(),body:text?JSON.parse(text):null};
}
/** A board's page opened through the gate, as the frame opens it: the person views it. */
const view=async(request:APIRequestContext,path:string)=>expect((await request.get(`${addon}/${path}`)).status()).toBe(200);
/** The names of Home's recently viewed boards, in order, from its page. */
async function recentOf(request:APIRequestContext) {
 const html=await (await request.get(`${addon}/`)).text();
 const row=/<section[^>]*class="[^"]*home-row recent[^"]*"[^]*?<\/section>/.exec(html)?.[0]??'';
 return [...row.matchAll(/<bdi>([^<]*)<\/bdi>/g)].map(found=>found[1]);
}
type Mine={filters:Record<string,unknown>,boards:Array<{id:string,name:string}>,cards:Array<{id:string,name:string,due:string|null,complete:boolean,board:{id:string,name:string},list:{id:string,name:string},labels:Array<{name:string,colour:string}>}>};
const cardsOf=async(request:APIRequestContext,asked='')=>(await call(request,'GET',`me/cards${asked?`?${asked}`:''}`)).body as Mine;
const namesOf=async(request:APIRequestContext,asked='')=>(await cardsOf(request,asked)).cards.map(card=>card.name);
type Entry={id:number,kind:string,person:{id:string},board:{id:string,name:string},cardName:string|null};
const activityOf=async(request:APIRequestContext,asked='')=>(await call(request,'GET',`me/activity${asked?`?${asked}`:''}`)).body as Entry[];
const inHours=(hours:number)=>new Date(Date.now()+hours*3600000).toISOString();
const due=(at:string)=>({dates:{start:null,due:at,repeat:null,reminder:null,zone:'Africa/Cairo'}});

test('through the gate, Home\'s recently viewed boards, a person\'s cards and their activity show only what they may see (#1395)',async({browser})=>{
 const owner=await signedIn(browser,'omar@example.com');
 const member=await signedIn(browser,'reviewer@example.com');
 const other=await signedIn(browser,'manager@example.com');
 try {
  const make=async(name:string)=>(await call(member.request,'POST','boards',{name})).body.id as string;
  const alpha=await make('Alpha plan'), beta=await make('Beta plan'), gamma=await make('Gamma plan'), delta=await make('Delta plan');
  // A private board of the Administrator's that the Member is put on, and taken off later.
  const hidden=(await call(owner.request,'POST','boards',{name:'Hidden plan',visibility:'private'})).body.id as string;
  expect((await call(owner.request,'POST',`boards/${hidden}/members`,{person:people.reviewer,role:'member'})).status).toBe(201);

  // Recently viewed: the boards opened lately, the latest first, four at most; a card's address views its board.
  expect(await recentOf(member.request)).toEqual([]);
  for(const board of [alpha,beta,gamma,delta,hidden]) await view(member.request,`b/${board}`);
  const list=(await call(member.request,'POST',`boards/${alpha}/lists`,{name:'Doing'})).body.id as string;
  const first=(await call(member.request,'POST',`lists/${list}/cards`,{name:'Reel script'})).body.id as string;
  await view(member.request,`c/${first}`);
  expect(await recentOf(member.request)).toEqual(['Alpha plan','Hidden plan','Delta plan','Gamma plan']);
  expect(laneRows(`select count(*)::int as n from plan_board.board_views where person_id='${people.reviewer}'`)).toEqual([{n:5}]);
  // Theirs alone: another person's views are their own.
  expect(await recentOf(other.request)).toEqual([]);
  await view(other.request,`b/${beta}`);
  expect(await recentOf(other.request)).toEqual(['Beta plan']);
  // A tile on a library photo carries the photo's credit, outside the link that opens the board, as the board does (#1382).
  query(`update plan_board.boards set background_photo='{"id":"sea2","by":"Karim Saad","image":"https://photos.test/i/sea2.png","thumb":"https://photos.test/t/sea2.png","link":"https://photos.test/photos/sea2?utm_source=gtmworks&utm_medium=referral","byLink":"https://photos.test/@karim?utm_source=gtmworks&utm_medium=referral"}' where id='${beta}'`);
  const tile=/<section[^>]*class="[^"]*home-row recent[^"]*"[^]*?<\/section>/.exec(await (await other.request.get(`${addon}/`)).text())?.[0]??'';
  expect(tile).toContain('data-ground="image" style="--board-image:url(&#34;https://photos.test/t/sea2.png&#34;)"');
  expect(tile).toMatch(/<\/a><\/div><p class="photo-credit">Photo by <bdi><a href="https:\/\/photos\.test\/@karim\?utm_source=gtmworks&#38;utm_medium=referral" target="_blank" rel="noopener noreferrer">Karim Saad<\/a><\/bdi> on <a href="https:\/\/photos\.test\/\?utm_source=gtmworks&#38;utm_medium=referral"[^>]*>Unsplash<\/a><\/p>/);
  expect(await recentOf(other.request)).toEqual(['Beta plan']);

  // Their cards: every open card they are a member of, the soonest due first and the undated last.
  const ideas=(await call(member.request,'POST',`boards/${beta}/lists`,{name:'Ideas'})).body.id as string;
  const card=async(listId:string,name:string,{at,member:on=true,complete=false}:{at?:string,member?:boolean,complete?:boolean}={})=>{
   const id=(await call(member.request,'POST',`lists/${listId}/cards`,{name})).body.id as string;
   if(at) expect((await call(member.request,'PATCH',`cards/${id}`,due(at))).status).toBe(200);
   if(complete) expect((await call(member.request,'PATCH',`cards/${id}`,{complete:true,due:at??null})).status).toBe(200);
   if(on) expect((await call(member.request,'POST',`cards/${id}/members`,{person:people.reviewer})).status).toBe(200);
   return id;
  };
  await card(list,'Late carousel',{at:inHours(-24)});
  await card(list,'Story today',{at:inHours(3)});
  await card(ideas,'Done teaser',{at:inHours(48),complete:true});
  await card(ideas,'Week webinar 50%_off',{at:inHours(24*5)});
  await card(list,'Month newsletter',{at:inHours(24*20)});
  const someday=await card(ideas,'Someday podcast');
  await card(list,'Not mine',{at:inHours(1),member:false});
  const archived=await card(list,'Archived ad',{at:inHours(2)});
  expect((await call(member.request,'PATCH',`cards/${archived}`,{archived:true})).status).toBe(200);
  expect((await call(member.request,'POST',`cards/${first}/members`,{person:people.reviewer})).status).toBe(200);
  const label=(await call(member.request,'POST',`boards/${alpha}/labels`,{name:'Video',colour:'sky_bold'})).body.id as string;
  expect((await call(member.request,'POST',`cards/${first}/labels`,{label})).status).toBe(200);
  const secret=(await call(owner.request,'POST',`boards/${hidden}/lists`,{name:'Secret'})).body.id as string;
  const hiddenCard=(await call(owner.request,'POST',`lists/${secret}/cards`,{name:'Hidden launch'})).body.id as string;
  await call(owner.request,'PATCH',`cards/${hiddenCard}`,due(inHours(30)));
  expect((await call(owner.request,'POST',`cards/${hiddenCard}/members`,{person:people.reviewer})).status).toBe(200);
  const closing=(await call(member.request,'POST',`boards/${gamma}/lists`,{name:'Closing'})).body.id as string;
  await card(closing,'On a closed board',{at:inHours(4)});
  expect((await call(member.request,'PATCH',`boards/${gamma}`,{closed:true})).status).toBe(200);

  const all=['Late carousel','Story today','Hidden launch','Done teaser','Week webinar 50%_off','Month newsletter','Reel script','Someday podcast'];
  const read=await cardsOf(member.request);
  expect(read.cards.map(one=>one.name)).toEqual(all);
  expect(read.cards.find(one=>one.name==='Reel script')).toMatchObject({board:{id:alpha,name:'Alpha plan'},list:{id:list,name:'Doing'},labels:[{name:'Video',colour:'sky_bold'}],due:null});
  expect(read.boards.map(one=>one.name)).toEqual(['Alpha plan','Beta plan','Hidden plan']);
  // Filtered by each choice of the reading, and sorted by board.
  for(const [asked,names] of [
   ['due=overdue',['Late carousel']],
   ['due=day',['Story today']],
   ['due=week',['Story today','Hidden launch','Done teaser','Week webinar 50%_off']],
   ['due=month',['Story today','Hidden launch','Done teaser','Week webinar 50%_off','Month newsletter']],
   ['due=none',['Reel script','Someday podcast']],
   ['complete=complete',['Done teaser']],
   ['complete=open',all.filter(name=>name!=='Done teaser')],
   ['q=WEBINAR',['Week webinar 50%_off']],
   ['q=50%25_',['Week webinar 50%_off']],
   ['q=%25',['Week webinar 50%_off']],
   [`board=${beta}`,['Done teaser','Week webinar 50%_off','Someday podcast']],
   [`board=${beta}&due=none`,['Someday podcast']],
   ['sort=board',['Late carousel','Story today','Month newsletter','Reel script','Done teaser','Week webinar 50%_off','Someday podcast','Hidden launch']],
   ['active=day',all],
  ] as const) expect(await namesOf(member.request,asked),asked).toEqual(names);
  // Activity: a card untouched for two years is no longer active in the last year.
  query(`update plan_board.cards set created_at=now()-interval '2 years' where id='${someday}'; update plan_board.activity set at=now()-interval '2 years' where card_id='${someday}'`);
  expect(await namesOf(member.request,'active=year')).toEqual(all.filter(name=>name!=='Someday podcast'));
  for(const asked of ['due=soon','complete=yes','active=decade','sort=name','board=nope',`q=${'x'.repeat(201)}`]) expect(await call(member.request,'GET',`me/cards?${asked}`),asked).toEqual({status:400,body:{error:'filterInvalid'}});
  // Nobody else's: another person is on none of these cards.
  expect(await namesOf(other.request)).toEqual([]);

  // Their activity: their own changes, the newest first, each with its board; in pages before an entry.
  const mine=await activityOf(member.request);
  expect(mine.length).toBeGreaterThan(20);
  expect(new Set(mine.map(entry=>entry.person.id))).toEqual(new Set([people.reviewer]));
  expect(mine.map(entry=>entry.id)).toEqual([...mine.map(entry=>entry.id)].sort((a,b)=>b-a));
  expect(mine[0]).toMatchObject({kind:'board.closed',board:{id:gamma,name:'Gamma plan'}});
  expect(mine.find(entry=>entry.kind==='card.created'&&entry.cardName==='Reel script')).toMatchObject({board:{id:alpha,name:'Alpha plan'}});
  const later=await activityOf(member.request,`before=${mine[2].id}`);
  expect(later[0].id).toBe(mine[3].id);
  // Not the Administrator's own changes, though on boards the Member reads.
  expect(mine.some(entry=>entry.board.id===hidden)).toBe(false);
  // An invite link the Member made while Admin of a board is theirs to see only while they are its Admin.
  expect((await call(member.request,'PUT',`boards/${delta}/link`,{role:'member'})).status).toBe(200);
  expect((await activityOf(member.request))[0]).toMatchObject({kind:'link.made',board:{id:delta}});
  // Another Admin first: a board keeps at least one.
  expect((await call(member.request,'POST',`boards/${delta}/members`,{person:people.manager,role:'admin'})).status).toBe(201);
  expect((await call(owner.request,'PATCH',`boards/${delta}/members/${people.reviewer}`,{role:'member'})).status).toBe(200);
  expect((await activityOf(member.request)).some(entry=>entry.kind==='link.made')).toBe(false);

  // Taken off the private board: it leaves their Home, their cards and their activity at once.
  expect((await call(member.request,'POST',`boards/${hidden}/lists`,{name:'Mine on hidden'})).status).toBe(201);
  expect((await activityOf(member.request)).some(entry=>entry.board.id===hidden)).toBe(true);
  expect((await call(owner.request,'DELETE',`boards/${hidden}/members/${people.reviewer}`)).status).toBe(200);
  expect(await recentOf(member.request)).toEqual(['Alpha plan','Delta plan','Beta plan']);
  expect(await namesOf(member.request)).not.toContain('Hidden launch');
  expect((await cardsOf(member.request)).boards.map(one=>one.name)).toEqual(['Alpha plan','Beta plan']);
  expect((await activityOf(member.request)).some(entry=>entry.board.id===hidden)).toBe(false);
  // A board that is closed leaves Home's recently viewed too (Gamma, above).
  expect(await recentOf(member.request)).not.toContain('Gamma plan');
 } finally {
  await owner.context.close(); await member.context.close(); await other.context.close();
 }
});

test('a visitor has no pages of their own, and a Member has theirs (#1395)',async({browser})=>{
 const member=await signedIn(browser,'reviewer@example.com');
 try {
  // Without a person the gate passes nothing of these to the Add-on; the Add-on answers its own missing page too.
  const outside=await browser.newContext();
  for(const path of ['cards','activity','settings','profile','api/me/cards','api/me/activity']) expect((await outside.request.get(`${addon}/${path}`,{maxRedirects:0})).status(),path).not.toBe(200);
  await outside.close();
  for(const path of ['cards','activity','settings','profile']) expect((await member.request.get(`${addon}/${path}`)).status(),path).toBe(200);
 } finally { await member.context.close(); }
});

const inside=(page:Page)=>page.frameLocator('iframe');
for(const language of ['en','ar'] as const) {
 const t=language==='en'?en:ar;
 // A person of their own for each language, so each journey's cards and activity are its own.
 const [email,person]=language==='en'?['manager@example.com',people.manager]:['multi@example.com',people.multi];
 test(`a Member finds their boards on Home, their cards with their filters and their activity, in gtmworks's theme and colour-blind friendly mode, in ${language==='en'?'English':'Arabic'} (#1395)`,async({browser})=>{
  query(`update public.people set language='${language}',theme='dark' where id='${person}'`);
  query(`update plan_board.person_settings set colour_blind=false where person_id='${person}'`);
  const {context,page,request}=await signedIn(browser,email,frame,{colorScheme:'light'});
  try {
   const board=(await call(request,'POST','boards',{name:`Launch ${language}`})).body.id as string;
   const other=(await call(request,'POST','boards',{name:`Events ${language}`})).body.id as string;
   expect((await call(request,'PUT',`boards/${other}/star`,{starred:true})).status).toBe(200);
   expect((await call(request,'PUT',`boards/${board}/background`,{colour:'ocean'})).status).toBe(200);
   const list=(await call(request,'POST',`boards/${board}/lists`,{name:`Doing ${language}`})).body.id as string;
   const make=async(name:string,at?:string)=>{
    const id=(await call(request,'POST',`lists/${list}/cards`,{name})).body.id as string;
    if(at) await call(request,'PATCH',`cards/${id}`,due(at));
    await call(request,'POST',`cards/${id}/members`,{person});
    return id;
   };
   const late=await make(`Late post ${language}`,inHours(-5));
   await make(`Reel ${language}`,inHours(24*3));
   await make(`Podcast ${language}`);
   // The board's first label, green and unnamed, as every board starts with.
   const label=((await call(request,'GET',`boards/${board}`)).body.labels as Array<{id:string,colour:string}>).find(one=>one.colour==='green')!.id;
   expect((await call(request,'POST',`cards/${late}/labels`,{label})).status).toBe(200);

   // Home (the boards home, #2360): its left navigation, the starred and recently viewed boards, and the Company's boards
   // among its tiles. The theme is gtmworks's: dark, though the browser asks for light.
   await page.goto(`${frame}/b/${board}`);
   const inner=inside(page);
   await expect(inner.locator('#canvas .card',{hasText:`Reel ${language}`})).toBeVisible();
   await page.setViewportSize({width:1440,height:741});
   await page.goto(frame);
   await expect(inner.locator('html')).toHaveAttribute('dir',language==='ar'?'rtl':'ltr');
   const pagesNav=inner.getByRole('navigation',{name:t.yourPages});
   await expect(pagesNav.getByRole('link')).toHaveText([t.myCards,t.myActivity,t.settingsTab]);
   const boardsNav=inner.getByRole('navigation',{name:t.navBoards});
   await expect(boardsNav.getByRole('link',{name:t.navBoards,exact:true})).toHaveAttribute('aria-current','page');
   await expect(boardsNav.getByRole('link',{name:t.templates,exact:true})).toBeVisible();
   await expect(inner.locator('.hm-ws summary')).toContainText('RS Learning');
   const recent=inner.getByRole('region',{name:t.recentlyViewed});
   await expect(recent.getByRole('link',{name:fill(t.openBoard,`Launch ${language}`)}).locator('.bg')).toHaveAttribute('data-ground','ocean');
   await expect(inner.getByRole('region',{name:t.starredBoards}).getByRole('link',{name:fill(t.openStarredBoard,`Events ${language}`)})).toBeVisible();
   await expect(inner.getByRole('region',{name:t.companyBoards}).getByRole('heading',{name:'RS Learning'})).toBeVisible();
   await expect(inner.locator('ul.boards').getByRole('link',{name:fill(t.openBoard,`Launch ${language}`)})).toBeVisible();
   await expect(inner.locator('html')).toHaveAttribute('style',/color-scheme:\s*dark/);
   await expect(inner.locator('body')).toHaveCSS('background-color','rgb(31, 31, 33)');
   // No billing entry appears (#2360).
   expect(await inner.locator('body').innerText()).not.toMatch(/billing|premium|upgrade|فاتورة|ترقية/i);
   // Trello's measured sizes (#19-boards-home): the top bar 48, the left navigation 288 with its 256 × 36 items, a board's
   // tile 220 × 108 and Create new board's the same, each within 2 px.
   const measure=async(selector:string)=>(await inner.locator(selector).first().boundingBox())!;
   expect(Math.abs((await measure('.top-bar')).height-48)).toBeLessThanOrEqual(2);
   expect(Math.abs((await measure('.hm-side')).width-288)).toBeLessThanOrEqual(2);
   const navItem=await measure(`nav[aria-label="${t.navBoards}"] li a`);
   expect(Math.abs(navItem.width-256)).toBeLessThanOrEqual(2);
   expect(Math.abs(navItem.height-36)).toBeLessThanOrEqual(2);
   const tile=await measure('.btile'); expect(Math.abs(tile.width-220)).toBeLessThanOrEqual(2); expect(Math.abs(tile.height-108)).toBeLessThanOrEqual(2);
   const create=await measure('.btile-create'); expect(Math.abs(create.width-220)).toBeLessThanOrEqual(2); expect(Math.abs(create.height-108)).toBeLessThanOrEqual(2);
   // The Create new board popover, opened beside its tile, its title its own; Escape closes it.
   await inner.locator('.btile-create').click();
   const createPop=inner.getByRole('dialog',{name:t.copyBoardButton});
   await expect(createPop).toBeVisible();
   await expect(createPop.getByLabel(t.boardTitle)).toBeVisible();
   await expect(createPop.getByLabel(t.workspaceLabel)).toHaveValue('RS Learning');
   await page.keyboard.press('Escape');
   await expect(createPop).toBeHidden();
   await page.screenshot({path:test.info().outputPath(`home-${language}.png`)});

   // Their cards: a table with the reading's columns, the soonest due first and the undated last.
   await pagesNav.getByRole('link',{name:t.myCards}).click();
   await expect(inner.getByRole('heading',{level:1,name:t.myCards})).toBeVisible();
   // A person's own pages are drawn in Trello's settings frame (#2362): the Personal Settings sidebar, with the page
   // they are on marked, beside the page.
   const personal=inner.getByRole('navigation',{name:t.personalSettings});
   await expect(personal.getByRole('link')).toHaveText([t.profileTab,t.myActivity,t.myCards,t.settingsTab,t.appsTab,t.aiTab,t.labsTab,t.searchTitle,t.helpTab,t.privacyTab,t.accountTab,t.switchTab]);
   await expect(personal.getByRole('link',{name:t.myCards})).toHaveAttribute('aria-current','page');
   const table=inner.locator('#my-cards');
   await expect(table.locator('thead th')).toHaveText([t.columnCard,t.list,t.columnBoard,t.labels,t.dueDate]);
   await expect(table.locator('tbody th')).toHaveText([`Late post ${language}`,`Reel ${language}`,`Podcast ${language}`]);
   await expect(table.locator('tbody tr').first().locator('.dates-badge')).toHaveAttribute('data-state','overdue');
   await expect(table.locator('tbody tr').last().getByRole('link',{name:t.addDueDate})).toBeVisible();
   await expect(table.locator('tbody tr').first().locator('td').nth(1)).toHaveText(`Launch ${language}`);
   // Filtered by a keyword, by Dates and by Card status, kept in the address, and cleared.
   await inner.getByLabel(t.keywordLabel).fill('reel');
   await expect(table.locator('tbody th')).toHaveText([`Reel ${language}`]);
   // Kept in the page's own address, so a reload keeps it.
   await expect.poll(()=>page.frames().some(one=>/\/cards\?q=reel$/.test(one.url()))).toBe(true);
   await inner.getByLabel(t.keywordLabel).fill('');
   await inner.getByLabel(t.filterDates).selectOption({label:t.datesNone});
   await expect(table.locator('tbody th')).toHaveText([`Podcast ${language}`]);
   await inner.getByLabel(t.filterStatus).selectOption({label:t.statusComplete});
   await expect(inner.locator('#cards-empty')).toHaveText(t.noResults);
   await inner.getByRole('button',{name:t.clearFilters}).click();
   await expect(table.locator('tbody th')).toHaveCount(3);
   await expect(inner.getByLabel(t.sortCards).locator('option')).toHaveText([t.sortByDue,t.sortByBoard]);
   await expect(inner.getByLabel(t.filterActive).locator('option')).toHaveText([t.activeAny,t.activeDay,t.activeWeek,t.activeMonth,t.activeYear]);
   await expect(inner.getByLabel(t.filterDates).locator('option')).toHaveText([t.datesAny,t.overdue,t.dueNextDay,t.dueNextWeek,t.dueNextMonth,t.datesNone]);
   // The label is drawn by its colour alone until colour-blind friendly mode is on.
   const chip=table.locator('.chip.label').first();
   await expect(chip).toHaveCSS('background-image','none');
   await page.screenshot({path:test.info().outputPath(`cards-${language}.png`)});

   // Settings: the theme is gtmworks's; colour-blind friendly mode is turned on in Accessibility, for every board.
   await personal.getByRole('link',{name:t.settingsTab,exact:true}).click();
   await expect(inner.getByRole('heading',{name:t.theme})).toBeVisible();
   await expect(inner.getByText(t.themeSaid)).toBeVisible();
   await expect(inner.getByRole('heading',{name:t.accessibility})).toBeVisible();
   const box=inner.getByRole('checkbox',{name:t.colourBlind});
   await expect(box).not.toBeChecked();
   await expect(box).toHaveAccessibleDescription(t.colourBlindSaid);
   await box.check();
   await expect(inner.locator('#status')).toHaveText(t.settingSaved);
   expect(laneRows(`select colour_blind as on from plan_board.person_settings where person_id='${person}'`)).toEqual([{on:true}]);
   await personal.getByRole('link',{name:t.myCards}).click();
   await expect(table.locator('.chip.label').first()).toHaveClass(/pattern-green/);
   await expect(table.locator('.chip.label').first()).toHaveCSS('background-image',/gradient/);
   await page.goto(`${frame}/b/${board}`);
   await expect(inner.locator('main.board')).toHaveClass(/colour-blind/);

   // Their activity: what they did, the newest first, each ending with its board, under the day it happened; Load more
   // activity is offered past 50.
   await page.goto(`${frame}/activity`);
   await expect(inner.getByRole('heading',{level:1,name:t.myActivity})).toBeVisible();
   const entries=inner.locator('#my-activity > li[data-kind]');
   await expect(inner.locator('#my-activity > li.acc-day').first()).toHaveText(t.today);
   await expect(entries.first()).toHaveAttribute('data-kind','card.label_added');
   await expect(entries.first()).toContainText(`Late post ${language}`);
   await expect(entries.first().getByRole('link',{name:`Launch ${language}`})).toHaveAttribute('href',`b/${board}`);
   await expect(entries.first()).toContainText(fill(t.onBoard,`Launch ${language}`));
   await expect(inner.getByRole('button',{name:t.loadMoreActivity})).toHaveCount(0);
   await page.screenshot({path:test.info().outputPath(`activity-${language}.png`)});
  } finally {
   query(`update public.people set theme='device' where id='${person}'`);
   await context.close();
  }
 });
}
