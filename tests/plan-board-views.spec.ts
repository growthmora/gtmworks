import { test, expect, freshSeed, laneRunAsync } from './fresh-seed';
import type { APIRequestContext, Browser, FrameLocator, Locator, Page } from '@playwright/test';
import { signIn } from './sign-in';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';

// #1387 (spec #1365 stories 68 to 70): a board's views. A Member switches a board between the Board, Table and Calendar
// views, and the board opens again in the view they last left it in, theirs alone. The Table view has a row per card with
// its card, list, labels, members, due date and Custom Fields, sorts by the card, list or due date, moves a row within its
// list or into another as the board does, marks a card complete and opens it. The Calendar view shows a month or a week,
// steps back and forth and to today, shows each card on its due day and each checklist item on its own, moves a card to
// another day (its due date with it) and adds a card on a day. Through gtmworks's gate, in English.
const people={ reviewer:'20000000-0000-0000-0000-000000000003', manager:'20000000-0000-0000-0000-000000000002', viewer:'20000000-0000-0000-0000-000000000004' };
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const catalogues=cataloguesOf('addons/plan-board/messages');
const en=catalogues.en;
const zone='Africa/Cairo';
const query=(sql:string)=>laneRunAsync(sql);
const fill=(said:string,...values:Array<string|number>)=>said.replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)]??''));
/** A day in Cairo, as YYYY-MM-DD, `days` calendar days from today there (a day is not always 24 hours there). */
const dayIn=(days:number)=>{
 const [year,month,date]=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()).split('-').map(Number);
 return new Date(Date.UTC(year,month-1,date+days)).toISOString().slice(0,10);
};
/** The day a due date falls on in Cairo, and its time there. */
const cairo=(card:string)=>query(`select to_char(due_at at time zone '${zone}','YYYY-MM-DD HH24:MI') from plan_board.cards where id='${card}'`);

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string) {
 const context=await browser.newContext({viewport:{width:1400,height:900},timezoneId:zone});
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
type Board={you:{view:string},lists:Array<{id:string,name:string,cards:Array<{id:string,name:string,complete:boolean,due:string|null,start:string|null}>}>};
const boardOf=async(request:APIRequestContext,board:string)=>(await call(request,'GET',`boards/${board}`)).body as Board;
const namesIn=async(request:APIRequestContext,board:string,list:string)=>(await boardOf(request,board)).lists.find(one=>one.id===list)!.cards.map(card=>card.name);

test('through the gate, the view a person leaves a board in is theirs alone, and a card added on a day is due on it (#1387)',async({browser})=>{
 const member=await signedIn(browser,'reviewer@example.com');
 const other=await signedIn(browser,'manager@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 try {
  const board=(await call(member.request,'POST','boards',{name:'Views plan'})).body.id as string;
  // Every board opens in the Board view until the person chooses another.
  expect((await boardOf(member.request,board)).you.view).toBe('board');
  expect(await call(member.request,'PUT',`boards/${board}/view`,{view:'table'})).toEqual({status:200,body:{id:board,view:'table'}});
  expect((await boardOf(member.request,board)).you.view).toBe('table');
  expect(await query(`select view from plan_board.board_views where board_id='${board}' and person_id='${people.reviewer}'`)).toBe('table');
  // Theirs alone: another person's board opens in the Board view, and a Company Viewer, who changes nothing on the board, keeps theirs too.
  expect((await boardOf(other.request,board)).you.view).toBe('board');
  expect(await call(viewer.request,'PUT',`boards/${board}/view`,{view:'calendar'})).toEqual({status:200,body:{id:board,view:'calendar'}});
  expect((await boardOf(viewer.request,board)).you.view).toBe('calendar');
  expect((await boardOf(member.request,board)).you.view).toBe('table');
  // The Board view again, kept by its name; a view the board has not got is refused.
  expect((await call(member.request,'PUT',`boards/${board}/view`,{view:'board'})).status).toBe(200);
  expect(await query(`select view from plan_board.board_views where board_id='${board}' and person_id='${people.reviewer}'`)).toBe('board');
  for(const view of ['gallery','',null,1]) expect(await call(member.request,'PUT',`boards/${board}/view`,{view}),String(view)).toEqual({status:400,body:{error:'viewInvalid'}});
  // A view is chosen writing no activity.
  expect(await query(`select count(*) from plan_board.activity where board_id='${board}'`)).toBe('1');
  // A board the person does not read has no view of theirs.
  const hidden=(await call(other.request,'POST','boards',{name:'Hidden',visibility:'private'})).body.id as string;
  expect((await call(member.request,'PUT',`boards/${hidden}/view`,{view:'table'})).status).toBe(404);

  // Added on a day: the card is due when it says, in its one entry; a due date that is no instant is refused, writing nothing.
  const list=(await call(member.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const due=`${dayIn(3)}T10:00:00.000Z`;
  const made=await call(member.request,'POST',`lists/${list}/cards`,{name:'Launch post',at:'end',due});
  expect(made.status).toBe(201);
  expect(made.body).toMatchObject({name:'Launch post',due,complete:false});
  expect(JSON.parse(await query(`select json_build_object('kind',kind,'after',after) from plan_board.activity where card_id='${made.body.id}'`))).toEqual({kind:'card.created',after:{name:'Launch post',list,position:made.body.position,due}});
  // Others on the board are told of it with its due date.
  expect((await boardOf(other.request,board)).lists[0].cards[0].due).toBe(due);
  for(const wrong of ['tomorrow','2026-12-09','2026-12-09T10:00']) expect(await call(member.request,'POST',`lists/${list}/cards`,{name:'Wrong',due:wrong}),wrong).toEqual({status:400,body:{error:'dueInvalid'}});
  expect(await namesIn(member.request,board,list)).toEqual(['Launch post']);
  // A card added as before has no due date.
  expect((await call(member.request,'POST',`lists/${list}/cards`,{name:'Undated'})).body.due).toBeNull();
 } finally {
  for(const one of [member,other,viewer]) await one.context.close();
 }
});

// ---------- in the browser ----------
/** The views switcher opened: Trello's Views button opens its popover, and a row is pressed. */
async function showView(inner:FrameLocator,t:Record<string,string>,view:string) {
 const button=inner.getByRole('button',{name:t.views,exact:true});
 await expect(button).toHaveAttribute('aria-expanded','false');
 await button.click();
 await expect(button).toHaveAttribute('aria-expanded','true');
 await inner.locator(`.views-menu .views-item[data-view="${view}"]`).click();
 await expect(button).toHaveAttribute('aria-expanded','false');
}
/** The views switcher closed, the view it shows marked as the current one. */
async function currentView(inner:FrameLocator,t:Record<string,string>,view:string,count=5) {
 await inner.getByRole('button',{name:t.views,exact:true}).click();
 const item=inner.locator(`.views-menu .views-item[data-view="${view}"]`);
 await expect(item).toHaveAttribute('aria-current','page');
 // The board's own views; the workspace's views of every board follow them (#3702).
 await expect(inner.locator('.views-menu .views-item[data-view]')).toHaveCount(count);
 await expect(inner.locator('.views-menu .views-item[aria-current="page"]')).toHaveCount(1);
 await inner.getByRole('button',{name:t.views,exact:true}).click();
}
/** A drag with the mouse from the middle of one element to another (`down` of the way down it), in steps, as a person drags. */
async function drag(page:Page,from:Locator,to:Locator,down=0.5) {
 const start=(await from.boundingBox())!, end=(await to.boundingBox())!;
 const [x,y,toX,toY]=[start.x+start.width/2,start.y+start.height/2,end.x+end.width/2,end.y+end.height*down];
 await page.mouse.move(x,y);
 await page.mouse.down();
 for(let step=1;step<=12;step++) await page.mouse.move(x+(toX-x)*step/12,y+(toY-y)*step/12);
 await page.mouse.up();
}

test(`a Member switches a board to the Table and Calendar views, sorts, moves and completes rows, and moves and adds cards on days (#1387)`,async({browser})=>{
 const {context,page,request}=await signedIn(browser,'reviewer@example.com');
 try {
  // A board with two lists, labels, a member, due dates, a checklist item due and a Custom Field.
  const board=(await call(request,'POST','boards',{name:`Content en`})).body.id as string;
  const ideas=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const doing=(await call(request,'POST',`boards/${board}/lists`,{name:'Doing'})).body.id as string;
  const card=async(list:string,name:string,due?:string)=>(await call(request,'POST',`lists/${list}/cards`,{name,...(due&&{due})})).body.id as string;
  const today=dayIn(0);
  const reel=await card(ideas,'Reel',`${today}T08:00:00.000Z`);
  const carousel=await card(ideas,'Carousel',`${dayIn(9)}T10:00:00.000Z`);
  const webinar=await card(doing,'Webinar');
  const label=((await call(request,'GET',`boards/${board}`)).body.labels as Array<{id:string,colour:string}>).find(one=>one.colour==='green')!.id;
  expect((await call(request,'POST',`cards/${reel}/labels`,{label})).status).toBe(200);
  expect((await call(request,'POST',`cards/${reel}/members`,{person:people.reviewer})).status).toBe(200);
  expect((await call(request,'PATCH',`boards/${board}/features`,{feature:'customFields',on:true})).status).toBe(200);
  const field=(await call(request,'POST',`boards/${board}/fields`,{name:'Platform',kind:'text'})).body.id as string;
  expect((await call(request,'PUT',`cards/${webinar}/fields/${field}`,{value:'YouTube'})).status).toBe(200);
  const checklist=(await call(request,'POST',`cards/${webinar}/checklists`,{name:'Steps'})).body.made.id as string;
  const item=(await call(request,'POST',`checklists/${checklist}/items`,{name:'Book the room'})).body.made.id as string;
  expect((await call(request,'PATCH',`items/${item}`,{due:`${today}T09:00:00.000Z`})).status).toBe(200);

  await page.goto(`${frame}/b/${board}`);
  const inner=page.frameLocator('iframe');
  await expect(inner.locator('html')).toHaveAttribute('lang','en');
  // The switcher offers the board's views as Trello's popover, the Board view marked as the current one; no view, and
  // nothing in the switcher, is locked or paid for.
  const viewsButton=inner.getByRole('button',{name:en.views,exact:true});
  await viewsButton.click();
  const viewItems=inner.locator('.views-menu .views-item');
  // Under them, the workspace's own views of every board (#3702).
  await expect(viewItems).toHaveText([en.viewBoard,en.viewTable,en.viewCalendar,en.viewTimeline,en.viewDashboard,en.workspaceTable,en.workspaceCalendar]);
  await expect(inner.locator('.views-menu .views-item[aria-current="page"]')).toHaveText([en.viewBoard]);
  // Trello's measured switcher: its popover 304 px wide, its rows 32 px high, with no lock or paid mark.
  expect(Math.round((await inner.locator('.views-menu').boundingBox())!.width)).toBe(304);
  expect((await viewItems.first().boundingBox())!.height).toBe(32);
  await expect(inner.locator('.views-menu')).not.toContainText(/Premium|Upgrade|بريميوم|ترقية/i);
  await viewsButton.click();
  await expect(inner.locator('#canvas .list')).toHaveCount(2);

  // ---------- the Table ----------
  await showView(inner,en,'table');
  await currentView(inner,en,'table');
  await expect(inner.locator('#status')).toHaveText(fill(en.viewShown,en.viewTable));
  // Trello's panel: the sheet inset 12 px over the board on every side, there being no bottom bar here to stay clear of
  // (#4102), its close, and no lock or paid mark on the view.
  await expect(inner.locator('.view-panel .table-view .view-close')).toBeVisible();
  await expect(inner.locator('.view-panel')).not.toContainText(/Premium|Upgrade|بريميوم|ترقية/i);
  const panel=(await inner.locator('.view-panel').boundingBox())!, canvasBox=(await inner.locator('#canvas').boundingBox())!;
  expect([Math.round(panel.x-canvasBox.x),Math.round(canvasBox.x+canvasBox.width-panel.x-panel.width),Math.round(canvasBox.y+canvasBox.height-panel.y-panel.height)]).toEqual([12,12,12]);
  const table=inner.getByRole('table',{name:en.tableCaption});
  await expect(table.locator('thead th')).toHaveText([en.columnCard,en.list,en.labels,en.members,en.dueDate,'Platform']);
  const names=table.locator('tbody .row-name');
  await expect(names).toHaveText(['Reel','Carousel','Webinar']);
  const rowOf=(name:string)=>table.locator('tbody tr',{has:inner.locator(`.row-name:text-is("${name}")`)});
  await expect(rowOf('Reel').locator('td').nth(1)).toHaveText('Ideas');
  await expect(rowOf('Reel').locator('.chip.label')).toHaveCount(1);
  await expect(rowOf('Reel').getByRole('img',{name:'مراجع'})).toBeVisible();
  await expect(rowOf('Reel').locator('.dates-badge')).toBeVisible();
  await expect(rowOf('Webinar').locator('td').last()).toHaveText('YouTube');
  // Sorted by the card's name, up then down; by due date, the undated last; then the board's order again.
  const byCard=table.getByRole('button',{name:en.columnCard,exact:true});
  await byCard.click();
  await expect(names).toHaveText(['Carousel','Reel','Webinar']);
  await expect(table.locator('thead th').nth(0)).toHaveAttribute('aria-sort','ascending');
  await byCard.click();
  await expect(names).toHaveText(['Webinar','Reel','Carousel']);
  await expect(table.locator('thead th').nth(0)).toHaveAttribute('aria-sort','descending');
  await table.getByRole('button',{name:en.dueDate,exact:true}).click();
  await expect(names).toHaveText(['Reel','Carousel','Webinar']);
  await table.getByRole('button',{name:en.dueDate,exact:true}).click();
  await expect(names).toHaveText(['Carousel','Reel','Webinar']);
  // A row is moved only in the board's order.
  await expect(table.getByRole('button',{name:fill(en.moveRow,'Reel')})).toHaveCount(0);
  await inner.getByRole('button',{name:en.boardOrder}).click();
  await expect(names).toHaveText(['Reel','Carousel','Webinar']);
  // Moved with the keyboard, a step at a time: Webinar, first of Doing, up to the end of Ideas, then above Carousel.
  const handle=table.getByRole('button',{name:fill(en.moveRow,'Webinar')});
  await handle.focus();
  await handle.press('ArrowUp');
  await expect(names).toHaveText(['Reel','Carousel','Webinar']);
  await expect(rowOf('Webinar').locator('td').nth(1)).toHaveText('Ideas');
  await expect(inner.locator('#status')).toHaveText(fill(en.rowMoved,'Webinar','Ideas',3));
  await expect.poll(()=>namesIn(request,board,ideas)).toEqual(['Reel','Carousel','Webinar']);
  await handle.press('ArrowUp');
  await expect(names).toHaveText(['Reel','Webinar','Carousel']);
  await expect(rowOf('Webinar').locator('td').nth(1)).toHaveText('Ideas');
  await expect(inner.locator('#status')).toHaveText(fill(en.rowMoved,'Webinar','Ideas',2));
  await expect(handle).toBeFocused();
  await expect.poll(()=>namesIn(request,board,ideas)).toEqual(['Reel','Webinar','Carousel']);
  // Dragged: Reel below Carousel, the last of Ideas.
  await drag(page,table.getByRole('button',{name:fill(en.moveRow,'Reel')}),rowOf('Carousel').locator('td').nth(2),0.9);
  await expect(names).toHaveText(['Webinar','Carousel','Reel']);
  await expect.poll(()=>namesIn(request,board,ideas)).toEqual(['Webinar','Carousel','Reel']);
  // Marked complete from its row.
  await rowOf('Carousel').getByRole('checkbox',{name:fill(en.markComplete,'Carousel')}).check();
  await expect(rowOf('Carousel')).toHaveClass(/complete/);
  await expect.poll(async()=>(await boardOf(request,board)).lists[0].cards.find(one=>one.id===carousel)!.complete).toBe(true);
  await page.screenshot({path:test.info().outputPath(`table-en.png`)});
  // Opened from its row, at its own address, and closed back to the Table.
  await rowOf('Webinar').getByRole('button',{name:'Webinar',exact:true}).click();
  await expect(inner.locator('.card-window')).toBeVisible();
  await expect.poll(()=>page.frames().some(one=>one.url().endsWith(`/c/${webinar}`))).toBe(true);
  // Renamed there with Enter, then back by leaving the title for Close: each save drawn in its row, and the one
  // press on Close still closes the card, the keyboard back on the row it was opened from.
  const cardTitle=inner.locator('.card-window').getByRole('textbox',{name:en.cardTitle});
  await cardTitle.fill('Webinar live');
  await cardTitle.press('Enter');
  await expect(rowOf('Webinar live').getByRole('button',{name:'Webinar live',exact:true})).toBeVisible();
  await expect.poll(()=>query(`select name from plan_board.cards where id='${webinar}'`)).toBe('Webinar live');
  await cardTitle.fill('Webinar');
  await inner.locator('.card-window').getByRole('button',{name:en.closeCard}).click();
  await expect(inner.locator('.card-window')).toBeHidden();
  await expect(rowOf('Webinar').getByRole('button',{name:'Webinar',exact:true})).toBeVisible();
  await expect(table).toBeVisible();
  await expect(rowOf('Webinar').getByRole('button',{name:'Webinar',exact:true})).toBeFocused();
  // The board opens again in the Table, the view the person left it in.
  await expect.poll(()=>query(`select view from plan_board.board_views where board_id='${board}' and person_id='${people.reviewer}'`)).toBe('table');
  await page.reload();
  await expect(inner.getByRole('table',{name:en.tableCaption})).toBeVisible();
  await currentView(inner,en,'table');

  // ---------- the Calendar ----------
  await showView(inner,en,'calendar');
  const calendar=inner.locator('.calendar-view');
  await expect(calendar.getByLabel(en.calendarShows)).toHaveValue('month');
  const title=calendar.locator('#calendar-title');
  const monthTitle=new Intl.DateTimeFormat('en',{month:'long',year:'numeric',timeZone:zone}).format(new Date());
  await expect(title).toHaveText(monthTitle);
  // Trello's month picker: the year between arrows, then its twelve months, closed by Escape.
  await calendar.getByRole('button',{name:en.pickMonth}).click();
  const picker=calendar.getByRole('dialog',{name:en.pickMonth});
  await expect(picker).toBeVisible();
  await expect(picker.getByRole('button')).toHaveCount(14);
  await picker.locator('[data-key="month-current"]').press('Escape');
  await expect(picker).toHaveCount(0);
  const dayCell=(key:string)=>calendar.locator(`[data-day="${key}"]`);
  // Reel on its due day, and the checklist item on its own, which opens its card.
  await expect(dayCell(today).locator('.cal-card')).toHaveText(['Reel']);
  await expect(dayCell(today).getByRole('button',{name:fill(en.itemOfCard,'Book the room','Webinar')})).toBeVisible();
  await expect(dayCell(today)).toHaveAttribute('class',/today/);
  // Previous, Next and Today step through the months.
  await calendar.getByRole('button',{name:en.nextMonth}).click();
  await expect(title).not.toHaveText(monthTitle);
  await calendar.getByRole('button',{name:en.previousMonth}).click();
  await calendar.getByRole('button',{name:en.previousMonth}).click();
  await expect(title).not.toHaveText(monthTitle);
  await calendar.getByRole('button',{name:en.today}).click();
  await expect(title).toHaveText(monthTitle);
  // The week: seven days, today's among them.
  await calendar.getByLabel(en.calendarShows).selectOption('week');
  await expect(calendar.locator('.calendar-days > li')).toHaveCount(7);
  // The week starts on Sunday.
  await expect(calendar.locator('.cal-cell .cal-dow').first()).toHaveText(new Intl.DateTimeFormat('en',{weekday:'short',timeZone:'UTC'}).format(new Date('2026-12-06T12:00:00Z')));
  // A card on its day: its name, a box marking it complete and its members' faces.
  const reelEntry=dayCell(today).locator('.cal-card');
  await expect(reelEntry).toHaveText(['Reel']);
  await expect(reelEntry.getByRole('img',{name:'مراجع'})).toBeVisible();
  await expect(reelEntry.getByRole('checkbox',{name:fill(en.markComplete,'Reel')})).not.toBeChecked();
  // Moved a week on with Alt and the down arrow, at the same time of day: the Calendar follows it, the keyboard on it.
  // Its time of day in Cairo, which Cairo's summer time moves an hour from winter's.
  const reelTime=(await cairo(reel)).slice(11);
  const reelChip=dayCell(today).getByRole('button',{name:fill(en.openCard,'Reel')});
  await reelChip.focus();
  await reelChip.press('Alt+ArrowDown');
  await expect(dayCell(dayIn(7)).locator('.cal-card')).toHaveText(['Reel']);
  await expect(dayCell(dayIn(7)).getByRole('button',{name:fill(en.openCard,'Reel')})).toBeFocused();
  await expect.poll(()=>cairo(reel)).toBe(`${dayIn(7)} ${reelTime}`);
  // Dragged to another day of that week, its due date with it.
  const target=calendar.locator('.calendar-days > li').filter({hasNot:inner.locator('.cal-card')}).first();
  const targetDay=(await target.getAttribute('data-day'))!;
  await drag(page,dayCell(dayIn(7)).locator('.cal-card').first(),target);
  await expect(dayCell(targetDay).locator('.cal-card')).toHaveText(['Reel']);
  await expect.poll(()=>cairo(reel)).toBe(`${targetDay} ${reelTime}`);
  // Added on a day: named, in the list chosen, due that day at noon.
  await calendar.getByRole('button',{name:en.today}).click();
  await dayCell(today).getByRole('button',{name:new RegExp(fill(en.addOnDay,'').trim())}).click();
  const nameBox=dayCell(today).getByRole('textbox',{name:en.cardName});
  await expect(nameBox).toBeFocused();
  await dayCell(today).getByRole('combobox',{name:en.list}).selectOption({label:'Doing'});
  await nameBox.fill('Story');
  await nameBox.press('Enter');
  await expect(dayCell(today).locator('.cal-card')).toHaveText(['Story']);
  await expect(nameBox).toBeFocused();
  await expect.poll(async()=>(await boardOf(request,board)).lists.find(one=>one.id===doing)!.cards.map(one=>one.name)).toEqual(['Story']);
  const story=(await boardOf(request,board)).lists.find(one=>one.id===doing)!.cards[0].id;
  expect(await cairo(story)).toBe(`${today} 12:00`);
  await nameBox.press('Escape');
  await expect(nameBox).toHaveCount(0);
  // A month day with more than three shows three and Show all, all once opened.
  for(const name of ['One','Two','Three']) await card(doing,name,`${today}T11:00:00.000Z`);
  await calendar.getByLabel(en.calendarShows).selectOption('month');
  await expect(dayCell(today).locator('.cal-card, .cal-item')).toHaveCount(3);
  await dayCell(today).getByRole('button',{name:fill(en.showAllOnDay,5)}).click();
  await expect(dayCell(today).locator('.cal-card')).toHaveText(['Story','One','Two','Three']);
  // The checklist item: its tick box, its text and its card's name; ticked from its day.
  const itemEntry=dayCell(today).locator('.cal-item');
  await expect(itemEntry).toHaveText('Book the roomWebinar');
  await itemEntry.getByRole('checkbox',{name:'Book the room'}).check();
  await expect(itemEntry).toHaveClass(/done/);
  await expect.poll(()=>query(`select checked from plan_board.checklist_items where id='${item}'`)).toBe('t');
  await dayCell(today).getByRole('button',{name:en.fewerOnDay}).click();
  await expect(dayCell(today).locator('.cal-card, .cal-item')).toHaveCount(3);
  // A card opens from its day.
  await dayCell(today).getByRole('button',{name:fill(en.openCard,'Story')}).click();
  await expect(inner.locator('.card-window')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.screenshot({path:test.info().outputPath(`calendar-en.png`)});
  // The board opens again in the Calendar.
  await page.reload();
  await expect(inner.locator('.calendar-view')).toBeVisible();
  await showView(inner,en,'board');
  await expect(inner.locator('#canvas .list')).toHaveCount(2);
  await expect.poll(()=>query(`select view from plan_board.board_views where board_id='${board}' and person_id='${people.reviewer}'`)).toBe('board');
  // The board's filter (#1390) narrows the Table's rows and the Calendar's entries too, and a row moved while it is on
  // lands among the rows drawn, the cards it hides keeping their places around it (#1889).
  const banner=inner.locator('#filter-banner');
  await page.goto(`${frame}/b/${board}?filter=keyword:one`);
  await expect(banner.locator('p')).toHaveText(fill(en.filterShowing,'1','7'));
  await showView(inner,en,'table');
  await expect(names).toHaveText(['One']);
  // The Calendar shows that card alone, and a checklist item only with its card.
  await showView(inner,en,'calendar');
  await expect(dayCell(today).locator('.cal-card')).toHaveText(['One']);
  await expect(dayCell(today).locator('.cal-item')).toHaveCount(0);
  // The filter's button stays in the board's head in the views: a keyword typed there narrows them at once. One and
  // Three are shown, Two is hidden.
  await inner.locator('#filter-button').click();
  const filterPanel=inner.getByRole('dialog',{name:en.filterTitle});
  await filterPanel.getByRole('searchbox',{name:en.filterKeyword}).fill('e');
  await expect(banner.locator('p')).toHaveText(fill(en.filterShowing,'5','7'));
  await expect(dayCell(today).locator('.cal-card')).toHaveText(['One','Three']);
  await filterPanel.press('Escape');
  await expect(filterPanel).toBeHidden();
  // Stepped down, One goes past the row drawn below it and right after its card, the hidden Two left between them.
  await showView(inner,en,'table');
  await expect(names).toHaveText(['Webinar','Carousel','Reel','One','Three']);
  const oneRow=table.getByRole('button',{name:fill(en.moveRow,'One')});
  await oneRow.focus();
  await oneRow.press('ArrowDown');
  await expect(names).toHaveText(['Webinar','Carousel','Reel','Three','One']);
  await expect.poll(()=>namesIn(request,board,doing)).toEqual(['Story','Two','Three','One']);
  // Dragged while it is on, a row is placed by the rows drawn beside it where it was let go.
  await drag(page,table.getByRole('button',{name:fill(en.moveRow,'Three')}),rowOf('One').locator('td').nth(2),0.9);
  await expect(names).toHaveText(['Webinar','Carousel','Reel','One','Three']);
  await expect.poll(()=>namesIn(request,board,doing)).toEqual(['Story','Two','One','Three']);
  // Added from the Table's own Add row: named, in the list chosen, at its end; the row stays open for the next.
  await inner.getByRole('button',{name:en.viewAdd,exact:true}).click();
  await inner.getByRole('menuitem',{name:en.columnCard,exact:true}).click();
  const addRowForm=inner.locator('.table-add-row');
  await expect(addRowForm).toBeVisible();
  const addName=addRowForm.getByRole('textbox',{name:en.cardName});
  await expect(addName).toBeFocused();
  await addRowForm.getByRole('combobox',{name:en.list}).selectOption({label:'Doing'});
  await addName.fill('Teaser');
  await addName.press('Enter');
  await expect(table.locator('tbody .row-name',{hasText:'Teaser'})).toHaveCount(1);
  await expect(addName).toBeFocused();
  await expect.poll(()=>namesIn(request,board,doing)).toContain('Teaser');
  await addName.press('Escape');
  await expect(addRowForm).toHaveCount(0);
  // A board with no dates says so in the Calendar.
  const empty=(await call(request,'POST','boards',{name:`Empty en`})).body.id as string;
  await page.goto(`${frame}/b/${empty}`);
  await showView(inner,en,'calendar');
  await expect(inner.locator('.calendar-empty')).toContainText(en.calendarEmpty);
 } finally {
  await context.close();
 }
});

test("the Calendar opens on today's week and Today comes back to it, a scroll is kept, and no view of a board slides under its bar (#5200)",async({browser})=>{
 const {context,page,request}=await signedIn(browser,'reviewer@example.com');
 try {
  const board=(await call(request,'POST','boards',{name:'Late in the month'})).body.id as string;
  const ideas=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  // The 28th by the browser's clock, whatever day the test runs on: its week is always below the first screen of its month.
  const month=dayIn(0).slice(0,7), late=`${month}-28`;
  for(const name of ['One','Two','Three','Four','Five']) expect((await call(request,'POST',`lists/${ideas}/cards`,{name,at:'end',due:`${late}T10:00:00.000Z`})).status).toBe(201);
  await page.clock.setFixedTime(new Date(`${late}T10:00:00.000Z`));
  await page.goto(`${frame}/b/${board}`);
  const inner=page.frameLocator('iframe');
  const slides=()=>inner.locator('html').evaluate(root=>root.scrollHeight-root.clientHeight);
  for(const view of ['board','table','timeline','dashboard','calendar'] as const) { if(view!=='board') await showView(inner,en,view); expect(await slides(),view).toBe(0); }
  const calendar=inner.locator('.calendar-view'), days=calendar.locator('.calendar-scroll');
  const at=()=>days.evaluate(box=>Math.round(box.scrollTop));
  // Whole: from its top to its foot inside the days' box.
  const whole=(day:string)=>calendar.locator(`[data-day="${day}"]`).evaluate(cell=>{ const one=cell.getBoundingClientRect(), box=cell.closest('.calendar-scroll')!.getBoundingClientRect(); return one.top>=box.top-1&&one.bottom<=box.bottom+1; });
  await expect.poll(()=>whole(late)).toBe(true);
  expect(await at()).toBeGreaterThan(0);
  // Scrolled away, the days stay there through a change of the board; Today comes back.
  await days.evaluate(box=>{ box.scrollTop=40; });
  await expect.poll(at).toBe(40);
  expect((await call(request,'POST',`lists/${ideas}/cards`,{name:'Six',at:'end',due:`${month}-08T10:00:00.000Z`})).status).toBe(201);
  await expect(calendar.locator(`[data-day="${month}-08"] .cal-card`)).toHaveText(['Six']);
  expect(await at()).toBe(40);
  // Moved to a day with nothing on it, the card is there with no "Show fewer" under it.
  const six=(day:string)=>calendar.locator(`[data-day="${month}-${day}"]`).getByRole('button',{name:fill(en.openCard,'Six')});
  await six('08').press('Alt+ArrowDown');
  await expect(six('15')).toBeFocused();
  await expect(calendar.getByRole('button',{name:en.fewerOnDay})).toHaveCount(0);
  await calendar.getByRole('button',{name:en.today}).click();
  await expect.poll(()=>whole(late)).toBe(true);
  // Another month opens at its first week, and Today comes back from it.
  await calendar.getByRole('button',{name:en.nextMonth}).click();
  await expect(calendar.locator(`[data-day="${month}-08"]`)).toHaveCount(0);
  expect(await at()).toBe(0);
  await calendar.getByRole('button',{name:en.today}).click();
  await expect.poll(()=>whole(late)).toBe(true);
  // A week in view from the top stays there, through a day opened whole above it too.
  const early=`${month}-02`;
  await page.clock.setFixedTime(new Date(`${early}T10:00:00.000Z`));
  await page.reload();
  await expect(calendar.locator(`[data-day="${early}"]`)).toHaveClass(/today/);
  expect(await at()).toBe(0);
  await days.evaluate(box=>{ box.scrollTop=box.scrollHeight; });
  await expect.poll(at).toBeGreaterThan(0);
  const low=await at();
  await calendar.locator(`[data-day="${late}"]`).getByRole('button',{name:fill(en.showAllOnDay,5)}).click();
  await expect(calendar.locator(`[data-day="${late}"] .cal-card`)).toHaveCount(5);
  expect(await at()).toBe(low);
  // The line said to a screen reader alone is seen whole where it is a notice, and the page is no taller for it.
  const said=inner.locator('#status');
  await page.route('**/addon/api/cards/**',route=>route.abort());
  await calendar.locator(`[data-day="${late}"]`).getByRole('checkbox').first().click();
  await expect(said).toHaveClass(/is-shown/);
  const seen=(await said.boundingBox())!, box=(await page.locator('iframe').boundingBox())!;
  expect(seen.width).toBeGreaterThan(80); expect(seen.height).toBeGreaterThan(20);
  expect(seen.y).toBeGreaterThan(box.y); expect(seen.y+seen.height).toBeLessThan(box.y+200);
  expect(await slides()).toBe(0);
 } finally { await context.close(); }
});

test(`a Member changes a card's list, labels, members and due date from its row, and adds a list from the Add menu, and a Viewer's cells open nothing (#2453)`,async({browser})=>{
 const member=await signedIn(browser,'reviewer@example.com');
 const other=await signedIn(browser,'manager@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 const {page,request}=member;
 try {
  const board=(await call(request,'POST','boards',{name:`Cells en`})).body.id as string;
  // The second person writes to it as a Member of the board (a Company Member not on a board only reads it, #1370).
  expect((await call(request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  const ideas=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const doing=(await call(request,'POST',`boards/${board}/lists`,{name:'Doing'})).body.id as string;
  const reel=(await call(request,'POST',`lists/${ideas}/cards`,{name:'Reel'})).body.id as string;
  const webinar=(await call(request,'POST',`lists/${doing}/cards`,{name:'Webinar'})).body.id as string;
  const label=((await call(request,'GET',`boards/${board}`)).body.labels as Array<{id:string,colour:string}>).find(one=>one.colour==='green')!.id;
  for(const one of [member,viewer]) expect((await call(one.request,'PUT',`boards/${board}/view`,{view:'table'})).status).toBe(200);
  await page.goto(`${frame}/b/${board}`);
  await other.page.goto(`${frame}/b/${board}`);
  await viewer.page.goto(`${frame}/b/${board}`);
  const inner=page.frameLocator('iframe'), theirs=other.page.frameLocator('iframe'), watching=viewer.page.frameLocator('iframe');
  const table=inner.getByRole('table',{name:en.tableCaption});
  const rowOf=(name:string)=>table.locator('tbody tr',{has:inner.locator(`.row-name:text-is("${name}")`)});
  const cell=(card:string,kind:string)=>inner.locator(`[data-key="cell-${kind}-${card}"]`);
  await expect(table.locator('tbody .row-name')).toHaveText(['Reel','Webinar']);
  // Another person's open board shows each change at once, in the Board view.
  const front=(card:string)=>theirs.locator(`[data-card="${card}"]`);
  await expect(front(reel)).toBeVisible();

  // ---------- the List cell: the board's lists, the card moved to the end of the one picked ----------
  await expect(cell(reel,'list')).toHaveAccessibleName(`${fill(en.cellList,'Reel')}: Ideas`);
  await cell(reel,'list').click();
  const lists=inner.getByRole('dialog',{name:en.moveCard});
  await expect(lists).toBeVisible();
  await expect(lists.getByRole('button',{name:/^Ideas/})).toHaveAttribute('aria-pressed','true');
  await expect(lists.getByRole('button',{name:/^Doing/})).toHaveAttribute('aria-pressed','false');
  // Standing under its cell, the popover is the card's own: 304 wide.
  const cellBox=(await cell(reel,'list').boundingBox())!, popBox=(await lists.boundingBox())!;
  expect(Math.round(popBox.width)).toBe(304);
  expect(Math.round(popBox.y-(cellBox.y+cellBox.height))).toBe(8);
  await lists.getByRole('button',{name:'Doing'}).click();
  await expect(lists).toHaveCount(0);
  await expect(table.locator('tbody .row-name')).toHaveText(['Webinar','Reel']);
  await expect(rowOf('Reel').locator('td').nth(1)).toHaveText('Doing');
  await expect(inner.locator('#status')).toHaveText(fill(en.rowMoved,'Reel','Doing',2));
  await expect.poll(()=>namesIn(request,board,doing)).toEqual(['Webinar','Reel']);
  await expect(theirs.locator(`[data-list="${doing}"] [data-card="${reel}"]`)).toBeVisible();
  await expect(cell(reel,'list')).toBeFocused();
  // Picked again where it already is, it moves nowhere; Escape puts the popover away, the keyboard back on its cell.
  await cell(reel,'list').click();
  await inner.getByRole('dialog',{name:en.moveCard}).getByRole('button',{name:'Doing'}).click();
  await expect.poll(()=>namesIn(request,board,doing)).toEqual(['Webinar','Reel']);
  await cell(reel,'list').click();
  await expect(inner.getByRole('dialog',{name:en.moveCard})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(inner.getByRole('dialog')).toHaveCount(0);
  await expect(cell(reel,'list')).toBeFocused();
  // A press outside puts it away too, and opens nothing else. A cell's editor keeps the board's head behind it (#3810).
  await cell(reel,'list').click();
  expect(await inner.locator('.board-head').evaluate(found=>(found as HTMLElement).inert)).toBe(true);
  await inner.locator('.card-backdrop').click({position:{x:5,y:5}});
  await expect(inner.getByRole('dialog')).toHaveCount(0);
  await expect(inner.locator('.card-window')).toHaveCount(0);
  expect(page.frames().some(one=>/\/c\/[0-9a-f-]{36}$/.test(one.url()))).toBe(false);

  // ---------- the Labels cell: the open card's own labels popover ----------
  await cell(reel,'labels').click();
  const labels=inner.getByRole('dialog',{name:en.labels});
  await expect(labels).toBeVisible();
  await labels.locator(`[data-focus="label-${label}"]`).check();
  await expect(rowOf('Reel').locator('.chip.label')).toHaveCount(1);
  await expect(labels).toBeVisible();
  await expect.poll(()=>query(`select count(*) from plan_board.card_labels where card_id='${reel}' and label_id='${label}'`)).toBe('1');
  await expect(front(reel).locator('.label-bar')).toHaveCount(1);
  await page.screenshot({path:test.info().outputPath(`table-labels-en.png`)});
  await labels.locator(`[data-focus="label-${label}"]`).uncheck();
  await expect(rowOf('Reel').locator('.chip.label')).toHaveCount(0);
  await expect.poll(()=>query(`select count(*) from plan_board.card_labels where card_id='${reel}'`)).toBe('0');
  await labels.locator(`[data-focus="label-${label}"]`).check();
  await labels.getByRole('button',{name:en.close,exact:true}).click();
  await expect(inner.getByRole('dialog')).toHaveCount(0);
  await expect(cell(reel,'labels')).toBeFocused();
  await expect(rowOf('Reel').locator('.chip.label')).toHaveCount(1);

  // ---------- the Members cell ----------
  await cell(reel,'members').click();
  const members=inner.getByRole('dialog',{name:en.members});
  await expect(members).toBeVisible();
  await members.locator(`[data-focus="person-${people.reviewer}"]`).click();
  await expect(rowOf('Reel').locator('.row-faces .face')).toHaveCount(1);
  await expect(members.locator(`[data-focus="person-${people.reviewer}"]`)).toHaveAttribute('aria-pressed','true');
  await expect.poll(()=>query(`select count(*) from plan_board.card_members where card_id='${reel}' and person_id='${people.reviewer}'`)).toBe('1');
  await expect(front(reel).locator('.front-faces .face')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(inner.getByRole('dialog')).toHaveCount(0);

  // ---------- the Due date cell: the open card's Dates popover ----------
  await cell(reel,'due').click();
  const dates=inner.getByRole('dialog',{name:en.dates});
  await expect(dates).toBeVisible();
  await dates.getByRole('checkbox',{name:en.dueDate,exact:true}).check();
  await dates.getByRole('textbox',{name:en.dueDateDay}).fill(dayIn(5));
  await dates.getByLabel(en.dueDateTime).fill('14:30');
  await dates.getByRole('button',{name:en.save,exact:true}).click();
  await expect(inner.getByRole('dialog')).toHaveCount(0);
  await expect(rowOf('Reel').locator('.dates-badge')).toBeVisible();
  await expect.poll(()=>cairo(reel)).toBe(`${dayIn(5)} 14:30`);
  await expect(front(reel).locator('.dates-badge')).toBeVisible();
  await expect(cell(reel,'due')).toBeFocused();
  // Removed from the same popover.
  await cell(reel,'due').click();
  await inner.getByRole('dialog',{name:en.dates}).getByRole('button',{name:en.remove,exact:true}).click();
  await expect(rowOf('Reel').locator('.dates-badge')).toHaveCount(0);
  await expect.poll(()=>query(`select due_at is null from plan_board.cards where id='${reel}'`)).toBe('t');

  // ---------- the Add menu: a Card, and a List made at the board's end ----------
  const add=inner.getByRole('button',{name:en.viewAdd,exact:true});
  await add.click();
  const menu=inner.getByRole('menu',{name:en.viewAdd});
  await expect(menu.getByRole('menuitem')).toHaveText([en.columnCard,en.list]);
  await expect(menu.getByRole('menuitem').first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitem').nth(1)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(add).toBeFocused();
  await add.click();
  await menu.getByRole('menuitem',{name:en.columnCard,exact:true}).click();
  await expect(inner.locator('.table-add-row').getByRole('textbox',{name:en.cardName})).toBeFocused();
  await inner.locator('.table-add-row').getByRole('textbox',{name:en.cardName}).press('Escape');
  await add.click();
  await menu.getByRole('menuitem',{name:en.list,exact:true}).click();
  const listName=inner.locator('.table-add-row').getByRole('textbox',{name:en.listName});
  await expect(listName).toBeFocused();
  await listName.fill('Review');
  await listName.press('Enter');
  await expect(inner.locator('#status')).toHaveText(fill(en.listAdded,'Review'));
  await expect(listName).toHaveValue('');
  await expect.poll(async()=>(await boardOf(request,board)).lists.map(one=>one.name)).toEqual(['Ideas','Doing','Review']);
  await expect(theirs.locator('#canvas .list')).toHaveCount(3);
  await expect(theirs.locator('#canvas .list').last()).toContainText('Review');
  await listName.press('Escape');
  await expect(inner.locator('.table-add-row')).toHaveCount(0);
  // The new list is one to move a card to.
  await cell(webinar,'list').click();
  await expect(inner.getByRole('dialog',{name:en.moveCard}).getByRole('button')).toHaveCount(4);
  await inner.getByRole('dialog',{name:en.moveCard}).getByRole('button',{name:'Review'}).click();
  await expect(rowOf('Webinar').locator('td').nth(1)).toHaveText('Review');
  await expect.poll(async()=>(await boardOf(request,board)).lists[2].cards.map(card=>card.name)).toEqual(['Webinar']);

  // ---------- a Viewer's cells open nothing ----------
  await expect(watching.getByRole('table',{name:en.tableCaption})).toBeVisible();
  await expect(watching.locator('.board-table tbody .row-name')).toHaveCount(2);
  await expect(watching.locator('.table-cell-button')).toHaveCount(0);
  await expect(watching.getByRole('button',{name:en.viewAdd,exact:true})).toHaveCount(0);
  await watching.locator('.board-table tbody tr').first().locator('td').nth(2).click();
  await expect(watching.getByRole('dialog')).toHaveCount(0);
 } finally {
  for(const one of [member,other,viewer]) await one.context.close();
 }
});

test("a label's long name on the Table view stays on one line inside its chip, 20 px high, cut with an ellipsis (#4911)",async({browser})=>{
 const {context,page,request}=await signedIn(browser,'reviewer@example.com');
 try {
  const board=(await call(request,'POST','boards',{name:'Long labels'})).body.id as string;
  const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(request,'POST',`lists/${list}/cards`,{name:'Autumn pictures'})).body.id as string;
  for(const [name,colour] of [['Photography and retouching of every picture in the autumn campaign','green'],['Waiting for approval','red']]) {
   const label=(await call(request,'POST',`boards/${board}/labels`,{name,colour})).body.id as string;
   expect((await call(request,'POST',`cards/${card}/labels`,{label})).status).toBeLessThan(300);
  }
  expect((await call(request,'PUT',`boards/${board}/view`,{view:'table'})).status).toBe(200);
  await page.goto(`${frame}/b/${board}`);
  const chips=page.frameLocator('iframe').locator('.board-table .labels-cell .chip.label');
  await expect(chips).toHaveCount(2);
  // An ellipsis is drawn only by a block that clips its own words, never by a flex box; the chip's title holds the whole name.
  expect(await chips.evaluateAll(all=>all.map(chip=>{
   const box=chip.getBoundingClientRect(), style=getComputedStyle(chip), range=document.createRange();
   range.selectNodeContents(chip);
   const words=range.getBoundingClientRect();
   return {height:box.height,widest:box.width<=88,lines:new Set([...range.getClientRects()].map(line=>Math.round(line.top))).size,inside:words.top>=box.top-.5&&words.bottom<=box.bottom+.5,
    ellipsis:style.display==='block'&&['hidden','clip'].includes(style.overflowX)&&style.textOverflow==='ellipsis',cut:chip.scrollWidth>chip.clientWidth,whole:chip.getAttribute('title')===chip.textContent};
  }))).toEqual(Array(2).fill({height:20,widest:true,lines:1,inside:true,ellipsis:true,cut:true,whole:true}));
  await page.screenshot({path:test.info().outputPath('long-labels-table.png')});
 } finally { await context.close(); }
});
