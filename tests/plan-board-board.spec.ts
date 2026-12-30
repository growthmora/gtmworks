import { test, expect, freshSeed, laneRowsAsync, laneRunAsync as query } from './fresh-seed';
import type { APIRequestContext, Browser, FrameLocator, Locator, Page } from '@playwright/test';
import { signIn } from './sign-in';
import { motionEnded } from './settled';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';

const catalogues=cataloguesOf('addons/plan-board/messages');

// #1368 (spec #1365, stories 12, 25, 26, 30, 31): the Plan board's boards, lists and Plan cards, each change an entry of
// the board's activity. First at the Add-on's own HTTP interface, reached through gtmworks's gate as a signed-in person
// (every write, as a Member who may make it, a Viewer who may not and a Member of another Company), then as a person
// sees it in the browser, in English.
const reviewer='20000000-0000-0000-0000-000000000003', manager='20000000-0000-0000-0000-000000000002';
const frame='/c/pq-learning/plan', addon='/c/pq-learning/plan/addon';
const en=catalogues.en;
const fill=(said:string,...values:string[])=>said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');
const company='10000000-0000-0000-0000-000000000001';
/** The files of a Company in the storage bucket (#1375, #1719). */
const stored=async (of=company)=>(await laneRowsAsync(`select name from storage.objects where bucket_id='plan-board' and name like '${of}/%' order by name`)).map(row=>String(row.name).split('/')[1]);

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string,path=frame,viewport={width:1280,height:800}) {
 const context=await browser.newContext({viewport});
 const page=await context.newPage();
 await signIn(page,email,path);
 return {context,page};
}
/** One call of the Add-on's API through the gate, as its page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown,prefix=addon) {
 const answer=await request.fetch(`${prefix}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 const text=await answer.text();
 return {status:answer.status(),body:text?JSON.parse(text):null};
}
type Entry={id:number,kind:string,at:string,list:string|null,card:string|null,before:unknown,after:unknown,person:{id:string,name:string}};
const activity=async(request:APIRequestContext,board:string)=>(await call(request,'GET',`boards/${board}/activity`)).body as Entry[];

test('through the gate, every write of a board, a list and a Plan card is made and is an activity entry with its author, time and before and after',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const started=Date.now();
  const made=await call(request,'POST','boards',{name:'  Content plan  '});
  expect(made.status).toBe(201);
  expect(made.body.name).toBe('Content plan');
  const board=made.body.id;
  expect((await call(request,'GET','boards')).body.map((one:{name:string})=>one.name)).toEqual(['Content plan']);
  // Lists: each added at the end.
  const ideas=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body;
  const doing=(await call(request,'POST',`boards/${board}/lists`,{name:'In progress'})).body;
  const done=(await call(request,'POST',`boards/${board}/lists`,{name:'Done'})).body;
  // Where they stand, as the REA reading records it (data-model.md): the first at 2^47, each next one 16384 on.
  expect([ideas.position,doing.position,done.position]).toEqual([2**47,2**47+16384,2**47+2*16384]);
  // Renamed, moved first, archived and restored.
  expect((await call(request,'PATCH',`lists/${doing.id}`,{name:'Doing'})).body.name).toBe('Doing');
  expect((await call(request,'PATCH',`lists/${done.id}`,{position:ideas.position/2})).status).toBe(200);
  expect((await call(request,'PATCH',`lists/${ideas.id}`,{archived:true})).body.archivedAt).not.toBeNull();
  let read=(await call(request,'GET',`boards/${board}`)).body;
  expect(read.lists.map((list:{name:string})=>list.name)).toEqual(['Done','Doing']);
  expect(read.archivedLists.map((list:{name:string})=>list.name)).toEqual(['Ideas']);
  expect((await call(request,'PATCH',`lists/${ideas.id}`,{archived:false})).body.archivedAt).toBeNull();
  // Plan cards: at the end, at the top, and at a position between two others.
  const one=(await call(request,'POST',`lists/${ideas.id}/cards`,{name:'One'})).body;
  const two=(await call(request,'POST',`lists/${ideas.id}/cards`,{name:'Two',at:'end'})).body;
  const zero=(await call(request,'POST',`lists/${ideas.id}/cards`,{name:'Zero',at:'top'})).body;
  const half=(await call(request,'POST',`lists/${ideas.id}/cards`,{name:'Half',position:(zero.position+one.position)/2})).body;
  expect(half.position).toBe((zero.position+one.position)/2);
  // A move within the list, between two others, and one to another list.
  expect((await call(request,'PATCH',`cards/${two.id}`,{position:(zero.position+half.position)/2})).status).toBe(200);
  expect((await call(request,'PATCH',`cards/${one.id}`,{list:doing.id,position:65536})).body.list).toBe(doing.id);
  read=(await call(request,'GET',`boards/${board}`)).body;
  expect(read.lists.map((list:{name:string,cards:{name:string}[]})=>[list.name,list.cards.map(card=>card.name)]))
   .toEqual([['Done',[]],['Ideas',['Zero','Two','Half']],['Doing',['One']]]);
  // Two was moved between Zero and Half, which was added between Zero and One.
  // A change to what it already is writes nothing.
  expect((await call(request,'PATCH',`lists/${doing.id}`,{name:'Doing'})).status).toBe(200);
  // Every change, newest first, by the Contributor, now, with its values before and after.
  const entries=await activity(request,board);
  expect(entries.map(entry=>[entry.kind,entry.before,entry.after])).toEqual([
   ['card.moved',{list:ideas.id,position:one.position,previous:half.id,next:null},{list:doing.id,position:65536}],
   ['card.moved',{list:ideas.id,position:two.position,previous:one.id,next:null},{list:ideas.id,position:(zero.position+half.position)/2}],
   ['card.created',null,{name:'Half',list:ideas.id,position:half.position}],
   ['card.created',null,{name:'Zero',list:ideas.id,position:zero.position}],
   ['card.created',null,{name:'Two',list:ideas.id,position:two.position}],
   ['card.created',null,{name:'One',list:ideas.id,position:one.position}],
   ['list.restored',{archived:true},{archived:false}],
   ['list.archived',{archived:false},{archived:true}],
   ['list.moved',{position:done.position},{position:ideas.position/2}],
   ['list.renamed',{name:'In progress'},{name:'Doing'}],
   ['list.created',null,{name:'Done',position:done.position}],
   ['list.created',null,{name:'In progress',position:doing.position}],
   ['list.created',null,{name:'Ideas',position:ideas.position}],
   ['board.created',null,{name:'Content plan',visibility:'company'}],
  ]);
  for(const entry of entries) {
   expect(entry.person).toEqual({id:reviewer,name:'Rita',photo:false});
   expect(Date.parse(entry.at)).toBeGreaterThanOrEqual(started-2000);
   expect(Date.parse(entry.at)).toBeLessThanOrEqual(Date.now()+2000);
  }
  expect(entries.filter(entry=>entry.kind.startsWith('card.')).every(entry=>entry.card)).toBe(true);
  expect(entries.filter(entry=>entry.kind.startsWith('list.')).every(entry=>entry.list)).toBe(true);
  // The record is the Add-on's own, in its schema of gtmworks's database.
  expect((await laneRowsAsync(`select count(*)::int as n from plan_board.activity where board_id='${board}'`))).toEqual([{n:14}]);
 } finally { await context.close(); }
});

test('the board is drawn at the layout\'s sizes, and a press on a card front\'s badge row opens it (#2351, #3702)',async({browser})=>{
 // The Add-on's own page keeps Trello's 48 px top bar (#2351); the board under it is the layout's (#3702,
 // design-reference-layout): a 44 px board header, the first list at x 12 and y 104, 264 px wide, and a 246 px card
 // front (the list less its hairline and 8 px each side). Measured on the Add-on's own page.
 const {context,page}=await signedIn(browser,'reviewer@example.com',frame,{width:1440,height:741});
 const request=page.request;
 try {
  const made=(await call(request,'POST','boards',{name:'Trello sizes'})).body as {id:string};
  const list=(await call(request,'POST',`boards/${made.id}/lists`,{name:'Ideas'})).body as {id:string};
  const card=(await call(request,'POST',`lists/${list.id}/cards`,{name:'A card'})).body as {id:string};
  const steps=(await call(request,'POST',`cards/${card.id}/checklists`,{name:'Steps'})).body.made.id as string;
  await call(request,'POST',`checklists/${steps}/items`,{name:'Draft'});
  await page.goto(`${addon}/b/${made.id}`);
  const inner=page;
  await expect(inner.locator('.card',{hasText:'A card'})).toBeVisible();
  const box=async(selector:string)=>(await inner.locator(selector).first().boundingBox())!;
  const topbar=await box('.top-bar'), header=await box('.board-head'), at=await box('.list:not(.collapsed)'), front=await box('.card');
  expect(Math.abs(topbar.height-48),'the top bar is 48 high').toBeLessThanOrEqual(2);
  expect(Math.abs(header.height-44),'the board header is 44 high').toBeLessThanOrEqual(2);
  expect(Math.abs(at.x-12),'the first list is at x 12').toBeLessThanOrEqual(2);
  expect(Math.abs(at.y-104),'the first list is at y 104').toBeLessThanOrEqual(2);
  expect(Math.abs(at.width-264),'the first list is 264 wide').toBeLessThanOrEqual(2);
  expect(Math.abs(front.width-246),'a card front is 246 wide').toBeLessThanOrEqual(2);
  // The board menu (#2354, the new look #3704): 354 wide, standing under the ⋯ that opened it and the head row, its end at the
  // button's end (design-reference-layout's board menu, align end), its 40 px head, its 28 px back arrow 4 in from its
  // side, and the 304 px Print and export panel.
  await inner.locator('#board-menu-button').click();
  const menu=await box('#board-menu'), opener=await box('#board-menu-button');
  expect(Math.abs(menu.width-354),'the board menu is 354 wide').toBeLessThanOrEqual(2);
  expect(Math.abs(menu.y-Math.max(opener.y+opener.height+4,header.y+header.height)),'the board menu stands under its ⋯ and the head row').toBeLessThanOrEqual(2);
  expect(Math.abs(menu.x+menu.width-(opener.x+opener.width)),'the board menu ends at its ⋯\'s end').toBeLessThanOrEqual(2);
  expect(Math.abs((await box('#board-menu .panel-head')).height-40),'the menu head is 40 high').toBeLessThanOrEqual(2);
  await inner.locator('#menu-about').click();
  // The About panel is drawn again when its people arrive, which can detach the button a box was just asked of: ask again.
  let back=null as Awaited<ReturnType<typeof box>>|null;
  await expect.poll(async()=>(back=await inner.locator('#board-menu-back').boundingBox())!==null,{message:'the back arrow is drawn'}).toBe(true);
  back=back!;
  expect(Math.abs(back.width-28),'the back arrow is 28 wide').toBeLessThanOrEqual(2);
  expect(Math.abs(back.x-(menu.x+4)),'the back arrow is 4 in from the menu').toBeLessThanOrEqual(2);
  await inner.locator('#board-menu-back').click();
  await inner.locator('#menu-export').click();
  expect(Math.abs((await box('#board-menu')).width-304),'Print and export is 304 wide').toBeLessThanOrEqual(2);
  await inner.locator('#board-menu .close').click();
  // A press on the badge row, not only the title, opens the card.
  await inner.locator('.card',{hasText:'A card'}).locator('.badges').click();
  await expect(inner.locator('.card-window')).toBeVisible();
  await expect(inner.locator('.card-window')).toHaveAttribute('data-open-card',card.id);
 } finally { await context.close(); }
});


test('the open card is the layout\'s side peek, 600 wide at the window\'s end under the board\'s head, and Open full gives its comments a 360 px column (#2355, #3703)',async({browser})=>{
 // design-reference-layout's .peek (#3703, which replaced the drawing #2355 measured): the card is a 600 px column at the
 // window's end, from under the board's head to the window's foot, its comments under the card; Open full fills the
 // window, its main column at most 760 wide beside a 360 px comments column. Measured on the Add-on's own page.
 const {context,page}=await signedIn(browser,'reviewer@example.com',frame,{width:1440,height:741});
 const request=page.request;
 try {
  const made=(await call(request,'POST','boards',{name:'Peek card'})).body as {id:string};
  const list=(await call(request,'POST',`boards/${made.id}/lists`,{name:'Ideas'})).body as {id:string};
  const card=(await call(request,'POST',`lists/${list.id}/cards`,{name:'A card'})).body as {id:string};
  // A description long enough that the card scrolls past its title.
  await call(request,'PATCH',`cards/${card.id}`,{description:Array.from({length:60},(_,n)=>`Line ${n+1}.`).join('\n\n')});
  await page.goto(`${addon}/c/${card.id}`);
  const open=page.getByRole('dialog',{name:'A card'});
  await expect(open).toBeVisible();
  // Measured once the peek has slid in.
  await motionEnded(open,'the card window');
  const box=async(selector:string)=>(await page.locator(selector).first().boundingBox())!;
  const head=await box('.board-head'), peek=(await open.boundingBox())!, main=await box('.card-main'), side=await box('.card-side');
  expect(Math.abs(peek.width-600),'the peek is 600 wide').toBeLessThanOrEqual(2);
  expect(Math.abs(peek.x+peek.width-1440),'at the window\'s end').toBeLessThanOrEqual(2);
  expect(Math.abs(peek.y-(head.y+head.height)),'under the board\'s head').toBeLessThanOrEqual(2);
  expect(Math.abs(peek.y+peek.height-741),'down to the window\'s foot').toBeLessThanOrEqual(2);
  // One column: the comments under the card.
  expect(side.y).toBeGreaterThan(main.y);
  expect(Math.abs(side.x-main.x)).toBeLessThanOrEqual(2);
  // #5456: the comments are on, under the card's text and out of sight: the first press on Comments brings them into
  // sight and leaves them on, a press while they are in sight puts them away, and one more has them back in sight.
  const comments=page.locator('[data-focus="nav-comments"]'), heading=page.locator('#card-activity');
  await expect(heading).not.toBeInViewport();
  await comments.click();
  await expect(heading).toBeInViewport();
  await expect(page.getByRole('button',{name:en.writeComment})).toBeInViewport();
  await expect(comments).toHaveAttribute('aria-pressed','true');
  await expect(comments).toBeFocused();
  // Once the scroll has come to rest, the comments of a card with none yet are all in sight.
  await expect.poll(async()=>{ const comments=await box('.card-side'), body=await box('.card-body'); return comments.y+comments.height-(body.y+body.height); }).toBeLessThanOrEqual(2);
  await comments.click();
  await expect(page.locator('.card-side')).toHaveCount(0);
  await expect(comments).toHaveAttribute('aria-pressed','false');
  await page.locator('.card-body').evaluate(body => { body.scrollTop = 0; });
  await comments.click();
  await expect(comments).toHaveAttribute('aria-pressed','true');
  await expect(heading).toBeInViewport();
  // The compact band follows the title once the card scrolls past it (#2355).
  await page.locator('.card-body').evaluate(body => { body.scrollTop = 520; });
  await expect(page.locator('.card-sticky')).toHaveClass(/is-on/);
  await page.locator('.card-body').evaluate(body => { body.scrollTop = 0; });
  // Open full: the window's width, the comments a 360 px column beside a main column.
  await open.getByRole('button',{name:'Open full'}).click();
  const full=(await open.boundingBox())!, fullMain=await box('.card-main'), fullSide=await box('.card-side');
  expect(Math.abs(full.width-1440),'open full is the window\'s width').toBeLessThanOrEqual(2);
  expect(Math.abs(fullSide.width-360),'its comments are 360 wide').toBeLessThanOrEqual(2);
  expect(fullSide.x).toBeGreaterThan(fullMain.x);
  // The Comments toggle puts the column away and the main column takes its room; pressed again, it is back (#2355).
  await page.locator('[data-focus="nav-comments"]').click();
  await expect(page.locator('.card-side')).toHaveCount(0);
  expect((await box('.card-main')).width).toBeGreaterThan(fullMain.width+300);
  await page.locator('[data-focus="nav-comments"]').click();
  await expect(page.locator('.card-side')).toBeVisible();
  // At 800 the comments keep their 360 and the main column the rest (#2355).
  await page.setViewportSize({ width: 800, height: 741 });
  expect(Math.abs((await box('.card-side')).width-360)).toBeLessThanOrEqual(2);
  expect((await box('.card-main')).width).toBeGreaterThan(300);
  // Back to the side peek, which at 800 is still 600 wide at the window's end.
  await open.getByRole('button',{name:'Side peek'}).click();
  await motionEnded(open,'the card window');
  const narrower=(await open.boundingBox())!;
  expect(Math.abs(narrower.width-600)).toBeLessThanOrEqual(2);
  expect(Math.abs(narrower.x+narrower.width-800)).toBeLessThanOrEqual(2);
  // On a phone the card scrolls whole, and Comments brings its comments into sight the same way (#5456).
  await page.setViewportSize({ width: 390, height: 741 });
  await page.locator('.card-window').evaluate(window => { window.scrollTop = 0; });
  await expect(heading).not.toBeInViewport();
  await comments.click();
  await expect(heading).toBeInViewport();
  await expect(comments).toHaveAttribute('aria-pressed','true');
 } finally {
  await context.close();
 }
});

test('the open card\'s popovers are Trello\'s: 304 wide under their buttons, each laid out at its measured sizes (#2356)',async({browser})=>{
 // The approved drawing (design-reference-plan-board/b/card-popovers.html, MEASURE.md 11-card-add-menu to 18-attachment):
 // every popover is 304 wide, its start edge on its button's and 8 px under it, kept 4 px inside the
 // window; its head is 48 high with a 32 px back arrow and close; Labels and Add stand under Add, Dates holds a 270 x 292
 // calendar over 90 x 36 date boxes and a 270 x 40 select, Checklist's Add button, a member's row and the link's box are
 // 280 wide (32, 40 and 36 high), and Cover's colours are 50 x 32 tiles on a 270 x 76 palette. The capture of 11 holds
 // nothing inside Add's popover, so only its width and its anchor are held.
 test.setTimeout(120000);
 const {context,page}=await signedIn(browser,'reviewer@example.com',frame,{width:1440,height:741});
 const request=page.request;
 const near=(got:number,want:number,what:string)=>expect(Math.abs(got-want),what).toBeLessThanOrEqual(2);
 try {
  const made=(await call(request,'POST','boards',{name:'Trello popovers'})).body as {id:string};
  const list=(await call(request,'POST',`boards/${made.id}/lists`,{name:'Ideas'})).body as {id:string};
  const card=(await call(request,'POST',`lists/${list.id}/cards`,{name:'A card'})).body as {id:string};
  await call(request,'POST',`boards/${made.id}/labels`,{name:'Video',colour:'green'});
  // Links the reviewer attached elsewhere, as many as Recent shows, so Attachment's Recent fills after the popover opens and
  // makes it taller than the room under its button, whichever tests ran before (#2905).
  const other=(await call(request,'POST',`lists/${list.id}/cards`,{name:'Another card'})).body as {id:string};
  for(let n=1;n<=8;n++) await call(request,'POST',`cards/${other.id}/attachments`,{url:`https://example.com/recent-${n}`,name:`A recent link ${n}`});
  const open=page.locator('.card-window.card-back');
  const box=async(selector:string)=>{ let found=null as Awaited<ReturnType<ReturnType<typeof page.locator>["boundingBox"]>>; await expect.poll(async()=>{ found=await page.locator(selector).first().boundingBox(); return found!==null; }).toBe(true); return found!; };
  const rect=(of:{x:number,y:number,width:number,height:number})=>({left:of.x,right:of.x+of.width,top:of.y,bottom:of.y+of.height});
  // Where Trello stands a popover: the button's start edge on its own, 4 px inside the window at most, 8 px under it.
  const stands=async(popover:string,button:string,name:string)=>{
   const pop=rect(await box(popover)), at=rect(await box(button));
   near(pop.right-pop.left,304,`${name}: 304 wide`);
   const want=Math.min(Math.max(4,at.left),1440-304-4);
   near(pop.left,want,`${name}: its start edge on its button's`);
   near(pop.top,Math.min(at.bottom+8,741-4-(pop.bottom-pop.top)),`${name}: 8 under its button`);
   return pop;
  };
  // The peek slides in (#3703): measured once it rests, where a person reads it.
  const reopen=async()=>{ await page.goto(`${addon}/c/${card.id}`); await expect(open).toBeVisible(); await motionEnded(open,'the card window'); };
  const closePopover=async()=>{ await page.keyboard.press('Escape'); await expect(page.locator('.card-back .popover')).toHaveCount(0); };
  await reopen();
  await expect(page.locator('html')).toHaveAttribute('lang','en');
  // Add's menu, and the head every popover has: 48 high, the title between a back arrow's place and the close, 32 px each.
  await page.locator('.card-actrow [data-focus="add-action"]').click();
  const menu=await stands('.card-add-menu','.card-actrow [data-focus="add-action"]','Add');
  near((await box('.card-add-menu .popover-head')).height,48,'the head is 48 high');
  near((await box('.card-add-menu .popover-head .close')).width,32,'the close is 32 wide');
  near(rect(await box('.card-add-menu .popover-head .close')).left-menu.left,304-8-32,'the close is 8 in from the end side');
  // Labels, opened from Add, stands under Add, and its edit step has the back arrow in its head.
  await page.locator('.card-add-row[data-focus="labels-action"]').click();
  await stands('.card-back .popover','.card-actrow [data-focus="add-action"]','Labels');
  await expect(page.locator('.card-back .popover .picks.labels .chip').first()).toBeVisible();
  await page.locator('.card-back .popover .edit').first().click();
  const labels=rect(await box('.card-back .popover')), back=await box('.card-back .popover .popover-head .back');
  near(back.width,32,'the back arrow is 32 wide');
  near(back.x-labels.left,8,'the back arrow is 8 in from the start side');
  await closePopover();
  // Dates: its calendar 270 x 292, its boxes 90 x 36, its selects 270 x 40, the content 12 in from the start side.
  await page.locator('.card-actrow [data-focus="add-action"]').click();
  await page.locator('.card-add-row[data-focus="dates-action"]').click();
  const dates=await stands('.dates-popover','.card-actrow [data-focus="add-action"]','Dates');
  const calendar=await box('.dates-popover .dp-cal');
  near(calendar.width,270,'the calendar is 270 wide'); near(calendar.height,292,'the calendar is 292 high');
  near(calendar.x-dates.left,12,'the calendar is 12 in from the start side');
  for(const which of ['startDateDay','dueDateDay']) {
   const field=await page.getByLabel(catalogues.en[which]).boundingBox();
   near(field!.width,90,`${which} is 90 wide`); near(field!.height,36,`${which} is 36 high`);
  }
  const select=await box('.dates-popover select');
  near(select.width,270,'a select is 270 wide'); near(select.height,40,'a select is 40 high');
  // A day pressed in the calendar sets the due date, and checks its box.
  await page.locator('.dates-popover .dp-day:not(.outside)').nth(14).click();
  await expect(page.getByRole('checkbox',{name:catalogues.en.dueDate,exact:true})).toBeChecked();
  await expect(page.getByLabel(catalogues.en.dueDateDay)).toHaveValue(/^\d{4}-\d{2}-15$/);
  // Another month has its one tab stop too, and a greyed day of its neighbour, pressed, takes its month and keeps the focus (so Escape still closes).
  await page.getByRole('button',{name:catalogues.en.nextMonth}).click();
  await expect(page.locator('.dates-popover .dp-day[tabindex="0"]')).toHaveCount(1);
  await page.locator('.dates-popover .dp-day.outside').first().click();
  await expect(page.locator('.dates-popover .dp-day:focus')).toHaveCount(1);
  await closePopover();
  // A window too low for the box (#5475): as it opens, Save and Remove are at its lower edge and are what a press there
  // reaches; why a Save is refused is said above them; and scrolled to its end, nothing is behind them.
  await page.setViewportSize({width:720,height:520});
  await page.locator('.card-actrow [data-focus="add-action"]').click();
  await page.locator('.card-add-row[data-focus="dates-action"]').click();
  const body=page.locator('.dates-popover .popover-body'), actions=page.locator('.dates-popover .date-actions');
  await expect.poll(()=>body.evaluate(box=>box.scrollHeight>box.clientHeight),'the box is taller than the window').toBe(true);
  for(const word of [catalogues.en.save,catalogues.en.remove]) expect(await actions.getByRole('button',{name:word,exact:true}).evaluate(button=>{
   const at=button.getBoundingClientRect(), inside=button.closest('.popover-body')!.getBoundingClientRect();
   return at.bottom<=Math.min(inside.bottom,innerHeight)&&document.elementFromPoint(at.x+at.width/2,at.bottom-2)===button;
  }),`${word} is in sight`).toBe(true);
  expect(await actions.evaluate(box=>box.closest('.popover-body')!.getBoundingClientRect().bottom-box.getBoundingClientRect().bottom),'no strip of the box shows under them').toBeLessThanOrEqual(0.5);
  /** How far the actions cover a part of the box: nothing when it stands above them. */
  const covered=(part:string)=>page.locator(`.dates-popover ${part}`).evaluate(element=>element.getBoundingClientRect().bottom-element.closest('.popover-body')!.querySelector('.date-actions')!.getBoundingClientRect().top);
  await page.getByRole('checkbox',{name:catalogues.en.dueDate,exact:true}).check();
  await page.getByLabel(catalogues.en.dueDateDay).fill('2026-13-40');
  await body.evaluate(box=>{ box.scrollTop=0; });
  await actions.getByRole('button',{name:catalogues.en.save,exact:true}).click();
  await expect(page.locator('.dates-popover .error')).toHaveText(catalogues.en.dateInvalid);
  await expect.poll(()=>covered('.error'),'why it was refused is in sight').toBeLessThanOrEqual(0.5);
  await body.evaluate(box=>{ box.scrollTop=box.scrollHeight; });
  expect(await covered('.error'),'the box\'s end is above the actions').toBeLessThanOrEqual(0.5);
  await closePopover();
  await page.setViewportSize({width:1440,height:741});
  // Checklist, Members and Attachment stand under their own buttons, with their content 280 wide.
  await page.locator('.card-actrow [data-focus="checklist-action"]').click();
  await stands('.card-back .popover','.card-actrow [data-focus="checklist-action"]','Checklist');
  const add=await box('.card-back .popover .row button');
  near(add.width,280,'Checklist\'s Add is 280 wide'); near(add.height,32,'Checklist\'s Add is 32 high');
  await closePopover();
  await page.locator('.card-actrow [data-focus="members-action"]').click();
  await stands('.card-back .popover','.card-actrow [data-focus="members-action"]','Members');
  const person=await box('.card-back .popover .picks button');
  near(person.width,280,'a member row is 280 wide'); near(person.height,40,'a member row is 40 high');
  await closePopover();
  await page.locator('.card-actrow [data-focus="attach-action"]').click();
  await expect(page.locator('.card-back .popover .recent-attach')).toBeVisible();
  await stands('.card-back .popover','.card-actrow [data-focus="attach-action"]','Attachment');
  const link=await box('.card-back .popover input[type="url"]');
  near(link.width,278,'the link box is 278 wide'); near(link.height,36,'the link box is 36 high');
  await closePopover();
  // Cover: against the window's end, its colours 50 x 32 on a 270 x 76 palette.
  await page.locator('.card-window-cover [data-focus="cover-action"], .card-tools [data-focus="cover-action"]').first().click();
  await stands('.card-back .popover','.card-tools [data-focus="cover-action"]','Cover');
  const palette=await box('.card-back .popover .cover-colours'), tile=await box('.card-back .popover .cover-colours .swatch');
  near(palette.width,270,'the palette is 270 wide'); near(palette.height,76,'the palette is 76 high');
  near(tile.width,50,'a colour tile is 50 wide'); near(tile.height,32,'a colour tile is 32 high');
  await closePopover();
  // A long card scrolled until its first Add is above the window (#2569): Add's popover stands 8 px under the sticky band's
  // Add once the band has come to rest, not under where the band was while it still rose into view.
  await call(request,'PATCH',`cards/${card.id}`,{description:Array.from({length:120},(_,n)=>`Line ${n+1}`).join('\n\n')});
  await reopen();
  // A long description folds behind Show more (#3703): unfolded, it makes the card long, as this step needs.
  await page.getByRole('button',{name:catalogues.en.showMore}).click();
  await expect(page.getByRole('button',{name:catalogues.en.showLess})).toBeVisible();
  // The side peek scrolls its body, the card and its comments as one column (#3703).
  await page.locator('.card-body').evaluate(body=>{ body.scrollTop=body.scrollHeight; });
  await expect(page.locator('.card-sticky.is-on')).toHaveCount(1);
  await page.locator('.card-sticky [data-focus="add-s"]').click();
  await expect(page.locator('.card-add-menu')).toBeVisible();
  await expect(page.locator('.card-sticky.is-on')).toHaveCount(1);
  await expect.poll(()=>page.locator('.card-sticky').evaluate(band=>getComputedStyle(band).transform)).toMatch(/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);
  await stands('.card-add-menu','.card-sticky [data-focus="add-s"]','Add from the sticky band');
  await closePopover();
  await call(request,'PATCH',`cards/${card.id}`,{description:''});
 } finally {
  await context.close();
 }
});


test('the card\'s actions menu and its panels are Trello\'s: rows 232 x 32 at the ⋯\'s start edge, 304 wide panels with a back arrow, the archived banner\'s 32 px buttons (#2357)',async({browser})=>{
 // The approved drawing (design-reference-plan-board/b/card-actions.html, MEASURE.md 16-card-actions): each row of the menu
 // is 232 x 32 at the Actions button's start edge, in a headless popover 8 px under it (Join y 112, Move 144, Copy 176,
 // Watch 272, Share 321 and Archive 353 on a 1440 x 741 page), the two groups 17 px apart; Trello's Jira row is not drawn,
 // and Merge, which Trello lacks, stands last. Each panel it opens is the shared 304 px popover with a back arrow to the menu.
 test.setTimeout(120000);
 const {context,page}=await signedIn(browser,'reviewer@example.com',frame,{width:1440,height:741});
 const request=page.request;
 const near=(got:number,want:number,what:string)=>expect(Math.abs(got-want),what).toBeLessThanOrEqual(2);
 try {
  const made=(await call(request,'POST','boards',{name:'Trello actions'})).body as {id:string};
  const list=(await call(request,'POST',`boards/${made.id}/lists`,{name:'Ideas'})).body as {id:string};
  const card=(await call(request,'POST',`lists/${list.id}/cards`,{name:'A card'})).body as {id:string};
  const open=page.locator('.card-window.card-back');
  const box=async(selector:string)=>{ let found=null as Awaited<ReturnType<ReturnType<typeof page.locator>["boundingBox"]>>; await expect.poll(async()=>{ found=await page.locator(selector).first().boundingBox(); return found!==null; },{message:`${selector} is drawn`}).toBe(true); return found!; };
  await page.goto(`${addon}/c/${card.id}`);
  await expect(open).toBeVisible();
  await motionEnded(open,'the card window');
  await expect(page.locator('html')).toHaveAttribute('lang','en');
  // The ⋯ stands in the side peek's head (#3703), so the menu is measured from it, not from the old dialog's x 1172.
  const button=await box('.card-tools [data-focus="actions"]'), peek=(await open.boundingBox())!;
  expect(button.x,'the Actions button is in the side peek').toBeGreaterThanOrEqual(peek.x);
  expect(button.x+button.width,'the Actions button is in the side peek').toBeLessThanOrEqual(peek.x+peek.width+1);
  await page.locator('.card-tools [data-focus="actions"]').click();
  const menu=await box('.card-menu-popover');
  near(menu.width,232,`the menu is 232 wide`);
  near(menu.x,Math.min(button.x,1440-4-232),`the menu's start edge is the button's, 4 inside the window`);
  near(menu.y,button.y+button.height+8,`the menu is 8 under the button`);
  await expect(page.locator('.card-menu-popover .popover-head')).toHaveCount(0);
  const row=async(focus:string)=>await box(`.card-menu-popover [data-focus="${focus}"]`);
  // Each row's place under Join, as the drawing has them (Join y 112, Move 144, … Merge 385), wherever the menu stands.
  const rows:Record<string,number>={'join-action':112,'move-action':144,'copy-action':176,'watch-action':272,'share-action':321,archive:353,'merge-action':385};
  const join=(await row('join-action')).y;
  near(join-menu.y,12,'Join is 12 under the menu\'s top');
  for(const [focus,top] of Object.entries(rows)) {
   const at=await row(focus);
   near(at.width,232,`${focus} is 232 wide`); near(at.height,32,`${focus} is 32 high`);
   near(at.y-join,top-112,`${focus} is ${top-112} under Join`);
   near(at.x,menu.x,`${focus} is on the menu's start edge`);
  }
  // The drawing's nine rows in 325, and gtmworks's own last one, Another channel of…, in 32 more (#5556).
  await expect(page.locator('.card-menu-popover .card-action')).toHaveCount(10);
  near((await row('share-action')).y-((await row('watch-action')).y+32),17,'the groups are 17 apart');
  near(menu.height,325+32,'the menu is 325 high, and one row');
  // A panel is the shared 304 px popover under the same button, with a back arrow that puts the menu back.
  await page.locator('.card-menu-popover [data-focus="move-action"]').click();
  const panel=await box('.card-back .popover');
  near(panel.width,304,`Move is 304 wide`);
  near(panel.y,Math.min(button.y+button.height+8,741-4-panel.height),`Move is 8 under the button, or 4 above the window's foot,`);
  near((await box('.card-back .popover .popover-head .back')).width,32,'its back arrow is 32 wide');
  const listBox=await box('.card-back .popover .place-row label:first-child select'), position=await box('.card-back .popover .place-row label:last-child select');
  expect(Math.abs(listBox.y-position.y),'List and Position stand side by side').toBeLessThanOrEqual(2);
  await page.locator('.card-back .popover .popover-head .back').click();
  await expect(page.locator('.card-menu-popover')).toBeVisible();
  // Narrow (Trello's one-column layout, measured at 500): the menu and its panels keep 232 and 304, clamped 4 px inside the window.
  await page.setViewportSize({width:500,height:800});
  await page.keyboard.press('Escape');
  await expect(page.locator('.card-menu-popover')).toHaveCount(0);
  await page.locator('.card-tools [data-focus="actions"]').click();
  const narrowButton=await box('.card-tools [data-focus="actions"]'), narrowMenu=await box('.card-menu-popover');
  near(narrowMenu.width,232,`the menu stays 232 wide at 500`);
  near(narrowMenu.x,Math.min(narrowButton.x,500-4-232),`the menu stands under the ⋯ at 500`);
  await page.locator('.card-menu-popover [data-focus="copy-action"]').click();
  const narrowPanel=await box('.card-back .popover');
  near(narrowPanel.width,304,`Copy stays 304 wide at 500`);
  expect(narrowPanel.x,'clamped inside the window').toBeGreaterThanOrEqual(3);
  expect(narrowPanel.x+narrowPanel.width,'clamped inside the window').toBeLessThanOrEqual(497+1);
  await page.locator('.card-back .popover .popover-head .back').click();
  await expect(page.locator('.card-menu-popover')).toBeVisible();
  await page.setViewportSize({width:1440,height:741});
  await page.keyboard.press('Escape');
  await expect(page.locator('.card-menu-popover')).toHaveCount(0);
  await page.locator('.card-tools [data-focus="actions"]').click();
  await expect(page.locator('.card-menu-popover')).toBeVisible();
  // Archived: the banner says so and holds Send to board and Delete as 32 px buttons.
  const saved=()=>page.waitForResponse(answer=>answer.request().method()==='PATCH'&&answer.url().includes(`/cards/${card.id}`));
  const archiving=saved();
  await page.locator('.card-menu-popover [data-focus="archive"]').click();
  await expect(page.locator('.archived-note')).toBeVisible();
  const send=await box('.archived-note [data-focus="restore"]'), remove=await box('.archived-note [data-focus="delete-banner"]');
  near(send.height,32,'Send to board is 32 high'); near(remove.height,32,'Delete is 32 high');
  // The measured widths are 140 and 89 with the drawing's font and English words; the font and the language decide the
  // words' own width, so the test holds what the page decides: 46 px of icon, gap and padding around each button's words.
  for(const [button,focus] of [[send,'restore'],[remove,'delete-banner']] as const) {
   const words=await box(`.archived-note [data-focus="${focus}"] span:last-child`);
   near(button.width-words.width,46,`${focus} is its words and 46 px of icon, gap and padding`);
   // The card redraws as the archive is saved, so the words are found again at each look.
   // In the side peek the card's words are the layout's body type, pb-card-peek-body (#3703, design/card.md), not Trello's 14.
   await expect.poll(()=>page.locator(`.archived-note [data-focus="${focus}"] span:last-child`).evaluate(span=>getComputedStyle(span).fontSize===getComputedStyle(document.documentElement).getPropertyValue('--pb-card-peek-fs').trim()).catch(()=>false),{message:`${focus}'s words are the peek's body size`}).toBe(true);
  }
  await archiving;
  // The banner's Delete asks under its own button, and Escape gives the focus back to it.
  await page.locator('.archived-note [data-focus="delete-banner"]').click();
  const sure=await box('.card-back .popover');
  near(sure.y,remove.y+remove.height+8,`Delete's question stands 8 under the banner's button`);
  await page.keyboard.press('Escape');
  await expect(page.locator('.card-back .popover')).toHaveCount(0);
  await expect(page.locator('.archived-note [data-focus="delete-banner"]')).toBeFocused();
  // Asked from the menu, it stands under the ⋯, and Escape gives the focus back to that.
  await page.locator('.card-tools [data-focus="actions"]').click();
  await page.locator('.card-menu-popover [data-focus="delete-action"]').click();
  near((await box('.card-back .popover')).y,button.y+button.height+8,`Delete asked from the menu stands under the ⋯`);
  await page.keyboard.press('Escape');
  await expect(page.locator('.card-back .popover')).toHaveCount(0);
  await expect(page.locator('.card-tools [data-focus="actions"]')).toBeFocused();
  const restoring=saved();
  await page.locator('.archived-note [data-focus="restore"]').click();
  await expect(page.locator('.archived-note')).toHaveCount(0);
  await restoring;
 } finally {
  await context.close();
 }
});


test('the filter popover and the top bar\'s menus are drawn at Trello\'s widths and anchors, on the dark page (#2353)',async({browser})=>{
 // The approved drawing (design-reference-plan-board/a/filter.html and a/header-menus.html): the filter 384 px wide under
 // its button, Create and the account menu 304, the information 360, the Share dialog 584, and the search drop as wide
 // as its box. The Plan board's own bell is gone (#4131). Every popover starts on its button's start edge and 8 px under it, clamped 4 px inside
 // the window; the popover is drawn on Trello's dark overlay surface.
 test.setTimeout(120000);
 const {context,page}=await signedIn(browser,'reviewer@example.com',frame,{width:1440,height:900});
 const request=page.request;
 const near=(got:number,want:number,what:string)=>expect(Math.abs(got-want),what).toBeLessThanOrEqual(2);
 const clamp=(start:number,width:number)=>Math.min(Math.max(4,start),1440-width-4);
 const box=async(selector:string)=>(await page.locator(selector).first().boundingBox())!;
 const openFilter=async()=>{ await page.locator('#filter-button').click(); await expect(page.locator('#filter-panel')).toBeVisible(); };
 try {
  const made=(await call(request,'POST','boards',{name:'Trello menus'})).body as {id:string};
  const list=(await call(request,'POST',`boards/${made.id}/lists`,{name:'Ideas'})).body as {id:string};
  await call(request,'POST',`lists/${list.id}/cards`,{name:'A card'});
  await page.goto(`${addon}/b/${made.id}`);
  await expect(page.locator('.card',{hasText:'A card'})).toBeVisible();
  await expect(page.locator('#bell')).toHaveCount(0);
  // The filter: 384 px, its start edge on the button's, eight under it.
  await openFilter();
  let button=await box('#filter-button'), panel=await box('#filter-panel');
  near(panel.width,384,'the filter is 384 wide');
  near(panel.x,clamp(button.x,384),'the filter starts on its button');
  near(panel.y,Math.min(button.y+button.height+8,900-4-panel.height),'the filter is 8 under its button');
  await page.keyboard.press('Escape');
  await expect(page.locator('#filter-panel')).toBeHidden();
  // Create, the information and the account menu: 304, 360 and 304 px, eight under their buttons.
  for(const [anchor,width,name] of [['#tb-create',304,'create'],['#tb-info',360,'info'],['#tb-account',304,'account']] as const) {
   await page.locator(anchor).click();
   const pop=page.locator(`#menu-pop[data-kind="${name}"]`);
   await expect(pop).toBeVisible();
   button=await box(anchor); panel=await box('#menu-pop');
   near(panel.width,width,`the ${name} menu is ${width} wide`);
   near(panel.x,clamp(button.x,width),`the ${name} menu starts on its button`);
   near(panel.y,button.y+button.height+8,`the ${name} menu is 8 under its button`);
   await page.keyboard.press('Escape');
   await expect(pop).toBeHidden();
  }
  // The Share dialog: 584 px, centred, 48 down.
  await page.locator('#share-button').click();
  await expect(page.locator('.share')).toBeVisible();
  panel=await box('.share');
  near(panel.width,584,'the Share dialog is 584 wide');
  near(panel.x,(1440-584)/2,'the Share dialog is centred');
  near(panel.y,48,'the Share dialog starts under the top bar');
  // The dialog takes the focus, and keeps it from its first control to its last (#2460).
  await expect(page.locator('#invite-who')).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>Boolean(document.activeElement?.closest('#share')))).toBe(true);
  await page.locator('.share .close').focus();
  await page.keyboard.press('Shift+Tab');
  await expect.poll(()=>page.evaluate(()=>Boolean(document.activeElement?.closest('#share')))).toBe(true);
  await page.locator('.share .close').click();
  // The search drop: its box's width, eight under it, with the recent boards before anything is typed.
  await page.locator('#search-q').focus();
  await expect(page.locator('#search-suggestions')).toBeVisible();
  await expect(page.locator('#search-suggestions h2').first()).toHaveText(en.searchRecentBoards);
  const search=await box('#search-box'), drop=await box('#search-suggestions');
  near(drop.width,search.width,'the search drop is as wide as its box');
  near(drop.x,search.x,'the search drop starts on its box');
  near(drop.y,search.y+search.height+8,'the search drop is 8 under its box');
  await page.keyboard.press('Escape');
  // The page is dark, with no theme to choose: the filter is drawn on Trello's dark overlay surface.
  await expect(page.locator('html')).not.toHaveAttribute('data-theme',/./);
  await openFilter();
  await expect.poll(()=>page.locator('#filter-panel').evaluate(element=>getComputedStyle(element).backgroundColor)).toBe('rgb(43, 44, 47)');
 } finally {
  await context.close();
 }
});


test('the account menu offers no theme to choose, and the Plan board page has no bell of its own (#2460, ADR 0070, #4131)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com',frame,{width:1440,height:900});
 try {
  await page.goto(`${addon}/`);
  await expect(page.locator('#bell')).toHaveCount(0);
  // The page is dark only: the account menu has no Theme sub-menu.
  await page.locator('#tb-account').click();
  await expect(page.locator('#menu-pop[data-kind="account"]')).toBeVisible();
  await expect(page.getByRole('button',{name:'Theme',exact:true})).toHaveCount(0);
  await expect(page.locator('html')).not.toHaveAttribute('data-theme',/./);
 } finally {
  await context.close();
 }
});

test('through the gate, Plan cards dropped again and again into one gap stay where they were dropped, their list spread out again',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:'One gap'})).body.id;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id;
  const first=(await call(request,'POST',`lists/${list}/cards`,{name:'First'})).body;
  const last=(await call(request,'POST',`lists/${list}/cards`,{name:'Last'})).body;
  // Each card is dropped just after the first, so the gap halves each time until two positions would come too close.
  let lower=first.position as number, upper=last.position as number, spreadOut=0;
  for(let n=1;n<=24;n++) {
   const made=(await call(request,'POST',`lists/${list}/cards`,{name:`Card ${n}`,position:(lower+upper)/2})).body;
   if(made.spreadOut) {
    // The answer says where each card of the list stands now, the dropped one included, in the order they read.
    expect(made.spreadOut.find((one:{id:string,position:number})=>one.id===made.id)?.position).toBe(made.position);
    spreadOut++;
    const cards=(await call(request,'GET',`boards/${board}`)).body.lists[0].cards as Array<{name:string,position:number}>;
    lower=cards[0].position;
   }
   upper=made.position;
  }
  expect(spreadOut).toBeGreaterThan(0);
  const cards=(await call(request,'GET',`boards/${board}`)).body.lists[0].cards as Array<{name:string,position:number}>;
  expect(cards.map(card=>card.name)).toEqual(['First',...Array.from({length:24},(_,index)=>`Card ${24-index}`),'Last']);
  expect(cards.every((card,index)=>index===0||card.position-cards[index-1].position>=1)).toBe(true);
  // Spreading is not a person's change: the activity has the cards as they were made, and nothing else.
  const entries=await activity(request,board);
  expect(entries).toHaveLength(28);
  expect(entries.filter(entry=>entry.kind==='card.created')).toHaveLength(26);
 } finally { await context.close(); }
});

test('the database keeps each Company to its own boards too: the Add-on\'s role reaches only the Company its transaction names',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 try {
  const board=(await call(page.request,'POST','boards',{name:'Ours alone'})).body.id;
  await call(page.request,'POST',`boards/${board}/lists`,{name:'Ideas'});
  const pq='10000000-0000-0000-0000-000000000001', alder='10000000-0000-0000-0000-000000000003';
  /** One statement as the Add-on's own role, in a transaction that names a Company (or none). */
  const asAddon=async(company:string|null,sql:string)=>(await query(`begin; set local role plan_board;${company?` select set_config('plan_board.company','${company}',true);`:''}\n${sql};\nrollback;`)).split('\n').at(-1);
  const seen=`select (select count(*) from plan_board.boards where id='${board}')||'/'||(select count(*) from plan_board.lists where board_id='${board}')||'/'||(select count(*) from plan_board.activity where board_id='${board}')`;
  expect((await asAddon(pq,seen))).toBe('1/1/2');
  expect((await asAddon(alder,seen))).toBe('0/0/0');
  expect((await asAddon(null,seen))).toBe('0/0/0');
  // gtmworks's people too: the view shows only the Company the transaction names.
  const people=`select (select count(*) from plan_board.people)||'/'||(select count(*) from plan_board.people where company_id<>'${pq}')`;
  expect((await asAddon(pq,people))).toMatch(/^[1-9]\d*\/0$/);
  expect((await asAddon(alder,people))).toMatch(/^[1-9]\d*\/\d+$/);
  expect((await asAddon(alder,`select count(*) from plan_board.people where company_id='${pq}'`))).toBe('0');
  expect((await asAddon(null,people))).toBe('0/0');
  // Nor can it write a row of another Company than the one it named.
  await expect(asAddon(alder,`insert into plan_board.boards(company_id,name,made_by) values ('${pq}','Theirs','${reviewer}')`)).rejects.toThrow(/row-level security/);
 } finally { await context.close(); }
});

test('through the gate, a write that cannot be made is refused, and refused writes leave no activity',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 const other=await signedIn(browser,'multi@example.com','/c/alder/home');
 try {
  const board=(await call(page.request,'POST','boards',{name:'Refusals'})).body.id;
  const list=(await call(page.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id;
  const shut=(await call(page.request,'POST',`boards/${board}/lists`,{name:'Shut'})).body.id;
  const card=(await call(page.request,'POST',`lists/${list}/cards`,{name:'A card'})).body.id;
  const kept=(await call(page.request,'POST',`lists/${shut}/cards`,{name:'Kept'})).body.id;
  await call(page.request,'PATCH',`lists/${shut}`,{archived:true});
  const before=(await activity(page.request,board)).length;
  // Names: missing, empty, too long; a body that is not JSON.
  for(const [path,body,reason] of [
   ['boards',{},'nameMissing'],[`boards/${board}/lists`,{name:'   '},'nameMissing'],[`boards/${board}/lists`,{name:'x'.repeat(513)},'nameTooLong'],
   [`lists/${list}/cards`,{name:'x'.repeat(16385)},'nameTooLong'],[`lists/${list}/cards`,{name:'A',at:'middle'},'atInvalid'],
   [`lists/${list}/cards`,{name:'A',at:'top',position:5},'oneChange'],[`lists/${list}/cards`,{name:'A',position:-5},'positionInvalid'],
  ] as const) expect(await call(page.request,'POST',path,body),path).toEqual({status:400,body:{error:reason}});
  const notJson=await page.request.fetch(`${addon}/api/boards`,{method:'POST',headers:{'content-type':'text/plain'},data:'name=x'});
  expect(notJson.status()).toBe(415);
  // A body past 64 KiB is answered, not cut off.
  const tooLarge=await page.request.fetch(`${addon}/api/boards`,{method:'POST',headers:{'content-type':'application/json'},data:JSON.stringify({name:'x'.repeat(70000)})});
  expect([tooLarge.status(),await tooLarge.json()]).toEqual([413,{error:'tooLarge'}]);
  // One change at a time to a list; a position must be a number above nothing.
  expect((await call(page.request,'PATCH',`lists/${list}`,{name:'A',archived:true})).body).toEqual({error:'oneChange'});
  for(const position of [0,-1,'1',null]) expect((await call(page.request,'PATCH',`cards/${card}`,{position})).body,String(position)).toEqual({error:'positionInvalid'});
  // A Plan card goes into no archived list, and into no list of another board.
  const elsewhere=(await call(page.request,'POST','boards',{name:'Elsewhere'})).body.id;
  const theirs=(await call(page.request,'POST',`boards/${elsewhere}/lists`,{name:'Theirs'})).body.id;
  expect((await call(page.request,'PATCH',`cards/${card}`,{list:shut,position:1})).body).toEqual({error:'listInvalid'});
  expect((await call(page.request,'PATCH',`cards/${card}`,{list:theirs,position:1})).body).toEqual({error:'listInvalid'});
  expect((await call(page.request,'POST',`lists/${shut}/cards`,{name:'No'})).status).toBe(404);
  // Nor does one leave an archived list: it is out of the board until its list comes back.
  expect((await call(page.request,'PATCH',`cards/${kept}`,{list,position:1})).status).toBe(404);
  // Nothing that does not exist.
  const none='0b0a0000-0000-4000-8000-00000000dead';
  for(const [method,path] of [['GET',`boards/${none}`],['POST',`boards/${none}/lists`],['PATCH',`lists/${none}`],['POST',`lists/${none}/cards`],['PATCH',`cards/${none}`]]) {
   expect((await call(page.request,method,path,method==='GET'?undefined:{name:'A',position:1})).status,`${method} ${path}`).toBe(404);
  }
  // A Viewer reads the board and changes nothing.
  expect((await call(viewer.page.request,'GET',`boards/${board}`)).status).toBe(200);
  for(const [method,path] of [['POST','boards'],['POST',`boards/${board}/lists`],['PATCH',`lists/${list}`],['POST',`lists/${list}/cards`],['PATCH',`cards/${card}`]]) {
   expect(await call(viewer.page.request,method,path,{name:'Mine',position:5}),`${method} ${path}`).toEqual({status:403,body:{error:'readOnly'}});
  }
  // A Member of another Company (Alder), through that Company's gate (the Add-on on for it too, #1367), reaches nothing
  // of this one.
  await query(`insert into public.company_addons(company_id,addon,turned_on) values ('10000000-0000-0000-0000-000000000003','plan-board',true)
   on conflict (company_id,addon) do update set turned_on=true`);
  expect((await call(other.page.request,'GET','boards',undefined,'/c/alder/plan/addon')).body).toEqual([]);
  for(const [method,path] of [['GET',`boards/${board}`],['GET',`boards/${board}/activity`],['POST',`boards/${board}/lists`],['PATCH',`lists/${list}`],['POST',`lists/${list}/cards`],['PATCH',`cards/${card}`]]) {
   expect((await call(other.page.request,method,path,method==='GET'?undefined:{name:'Mine',position:5},'/c/alder/plan/addon')).status,`${method} ${path}`).toBe(404);
  }
  expect((await activity(page.request,board)).length).toBe(before);
 } finally { await Promise.all([context.close(),viewer.context.close(),other.context.close()]); }
});

test('through the gate, a Plan card\'s title, members, labels and dates are set, changed and removed, each an activity entry, and its reminder is recorded for its members (#1372)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 const request=page.request;
 const manager='20000000-0000-0000-0000-000000000002';
 try {
  const board=(await call(request,'POST','boards',{name:'Open cards'})).body.id;
  // A board starts with six unnamed labels, as recorded.
  let read=(await call(request,'GET',`boards/${board}`)).body;
  expect(read.labels.map((label:{name:string,colour:string})=>[label.name,label.colour]))
   .toEqual([['','green'],['','yellow'],['','orange'],['','red'],['','purple'],['','blue']]);
  // The people a card's members are picked from: the Company's Members.
  expect(read.people.map((one:{id:string})=>one.id)).toEqual(expect.arrayContaining([reviewer,manager]));
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id;
  const card=(await call(request,'POST',`lists/${list}/cards`,{name:'Brief'})).body;
  expect(card).toMatchObject({name:'Brief',start:null,due:null,complete:false,repeat:null,reminder:null,members:[],labels:[]});
  const since=(await activity(request,board))[0].id;
  // The title, edited in place.
  expect((await call(request,'PATCH',`cards/${card.id}`,{name:'  Launch\nbrief '})).body.name).toBe('Launch brief');
  // Members: added, joined, removed; adding one already on it writes nothing.
  expect((await call(request,'POST',`cards/${card.id}/members`,{person:manager})).body.members).toEqual([manager]);
  expect((await call(request,'POST',`cards/${card.id}/members`,{person:reviewer})).body.members).toEqual([manager,reviewer]);
  expect((await call(request,'POST',`cards/${card.id}/members`,{person:reviewer})).body.members).toEqual([manager,reviewer]);
  expect((await call(request,'DELETE',`cards/${card.id}/members/${manager}`)).body.members).toEqual([reviewer]);
  // Labels: one of the board's put on, a new one made with an empty name, one changed, one taken off, one deleted.
  const green=read.labels[0].id, red=read.labels[3].id;
  expect((await call(request,'POST',`cards/${card.id}/labels`,{label:green})).body.labels).toEqual([green]);
  const made=await call(request,'POST',`boards/${board}/labels`,{name:'',colour:'sky_bold'});
  expect(made).toMatchObject({status:201,body:{name:'',colour:'sky_bold'}});
  const sky=made.body.id;
  expect((await call(request,'PATCH',`labels/${sky}`,{name:'Video',colour:'pink_subtle'})).body).toEqual({id:sky,name:'Video',colour:'pink_subtle'});
  expect((await call(request,'POST',`cards/${card.id}/labels`,{label:sky})).body.labels).toEqual([green,sky]);
  expect((await call(request,'POST',`cards/${card.id}/labels`,{label:red})).body.labels).toEqual([green,red,sky]);
  expect((await call(request,'DELETE',`cards/${card.id}/labels/${green}`)).body.labels).toEqual([red,sky]);
  expect((await call(request,'DELETE',`labels/${red}`)).status).toBe(200);
  read=(await call(request,'GET',`boards/${board}`)).body;
  expect(read.lists[0].cards[0].labels).toEqual([sky]);
  expect(read.labels).toHaveLength(6);
  // Dates: a start, a due date and time with a reminder and a weekly repeat, then changed, then taken off.
  const dates=(over:Record<string,unknown>)=>({dates:{start:null,due:null,repeat:null,reminder:null,...over}});
  let changed=(await call(request,'PATCH',`cards/${card.id}`,dates({start:'2027-01-04T07:00:00.000Z',due:'2027-01-07T08:30:00.000Z',repeat:'weekly',reminder:60,zone:'Africa/Cairo'}))).body;
  expect(changed).toMatchObject({start:'2027-01-04T07:00:00.000Z',due:'2027-01-07T08:30:00.000Z',repeat:'weekly',reminder:60,complete:false});
  // Marked done, a repeating card's dates move on a week, on Cairo's clock.
  changed=(await call(request,'PATCH',`cards/${card.id}`,{complete:true,due:'2027-01-07T08:30:00.000Z'})).body;
  expect(changed).toMatchObject({start:'2027-01-11T07:00:00.000Z',due:'2027-01-14T08:30:00.000Z',complete:false});
  // The same mark again (a second Member who saw that due date, or a retry) names a due date the card no longer has: no
  // occurrence is skipped.
  changed=(await call(request,'PATCH',`cards/${card.id}`,{complete:true,due:'2027-01-07T08:30:00.000Z'})).body;
  expect(changed).toMatchObject({due:'2027-01-14T08:30:00.000Z',complete:false});
  // Saved again from a browser in another zone with its repeat unchanged, the repeat keeps Cairo's clock.
  changed=(await call(request,'PATCH',`cards/${card.id}`,dates({start:'2027-01-11T07:00:00.000Z',due:'2027-01-14T08:30:00.000Z',repeat:'weekly',reminder:60,zone:'America/New_York'}))).body;
  expect((await laneRowsAsync(`select repeat_zone from plan_board.cards where id='${card.id}'`))).toEqual([{repeat_zone:'Africa/Cairo'}]);
  changed=(await call(request,'PATCH',`cards/${card.id}`,dates({due:'2027-01-14T08:30:00.000Z',reminder:1440}))).body;
  expect(changed).toMatchObject({start:null,due:'2027-01-14T08:30:00.000Z',repeat:null,reminder:1440});
  // Not repeating, done stays done.
  expect((await call(request,'PATCH',`cards/${card.id}`,{complete:true,due:'2027-01-14T08:30:00.000Z'})).body.complete).toBe(true);
  expect((await call(request,'PATCH',`cards/${card.id}`,dates({}))).body).toMatchObject({due:null,reminder:null,complete:false});
  // Each change, newest first, by the Contributor, with its values before and after.
  const entries=(await activity(request,board)).filter(entry=>entry.id>since);
  expect(entries.map(entry=>[entry.kind,entry.before,entry.after])).toEqual([
   ['card.reminder_changed',{reminder:1440},null],
   // The due date taken off a card done records its being done, which undo puts back (#1391).
   ['card.due_changed',{due:'2027-01-14T08:30:00.000Z',complete:true},null],
   ['card.completed',{complete:false},{complete:true}],
   ['card.reminder_changed',{reminder:60},{reminder:1440}],
   // A repeat taken off records the zone it was set in, which undo puts back (#1391).
   ['card.repeat_changed',{repeat:'weekly',zone:'Africa/Cairo'},null],
   ['card.start_changed',{start:'2027-01-11T07:00:00.000Z'},null],
   ['card.repeated',{start:'2027-01-04T07:00:00.000Z',due:'2027-01-07T08:30:00.000Z'},{start:'2027-01-11T07:00:00.000Z',due:'2027-01-14T08:30:00.000Z',repeat:'weekly'}],
   ['card.reminder_changed',null,{reminder:60}],
   ['card.repeat_changed',null,{repeat:'weekly',zone:'Africa/Cairo'}],
   ['card.due_changed',null,{due:'2027-01-07T08:30:00.000Z'}],
   ['card.start_changed',null,{start:'2027-01-04T07:00:00.000Z'}],
   ['label.deleted',{label:red,name:'',colour:'red'},null],
   ['card.label_removed',{label:green,name:'',colour:'green'},null],
   ['card.label_added',null,{label:red,name:'',colour:'red'}],
   ['card.label_added',null,{label:sky,name:'Video',colour:'pink_subtle'}],
   ['label.changed',{label:sky,name:'',colour:'sky_bold'},{label:sky,name:'Video',colour:'pink_subtle'}],
   ['label.created',null,{label:sky,name:'',colour:'sky_bold'}],
   ['card.label_added',null,{label:green,name:'',colour:'green'}],
   ['card.member_removed',{person:manager},null],
   ['card.member_added',null,{person:reviewer}],
   ['card.member_added',null,{person:manager}],
   ['card.renamed',{name:'Brief'},{name:'Launch brief'}],
  ]);
  for(const entry of entries) expect(entry.person.id).toBe(reviewer);
  expect(entries.filter(entry=>entry.kind.startsWith('card.')).every(entry=>entry.card===card.id)).toBe(true);
  // A reminder whose time has come is recorded once for that due date, for the card's members.
  const soon=new Date(Date.now()+3*60_000).toISOString();
  await call(request,'POST',`cards/${card.id}/members`,{person:manager});
  await call(request,'PATCH',`cards/${card.id}`,dates({due:soon,reminder:5}));
  await expect.poll(async()=>(await call(request,'GET',`cards/${card.id}/reminders`)).body,{timeout:15000})
   .toEqual([expect.objectContaining({due:soon,reminder:5,people:[reviewer,manager]})]);
  // A new due date gets its own reminder, while the one before stays one, however often the loop looked meanwhile.
  const later=new Date(Date.now()+4*60_000).toISOString();
  await call(request,'PATCH',`cards/${card.id}`,dates({due:later,reminder:5}));
  await expect.poll(async()=>(await call(request,'GET',`cards/${card.id}/reminders`)).body,{timeout:15000})
   .toEqual([expect.objectContaining({due:later}),expect.objectContaining({due:soon})]);
  // Refused: a reminder or a repeat without a due date, a start after the due, a repeat without its zone, a date without
  // its offset, a mark of done that names no due date, a colour not of the thirty, a label of another board, a person not of the Company, two changes at once.
  const other=(await call(request,'POST','boards',{name:'Other labels'})).body.id;
  const theirs=(await call(request,'GET',`boards/${other}`)).body.labels[0].id;
  for(const [method,path,body,reason] of [
   ['PATCH',`cards/${card.id}`,dates({reminder:5}),'dueMissing'],['PATCH',`cards/${card.id}`,dates({repeat:'daily'}),'dueMissing'],
   ['PATCH',`cards/${card.id}`,dates({start:'2027-02-02T00:00:00Z',due:'2027-02-01T00:00:00Z'}),'startAfterDue'],
   ['PATCH',`cards/${card.id}`,dates({due:'2027-02-01T00:00:00Z',repeat:'daily'}),'zoneInvalid'],
   ['PATCH',`cards/${card.id}`,dates({due:'2027-02-01T00:00:00Z',reminder:7}),'reminderInvalid'],
   ['PATCH',`cards/${card.id}`,dates({due:'tomorrow'}),'dueInvalid'],
   ['PATCH',`cards/${card.id}`,dates({due:'2027-02-01T09:00:00'}),'dueInvalid'],
   ['PATCH',`cards/${card.id}`,{complete:true},'dueInvalid'],
   ['PATCH',`cards/${card.id}`,{name:'A',complete:true},'oneChange'],
   ['POST',`boards/${board}/labels`,{name:'A',colour:'gold'},'colourInvalid'],
   ['POST',`cards/${card.id}/labels`,{label:theirs},'labelInvalid'],
   ['POST',`cards/${card.id}/members`,{person:'20000000-0000-0000-0000-00000000dead'},'personInvalid'],
  ] as const) expect(await call(request,method,path,body),`${method} ${path} ${JSON.stringify(body)}`).toEqual({status:400,body:{error:reason}});
  // A Viewer changes nothing of a card, and sets their own colour-blind mode.
  for(const [method,path] of [['POST',`cards/${card.id}/members`],['DELETE',`cards/${card.id}/members/${reviewer}`],['POST',`cards/${card.id}/labels`],
   ['POST',`boards/${board}/labels`],['PATCH',`labels/${sky}`],['DELETE',`labels/${sky}`]]) {
   expect(await call(viewer.page.request,method,path,method==='DELETE'?undefined:{person:reviewer}),`${method} ${path}`).toEqual({status:403,body:{error:'readOnly'}});
  }
  expect((await call(viewer.page.request,'PUT','me/settings',{colourBlind:true})).body).toEqual({colourBlind:true,shortcuts:true,aiActs:true,aiAgent:null});
  expect((await call(viewer.page.request,'PUT','me/settings',{colourBlind:'yes'})).body).toEqual({error:'colourBlindInvalid'});
  expect((await call(viewer.page.request,'PUT','me/settings',{shortcuts:'yes'})).body).toEqual({error:'shortcutsInvalid'});
  expect((await call(viewer.page.request,'PUT','me/settings',{})).body).toEqual({error:'settingsInvalid'});
  // A card opens at its own address, and none that is not one.
  expect((await page.request.get(`${addon}/c/${card.id}`)).status()).toBe(200);
  expect((await page.request.get(`${addon}/c/0b0a0000-0000-4000-8000-00000000dead`)).status()).toBe(404);
 } finally {
  await query(`delete from plan_board.person_settings where person_id='20000000-0000-0000-0000-000000000004'`);
  await Promise.all([context.close(),viewer.context.close()]);
 }
});

/** A PNG of one pixel, as a person pastes it. */
const pixel=Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63f8cfc0f01f00050001ff89993d1d0000000049454e44ae426082','hex');
/** A file put on a card through the gate, as the description's editor sends it (#1719): its own bytes, its name in the upload header. */
async function upload(request:APIRequestContext,card:string,name:string,bytes:Buffer,type='image/png',prefix=addon) {
 const answer=await request.fetch(`${prefix}/api/cards/${card}/files`,{method:'POST',headers:{'content-type':type,'x-plan-board-upload':encodeURIComponent(name)},data:bytes});
 return {status:answer.status(),body:await answer.json().catch(()=>null)};
}

test('through the gate, a Plan card\'s description is kept as the Markdown written and reads back the same, and its images are the card\'s files, each an activity entry (#1373)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 const other=await signedIn(browser,'multi@example.com','/c/alder/home');
 const request=page.request;
 const manager='20000000-0000-0000-0000-000000000002';
 try {
  const board=(await call(request,'POST','boards',{name:'Briefs'})).body.id;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id;
  const card=(await call(request,'POST',`lists/${list}/cards`,{name:'Launch'})).body;
  expect(card.description).toBe('');
  const since=(await activity(request,board))[0].id;
  // An image pasted into the editor is the card's file, under the Add-on's own address, read from its own bytes, and
  // kept in the install's storage under the Company at its id, as an attachment is (#1719).
  const image=await upload(request,card.id,'cover.png',pixel);
  expect(image).toMatchObject({status:201,body:{name:'cover.png',type:'image/png',size:pixel.length}});
  expect(image.body.address).toBe(`files/${image.body.id}`);
  expect((await stored())).toContain(image.body.id);
  const served=await request.get(`${addon}/${image.body.address}`);
  expect(served.status()).toBe(200);
  expect(served.headers()).toMatchObject({'content-type':'image/png','x-content-type-options':'nosniff','content-security-policy':"sandbox; default-src 'none'; img-src 'self', frame-ancestors 'self'",
   'content-disposition':"inline; filename*=UTF-8''cover.png"});
  expect(Buffer.from(await served.body()).equals(pixel)).toBe(true);
  // What every slash command writes, a mention, an emoji and the image, kept exactly as written: line ends as \n, the
  // spaces and the blank lines a person typed.
  const written=['# Brief','## Goal  ','### Audience','','- **Bold** and _italic_ and `code`','  - nested','1. first','2. second','','> a quote',
   '```','const a = 1;','```','','---','',`Ask [@Marta](mention:${manager}) for a [link](https://example.com) 🎉`,'',`![cover.png](${image.body.address})`,'  '].join('\r\n');
  const kept=written.replace(/\r\n/g,'\n');
  expect((await call(request,'PATCH',`cards/${card.id}`,{description:written})).body.description).toBe(kept);
  let read=(await call(request,'GET',`boards/${board}`)).body;
  expect(read.lists[0].cards[0].description).toBe(kept);
  // The same again writes nothing; one of nothing but spaces is none; one past 16384 characters, or not text, is refused.
  await call(request,'PATCH',`cards/${card.id}`,{description:kept});
  expect((await call(request,'PATCH',`cards/${card.id}`,{description:'x'.repeat(16385)})).body).toEqual({error:'descriptionTooLong'});
  // Counted in characters, not bytes: one of emoji only is refused for its length, not its size.
  expect((await call(request,'PATCH',`cards/${card.id}`,{description:'🎉'.repeat(16385)})).body).toEqual({error:'descriptionTooLong'});
  expect((await call(request,'PATCH',`cards/${card.id}`,{description:7})).body).toEqual({error:'descriptionInvalid'});
  expect((await call(request,'PATCH',`cards/${card.id}`,{description:'A',name:'B'})).body).toEqual({error:'oneChange'});
  expect((await call(request,'PATCH',`cards/${card.id}`,{description:' \n\t '})).body.description).toBe('');
  expect((await call(request,'PATCH',`cards/${card.id}`,{description:kept})).body.description).toBe(kept);
  // An image is a PNG, JPEG, GIF or WebP read from its bytes, whatever it is called (each type in plan-board-addon.test.mjs);
  // a script dressed as one, an empty file or one past 10 MiB is refused.
  const svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  expect(await upload(request,card.id,'x.png',svg)).toEqual({status:415,body:{error:'imageOnly'}});
  expect(await upload(request,card.id,'empty.png',Buffer.alloc(0))).toEqual({status:400,body:{error:'fileEmpty'}});
  expect(await upload(request,card.id,'big.png',Buffer.concat([pixel,Buffer.alloc(10*1024*1024)]))).toEqual({status:413,body:{error:'fileTooLarge'}});
  const gif=await upload(request,card.id,'C:\\photos\\wave\n.gif',Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;','latin1'),'application/octet-stream');
  expect(gif).toMatchObject({status:201,body:{name:'wave.gif',type:'image/gif'}});
  // Each is an activity entry with before and after, by the person who made it.
  const entries=(await activity(request,board)).filter(entry=>entry.id>since).reverse();
  expect(entries.map(entry=>[entry.kind,entry.before,entry.after])).toEqual([
   ['card.file_added',null,{file:image.body.id,name:'cover.png',type:'image/png',size:pixel.length}],
   ['card.described',{description:''},{description:kept}],
   ['card.described',{description:kept},{description:''}],
   ['card.described',{description:''},{description:kept}],
   ['card.file_added',null,{file:gif.body.id,name:'wave.gif',type:'image/gif',size:14}],
  ]);
  for(const entry of entries) expect([entry.person.id,entry.card]).toEqual([reviewer,card.id]);
  // A list copied takes each card's description, its images copied as the new card's own files and named so in it; the
  // same id in a link to elsewhere is left as written.
  const linking=`${kept}\n[elsewhere](https://example.com/${image.body.address})`;
  await call(request,'PATCH',`cards/${card.id}`,{description:linking});
  const copied=(await call(request,'POST',`lists/${list}/copy`,{name:'Ideas again'})).body;
  await call(request,'PATCH',`cards/${card.id}`,{description:kept});
  const copy=/!\[cover\.png\]\((files\/[0-9a-f-]{36})\)/.exec(copied.cards[0].description)![1];
  expect(copy).not.toBe(image.body.address);
  expect(copied.cards[0].description).toBe(linking.replace(`](${image.body.address})`,`](${copy})`));
  expect(Buffer.from(await (await request.get(`${addon}/${copy}`)).body()).equals(pixel)).toBe(true);
  // A Viewer reads the description and its images, and changes neither.
  read=(await call(viewer.page.request,'GET',`boards/${board}`)).body;
  expect(read.lists[0].cards[0].description).toBe(kept);
  expect((await viewer.page.request.get(`${addon}/${image.body.address}`)).status()).toBe(200);
  expect(await call(viewer.page.request,'PATCH',`cards/${card.id}`,{description:'Mine'})).toEqual({status:403,body:{error:'readOnly'}});
  expect(await upload(viewer.page.request,card.id,'mine.png',pixel)).toEqual({status:403,body:{error:'readOnly'}});
  // A private board's images are the missing page to a Member of the Company who is not on it, and to another Company.
  await call(request,'PATCH',`boards/${board}`,{visibility:'private'});
  expect((await viewer.page.request.get(`${addon}/${image.body.address}`)).status()).toBe(404);
  await query(`insert into public.company_addons(company_id,addon,turned_on) values ('10000000-0000-0000-0000-000000000003','plan-board',true)
   on conflict (company_id,addon) do update set turned_on=true`);
  expect((await other.page.request.get(`/c/alder/plan/addon/${image.body.address}`)).status()).toBe(404);
  expect((await upload(other.page.request,card.id,'theirs.png',pixel,'image/png','/c/alder/plan/addon')).status).toBe(404);
  // A public board's images are read by anyone with its address, signed in or not, as the board is.
  await call(request,'PATCH',`boards/${board}`,{visibility:'public'});
  const signedOut=await browser.newContext();
  try {
   const outside=await signedOut.request.get(`${addon}/${image.body.address}`);
   expect(outside.status()).toBe(200);
   expect(Buffer.from(await outside.body()).equals(pixel)).toBe(true);
   expect((await signedOut.request.get(`${addon}/files/0b0a0000-0000-4000-8000-00000000dead`)).status()).toBe(404);
  } finally { await signedOut.close(); }
 } finally { await Promise.all([context.close(),viewer.context.close(),other.context.close()]); }
});

test('a Plan card\'s description images are kept in the install\'s storage: copied with their card as files of their own, deleted with their card or board, and those from before carried there (#1719)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 type Read={lists:Array<{id:string,cards:Array<{id:string,description:string}>}>};
 const imagesOf=(read:Read,list:string)=>read.lists.find(one=>one.id===list)!.cards.map(card=>/files\/([0-9a-f-]{36})/.exec(card.description)![1]);
 const bytesAt=async(id:string)=>Buffer.from(await (await request.get(`${addon}/files/${id}`)).body());
 try {
  const board=(await call(request,'POST','boards',{name:'Stored'})).body.id as string;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(request,'POST',`lists/${list}/cards`,{name:'Source'})).body.id as string;
  // Stored in the bucket under the Company, and nothing of it in the Add-on's schema but its row.
  const image=(await upload(request,card,'dot.png',pixel)).body as {id:string,address:string};
  expect((await stored())).toContain(image.id);
  expect((await laneRowsAsync(`select count(*)::int as n from information_schema.columns where table_schema='plan_board' and table_name='files' and column_name='bytes'`))).toEqual([{n:0}]);
  await call(request,'PATCH',`cards/${card}`,{description:`![dot.png](${image.address})`});
  // A card copied, then its list: each copy's image is a file of its own in the storage, the bucket's copy of the source's.
  const cardCopy=(await call(request,'POST',`cards/${card}/copy`,{name:'Copy',list,position:2**52,keep:[]})).body.id as string;
  const listCopy=(await call(request,'POST',`lists/${list}/copy`,{name:'Ideas again'})).body.id as string;
  const read=(await call(request,'GET',`boards/${board}`)).body as Read;
  const copiedOne=/files\/([0-9a-f-]{36})/.exec(read.lists.find(one=>one.id===list)!.cards.find(one=>one.id===cardCopy)!.description)![1];
  const copies=[copiedOne,...imagesOf(read,listCopy)];
  expect(new Set([image.id,...copies]).size).toBe(4);
  for(const copy of copies) expect((await bytesAt(copy)).equals(pixel)).toBe(true);
  await expect.poll(async()=>{ const files=await stored(); return copies.every(copy=>files.includes(copy)); },{timeout:20000}).toBe(true);
  await expect.poll(async ()=>(await laneRowsAsync(`select count(*)::int as n from public.plan_board_file_writes where company_id='${company}'`)),{timeout:20000}).toEqual([{n:0}]);
  // The source card deleted from the board's archive: its image is listed with it, and the worker deletes it alone;
  // every copy's image still shows.
  expect((await call(request,'PATCH',`cards/${card}`,{archived:true})).status).toBe(200);
  expect((await call(request,'POST',`boards/${board}/archived`,{act:'delete',cards:[card]})).body.cards).toEqual([card]);
  expect((await laneRowsAsync(`select count(*)::int as n from plan_board.files where id='${image.id}'`))).toEqual([{n:0}]);
  await expect.poll(async ()=>(await stored()),{timeout:20000}).not.toContain(image.id);
  expect((await stored())).toEqual(expect.arrayContaining(copies));
  for(const copy of copies) expect((await bytesAt(copy)).equals(pixel)).toBe(true);
  expect((await request.get(`${addon}/${image.address}`)).status()).toBe(404);
  // A copy made and its source deleted at once, as the worker may not have written the copy yet: the source is kept
  // until it has (plan_board_files_to_drop, supabase/tests/plan_board_file_drops.sql), and the copy shows throughout.
  const quick=(await call(request,'POST',`lists/${listCopy}/cards`,{name:'Quick'})).body.id as string;
  const quickImage=(await upload(request,quick,'dot.png',pixel)).body as {id:string,address:string};
  await call(request,'PATCH',`cards/${quick}`,{description:`![dot.png](${quickImage.address})`});
  const quickCopy=(await call(request,'POST',`cards/${quick}/copy`,{name:'Quick copy',list:listCopy,position:2**53,keep:[]})).body.id as string;
  await call(request,'PATCH',`cards/${quick}`,{archived:true});
  await call(request,'POST',`boards/${board}/archived`,{act:'delete',cards:[quick]});
  expect((await request.get(`${addon}/${quickImage.address}`)).status()).toBe(404);
  const quickRead=(await call(request,'GET',`boards/${board}`)).body as Read;
  const quickOwn=/files\/([0-9a-f-]{36})/.exec(quickRead.lists.find(one=>one.id===listCopy)!.cards.find(one=>one.id===quickCopy)!.description)![1];
  expect((await bytesAt(quickOwn)).equals(pixel)).toBe(true);
  await expect.poll(async ()=>(await stored()),{timeout:20000}).not.toContain(quickImage.id);
  expect((await stored())).toContain(quickOwn);
  expect((await bytesAt(quickOwn)).equals(pixel)).toBe(true);
  // A closed board deleted takes its cards' description images with it.
  expect((await call(request,'PATCH',`boards/${board}`,{closed:true})).status).toBe(200);
  expect((await call(request,'DELETE',`boards/${board}`)).status).toBe(200);
  await expect.poll(async()=>{ const files=await stored(); return copies.concat(quickOwn).filter(copy=>files.includes(copy)); },{timeout:20000}).toEqual([]);
  await expect.poll(async ()=>(await laneRowsAsync(`select count(*)::int as n from public.plan_board_file_drops where company_id='${company}' and not upload`)),{timeout:20000}).toEqual([{n:0}]);

  // An image put in a description before #1719 was bytes in the Add-on's schema: its migration handed each to the files
  // waiting to be written (0026_description_files.sql). It shows at once, and the worker carries it to the
  // storage, where it is read from after.
  const kept=(await call(request,'POST','boards',{name:'Before'})).body.id as string;
  const keptList=(await call(request,'POST',`boards/${kept}/lists`,{name:'Ideas'})).body.id as string;
  const keptCard=(await call(request,'POST',`lists/${keptList}/cards`,{name:'Old'})).body.id as string;
  const old='0b0a0000-0000-4000-8000-0000000017f9';
  await query(`insert into plan_board.files(id,company_id,board_id,card_id,name,type,size,added_by) values ('${old}','${company}','${kept}','${keptCard}','old.png','image/png',${pixel.length},'${reviewer}');
   insert into public.plan_board_file_writes(company_id,file,type,bytes) values ('${company}','${old}','image/png',decode('${pixel.toString('hex')}','hex'))`);
  await call(request,'PATCH',`cards/${keptCard}`,{description:`![old.png](files/${old})`});
  expect((await bytesAt(old)).equals(pixel)).toBe(true);
  await expect.poll(async ()=>(await stored()),{timeout:20000}).toContain(old);
  await expect.poll(async ()=>(await laneRowsAsync(`select count(*)::int as n from public.plan_board_file_writes where file='${old}'`)),{timeout:20000}).toEqual([{n:0}]);
  const carried=await request.get(`${addon}/files/${old}`);
  expect([carried.status(),carried.headers()['content-type']]).toEqual([200,'image/png']);
  expect(Buffer.from(await carried.body()).equals(pixel)).toBe(true);
  await call(request,'PATCH',`boards/${kept}`,{closed:true});
  await call(request,'DELETE',`boards/${kept}`);
  await expect.poll(async ()=>(await stored()),{timeout:20000}).not.toContain(old);
 } finally { await context.close(); }
});

// ---------- in the browser ----------
const inside=(page:Page)=>page.frameLocator('iframe');
/** A drag with the mouse from the middle of one element to a point, in steps, as a person drags. */
async function drag(page:Page,from:{x:number,y:number},to:{x:number,y:number}) {
 await page.mouse.move(from.x,from.y);
 await page.mouse.down();
 for(let step=1;step<=12;step++) await page.mouse.move(from.x+(to.x-from.x)*step/12,from.y+(to.y-from.y)*step/12);
 await page.mouse.up();
}
/**
 * A card carried with the mouse in two moves: down its own list to the height wanted, then across at that height. The
 * place it is dropped at is read once, at the end, so cards that shift under the pointer on the way do not move it.
 */
async function carry(page:Page,from:ReturnType<FrameLocator['locator']>,to:{x:number,y:number}) {
 const box=(await from.boundingBox())!;
 await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
 await page.mouse.down();
 await page.mouse.move(box.x+box.width/2,to.y);
 await page.mouse.move(to.x,to.y);
 await page.mouse.up();
}
const middle=async(locator:ReturnType<FrameLocator['locator']>)=>{ const box=(await locator.boundingBox())!; return {x:box.x+box.width/2,y:box.y+box.height/2,box}; };
const listNames=(board:FrameLocator)=>board.locator('.list .list-name').allTextContents();
const cardNames=(board:FrameLocator,list:string)=>board.locator('.list',{has:board.locator(`.list-name:text-is("${list}")`)}).locator('.card .card-title-text').allTextContents();
const scrollLeft=(board:FrameLocator)=>board.locator('#canvas').evaluate(canvas=>canvas.scrollLeft);

test(`a Member makes a board, its lists and its Plan cards, drags them, and moves sideways through it`,async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const board=inside(page);
 try {
  await expect(board.locator('html')).toHaveAttribute('lang','en');
  // Making a board.
  await board.locator('#create-board-button').click();
  await board.getByLabel(en.boardTitle).fill(`${en.planBoards} en`);
  await board.locator('form button.btn-block').click();
  await expect(board.getByRole('heading',{level:1,name:`${en.planBoards} en`})).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${frame}/b/[0-9a-f-]{36}$`));
  const boardId=page.url().split('/b/')[1];
  // Lists: Enter adds and keeps the composer open for the next; Escape closes it.
  await board.getByRole('button',{name:`+ ${en.addList}`}).click();
  const listName=board.getByRole('textbox',{name:en.listName});
  for(const name of ['Ideas','In progress','Done','Later']) { await listName.fill(name); await listName.press('Enter'); await expect(board.locator('.list-name',{hasText:name})).toBeVisible(); }
  await expect(listName).toBeFocused();
  await listName.press('Escape');
  await expect(board.getByRole('button',{name:`+ ${en.addAnotherList}`})).toBeVisible();
  expect(await listNames(board)).toEqual(['Ideas','In progress','Done','Later']);
  // The first list is on the left.
  const [first,second]=await Promise.all([0,1].map(index=>board.locator('.list').nth(index).boundingBox()));
  expect(first!.x<second!.x).toBe(true);
  // Renamed in place.
  await board.getByRole('button',{name:fill(en.renameList,'In progress')}).click();
  await board.getByRole('textbox',{name:en.listName}).fill('Doing');
  await board.getByRole('textbox',{name:en.listName}).press('Enter');
  await expect(board.getByRole('button',{name:fill(en.renameList,'Doing')})).toBeVisible();
  // Dragged by its head to the board's start: Done goes before Ideas.
  const done=await middle(board.locator('.list',{has:board.locator('.list-name:text-is("Done")')}).locator('.list-head'));
  const ideas=await middle(board.locator('.list',{has:board.locator('.list-name:text-is("Ideas")')}).locator('.list-head'));
  await drag(page,done,{x:ideas.box.x+10,y:ideas.y});
  await expect.poll(()=>listNames(board)).toEqual(['Done','Ideas','Doing','Later']);
  // Archived from its menu, and restored from Archived items.
  await board.getByRole('button',{name:fill(en.listActions,'Later')}).click();
  await board.getByRole('menuitem',{name:en.archiveList}).click();
  await expect.poll(()=>listNames(board)).toEqual(['Done','Ideas','Doing']);
  await board.getByRole('button',{name:en.boardMenu,exact:true}).click();
  await board.getByRole('button',{name:en.archivedItems,exact:true}).click();
  await board.getByRole('tab',{name:en.archivedLists}).click();
  await board.getByRole('button',{name:fill(en.restoreList,'Later')}).click();
  await expect(board.getByText(en.noArchivedLists)).toBeVisible();
  await board.getByRole('button',{name:en.close,exact:true}).click();
  await expect.poll(()=>listNames(board)).toEqual(['Done','Ideas','Doing','Later']);
  // Plan cards at the end of Ideas, Enter adding each and keeping the composer open; then one at its top.
  const ideasList=board.locator('.list',{has:board.locator('.list-name:text-is("Ideas")')});
  await ideasList.getByRole('button',{name:`+ ${en.addCard}`}).click();
  const cardName=ideasList.getByRole('textbox',{name:en.cardName});
  for(const name of ['One','Two','Three']) { await cardName.fill(name); await cardName.press('Enter'); await expect(ideasList.locator('.card',{hasText:name})).toBeVisible(); }
  await expect(cardName).toBeFocused();
  await cardName.press('Escape');
  await ideasList.getByRole('button',{name:fill(en.listActions,'Ideas')}).click();
  await board.getByRole('menuitem',{name:en.menuAddCard}).click();
  await ideasList.getByRole('textbox',{name:en.cardName}).fill('Zero');
  await ideasList.getByRole('textbox',{name:en.cardName}).press('Enter');
  // The top composer stays below the card just added.
  await ideasList.getByRole('textbox',{name:en.cardName}).fill('Half');
  await ideasList.getByRole('textbox',{name:en.cardName}).press('Enter');
  await ideasList.getByRole('textbox',{name:en.cardName}).press('Escape');
  await expect.poll(()=>cardNames(board,'Ideas')).toEqual(['Zero','Half','One','Two','Three']);
  // Three dropped between Zero and Half; Two dropped into Doing.
  const three=await middle(ideasList.locator('.card',{hasText:'Three'}));
  const half=await middle(ideasList.locator('.card',{hasText:'Half'}));
  await drag(page,three,{x:half.x,y:half.box.y+4});
  await expect.poll(()=>cardNames(board,'Ideas')).toEqual(['Zero','Three','Half','One','Two']);
  const two=await middle(ideasList.locator('.card',{hasText:'Two'}));
  const doing=await middle(board.locator('.list',{has:board.locator('.list-name:text-is("Doing")')}).locator('.cards'));
  await drag(page,two,doing);
  await expect.poll(()=>cardNames(board,'Doing')).toEqual(['Two']);
  // After a reload every change is where it was put.
  await expect.poll(async()=>(await activity(page.request,boardId)).map(entry=>entry.kind)).toEqual(['card.moved','card.moved',
   'card.created','card.created','card.created','card.created','card.created','list.restored','list.archived','list.moved','list.renamed',
   'list.created','list.created','list.created','list.created','board.created']);
  await page.reload();
  await expect(board.locator('.card',{hasText:'Two'})).toBeVisible();
  expect(await listNames(board)).toEqual(['Done','Ideas','Doing','Later']);
  expect(await cardNames(board,'Ideas')).toEqual(['Zero','Three','Half','One']);
  expect(await cardNames(board,'Doing')).toEqual(['Two']);
  await page.screenshot({path:test.info().outputPath(`plan-board-board-en.png`)});
  // The board is wider than its page: Shift and the wheel move it toward its end, and dragging its background moves it
  // the way the pointer goes. The point is the canvas's own top padding: empty of lists, and clear of the floating bar.
  const canvas=await middle(board.locator('#canvas'));
  const empty={x:canvas.x,y:canvas.box.y+5};
  await page.mouse.move(empty.x,empty.y);
  await page.keyboard.down('Shift');
  await page.mouse.wheel(0,300);
  await page.keyboard.up('Shift');
  const forward=1;
  await expect.poll(async()=>forward*await scrollLeft(board)).toBeGreaterThan(100);
  // Back at its start, the background dragged toward the board's start shows more of its end.
  await board.locator('#canvas').evaluate(canvas=>{ canvas.scrollLeft=0; });
  await drag(page,empty,{x:empty.x-forward*150,y:empty.y});
  await expect.poll(async()=>forward*await scrollLeft(board)).toBeGreaterThan(100);
 } finally {
  await context.close();
 }
});

// #1908: a card typed in a composer is on the list at once, and a card dropped beside it while its add waits may take it
// as a neighbour. Its add refused, the dropped card stands among the saved cards in the order the person made.
test('a card dropped beside a card whose add is then refused is saved among the saved cards, in the order the person made (#1908)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const board=inside(page);
  const boardId=(await call(request,'POST','boards',{name:'Refused beside'})).body.id;
  const ideas=(await call(request,'POST',`boards/${boardId}/lists`,{name:'Ideas'})).body.id;
  for(const name of ['A','B']) await call(request,'POST',`lists/${ideas}/cards`,{name});
  await page.goto(`${frame}/b/${boardId}`);
  await expect.poll(()=>cardNames(board,'Ideas')).toEqual(['A','B']);
  const list=board.locator('.list',{has:board.locator('.list-name:text-is("Ideas")')});
  // X is typed in the list's composer: on the page at once, its add held, then refused.
  let release=()=>{};
  const holding=new Promise<void>(resolve=>{ release=resolve; });
  await context.route(`**/plan/addon/api/lists/${ideas}/cards`,async route=>{ await holding; await route.fulfill({status:500,json:{error:'failed'}}); });
  await list.getByRole('button',{name:`+ ${en.addCard}`}).click();
  await list.getByRole('textbox',{name:en.cardName}).fill('X');
  await list.getByRole('textbox',{name:en.cardName}).press('Enter');
  await expect.poll(()=>cardNames(board,'Ideas')).toEqual(['A','B','X']);
  await list.getByRole('textbox',{name:en.cardName}).press('Escape');
  // B dropped below X, at the end, while X's add waits.
  const x=await middle(list.locator('.card',{hasText:'X'}));
  await drag(page,await middle(list.locator('.card',{hasText:'B'})),{x:x.x,y:x.box.y+x.box.height-4});
  await expect.poll(()=>cardNames(board,'Ideas')).toEqual(['A','X','B']);
  // The add refused: B stands after A, the nearest saved card, not at the list's start.
  release();
  await expect.poll(async()=>(await call(request,'GET',`boards/${boardId}`)).body.lists[0].cards.map((one:{name:string})=>one.name),{timeout:15000}).toEqual(['A','B']);
  await expect.poll(()=>cardNames(board,'Ideas')).toEqual(['A','B']);
 } finally { await context.close(); }
});

// #1908: a neighbour whose own move was refused kept the place the page gave it, its saved position elsewhere, so a move
// made after it could land between two positions no longer next to each other. A refused move puts the card back where
// its saved position places it, and a card that left the list anchors nothing.
test('a card move refused puts the card back by its saved position, and a move made after it is saved among the saved cards in the order the person made (#1908)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const board=inside(page);
  const boardId=(await call(request,'POST','boards',{name:'Refused moves'})).body.id;
  const ideas=(await call(request,'POST',`boards/${boardId}/lists`,{name:'Ideas'})).body.id;
  const doing=(await call(request,'POST',`boards/${boardId}/lists`,{name:'Doing'})).body.id;
  const a=(await call(request,'POST',`lists/${ideas}/cards`,{name:'A'})).body.id;
  await call(request,'POST',`lists/${ideas}/cards`,{name:'B'});
  const first=(await call(request,'POST',`lists/${doing}/cards`,{name:'X'})).body;
  const far=(await call(request,'POST',`lists/${doing}/cards`,{name:'Y'})).body;
  // Y stands far past X, so a card dropped at Doing's end cannot land between them by accident.
  await call(request,'PATCH',`cards/${far.id}`,{position:first.position+5*16384});
  await page.goto(`${frame}/b/${boardId}`);
  const ideasList=board.locator('.list',{has:board.locator('.list-name:text-is("Ideas")')});
  const doingList=board.locator('.list',{has:board.locator('.list-name:text-is("Doing")')});
  await expect.poll(()=>cardNames(board,'Doing')).toEqual(['X','Y']);
  // P typed in Doing's composer, its add held; A dropped before it, its move held; B dropped at Doing's end.
  let releaseAdd=()=>{},releaseMove=()=>{};
  const addHeld=new Promise<void>(resolve=>{ releaseAdd=resolve; });
  const moveHeld=new Promise<void>(resolve=>{ releaseMove=resolve; });
  await context.route(`**/plan/addon/api/lists/${doing}/cards`,async route=>{ await addHeld; await route.fulfill({status:500,json:{error:'failed'}}); });
  await context.route(`**/plan/addon/api/cards/${a}`,async route=>{ await moveHeld; await route.fulfill({status:500,json:{error:'failed'}}); });
  await doingList.getByRole('button',{name:`+ ${en.addCard}`}).click();
  await doingList.getByRole('textbox',{name:en.cardName}).fill('P');
  await doingList.getByRole('textbox',{name:en.cardName}).press('Enter');
  await expect.poll(()=>cardNames(board,'Doing')).toEqual(['X','Y','P']);
  await doingList.getByRole('textbox',{name:en.cardName}).press('Escape');
  const p=await middle(doingList.locator('.card',{hasText:'P'}));
  await carry(page,ideasList.locator('.card',{hasText:'A'}),{x:p.x,y:p.box.y+4});
  await expect.poll(()=>cardNames(board,'Doing')).toEqual(['X','Y','A','P']);
  const below=await middle(doingList.locator('.card',{hasText:'P'}));
  await carry(page,ideasList.locator('.card',{hasText:'B'}),{x:below.x,y:below.box.y+below.box.height-4});
  await expect.poll(()=>cardNames(board,'Doing')).toEqual(['X','Y','A','P','B']);
  // Both refused: A goes back to Ideas and B stands after Y, Doing's saved cards, not after A's old position.
  releaseAdd(); releaseMove();
  await expect.poll(async()=>(await call(request,'GET',`boards/${boardId}`)).body.lists.map((list:{name:string,cards:{name:string}[]})=>[list.name,list.cards.map(card=>card.name)]),{timeout:15000})
   .toEqual([['Ideas',['A']],['Doing',['X','Y','B']]]);
  await expect.poll(()=>cardNames(board,'Ideas')).toEqual(['A']);
  await expect.poll(()=>cardNames(board,'Doing')).toEqual(['X','Y','B']);
 } finally { await context.close(); }
});

// #1908, the same-list case: a neighbour whose own move was refused is put back, and a later move does not take its old
// place as an anchor; it uses the saved card the neighbour now stands after.
test('a card moved after one whose own move was refused is saved among the saved cards in the order the person made (#1908)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const board=inside(page);
  const boardId=(await call(request,'POST','boards',{name:'Refused within'})).body.id;
  const ideas=(await call(request,'POST',`boards/${boardId}/lists`,{name:'Ideas'})).body.id;
  const cards:Record<string,string>={};
  for(const name of ['A','B','C','D']) cards[name]=(await call(request,'POST',`lists/${ideas}/cards`,{name})).body.id;
  await page.goto(`${frame}/b/${boardId}`);
  const list=board.locator('.list',{has:board.locator('.list-name:text-is("Ideas")')});
  await expect.poll(()=>cardNames(board,'Ideas')).toEqual(['A','B','C','D']);
  let release=()=>{};
  const holding=new Promise<void>(resolve=>{ release=resolve; });
  await context.route(`**/plan/addon/api/cards/${cards.A}`,async route=>{ await holding; await route.fulfill({status:500,json:{error:'failed'}}); });
  // A dropped between C and D, its move held and refused; then B dropped between A and D.
  const d=await middle(list.locator('.card',{hasText:'D'}));
  await drag(page,await middle(list.locator('.card',{hasText:'A'})),{x:d.x,y:d.box.y+4});
  await expect.poll(()=>cardNames(board,'Ideas')).toEqual(['B','C','A','D']);
  const end=await middle(list.locator('.card',{hasText:'D'}));
  await drag(page,await middle(list.locator('.card',{hasText:'B'})),{x:end.x,y:end.box.y+4});
  await expect.poll(()=>cardNames(board,'Ideas')).toEqual(['C','A','B','D']);
  // A's move refused: A is back where it was saved, and B stands after C, where the person sees it, not between A and D.
  release();
  await expect.poll(async()=>(await call(request,'GET',`boards/${boardId}`)).body.lists[0].cards.map((one:{name:string})=>one.name),{timeout:15000}).toEqual(['A','C','B','D']);
  await expect.poll(()=>cardNames(board,'Ideas')).toEqual(['A','C','B','D']);
 } finally { await context.close(); }
});

// #1908: an older move refused after a newer one of the same card must not put the card back over the newer placement, or
// the page shows it in two lists until the board is read again.
test('an older refused move does not put a card back over a newer move of it, and the page shows the card once (#1908)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const board=inside(page);
  const boardId=(await call(request,'POST','boards',{name:'Older refused move'})).body.id;
  const lists:Record<string,string>={};
  for(const name of ['Ideas','Doing','Later']) lists[name]=(await call(request,'POST',`boards/${boardId}/lists`,{name})).body.id;
  const card=(await call(request,'POST',`lists/${lists.Doing}/cards`,{name:'Y'})).body.id;
  await page.goto(`${frame}/b/${boardId}`);
  const listNamed=(name:string)=>board.locator('.list',{has:board.locator(`.list-name:text-is("${name}")`)});
  await expect.poll(()=>cardNames(board,'Doing')).toEqual(['Y']);
  let releaseMove=()=>{}, releaseNext=()=>{};
  const moveHeld=new Promise<void>(resolve=>{ releaseMove=resolve; });
  const nextHeld=new Promise<void>(resolve=>{ releaseNext=resolve; });
  let asked=0;
  await context.route(`**/plan/addon/api/cards/${card}`,async route=>{
   asked++;
   if(asked===1) { await moveHeld; await route.fulfill({status:500,json:{error:'failed'}}); }
   else { await nextHeld; await route.continue(); }
  });
  // Y moved Doing to Ideas, its answer held; then Ideas to Later.
  const ideas=await middle(listNamed('Ideas').locator('.cards'));
  await drag(page,await middle(listNamed('Doing').locator('.card',{hasText:'Y'})),{x:ideas.x,y:ideas.y});
  await expect.poll(()=>cardNames(board,'Ideas')).toEqual(['Y']);
  const later=await middle(listNamed('Later').locator('.cards'));
  await drag(page,await middle(listNamed('Ideas').locator('.card',{hasText:'Y'})),{x:later.x,y:later.y});
  await expect.poll(()=>cardNames(board,'Later')).toEqual(['Y']);
  // The older move refused: Y stays where the newer move shows it, once, and does not come back to Doing.
  releaseMove();
  await expect(board.locator('#status')).toHaveText(en.saveFailed);
  // A refused save is seen, not only read out: the screen alone would show a card that went back by itself.
  await expect(board.locator('#status')).toBeInViewport({ratio:1});
  await expect.poll(()=>cardNames(board,'Doing')).toEqual([]);
  await expect.poll(()=>cardNames(board,'Later')).toEqual(['Y']);
  // The newer move saved: Y is in Later, on the store and on the page read again.
  releaseNext();
  await expect.poll(async()=>(await call(request,'GET',`boards/${boardId}`)).body.lists.map((list:{name:string,cards:{name:string}[]})=>[list.name,list.cards.map(one=>one.name)]),{timeout:15000})
   .toEqual([['Ideas',[]],['Doing',[]],['Later',['Y']]]);
  await expect.poll(()=>cardNames(board,'Later')).toEqual(['Y']);
  await expect.poll(()=>cardNames(board,'Doing')).toEqual([]);
 } finally { await context.close(); }
});

// #2279: every add or move placed among the page's cards works its position out when its write's turn comes, from the
// nearest neighbours saved by then. P is typed after A in Ideas, between A and B, and its add is held at the browser, then
// refused: P has no saved position, so a write placed after it must stand between A and B, the saved cards around it.
type Held={page:Page,request:APIRequestContext,board:FrameLocator,boardId:string,ids:Record<string,string>,
 listNamed:(name:string)=>ReturnType<FrameLocator['locator']>,front:(name:string)=>ReturnType<FrameLocator['locator']>,refuse:()=>void,saved:(list:string)=>Promise<string[]>};
async function pendingAfterA(browser:Browser,title:string,work:(held:Held)=>Promise<void>,{positions=false}={}) {
 const context=await browser.newContext({viewport:{width:1280,height:900},permissions:['clipboard-read','clipboard-write']});
 const page=await context.newPage();
 try {
  await signIn(page,'reviewer@example.com',frame);
  const request=page.request, board=inside(page);
  const boardId=(await call(request,'POST','boards',{name:title})).body.id as string;
  const ideas=(await call(request,'POST',`boards/${boardId}/lists`,{name:'Ideas'})).body.id as string;
  const doing=(await call(request,'POST',`boards/${boardId}/lists`,{name:'Doing'})).body.id as string;
  const ids:Record<string,string>={};
  for(const name of ['A','B']) ids[name]=(await call(request,'POST',`lists/${ideas}/cards`,{name})).body.id;
  for(const name of ['M1','M2']) ids[name]=(await call(request,'POST',`lists/${doing}/cards`,{name})).body.id;
  await page.goto(`${frame}/b/${boardId}`);
  const listNamed=(name:string)=>board.locator('.list',{has:board.locator(`.list-name:text-is("${name}")`)});
  const front=(name:string)=>board.locator('.card',{has:board.locator(`.card-title-text:text-is("${name}")`)});
  await expect.poll(()=>cardNames(board,'Ideas')).toEqual(['A','B']);
  let release=()=>{}, asked=0;
  const holding=new Promise<void>(resolve=>{ release=resolve; });
  await context.route(`**/plan/addon/api/lists/${ideas}/cards`,async route=>{
   asked++;
   if(asked===1) { await holding; await route.fulfill({status:500,json:{error:'failed'}}); }
   else await route.continue();
  });
  // P is typed after A (the N key opens the composer under the card in focus); its add is held.
  await front('A').focus();
  await page.keyboard.press('n');
  await listNamed('Ideas').getByRole('textbox',{name:en.cardName}).fill('P');
  await listNamed('Ideas').getByRole('textbox',{name:en.cardName}).press('Enter');
  await expect.poll(()=>cardNames(board,'Ideas')).toEqual(['A','P','B']);
  const saved=async(list:string)=>((await call(request,'GET',`boards/${boardId}`)).body.lists as {name:string,cards:{name:string}[]}[]).find(one=>one.name===list)!.cards.map(card=>card.name);
  await work({page,request,board,boardId,ids,listNamed,front,refuse:release,saved});
 } finally { await context.close(); }
}
/** The place of a card's form (Move, Copy, Mirror) set to Ideas and its third position: after P, before B. */
async function afterP(form:ReturnType<FrameLocator['locator']>) {
 await form.getByRole('combobox',{name:en.list}).selectOption({label:'Ideas'});
 await form.getByRole('combobox',{name:en.position}).selectOption({label:'3'});
}

test('a card typed in the composer after a card whose add is then refused is saved among the saved cards, in the order the person made (#2279)',async({browser})=>{
 await pendingAfterA(browser,'Composer beside pending',async({board,listNamed,refuse,saved})=>{
  // Z is typed after P, whose add is held: P is Z's neighbour on the page, and no saved card.
  await listNamed('Ideas').getByRole('textbox',{name:en.cardName}).fill('Z');
  await listNamed('Ideas').getByRole('textbox',{name:en.cardName}).press('Enter');
  await expect.poll(()=>cardNames(board,'Ideas')).toEqual(['A','P','Z','B']);
  await listNamed('Ideas').getByRole('textbox',{name:en.cardName}).press('Escape');
  refuse();
  await expect.poll(()=>saved('Ideas'),{timeout:15000}).toEqual(['A','Z','B']);
  await expect.poll(()=>cardNames(board,'Ideas')).toEqual(['A','Z','B']);
 });
});

test('a card moved from its Move form after a card whose add is then refused is saved among the saved cards, in the order the person made (#2279)',async({browser})=>{
 await pendingAfterA(browser,'Move form beside pending',async({board,listNamed,front,refuse,saved})=>{
  await listNamed('Ideas').getByRole('textbox',{name:en.cardName}).press('Escape');
  await front('M1').click();
  const open=board.getByRole('dialog',{name:'M1'});
  await open.getByRole('button',{name:fill(en.moveFromList,'Doing')}).click();
  const moving=open.getByRole('dialog',{name:en.moveCard});
  await afterP(moving);
  await moving.getByRole('button',{name:en.move,exact:true}).click();
  await expect.poll(()=>cardNames(board,'Ideas')).toEqual(['A','P','M1','B']);
  refuse();
  await expect.poll(()=>saved('Ideas'),{timeout:15000}).toEqual(['A','M1','B']);
  await expect.poll(()=>cardNames(board,'Ideas')).toEqual(['A','M1','B']);
 });
});

test('a card copied from its form after a card whose add is then refused is saved among the saved cards, in the order the person made (#2279)',async({browser})=>{
 await pendingAfterA(browser,'Copy beside pending',async({board,listNamed,front,refuse,saved})=>{
  await listNamed('Ideas').getByRole('textbox',{name:en.cardName}).press('Escape');
  await front('M1').click();
  const open=board.getByRole('dialog',{name:'M1'});
  await open.getByRole('button',{name:en.actions,exact:true}).click();
  await open.getByRole('button',{name:en.copyAction}).click();
  const copying=open.getByRole('dialog',{name:en.copyCard});
  await copying.getByRole('textbox',{name:en.cardTitle}).fill('Copy');
  await afterP(copying);
  await copying.getByRole('button',{name:en.copyCardButton}).click();
  refuse();
  await expect.poll(()=>saved('Ideas'),{timeout:15000}).toEqual(['A','Copy','B']);
  await expect.poll(()=>cardNames(board,'Ideas')).toEqual(['A','Copy','B']);
 });
});

test('a card mirrored from its form after a card whose add is then refused is saved among the saved cards, in the order the person made (#2279)',async({browser})=>{
 await pendingAfterA(browser,'Mirror beside pending',async({board,listNamed,front,refuse,request,boardId,ids})=>{
  await listNamed('Ideas').getByRole('textbox',{name:en.cardName}).press('Escape');
  await front('M1').click();
  const open=board.getByRole('dialog',{name:'M1'});
  await open.getByRole('button',{name:en.actions,exact:true}).click();
  await open.getByRole('button',{name:en.mirrorAction}).click();
  const mirroring=open.getByRole('dialog',{name:en.mirrorCard});
  await afterP(mirroring);
  await mirroring.getByRole('button',{name:en.mirrorButton}).click();
  refuse();
  const ideasOf=async()=>(((await call(request,'GET',`boards/${boardId}`)).body.lists as {name:string,cards:{id:string,mirrorOf:string|null}[]}[]).find(one=>one.name==='Ideas')!.cards.map(card=>card.mirrorOf?'mirror':card.id===ids.A?'A':'B'));
  await expect.poll(ideasOf,{timeout:15000}).toEqual(['A','mirror','B']);
 });
});

test('the cards of the selection moved from its panel after a card whose add is then refused are saved among the saved cards, in the order the person made (#2279)',async({browser})=>{
 await pendingAfterA(browser,'Selection beside pending',async({board,listNamed,front,refuse,saved})=>{
  await listNamed('Ideas').getByRole('textbox',{name:en.cardName}).press('Escape');
  for(const name of ['M1','M2']) await front(name).click({modifiers:['Shift']});
  const bar=board.getByRole('region',{name:fill(en.selectedCount,'2')});
  await bar.getByRole('button',{name:en.moveAction,exact:true}).click();
  const panel=bar.getByRole('dialog',{name:en.bulkMoveTitle});
  await afterP(panel);
  await panel.getByRole('button',{name:en.move,exact:true}).click();
  refuse();
  await expect(board.locator('#status')).toHaveText(fill(en.bulkMoved,'2'),{timeout:15000});
  await expect.poll(()=>saved('Ideas')).toEqual(['A','M1','M2','B']);
  await expect.poll(()=>cardNames(board,'Ideas')).toEqual(['A','M1','M2','B']);
 });
});

test('a card pasted at the end of a list after a card whose add is then refused is saved after the saved cards (#2279)',async({browser})=>{
 // The saved cards are far past where no neighbour at all would put a card, so one that took the pending card as its
 // neighbour would land before them.
 await pendingAfterA(browser,'Paste beside pending',async({page,board,request,ids,listNamed,front,refuse,saved})=>{
  await call(request,'PATCH',`cards/${ids.A}`,{position:2**47+5*16384});
  await call(request,'PATCH',`cards/${ids.B}`,{position:2**47+6*16384});
  await listNamed('Ideas').getByRole('textbox',{name:en.cardName}).press('Escape');
  // Z is typed at the end of Ideas, after B: its add waits behind P's.
  await listNamed('Ideas').getByRole('button',{name:`+ ${en.addCard}`}).click();
  await listNamed('Ideas').getByRole('textbox',{name:en.cardName}).fill('Z');
  await listNamed('Ideas').getByRole('textbox',{name:en.cardName}).press('Enter');
  await expect.poll(()=>cardNames(board,'Ideas')).toEqual(['A','P','B','Z']);
  await listNamed('Ideas').getByRole('textbox',{name:en.cardName}).press('Escape');
  // M1 is copied and pasted at the end of Ideas, whose last card is Z, still being added.
  await front('M1').hover();
  await page.keyboard.press('Control+c');
  await expect(board.locator('#status')).toHaveText(en.cardCopied);
  // What the board shows by itself, or needs no word, is only read out.
  await expect(board.locator('#status')).not.toBeInViewport();
  await listNamed('Ideas').locator('.list-head').hover();
  await page.keyboard.press('Control+v');
  refuse();
  await expect.poll(()=>saved('Ideas'),{timeout:15000}).toEqual(['A','B','Z','M1']);
  await expect.poll(()=>cardNames(board,'Ideas')).toEqual(['A','B','Z','M1']);
 });
});

test('a card move refused from the Move form puts the card back, and a card moved after it is saved among the saved cards (#2279)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const board=inside(page);
  const boardId=(await call(request,'POST','boards',{name:'Refused Move form'})).body.id as string;
  const ideas=(await call(request,'POST',`boards/${boardId}/lists`,{name:'Ideas'})).body.id as string;
  const doing=(await call(request,'POST',`boards/${boardId}/lists`,{name:'Doing'})).body.id as string;
  const ids:Record<string,string>={};
  for(const name of ['A','B']) ids[name]=(await call(request,'POST',`lists/${ideas}/cards`,{name})).body.id;
  for(const name of ['M1','M2']) ids[name]=(await call(request,'POST',`lists/${doing}/cards`,{name})).body.id;
  // M1's saved position is far past B's: a move that took M1 as a neighbour after its move was refused would land past B.
  await call(request,'PATCH',`cards/${ids.M1}`,{position:2**47+20*16384});
  await page.goto(`${frame}/b/${boardId}`);
  const front=(name:string)=>board.locator('.card',{has:board.locator(`.card-title-text:text-is("${name}")`)});
  await expect.poll(()=>cardNames(board,'Doing')).toEqual(['M2','M1']);
  let release=()=>{};
  const holding=new Promise<void>(resolve=>{ release=resolve; });
  await context.route(`**/plan/addon/api/cards/${ids.M1}`,async route=>{ await holding; await route.fulfill({status:500,json:{error:'failed'}}); });
  const moveTo=async(name:string,place:string)=>{
   await front(name).click();
   const open=board.getByRole('dialog',{name});
   await open.getByRole('button',{name:fill(en.moveFromList,'Doing')}).click();
   const moving=open.getByRole('dialog',{name:en.moveCard});
   await moving.getByRole('combobox',{name:en.list}).selectOption({label:'Ideas'});
   await moving.getByRole('combobox',{name:en.position}).selectOption({label:place});
   await moving.getByRole('button',{name:en.move,exact:true}).click();
   await page.keyboard.press('Escape');
   await expect(open).toBeHidden();
  };
  // M1 between A and B, its answer held; then M2 right after M1.
  await moveTo('M1','2');
  await expect.poll(()=>cardNames(board,'Ideas')).toEqual(['A','M1','B']);
  await moveTo('M2','3');
  await expect.poll(()=>cardNames(board,'Ideas')).toEqual(['A','M1','M2','B']);
  release();
  const saved=async(list:string)=>((await call(request,'GET',`boards/${boardId}`)).body.lists as {name:string,cards:{name:string}[]}[]).find(one=>one.name===list)!.cards.map(card=>card.name);
  await expect.poll(()=>saved('Ideas'),{timeout:15000}).toEqual(['A','M2','B']);
  await expect.poll(()=>saved('Doing')).toEqual(['M1']);
  await expect.poll(()=>cardNames(board,'Doing')).toEqual(['M1']);
  await expect.poll(()=>cardNames(board,'Ideas')).toEqual(['A','M2','B']);
 } finally { await context.close(); }
});

test(`a Member opens a Plan card at its own address and sets its title, list, members, labels and dates (#1372)`,async({browser})=>{
 const context=await browser.newContext({viewport:{width:1280,height:900},timezoneId:'Africa/Cairo'});
 const page=await context.newPage();
 await signIn(page,'reviewer@example.com',frame);
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:`Open card en`})).body.id;
  const ideas=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id;
  await call(request,'POST',`boards/${board}/lists`,{name:'Doing'});
  const cards:Record<string,string>={};
  for(const name of ['One','Two','Three']) cards[name]=(await call(request,'POST',`lists/${ideas}/cards`,{name})).body.id;
  await page.goto(`${frame}/b/${board}`);
  const inner=inside(page);
  await expect(inner.locator('html')).toHaveAttribute('lang','en');
  // A card front opens the card at its own address.
  await inner.locator(`[data-card="${cards.Two}"]`).click();
  const card=inner.getByRole('dialog',{name:'Two'});
  await expect(card).toBeVisible();
  await expect(page).toHaveURL(`${frame}/c/${cards.Two}`);
  // The title, edited in place: Enter saves it, and the card front shows it.
  await card.getByRole('textbox',{name:en.cardTitle}).fill('Two drafts');
  await card.getByRole('textbox',{name:en.cardTitle}).press('Enter');
  await expect(inner.locator(`[data-card="${cards.Two}"]`)).toHaveText('Two drafts');
  // The arrow keys go to the next and the previous card of its list.
  await page.keyboard.press('ArrowDown');
  await expect(page).toHaveURL(`${frame}/c/${cards.Three}`);
  await expect(inner.getByRole('dialog',{name:'Three'})).toBeVisible();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(page).toHaveURL(`${frame}/c/${cards.One}`);
  await page.keyboard.press('ArrowDown');
  // Sideways, the arrow toward the end of the line is next.
  const [next,previous]=['ArrowRight','ArrowLeft'];
  await page.keyboard.press(next);
  await expect(page).toHaveURL(`${frame}/c/${cards.Three}`);
  await page.keyboard.press(previous);
  await expect(page).toHaveURL(`${frame}/c/${cards.Two}`);
  const open=inner.getByRole('dialog',{name:'Two drafts'});
  await expect(open).toBeVisible();
  // The arrows walk in place of the card's address: the browser's back closes the card, and forward opens it again.
  await page.goBack();
  await expect(open).toHaveCount(0);
  await expect(page).toHaveURL(`${frame}/b/${board}`);
  await page.goForward();
  await expect(open).toBeVisible();
  // Open full puts the board behind it out of reach, the side peek leaves it in use (#5170), and Tab and Shift+Tab go
  // round the card's own controls.
  await open.getByRole('button',{name:en.openFull}).click();
  await expect(inner.locator('#canvas')).toHaveJSProperty('inert',true);
  await open.getByRole('button',{name:en.sidePeek}).click();
  await expect(inner.locator('#canvas')).toHaveJSProperty('inert',false);
  await open.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(open.locator(':focus')).toHaveCount(1);
  await page.keyboard.press('Tab');
  await expect(open.getByRole('button',{name:fill(en.moveFromList,'Ideas')})).toBeFocused();
  await open.focus();
  // Space joins the card; the Members popover adds another and the face removes them.
  await page.keyboard.press(' ');
  await open.getByRole('button',{name:en.cardAdd,exact:true}).click();
  await expect(open.getByRole('button',{name:en.leave})).toBeVisible();
  await open.getByRole('dialog',{name:en.addToCard}).getByRole('button',{name:en.members,exact:true}).click();
  await open.getByRole('searchbox',{name:en.searchMembers}).fill('Marta');
  await open.getByRole('button',{name:'Marta'}).click();
  await expect(open.getByRole('button',{name:fill(en.removeCardMember,'Marta')})).toBeVisible();
  await page.keyboard.press('Escape');
  await open.getByRole('button',{name:fill(en.removeCardMember,'Marta')}).click();
  await expect(open.getByRole('button',{name:fill(en.removeCardMember,'Marta')})).toHaveCount(0);
  await expect(open.getByRole('button',{name:fill(en.removeCardMember,'Rita')})).toBeVisible();
  // Labels: the board's six unnamed ones, one picked; a new one made with a name and a colour, then changed.
  await open.getByRole('button',{name:en.addLabels}).click();
  const labels=open.getByRole('dialog',{name:en.labels});
  await expect(labels.locator('.picks').getByRole('checkbox')).toHaveCount(6);
  await labels.getByRole('checkbox',{name:en.hueGreen}).check();
  await labels.getByRole('button',{name:en.createLabel}).click();
  await open.getByRole('textbox',{name:en.labelTitle,exact:true}).fill('Video');
  await open.getByRole('radio',{name:fill(en.shadeBold,en.hueSky)}).click();
  await open.getByRole('button',{name:en.create,exact:true}).click();
  await expect(labels.getByRole('checkbox',{name:'Video'})).toBeChecked();
  await labels.getByRole('searchbox',{name:en.searchLabels}).fill('vid');
  await expect(labels.locator('.picks').getByRole('checkbox')).toHaveCount(1);
  await labels.getByRole('button',{name:fill(en.editLabel,'Video')}).click();
  // Its name is chosen whole, so the new one is typed over it (#5218).
  await expect(open.getByRole('textbox',{name:en.labelTitle,exact:true})).toBeFocused();
  await open.getByRole('textbox',{name:en.labelTitle,exact:true}).pressSequentially('Videos');
  await open.getByRole('radio',{name:fill(en.shadeSubtle,en.huePink)}).click();
  await open.getByRole('button',{name:en.save}).click();
  await expect(labels.getByRole('checkbox',{name:'Videos'})).toBeChecked();
  // Colour-blind mode: every label carries its hue's pattern, and it stays the person's after a reload.
  await labels.getByRole('checkbox',{name:en.colourBlind}).check();
  await expect(inner.locator('#board')).toHaveClass(/colour-blind/);
  await labels.getByRole('button',{name:en.close}).click();
  const chips=open.locator('.chip.label');
  await expect(chips).toHaveCount(2);
  // The change of mode may have the card drawn again: the chip that stands now is read, never one just replaced (#5395).
  await expect(chips.first()).toHaveCSS('background-image',/gradient/);
  // Dates: a start, a due date and time, a weekly repeat and a reminder a day before.
  await open.getByRole('button',{name:en.cardAdd,exact:true}).click();
  await open.getByRole('button',{name:en.dates,exact:true}).click();
  const dates=open.getByRole('dialog',{name:en.dates});
  await dates.getByRole('checkbox',{name:en.startDate,exact:true}).check();
  await dates.getByLabel(en.startDateDay).fill('2027-01-04');
  await dates.getByRole('checkbox',{name:en.dueDate,exact:true}).check();
  await dates.getByLabel(en.dueDateDay).fill('2027-01-07');
  await dates.getByLabel(en.dueDateTime).fill('10:30');
  await dates.getByRole('combobox',{name:en.repeat}).selectOption({label:en.repeatWeekly});
  await dates.getByRole('combobox',{name:en.setReminder}).selectOption({label:en.reminderDay});
  await dates.getByRole('button',{name:en.save}).click();
  await expect(open.getByText(en.repeatWeekly)).toBeVisible();
  await expect(open.getByText(en.reminderDay)).toBeVisible();
  await expect.poll(async()=>(await call(request,'GET',`boards/${board}`)).body.lists[0].cards[1]).toMatchObject({
   start:'2027-01-03T22:00:00.000Z',due:'2027-01-07T08:30:00.000Z',repeat:'weekly',reminder:1440,members:[reviewer]});
  // Marked done, the weekly card's due date moves on a week. Clicked once, as a person does: the mark does not stay, as
  // the card is not left done (its next due date is not), so `check()` would click again until it saw it checked.
  const marked=page.waitForResponse(answer=>answer.request().method()==='PATCH'&&answer.url().endsWith(`/cards/${cards.Two}`));
  await open.getByRole('checkbox',{name:en.markDueComplete}).click();
  await marked;
  await expect.poll(async()=>(await call(request,'GET',`boards/${board}`)).body.lists[0].cards[1].due).toBe('2027-01-14T08:30:00.000Z');
  // Moved by pressing its list's name: to Doing.
  await open.getByRole('button',{name:fill(en.moveFromList,'Ideas')}).click();
  await open.getByRole('combobox',{name:en.list}).selectOption({label:'Doing'});
  await open.getByRole('dialog',{name:en.moveCard}).getByRole('button',{name:en.move,exact:true}).click();
  await expect(open.getByRole('button',{name:fill(en.moveFromList,'Doing')})).toBeVisible();
  await expect.poll(()=>cardNames(inner,'Doing')).toEqual(['Two drafts']);
  await page.screenshot({path:test.info().outputPath(`plan-board-open-card-en.png`)});
  // Escape closes it, back to the board's address; the browser's back opens it again.
  await page.keyboard.press('Escape');
  await expect(open).toHaveCount(0);
  await expect(page).toHaveURL(`${frame}/b/${board}`);
  await expect(inner.locator(`[data-card="${cards.Two}"]`)).toBeFocused();
  await page.goBack();
  await expect(inner.getByRole('dialog',{name:'Two drafts'})).toBeVisible();
  // A shared link opens the card for anyone who may see its board: here the Company's Viewer, who changes nothing.
  const viewer=await signedIn(browser,'viewer@example.com',`${frame}/c/${cards.Two}`);
  try {
   const seen=inside(viewer.page).getByRole('dialog',{name:'Two drafts'});
   await expect(seen).toBeVisible();
   await expect(seen.locator('.chip.label')).toHaveCount(2);
   await expect(seen.getByRole('button',{name:en.cardAdd,exact:true})).toHaveCount(0);
   await expect(seen.getByRole('button',{name:en.join})).toHaveCount(0);
   await expect(seen.getByRole('textbox')).toHaveCount(0);
  } finally { await viewer.context.close(); }
  // After a reload, everything is where it was put, and colour-blind mode stays on.
  await page.reload();
  const again=inside(page).getByRole('dialog',{name:'Two drafts'});
  await expect(again.locator('.chip.label')).toHaveCount(2);
  await expect(inside(page).locator('#board')).toHaveClass(/colour-blind/);
  // A title changed and left by pressing Close is saved, and the press closes the card.
  await again.getByRole('textbox',{name:en.cardTitle}).fill('Two final');
  const renamed=inside(page).getByRole('dialog',{name:'Two final'});
  await renamed.getByRole('button',{name:en.closeCard}).click();
  await expect(renamed).toHaveCount(0);
  await expect(inside(page).locator(`#canvas [data-card="${cards.Two}"] .card-title-text`)).toHaveText('Two final');
  await expect(inside(page).locator('#canvas')).toHaveJSProperty('inert',false);
  // The title redraws before its save lands, so the log is read until it holds the rename: the same list, not a looser one.
  await expect.poll(async()=>(await activity(request,board)).map(entry=>entry.kind).slice(0,17),{message:'the card\'s changes are in the board\'s activity, newest first'}).toEqual(['card.renamed','card.moved','card.repeated','card.reminder_changed','card.repeat_changed','card.due_changed','card.start_changed',
   'label.changed','card.label_added','label.created','card.label_added','card.member_removed','card.member_added','card.member_added','card.renamed',
   'card.created','card.created']);
 } finally {
  await query(`delete from plan_board.person_settings where person_id='${reviewer}'`);
  await context.close();
 }
});

test('a new Plan card is made with the people and labels its title names, in one request, and its date and its steps need no trip each (#5153)',async({browser})=>{
 const context=await browser.newContext({viewport:{width:1280,height:900},timezoneId:'Africa/Cairo'});
 const page=await context.newPage();
 await signIn(page,'reviewer@example.com',frame);
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:'Planned at once'})).body.id;
  const ideas=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id;
  const social=(await call(request,'POST',`boards/${board}/labels`,{name:'Social media',colour:'orange'})).body.id;
  const read=async()=>(await call(request,'GET',`boards/${board}`)).body.lists[0].cards as {id:string,name:string,members:string[],labels:string[],due:string|null,checklists:{items:{name:string}[]}[]}[];
  // Through the gate: made with them, an activity entry each, and one the board does not have leaves no card behind.
  expect((await call(request,'POST',`lists/${ideas}/cards`,{name:'Refused',members:[manager],labels:[ideas]})).status).toBe(400);
  expect((await call(request,'POST',`lists/${ideas}/cards`,{name:'Refused',members:manager})).status).toBe(400);
  expect(await read()).toEqual([]);
  expect((await call(request,'POST',`lists/${ideas}/cards`,{name:'By hand',members:[manager,manager],labels:[social]})).body).toMatchObject({name:'By hand',members:[manager],labels:[social],entries:3});
  expect((await activity(request,board)).map(entry=>entry.kind).slice(0,3)).toEqual(['card.label_added','card.member_added','card.created']);
  await page.goto(`${frame}/b/${board}`);
  const inner=inside(page);
  await inner.getByRole('button',{name:en.addCard}).click();
  const title=inner.locator('.composer textarea'), offered=inner.locator('.composer').getByRole('listbox');
  // A mark alone offers all and chooses none, so Enter adds the card as typed; so does a word that names nobody.
  await title.pressSequentially('Call back #');
  await expect(offered.getByRole('option').first()).toBeVisible();
  await expect(offered.locator('[aria-selected="true"]')).toHaveCount(0);
  await title.press('Enter');
  await expect(title).toHaveValue('');
  await title.pressSequentially('Ask @nobody');
  await expect(offered).toBeHidden();
  await title.press('Enter');
  await expect.poll(async()=>(await read()).map(card=>card.name)).toEqual(['By hand','Call back #','Ask @nobody']);
  // The Add button takes a press while the list stands between it and the title, and a press on a name writes it.
  await title.pressSequentially('Poster #so');
  await offered.getByRole('option').click();
  await expect(title).toHaveValue('Poster #Social_media ');
  await title.pressSequentially('#');
  await expect(offered).toBeVisible();
  await inner.locator('.composer').getByRole('button',{name:en.addCardButton}).click();
  await expect.poll(async()=>(await read()).at(-1)).toMatchObject({name:'Poster #',labels:[social]});
  // Escape closes the list and keeps the composer; Enter on the one offered writes it, and Shift+Enter adds the card and opens it.
  await title.pressSequentially('Reel @Mar');
  await expect(offered.getByRole('option')).toHaveText([/Marta/,/Omar/]);
  await title.press('Escape');
  await expect(offered).toBeHidden();
  await expect(title).toHaveValue('Reel @Mar');
  await title.pressSequentially('t');
  await title.press('Enter');
  await title.pressSequentially('#soc');
  await title.press('Enter');
  await expect(title).toHaveValue(/^Reel @\S+ #Social_media $/);
  const added=page.waitForRequest(sent=>sent.method()==='POST'&&/\/lists\/[^/]+\/cards$/.test(sent.url()));
  await title.press('Shift+Enter');
  expect((await added).postDataJSON()).toMatchObject({name:'Reel',members:[manager],labels:[social]});
  const open=inner.getByRole('dialog',{name:'Reel',exact:true});
  await expect(open).toBeVisible();
  await expect.poll(async()=>(await read()).at(-1)).toMatchObject({name:'Reel',members:[manager],labels:[social]});
  await expect(inner.locator('#canvas .card',{hasText:'Reel'}).getByLabel('Social media')).toBeVisible();
  // Its date opens from where it is said, Enter in its box saves it, and the focus stays on the card's date.
  await open.getByRole('button',{name:en.noDates}).click();
  const dates=open.getByRole('dialog',{name:en.dates});
  await dates.getByRole('checkbox',{name:en.dueDate,exact:true}).check();
  await dates.getByLabel(en.dueDateDay).fill('2027-01-14');
  await dates.getByLabel(en.dueDateDay).press('Enter');
  await expect(dates).toBeHidden();
  await expect(open.locator('.card-due-button')).toBeFocused();
  await expect.poll(async()=>(await read()).at(-1)?.due).toContain('2027-01-14');
  // A list written elsewhere is a list here: an item of each line, in order, without its marks.
  await open.getByRole('button',{name:en.checklist,exact:true}).click();
  await open.getByRole('dialog',{name:en.addChecklist}).getByRole('button',{name:en.addChecklistButton}).click();
  const item=open.getByRole('textbox',{name:en.addItemPlaceholder});
  await item.fill('- Script\n- Shoot\n\n2. Cut - short');
  await item.press('Enter');
  await expect(item).toHaveValue('');
  await expect(open.locator('.item .item-name')).toHaveText(['Script','Shoot','Cut - short']);
  await expect.poll(async()=>(await read()).at(-1)?.checklists[0].items.map(one=>one.name)).toEqual(['Script','Shoot','Cut - short']);
 } finally { await context.close(); }
});

test('a table in a Plan card\'s description, in a comment and in the card\'s embed is drawn as a table, and a wide one scrolls in its own box (#5314)',async({browser})=>{
 const context=await browser.newContext({viewport:{width:1280,height:900}});
 const page=await context.newPage();
 await signIn(page,'reviewer@example.com',frame);
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:'Tables'})).body.id;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id;
  const card=(await call(request,'POST',`lists/${list}/cards`,{name:'Prices'})).body.id;
  const wide=Array.from({length:14},(_,n)=>`Week ${n+1}`);
  const description=`The offer\n| Item | Price |\n| --- | --- |\n| **Cup** | 45 \\| 50 |\n\n| ${wide.join(' | ')} |\n|${' --- |'.repeat(wide.length)}`;
  expect((await call(request,'PATCH',`cards/${card}`,{description})).status).toBe(200);
  expect((await call(request,'POST',`cards/${card}/comments`,{body:'| البند | السعر |\n| --- | --- |\n| كوب | 45 |'})).status).toBeLessThan(300);
  await page.goto(`${frame}/c/${card}`);
  const open=inside(page).getByRole('dialog',{name:'Prices'});
  const [offer,weeks]=[open.locator('.card-description table').first(),open.locator('.card-description table').nth(1)];
  await expect(offer.getByRole('columnheader')).toHaveText(['Item','Price']);
  await expect(offer.getByRole('cell')).toHaveText(['Cup','45 | 50']);
  await expect(offer.locator('strong')).toHaveText('Cup');
  await expect(open.locator('.card-description .markdown')).not.toContainText('---');
  await expect(weeks.getByRole('columnheader')).toHaveText(wide);
  const wider=(of:Locator)=>of.evaluate(node=>node.scrollWidth-node.clientWidth);
  expect(await wider(open.locator('.card-description .table-box').nth(1))).toBeGreaterThan(0);
  expect(await wider(open.locator('.card-description .markdown'))).toBe(0);
  const said=open.locator('.comment-text');
  await expect(said.getByRole('columnheader')).toHaveText(['البند','السعر']);
  await expect(said.getByRole('cell')).toHaveText(['كوب','45']);
  await expect(said.locator('.table-box')).toHaveAttribute('dir','rtl');
  // The card's embed is drawn on the server, by a hand of its own.
  await page.goto(`${frame}/addon/c/${card}?embed`);
  await expect(page.getByRole('table').first().getByRole('cell')).toHaveText(['Cup','45 | 50']);
 } finally { await context.close(); }
});

test('an answer pasted in a new Plan card, or on a list, is one card: its first line the title and the rest its description (#5164)',async({browser})=>{
 const context=await browser.newContext({viewport:{width:1280,height:900},permissions:['clipboard-read','clipboard-write']});
 const page=await context.newPage();
 await signIn(page,'reviewer@example.com',frame);
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:'From a chat'})).body.id;
  const ideas=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id;
  const social=(await call(request,'POST',`boards/${board}/labels`,{name:'social',colour:'orange'})).body.id;
  const read=async()=>(await call(request,'GET',`boards/${board}`)).body.lists[0].cards as {name:string,description:string,labels:string[]}[];
  // Through the gate: made whole, an activity entry each, and one whose description is refused leaves no card behind.
  expect((await call(request,'POST',`lists/${ideas}/cards`,{name:'Refused',description:'x'.repeat(16385)})).status).toBe(400);
  expect(await read()).toEqual([]);
  await page.goto(`${frame}/b/${board}`);
  const inner=inside(page);
  const copy=(words:string)=>inner.locator('body').evaluate((_,words)=>navigator.clipboard.writeText(words),words);
  const rest='One **idea** each. Ask @nobody #social\n\n1. A slower cup\n2. فنجان الخريف الأول';
  await copy(`## Three captions #social\n\n${rest}\n`);
  await inner.getByRole('button',{name:en.addCard}).click();
  const title=inner.locator('.composer textarea');
  await title.press('Control+v');
  const added=page.waitForRequest(sent=>sent.method()==='POST'&&/\/lists\/[^/]+\/cards$/.test(sent.url()));
  await title.press('Enter');
  expect((await added).postDataJSON()).toEqual({name:'Three captions',labels:[social],description:rest,at:'end'});
  await expect.poll(read).toMatchObject([{name:'Three captions',labels:[social],description:rest}]);
  // `@` and `#` are offered in the title alone, not in the lines under it.
  await copy('Reel\nfor #so');
  await title.press('Control+v');
  await expect(title).toHaveValue('Reel\nfor #so');
  await expect(inner.locator('.composer').getByRole('listbox')).toBeHidden();
  await title.press('Escape');
  await inner.locator('[data-card]').filter({hasText:'Three captions'}).click();
  const opened=inner.locator('.card-window');
  await expect(opened.getByRole('textbox',{name:en.cardTitle})).toHaveValue('Three captions');
  await expect(opened.getByRole('listitem').filter({hasText:'فنجان الخريف الأول'})).toBeVisible();
  await expect(opened.locator('strong').filter({hasText:'idea'})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(opened).toBeHidden();
  // On the list itself, with no box open; a list keeps every item under the card its first names.
  await copy('- Script\n- Shoot\n- Cut');
  await inner.locator('body').evaluate(()=>(document.activeElement as HTMLElement|null)?.blur());
  await inner.locator(`[data-list="${ideas}"] .list-head`).hover();
  await page.keyboard.press('Control+v');
  await expect.poll(async()=>(await read()).at(-1)).toMatchObject({name:'Script',description:'- Script\n- Shoot\n- Cut'});
  expect(await read()).toHaveLength(2);
  // A paragraph is titled by its first sentence (#5197), pasted on the list or in the box; changed by hand there, it is the person's own title.
  const lead='Pause the weaker carousel and move EGP 1,500 a day into the brew-guide video, which still leads', advice=`${lead}. Then wait five days before changing the budget again.`;
  await copy(advice);
  await page.keyboard.press('Control+v');
  await expect.poll(async()=>(await read()).at(-1)).toMatchObject({name:lead,description:advice});
  await inner.getByRole('button',{name:en.addCard}).click();
  for(const [more,made] of [['',{name:lead,description:advice}],[' Agreed.',{name:`${advice} Agreed.`,description:''}]] as const) {
   const before=(await read()).length;
   await title.press('Control+v');
   if(more) await title.pressSequentially(more);
   await title.press('Enter');
   await expect.poll(async()=>(await read()).length).toBe(before+1);
   expect((await read()).at(-1)).toMatchObject(made);
  }
  // A brief copied in a document keeps its headings, lists and links (#5311), in the box and in the card's description.
  const brief='<h1>The <b>brief</b></h1><p>See <a href="https://example.com/notes">the notes</a></p><ul><li>One<ul><li>Two</li></ul></li></ul>', whole='See [the notes](https://example.com/notes)\n\n- One\n  - Two';
  await inner.locator('body').evaluate((_,html)=>navigator.clipboard.write([new ClipboardItem({'text/html':new Blob([html],{type:'text/html'}),'text/plain':new Blob(['The brief\nSee the notes\nOne\nTwo'],{type:'text/plain'})})]),brief);
  await title.press('Control+v');
  await expect(title).toHaveValue(`# The brief\n\n${whole}`);
  await title.press('Enter');
  await expect.poll(async()=>(await read()).at(-1)).toMatchObject({name:'The brief',description:whole});
  await title.press('Escape');
  await inner.locator('[data-card]').filter({hasText:'The brief'}).click();
  await opened.getByRole('button',{name:en.edit,exact:true}).first().click();
  const area=opened.getByRole('textbox',{name:en.description,exact:true});
  await area.fill('');
  await area.press('Control+v');
  await expect(area).toHaveValue(`# The brief\n\n${whole}`);
  // Cells that bring a picture of themselves are words, and Ctrl+B is bold on an Arabic keyboard too.
  await area.evaluate(field=>{ (field as HTMLTextAreaElement).select(); const data=new DataTransfer(); data.setData('text/html','<table><tr><td>Post</td><td>Day</td></tr></table>'); data.setData('text/plain','Post\tDay'); data.items.add(new File(['x'],'image.png',{type:'image/png'}));
   field.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true})); });
  await expect(area).toHaveValue('| Post | Day |\n| --- | --- |');
  await area.fill('Now');
  await area.evaluate(field=>{ (field as HTMLTextAreaElement).select(); field.dispatchEvent(new KeyboardEvent('keydown',{key:'لا',code:'KeyB',ctrlKey:true,bubbles:true,cancelable:true})); });
  await expect(area).toHaveValue('**Now**');
 } finally { await context.close(); }
});

test(`a Member writes a Plan card's description with slash commands, a mention, an emoji and images, kept as Markdown (#1373)`,async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 const manager='20000000-0000-0000-0000-000000000002';
 try {
  const board=(await call(request,'POST','boards',{name:`Described en`})).body.id;
  const ideas=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id;
  const brief=(await call(request,'POST',`lists/${ideas}/cards`,{name:'Brief'})).body.id;
  const plain=(await call(request,'POST',`lists/${ideas}/cards`,{name:'Plain'})).body.id;
  await page.goto(`${frame}/c/${brief}`);
  const inner=inside(page);
  await expect(inner.locator('html')).toHaveAttribute('lang','en');
  const open=inner.getByRole('dialog',{name:'Brief'});
  // No description yet, and no badge on the card front.
  await expect(inner.locator(`#canvas [data-card="${brief}"] .badge-description`)).toHaveCount(0);
  await open.getByRole('button',{name:en.addDescription}).click();
  const text=open.getByRole('textbox',{name:en.description});
  await expect(text).toBeFocused();
  const options=open.getByRole('listbox');
  // `/` lists the commands: a heading, then a bulleted list.
  await page.keyboard.type('/');
  await expect(options.getByRole('option')).toHaveCount(12);
  await page.screenshot({path:test.info().outputPath(`plan-board-description-commands-en.png`)});
  await options.getByRole('option',{name:en.commandHeading1}).click();
  await page.keyboard.type('Plan');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/');
  await options.getByRole('option',{name:en.commandBulleted}).click();
  await page.keyboard.type('First');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  // `@` lists the board's people; `:` and two letters the emoji.
  await page.keyboard.type('Ask @Mart');
  await options.getByRole('option',{name:'Marta'}).click();
  await page.keyboard.type(':ta');
  await options.getByRole('option',{name:':tada:'}).click();
  await expect(options).toBeHidden();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  // An image chosen from the toolbar, then one pasted: each is saved as the card's file and written where it was put.
  const chooser=page.waitForEvent('filechooser');
  await open.getByRole('button',{name:en.commandImage}).click();
  await (await chooser).setFiles({name:'cover.png',mimeType:'image/png',buffer:pixel});
  await expect(text).toHaveValue(/!\[cover\.png\]\(files\/[0-9a-f-]{36}\)$/);
  await page.keyboard.press('Enter');
  await text.evaluate((area,bytes)=>{
   const file=new File([new Uint8Array(bytes)],'pasted.png',{type:'image/png'});
   const clipboard=new DataTransfer();
   clipboard.items.add(file);
   area.dispatchEvent(new ClipboardEvent('paste',{clipboardData:clipboard,bubbles:true,cancelable:true}));
  },[...pixel]);
  await expect(text).toHaveValue(/!\[pasted\.png\]\(files\/[0-9a-f-]{36}\)$/);
  // Ctrl+Enter saves it as the Markdown written.
  await page.keyboard.press('Control+Enter');
  await expect(text).toHaveCount(0);
  const saved=async()=>(await call(request,'GET',`boards/${board}`)).body.lists[0].cards[0].description as string;
  await expect.poll(saved).toMatch(new RegExp(`^# Plan\\n- First\\n\\nAsk \\[@Marta\\]\\(mention:${manager}\\) 🎉\\n\\n!\\[cover\\.png\\]\\(files/[0-9a-f-]{36}\\)\\n!\\[pasted\\.png\\]\\(files/[0-9a-f-]{36}\\)$`));
  const description=await saved();
  // It reads as what was written: a heading, a list, a mention, the emoji and both images, shown from the card's files.
  const shown=open.locator('.markdown');
  await expect(shown.getByRole('heading',{name:'Plan'})).toHaveAttribute('aria-level','4');
  await expect(shown.getByRole('listitem')).toHaveText('First');
  await expect(shown.locator('.mention')).toHaveText('@Marta');
  await expect(shown).toContainText('🎉');
  for(const name of ['cover.png','pasted.png']) await expect.poll(()=>shown.getByRole('img',{name}).evaluate(image=>(image as HTMLImageElement).naturalWidth)).toBe(1);
  // The card front shows the description's badge; a card with none shows none.
  await expect(inner.locator(`#canvas [data-card="${brief}"] .badge-description`)).toHaveAttribute('aria-label',en.hasDescription);
  await expect(inner.locator(`#canvas [data-card="${plain}"] .badge-description`)).toHaveCount(0);
  await expect(inner.locator(`#canvas [data-card="${brief}"]`)).toHaveText('Brief');
  await page.screenshot({path:test.info().outputPath(`plan-board-description-en.png`)});
  // Escape leaves the description as it was, and the card stays open.
  await open.getByRole('button',{name:en.edit,exact:true}).click();
  await expect(text).toHaveValue(description);
  await page.keyboard.type(' dropped');
  await page.keyboard.press('Escape');
  await expect(text).toHaveCount(0);
  await expect(open).toBeVisible();
  expect(await saved()).toBe(description);
  // What is being written is kept when the card closes, and is there when it opens again.
  await open.getByRole('button',{name:en.edit,exact:true}).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\nMore to come');
  await open.getByRole('button',{name:en.closeCard}).click();
  await inner.locator(`#canvas [data-card="${brief}"]`).click();
  await expect(open.getByText(en.draftKept)).toBeVisible();
  await expect(text).toHaveValue(`${description}\nMore to come`);
  await open.getByRole('button',{name:en.save}).click();
  await expect.poll(saved).toBe(`${description}\nMore to come`);
  // Each save is one entry of the board's activity, with the description before and after.
  const entries=(await activity(request,board)).filter(entry=>entry.kind==='card.described');
  expect(entries.map(entry=>[entry.before,entry.after])).toEqual([[{description},{description:`${description}\nMore to come`}],[{description:''},{description}]]);
  // After a reload it reads the same, and the Company's Viewer reads it with nothing to change.
  await page.reload();
  await expect(inside(page).getByRole('dialog',{name:'Brief'}).locator('.markdown').getByRole('heading',{name:'Plan'})).toBeVisible();
  const viewer=await signedIn(browser,'viewer@example.com',`${frame}/c/${brief}`);
  try {
   const seen=inside(viewer.page).getByRole('dialog',{name:'Brief'});
   await expect(seen.locator('.markdown .mention')).toHaveText('@Marta');
   await expect(seen.getByRole('button',{name:en.edit,exact:true})).toHaveCount(0);
   await seen.locator('.markdown p').first().click();
   await expect(seen.getByRole('textbox')).toHaveCount(0);
  } finally { await viewer.context.close(); }
 } finally {
  await context.close();
 }
});

test('an image still on its way when a Plan card closes lands in the description kept for it, and the card waits for it before saving; a save that fails keeps the draft, the later of two; a mention of someone not on the board reads as the Markdown it is (#1373)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const board=(await call(request,'POST','boards',{name:'Described late'})).body.id as string;
  const ideas=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(request,'POST',`lists/${ideas}/cards`,{name:'Brief'})).body.id as string;
  let release=()=>{};
  const held=new Promise<void>(resolve=>{ release=resolve; });
  await context.route('**/plan/addon/api/cards/*/files?board=*',async route=>{ await held; await route.continue(); });
  await page.goto(`${frame}/c/${card}`);
  const inner=inside(page);
  const open=inner.getByRole('dialog',{name:'Brief'});
  await open.getByRole('button',{name:en.addDescription}).click();
  const text=open.getByRole('textbox',{name:en.description});
  await page.keyboard.type('Cover:\n');
  const chooser=page.waitForEvent('filechooser');
  await open.getByRole('button',{name:en.commandImage}).click();
  await (await chooser).setFiles({name:'cover.png',mimeType:'image/png',buffer:pixel});
  await expect(text).toHaveValue(/\]\(uploading-\d+\)$/);
  // Closed and opened again while the image is on its way: the draft is kept, and it cannot be saved yet.
  await open.getByRole('button',{name:en.closeCard}).click();
  await inner.locator(`#canvas [data-card="${card}"]`).click();
  await expect(open.getByText(en.draftKept)).toBeVisible();
  await expect(open.getByRole('button',{name:en.save})).toBeDisabled();
  // Once it is saved, its address takes the place of the line that held it, and the description saves as that.
  release();
  await expect(text).toHaveValue(/^Cover:\n!\[cover\.png\]\(files\/[0-9a-f-]{36}\)$/);
  await open.getByRole('button',{name:en.save}).click();
  await expect.poll(async()=>(await call(request,'GET',`boards/${board}`)).body.lists[0].cards[0].description).toMatch(/^Cover:\n!\[cover\.png\]\(files\/[0-9a-f-]{36}\)$/);
  // Closed with the image on its way, it lands in the draft kept while the card is closed.
  let releaseAgain=()=>{};
  const heldAgain=new Promise<void>(resolve=>{ releaseAgain=resolve; });
  await context.unroute('**/plan/addon/api/cards/*/files?board=*');
  let arrived=0;
  await context.route('**/plan/addon/api/cards/*/files?board=*',async route=>{ await heldAgain; await route.continue(); arrived++; });
  await open.getByRole('button',{name:en.edit,exact:true}).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\n');
  const second=page.waitForEvent('filechooser');
  await open.getByRole('button',{name:en.commandImage}).click();
  await (await second).setFiles({name:'back.png',mimeType:'image/png',buffer:pixel});
  await open.getByRole('button',{name:en.closeCard}).click();
  releaseAgain();
  await expect.poll(()=>arrived).toBe(1);
  await inner.locator(`#canvas [data-card="${card}"]`).click();
  await expect(text).toHaveValue(/\n!\[back\.png\]\(files\/[0-9a-f-]{36}\)$/);
  await expect(open.getByRole('button',{name:en.save})).toBeEnabled();
  // Left on purpose: a draft only closed with its card would be back after the page is opened again (plan-board-kept-words.spec.ts).
  await open.locator('.card-description').getByRole('button',{name:en.cancel,exact:true}).click();
  // A mention is one of the board's people; one who is not reads as what was written.
  const ghost='20000000-0000-0000-0000-0000000000ff';
  expect((await call(request,'PATCH',`cards/${card}`,{description:`Ask [@Ghost](mention:${ghost})`})).status).toBe(200);
  await page.goto(`${frame}/c/${card}`);
  const shown=inside(page).getByRole('dialog',{name:'Brief'}).locator('.markdown');
  await expect(shown).toHaveText(`Ask [@Ghost](mention:${ghost})`);
  await expect(shown.locator('.mention')).toHaveCount(0);
  // A save that fails keeps what was written as the card's draft, to save again.
  const reopened=inside(page).getByRole('dialog',{name:'Brief'});
  await context.route(`**/plan/addon/api/cards/${card}`,async route=>{
   if(route.request().method()==='PATCH') await route.fulfill({status:500,contentType:'application/json',body:'{"error":"unavailable"}'}); else await route.continue();
  });
  await reopened.getByRole('button',{name:en.edit,exact:true}).click();
  await page.keyboard.type(' soon');
  await reopened.getByRole('button',{name:en.save}).click();
  const again=reopened.getByRole('textbox',{name:en.description});
  await expect(again).toHaveValue(`Ask [@Ghost](mention:${ghost}) soon`);
  await expect(reopened.getByText(en.draftKept)).toBeVisible();
  await context.unroute(`**/plan/addon/api/cards/${card}`);
  // Two saves sent one after the other that both fail: what comes back is the later text, not the earlier.
  let releaseSaves=()=>{};
  const savesHeld=new Promise<void>(resolve=>{ releaseSaves=resolve; });
  await context.route(`**/plan/addon/api/cards/${card}`,async route=>{
   if(route.request().method()!=='PATCH') { await route.continue(); return; }
   await savesHeld;
   await route.fulfill({status:500,contentType:'application/json',body:'{"error":"unavailable"}'});
  });
  await reopened.getByRole('button',{name:en.save}).click();
  await expect(again).toHaveCount(0);
  await reopened.getByRole('button',{name:en.edit,exact:true}).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' and later');
  await reopened.getByRole('button',{name:en.save}).click();
  await expect(again).toHaveCount(0);
  releaseSaves();
  await expect(again).toHaveValue(`Ask [@Ghost](mention:${ghost}) soon and later`);
  await context.unroute(`**/plan/addon/api/cards/${card}`);
  await reopened.getByRole('button',{name:en.save}).click();
  await expect.poll(async()=>(await call(request,'GET',`boards/${board}`)).body.lists[0].cards[0].description).toBe(`Ask [@Ghost](mention:${ghost}) soon and later`);
 } finally {
  await context.unroute('**/plan/addon/api/cards/*/files?board=*');
  await context.close();
 }
});

test('through the gate, a Plan card keeps its members, labels and dates when its list is copied or moved to another board, a label taking the one of its name and colour there (#1372, #1380)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const from=(await call(request,'POST','boards',{name:'Carried from'})).body.id as string;
  const to=(await call(request,'POST','boards',{name:'Carried to'})).body.id as string;
  const list=(await call(request,'POST',`boards/${from}/lists`,{name:'Carried'})).body.id as string;
  await call(request,'POST',`boards/${to}/lists`,{name:'There'});
  const card=(await call(request,'POST',`lists/${list}/cards`,{name:'Brief'})).body.id as string;
  const labelsOf=async(board:string)=>(await call(request,'GET',`boards/${board}`)).body.labels as {id:string,name:string,colour:string}[];
  // A green label without a name (each board has one), and one named Video that only the first board has.
  const green=(await labelsOf(from)).find(label=>label.colour==='green')!;
  const video=(await call(request,'POST',`boards/${from}/labels`,{name:'Video',colour:'sky_bold'})).body.id as string;
  for(const label of [green.id,video]) expect((await call(request,'POST',`cards/${card}/labels`,{label})).status).toBe(200);
  expect((await call(request,'POST',`cards/${card}/members`,{person:reviewer})).status).toBe(200);
  const due='2027-03-01T10:00:00.000Z';
  expect((await call(request,'PATCH',`cards/${card}`,{dates:{start:'2027-02-27T10:00:00.000Z',due,repeat:'weekly',reminder:60,zone:'Africa/Cairo'}})).status).toBe(200);
  const kept={start:'2027-02-27T10:00:00.000Z',due,repeat:'weekly',reminder:60,members:[reviewer]};

  // Copied on its board: the copy is the card again, with the same labels.
  const copy=(await call(request,'POST',`lists/${list}/copy`,{name:'Carried again'})).body;
  expect(copy.cards).toHaveLength(1);
  expect(copy.cards[0]).toMatchObject({...kept,labels:[green.id,video]});

  // Moved to the other board: its members and dates come with it; its labels are the other board's of the same name and
  // colour, the green one it has and a Video made there.
  expect((await call(request,'PATCH',`lists/${list}`,{board:to,position:2**47})).status).toBe(200);
  const there=await labelsOf(to);
  const theirGreen=there.find(label=>label.colour==='green'&&label.name==='')!, theirVideo=there.find(label=>label.name==='Video')!;
  expect(theirVideo).toMatchObject({colour:'sky_bold'});
  const read=(await call(request,'GET',`boards/${to}`)).body.lists.find((one:{id:string})=>one.id===list).cards[0];
  expect(read).toMatchObject({...kept,id:card,labels:[theirGreen.id,theirVideo.id]});
  expect((await activity(request,to)).filter(entry=>entry.kind==='label.created').map(entry=>entry.after)).toEqual([{label:theirVideo.id,name:'Video',colour:'sky_bold'}]);
  // The labels of the board it left are that board's still, and on no card of the other.
  expect((await labelsOf(from)).map(label=>label.id)).toContain(video);
  // Changed there as any card of that board.
  expect((await call(request,'DELETE',`cards/${card}/labels/${theirVideo.id}`)).status).toBe(200);
  expect((await call(request,'DELETE',`cards/${card}/members/${reviewer}`)).status).toBe(200);
 } finally { await context.close(); }
});

test('through the gate, the labels a list\'s move makes on a board keep the order they had on the board it came from, those made in one transaction included, and the labels that board had stay put (#2247)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 const request=page.request;
 try {
  const from=(await call(request,'POST','boards',{name:'Order from'})).body.id as string;
  const to=(await call(request,'POST','boards',{name:'Order to'})).body.id as string;
  const list=(await call(request,'POST',`boards/${from}/lists`,{name:'Ordered'})).body.id as string;
  const there=(await call(request,'POST',`boards/${to}/lists`,{name:'There'})).body.id as string;
  const card=(await call(request,'POST',`lists/${list}/cards`,{name:'Brief'})).body.id as string;
  const labelsOf=async(board:string)=>(await call(request,'GET',`boards/${board}`)).body.labels as {id:string,name:string,colour:string}[];
  // Seven labels made in one statement, so they share a creation time and the board orders them by their random ids; a card
  // takes each, in an order of its own.
  const names=['Golf','Alpha','Echo','Charlie','Foxtrot','Bravo','Delta'];
  await query(`insert into plan_board.labels(company_id,board_id,name,colour,created_by,created_at)
   select '${company}','${from}',n,'sky_bold','${reviewer}',now() from unnest(array[${names.map(one=>`'${one}'`).join(',')}]) as n`);
  const source=(await labelsOf(from)).filter(label=>names.includes(label.name));
  expect(source).toHaveLength(names.length);
  for(const label of [...source].reverse()) expect((await call(request,'POST',`cards/${card}/labels`,{label:label.id})).status).toBe(200);
  // The other board has one of them already, made before: it is reused and keeps its place before the new ones.
  const had=source[3].name;
  const old=(await call(request,'POST',`boards/${to}/labels`,{name:had,colour:'sky_bold'})).body.id as string;
  const before=(await labelsOf(to)).map(label=>label.id);

  expect((await call(request,'PATCH',`lists/${list}`,{board:to,position:2**47})).status).toBe(200);
  const placed=await labelsOf(to);
  // The six it started with and the one it had stay in their order, and the six made come after them in the source's order.
  expect(placed.slice(0,before.length).map(label=>label.id)).toEqual(before);
  expect(placed.slice(before.length).map(label=>label.name)).toEqual(source.map(label=>label.name).filter(name=>name!==had));
  expect(placed.filter(label=>label.name===had).map(label=>label.id)).toEqual([old]);
  const read=(await call(request,'GET',`boards/${to}`)).body.lists.find((one:{id:string})=>one.id===list).cards[0];
  expect(new Set(read.labels)).toEqual(new Set(placed.filter(label=>names.includes(label.name)).map(label=>label.id)));
  expect((await activity(request,to)).filter(entry=>entry.kind==='label.created').map(entry=>(entry.after as {name:string}).name).filter(name=>name!==had).reverse()).toEqual(source.map(label=>label.name).filter(name=>name!==had));
  // Cards moved together make their labels in one transaction, a call each: the second card's come after the first's.
  const second=(await call(request,'POST',`boards/${from}/lists`,{name:'Together'})).body.id as string;
  const pair=[(await call(request,'POST',`lists/${second}/cards`,{name:'One'})).body.id as string,(await call(request,'POST',`lists/${second}/cards`,{name:'Two'})).body.id as string];
  const groups=[['Lima','Kilo','Mike'],['Juliet','India','Hotel']];
  for(const group of groups) await query(`insert into plan_board.labels(company_id,board_id,name,colour,created_by,created_at)
   select '${company}','${from}',n,'pink_bold','${reviewer}',now() from unnest(array[${group.map(one=>`'${one}'`).join(',')}]) as n`);
  const made=(await labelsOf(from)).filter(label=>label.colour==='pink_bold');
  for(const [at,group] of groups.entries()) for(const label of made.filter(one=>group.includes(one.name))) expect((await call(request,'POST',`cards/${pair[at]}/labels`,{label:label.id})).status).toBe(200);
  expect((await call(request,'POST',`boards/${from}/cards/bulk`,{cards:pair,act:'move',board:to,list:there,positions:[2**47,2**47+16384]})).status).toBe(200);
  expect((await labelsOf(to)).filter(label=>label.colour==='pink_bold').map(label=>label.name))
   .toEqual([...groups.map(group=>made.filter(one=>group.includes(one.name)).map(one=>one.name))].flat());
 } finally { await context.close(); }
});

test('through the gate, a private board\'s Plan cards take as members only people who read the board, and only its Members and Admins change them (#1370, #1372)',async({browser})=>{
 const admin=await signedIn(browser,'reviewer@example.com');
 const other=await signedIn(browser,'manager@example.com');
 const manager='20000000-0000-0000-0000-000000000002';
 try {
  const board=(await call(admin.page.request,'POST','boards',{name:'Ours alone',visibility:'private'})).body.id as string;
  const list=(await call(admin.page.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(admin.page.request,'POST',`lists/${list}/cards`,{name:'Brief'})).body.id as string;
  const people=async()=>((await call(admin.page.request,'GET',`boards/${board}`)).body.people as {id:string}[]).map(person=>person.id);
  // Not on the private board: not offered, refused as a member of its card, and the board and the card's reminders are
  // the missing page to them.
  expect(await people()).toContain(reviewer);
  expect(await people()).not.toContain(manager);
  expect(await call(admin.page.request,'POST',`cards/${card}/members`,{person:manager})).toEqual({status:400,body:{error:'personInvalid'}});
  expect((await call(other.page.request,'GET',`cards/${card}/reminders`)).status).toBe(404);
  expect((await call(other.page.request,'POST',`cards/${card}/members`,{person:manager})).status).toBe(404);
  // An Observer of it reads it and may be on its cards, but changes none of them.
  expect((await call(admin.page.request,'POST',`boards/${board}/members`,{person:manager,role:'observer'})).status).toBe(201);
  expect(await people()).toContain(manager);
  expect((await call(admin.page.request,'POST',`cards/${card}/members`,{person:manager})).body.members).toEqual([manager]);
  expect((await call(other.page.request,'GET',`cards/${card}/reminders`)).status).toBe(200);
  for(const [method,path,body] of [['DELETE',`cards/${card}/members/${manager}`,undefined],['POST',`cards/${card}/labels`,{label:board}],
   ['PATCH',`cards/${card}`,{dates:{start:null,due:null,repeat:null,reminder:null}}],['POST',`boards/${board}/labels`,{name:'X',colour:'green'}]] as const) {
   expect(await call(other.page.request,method,path,body),`${method} ${path}`).toEqual({status:403,body:{error:'readOnly'}});
  }
 } finally { await Promise.all([admin.context.close(),other.context.close()]); }
});

test('moves made while an earlier write is still on its way are each saved where they were dropped',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com',frame,{width:2200,height:800});
 try {
  const board=(await call(page.request,'POST','boards',{name:'Queued moves'})).body.id;
  for(const name of ['A','B','C','D','E','F']) await call(page.request,'POST',`boards/${board}/lists`,{name});
  await page.goto(`${frame}/b/${board}`);
  const inner=inside(page);
  await expect.poll(()=>listNames(inner)).toEqual(['A','B','C','D','E','F']);
  // Every list change is held back until both moves are made, so the moves below wait behind the rename.
  let release=()=>{};
  const held=new Promise<void>(resolve=>{ release=resolve; });
  await context.route('**/plan/addon/api/lists/**',async route=>{ if(route.request().method()==='PATCH') await held; await route.continue(); });
  await inner.getByRole('button',{name:fill(en.renameList,'D')}).click();
  await inner.getByRole('textbox',{name:en.listName}).fill('D2');
  await inner.getByRole('textbox',{name:en.listName}).press('Enter');
  const head=(name:string)=>middle(inner.locator('.list',{has:inner.locator(`.list-name:text-is("${name}")`)}).locator('.list-head'));
  // F between A and B, then B after E, both before the rename is saved.
  const b=await head('B');
  await drag(page,await head('F'),{x:b.box.x+10,y:b.y});
  await expect.poll(()=>listNames(inner)).toEqual(['A','F','B','C','D2','E']);
  const e=await head('E');
  await drag(page,await head('B'),{x:e.box.x+e.box.width-10,y:e.y});
  await expect.poll(()=>listNames(inner)).toEqual(['A','F','C','D2','E','B']);
  release();
  await expect.poll(async()=>(await call(page.request,'GET',`boards/${board}`)).body.lists.map((list:{name:string})=>list.name),{timeout:20000})
   .toEqual(['A','F','C','D2','E','B']);
  await context.unroute('**/plan/addon/api/lists/**');
  await page.reload();
  await expect.poll(()=>listNames(inside(page))).toEqual(['A','F','C','D2','E','B']);
 } finally { await context.close(); }
});

test('a label made on an open card while a member change is still on its way stays on the card, and taking it off then is saved (#1372)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com',frame,{width:1280,height:900});
 try {
  const board=(await call(page.request,'POST','boards',{name:'Queued label'})).body.id;
  const list=(await call(page.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id;
  const card=(await call(page.request,'POST',`lists/${list}/cards`,{name:'Brief'})).body.id;
  // The member change and the new label's putting on are each held back until let go.
  const gate=()=>{ let open=()=>{}; const held=new Promise<void>(resolve=>{ open=resolve; }); return {held,open:()=>open()}; };
  const members=gate(), labels=gate();
  await context.route('**/plan/addon/api/cards/*/members',async route=>{ if(route.request().method()==='POST') await members.held; await route.continue(); });
  await context.route('**/plan/addon/api/cards/*/labels',async route=>{ if(route.request().method()==='POST') await labels.held; await route.continue(); });
  await page.goto(`${frame}/c/${card}`);
  const open=inside(page).getByRole('dialog',{name:'Brief'});
  await open.getByRole('button',{name:en.cardAdd,exact:true}).click();
  await open.getByRole('button',{name:en.join}).click();
  await open.getByRole('button',{name:en.labels,exact:true}).click();
  await open.getByRole('button',{name:en.createLabel}).click();
  await open.getByRole('textbox',{name:en.labelTitle,exact:true}).fill('Urgent');
  await open.getByRole('button',{name:en.create,exact:true}).click();
  await expect(open.getByRole('checkbox',{name:'Urgent'})).toBeChecked();
  // The member change's answer comes first; it knows nothing of the label, and does not take it off the page.
  const answered=page.waitForResponse(response=>response.url().endsWith('/members')&&response.request().method()==='POST');
  members.open();
  await answered;
  // The member is on the card: their face stands in its Members.
  await expect(open.locator('.faces .face:not(.add)')).toHaveCount(1);
  await expect(open.getByRole('checkbox',{name:'Urgent'})).toBeChecked();
  // Taken off before its putting on is saved, the label ends off the card: both writes are answered, in order, and the
  // board as saved has it off.
  const putOn=page.waitForResponse(response=>/\/cards\/[^/]+\/labels$/.test(response.url())&&response.request().method()==='POST');
  const takenOff=page.waitForResponse(response=>/\/cards\/[^/]+\/labels\/[^/]+$/.test(response.url())&&response.request().method()==='DELETE');
  await open.getByRole('checkbox',{name:'Urgent'}).uncheck();
  labels.open();
  expect((await putOn).ok()).toBe(true);
  expect((await takenOff).ok()).toBe(true);
  expect((await call(page.request,'GET',`boards/${board}`)).body.lists[0].cards[0].labels).toEqual([]);
  await expect.poll(async()=>(await call(page.request,'GET',`boards/${board}`)).body.lists[0].cards[0].members).toEqual([reviewer]);
  await expect(open.getByRole('checkbox',{name:'Urgent'})).not.toBeChecked();
 } finally { await context.close(); }
});

test('a label taken off an open card before the board has saved it is taken off by the id the board gives it (#1372)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com',frame,{width:1280,height:900});
 try {
  const board=(await call(page.request,'POST','boards',{name:'Unsaved label'})).body.id;
  const list=(await call(page.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id;
  await call(page.request,'POST',`lists/${list}/cards`,{name:'Brief'});
  // The new label's making is held back until it is taken off the card again.
  let open=()=>{}; const held=new Promise<void>(resolve=>{ open=resolve; });
  await context.route('**/plan/addon/api/boards/*/labels',async route=>{ if(route.request().method()==='POST') await held; await route.continue(); });
  const card=(await call(page.request,'GET',`boards/${board}`)).body.lists[0].cards[0].id;
  await page.goto(`${frame}/c/${card}`);
  const dialog=inside(page).getByRole('dialog',{name:'Brief'});
  await dialog.getByRole('button',{name:en.cardAdd,exact:true}).click();
  await dialog.getByRole('button',{name:en.labels,exact:true}).click();
  await dialog.getByRole('button',{name:en.createLabel}).click();
  await dialog.getByRole('textbox',{name:en.labelTitle,exact:true}).fill('Urgent');
  await dialog.getByRole('button',{name:en.create,exact:true}).click();
  await dialog.getByRole('checkbox',{name:'Urgent'}).uncheck();
  const takenOff=page.waitForResponse(response=>/\/cards\/[^/]+\/labels\/[^/]+$/.test(response.url())&&response.request().method()==='DELETE');
  open();
  expect((await takenOff).ok()).toBe(true);
  const saved=(await call(page.request,'GET',`boards/${board}`)).body;
  expect(saved.labels.map((one:{name:string})=>one.name)).toContain('Urgent');
  expect(saved.lists[0].cards[0].labels).toEqual([]);
 } finally { await context.close(); }
});

test('a Dates or Move form being filled in on an open card is kept when an earlier change is refused and the board read again (#1372)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com',frame,{width:1280,height:900});
 try {
  const board=(await call(page.request,'POST','boards',{name:'Kept forms'})).body.id;
  const ideas=(await call(page.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id;
  const doing=(await call(page.request,'POST',`boards/${board}/lists`,{name:'Doing'})).body.id;
  const card=(await call(page.request,'POST',`lists/${ideas}/cards`,{name:'Brief'})).body.id;
  // Each member change is held until let go, then refused; the page reads the board again once no write waits.
  let open=()=>{};
  await context.route('**/plan/addon/api/cards/*/members',async route=>{
   await new Promise<void>(resolve=>{ open=resolve; });
   await route.fulfill({status:500,json:{error:'failed'}});
  });
  await page.goto(`${frame}/c/${card}`);
  const dialog=inside(page).getByRole('dialog',{name:'Brief'});
  // The refusal is given and the board drawn again from its new read: the lists drawn before are gone from the page.
  const refusedAndReadAgain=async()=>{
   const before=await inside(page).locator('#canvas .lists').elementHandle();
   open();
   await expect.poll(()=>before!.evaluate(element=>element.isConnected)).toBe(false);
   await expect(inside(page).locator('#status')).toHaveText(en.saveFailed);
  };
  // The Dates form: a due date typed while Join waits stays typed after the refusal, and Save saves it.
  await dialog.getByRole('button',{name:en.cardAdd,exact:true}).click();
  await dialog.getByRole('button',{name:en.join}).click();
  await dialog.getByRole('button',{name:en.dates,exact:true}).click();
  await dialog.getByRole('checkbox',{name:en.dueDate,exact:true}).check();
  await dialog.getByLabel(en.dueDateDay).fill('2027-03-10');
  await dialog.getByLabel(en.dueDateTime).fill('15:45');
  await refusedAndReadAgain();
  await expect(dialog.getByLabel(en.dueDateDay)).toHaveValue('2027-03-10');
  await expect(dialog.getByLabel(en.dueDateTime)).toHaveValue('15:45');
  await dialog.getByRole('button',{name:en.save,exact:true}).click();
  await expect.poll(async()=>(await call(page.request,'GET',`boards/${board}`)).body.lists[0].cards[0].due).toBe(new Date('2027-03-10T15:45:00').toISOString());
  // The Move form: a list chosen while Join waits stays chosen after the refusal, and Move moves the card there.
  await dialog.getByRole('button',{name:en.cardAdd,exact:true}).click();
  await dialog.getByRole('button',{name:en.join}).click();
  await dialog.getByRole('button',{name:fill(en.moveFromList,'Ideas')}).click();
  await dialog.getByLabel(en.list,{exact:true}).selectOption(doing);
  await refusedAndReadAgain();
  await expect(dialog.getByLabel(en.list,{exact:true})).toHaveValue(doing);
  await dialog.getByRole('dialog',{name:en.moveCard}).getByRole('button',{name:en.move,exact:true}).click();
  await expect.poll(async()=>(await call(page.request,'GET',`boards/${board}`)).body.lists[1].cards.map((one:{id:string})=>one.id)).toEqual([card]);
  await expect(dialog.getByRole('button',{name:fill(en.moveFromList,'Doing')})).toBeVisible();
  expect((await call(page.request,'GET',`boards/${board}`)).body.lists[1].cards[0].members).toEqual([]);
 } finally { await context.close(); }
});

test('the Dates form open on a repeating card shows the dates a mark of done saved meanwhile moved it to (#1372)',async({browser})=>{
 const context=await browser.newContext({viewport:{width:1280,height:900},timezoneId:'Africa/Cairo'});
 const page=await context.newPage();
 await signIn(page,'reviewer@example.com',frame);
 try {
  const board=(await call(page.request,'POST','boards',{name:'Moved on'})).body.id;
  const list=(await call(page.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id;
  const card=(await call(page.request,'POST',`lists/${list}/cards`,{name:'Weekly'})).body.id;
  // Due Thursday 7 January 2027 at 10:30 in Cairo, every week.
  await call(page.request,'PATCH',`cards/${card}`,{dates:{start:null,due:'2027-01-07T08:30:00.000Z',repeat:'weekly',reminder:null,zone:'Africa/Cairo'}});
  // The mark of done is held until the Dates form is open.
  let open=()=>{}, held=false;
  await context.route('**/plan/addon/api/cards/*',async route=>{
   if(route.request().method()==='PATCH'&&!held) { held=true; await new Promise<void>(resolve=>{ open=resolve; }); }
   await route.continue();
  });
  await page.goto(`${frame}/c/${card}`);
  const dialog=inside(page).getByRole('dialog',{name:'Weekly'});
  // Clicked once: a repeating card is not left marked done.
  await dialog.getByRole('checkbox',{name:en.markDueComplete}).click();
  await dialog.getByRole('button',{name:en.cardAdd,exact:true}).click();
  await dialog.getByRole('button',{name:en.dates,exact:true}).click();
  await expect(dialog.getByLabel(en.dueDateDay)).toHaveValue('2027-01-07');
  const answered=page.waitForResponse(response=>response.url().endsWith(`/cards/${card}`)&&response.request().method()==='PATCH');
  open();
  await answered;
  // The form shows the week on, as the card has it, and saving a new time keeps that day.
  await expect(dialog.getByLabel(en.dueDateDay)).toHaveValue('2027-01-14');
  await dialog.getByLabel(en.dueDateTime).fill('09:00');
  await dialog.getByRole('button',{name:en.save,exact:true}).click();
  await expect.poll(async()=>(await call(page.request,'GET',`boards/${board}`)).body.lists[0].cards[0].due).toBe('2027-01-14T07:00:00.000Z');
 } finally { await context.close(); }
});

test('a Dates form saved for an occurrence a mark of done has moved the card on from changes nothing, and the card keeps the next occurrence (#1881)',async({browser})=>{
 const context=await browser.newContext({viewport:{width:1280,height:900},timezoneId:'Africa/Cairo'});
 const page=await context.newPage();
 await signIn(page,'reviewer@example.com',frame);
 try {
  const board=(await call(page.request,'POST','boards',{name:'Kept occurrence'})).body.id;
  const list=(await call(page.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id;
  const card=(await call(page.request,'POST',`lists/${list}/cards`,{name:'Weekly'})).body.id;
  // Due Thursday 7 January 2027 at 10:30 in Cairo, every week.
  await call(page.request,'PATCH',`cards/${card}`,{dates:{start:null,due:'2027-01-07T08:30:00.000Z',repeat:'weekly',reminder:null,zone:'Africa/Cairo'}});
  // The mark of done is held while the Dates form still shows the occurrence it was made for.
  let open=()=>{}, held=false;
  await context.route('**/plan/addon/api/cards/*',async route=>{
   if(route.request().method()==='PATCH'&&!held) { held=true; await new Promise<void>(resolve=>{ open=resolve; }); }
   await route.continue();
  });
  await page.goto(`${frame}/c/${card}`);
  const dialog=inside(page).getByRole('dialog',{name:'Weekly'});
  await dialog.getByRole('checkbox',{name:en.markDueComplete}).click();
  await dialog.getByRole('button',{name:en.cardAdd,exact:true}).click();
  await dialog.getByRole('button',{name:en.dates,exact:true}).click();
  await expect(dialog.getByLabel(en.dueDateDay)).toHaveValue('2027-01-07');
  await dialog.getByLabel(en.dueDateTime).fill('09:00');
  await dialog.getByRole('button',{name:en.save,exact:true}).click();
  open();
  // The mark moves the card a week on; the save worked out for the week before writes nothing, and the page shows the
  // next occurrence the card has.
  await expect.poll(async()=>(await call(page.request,'GET',`boards/${board}`)).body.lists[0].cards[0],{timeout:20000})
   .toMatchObject({due:'2027-01-14T08:30:00.000Z',repeat:'weekly'});
  await dialog.getByRole('button',{name:en.cardAdd,exact:true}).click();
  await dialog.getByRole('button',{name:en.dates,exact:true}).click();
  await expect(dialog.getByLabel(en.dueDateDay)).toHaveValue('2027-01-14');
 } finally { await context.close(); }
});

test('a list restored while an earlier move is still on its way goes back where the board will have it',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com',frame,{width:2200,height:800});
 try {
  const board=(await call(page.request,'POST','boards',{name:'Queued restore'})).body.id;
  for(const name of ['A','B','C','D']) await call(page.request,'POST',`boards/${board}/lists`,{name});
  await page.goto(`${frame}/b/${board}`);
  const inner=inside(page);
  await expect.poll(()=>listNames(inner)).toEqual(['A','B','C','D']);
  // Every list change is held back until the moves below are made, so each waits behind the one before it.
  let release=()=>{};
  const held=new Promise<void>(resolve=>{ release=resolve; });
  await context.route('**/plan/addon/api/lists/**',async route=>{ if(route.request().method()==='PATCH') await held; await route.continue(); });
  const head=(name:string)=>middle(inner.locator('.list',{has:inner.locator(`.list-name:text-is("${name}")`)}).locator('.list-head'));
  // D to the start, then B archived and restored, all before D's move is saved.
  const a=await head('A');
  await drag(page,await head('D'),{x:a.box.x+10,y:a.y});
  await expect.poll(()=>listNames(inner)).toEqual(['D','A','B','C']);
  await inner.getByRole('button',{name:fill(en.listActions,'B')}).click();
  await inner.getByRole('menuitem',{name:en.archiveList}).click();
  await expect.poll(()=>listNames(inner)).toEqual(['D','A','C']);
  await inner.getByRole('button',{name:en.boardMenu,exact:true}).click();
  await inner.getByRole('button',{name:en.archivedItems,exact:true}).click();
  await inner.getByRole('tab',{name:en.archivedLists}).click();
  await inner.getByRole('button',{name:fill(en.restoreList,'B')}).click();
  await inner.getByRole('button',{name:en.close,exact:true}).click();
  await expect.poll(()=>listNames(inner)).toEqual(['D','A','B','C']);
  // C to the start, between nothing and D.
  const d=await head('D');
  await drag(page,await head('C'),{x:d.box.x+10,y:d.y});
  await expect.poll(()=>listNames(inner)).toEqual(['C','D','A','B']);
  release();
  await expect.poll(async()=>(await call(page.request,'GET',`boards/${board}`)).body.lists.map((list:{name:string})=>list.name),{timeout:20000})
   .toEqual(['C','D','A','B']);
  await context.unroute('**/plan/addon/api/lists/**');
  await page.reload();
  await expect.poll(()=>listNames(inside(page))).toEqual(['C','D','A','B']);
 } finally { await context.close(); }
});

test('a press that closes a list menu or ends a rename still does what was pressed, and authored names keep their own direction',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 try {
  const board=(await call(page.request,'POST','boards',{name:'Presses'})).body.id;
  for(const name of ['Ideas','Doing','Later']) await call(page.request,'POST',`boards/${board}/lists`,{name});
  const ideas=(await call(page.request,'GET',`boards/${board}`)).body.lists[0].id;
  await call(page.request,'POST',`lists/${ideas}/cards`,{name:'Launch (Q3)!'});
  await call(page.request,'POST',`lists/${ideas}/cards`,{name:'إطلاق الحملة (Q3)!'});
  await page.goto(`${frame}/b/${board}`);
  const inner=inside(page);
  // Each name reads in its own words' direction on the English page: an English one left to right, an Arabic one right
  // to left.
  for(const [name,direction] of [['Launch (Q3)!','ltr'],['إطلاق الحملة (Q3)!','rtl']]) {
   await expect(inner.locator('.card',{hasText:name})).toHaveAttribute('dir','auto');
   expect(await inner.locator('.card',{hasText:name}).evaluate(card=>getComputedStyle(card).direction)).toBe(direction);
  }
  // With Ideas's menu open, one press on Later's "Add a card" closes the menu and opens the composer.
  await inner.getByRole('button',{name:fill(en.listActions,'Ideas')}).click();
  await expect(inner.getByRole('menu')).toBeVisible();
  await inner.locator('[data-list] .add-card').nth(2).click();
  await expect(inner.getByRole('menu')).toHaveCount(0);
  await expect(inner.getByRole('textbox',{name:en.cardName})).toBeFocused();
  await inner.getByRole('textbox',{name:en.cardName}).press('Escape');
  // Renaming Ideas, one press on Later's "Add a card" saves the name and opens the composer.
  await inner.getByRole('button',{name:fill(en.renameList,'Ideas')}).click();
  await inner.getByRole('textbox',{name:en.listName}).fill('Ideas later');
  await inner.locator('[data-list] .add-card').nth(2).click();
  await expect(inner.getByRole('textbox',{name:en.cardName})).toBeFocused();
  await expect(inner.locator('.list-name',{hasText:'Ideas later'})).toBeVisible();
  await expect.poll(async()=>(await call(page.request,'GET',`boards/${board}`)).body.lists[0].name).toBe('Ideas later');
 } finally {
  await context.close();
 }
});

test('a Viewer sees a board as it is and is offered nothing that changes it',async({browser})=>{
 const maker=await signedIn(browser,'reviewer@example.com');
 const board=(await call(maker.page.request,'POST','boards',{name:'Looked at'})).body.id;
 const list=(await call(maker.page.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id;
 await call(maker.page.request,'POST',`lists/${list}/cards`,{name:'A card'});
 await maker.context.close();
 const {context,page}=await signedIn(browser,'viewer@example.com',`${frame}/b/${board}`);
 try {
  const inner=inside(page);
  await expect(inner.locator('.card',{hasText:'A card'})).toBeVisible();
  // The head says the next step (#3702): a Viewer reads here.
  await expect(inner.locator('#next-step')).toHaveText(en.nextViewer);
  await expect(inner.getByRole('button',{name:`+ ${en.addCard}`})).toHaveCount(0);
  await expect(inner.getByRole('button',{name:`+ ${en.addAnotherList}`})).toHaveCount(0);
  await expect(inner.getByRole('button',{name:fill(en.listActions,'Ideas')})).toHaveCount(0);
  await page.goto(frame);
  // Among the Company's boards (it is in their recently viewed too, #1395).
  await expect(inner.locator('ul.boards').getByRole('link',{name:fill(en.openBoard,'Looked at')})).toBeVisible();
  await expect(inner.locator('#create-board-button')).toHaveCount(0);
  await expect(inner.locator('#create-board')).toHaveCount(0);
 } finally { await context.close(); }
});

test('the board menu takes every press inside its own edge, opening under the board\'s head row, and on a phone the head stays under its panels (#1902, #1397, #3702)',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com',frame,{width:1280,height:720});
 const board=inside(page);
 try {
  const made=(await call(page.request,'POST','boards',{name:'Plan boards en'})).body.id as string;
  const list=(await call(page.request,'POST',`boards/${made}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(page.request,'POST',`lists/${list}/cards`,{name:'Old'})).body.id as string;
  await call(page.request,'PATCH',`cards/${card}`,{archived:true});
  await page.goto(`${frame}/b/${made}`);
  await expect(board.locator('#visibility-button')).toBeVisible();
  await board.getByRole('button',{name:en.boardMenu,exact:true}).click();
  await board.getByRole('button',{name:en.archivedItems,exact:true}).click();
  await expect(board.getByRole('tab',{name:en.archivedCards})).toBeVisible();
  // Inside the Work page the board's head is the page's one row (#3702): the drawer opens under it, so none of the head's
  // controls lies under it, and a press just inside its edge, level with its top, is the drawer's.
  const layout=await board.locator('.board-head').evaluate(head=>{
   const drawer=document.getElementById('board-menu')!, box=drawer.getBoundingClientRect(), row=head.getBoundingClientRect();
   const at=document.elementFromPoint(box.left+1,box.top+8);
   return {under:box.top>=row.bottom-1,drawer:Boolean(at&&drawer.contains(at)),rects:`head ${JSON.stringify(row)} drawer ${JSON.stringify(box)}`};
  });
  expect(layout.under,layout.rects).toBe(true);
  expect(layout.drawer,layout.rects).toBe(true);
  // On a phone the head stays under the Share dialog and the board menu, as #1397 made it.
  await board.getByRole('button',{name:en.close,exact:true}).click();
  await page.setViewportSize({width:390,height:844});
  // The phone's head keeps the board's name, the filter and its menu (#3702), and Share is the menu's Share row. Every
  // head control a panel overlaps is under it: a press where they meet is the panel's, as is one just inside its top.
  const under=async(panel:string)=>board.locator(panel).evaluate(element=>{
   const box=element.getBoundingClientRect();
   const owns=(x:number,y:number)=>{ const at=document.elementFromPoint(x,y); return Boolean(at&&element.contains(at)); };
   const parts=[...document.querySelectorAll('.board-head :is(button, a, input)')].map(part=>part.getBoundingClientRect()).filter(rect=>rect.width&&rect.height);
   return owns(box.left+box.width/2,box.top+8)&&parts.every(rect=>{
    const left=Math.max(rect.left,box.left), right=Math.min(rect.right,box.right), top=Math.max(rect.top,box.top), bottom=Math.min(rect.bottom,box.bottom);
    return left>=right||top>=bottom||owns((left+right)/2,(top+bottom)/2);
   });
  });
  await board.getByRole('button',{name:en.boardMenu,exact:true}).click();
  await board.locator('#menu-share').click();
  await expect(board.locator('.share')).toBeVisible();
  expect(await under('.share')).toBe(true);
  await board.locator('#share .close').click();
  await board.getByRole('button',{name:en.boardMenu,exact:true}).click();
  await expect(board.locator('#board-menu')).toBeVisible();
  expect(await under('#board-menu')).toBe(true);
 } finally {
  await context.close();
 }
});
