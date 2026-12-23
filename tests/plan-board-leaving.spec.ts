import { test, expect, freshSeed } from './fresh-seed';
import type { Browser, Page } from '@playwright/test';
import { signIn } from './sign-in';

// #4226: what a person changed on a Plan board is saved when they go on to another page of gtmworks at once. The page's
// writes go one after another, so on a slow line, or behind a file on its way, some still wait as the page is left. The
// line is made slow in the browser: each write of a card is held until the test lets it go.
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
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
/** Every write of a card held at the browser until it is let go. */
async function held(page:Page) {
 const waiting:(()=>void)[]=[]; let open=false;
 await page.route('**/addon/api/cards/**',async route=>{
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
  await inside.locator(`[data-card="${cards[0]}"] .front-complete`).click();
  await expect.poll(line.asked).toBe(1);
  await inside.locator(`[data-card="${cards[1]}"] .card-name`).click();
  await inside.locator('.card-window [data-focus="attach-action"]').click();
  await inside.locator('.popover input[type=file]').setInputFiles({name:'إعلان المنتج.png',mimeType:'image/png',buffer:Buffer.alloc(200_000,7)});
  await inside.locator('.card-window').press('Escape');
  await inside.locator(`[data-card="${cards[2]}"] .front-complete`).click();
  // Another page of gtmworks's, opened in the same tab: the board is gone from it, and what it had not saved is sent on.
  await page.getByRole('navigation').locator('a[href^="/c/rs-learning/"]:visible').first().click();
  await expect(page.locator('iframe')).toHaveCount(0);
  expect(line.asked()).toBe(1);
  expect(await saved()).toEqual({done:[],files:[]});
  line.letGo();
  await expect.poll(saved,{timeout:20000}).toEqual({done:['Post','Reel'],files:[['إعلان المنتج.png',200_000]]});
 } finally { await context.close(); }
});

test('the Kanban tab waits for a change on its way, and closing or reloading the page asks first (#4226)',async({browser})=>{
 const {context,page,board,cards,saved}=await opened(browser);
 try {
  const inside=await drawn(page,board,cards[0]);
  const line=await held(page);
  const asked:string[]=[];
  page.on('dialog',dialog=>{ asked.push(dialog.type()); void dialog.dismiss(); });
  await inside.locator(`[data-card="${cards[0]}"] .front-complete`).click();
  await inside.locator(`[data-card="${cards[1]}"] .front-complete`).click();
  await expect.poll(line.asked).toBe(1);
  // Reloaded, and the person stays: the board is as it was, with its changes still on their way.
  await page.reload({timeout:3000}).catch(()=>{});
  expect(asked).toEqual(['beforeunload']);
  await expect(inside.locator(`[data-card="${cards[1]}"]`)).toHaveClass(/complete/);
  await inside.getByRole('link',{name:'Kanban'}).click();
  line.letGo();
  await page.waitForURL('**/work/kanban');
  expect(asked,'nothing was left to ask about').toEqual(['beforeunload']);
  expect(await saved()).toEqual({done:['Post','Story'],files:[]});
 } finally { await context.close(); }
});
