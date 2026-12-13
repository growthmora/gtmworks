import { test, expect, freshSeed } from './fresh-seed';
import type { APIRequestContext, Browser, FrameLocator, Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { dbContainerOf } from './lane.mjs';
import { signIn } from './sign-in';
import { settled } from './settled';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';

// #1388: a board's Timeline and Dashboard views. Through gtmworks's gate, a board's Dashboard starts with its four tiles,
// which its Members and Admins change, remove and add to, and everyone who reads the board reads. In the browser, in
// English and in Arabic right to left: the views switcher (#1387) opens the Timeline, whose bars a Member drags to move a card's
// dates, grouped by list or member at another scale, with each group's cards that are not scheduled, and Add; and the
// Dashboard, whose tiles count the board's cards and are edited, deleted and added.
const people={ reviewer:'20000000-0000-0000-0000-000000000003', manager:'20000000-0000-0000-0000-000000000002', viewer:'20000000-0000-0000-0000-000000000004' };
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const catalogues=cataloguesOf('addons/plan-board/messages');
const query=(sql:string)=>execFileSync('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-qAtc',sql],{encoding:'utf8'}).trim();
const fill=(said:string,...values:Array<string|number>)=>said.replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)]??''));
/** The views switcher opened: Trello's Views button opens its popover, and a row is pressed. */
async function showView(inner:FrameLocator,t:Record<string,string>,view:string) {
 const button=inner.getByRole('button',{name:t.views,exact:true});
 await button.click();
 await inner.locator(`.views-menu .views-item[data-view="${view}"]`).click();
 await expect(button).toHaveAttribute('aria-expanded','false');
}
/** The views switcher opened, the view it shows marked as the current one, then closed. */
async function currentView(inner:FrameLocator,t:Record<string,string>,view:string) {
 await inner.getByRole('button',{name:t.views,exact:true}).click();
 await expect(inner.locator(`.views-menu .views-item[data-view="${view}"]`)).toHaveAttribute('aria-current','page');
 await inner.getByRole('button',{name:t.views,exact:true}).click();
}
type Tile={id:string,data:string,chart:string};
type Card={id:string,name:string,list:string,start:string|null,due:string|null};
type Entry={kind:string,card:string|null,person:{id:string}};

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string) {
 const context=await browser.newContext({viewport:{width:1400,height:900}});
 const page=await context.newPage();
 await signIn(page,email,frame);
 return {context,page,request:page.request};
}
/** One call of the Add-on's API through the gate, as its page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 const text=await answer.text();
 return {status:answer.status(),body:text&&answer.headers()['content-type']?.includes('json')?JSON.parse(text):text||null};
}
/** Noon of the day `days` from today, on this machine's calendar (the browser's too). */
const noon=(days:number)=>{ const at=new Date(); at.setHours(12,0,0,0); at.setDate(at.getDate()+days); return at.toISOString(); };
const movedDays=(from:string,to:string)=>Math.round((Date.parse(to)-Date.parse(from))/86400000);

test('through the gate, a board\'s Dashboard starts with four tiles that its Members change, remove and add to, and everyone who reads it reads (#1388)',async({browser,playwright})=>{
 const admin=await signedIn(browser,'reviewer@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 const visitor=await playwright.request.newContext({baseURL:new URL(admin.page.url()).origin});
 try {
  const board=(await call(admin.request,'POST','boards',{name:'Numbers',visibility:'company'})).body.id as string;
  const read=await call(admin.request,'GET',`boards/${board}/dashboard`);
  expect(read.status).toBe(200);
  const tiles=read.body.tiles as Tile[];
  expect(tiles.map(tile=>[tile.data,tile.chart])).toEqual([['list','bar'],['due','bar'],['member','bar'],['label','bar']]);
  // The Timeline and the Dashboard are views a person leaves the board in (#1387), kept for them alone.
  for(const view of ['timeline','dashboard']) expect(await call(admin.request,'PUT',`boards/${board}/view`,{view})).toEqual({status:200,body:{id:board,view}});
  expect(query(`select view from plan_board.board_views where board_id='${board}' and person_id='${people.reviewer}'`)).toBe('dashboard');

  // Changed, its chart or what it counts; a write that says anything else is refused and writes nothing.
  expect((await call(admin.request,'PATCH',`boards/${board}/dashboard/tiles/${tiles[1].id}`,{chart:'pie'})).body.tiles[1]).toEqual({...tiles[1],chart:'pie'});
  // A line graph is a chart a tile keeps and reads back (#2452); any chart past bar, pie and line is still refused.
  const lined=await call(admin.request,'PATCH',`boards/${board}/dashboard/tiles/${tiles[1].id}`,{chart:'line'});
  expect(lined.body.tiles[1]).toEqual({...tiles[1],chart:'line'});
  expect((await call(admin.request,'GET',`boards/${board}/dashboard`)).body.tiles[1]).toEqual({...tiles[1],chart:'line'});
  expect((await call(admin.request,'PATCH',`boards/${board}/dashboard/tiles/${tiles[1].id}`,{chart:'pie'})).body.tiles[1]).toEqual({...tiles[1],chart:'pie'});
  // The database refuses what the store does, beneath it: a tile with any other chart is not kept.
  expect(()=>query(`update plan_board.dashboards set tiles=jsonb_set(tiles,'{0,chart}','"area"') where board_id='${board}'`)).toThrow(/dashboards_tile_charts/);
  expect(()=>query(`update plan_board.dashboards set tiles=jsonb_set(tiles,'{0,chart}','["bar"]') where board_id='${board}'`)).toThrow(/dashboards_tile_charts/);
  for(const body of [{chart:'area'},{chart:'Line'},{data:'card'},{},{chart:'pie',filter:'mine'}]) {
   expect(await call(admin.request,'PATCH',`boards/${board}/dashboard/tiles/${tiles[1].id}`,body),JSON.stringify(body)).toEqual({status:400,body:{error:'tileInvalid'}});
  }
  expect(await call(admin.request,'POST',`boards/${board}/dashboard/tiles`,{data:'label'})).toEqual({status:400,body:{error:'tileInvalid'}});
  expect((await call(admin.request,'PATCH',`boards/${board}/dashboard/tiles/00000000-0000-4000-8000-0000000000ff`,{chart:'pie'})).status).toBe(404);
  // Removed, and added at the end.
  expect((await call(admin.request,'DELETE',`boards/${board}/dashboard/tiles/${tiles[3].id}`)).body.tiles.map((tile:Tile)=>tile.data)).toEqual(['list','due','member']);
  const added=await call(admin.request,'POST',`boards/${board}/dashboard/tiles`,{data:'label',chart:'pie'});
  expect(added.status).toBe(201);
  expect(added.body.tiles.map((tile:Tile)=>[tile.data,tile.chart])).toEqual([['list','bar'],['due','pie'],['member','bar'],['label','pie']]);
  // Kept for the board: everyone who reads it reads the same tiles. A Company Viewer changes none.
  expect((await call(viewer.request,'GET',`boards/${board}/dashboard`)).body).toEqual(added.body);
  expect((await call(viewer.request,'POST',`boards/${board}/dashboard/tiles`,{data:'list',chart:'bar'})).status).toBe(403);
  expect((await call(viewer.request,'DELETE',`boards/${board}/dashboard/tiles/${tiles[0].id}`)).status).toBe(403);
  // Twelve tiles at most.
  for(let count=4;count<12;count++) expect((await call(admin.request,'POST',`boards/${board}/dashboard/tiles`,{data:'list',chart:'bar'})).status).toBe(201);
  expect(await call(admin.request,'POST',`boards/${board}/dashboard/tiles`,{data:'list',chart:'bar'})).toEqual({status:400,body:{error:'tooManyTiles'}});

  // A private board's tiles are its members' alone; a public board's are read by a visitor, who changes none.
  const hidden=(await call(admin.request,'POST','boards',{name:'Hidden',visibility:'private'})).body.id as string;
  expect((await call(viewer.request,'GET',`boards/${hidden}/dashboard`)).status).toBe(404);
  expect((await visitor.get(`${addon}/api/boards/${hidden}/dashboard`)).status()).toBe(404);
  const open=(await call(admin.request,'POST','boards',{name:'Open',visibility:'public'})).body.id as string;
  const seen=await visitor.get(`${addon}/api/boards/${open}/dashboard`);
  expect(seen.status()).toBe(200);
  expect(((await seen.json()).tiles as Tile[]).map(tile=>tile.data)).toEqual(['list','due','member','label']);
  expect((await visitor.fetch(`${addon}/api/boards/${open}/dashboard/tiles`,{method:'POST',headers:{'content-type':'application/json',origin:new URL(admin.page.url()).origin},data:JSON.stringify({data:'list',chart:'bar'})})).status()).toBe(404);
  // A closed board's tiles are read, and changed no more.
  expect((await call(admin.request,'PATCH',`boards/${board}`,{closed:true})).status).toBe(200);
  expect((await call(admin.request,'GET',`boards/${board}/dashboard`)).status).toBe(200);
  expect((await call(admin.request,'POST',`boards/${board}/dashboard/tiles`,{data:'list',chart:'bar'})).status).toBe(409);
 } finally { await visitor.dispose(); for(const one of [admin,viewer]) await one.context.close(); }
});

/**
 * Drags a part of a card's bar on the Timeline by whole days, the way the page reads, and lets go. The board's read, or a
 * write's answer, draws the Timeline anew: its box is read once the board settled and the bar is drawn (#3223).
 */
async function dragBar(page:Page,inner:FrameLocator,name:string,part:'bar'|'due',days:number,rtl:boolean) {
 const bar=inner.locator('.timeline-bar',{hasText:name});
 const handle=part==='bar'?bar.locator('.timeline-bar-name'):bar.locator('.timeline-end.due');
 await settled(inner.locator('#canvas'),'the board');
 await expect(handle).toBeVisible();
 const box=await handle.boundingBox();
 if(!box) throw new Error(`The ${part==='bar'?'name':'due end'} of ${name}'s bar on the Timeline has no box to drag`);
 const x=box.x+box.width/2, y=box.y+box.height/2, by=(rtl?-1:1)*days*24;
 await page.mouse.move(x,y);
 await page.mouse.down();
 await page.mouse.move(x+by/2,y,{steps:4});
 await page.mouse.move(x+by,y,{steps:4});
 await page.mouse.up();
}

/** A board with two lists and three cards, the admin's and the Member's pages, in a language. */
async function boardIn(browser:Browser,language:'en'|'ar') {
 query(`update public.people set language='${language}' where id in ('${people.reviewer}','${people.manager}')`);
 const admin=await signedIn(browser,'reviewer@example.com');
 const member=await signedIn(browser,'manager@example.com');
 const board=(await call(admin.request,'POST','boards',{name:`Plan ${language}`,visibility:'private'})).body.id as string;
 expect((await call(admin.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
 const ideas=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
 const writing=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Writing'})).body.id as string;
 const reel=(await call(admin.request,'POST',`lists/${ideas}/cards`,{name:'Reel'})).body.id as string;
 const story=(await call(admin.request,'POST',`lists/${ideas}/cards`,{name:'Story'})).body.id as string;
 const draft=(await call(admin.request,'POST',`lists/${writing}/cards`,{name:'Draft'})).body.id as string;
 const dates=(card:string,start:string|null,due:string)=>call(admin.request,'PATCH',`cards/${card}`,{dates:{start,due,repeat:null,reminder:null,zone:'UTC'}});
 expect((await dates(reel,noon(-1),noon(2))).status).toBe(200);
 expect((await dates(story,null,noon(-3))).status).toBe(200);
 const launch=(await call(admin.request,'POST',`boards/${board}/labels`,{name:'Launch',colour:'green'})).body.id as string;
 expect((await call(admin.request,'POST',`cards/${reel}/labels`,{label:launch})).status).toBe(200);
 expect((await call(admin.request,'POST',`cards/${reel}/members`,{person:people.manager})).status).toBe(200);
 const cardOf=async(id:string)=>((await call(admin.request,'GET',`boards/${board}`)).body.lists as {cards:Card[]}[]).flatMap(list=>list.cards).find(card=>card.id===id);
 return {admin,member,board,ideas,writing,reel,story,draft,launch,cardOf};
}

for(const [language,t] of [['en',catalogues.en],['ar',catalogues.ar]] as const) for(const theme of ['light','dark'] as const) {
 const rtl=language==='ar';
 test(`a Member makes a tile a line graph, which draws each part's count at its place along one line, in ${language==='en'?'English':'Arabic'}, ${theme} (#2452)`,async({browser})=>{
  query(`update public.people set theme='${theme}' where id in ('${people.reviewer}','${people.manager}')`);
  const {admin,member,board}=await boardIn(browser,language);
  try {
   await admin.page.goto(`${frame}/b/${board}`);
   const inner=admin.page.frameLocator('iframe');
   await expect(inner.locator('html')).toHaveAttribute('data-theme',theme);
   await showView(inner,t,'dashboard');
   const tile=(title:string)=>inner.getByRole('article',{name:title,exact:true});
   // The wizard's Type step offers Bar graph, Pie chart and Line graph, in that order, the bar graph chosen.
   await tile(t.tileTitle_list).getByRole('button',{name:fill(t.tileActions,t.tileTitle_list)}).click();
   await inner.getByRole('menuitem',{name:t.tileEdit}).click();
   const wizard=inner.getByRole('form',{name:t.tileEditTile});
   await expect(wizard.locator('.tile-chart-choice')).toHaveText([t.tileChart_bar,t.tileChart_pie,t.tileChart_line]);
   await expect(wizard.getByLabel(t.tileChart_bar)).toBeChecked();
   await wizard.getByLabel(t.tileChart_line).check();
   await wizard.getByRole('button',{name:t.tileNext}).click();
   await expect(wizard.getByRole('button',{name:t.tileEdit_line})).toBeVisible();
   // The change is sent, and the Dashboard is busy from its send until its answer is drawn, which draws every tile anew:
   // a point measured before then may be drawn over as it is read (#3088). The write holds it (#3068, #3082).
   let answer!:()=>void;
   const answered=new Promise<void>(go=>{ answer=go; });
   const change=`**/boards/${board}/dashboard/tiles/*`;
   await admin.page.route(change,async route=>{ await answered; await route.continue(); });
   const dashboard=inner.locator('.dashboard');
   try {
    await wizard.getByRole('button',{name:t.tileEdit_line}).click();
    await expect(dashboard).toHaveAttribute('aria-busy','true');
   } finally { answer(); }
   await settled(dashboard,'the Dashboard');
   await admin.page.unroute(change);
   // The list tile is a line graph: a point per list at its count (Ideas 2, Writing 1), one line through them.
   const list=tile(t.tileTitle_list);
   await expect(list).toHaveAttribute('data-chart','line');
   await expect(list.locator('svg.chart polyline.line')).toHaveCount(1);
   await expect(list.locator('svg.chart .bar')).toHaveCount(0);
   const points=list.locator('svg.chart circle.point');
   await expect(points).toHaveCount(2);
   await expect(points.first()).toHaveAttribute('aria-label',fill(t.tilePart,'Ideas',fill(t.tileCards,2)));
   // Ideas holds more cards than Writing, so its point is higher; and it stands at the side the reading starts from.
   const [first,last]=[(await points.first().boundingBox())!,(await points.last().boundingBox())!];
   expect(first.y).toBeLessThan(last.y);
   expect(rtl?first.x>last.x:first.x<last.x).toBe(true);
   // The line passes through both points: its ends are the points' centres.
   const ends=await list.locator('polyline.line').evaluate(line=>(line.getAttribute('points')??'').split(' ').map(pair=>pair.split(',').map(Number)));
   const centres=await points.evaluateAll(dots=>dots.map(dot=>[Number(dot.getAttribute('cx')),Number(dot.getAttribute('cy'))]));
   expect(ends).toEqual(centres);
   // The counts are said to a screen reader as the bar graph's are.
   await expect(list.locator('tr .tile-count')).toHaveText(['2','1']);
   // The other tiles keep their charts, and the board's tile is kept as a line graph.
   await expect(tile(t.tileTitle_due).locator('svg.chart .bar')).toHaveCount(5);
   await expect.poll(async()=>((await call(admin.request,'GET',`boards/${board}/dashboard`)).body.tiles as Tile[]).map(one=>one.chart)).toEqual(['line','bar','bar','bar']);
   await admin.page.screenshot({path:test.info().outputPath(`dashboard-line-${language}-${theme}.png`)});
   // A line graph is also added as a new tile, by Add tile, its Type step and the data it counts.
   await inner.getByRole('button',{name:t.tileAdd,exact:true}).click();
   const add=inner.getByRole('form',{name:t.tileAdd});
   await add.getByLabel(t.tileChart_line).check();
   await add.getByRole('button',{name:t.tileNext}).click();
   await add.getByLabel(t.tileData).selectOption('label');
   await add.getByRole('button',{name:t.tileAdd_line}).click();
   await settled(dashboard,'the Dashboard');
   await expect(inner.locator('.tile[data-chart="line"]')).toHaveCount(2);
   await expect(inner.locator('.tile[data-chart="line"]').last().locator('circle.point')).toHaveCount(7);
  } finally { query(`update public.people set theme='light' where id in ('${people.reviewer}','${people.manager}')`); for(const one of [admin,member]) await one.context.close(); }
 });
}

for(const [language,t] of [['en',catalogues.en],['ar',catalogues.ar]] as const) {
 const rtl=language==='ar';
 test(`a Member reads the board on its Timeline, drags a bar to move its dates, groups it otherwise and adds a card, in ${language==='en'?'English':'Arabic'} (#1388)`,async({browser})=>{
  const {admin,member,board,ideas,writing,reel,cardOf}=await boardIn(browser,language);
  try {
   const before=(await cardOf(reel))!;

   // The views switcher (#1387) offers the Timeline and the Dashboard after the Board, Table and Calendar views.
   await admin.page.goto(`${frame}/b/${board}`);
   const inner=admin.page.frameLocator('iframe');
   await expect(inner.locator('html')).toHaveAttribute('dir',rtl?'rtl':'ltr');
   await showView(inner,t,'timeline');

   // The Timeline, by week and grouped by list: a bar per scheduled card, and the cards not scheduled behind a count.
   const timeline=inner.locator('.timeline');
   await expect(timeline).toBeVisible();
   await currentView(inner,t,'timeline');
   await expect(inner.getByRole('button',{name:t.views,exact:true})).toBeFocused();
   await expect(timeline.locator('.view-bar')).toBeVisible();
   await expect(inner.locator('.timeline-group h2')).toHaveText(['Ideas','Writing']);
   await expect(inner.locator('[data-group] .timeline-bar')).toHaveCount(2);
   const ideasGroup=inner.locator(`[data-group="${ideas}"]`), writingGroup=inner.locator(`[data-group="${writing}"]`);
   await expect(ideasGroup.locator('.timeline-unscheduled')).toHaveCount(0);
   await writingGroup.getByRole('button',{name:fill(t.timelineNotScheduled,1)}).click();
   await writingGroup.getByRole('button',{name:'Draft',exact:true}).click();
   await expect(inner.locator('.card-window')).toBeVisible();
   await admin.page.keyboard.press('Escape');
   await expect(inner.locator('.card-window')).toBeHidden();
   await expect(timeline).toBeVisible();
   await expect(inner.getByRole('button',{name:fill(t.timelinePrevious_week)})).toBeVisible();

   // The Member watches the same Timeline, chosen on their own page.
   await member.page.goto(`${frame}/b/${board}`);
   const theirs=member.page.frameLocator('iframe');
   await showView(theirs,t,'timeline');
   const theirReel=theirs.locator('.timeline-bar',{hasText:'Reel'});
   await expect(theirReel).toBeVisible();
   const theirStart=await theirReel.evaluate(bar=>(bar as HTMLElement).style.insetInlineStart);

   // Dragging the bar moves both its dates by two days at their time of day; dragging its end moves the due date alone.
   await dragBar(admin.page,inner,'Reel','bar',2,rtl);
   await expect.poll(async()=>{ const card=(await cardOf(reel))!; return [movedDays(before.start!,card.start!),movedDays(before.due!,card.due!)]; }).toEqual([2,2]);
   await expect(inner.locator('.card-window')).toBeHidden();
   await expect.poll(()=>theirReel.evaluate(bar=>(bar as HTMLElement).style.insetInlineStart)).not.toBe(theirStart);
   await dragBar(admin.page,inner,'Reel','due',1,rtl);
   await expect.poll(async()=>{ const card=(await cardOf(reel))!; return [movedDays(before.start!,card.start!),movedDays(before.due!,card.due!)]; }).toEqual([2,3]);
   const entries=((await call(admin.request,'GET',`boards/${board}/activity`)).body as Entry[]).filter(entry=>entry.card===reel&&['card.start_changed','card.due_changed'].includes(entry.kind));
   // Newest first: the end's due date, then the bar's two dates (its start written first), after the two the card was given.
   expect(entries.map(entry=>[entry.kind,entry.person.id])).toEqual([['card.due_changed',people.reviewer],['card.due_changed',people.reviewer],['card.start_changed',people.reviewer],
    ['card.due_changed',people.reviewer],['card.start_changed',people.reviewer]]);

   // A press on a bar's name, with no drag, opens its card.
   await inner.locator('.timeline-bar',{hasText:'Reel'}).locator('.timeline-bar-name').click();
   await expect(inner.locator('.card-window')).toBeVisible();
   await admin.page.keyboard.press('Escape');
   await expect(inner.locator('.card-window')).toBeHidden();

   // Next week steps the window on, and Today brings it back.
   const span=inner.locator('.timeline-span'), shown=await span.innerText();
   await inner.getByRole('button',{name:t.timelineNext_week}).click();
   await expect(span).not.toHaveText(shown);
   await inner.getByRole('button',{name:t.timelineToday}).click();
   await expect(span).toHaveText(shown);

   // Another scale and grouping: by month, the board's members with No members.
   await inner.getByLabel(t.timelineScale).selectOption('month');
   await expect(inner.getByRole('button',{name:t.timelineNext_month})).toBeVisible();
   await inner.getByLabel(t.timelineGroupBy).selectOption('member');
   await expect(inner.locator(`[data-group="${people.manager}"] .timeline-bar`)).toHaveText(['Reel']);
   await expect(inner.locator('[data-group="null"] h2')).toHaveText(t.timelineNoMember);
   await expect(inner.locator('[data-group="null"]').getByRole('button',{name:fill(t.timelineNotScheduled,1)})).toBeVisible();
   await inner.getByLabel(t.timelineGroupBy).selectOption('list');
   await inner.getByLabel(t.timelineScale).selectOption('week');

   // Add: a card in a list with its dates, from today to a week on.
   await inner.getByRole('button',{name:t.timelineAdd,exact:true}).click();
   const adding=inner.getByRole('form',{name:t.timelineAddCard});
   await expect(adding.getByLabel(t.cardName)).toBeFocused();
   await adding.getByLabel(t.cardName).fill('Launch post');
   await adding.getByLabel(t.list,{exact:true}).selectOption(writing);
   await adding.getByRole('button',{name:t.addCardButton}).click();
   await expect(writingGroup.locator('.timeline-bar',{hasText:'Launch post'})).toBeVisible();
   await expect.poll(async()=>{
    const card=((await call(admin.request,'GET',`boards/${board}`)).body.lists as {id:string,cards:Card[]}[]).find(list=>list.id===writing)?.cards.find(one=>one.name==='Launch post');
    return card&&[card.start,card.due];
   }).toEqual([(()=>{ const at=new Date(); at.setHours(0,0,0,0); return at.toISOString(); })(),noon(7)]);
   // The board opens again in the Timeline, the view they left it in.
   await admin.page.reload();
   await expect(inner.locator('.timeline')).toBeVisible();
   await currentView(inner,t,'timeline');

  } finally { for(const one of [admin,member]) await one.context.close(); }
 });

 test(`a Member reads the board's Dashboard, whose tiles count its cards, and edits, deletes and adds tiles, in ${language==='en'?'English':'Arabic'} (#1388)`,async({browser})=>{
  const {admin,member,board,ideas}=await boardIn(browser,language);
  try {
   await admin.page.goto(`${frame}/b/${board}`);
   const inner=admin.page.frameLocator('iframe');
   await expect(inner.locator('html')).toHaveAttribute('dir',rtl?'rtl':'ltr');
   const theirs=member.page.frameLocator('iframe');
   // The Dashboard, chosen in the switcher: its four tiles count the board's cards.
   await showView(inner,t,'dashboard');
   await currentView(inner,t,'dashboard');
   const tile=(title:string)=>inner.getByRole('article',{name:title,exact:true});
   await expect(inner.locator('.tile h2')).toHaveText([t.tileTitle_list,t.tileTitle_due,t.tileTitle_member,t.tileTitle_label]);
   const rows=async(title:string)=>(await tile(title).locator('tr').allInnerTexts()).map(row=>row.split(/\s+/).filter(Boolean).join(' '));
   await expect.poll(()=>rows(t.tileTitle_list)).toEqual(['Ideas 2','Writing 1']);
   const managerName=query(`select name from public.people where id='${people.manager}'`);
   // Each of the board's members, its Admin with none, then Unassigned.
   const reviewerName=query(`select name from public.people where id='${people.reviewer}'`);
   await expect(tile(t.tileTitle_member).locator('tr')).toHaveCount(3);
   await expect(tile(t.tileTitle_member).locator('tr',{hasText:managerName}).locator('.tile-count')).toHaveText('1');
   await expect(tile(t.tileTitle_member).locator('tr',{hasText:reviewerName}).locator('.tile-count')).toHaveText('0');
   await expect(tile(t.tileTitle_member).locator('tr').last()).toContainText(t.tileUnassigned);
   await expect(tile(t.tileTitle_member).locator('tr').last().locator('.tile-count')).toHaveText('2');
   // Each of the board's labels, the six a new board has among them: Launch on one card, the rest on none.
   await expect(tile(t.tileTitle_label).locator('tr',{hasText:'Launch'}).locator('.tile-count')).toHaveText('1');
   await expect(tile(t.tileTitle_label).locator('tr:not(:has-text("Launch")) .tile-count')).toHaveText(Array(6).fill('0'));
   // Complete, Due soon, Due later, Overdue, No due date: Story is overdue, Reel due later, Draft has none.
   await expect(tile(t.tileTitle_due).locator('tr th')).toHaveText([t.tileDueComplete,t.tileDueSoon,t.tileDueLater,t.tileDueOverdue,t.tileDueNone]);
   await expect(tile(t.tileTitle_due).locator('tr .tile-count')).toHaveText(['0','0','1','1','1']);

   // Edit: the due date tile as a pie chart, by its type, then its data.
   await tile(t.tileTitle_due).getByRole('button',{name:fill(t.tileActions,t.tileTitle_due)}).click();
   await inner.getByRole('menuitem',{name:t.tileEdit}).click();
   const wizard=inner.getByRole('form',{name:t.tileEditTile});
   await wizard.getByLabel(t.tileChart_pie).check();
   await wizard.getByRole('button',{name:t.tileNext}).click();
   await expect(wizard.getByLabel(t.tileData)).toHaveValue('due');
   await wizard.getByRole('button',{name:t.tileEdit_pie}).click();
   await expect(tile(t.tileTitle_due).locator('svg.tile-pie')).toBeVisible();
   await expect(tile(t.tileTitle_due).locator('.tile-legend li')).toHaveCount(5);
   // Delete the label tile, and add it again as a bar graph.
   await tile(t.tileTitle_label).getByRole('button',{name:fill(t.tileActions,t.tileTitle_label)}).click();
   await inner.getByRole('menuitem',{name:t.tileDelete}).click();
   await expect(inner.locator('.tile h2')).toHaveText([t.tileTitle_list,t.tileTitle_due,t.tileTitle_member]);
   await inner.getByRole('button',{name:t.tileAdd,exact:true}).click();
   const add=inner.getByRole('form',{name:t.tileAdd});
   await expect(add.getByLabel(t.tileChart_bar)).toBeChecked();
   await add.getByRole('button',{name:t.tileNext}).click();
   await add.getByLabel(t.tileData).selectOption('label');
   await add.getByRole('button',{name:t.tileAdd_bar}).click();
   await expect(inner.locator('.tile h2')).toHaveText([t.tileTitle_list,t.tileTitle_due,t.tileTitle_member,t.tileTitle_label]);
   await expect.poll(async()=>((await call(admin.request,'GET',`boards/${board}/dashboard`)).body.tiles as Tile[]).map(one=>`${one.data}:${one.chart}`))
    .toEqual(['list:bar','due:pie','member:bar','label:bar']);
   // The tiles are the board's: the Member's Dashboard has them, and its counts follow the board as it changes.
   await member.page.goto(`${frame}/b/${board}`);
   await showView(theirs,t,'dashboard');
   await expect(theirs.locator('.tile h2')).toHaveText([t.tileTitle_list,t.tileTitle_due,t.tileTitle_member,t.tileTitle_label]);
   await expect(theirs.getByRole('article',{name:t.tileTitle_due,exact:true}).locator('svg.tile-pie')).toBeVisible();
   expect((await call(admin.request,'POST',`lists/${ideas}/cards`,{name:'Teaser'})).status).toBe(201);
   await expect(theirs.getByRole('article',{name:t.tileTitle_list,exact:true}).locator('tr .tile-count')).toHaveText(['3','1']);
   // Read right to left in Arabic: the chart's first bar stands at the side the reading starts from, the other way from English.
   const bars=theirs.getByRole('article',{name:t.tileTitle_list,exact:true}).locator('svg.chart .bar');
   const [firstBar,lastBar]=[(await bars.first().boundingBox())!,(await bars.last().boundingBox())!];
   expect(rtl?firstBar.x>lastBar.x:firstBar.x<lastBar.x).toBe(true);
  } finally { for(const one of [admin,member]) await one.context.close(); }
 });
}
