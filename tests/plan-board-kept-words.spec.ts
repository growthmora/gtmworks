import { test, expect, freshSeed } from './fresh-seed';
import type { APIRequestContext, BrowserContext, Page } from '@playwright/test';
import { signIn } from './sign-in';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';

// A phone throws a page away without a word to it: a call, another app that needs the room, an hour in a pocket. What a
// person was writing on a Plan card is back when they open the card again, as an unsent chat message is, and is theirs
// alone on that browser. The page thrown away is a tab left as it is (it is told nothing) and the card opened in another.
const frame='/c/pq-learning/plan', addon='/c/pq-learning/plan/addon', home='/c/pq-learning/home';
const en=cataloguesOf('addons/plan-board/messages').en;
const phone={width:390,height:844};
test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 const text=await answer.text();
 return {status:answer.status(),body:text?JSON.parse(text):null};
}
/** A board with one card with a name and a description, and how to open it as a page the phone has just loaded. */
async function aCard(context:BrowserContext,first:Page) {
 const board=(await call(first.request,'POST','boards',{name:'Ramadan plan'})).body.id as string;
 const list=(await call(first.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
 const card=(await call(first.request,'POST',`lists/${list}/cards`,{name:'Launch post'})).body.id as string;
 expect((await call(first.request,'PATCH',`cards/${card}`,{description:'The first description'})).status).toBe(200);
 const open=async(page?:Page)=>{
  const at=page??await context.newPage();
  await at.goto(`${frame}/c/${card}`);
  const shown=at.frameLocator('iframe').getByRole('dialog',{name:'Launch post'});
  await expect(shown.locator('.card-description')).toBeVisible();
  return shown;
 };
 const saved=async()=>(await call(first.request,'GET',`boards/${board}`)).body.lists[0].cards[0].description as string;
 const comments=async()=>((await call(first.request,'GET',`cards/${card}/history`)).body.comments as {body:string}[]).map(one=>one.body);
 return {card,open,saved,comments};
}
const describe=(card:Awaited<ReturnType<Awaited<ReturnType<typeof aCard>>['open']>>)=>card.getByRole('textbox',{name:en.description,exact:true});
const box=(card:Awaited<ReturnType<Awaited<ReturnType<typeof aCard>>['open']>>)=>card.getByRole('textbox',{name:en.writeComment,exact:true});

test('a description and a comment half written when the phone threw the page away are back on the card, saved once, then gone',async({browser})=>{
 const context=await browser.newContext({viewport:phone}); const first=await context.newPage();
 try {
  await signIn(first,'reviewer@example.com',home);
  const {card,open,saved,comments}=await aCard(context,first);
  const before=await open(first);
  await before.locator('[data-focus="description-edit"]').click();
  await describe(before).fill('The first description\nAnd the budget is 15,000 EGP');
  await before.locator('[data-focus="compose"]').click();
  await box(before).fill('I will send the photos tonight');

  const after=await open();
  await expect(describe(after)).toHaveValue('The first description\nAnd the budget is 15,000 EGP');
  await expect(after.getByText(en.draftKept)).toBeVisible();
  await expect(box(after)).toHaveValue('I will send the photos tonight');
  await after.locator('[data-focus="description-save"]').click();
  await expect.poll(saved).toBe('The first description\nAnd the budget is 15,000 EGP');
  await after.getByRole('button',{name:en.postComment,exact:true}).click();
  await expect.poll(comments).toEqual(['I will send the photos tonight']);
  await expect(box(after)).toHaveCount(0);

  // Half written, then changed by somebody else before the card is opened again: both texts are read.
  await after.locator('[data-focus="description-edit"]').click();
  await describe(after).fill('My own words');
  expect((await call(first.request,'PATCH',`cards/${card}`,{description:'What a colleague wrote'})).status).toBe(200);
  const both=await open();
  await expect(both.getByText(en.descriptionNewer)).toBeVisible();
  await expect(both.locator('.newer-description .markdown')).toHaveText('What a colleague wrote');
  await expect(describe(both)).toHaveValue('My own words');
  await both.locator('[data-focus="description-save"]').click();
  await expect.poll(saved).toBe('My own words');

  // Saved, so nothing is brought back.
  const later=await open();
  await expect(later.locator('.card-description').getByText('My own words')).toBeVisible();
  await expect(describe(later)).toHaveCount(0);
  await expect(later.locator('[data-focus="compose"]')).toBeVisible();
 } finally { await context.close(); }
});

test('words left on purpose are not brought back, one closed with its card is, and nobody else signing in on that browser sees them',async({browser})=>{
 const context=await browser.newContext({viewport:phone}); const first=await context.newPage();
 try {
  await signIn(first,'reviewer@example.com',home);
  const {open,saved}=await aCard(context,first);
  const card=await open(first);
  await card.locator('[data-focus="description-edit"]').click();
  await describe(card).fill('I do not want this');
  await card.getByRole('button',{name:en.cancel,exact:true}).first().click();
  await card.locator('[data-focus="compose"]').click();
  await box(card).fill('Words for me alone');
  const again=await open();
  await expect(box(again)).toHaveValue('Words for me alone');
  await expect(describe(again)).toHaveCount(0);
  expect(await saved()).toBe('The first description');
  // Closed and opened again on one page too, where the box was made anew and empty.
  const inside=again.page().frameLocator('iframe');
  await again.getByRole('button',{name:en.closeCard,exact:true}).click(); await expect(again).toBeHidden();
  await inside.locator('#canvas .card',{hasText:'Launch post'}).click();
  await expect(box(again)).toHaveValue('Words for me alone');

  const kept=()=>first.evaluate(()=>localStorage.getItem('plan-board-unsent')??'');
  expect(await kept()).toContain('Words for me alone');
  await context.clearCookies();
  const other=await context.newPage();
  await signIn(other,'manager@example.com',home);
  const theirs=await open(other);
  await expect(theirs.locator('.card-description')).toContainText('The first description');
  await expect(box(theirs)).toHaveCount(0);
  await expect.poll(kept).not.toContain('Words for me alone');
 } finally { await context.close(); }
});
