import { test, expect, freshSeed, laneRunAsync, type Locator, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { openNavigation, signIn } from './sign-in';

// #2532 (spec #2531, ADR 0053): a right-click on a Conversation or a Project in the sidebar opens that row's own ⋯ menu
// at the pointer, with exactly the ⋯ menu's items; the same menu opens with a long press on a touch screen and with
// Shift+F10 or the menu key on the focused row; and the browser's own menu stays on selected text, in a text field, with
// Shift held, and on an empty spot. Every wait is on what the page shows, but a long press is half a second of holding.
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const viewer='20000000-0000-0000-0000-000000000004';
const mira=randomUUID();
const lead='a2532000-0000-0000-0000-000000000001';
const miraProfile=`ag-${mira.replaceAll('-','')}`;
const main=`co-${company.replaceAll('-','')}`;
const chatId=(n:number)=>`c2532000-0000-0000-0000-${String(n).padStart(12,'0')}`;
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 for(const one of [main,miraProfile]) fake.settings.profiles.set(one,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 const made=randomUUID().slice(0,8);
 await laneRunAsync(`update public.people set language='en' where id in ('${omar}','${viewer}')`);
 await laneRunAsync(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${main}');
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${mira}','${company}','${randomUUID()}','Mira',false,'${miraProfile}');
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${viewer}','${lead}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${main}',true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
 // Three of the Owner's Conversations with Lead and one of the Viewer's, each its own Engine session.
 for(const [n,person] of [[1,omar],[2,omar],[3,omar],[4,viewer]] as const) {
  await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,created_at) values ('${chatId(n)}','${company}','${person}','${lead}','Lead','session-${made}-${n}',now()-interval '${5-n} hours')`);
  fake.settings.sessions.set(`session-${made}-${n}`,{profile:main,messages:[{role:'user',content:`Right-click plan ${n}`,timestamp:Math.floor(Date.now()/1000)-(5-n)*3600}]});
 }
 // By day, as the test of a row that moves reads it (#4434: the list opens by status).
 await laneRunAsync(`insert into public.sidebar_views(person_id,company_id,view,revision) values ('${omar}','${company}','{"conversations":{"group":"day"}}',1)`);
 fake.settings.chat.projects.clear();
 const work=`/opt/data/work/${miraProfile}`;
 fake.settings.files.set(work,[{name:'launch',isFolder:true}]);
 fake.settings.files.set(`${work}/launch`,[]);
});
test.afterAll(async()=>{ await fake.close(); });

const chatRow=(page:Page,n:number)=>page.locator('.thread-row').filter({has:page.getByRole('link',{name:`Right-click plan ${n}`})}).first();
// A right-click on a row at the first of its start, middle and end that an open menu does not cover, as a person presses
// the part of a row they can see.
async function rightClickBeside(page:Page,row:Locator,menu:Locator) {
 const box=(await row.boundingBox())!; const over=await menu.count()?await menu.boundingBox():null;
 const free=[12,box.width/2,box.width-12].find(x=>!over||box.x+x<over.x||box.x+x>over.x+over.width||box.y+box.height/2<over.y||box.y+box.height/2>over.y+over.height);
 expect(free,'a part of the row the open menu leaves free').toBeDefined();
 await row.click({button:'right',position:{x:free!,y:box.height/2}});
}
const projectRow=(page:Page,name:string)=>page.locator('.prj-row').filter({hasText:name});
// The labels of the items a menu holds, in order, swatches included.
const itemsOf=(menu:Locator)=>menu.locator('[role^="menuitem"]').evaluateAll(list=>list.map(one=>(one.getAttribute('aria-label')??one.textContent??'').trim().replace(/\s+/g,' ')));
const centre=async(row:Locator)=>{ const box=(await row.boundingBox())!; return {x:box.x+box.width/2,y:box.y+box.height/2,box}; };
async function openLaunch(page:Page) {
 await page.locator('.prj-sec').getByRole('button',{name:'Open a folder as a project'}).click();
 const picker=page.getByRole('dialog',{name:'Open a folder as a project'});
 await picker.getByRole('radio',{name:'Mira'}).click();
 await picker.getByRole('radio',{name:'launch'}).click();
 await picker.getByRole('button',{name:'Open as a project'}).click();
 await expect(picker).toHaveCount(0);
}
// The Projects section is drawn once its own read lands, above the Conversations, and moves them down as it appears
// (#2730): a pointer aimed at a row before then lands where the row no longer is, on another row or on none. Every
// right-click by the pointer waits for it.
const projectsDrawn=(page:Page)=>expect(page.locator('.prj-sec')).toBeVisible({timeout:20000});
// The project the first test opens, opened here when that test did not run, so a test after it also runs alone
// (`flaky-repeat`, #2730).
async function launchOpened(page:Page) {
 await projectsDrawn(page);
 if(![...fake.settings.chat.projects.values()].some(store=>store.list.some(project=>project.name==='launch'))) {
  await openLaunch(page);
  await page.goto('/c/rs-learning/chat');
 }
 await expect(projectRow(page,'launch')).toBeVisible({timeout:20000});
}
// The ⋯ menu's items of a row, then closed again.
async function dotsItems(page:Page,row:Locator) {
 await row.hover();
 await row.locator('.thread-more').click();
 const menu=page.getByRole('menu'); await expect(menu).toBeVisible();
 const items=await itemsOf(menu);
 await page.keyboard.press('Escape'); await expect(menu).toHaveCount(0);
 return items;
}

test('a right-click on a Conversation or a Project opens its own ⋯ menu at the pointer, with the ⋯ menu\'s items',async({page})=>{
 test.setTimeout(150000);
 await signIn(page,'omar@example.com','/c/rs-learning/chat');
 await expect(chatRow(page,2)).toBeVisible({timeout:20000});
 await openLaunch(page);
 await expect(projectRow(page,'launch')).toBeVisible({timeout:20000});
 await page.goto('/c/rs-learning/conversations'); await page.goBack();
 await expect(chatRow(page,2)).toBeVisible({timeout:20000});
 for(const [what,row] of [['a Conversation',()=>chatRow(page,2)],['a Project',()=>projectRow(page,'launch')]] as const) {
  const expected=await dotsItems(page,row());
  const {x}=await centre(row());
  await row().click({button:'right'});
  const menu=page.getByRole('menu'); await expect(menu,what).toBeVisible();
  expect(await itemsOf(menu),what).toEqual(expected);
  // At the pointer, inside the window.
  const place=(await menu.boundingBox())!;
  expect(Math.abs(place.x-x),what).toBeLessThan(3);
  const view=page.viewportSize()!;
  expect(place.y>=0&&place.y+place.height<=view.height&&place.x+place.width<=view.width,what).toBe(true);
  // The keyboard is on the first item, and Escape gives it back to the row.
  await expect(menu.locator('[role^="menuitem"]').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(row().locator('a,button').first()).toBeFocused();
 }
 // A Conversation's menus both offer "Open in a new tab" and "Copy link", and the Project's colours are on both.
 expect(await dotsItems(page,chatRow(page,2))).toEqual(expect.arrayContaining(['Open in a new tab','Copy link']));
 expect((await dotsItems(page,projectRow(page,'launch'))).length).toBeGreaterThan(8);
});

test('a second right-click moves the menu, a press outside closes it, and an act chosen from it is the ⋯ item\'s own',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com','/c/rs-learning/chat');
 await launchOpened(page);
 await chatRow(page,1).click({button:'right'});
 const menu=page.getByRole('menu'); await expect(menu).toBeVisible();
 const first=(await menu.boundingBox())!;
 // Row 3 is pressed where row 1's menu leaves it free: with the side panel's 28px rows (#3701) a menu opened at the
 // pointer reaches over the rows near it.
 await rightClickBeside(page,chatRow(page,3),menu);
 await expect(menu).toHaveCount(1);
 await expect(menu).toHaveAttribute('aria-label','More: Right-click plan 3');
 expect((await menu.boundingBox())!.y).not.toBe(first.y);
 // The row's own ⋯ button moves a menu opened at the pointer under itself. The pointer is past the ⋯ button, at the
 // row's far end, so the menu opens beside the button whichever way it fits, up or down, and leaves it to be pressed: a
 // menu at the row's start spans the row and covers it wherever there is room below the row (#3512). Row 3's menu spans
 // the side panel's 28px rows near it (#3701), row 1 among them, so it is closed first; row 1's own menu, opened at its
 // start, then spans row 1, so it is closed before the far end's.
 await page.keyboard.press('Escape');
 await expect(menu).toHaveCount(0);
 await chatRow(page,1).click({button:'right',position:{x:20,y:6}});
 await expect(menu).toHaveCount(1);
 await expect(menu).toHaveAttribute('aria-label','More: Right-click plan 1');
 await page.keyboard.press('Escape');
 await expect(menu).toHaveCount(0);
 const row1=chatRow(page,1); const more=row1.locator('.thread-more');
 const rowBox=(await row1.boundingBox())!; const dots=(await more.boundingBox())!;
 // The middle of the gutter between the ⋯ button and the row's end.
 const past=(dots.x+dots.width+rowBox.x+rowBox.width)/2;
 await row1.click({button:'right',position:{x:past-rowBox.x,y:rowBox.height/2}});
 const atPointer=(await menu.boundingBox())!;
 expect(atPointer.x).toBeGreaterThanOrEqual(dots.x+dots.width);
 await more.click();
 await expect(menu).toHaveCount(1);
 expect(Math.abs((await menu.boundingBox())!.x-atPointer.x)).toBeGreaterThan(20);
 await page.keyboard.press('Escape');
 await expect(menu).toHaveCount(0);
 // A project's row too: only one menu is open.
 await projectRow(page,'launch').click({button:'right'});
 await expect(page.getByRole('menu')).toHaveCount(1);
 await expect(page.getByRole('menu')).toHaveAttribute('aria-label','More: launch');
 await page.locator('#lbl-projects').click();
 await expect(page.getByRole('menu')).toHaveCount(0);
 // A press outside, on nothing that takes the focus, gives the focus back to the row the menu was opened on.
 await expect(projectRow(page,'launch').locator('a,button').first()).toBeFocused();
 // Archive from right-click asks as it does from ⋯, and Undo brings it back.
 await chatRow(page,3).click({button:'right'});
 await page.getByRole('menuitem',{name:'Done'}).click();
 const confirm=page.getByRole('alertdialog');
 if(await confirm.count()) await confirm.getByRole('button',{name:/Archive/}).click();
 await expect(chatRow(page,3)).toHaveCount(0);
 await page.getByRole('button',{name:'Undo'}).click();
 await expect(chatRow(page,3)).toBeVisible({timeout:20000});
 // Rename from right-click opens the same dialog as from ⋯.
 await chatRow(page,3).click({button:'right'});
 await page.getByRole('menuitem',{name:'Rename the conversation'}).click();
 await expect(page.getByRole('dialog',{name:'Rename the conversation'})).toBeVisible();
 await page.keyboard.press('Escape');
});

test('Shift+F10 and the menu key open it on the focused row with the focus on the first item, and the arrows, Home, End and Tab work as in ⋯',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com','/c/rs-learning/chat');
 const link=chatRow(page,2).getByRole('link');
 for(const key of ['Shift+F10','ContextMenu']) {
  await link.focus();
  await page.keyboard.press(key);
  const menu=page.getByRole('menu'); await expect(menu,key).toBeVisible();
  const items=menu.getByRole('menuitem');
  await expect(items.first()).toBeFocused();
  const count=await items.count();
  await page.keyboard.press('ArrowDown'); await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press('End'); await expect(items.nth(count-1)).toBeFocused();
  await page.keyboard.press('ArrowDown'); await expect(items.first()).toBeFocused();
  await page.keyboard.press('ArrowUp'); await expect(items.nth(count-1)).toBeFocused();
  await page.keyboard.press('Home'); await expect(items.first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(link).toBeFocused();
 }
 await link.focus(); await page.keyboard.press('Shift+F10');
 await expect(page.getByRole('menu')).toBeVisible();
 await page.keyboard.press('Tab');
 await expect(page.getByRole('menu')).toHaveCount(0);
});

// #4162: a message puts an earlier day's Conversation in Today. Each answer here is the server's own with the activity
// times this test gives, so the row moves while its menu is open at any time of day, not only just after midnight.
test('a menu stays open, with the keyboard in it, while the sidebar\'s read moves its row, and the row moves once it closes',async({page})=>{
 test.setTimeout(120000);
 const daysAgo=(days:number)=>new Date(Date.now()-days*86400000).toISOString();
 let landed=false; let answers=0;
 await page.route(/\/api\/sidebar\?/,async route=>{
  const response=await route.fetch(); const answer=await response.json() as {chats?:{id:string,at:string}[]|null}; const moved=landed;
  for(const chat of answer.chats??[]) chat.at=daysAgo(chat.id===chatId(2)&&!moved?60:0);
  await route.fulfill({response,json:answer});
  if(moved) answers++;
 });
 await signIn(page,'omar@example.com','/c/rs-learning/chat');
 const inGroup=(group:string)=>page.locator(`[data-group="${group}"]`).getByRole('link',{name:'Right-click plan 2'});
 await expect(inGroup('older')).toBeVisible({timeout:20000});
 const menu=page.getByRole('menu'); const items=menu.getByRole('menuitem');
 await inGroup('older').focus();
 await page.keyboard.press('Shift+F10');
 await expect(items.first()).toBeFocused();
 // Right-clicked again, the row's menu opens anew and holds the row as the first one did.
 await rightClickBeside(page,page.locator('[data-group="older"] .thread-row').filter({hasText:'Right-click plan 2'}),menu);
 await expect(items.first()).toBeFocused();
 landed=true;
 // The second answer is asked for only once the first is drawn.
 await expect.poll(()=>answers,{timeout:20000}).toBeGreaterThanOrEqual(2);
 await expect(menu).toBeVisible();
 await expect(items.first()).toBeFocused();
 await page.keyboard.press('End'); await expect(items.last()).toBeFocused();
 await expect(inGroup('older')).toHaveCount(1);
 // Closed, the row has the keyboard and keeps its place while it does (#4434), then goes where the read put it.
 await page.keyboard.press('Escape');
 await expect(menu).toHaveCount(0);
 await expect(inGroup('older')).toBeFocused();
 await page.mouse.move(700,20);
 await page.getByLabel('Message',{exact:true}).focus();
 await expect(inGroup('today')).toBeVisible();
 await expect(inGroup('older')).toHaveCount(0);
 // A poll on its way as the page closes is not the test's.
 await page.unrouteAll({behavior:'ignoreErrors'});
});

test('the browser\'s own menu stays on selected text, in a text field, with Shift held, and on an empty spot',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com','/c/rs-learning/chat');
 await projectsDrawn(page);
 const row=chatRow(page,2);
 await expect(row).toBeVisible({timeout:20000});
 // Whether anything of the page took the right-click over: the browser's menu stays where nothing did.
 await page.evaluate(()=>{ (window as unknown as {prevented:boolean[]}).prevented=[]; document.addEventListener('contextmenu',event=>(window as unknown as {prevented:boolean[]}).prevented.push(event.defaultPrevented)); });
 const answered=()=>page.evaluate(()=>(window as unknown as {prevented:boolean[]}).prevented.at(-1));
 // Selected text.
 await row.locator('.od-truncate').evaluate(element=>{ const range=document.createRange(); range.selectNodeContents(element); const selection=getSelection()!; selection.removeAllRanges(); selection.addRange(range); });
 // On its first word: the title's box is as wide as the panel, past the end of a short title (#4436).
 await row.locator('.od-truncate').click({button:'right',position:{x:12,y:10}});
 await expect.poll(answered).toBe(false);
 await expect(page.getByRole('menu')).toHaveCount(0);
 await page.evaluate(()=>getSelection()!.removeAllRanges());
 // A text field inside the row: at its start, since the row's Done and ⋯ buttons sit over its end (#3905).
 await row.evaluate(element=>{ const field=document.createElement('input'); field.id='probe-field'; field.style.cssText='width:80px;height:20px'; element.prepend(field); });
 await page.locator('#probe-field').click({button:'right'});
 await expect.poll(answered).toBe(false);
 await expect(page.getByRole('menu')).toHaveCount(0);
 await page.locator('#probe-field').evaluate(element=>element.remove());
 // Shift held.
 await row.click({button:'right',modifiers:['Shift']});
 await expect.poll(answered).toBe(false);
 await expect(page.getByRole('menu')).toHaveCount(0);
 // An empty spot of the page.
 await page.mouse.click(900,500,{button:'right'});
 await expect.poll(answered).toBe(false);
 await expect(page.getByRole('menu')).toHaveCount(0);
 // And the row still answers a plain right-click.
 await row.click({button:'right'});
 await expect(page.getByRole('menu')).toBeVisible();
 await expect.poll(answered).toBe(true);
});

test('a menu at the window\'s edge stays inside it',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:1100,height:460});
 await signIn(page,'omar@example.com','/c/rs-learning/chat');
 await projectsDrawn(page);
 const row=chatRow(page,3);
 await expect(row).toBeVisible({timeout:20000});
 await row.scrollIntoViewIfNeeded();
 await row.click({button:'right',position:{x:10,y:4}});
 await expect(page.getByRole('menu')).toBeVisible();
 const place=(await page.getByRole('menu').boundingBox())!;
 expect(place.x).toBeGreaterThanOrEqual(0); expect(place.y).toBeGreaterThanOrEqual(0);
 expect(place.x+place.width).toBeLessThanOrEqual(1100); expect(place.y+place.height).toBeLessThanOrEqual(460);
 // A window made smaller since keeps it inside the window.
 await page.setViewportSize({width:1100,height:330});
 await expect.poll(async()=>{ const now=(await page.getByRole('menu').boundingBox())!; return now.y>=0&&now.y+now.height<=330; }).toBe(true);
});

test('a Viewer\'s right-click menu holds what the Viewer\'s ⋯ menu holds',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'viewer@example.com','/c/rs-learning/chat');
 const row=page.locator('.thread-row').filter({has:page.getByRole('link',{name:'Right-click plan 4'})}).first();
 await expect(row).toBeVisible({timeout:20000});
 const expected=await dotsItems(page,row);
 await row.click({button:'right'});
 const menu=page.getByRole('menu'); await expect(menu).toBeVisible();
 expect(await itemsOf(menu)).toEqual(expected);
 expect(expected).toEqual(expect.arrayContaining(['Open in a new tab','Copy link']));
});

test('"Copy link" copies the Conversation\'s address and "Open in a new tab" opens it',async({page,context})=>{
 test.setTimeout(120000);
 await context.grantPermissions(['clipboard-read','clipboard-write']);
 await signIn(page,'omar@example.com','/c/rs-learning/chat');
 await projectsDrawn(page);
 await chatRow(page,2).click({button:'right'});
 await page.getByRole('menuitem',{name:'Copy link'}).click();
 await expect(page.getByText('Link copied')).toBeVisible();
 expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe(new URL(`/c/rs-learning/conversations/${chatId(2)}`,page.url()).href);
 const opened=context.waitForEvent('page');
 await chatRow(page,2).click({button:'right'});
 await page.getByRole('menuitem',{name:'Open in a new tab'}).click();
 expect((await opened).url()).toContain(`/conversations/${chatId(2)}`);
});

test.describe('on a phone',()=>{
 test.use({hasTouch:true,viewport:{width:390,height:844},isMobile:true});
 // One protocol session holds a finger from its touch start to its end.
 const finger=async(page:Page)=>{
  const session=await page.context().newCDPSession(page);
  const send=(type:'touchStart'|'touchMove'|'touchEnd',x?:number,y?:number)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:x===undefined?[]:[{x,y:y!}]});
  return {down:(x:number,y:number)=>send('touchStart',x,y),move:(x:number,y:number)=>send('touchMove',x,y),up:()=>send('touchEnd')};
 };
 const sheet=(page:Page)=>page.locator('dialog.thread-sheet');
 const sheetItems=async(page:Page)=>{ await expect(sheet(page)).toBeVisible(); return sheet(page).locator('.menu__item').allInnerTexts(); };
 // Each gesture has a page of its own: a scroll's fling goes on firing scroll events, which end a long press.
 const phone=async(page:Page)=>{
  await signIn(page,'omar@example.com','/c/rs-learning/chat');
  await openNavigation(page);
  const row=chatRow(page,2); await expect(row).toBeVisible({timeout:20000});
  // On a phone the row's ⋯ opens a sheet (#4435), which the list gives way to and comes back from.
  await row.locator('.thread-more').click();
  const expected=await sheetItems(page);
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.locator('.sidebar.is-open')).toHaveCount(1);
  const {x,y}=await centre(row);
  const hand=await finger(page);
  // The page's clock stands still and its timers are the test's to run, so a half second passes at once and by no machine's speed.
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now()+60000));
  return {x,y,hand,expected};
 };
 test('a finger that moves is a scroll and opens nothing',async({page})=>{
  test.setTimeout(120000);
  const {x,y,hand}=await phone(page);
  await hand.down(x,y);
  await hand.move(x,y+40);
  await page.clock.runFor(900);
  await hand.up();
  await expect(sheet(page)).toHaveCount(0);
 });
 test('a finger that rests for half a second opens the row\'s menu',async({page})=>{
  test.setTimeout(120000);
  const {x,y,hand,expected}=await phone(page);
  await hand.down(x,y);
  await page.clock.runFor(400);
  await expect(sheet(page)).toHaveCount(0);
  await page.clock.runFor(200);
  await expect(sheet(page)).toBeVisible();
  await hand.up();
  expect(await sheetItems(page)).toEqual(expected);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(page).toHaveURL(/\/chat/);
 });
});
