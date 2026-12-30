import { test, expect, freshSeed, laneRowsAsync, laneRunAsync as query } from './fresh-seed';
import type { APIRequestContext, Browser, Locator, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { settled } from './settled';
import { signIn } from './sign-in';

// #1395 (spec #1365): a person's Home, their cards, their activity and the accessibility settings of the
// reading. Home shows the boards they viewed lately and those they starred above the Company's boards, each a tile on its
// background; their cards are every open Plan card they are a member of, sorted by due date or by board and filtered by a
// keyword, a board, Card status, Dates and Activity; their activity is what they did across the boards. Each shows only
// what the person may see now. The Plan board is dark, as gtmworks is (ADR 0070), and colour-blind friendly mode, set in
// Accessibility, marks every label with its pattern. First at the Add-on's HTTP interface through gtmworks's gate, then
// as a person sees it, in English.
const people={owner:'20000000-0000-0000-0000-000000000001',manager:'20000000-0000-0000-0000-000000000002',reviewer:'20000000-0000-0000-0000-000000000003',multi:'20000000-0000-0000-0000-000000000005'};
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const catalogues=cataloguesOf('addons/plan-board/messages');
const en=catalogues.en;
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
  expect((await laneRowsAsync(`select count(*)::int as n from plan_board.board_views where person_id='${people.reviewer}'`))).toEqual([{n:5}]);
  // Theirs alone: another person's views are their own.
  expect(await recentOf(other.request)).toEqual([]);
  await view(other.request,`b/${beta}`);
  expect(await recentOf(other.request)).toEqual(['Beta plan']);
  // A tile on a library photo carries the photo's credit, outside the link that opens the board, as the board does (#1382).
  await query(`update plan_board.boards set background_photo='{"id":"sea2","by":"Karim Saad","image":"https://photos.test/i/sea2.png","thumb":"https://photos.test/t/sea2.png","link":"https://photos.test/photos/sea2?utm_source=gtmworks&utm_medium=referral","byLink":"https://photos.test/@karim?utm_source=gtmworks&utm_medium=referral"}' where id='${beta}'`);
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
  await query(`update plan_board.cards set created_at=now()-interval '2 years' where id='${someday}'; update plan_board.activity set at=now()-interval '2 years' where card_id='${someday}'`);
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
const t=en;
const [email,person]=['manager@example.com',people.manager];
test(`a Member finds their boards on Home, their cards with their filters and their activity, on the dark page even where the device is light, and in colour-blind friendly mode (#1395)`,async({browser})=>{
 const began=new Date().toDateString();
 await query(`update plan_board.person_settings set colour_blind=false where person_id='${person}'`);
 const {context,page,request}=await signedIn(browser,email,frame,{colorScheme:'light'});
 try {
  const board=(await call(request,'POST','boards',{name:`Launch en`})).body.id as string;
  const other=(await call(request,'POST','boards',{name:`Events en`})).body.id as string;
  expect((await call(request,'PUT',`boards/${other}/star`,{starred:true})).status).toBe(200);
  expect((await call(request,'PUT',`boards/${board}/background`,{colour:'ocean'})).status).toBe(200);
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:`Doing en`})).body.id as string;
  const make=async(name:string,at?:string)=>{
   const id=(await call(request,'POST',`lists/${list}/cards`,{name})).body.id as string;
   if(at) await call(request,'PATCH',`cards/${id}`,due(at));
   await call(request,'POST',`cards/${id}/members`,{person});
   return id;
  };
  const late=await make(`Late post en`,inHours(-5));
  await make(`Reel en`,inHours(24*3));
  await make(`Podcast en`);
  // The board's first label, green and unnamed, as every board starts with.
  const label=((await call(request,'GET',`boards/${board}`)).body.labels as Array<{id:string,colour:string}>).find(one=>one.colour==='green')!.id;
  expect((await call(request,'POST',`cards/${late}/labels`,{label})).status).toBe(200);

  // Home (the boards home, #2360): its left navigation, the starred and recently viewed boards, and the Company's boards
  // among its tiles. The page is dark, as gtmworks is, though the browser asks for light.
  await page.goto(`${frame}/b/${board}`);
  const inner=inside(page);
  await expect(inner.locator('#canvas .card',{hasText:`Reel en`})).toBeVisible();
  await page.setViewportSize({width:1440,height:741});
  await page.goto(frame);
  await expect(inner.locator('html')).toHaveAttribute('lang','en');
  // The left navigation's groups (#3704, design-reference-layout: Home): Home and Templates, the Company, named, and You.
  const pagesNav=inner.getByRole('navigation',{name:t.navYou});
  await expect(pagesNav.getByRole('link')).toHaveText([t.myCards,t.myActivity,t.yourAccount]);
  // The person's settings are gtmworks's (#3420): Your account opens its section of Settings in the whole window.
  await expect(pagesNav.getByRole('link',{name:t.yourAccount})).toHaveAttribute('href','/c/rs-learning/settings?section=account');
  await expect(pagesNav.getByRole('link',{name:t.yourAccount})).toHaveAttribute('target','_top');
  const boardsNav=inner.getByRole('navigation',{name:t.navBoards});
  await expect(boardsNav.getByRole('link')).toHaveText([t.homeTab,t.templates]);
  const companyNav=inner.getByRole('navigation',{name:'RS Learning'});
  // /plan opens one Home (#3798, design-reference-layout: Home): Home is the page shown, the Company's Boards a part of it.
  await expect(boardsNav.getByRole('link',{name:t.homeTab,exact:true})).toHaveAttribute('aria-current','page');
  await expect(companyNav.getByRole('link',{name:t.navBoards,exact:true})).not.toHaveAttribute('aria-current','page');
  await expect(inner.getByRole('heading',{name:t.upNext})).toBeVisible();
  const recent=inner.getByRole('region',{name:t.recentlyViewed});
  await expect(recent.getByRole('link',{name:fill(t.openBoard,`Launch en`)}).locator('.bg')).toHaveAttribute('data-ground','ocean');
  await expect(inner.getByRole('region',{name:t.starredBoards}).getByRole('link',{name:fill(t.openStarredBoard,`Events en`)})).toBeVisible();
  await expect(inner.getByRole('region',{name:fill(t.companyBoardsOf,'RS Learning')}).getByRole('heading',{name:fill(t.companyBoardsOf,'RS Learning')})).toBeVisible();
  await expect(inner.locator('ul.boards').getByRole('link',{name:fill(t.openBoard,`Launch en`)})).toBeVisible();
  await expect(inner.locator('html')).toHaveAttribute('style',/color-scheme:\s*dark/);
  // The shell's pane colour (#3701: the Plan board takes the shell's tokens, --pb-page-bg from --gw-bg-pane).
  await expect(inner.locator('body')).toHaveCSS('background-color','rgb(22, 22, 22)');
  // No billing entry appears (#2360).
  expect(await inner.locator('body').innerText()).not.toMatch(/billing|premium|upgrade|فاتورة|ترقية/i);
  // The new look's sizes (#3704, design-reference-layout: Home): the page's head row 44, the left navigation 220 with its
  // 28-high items, and a board's tile and Create new board's 96 high, each within 2 px; a tile and Create new board share a width.
  const measure=async(selector:string)=>(await inner.locator(selector).first().boundingBox())!;
  expect(Math.abs((await measure('#work-head')).height-44)).toBeLessThanOrEqual(2);
  expect(Math.abs((await measure('.hm-side')).width-220)).toBeLessThanOrEqual(2);
  const navItem=await measure(`nav[aria-label="${t.navBoards}"] li a`);
  expect(Math.abs(navItem.height-28)).toBeLessThanOrEqual(2);
  const tile=await measure('.btile'); expect(Math.abs(tile.height-96)).toBeLessThanOrEqual(2);
  const create=await measure('.btile-create'); expect(Math.abs(create.height-96)).toBeLessThanOrEqual(2); expect(Math.abs(create.width-tile.width)).toBeLessThanOrEqual(2);
  // The Create new board popover, opened beside its tile, its title its own; Escape closes it.
  await inner.locator('.btile-create').click();
  const createPop=inner.getByRole('dialog',{name:t.copyBoardButton});
  await expect(createPop).toBeVisible();
  await expect(createPop.getByLabel(t.boardTitle)).toBeVisible();
  await expect(createPop.getByLabel(t.workspaceLabel)).toHaveValue('RS Learning');
  await page.keyboard.press('Escape');
  await expect(createPop).toBeHidden();
  await page.screenshot({path:test.info().outputPath(`home-en.png`)});

  // Their cards: a table with the reading's columns, the soonest due first and the undated last.
  await pagesNav.getByRole('link',{name:t.myCards}).click();
  await expect(inner.getByRole('heading',{level:1,name:t.myCards})).toBeVisible();
  // Read and drawn before they are checked (#2890).
  await settled(inner.locator('#mine-body'),'their cards');
  // A person's own pages are drawn in Trello's settings frame (#2362): its sidebar of their own pages, with the page
  // they are on marked, beside the page.
  const personal=inner.getByRole('navigation',{name:t.yourPages});
  await expect(personal.getByRole('link')).toHaveText([t.myActivity,t.myCards,t.searchTitle]);
  await expect(personal.getByRole('link',{name:t.myCards})).toHaveAttribute('aria-current','page');
  const table=inner.locator('#my-cards');
  await expect(table.locator('thead th')).toHaveText([t.columnCard,t.list,t.columnBoard,t.labels,t.dueDate]);
  await expect(table.locator('tbody th')).toHaveText([`Late post en`,`Reel en`,`Podcast en`]);
  await expect(table.locator('tbody tr').first().locator('.dates-badge')).toHaveAttribute('data-state','overdue');
  await expect(table.locator('tbody tr').last().getByRole('link',{name:t.addDueDate})).toBeVisible();
  await expect(table.locator('tbody tr').first().locator('td').nth(1)).toHaveText(`Launch en`);
  // Filtered by a keyword, by Dates and by Card status, kept in the address, and cleared.
  await inner.getByLabel(t.keywordLabel).fill('reel');
  await expect(table.locator('tbody th')).toHaveText([`Reel en`]);
  // Kept in the page's own address, so a reload keeps it.
  await expect.poll(()=>page.frames().some(one=>/\/cards\?q=reel$/.test(one.url()))).toBe(true);
  await inner.getByLabel(t.keywordLabel).fill('');
  await inner.getByLabel(t.filterDates).selectOption({label:t.datesNone});
  await expect(table.locator('tbody th')).toHaveText([`Podcast en`]);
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
  await page.screenshot({path:test.info().outputPath(`cards-en.png`)});

  // Colour-blind friendly mode is turned on in gtmworks's Settings › Your account (#3420), for every board.
  const accountWords=JSON.parse(readFileSync(`lib/messages/areas/settings-account.en.json`,'utf8')) as Record<string,string>;
  await page.goto('/c/rs-learning/settings?section=account');
  const blind=page.getByRole('switch',{name:accountWords.accountColourBlind});
  await expect(blind).toHaveAttribute('aria-checked','false');
  await blind.click();
  await expect(blind).toHaveAttribute('aria-checked','true');
  expect((await laneRowsAsync(`select colour_blind as on from plan_board.person_settings where person_id='${person}'`))).toEqual([{on:true}]);
  await page.goto(`${frame}/cards`);
  await expect(table.locator('.chip.label').first()).toHaveClass(/pattern-green/);
  await expect(table.locator('.chip.label').first()).toHaveCSS('background-image',/gradient/);
  await page.goto(`${frame}/b/${board}`);
  await expect(inner.locator('main.board')).toHaveClass(/colour-blind/);

  // Their activity: what they did, the newest first, each ending with its board, under the day it happened; Load more
  // activity is offered past 50.
  await page.goto(`${frame}/activity`);
  await expect(inner.getByRole('heading',{level:1,name:t.myActivity})).toBeVisible();
  await settled(inner.locator('#mine-body'),'their activity');
  const entries=inner.locator('#my-activity > li[data-kind]');
  // Midnight between what they did and this look makes its day yesterday.
  await expect(inner.locator('#my-activity > li.acc-day').first()).toHaveText(new Date().toDateString()===began?t.today:/^(Today|Yesterday)$/);
  await expect(entries.first()).toHaveAttribute('data-kind','card.label_added');
  await expect(entries.first()).toContainText(`Late post en`);
  await expect(entries.first().getByRole('link',{name:`Launch en`})).toHaveAttribute('href',`b/${board}`);
  await expect(entries.first()).toContainText(fill(t.onBoard,`Launch en`));
  await expect(inner.getByRole('button',{name:t.loadMoreActivity})).toHaveCount(0);
  await page.screenshot({path:test.info().outputPath(`activity-en.png`)});
 } finally {
  await context.close();
 }
});

// #2458 (spec #2350): the boards home's and the workspace's own states. Home's feed is the cards due next the person reads
// (theirs or watched first) beside their recent boards; a template has a category, the gallery filters by it, and a
// person's dismissal of Most popular templates is their own, undone from the gallery; an Administrator exports every
// board they read as CSV or JSON, listed with who and when, and nobody else may; Create Workspace is the install owner's
// alone; Company views filter by due date and by completed cards.
test('through the gate, Home\'s feed, template categories and dismissal, the workspace export, Create Workspace and Company views\' due filters keep to what each person may (#2458)',async({browser})=>{
 const owner=await signedIn(browser,'omar@example.com');
 const member=await signedIn(browser,'reviewer@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 try {
  // The file's earlier tests leave dated cards open; they are archived so the feed holds this test's cards alone.
  await query(`update plan_board.cards set archived_at=now() where archived_at is null and due_at is not null and not complete`);
  const board=(await call(member.request,'POST','boards',{name:'Feed plan'})).body.id as string;
  const list=(await call(member.request,'POST',`boards/${board}/lists`,{name:'Doing'})).body.id as string;
  const card=async(request:APIRequestContext,on:string,name:string,at:string|null,mine=false)=>{
   const id=(await call(request,'POST',`lists/${on}/cards`,{name})).body.id as string;
   if(at) expect((await call(request,'PATCH',`cards/${id}`,due(at))).status).toBe(200);
   if(mine) expect((await call(request,'POST',`cards/${id}/members`,{person:people.reviewer})).status).toBe(200);
   return id;
  };
  await card(member.request,list,'Soon, not mine',inHours(2));
  await card(member.request,list,'Later, mine',inHours(48),true);
  await card(member.request,list,'Undated',null);
  const doneAt=inHours(-3);
  const done=await card(member.request,list,'Done already',doneAt);
  expect((await call(member.request,'PATCH',`cards/${done}`,{complete:true,due:doneAt})).status).toBe(200);
  // A private board of the Administrator's with a card due soon: never in the Member's feed.
  const hidden=(await call(owner.request,'POST','boards',{name:'Owner only',visibility:'private'})).body.id as string;
  const hiddenList=(await call(owner.request,'POST',`boards/${hidden}/lists`,{name:'Secret'})).body.id as string;
  await card(owner.request,hiddenList,'Secret launch',inHours(1));
  const feed=await (await member.request.get(`${addon}/home`)).text();
  const upNext=[...(/<ul class="hm-upnext">[^]*?<\/ul>/.exec(feed)?.[0]??'').matchAll(/<bdi>([^<]*)<\/bdi><span class="where">/g)].map(found=>found[1]);
  expect(upNext).toEqual(['Later, mine','Soon, not mine']);
  expect(feed).not.toContain('Secret launch');

  // A template's category: its Admins set it from the list, or none; anything else is refused, and so is a board that is no template.
  expect((await call(member.request,'PUT',`boards/${board}/template-category`,{category:'marketing'}))).toEqual({status:400,body:{error:'notTemplate'}});
  expect((await call(member.request,'PUT',`boards/${board}/template`,{template:true})).status).toBe(200);
  expect((await call(member.request,'PUT',`boards/${board}/template-category`,{category:'cooking'}))).toEqual({status:400,body:{error:'categoryInvalid'}});
  expect((await call(member.request,'PUT',`boards/${board}/template-category`,{category:'marketing'})).body).toEqual({id:board,templateCategory:'marketing'});
  expect((await call(viewer.request,'PUT',`boards/${board}/template-category`,{category:'design'})).status).toBe(403);
  const gallery=await (await member.request.get(`${addon}/templates?category=marketing`)).text();
  expect(gallery).toContain(`data-template="${board}" data-category="marketing"`);
  expect(await (await member.request.get(`${addon}/templates?category=design`)).text()).not.toContain(`data-template="${board}"`);
  // A dismissal is the person's own: the Viewer puts Most popular templates away, the Member still has it, and the Viewer shows it again.
  expect((await call(viewer.request,'PUT','me/templates-dismissed',{dismissed:'yes'}))).toEqual({status:400,body:{error:'dismissedInvalid'}});
  expect((await call(viewer.request,'PUT','me/templates-dismissed',{dismissed:true})).body).toEqual({dismissed:true});
  expect(await (await viewer.request.get(`${addon}/`)).text()).not.toContain('id="templates-dismiss"');
  expect(await (await member.request.get(`${addon}/`)).text()).toContain('id="templates-dismiss"');
  expect(await (await viewer.request.get(`${addon}/templates`)).text()).toContain('id="templates-show"');
  expect((await call(viewer.request,'PUT','me/templates-dismissed',{dismissed:false})).body).toEqual({dismissed:false});
  expect(await (await viewer.request.get(`${addon}/`)).text()).toContain('id="templates-dismiss"');

  // The workspace's export: the Administrator's alone, every board they read as CSV and JSON, each kept on the list.
  const csv=await owner.request.get(`${addon}/api/workspace/export.csv`);
  expect(csv.status()).toBe(200);
  expect(csv.headers()['content-disposition']).toMatch(/^attachment; filename\*=UTF-8''.+\.csv$/);
  const rows=(await csv.text()).split('\r\n');
  expect(rows[0]).toMatch(/^﻿Board,Card ID,/);
  expect(rows.some(row=>row.startsWith('Feed plan,')&&row.includes('"Later, mine"'))).toBe(true);
  expect(rows.some(row=>row.startsWith('Owner only,'))).toBe(true);
  const json=(await call(owner.request,'GET','workspace/export.json')).body as {exportedAt:string,boards:Array<{id:string,name:string,lists:unknown[],activity:unknown[]}>};
  expect(json.boards.map(one=>one.name)).toEqual(expect.arrayContaining(['Feed plan','Owner only']));
  expect(json.boards.find(one=>one.id===board)).toMatchObject({name:'Feed plan',lists:expect.any(Array),activity:expect.any(Array)});
  const exports=(await call(owner.request,'GET','workspace/exports')).body as Array<{format:string,boards:number,by:string,madeAt:string}>;
  expect(exports.slice(0,2).map(one=>one.format)).toEqual(['json','csv']);
  expect(exports[0].boards).toBe(json.boards.length);
  expect(exports[0].by).toBeTruthy();
  // Every export made is listed, however many: a year of weekly ones is more than 50.
  await query(`insert into plan_board.workspace_exports (company_id,person_id,format,boards,made_at) select company_id,person_id,format,boards,made_at-n*interval '7 days' from (select * from plan_board.workspace_exports order by made_at desc limit 1) last,generate_series(1,55) n`);
  expect(((await call(owner.request,'GET','workspace/exports')).body as unknown[]).length).toBeGreaterThan(55);
  for(const asker of [member,viewer]) {
   expect((await call(asker.request,'GET','workspace/exports')).status).toBe(404);
   expect((await asker.request.get(`${addon}/api/workspace/export.csv`)).status()).toBe(404);
   expect((await asker.request.get(`${addon}/export`)).status()).toBe(404);
   expect(await (await asker.request.get(`${addon}/`)).text()).not.toContain('href="export"');
  }
  expect(await (await owner.request.get(`${addon}/`)).text()).toContain('href="export"');
  expect((await laneRowsAsync(`select count(*)::int as n from plan_board.workspace_exports where person_id='${people.owner}'`))[0].n).toBeGreaterThanOrEqual(2);

  // Create Workspace: offered to the install owner, who makes a Company on the server; to nobody else.
  expect(await (await owner.request.get(`${addon}/`)).text()).toContain('id="create-workspace"');
  for(const asker of [member,viewer]) expect(await (await asker.request.get(`${addon}/`)).text()).not.toContain('id="create-workspace"');

  // Company views: the cards due within the filter's stretch, and the completed ones only while they are shown.
  const names=async(due:string,completed:boolean)=>((await call(member.request,'PUT','company-views',{boards:[board],view:'table',due,completed})).body.cards as Array<{name:string}>).map(one=>one.name).sort();
  expect(await names('any',true)).toEqual(['Done already','Later, mine','Soon, not mine','Undated']);
  expect(await names('any',false)).toEqual(['Later, mine','Soon, not mine','Undated']);
  expect(await names('week',true)).toEqual(['Later, mine','Soon, not mine']);
  expect(await names('none',true)).toEqual(['Undated']);
  expect(await names('overdue',true)).toEqual([]);
  expect((await call(member.request,'GET','company-views')).body).toMatchObject({due:'overdue',completed:true});
  expect((await call(member.request,'PUT','company-views',{boards:[board],view:'table',due:'month'}))).toEqual({status:400,body:{error:'dueInvalid'}});
  expect((await call(member.request,'PUT','company-views',{boards:[board],view:'table',completed:'no'}))).toEqual({status:400,body:{error:'completedInvalid'}});
 } finally { await Promise.all([owner,member,viewer].map(one=>one.context.close())); }
});

test(`an Administrator reads Home's feed, files and filters templates, puts Most popular templates away and back, exports the workspace and reads Create Workspace (#2458)`,async({browser},testInfo)=>{
 const {context,page,request}=await signedIn(browser,'omar@example.com',frame);
 try {
  const board=(await call(request,'POST','boards',{name:`Weekly en`})).body.id as string;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Doing'})).body.id as string;
  const card=(await call(request,'POST',`lists/${list}/cards`,{name:`Due soon en`})).body.id as string;
  await call(request,'PATCH',`cards/${card}`,due(inHours(20)));
  await call(request,'POST',`cards/${card}/members`,{person:people.owner});
  // The template is a board of its own: Up next leaves a template's cards out.
  const template=(await call(request,'POST','boards',{name:`Template en`})).body.id as string;
  expect((await call(request,'PUT',`boards/${template}/template`,{template:true})).status).toBe(200);
  const inner=page.frameLocator('iframe');
  const nav=inner.locator('.hm-side');

  // Home's feed: the card due next, opened from there.
  await nav.getByRole('link',{name:en.homeTab,exact:true}).click();
  await expect(inner.getByRole('heading',{name:en.upNext})).toBeVisible();
  const next=inner.locator('.hm-upnext a').filter({hasText:`Due soon en`});
  await expect(next.locator('.due-pill')).toHaveClass(/soon/);
  await testInfo.attach(`home-feed-en-dark`,{body:await page.screenshot(),contentType:'image/png'});
  await next.click();
  await expect(inner.getByRole('dialog',{name:`Due soon en`})).toBeVisible();

  // The template filed under a category from its banner, then the gallery filtered by it.
  await page.keyboard.press('Escape');
  await page.goto(`${frame}/b/${template}`);
  await expect(inner.locator('#template-category')).toBeVisible();
  await inner.locator('#template-category').selectOption('marketing');
  await expect.poll(async()=>(await laneRowsAsync(`select template_category from plan_board.boards where id='${template}'`))[0].template_category).toBe('marketing');
  await page.goto(frame);
  await nav.getByRole('link',{name:en.templates,exact:true}).click();
  const chip=inner.getByRole('link',{name:en.templateCategoryMarketing,exact:true});
  await chip.click();
  await expect(inner.getByRole('link',{name:en.templateCategoryMarketing,exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(inner.locator(`[data-template="${template}"]`)).toBeVisible();
  await inner.getByRole('link',{name:en.templateCategoryDesign,exact:true}).click();
  await expect(inner.locator(`[data-template="${template}"]`)).toHaveCount(0);
  // Design holds a built-in template and none of the Company's (#3704): its Made by group is left out, the built-in shown.
  await expect(inner.getByRole('region',{name:en.builtIntoGtmworks})).toContainText(en.builtInDesignRequests);
  await expect(inner.getByRole('heading',{name:/^Made by /})).toHaveCount(0);

  // Most popular templates: a category chosen, then put away and undone at once, then put away and shown from the gallery.
  await nav.getByRole('link',{name:en.navBoards,exact:true}).first().click();
  const popular=inner.locator('#templates');
  await popular.getByLabel(en.chooseCategory).selectOption('marketing');
  await expect(popular.locator(`[data-template="${template}"]`)).toBeVisible();
  await testInfo.attach(`popular-templates-en-dark`,{body:await page.screenshot(),contentType:'image/png'});
  await inner.getByRole('button',{name:en.dismissTemplates}).click();
  await expect(inner.locator('#templates')).toHaveCount(0);
  await inner.getByRole('button',{name:en.undo,exact:true}).click();
  await expect(inner.locator('#templates')).toBeVisible();
  await inner.getByRole('button',{name:en.dismissTemplates}).click();
  await expect(inner.locator('#templates-hidden')).toBeVisible();
  await page.reload();
  await expect(inner.locator('#templates')).toHaveCount(0);
  await nav.getByRole('link',{name:en.templates,exact:true}).click();
  await inner.getByRole('button',{name:en.showTemplatesOnHome}).click();
  // Shown again once saved: the gallery reloads without its button, and the boards then have the templates.
  await expect(inner.getByRole('button',{name:en.showTemplatesOnHome})).toHaveCount(0);
  await nav.getByRole('link',{name:en.navBoards,exact:true}).first().click();
  await expect(inner.locator('#templates')).toBeVisible();

  // The workspace's Export: a CSV saved, then listed with who made it.
  // The Company's group is always open (#3704): its Export is a link of it.
  await nav.getByRole('navigation',{name:'RS Learning'}).getByRole('link',{name:en.exportNav,exact:true}).click();
  await expect(inner.getByRole('heading',{name:en.exportWorkspace})).toBeVisible();
  const before=await inner.locator('#exports li').count();
  const saved=page.waitForEvent('download');
  await inner.getByRole('button',{name:en.exportAsCsv}).click();
  expect((await saved).suggestedFilename()).toMatch(/\.csv$/);
  await expect(inner.locator('#exports li')).toHaveCount(before+1);
  await expect(inner.locator('#exports li').first()).toContainText('CSV');
  await testInfo.attach(`export-en-dark`,{body:await page.screenshot(),contentType:'image/png'});

  // Create Workspace: the install owner's popover says how gtmworks makes a Company.
  await inner.getByRole('button',{name:en.createWorkspace}).click();
  const how=inner.getByRole('dialog',{name:en.createWorkspace});
  await expect(how).toContainText('gtmworks company add');
  await testInfo.attach(`create-workspace-en-dark`,{body:await page.screenshot(),contentType:'image/png'});
  await page.keyboard.press('Escape');
  await expect(how).toBeHidden();

  // Company views' Due and Show completed filters.
  await page.goto(`${frame}/views`);
  await settled(inner.locator('#company-views-body'),'Company views');
  await inner.locator('#company-views-filter').click();
  // #5456: each due choice and Show completed is a line as a board's row is: its button where the boards' boxes are, its
  // words beside it, and the whole line pressed. At a computer's width and at a phone's.
  const box=async(locator:Locator)=>(await locator.boundingBox())!;
  const boardRow=inner.locator('#company-boards label').first();
  for(const width of [390,1440]) {
   await page.setViewportSize({width,height:900});
   const tick=await box(boardRow.locator('input')), row=await box(boardRow);
   for(const id of ['due-any','due-overdue','due-week','due-none','company-completed']) {
    const button=await box(inner.locator(`#${id}`)), words=await box(inner.locator(`#${id} + span`)), line=await box(inner.locator(`label:has(> #${id})`));
    expect(words.x,`${id} at ${width}: its words are after its button`).toBeGreaterThanOrEqual(button.x+button.width);
    expect(Math.abs((words.y+words.height/2)-(button.y+button.height/2)),`${id} at ${width}: on one line`).toBeLessThanOrEqual(3);
    expect(Math.abs(button.x-tick.x),`${id} at ${width}: its button where a board's box is`).toBeLessThanOrEqual(1);
    expect(Math.abs(line.width-row.width),`${id} at ${width}: a line as wide as a board's`).toBeLessThanOrEqual(1);
   }
  }
  const overdue=inner.locator('label:has(> #due-overdue)'), end=await box(overdue);
  await overdue.click({position:{x:end.width-4,y:end.height/2}});
  await expect(inner.locator('#due-overdue')).toBeChecked();
  await settled(inner.locator('#company-views-body'),'Company views under Overdue');
  await inner.locator('#due-week').check();
  // The Due choice's answer redraws the filters, so the next one is chosen once it is drawn. The box is drawn by its label,
  // which takes the click as a person's would.
  await settled(inner.locator('#company-views-body'),'Company views under Due this week');
  const completedBox=inner.locator('#company-completed');
  await expect(completedBox).toBeChecked();
  await inner.locator('label.company-completed').click();
  await expect(completedBox).not.toBeChecked();
  await expect.poll(async()=>(await call(request,'GET','company-views')).body).toMatchObject({due:'week',completed:false});
  await testInfo.attach(`company-filters-en-dark`,{body:await page.screenshot(),contentType:'image/png'});

  // #5456: Escape closes the filter from a choice in it, and the keyboard is on its button.
  const filter=inner.getByRole('dialog',{name:en.filter}), opener=inner.locator('#company-views-filter');
  await inner.locator('#due-week').focus();
  await page.keyboard.press('Escape');
  await expect(filter).toBeHidden();
  await expect(opener).toBeFocused();
  await expect(opener).toHaveAttribute('aria-expanded','false');
  // And from the button that opened it. The shortcuts list open over it takes the press first, the filter staying.
  await opener.press('Enter');
  await expect(filter).toBeVisible();
  await expect(opener).toBeFocused();
  await page.keyboard.press('?');
  const shortcuts=inner.locator('#shortcuts');
  await expect(shortcuts).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(shortcuts).toBeHidden();
  await expect(filter).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(filter).toBeHidden();
  await expect(opener).toBeFocused();
 } finally { await context.close(); }
});

// #4878: a table beside long names, lists and labels squeezes its Due date column; the date's words stay on one line, in their box.
test('every date a person\'s tables write stays on one line inside its badge, beside long names, lists and labels, at 1920, 1440 and 390 px (#4878)',async({browser},testInfo)=>{
 const {context,page,request}=await signedIn(browser,'reviewer@example.com');
 try {
  const board=(await call(request,'POST','boards',{name:'Launch plan of the autumn season for every channel'})).body.id as string;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Waiting for the last review of the texts and the pictures before they go out'})).body.id as string;
  const labels:string[]=[];
  for(const [name,colour] of [['Photography and retouching','green'],['Waiting for approval','red'],['Autumn season launch','sky_bold'],['','yellow']]) labels.push((await call(request,'POST',`boards/${board}/labels`,{name,colour})).body.id as string);
  const year=new Date().getFullYear();
  const dates={
   'one date':{start:null,due:`${year}-12-20T10:00:00.000Z`},
   'a start and a due date':{start:`${year}-11-18T10:00:00.000Z`,due:`${year}-12-20T10:00:00.000Z`},
   'dates with their year':{start:`${year+1}-11-18T10:00:00.000Z`,due:`${year+1}-12-20T10:00:00.000Z`},
  };
  const cards:Record<string,string>={};
  for(const [form,{start,due:at}] of Object.entries(dates)) {
   const id=cards[form]=(await call(request,'POST',`lists/${list}/cards`,{name:`A card with ${form} and a name long enough to need more than one line of its own column, however wide the page that shows it is, so that it takes all the room the other columns leave it`})).body.id as string;
   expect((await call(request,'PATCH',`cards/${id}`,{dates:{...due(at).dates,start}})).status).toBe(200);
   for(const label of labels) expect((await call(request,'POST',`cards/${id}/labels`,{label})).status).toBe(200);
   expect((await call(request,'POST',`cards/${id}/members`,{person:people.reviewer})).status).toBe(200);
  }
  expect((await call(request,'PUT','company-views',{boards:[board],view:'table',due:'any',completed:true})).status).toBe(200);

  const inner=page.frameLocator('iframe');
  /**
   * Each card's badge: how many lines its words take, whether their box lies inside the badge's, and the name's lines; and
   * whether each of its labels holds its name (#4891): on one line, inside its chip or cut there with an ellipsis, the chip
   * inside its cell, clear of the other chips and wide enough to read, as the card's name beside them is. A label with no
   * name is a chip of its colour, wide enough to see.
   */
  const drawn=(table:string)=>inner.locator(table).evaluate((element,ids)=>Object.fromEntries(Object.entries(ids).map(([form,id])=>{
   const row=element.querySelector(`[data-card="${id}"]`)!, badge=row.querySelector('.dates-badge')!, words=badge.lastElementChild!, name=row.querySelector('.my-card-name')!;
   const wordsOf=(of:Element)=>{ const range=document.createRange(); range.selectNodeContents(of); return range; };
   const linesOf=(of:Element)=>new Set([...wordsOf(of).getClientRects()].map(box=>Math.round(box.top))).size;
   const within=(part:DOMRect,whole:DOMRect,sides=true)=>part.top>=whole.top-.5&&part.bottom<=whole.bottom+.5&&(!sides||part.left>=whole.left-.5&&part.right<=whole.right+.5);
   const chips=[...row.querySelectorAll('.chip.label')], boxes=chips.map(chip=>chip.getBoundingClientRect());
   const labels=chips.map((chip,at)=>{
    const box=boxes[at]!;
    if(chip.querySelector('.visually-hidden')) return {unnamedWide:box.width>=40};
    // An ellipsis is drawn only by a block that clips its own words, never by a flex box.
    const style=getComputedStyle(chip), cuts=['hidden','clip'].includes(style.overflowX)&&style.textOverflow==='ellipsis'&&['block','inline-block'].includes(style.display);
    const clear=boxes.every((other,place)=>place===at||other.left>=box.right-.5||other.right<=box.left+.5||other.top>=box.bottom-.5||other.bottom<=box.top+.5);
    return {lines:linesOf(chip),inside:within(wordsOf(chip).getBoundingClientRect(),box,!cuts),inCell:within(box,chip.closest('td')!.getBoundingClientRect()),clear,readable:box.width>=100};
   });
   return [form,{lines:linesOf(words),inside:within(words.getBoundingClientRect(),badge.getBoundingClientRect()),nameWraps:linesOf(name)>1,nameReadable:name.closest('th')!.getBoundingClientRect().width>=100,labels}];
  })),cards);
  const expected={lines:1,inside:true,nameWraps:true,nameReadable:true,labels:[...Array(3).fill({lines:1,inside:true,inCell:true,clear:true,readable:true}),{unnamedWide:true}]};
  for(const [path,body,table] of [['views','#company-views-body','#company-table'],['cards','#mine-body','#my-cards']] as const) for(const width of [1920,1440,390]) {
   await page.setViewportSize({width,height:1006});
   await page.goto(`${frame}/${path}`);
   await settled(inner.locator(body),`${path} at ${width} px`);
   await testInfo.attach(`${path}-${width}`,{body:await page.screenshot(),contentType:'image/png'});
   expect.soft(await drawn(table),`${path} at ${width} px`).toEqual(Object.fromEntries(Object.keys(dates).map(form=>[form,expected])));
   // Only the table's own scroller may scroll sideways, never the page.
   expect.soft(await inner.locator('html').evaluate(html=>html.scrollWidth-html.clientWidth),`${path} at ${width} px scrolls sideways`).toBe(0);
  }
 } finally { await context.close(); }
});
