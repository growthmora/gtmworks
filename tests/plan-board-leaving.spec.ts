import { test, expect, freshSeed } from './fresh-seed';
import type { Browser, FrameLocator, Page } from '@playwright/test';
import { holdsPage } from './held-page';
import { signIn } from './sign-in';

// #4226: what a person changed on a Plan board is saved when they go on to another page of gtmworks at once. The page's
// writes go one after another, so on a slow line, or behind a file on its way, some still wait as the page is left. The
// line is made slow in the browser: each write of a card is held until the test lets it go.
const frame='/c/pq-learning/plan', addon='/c/pq-learning/plan/addon';
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function opened(browser:Browser) {
 const context=await browser.newContext({viewport:{width:1440,height:900}});
 const page=await context.newPage();
 await signIn(page,'reviewer@example.com',frame);
 const call=async(method:string,path:string,body?:unknown)=>{
  const answer=await page.request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
  return JSON.parse(await answer.text()||'null');
 };
 const board=(await call('POST','boards',{name:'Launch'})).id as string;
 const lists:string[]=[], cards:string[]=[];
 for(const name of ['Ideas','Doing']) lists.push((await call('POST',`boards/${board}/lists`,{name})).id);
 for(const name of ['Post','Story','Reel']) cards.push((await call('POST',`lists/${lists[0]}/cards`,{name})).id);
 /** The cards done and the files attached, as they are saved. */
 const saved=async()=>{
  const read=await Promise.all(cards.map(card=>call('GET',`cards/${card}`))) as {name:string,complete:boolean,attachments:{name:string,size:number}[]}[];
  return {done:read.filter(card=>card.complete).map(card=>card.name).sort(),files:read.flatMap(card=>card.attachments).map(file=>[file.name,file.size])};
 };
 return {context,page,board,cards,saved};
}
/** The board in its frame, its cards drawn. */
async function drawn(page:Page,board:string,card:string) {
 await page.goto(`${frame}/b/${board}`);
 const inside=page.frameLocator('iframe');
 await inside.locator('#canvas[aria-busy="false"]').waitFor();
 await inside.locator(`[data-card="${card}"]`).waitFor();
 return inside;
}
/** A card marked complete by the box its front shows under the pointer. */
async function completed(inside:FrameLocator,card:string) {
 const front=inside.locator(`[data-card="${card}"]`);
 await front.hover();
 await front.locator('.front-complete').click();
}
/** Every write of a card held at the browser until it is let go. */
async function held(page:Page) {
 const waiting:(()=>void)[]=[]; let open=false;
 // Opening a card says so to the store beside the queue: it is let through.
 await page.route(url=>/\/addon\/api\/cards\//.test(url.pathname)&&!url.pathname.endsWith('/viewed'),async route=>{
  if(route.request().method()!=='GET'&&!open) await new Promise<void>(go=>waiting.push(go));
  await route.continue().catch(()=>{});
 });
 return {asked:()=>waiting.length,letGo:()=>{ open=true; waiting.splice(0).forEach(go=>go()); }};
}

test('changes made just before going to another page of gtmworks are saved, a file among them (#4226)',async({browser})=>{
 const {context,page,board,cards,saved}=await opened(browser);
 try {
  const inside=await drawn(page,board,cards[0]);
  const line=await held(page);
  // One on its way; behind it a file and another card's change.
  await completed(inside,cards[0]);
  await expect.poll(line.asked).toBe(1);
  await inside.locator(`[data-card="${cards[1]}"] .card-name`).click();
  await inside.locator('.card-window [data-focus="attach-action"]').click();
  await inside.locator('.popover input[type=file]').setInputFiles({name:'Łódź product ad.png',mimeType:'image/png',buffer:Buffer.alloc(200_000,7)});
  await inside.locator('.card-window').press('Escape');
  await completed(inside,cards[2]);
  // Another page of gtmworks's, opened in the same tab: the board is gone from it, and what it had not saved is sent on.
  await page.getByRole('navigation').locator('a[href^="/c/pq-learning/"]:visible').first().click();
  await expect(page.locator('iframe')).toHaveCount(0);
  expect(line.asked()).toBe(1);
  expect(await saved()).toEqual({done:[],files:[]});
  line.letGo();
  await expect.poll(saved,{timeout:20000}).toEqual({done:['Post','Reel'],files:[['Łódź product ad.png',200_000]]});
 } finally { await context.close(); }
});

test('the Kanban tab opens at once with a change on its way, which is saved, and closing or reloading the page asks first (#4226, #5284)',async({browser})=>{
 const {context,page,board,cards,saved}=await opened(browser);
 try {
  const inside=await drawn(page,board,cards[0]);
  const line=await held(page);
  const asked:string[]=[];
  page.on('dialog',dialog=>{ asked.push(dialog.type()); void dialog.dismiss(); });
  await completed(inside,cards[0]);
  await completed(inside,cards[1]);
  await expect.poll(line.asked).toBe(1);
  expect(await holdsPage(page),'a board not saved yet does not load the page itself (#5814)').toBe(true);
  // Reloaded, and the person stays: the board is as it was, with its changes still on their way.
  await page.reload({timeout:3000}).catch(()=>{});
  expect(asked).toEqual(['beforeunload']);
  await expect(inside.locator(`[data-card="${cards[1]}"]`)).toHaveClass(/complete/);
  // The app around the board is not loaded again: what stands on its window is there on Kanban.
  await page.evaluate(()=>{ Object.assign(window,{sameApp:true}); });
  await inside.getByRole('link',{name:'Kanban'}).click();
  await page.waitForURL(/\/work\/kanban\?board=default$/);
  await expect(page.locator('iframe')).toHaveCount(0);
  expect(await page.evaluate(()=>'sameApp' in window)).toBe(true);
  expect(await saved()).toEqual({done:[],files:[]});
  line.letGo();
  await expect.poll(saved,{timeout:20000}).toEqual({done:['Post','Story'],files:[]});
  await expect.poll(()=>holdsPage(page)).toBe(false);
  expect(asked,'leaving for Kanban asks nothing').toEqual(['beforeunload']);
 } finally { await context.close(); }
});

test('the browser is asked to hold the page back only while something is unsaved (#4301)',async({browser})=>{
 const {context,page,board,cards,saved}=await opened(browser);
 try {
  // How many listeners gtmworks's own page has for its end, counted as they are put on and taken off.
  await page.addInitScript(()=>{
   if(window!==window.top) return;
   const held=new Set<unknown>(); Object.assign(window,{holdingBack:()=>held.size});
   const {addEventListener:add,removeEventListener:remove}=window;
   const counted=(own:typeof add,count:(listener:unknown)=>void)=>function(this:Window,...asked:unknown[]) { if(asked[0]==='beforeunload') count(asked[1]); return Reflect.apply(own,this??window,asked) as void; };
   window.addEventListener=counted(add,listener=>{ held.add(listener); }) as typeof add;
   window.removeEventListener=counted(remove as typeof add,listener=>{ held.delete(listener); }) as typeof remove;
  });
  const holdingBack=()=>page.evaluate(()=>(window as unknown as {holdingBack:()=>number}).holdingBack());
  const inside=await drawn(page,board,cards[0]);
  await expect.poll(holdingBack).toBe(0);
  const line=await held(page);
  await completed(inside,cards[0]);
  await completed(inside,cards[1]);
  await expect.poll(holdingBack).toBe(1);
  line.letGo();
  await expect.poll(holdingBack,{timeout:15000}).toBe(0);
  expect(await saved()).toEqual({done:['Post','Story'],files:[]});
 } finally { await context.close(); }
});

test('what is added and changed while the connection is gone stays on the board, and is saved once it is back (#5231)',async({browser})=>{
 const {context,page,board,cards,saved}=await opened(browser);
 try {
  const inside=await drawn(page,board,cards[0]);
  const list=inside.locator('[data-list]').first(), names=list.locator('.card .card-name');
  await context.setOffline(true);
  await list.getByRole('button',{name:'Add a card'}).click();
  for(const words of ['Call the roaster about the lids','Ask for the price list']) { await page.keyboard.type(words); await page.keyboard.press('Enter'); }
  await expect(inside.locator('#status')).toHaveText('You’re offline. Your changes are saved once you’re connected.');
  await completed(inside,cards[0]);
  const all=['Post','Story','Reel','Call the roaster about the lids','Ask for the price list'];
  await expect(names).toHaveText(all);
  // What the person writes next is theirs through the board's catching up.
  await list.getByRole('textbox',{name:'Card title'}).fill('Half a tit');
  await context.setOffline(false);
  const stored=async()=>((await (await page.request.get(`${addon}/api/boards/${board}`)).json()) as {lists:{cards:{name:string}[]}[]}).lists[0].cards.map(card=>card.name);
  await expect.poll(stored,{timeout:20000}).toEqual(all);
  await expect.poll(saved).toEqual({done:['Post'],files:[]});
  await expect(names).toHaveText(all);
  await expect(list.getByRole('textbox',{name:'Card title'})).toHaveValue('Half a tit');
  // Each is a card of the board now: it opens.
  await names.nth(3).click();
  await expect(inside.getByRole('dialog',{name:'Call the roaster about the lids'})).toBeVisible();
 } finally { await context.close(); }
});

test('another page asked for while the connection is gone opens once it is back, and what waited on the board is saved (#5231)',async({browser})=>{
 const {context,page,board,cards,saved}=await opened(browser);
 try {
  const inside=await drawn(page,board,cards[0]);
  await context.setOffline(true);
  await completed(inside,cards[0]);
  await completed(inside,cards[2]);
  await page.getByRole('navigation').locator('a[href^="/c/pq-learning/"]:visible').first().click();
  await context.setOffline(false);
  await expect(page.locator('iframe')).toHaveCount(0);
  await expect.poll(saved,{timeout:20000}).toEqual({done:['Post','Reel'],files:[]});
 } finally { await context.close(); }
});
