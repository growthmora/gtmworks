import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { test, expect, freshSeed, laneRunAsync as query } from './fresh-seed';
import type { APIRequestContext, Browser, FrameLocator, Page } from '@playwright/test';
import { signIn } from './sign-in';

// #4547: Work and the Plan tab open the board the person viewed last, the board's name is its switcher, and Create board
// opens its form over the board. Through gtmworks's gate, in the browser, on a computer (1440) and on a phone (390).
const slug='rs-learning', frame=`/c/${slug}/plan`, addon=`${frame}/addon`, work=`/c/${slug}/work`;
const aleem='10000000-0000-0000-0000-000000000003', owner='20000000-0000-0000-0000-000000000001', reviewer='20000000-0000-0000-0000-000000000003';
const {en}=cataloguesOf('addons/plan-board/messages');
const fill=(said:string,...values:string[])=>said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');
const sizes=[1440,390];
const longArabic='خطة محتوى الحملة الجديدة لشهر رمضان والعيد وكل ما بعدهما من مواسم التخفيضات والعروض الكبيرة';
const longEnglish='The content plan of the new season with every campaign, reel, carousel and newsletter that follows it';

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string,width=1440,path=`/c/${slug}/numbers`) {
 const context=await browser.newContext(width<600?{viewport:{width,height:844},isMobile:true,hasTouch:true}:{viewport:{width,height:900}});
 const page=await context.newPage();
 await signIn(page,email,path);
 return {context,page,request:page.request,inner:page.frameLocator('iframe[name="gw-plan"]')};
}
async function call(request:APIRequestContext,method:string,path:string,body?:unknown,at=addon) {
 const answer=await request.fetch(`${at}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 const text=await answer.text();
 return {status:answer.status(),body:text?JSON.parse(text):null};
}
const make=async(request:APIRequestContext,name:string,visibility='company',at=addon)=>(await call(request,'POST','boards',{name,visibility},at)).body.id as string;
/** A board opened through the gate, as the frame opens it: the person views it. */
const view=async(request:APIRequestContext,board:string,at=addon)=>expect((await request.get(`${at}/b/${board}`)).status()).toBe(200);
/** Where the server sends the person's /work now. */
const workOf=async(request:APIRequestContext,at=slug)=>{ const answer=await request.get(`/c/${at}/work`,{maxRedirects:0}); expect(answer.status()).toBe(307); return answer.headers().location; };
const place=(page:Page,key:string)=>page.locator(`.shell-rail [data-place="${key}"]:visible, .shell-tabbar [data-place="${key}"]:visible`);
const nameOf=(inner:FrameLocator,name:string)=>inner.getByRole('button',{name:fill(en.boardNameSwitches,name),exact:true});
const drawn=async(inner:FrameLocator)=>{ await expect(inner.locator('html')).toHaveAttribute('data-wired','true'); await expect(inner.locator('#canvas')).toHaveAttribute('aria-busy','false'); };

test('the board Work opens is the person\'s own, in the Company they are in, and passes over what they may not open (#4547)',async({browser})=>{
 const admin=await signedIn(browser,'omar@example.com'), member=await signedIn(browser,'reviewer@example.com'), viewer=await signedIn(browser,'viewer@example.com');
 try {
  // Nothing viewed yet: Home.
  expect(await workOf(member.request)).toBe(frame);
  const first=await make(admin.request,'First viewed'), second=await make(admin.request,'Second viewed'), closed=await make(admin.request,'Closed after'),
   template=await make(admin.request,'A template'), gone=await make(admin.request,'Deleted after'), secret=await make(admin.request,'Private after','private');
  expect((await call(admin.request,'POST',`boards/${secret}/members`,{person:reviewer,role:'member'})).status).toBe(201);
  for(const board of [first,second,template,closed,gone,secret]) await view(member.request,board);
  expect(await workOf(member.request)).toBe(`${frame}/b/${secret}`);
  // Each is passed over for the one before it: no longer theirs to read, deleted, closed, and made a template.
  expect((await call(admin.request,'DELETE',`boards/${secret}/members/${reviewer}`)).status).toBeLessThan(300);
  expect(await workOf(member.request)).toBe(`${frame}/b/${gone}`);
  expect((await call(admin.request,'PATCH',`boards/${gone}`,{closed:true})).status).toBe(200);
  expect((await call(admin.request,'DELETE',`boards/${gone}`)).status).toBeLessThan(300);
  expect(await workOf(member.request)).toBe(`${frame}/b/${closed}`);
  expect((await call(admin.request,'PATCH',`boards/${closed}`,{closed:true})).status).toBe(200);
  expect((await call(admin.request,'PUT',`boards/${template}/template`,{template:true})).status).toBe(200);
  expect(await workOf(member.request)).toBe(`${frame}/b/${second}`);
  // Theirs alone: someone else in the Company has their own, or Home.
  await view(admin.request,first);
  expect(await workOf(admin.request)).toBe(`${frame}/b/${first}`);
  expect(await workOf(viewer.request)).toBe(frame);
  expect(await workOf(member.request)).toBe(`${frame}/b/${second}`);
  // And of each Company its own.
  await query(`insert into public.company_addons (company_id,addon,turned_on,changed_by) values ('${aleem}','plan-board',true,'${owner}')
   on conflict (company_id,addon) do update set turned_on=true`);
  expect(await workOf(admin.request,'aleem')).toBe('/c/aleem/plan');
  const there=await make(admin.request,'Another Company\'s','company','/c/aleem/plan/addon');
  await view(admin.request,there,'/c/aleem/plan/addon');
  expect(await workOf(admin.request,'aleem')).toBe(`/c/aleem/plan/b/${there}`);
  expect(await workOf(admin.request)).toBe(`${frame}/b/${first}`);
  // The addresses that led to Home still do.
  expect((await member.request.get(frame,{maxRedirects:0})).status()).toBe(200);
  // With none left, Home.
  await query(`update plan_board.boards set closed_at=now() where company_id='10000000-0000-0000-0000-000000000001'`);
  expect(await workOf(member.request)).toBe(frame);
 } finally { await Promise.all([admin.context.close(),member.context.close(),viewer.context.close()]); }
});

for(const width of sizes) {
 test(`Work and the Plan tab open the last board with one press, never Home first, and Back leaves it, at ${width} (#4547)`,async({browser})=>{
  const {context,page,request,inner}=await signedIn(browser,'reviewer@example.com',width);
  try {
   const a=await make(request,`Board A ${width}`), b=await make(request,`Board B ${width}`);
   await view(request,a);
   // Every page the Plan board's frame shows, in order.
   const shown:string[]=[];
   page.on('framenavigated',one=>{ const {pathname}=new URL(one.url()); if(one!==page.mainFrame()&&pathname.startsWith(addon)) shown.push(pathname); });
   await place(page,'work').click();
   await expect(page).toHaveURL(`${frame}/b/${a}`);
   await drawn(inner);
   // Another board opened inside, then Chats, then Work: the last one viewed, not the one the browser opened before.
   await nameOf(inner,`Board A ${width}`).click();
   await inner.locator('#switcher').getByRole('link',{name:fill(en.openBoard,`Board B ${width}`)}).first().click();
   await expect(page).toHaveURL(`${frame}/b/${b}`);
   await place(page,'inbox').click();
   await expect(page).toHaveURL(/\/approvals$/);
   await place(page,'work').click();
   await expect(page).toHaveURL(`${frame}/b/${b}`);
   await drawn(inner);
   expect(shown).toEqual([a,b,b].map(board=>`${addon}/b/${board}`));
   // Back goes to the page the person came from.
   await page.goBack();
   await expect(page).toHaveURL(/\/approvals$/);
   // The Kanban page's Plan tab opens it too.
   await page.goto(`${work}/kanban`);
   await page.getByRole('navigation',{name:'Work'}).getByRole('link',{name:'Plan'}).click();
   await expect(page).toHaveURL(`${frame}/b/${b}`);
   await drawn(inner);
   // With the Plan board's Home on screen, Work goes to the board, and Back returns to Home.
   await page.goto(frame);
   await expect(inner.getByRole('heading',{name:en.planBoards})).toHaveCount(1);
   await place(page,'work').click();
   await expect(page).toHaveURL(`${frame}/b/${b}`);
   await page.goBack();
   await expect(page).toHaveURL(frame);
   // So does the Plan tab the Plan board's own pages draw.
   await inner.getByRole('navigation',{name:en.workTabsName}).getByRole('link',{name:en.workTabPlan}).click();
   await expect(page).toHaveURL(`${frame}/b/${b}`);
   // B is drawn, so it was asked for before A below: the board asked for last is the one Work opens.
   await drawn(inner);
   // And Work in the search box, whichever board an address led to before.
   await view(request,a);
   await page.goto(`/c/${slug}/numbers`);
   const box=page.getByRole('dialog',{name:'Search'});
   // The key is heard once the page is hydrated (command-search.spec.ts pressSearchKey).
   await expect.poll(async()=>{ if(!await box.isVisible()) await page.keyboard.press('Control+k'); return box.isVisible(); }).toBe(true);
   await box.getByRole('combobox',{name:'Search'}).fill('work');
   await box.getByRole('option',{name:'Work',exact:true}).click();
   await expect(page).toHaveURL(`${frame}/b/${a}`);
   // A last board that cannot be read opens Home, and says nothing of its own.
   await page.goto(`/c/${slug}/numbers`);
   await page.route('**/api/me/last-board',route=>route.abort());
   await place(page,'work').click();
   await expect(page).toHaveURL(frame);
   await expect(inner.getByRole('heading',{name:en.planBoards})).toHaveCount(1);
   await expect(page.locator('.toast')).toHaveCount(0);
  } finally { await context.close(); }
 });

 test(`the board's name opens the switcher from a press, the keyboard and B, and is renamed from the menu, at ${width} (#4547)`,async({browser})=>{
  const {context,page,request,inner}=await signedIn(browser,'reviewer@example.com',width);
  const viewer=await signedIn(browser,'viewer@example.com',width);
  const visitor=await browser.newContext({viewport:{width,height:844}});
  try {
   const name=`Named ${width}`, board=await make(request,name);
   await page.goto(`${frame}/b/${board}`);
   await drawn(inner);
   const button=nameOf(inner,name), switcher=inner.getByRole('dialog',{name:en.switchBoards}), search=switcher.getByRole('searchbox',{name:en.switchSearch});
   await expect(button).toHaveAttribute('aria-expanded','false');
   await button.click();
   await expect(switcher).toBeVisible();
   await expect(button).toHaveAttribute('aria-expanded','true');
   // What it held, it holds: the boards by section, their stars, and the ways to all of them and to a new one.
   await expect(switcher.getByText(en.switchRecent)).toBeVisible();
   await expect(switcher.getByText(en.yourWorkspaces)).toBeVisible();
   await switcher.getByRole('button',{name:en.starBoard,exact:true}).first().click();
   await expect(switcher.getByText(en.starredBoards)).toBeVisible();
   await expect(switcher.getByRole('link',{name:en.allBoards})).toHaveAttribute('href','./');
   await expect(switcher.getByRole('button',{name:en.createBoard})).toBeVisible();
   await page.keyboard.press('Escape');
   await expect(switcher).toBeHidden();
   await expect(button).toBeFocused();
   // From the keyboard: Enter on the name, a search, the arrows through what it found, and Escape.
   await page.keyboard.press('Enter');
   await expect(search).toBeFocused();
   await page.keyboard.type(name);
   await expect(switcher.locator('.switch-board').first()).toContainText(name);
   await page.keyboard.press('ArrowDown');
   await expect(switcher.locator('.switch-board').first()).toBeFocused();
   await page.keyboard.press('ArrowUp');
   await expect(search).toBeFocused();
   await page.keyboard.press('Escape');
   await expect(button).toBeFocused();
   // B, from the board itself.
   await button.evaluate(element=>(element as HTMLElement).blur());
   await page.keyboard.press('b');
   await expect(search).toBeFocused();
   await page.keyboard.press('Escape');
   await expect(switcher).toBeHidden();
   // And again from the name, which has the focus now.
   await expect(button).toBeFocused();
   await page.keyboard.press('b');
   await expect(search).toBeFocused();
   await page.keyboard.press('Escape');

   // Rename board, in the menu: Escape keeps the name, Enter saves it.
   const menu=inner.getByRole('dialog',{name:en.boardMenu}), rename=menu.getByRole('button',{name:en.renameBoard,exact:true}), field=inner.getByRole('textbox',{name:en.boardName});
   for(const [key,typed,after] of [['Escape','Not this one',name],['Enter',longArabic,longArabic]] as const) {
    await inner.getByRole('button',{name:en.boardMenu,exact:true}).click();
    await rename.click();
    await expect(menu).toBeHidden();
    await expect(field).toBeFocused();
    await field.fill(typed);
    await page.keyboard.press(key);
    await expect(nameOf(inner,after)).toBeFocused();
   }
   await expect.poll(()=>query(`select name from plan_board.boards where id='${board}'`)).toBe(longArabic);

   // A long name, in either script, is cut and pushes nothing out of the head.
   for(const long of [longArabic,longEnglish]) {
    expect((await call(request,'PATCH',`boards/${board}`,{name:long})).status).toBe(200);
    await expect(nameOf(inner,long)).toBeVisible();
    await expect(nameOf(inner,long)).toHaveAttribute('title',long);
    const box=(await nameOf(inner,long).boundingBox())!, end=(await inner.locator('#board-menu-button').boundingBox())!;
    expect(await nameOf(inner,long).locator('bdi').evaluate(words=>words.scrollWidth>words.clientWidth||words.scrollHeight>words.clientHeight),'the name is cut').toBe(true);
    expect(end.x+end.width).toBeLessThanOrEqual(width);
    expect(end.x).toBeGreaterThanOrEqual(box.x+box.width);
    if(width<600) expect(box.height).toBeGreaterThanOrEqual(44);
   }
   await page.screenshot({path:test.info().outputPath(`board-name-${width}.png`)});

   // A Viewer switches boards, and renames and makes none.
   await viewer.page.goto(`${frame}/b/${board}`);
   await drawn(viewer.inner);
   await nameOf(viewer.inner,longEnglish).click();
   const theirs=viewer.inner.getByRole('dialog',{name:en.switchBoards});
   await expect(theirs.getByRole('link',{name:en.allBoards})).toBeVisible();
   await expect(theirs.locator('.switch-board').first()).toBeVisible();
   await expect(theirs.getByRole('button',{name:en.createBoard})).toHaveCount(0);
   await viewer.page.keyboard.press('Escape');
   await viewer.inner.getByRole('button',{name:en.boardMenu,exact:true}).click();
   await expect(viewer.inner.getByRole('button',{name:en.aboutBoard})).toBeVisible();
   await expect(viewer.inner.getByRole('button',{name:en.renameBoard,exact:true})).toHaveCount(0);
   await viewer.page.keyboard.press('Escape');
   if(width>600) {
    await viewer.inner.getByRole('button',{name:en.createBtn,exact:true}).click();
    await expect(viewer.inner.getByRole('link',{name:en.startTemplate})).toBeVisible();
    await expect(viewer.inner.locator('#menu-create-board')).toHaveCount(0);
   }
   expect((await viewer.request.get(`${addon}/create-board`)).status()).toBe(404);

   // A public board's visitor reads the name as words.
   expect((await call(request,'PATCH',`boards/${board}`,{visibility:'public'})).status).toBe(200);
   const seen=await visitor.newPage();
   await seen.goto(`${frame}/b/${board}`);
   const read=seen.frameLocator('iframe');
   await drawn(read);
   await expect(read.getByRole('heading',{level:1,name:longEnglish,exact:true})).toBeVisible();
   await expect(read.locator('#board-name button')).toHaveCount(0);
  } finally { await Promise.all([context.close(),viewer.context.close(),visitor.close()]); }
 });

 test(`Create board opens its form over the board, says why a name is refused and opens the board made, at ${width} (#4547)`,async({browser})=>{
  const {context,page,request,inner}=await signedIn(browser,'reviewer@example.com',width);
  try {
   const name=`Behind ${width}`, board=await make(request,name);
   expect((await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).status).toBe(201);
   await page.goto(`${frame}/b/${board}`);
   await drawn(inner);
   const form=inner.getByRole('dialog',{name:en.createBoard}), title=form.getByRole('textbox',{name:en.boardTitle}), create=form.getByRole('button',{name:en.create,exact:true});
   // The page behind is the same page throughout: a mark put on it stays.
   await inner.locator('html').evaluate(html=>{ html.dataset.mark='kept'; });
   const openers:Array<[string,()=>Promise<void>]>=[['switcher-button',async()=>{ await nameOf(inner,name).click(); await inner.getByRole('dialog',{name:en.switchBoards}).getByRole('button',{name:en.createBoard}).click(); }]];
   // The head has no Create menu on a phone.
   if(width>600) openers.push(['tb-create',async()=>{ await inner.getByRole('button',{name:en.createBtn,exact:true}).click(); await inner.locator('#menu-create-board').click(); }]);
   for(const [opener,open] of openers) {
    await open();
    await expect(form).toBeVisible();
    await expect(title).toBeFocused();
    await expect(inner.locator('.list-name',{hasText:'Ideas'})).toBeVisible();
    await page.screenshot({path:test.info().outputPath(`create-board-${opener}-${width}.png`)});
    await page.keyboard.press('Escape');
    await expect(form).toBeHidden();
    await expect(inner.locator(`#${opener}`)).toBeFocused();
   }
   await expect(inner.locator('html')).toHaveAttribute('data-mark','kept');

   // A blank name is refused in the form, and so is what the server refuses, over what was typed.
   await openers[0]![1]();
   await create.click();
   await expect(form.getByRole('alert')).toHaveText(en.boardNameNeeded);
   await expect(title).toBeFocused();
   await title.fill(`Made ${width}`);
   await page.route('**/addon/api/boards',route=>route.request().method()==='POST'?route.fulfill({status:400,contentType:'application/json',body:'{"error":"nameTooLong"}'}):route.continue());
   await create.click();
   await expect(form.getByRole('alert')).toHaveText(en.nameTooLong);
   await expect(title).toHaveValue(`Made ${width}`);
   await page.unroute('**/addon/api/boards');
   // Closed and opened again, it still holds what was typed.
   await page.keyboard.press('Escape');
   await openers[0]![1]();
   await expect(title).toHaveValue(`Made ${width}`);
   await form.getByRole('radio',{name:en.colourGreen,exact:true}).check({force:true});
   await create.click();
   await expect(nameOf(inner,`Made ${width}`)).toBeVisible();
   await expect(page).toHaveURL(new RegExp(`${frame}/b/[0-9a-f-]{36}$`));
   const made=page.url().split('/b/')[1];
   expect(made).not.toBe(board);
   expect((await call(request,'GET',`boards/${made}`)).body.background).toMatchObject({colour:'green'});
   // It is the last board viewed now, and Back returns to the one it was made over.
   expect(await workOf(request)).toBe(`${frame}/b/${made}`);
   await page.goBack();
   await expect(page).toHaveURL(`${frame}/b/${board}`);
  } finally { await context.close(); }
 });
}
