import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { test, expect, freshSeed } from './fresh-seed';
import type { APIRequestContext, Browser, BrowserContext, Page, Route } from '@playwright/test';
import { signIn } from './sign-in';

// #3419: what a person waits on is drawn first. A board is drawn while its live connection is refused (#3089's rule); a
// card moved, a comment sent and a checklist item ticked are drawn before their request is answered, and one the Add-on
// refuses is said and put back as the board holds it (ADR 0064). The page measures each, and sends what it measured to the
// Add-on's `POST api/timings`, which writes the `plan_opened`, `card_opened` and `plan_wrote` lines
// (docs/production-logs.md). scripts/plan-board-open-measure.mjs times the same acts on a board of 200 cards.
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const {en}=cataloguesOf('addons/plan-board/messages');
test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email='manager@example.com') {
 const context=await browser.newContext({viewport:{width:1280,height:900}});
 const page=await context.newPage();
 await signIn(page,email,frame);
 return {context,page,request:page.request};
}
function read(text:string) { try { return text?JSON.parse(text):null; } catch { return text; } }
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 return {status:answer.status(),body:read(await answer.text())};
}
async function boardWith(request:APIRequestContext,name:string) {
 const board=(await call(request,'POST','boards',{name})).body.id as string;
 const doing=(await call(request,'POST',`boards/${board}/lists`,{name:'Doing'})).body.id as string;
 const done=(await call(request,'POST',`boards/${board}/lists`,{name:'Done'})).body.id as string;
 const card=(await call(request,'POST',`lists/${doing}/cards`,{name:'Write the brief'})).body.id as string;
 const checklist=(await call(request,'POST',`cards/${card}/checklists`,{name:'Steps'})).body.made.id as string;
 const item=(await call(request,'POST',`checklists/${checklist}/items`,{name:'Outline'})).body.made.id as string;
 return {board,doing,done,card,item};
}
/** The Add-on's answers to one kind of write held until `release`, or refused with `status` when given. */
async function holdWrites(context:BrowserContext,method:string,path:RegExp,status?:number) {
 let release=()=>{};
 const released=new Promise<void>(done=>{ release=done; });
 const held:Route[]=[];
 await context.route(url=>path.test(url.pathname),async route=>{
  if(route.request().method()!==method) return route.continue();
  held.push(route);
  if(status) return route.fulfill({status,contentType:'application/json',body:JSON.stringify({error:'saveFailed'})});
  await released;
  await route.continue().catch(()=>{});
 });
 return {release,held};
}
const inside=(page:Page)=>page.frameLocator('iframe');

test('a board is drawn and its cards open while its live connection is refused (#3089, #3419)',async({browser})=>{
 const one=await signedIn(browser);
 try {
  const {board,card}=await boardWith(one.request,'Refused socket');
  await one.context.routeWebSocket(/\/plan\/addon\/live\?board=/,socket=>{ void socket.close({code:1011,reason:'refused'}); });
  await one.page.goto(`${frame}/b/${board}`);
  await expect(inside(one.page).locator(`.card[data-card="${card}"]`)).toContainText('Write the brief');
  await inside(one.page).locator(`.card[data-card="${card}"] .card-name`).click();
  await expect(inside(one.page).locator('.card-window #card-description')).toBeVisible();
 } finally { await one.context.close(); }
});

test('a comment, a tick and a move are drawn before the Add-on answers, and kept once it does (#3419)',async({browser})=>{
 const one=await signedIn(browser);
 try {
  const {board,done,card,item}=await boardWith(one.request,'Drawn first');
  await one.page.goto(`${frame}/b/${board}`);
  const page=inside(one.page);
  await page.locator(`.card[data-card="${card}"] .card-name`).click();
  await expect(page.locator(`li.item[data-item="${item}"]`)).toBeVisible();

  const comments=await holdWrites(one.context,'POST',/\/api\/cards\/[0-9a-f-]+\/comments$/);
  await page.locator('[data-focus="compose"]').first().click();
  await page.locator('.comment-editor textarea').first().fill('Drawn before its answer');
  await page.locator('.comment-editor textarea').first().press('Control+Enter');
  // Shown at once, marked as on its way, while its request is held.
  const pending=page.locator('[data-comment^="pending-"]');
  await expect(pending).toContainText('Drawn before its answer');
  await expect(pending).toHaveAttribute('aria-busy','true');
  expect(comments.held).toHaveLength(1);
  // The card has the keyboard as the comment goes, not once it is answered: a letter pressed meanwhile is the card's, and
  // none of the words sent (#5455).
  const written=page.locator('.comment-editor textarea'), dates=page.getByRole('dialog',{name:en.dates});
  await expect(page.locator('.card-window')).toBeFocused();
  await one.page.keyboard.press('d');
  await expect(dates).toBeVisible();
  await expect(written).toHaveValue('Drawn before its answer');
  await dates.getByRole('button',{name:en.close}).click();
  // Gone elsewhere before the answer: its box still closes, and the person is not pulled back from there.
  const title=page.getByRole('textbox',{name:en.cardTitle});
  await title.focus();
  comments.release();
  await expect(pending).toHaveCount(0);
  await expect(written).toHaveCount(0);
  await expect(title).toBeFocused();
  await expect(page.locator('[data-comment]',{hasText:'Drawn before its answer'})).toHaveCount(1);

  const ticks=await holdWrites(one.context,'PATCH',/\/api\/items\/[0-9a-f-]+$/);
  await page.locator(`li.item[data-item="${item}"] input[type=checkbox]`).check();
  await expect(page.locator(`li.item[data-item="${item}"]`)).toHaveClass(/\bchecked\b/);
  expect(ticks.held).toHaveLength(1);
  ticks.release();
  await expect.poll(async()=>(await call(one.request,'GET',`cards/${card}`)).body.checklists[0].items[0].checked).toBe(true);
  await one.page.keyboard.press('Escape');
  await one.page.keyboard.press('Escape');
  await expect(page.locator('.card-window')).toHaveCount(0);

  const moves=await holdWrites(one.context,'PATCH',new RegExp(`/api/cards/${card}$`));
  const from=await page.locator(`.card[data-card="${card}"] .card-name`).boundingBox();
  const to=await page.locator(`.list[data-list="${done}"] [data-cards]`).boundingBox();
  await one.page.mouse.move(from!.x+from!.width/2,from!.y+from!.height/2);
  await one.page.mouse.down();
  await one.page.mouse.move(from!.x+from!.width/2+10,from!.y+from!.height/2+10,{steps:2});
  await one.page.mouse.move(to!.x+to!.width/2,to!.y+16,{steps:12});
  await one.page.mouse.up();
  await expect(page.locator(`.list[data-list="${done}"] .card[data-card="${card}"]`)).toBeVisible();
  expect(moves.held).toHaveLength(1);
  moves.release();
  await expect.poll(async()=>(await call(one.request,'GET',`cards/${card}`)).body.list.id).toBe(done);
 } finally { await one.context.close(); }
});

test('the next card, gone to while a comment is on its way, shows its own comments (#5455)',async({browser})=>{
 const one=await signedIn(browser);
 try {
  const {board,doing,card}=await boardWith(one.request,'Gone on');
  const next=(await call(one.request,'POST',`lists/${doing}/cards`,{name:'Send the brief'})).body.id as string;
  expect((await call(one.request,'POST',`cards/${next}/comments`,{body:'Already here'})).status).toBe(201);
  // No socket: a board it had read again would read the card's comments with it.
  await one.context.routeWebSocket(/\/plan\/addon\/live\?board=/,socket=>{ void socket.close({code:1011,reason:'refused'}); });
  await one.page.goto(`${frame}/b/${board}`);
  const page=inside(one.page);
  await page.locator(`.card[data-card="${card}"] .card-name`).click();
  const comments=await holdWrites(one.context,'POST',/\/api\/cards\/[0-9a-f-]+\/comments$/);
  await page.locator('[data-focus="compose"]').click();
  await page.locator('.comment-editor textarea').fill('On its way');
  await page.locator('.comment-editor textarea').press('Control+Enter');
  // On to the next card at once, and the comment is answered before that card's comments are read.
  const reads=await holdWrites(one.context,'GET',new RegExp(`/api/cards/${next}/history$`));
  await one.page.keyboard.press('j');
  await expect(page.getByRole('textbox',{name:en.cardTitle})).toHaveValue('Send the brief');
  await expect.poll(()=>reads.held.length).toBe(1);
  // Its words are kept in the browser until the page has taken the answer.
  const kept=()=>one.page.evaluate(()=>localStorage.getItem('plan-board-unsent')??'');
  expect(await kept()).toContain('On its way');
  comments.release();
  await expect.poll(kept).not.toContain('On its way');
  reads.release();
  await expect(page.locator('.history-item.comment')).toContainText('Already here');
 } finally { await one.context.close(); }
});

test('a carried card is put somewhere only when its place changes, not at each step of the pointer (#5319)',async({browser})=>{
 const one=await signedIn(browser);
 try {
  const {board,doing,card}=await boardWith(one.request,'Carried far');
  const next=(await call(one.request,'POST',`lists/${doing}/cards`,{name:'Send the brief'})).body.id as string;
  await one.page.goto(`${frame}/b/${board}`);
  const page=inside(one.page), cards=page.locator(`.list[data-list="${doing}"] [data-cards]`);
  await expect(cards.locator('.card')).toHaveCount(2);
  // How often the list's cards are written while a card is carried over it.
  await cards.evaluate(list=>{ list.dataset.put='0'; new MutationObserver(made=>{ list.dataset.put=String(Number(list.dataset.put)+made.length); }).observe(list,{childList:true}); });
  const from=(await page.locator(`.card[data-card="${card}"] .card-name`).boundingBox())!, below=(await page.locator(`.card[data-card="${next}"]`).boundingBox())!;
  await one.page.mouse.move(from.x+40,from.y+6);
  await one.page.mouse.down();
  // Moved about above the next card's middle: it stays where it stands, and nothing is written.
  await one.page.mouse.move(from.x+60,from.y+8,{steps:12});
  await expect(page.locator(`.card[data-card="${card}"]`).first()).toHaveClass(/is-drag-src/);
  await expect(cards).toHaveAttribute('data-put','0');
  // Past the next one it is put after it, once: taken out and put in.
  await one.page.mouse.move(from.x+60,below.y+below.height+20,{steps:12});
  await expect(cards.locator('.card').nth(1)).toHaveAttribute('data-card',card);
  await expect(cards).toHaveAttribute('data-put',/^[12]$/);
  await one.page.mouse.up();
  await expect.poll(async()=>((await call(one.request,'GET',`boards/${board}`)).body.lists as {id:string,cards:{id:string}[]}[]).find(list=>list.id===doing)!.cards.map(one=>one.id)).toEqual([next,card]);
 } finally { await one.context.close(); }
});

test('a comment, a tick and a move the Add-on refuses are said and put back as the board holds them (#3419, ADR 0064)',async({browser})=>{
 test.setTimeout(120000);
 const one=await signedIn(browser);
 try {
  const {board,doing,done,card,item}=await boardWith(one.request,'Refused writes');
  await one.page.goto(`${frame}/b/${board}`);
  const page=inside(one.page);
  await page.locator(`.card[data-card="${card}"] .card-name`).click();
  await expect(page.locator(`li.item[data-item="${item}"]`)).toBeVisible();

  await holdWrites(one.context,'POST',/\/api\/cards\/[0-9a-f-]+\/comments$/,500);
  await page.locator('[data-focus="compose"]').first().click();
  await page.locator('.comment-editor textarea').first().fill('Refused comment');
  await page.locator('.comment-editor textarea').first().press('Control+Enter');
  await expect(page.locator('#status')).toHaveText(en.saveFailed);
  await expect(page.locator('[data-comment]',{hasText:'Refused comment'})).toHaveCount(0);
  // What was typed is kept, to send again.
  await expect(page.locator('.comment-editor textarea').first()).toHaveValue('Refused comment');

  const ticks=await holdWrites(one.context,'PATCH',/\/api\/items\/[0-9a-f-]+$/,500);
  // A click, not check(): check() clicks again until the box stays ticked, and a refused tick is put back unticked.
  await page.locator(`li.item[data-item="${item}"] input[type=checkbox]`).click();
  await expect.poll(()=>ticks.held.length).toBe(1);
  await expect(page.locator('#status')).toHaveText(en.saveFailed);
  await expect(page.locator(`li.item[data-item="${item}"]`)).not.toHaveClass(/\bchecked\b/);
  await expect(page.locator(`li.item[data-item="${item}"] input[type=checkbox]`)).not.toBeChecked();
  await one.page.keyboard.press('Escape');
  await one.page.keyboard.press('Escape');
  await expect(page.locator('.card-window')).toHaveCount(0);

  await holdWrites(one.context,'PATCH',new RegExp(`/api/cards/${card}$`),500);
  const from=await page.locator(`.card[data-card="${card}"] .card-name`).boundingBox();
  const to=await page.locator(`.list[data-list="${done}"] [data-cards]`).boundingBox();
  await one.page.mouse.move(from!.x+from!.width/2,from!.y+from!.height/2);
  await one.page.mouse.down();
  await one.page.mouse.move(from!.x+from!.width/2+10,from!.y+from!.height/2+10,{steps:2});
  await one.page.mouse.move(to!.x+to!.width/2,to!.y+16,{steps:12});
  await one.page.mouse.up();
  await expect(page.locator(`.list[data-list="${doing}"] .card[data-card="${card}"]`)).toBeVisible();
  await expect(page.locator('#status')).toHaveText(en.saveFailed);
  expect((await call(one.request,'GET',`cards/${card}`)).body.list.id).toBe(doing);
 } finally { await one.context.close(); }
});

test('the page sends what it measured, and the Add-on takes it: an open, a card opened and each write (#3419)',async({browser})=>{
 const one=await signedIn(browser);
 try {
  const {board,done,card,item}=await boardWith(one.request,'Measured');
  const sent:Array<{event:string,open?:string,act?:string,outcome?:string,ms:Record<string,number>}>=[];
  let answered=0;
  await one.context.route(url=>url.pathname===`${addon}/api/timings`,async route=>{
   sent.push(...(route.request().postDataJSON() as {acts:typeof sent}).acts);
   const response=await route.fetch();
   if(response.status()===204) answered++;
   await route.fulfill({response});
  });
  await one.page.goto(`${frame}/b/${board}`);
  const page=inside(one.page);
  await page.locator(`.card[data-card="${card}"] .card-name`).click();
  await expect(page.locator(`li.item[data-item="${item}"]`)).toBeVisible();
  await page.locator(`li.item[data-item="${item}"] input[type=checkbox]`).check();
  await page.locator('[data-focus="compose"]').first().click();
  await page.locator('.comment-editor textarea').first().fill('Timed');
  await page.locator('.comment-editor textarea').first().press('Control+Enter');
  await expect(page.locator('[data-comment]',{hasText:'Timed'})).toHaveCount(1);
  // And a card dragged to the next list.
  await page.locator('.card-window .card-close').click();
  await expect(page.locator('.card-window')).toHaveCount(0);
  const from=await page.locator(`.card[data-card="${card}"] .card-name`).boundingBox();
  const to=await page.locator(`.list[data-list="${done}"] [data-cards]`).boundingBox();
  await one.page.mouse.move(from!.x+from!.width/2,from!.y+from!.height/2);
  await one.page.mouse.down();
  await one.page.mouse.move(from!.x+from!.width/2+10,from!.y+from!.height/2+10,{steps:2});
  await one.page.mouse.move(to!.x+to!.width/2,to!.y+16,{steps:12});
  await one.page.mouse.up();
  await expect(page.locator(`.list[data-list="${done}"] .card[data-card="${card}"]`)).toBeVisible();
  await expect.poll(()=>sent.map(one=>one.act??one.event).sort(),{timeout:15000}).toEqual(['card_opened','comment','move','plan_opened','tick']);
  await expect.poll(()=>answered).toBeGreaterThan(0);
  const opened=sent.find(one=>one.event==='plan_opened')!;
  expect(['cold','warm']).toContain(opened.open);
  expect(opened.ms.firstCard).toBeGreaterThan(0);
  expect((opened as {requests?:number}).requests).toBeGreaterThan(0);
  for(const act of sent.filter(one=>one.event==='plan_wrote')) expect([act.outcome,act.ms.drawn<=act.ms.saved]).toEqual(['saved',true]);
  // A report changes nothing and is answered alike whatever it holds: what reaches a line is only its known words, ids
  // and whole numbers (timingLine, tests/plan-board-member-agents.test.mjs).
  expect((await call(one.request,'POST','timings',{acts:[{event:'plan_opened',open:'warm',requests:3,ms:{firstCard:10,read:5},board,name:'secret'}]})).status).toBe(204);
  expect((await call(one.request,'POST','timings',{acts:[{event:'chat_opened',ms:{done:1}}]})).status).toBe(204);
 } finally { await one.context.close(); }
});
