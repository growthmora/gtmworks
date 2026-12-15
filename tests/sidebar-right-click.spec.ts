import { test, expect, freshSeed, type Locator, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { openNavigation, signIn } from './sign-in';

// #2532 (spec #2531, ADR 0053): a right-click on a Conversation or a Project in the sidebar opens that row's own ⋯ menu
// at the pointer, with exactly the ⋯ menu's items; the same menu opens with a long press on a touch screen and with
// Shift+F10 or the menu key on the focused row; and the browser's own menu stays on selected text, in a text field, with
// Shift held, and on an empty spot. Every wait is on what the page shows, but a long press is half a second of holding.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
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
 query(`update public.people set language='en' where id in ('${omar}','${viewer}')`);
 query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${main}');
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${mira}','${company}','${randomUUID()}','Mira',false,'${miraProfile}');
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${viewer}','${lead}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${main}',true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
 // Three of the Owner's Conversations with Lead and one of the Viewer's, each its own Engine session.
 for(const [n,person] of [[1,omar],[2,omar],[3,omar],[4,viewer]] as const) {
  query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,created_at) values ('${chatId(n)}','${company}','${person}','${lead}','Lead','session-${made}-${n}',now()-interval '${5-n} hours')`);
  fake.settings.sessions.set(`session-${made}-${n}`,{profile:main,messages:[{role:'user',content:`Right-click plan ${n}`,timestamp:Math.floor(Date.now()/1000)-(5-n)*3600}]});
 }
 fake.settings.chat.projects.clear();
 const work=`/opt/data/work/${miraProfile}`;
 fake.settings.files.set(work,[{name:'launch',isFolder:true}]);
 fake.settings.files.set(`${work}/launch`,[]);
});
test.afterAll(async()=>{ await fake.close(); });

const chatRow=(page:Page,n:number)=>page.locator('.thread-row').filter({has:page.getByRole('link',{name:`Right-click plan ${n}`})}).first();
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
 await chatRow(page,3).click({button:'right'});
 await expect(menu).toHaveCount(1);
 await expect(menu).toHaveAttribute('aria-label','More: Right-click plan 3');
 expect((await menu.boundingBox())!.y).not.toBe(first.y);
 // The row's own ⋯ button moves a menu opened at the pointer under itself. The pointer is past the ⋯ button, at the
 // row's far end, so the menu opens beside the button whichever way it fits, up or down, and leaves it to be pressed: a
 // menu at the row's start spans the row and covers it wherever there is room below the row (#3512). Row 3's menu,
 // opened at its middle, would be over that end of row 1 too, so it is closed first. Row 1's right-click at its start,
 // left of row 3's menu, replaces that menu too; its own menu then spans row 1, so it is closed before the far end's.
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
 await page.getByRole('menuitem',{name:'Archive the conversation'}).click();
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
 await row.locator('.od-truncate').click({button:'right'});
 await expect.poll(answered).toBe(false);
 await expect(page.getByRole('menu')).toHaveCount(0);
 await page.evaluate(()=>getSelection()!.removeAllRanges());
 // A text field inside the row.
 await row.evaluate(element=>{ const field=document.createElement('input'); field.id='probe-field'; field.style.cssText='width:80px;height:20px'; element.append(field); });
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

test('in Arabic the menu is laid out right to left and opens toward the inside of the window',async({page})=>{
 test.setTimeout(120000);
 query(`update public.people set language='ar' where id='${omar}'`);
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/chat');
  await projectsDrawn(page);
  const row=page.locator('.thread-row').filter({has:page.locator('a[title^="Right-click plan 2"]')}).first();
  await expect(row).toBeVisible({timeout:20000});
  expect(await page.locator('html').getAttribute('dir')).toBe('rtl');
  const expected=await (async()=>{ await row.hover(); await row.locator('.thread-more').click(); const menu=page.getByRole('menu'); await expect(menu).toBeVisible(); const items=await itemsOf(menu); await page.keyboard.press('Escape'); await expect(menu).toHaveCount(0); return items; })();
  const {x}=await centre(row);
  await row.click({button:'right'});
  const menu=page.getByRole('menu'); await expect(menu).toBeVisible();
  expect(await menu.evaluate(element=>getComputedStyle(element).direction)).toBe('rtl');
  expect(await itemsOf(menu)).toEqual(expected);
  expect(expected).toEqual(expect.arrayContaining(['افتح في تبويب جديد','انسخ الرابط']));
  const place=(await menu.boundingBox())!;
  // Right to left: the menu ends at the pointer and opens toward the window's inside.
  expect(Math.abs(place.x+place.width-x)).toBeLessThan(3);
  expect(place.x).toBeGreaterThanOrEqual(0);
  await page.keyboard.press('Escape');
 } finally { query(`update public.people set language='en' where id='${omar}'`); }
});

test.describe('on a phone',()=>{
 test.use({hasTouch:true,viewport:{width:390,height:844},isMobile:true});
 // One protocol session holds a finger from its touch start to its end.
 const finger=async(page:Page)=>{
  const session=await page.context().newCDPSession(page);
  const send=(type:'touchStart'|'touchMove'|'touchEnd',x?:number,y?:number)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:x===undefined?[]:[{x,y:y!}]});
  return {down:(x:number,y:number)=>send('touchStart',x,y),move:(x:number,y:number)=>send('touchMove',x,y),up:()=>send('touchEnd')};
 };
 // Each gesture has a page of its own: a scroll's fling goes on firing scroll events, which end a long press.
 const phone=async(page:Page)=>{
  await signIn(page,'omar@example.com','/c/rs-learning/chat');
  await openNavigation(page);
  const row=chatRow(page,2); await expect(row).toBeVisible({timeout:20000});
  const expected=await dotsItems(page,row);
  await openNavigation(page);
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
  await expect(page.getByRole('menu')).toHaveCount(0);
 });
 test('a finger that rests for half a second opens the row\'s menu',async({page})=>{
  test.setTimeout(120000);
  const {x,y,hand,expected}=await phone(page);
  await hand.down(x,y);
  await page.clock.runFor(400);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.clock.runFor(200);
  const menu=page.getByRole('menu'); await expect(menu).toBeVisible();
  await hand.up();
  expect(await itemsOf(menu)).toEqual(expected);
  await expect(page).toHaveURL(/\/chat/);
 });
});
