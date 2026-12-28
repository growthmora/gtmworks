import { test, expect, freshSeed } from './fresh-seed';
import type { APIRequestContext, Browser, FrameLocator, Locator, Page } from '@playwright/test';
import { signIn } from './sign-in';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';

// #5170 (design-reference-layout's side peek, #3703): beside a card open at the side the Plan board answers as it does
// alone. One press opens another card where the open one stands; a control closes the card and does what it says; the
// board scrolls, and a list under the card comes out from under it; Tab goes round the card and Escape closes it from the
// board too. Open full and a Table cell's popover keep the board out of reach.
const en=cataloguesOf('addons/plan-board/messages').en;
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const fill=(said:string,...values:string[])=>said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser) {
 const context=await browser.newContext({viewport:{width:1440,height:900}});
 const page=await context.newPage();
 await signIn(page,'reviewer@example.com',frame);
 return {context,page};
}
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 const text=await answer.text();
 return {status:answer.status(),body:text?JSON.parse(text):null};
}
/** A board of five lists, wider than the window beside a card, with the cards named in the first two and the last. */
async function campaign(request:APIRequestContext,name:string) {
 const board=(await call(request,'POST','boards',{name,visibility:'company'})).body.id as string, ids:Record<string,string>={};
 for(const [list,cards] of [['Ideas',['Tasting box','Gift card']],['Copy',['Launch email']],['Design',[]],['Review',[]],['Published',['Teaser']]] as const) {
  const made=(await call(request,'POST',`boards/${board}/lists`,{name:list})).body.id as string;
  for(const card of cards) ids[card]=(await call(request,'POST',`lists/${made}/cards`,{name:card})).body.id as string;
 }
 return {board,ids};
}
const inside=(page:Page):FrameLocator=>page.frameLocator('iframe');
const front=(page:Page,card:string):Locator=>inside(page).locator('#canvas').getByRole('listitem',{name:fill(en.openCard,card)});
const window=(page:Page,card:string):Locator=>inside(page).getByRole('dialog',{name:card,exact:true});
/** The whole canvas is in reach, or out of it. */
const inert=(page:Page,is:boolean)=>expect(inside(page).locator('#canvas')).toHaveJSProperty('inert',is);

test('one press opens another card where the open one stands, and a draft stays with its card',async({browser})=>{
 const {context,page}=await signedIn(browser);
 try {
  const {board,ids}=await campaign(page.request,'Beside');
  await page.goto(`${frame}/b/${board}`);
  await front(page,'Tasting box').click();
  await expect(window(page,'Tasting box')).toBeVisible();
  await inert(page,false);
  // A comment half written, then one press on the next card: it stands in the first one's place, without sliding in again.
  await window(page,'Tasting box').getByRole('button',{name:en.writeComment}).click();
  await page.keyboard.type('Half a thought');
  await front(page,'Launch email').click();
  await expect(window(page,'Launch email')).toBeFocused();
  await expect(window(page,'Launch email')).not.toHaveClass(/is-arriving/);
  await expect(inside(page).locator('.card-window')).toHaveCount(1);
  await expect(page).toHaveURL(`${frame}/c/${ids['Launch email']}`);
  await expect(window(page,'Launch email').getByText('Half a thought')).toHaveCount(0);
  // Tab goes round the card, never to the board beside it.
  await page.keyboard.press('Shift+Tab');
  await expect(window(page,'Launch email').locator(':focus')).toHaveCount(1);
  // Back goes to the card before it, its comment still in its box.
  await page.goBack();
  await expect(window(page,'Tasting box').locator('textarea.comment-input')).toHaveValue('Half a thought');
  // Another card marked complete beside it leaves the card open, and Escape closes it from there.
  await front(page,'Gift card').hover();
  await front(page,'Gift card').getByRole('checkbox').click();
  await expect(front(page,'Gift card').getByRole('checkbox')).toBeChecked();
  await expect(window(page,'Tasting box')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(inside(page).locator('.card-window')).toHaveCount(0);
  await expect(page).toHaveURL(`${frame}/b/${board}`);
 } finally { await context.close(); }
});

test('a press with Ctrl or with the wheel opens a card in a browser tab of its own, which says its name, and the board stays as it is',async({browser})=>{
 const {context,page}=await signedIn(browser);
 try {
  const {board,ids}=await campaign(page.request,'In tabs');
  await page.goto(`${frame}/b/${board}`);
  await expect(page).toHaveTitle(/In tabs · gtmworks$/);
  await front(page,'Tasting box').click();
  await expect(page).toHaveTitle(/Tasting box · gtmworks$/);
  const [tab]=await Promise.all([context.waitForEvent('page'),front(page,'Gift card').click({modifiers:['ControlOrMeta']})]);
  await expect(tab).toHaveURL(`${frame}/c/${ids['Gift card']}`);
  await expect(window(tab,'Gift card')).toBeVisible();
  await expect(tab).toHaveTitle(/Gift card · gtmworks$/);
  const [other]=await Promise.all([context.waitForEvent('page'),front(page,'Launch email').click({button:'middle'})]);
  await expect(other).toHaveURL(`${frame}/c/${ids['Launch email']}`);
  await expect(window(page,'Tasting box')).toBeVisible();
  await expect(page).toHaveURL(`${frame}/c/${ids['Tasting box']}`);
 } finally { await context.close(); }
});

test('words selected in an open card are copied as what they are, and the card with nothing selected as its link',async({browser})=>{
 const {context,page}=await signedIn(browser);
 try {
  await context.grantPermissions(['clipboard-read','clipboard-write']);
  const {board,ids}=await campaign(page.request,'Copied');
  await call(page.request,'PATCH',`cards/${ids['Tasting box']}`,{description:'## What goes in\n\n- **Three** roasts\n- [the card](https://example.com/card)'});
  await page.goto(`${frame}/b/${board}`);
  await front(page,'Tasting box').focus();
  await page.keyboard.press('ControlOrMeta+c');
  const link=(name:string)=>new URL(`${frame}/c/${ids[name]}`,page.url()).href;
  await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toBe(link('Tasting box'));
  // Pasted where a link has its words, it is the card's name with its link, whatever signs the name holds (#5454).
  const signs='Tea & <b>cake</b> [new] هدية';
  await call(page.request,'PATCH',`cards/${ids['Gift card']}`,{name:signs});
  await front(page,signs).focus();
  await page.keyboard.press('ControlOrMeta+c');
  await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toBe(link('Gift card'));
  await front(page,'Tasting box').click();
  await window(page,'Tasting box').getByRole('button',{name:en.writeComment}).click();
  const comment=window(page,'Tasting box').getByRole('textbox',{name:en.writeComment});
  await comment.press('ControlOrMeta+v');
  await expect(comment).toHaveValue(`[Tea & <b>cake</b> \\[new\\] هدية](${link('Gift card')})`);
  await comment.fill('');
  await comment.press('Escape');
  await window(page,'Tasting box').getByRole('heading',{name:'What goes in'}).evaluate(heading=>getSelection()!.selectAllChildren(heading.parentElement!));
  await page.keyboard.press('ControlOrMeta+c');
  await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toMatch(/^What goes in\s+Three roasts\s+the card$/);
  expect(await page.evaluate(async()=>(await (await navigator.clipboard.read())[0].getType('text/html')).text()))
   .toMatch(/^<h4 dir="ltr">What goes in<\/h4><ul dir="ltr"><li><p dir="ltr"><strong>Three<\/strong> roasts<\/p><\/li><li><p dir="ltr"><a href="https:\/\/example\.com\/card">the card<\/a><\/p><\/li><\/ul>$/);
 } finally { await context.close(); }
});

test('a control of the board closes the card and does what it says, and the bare board or the card\'s own front closes it',async({browser})=>{
 const {context,page}=await signedIn(browser);
 try {
  const {board}=await campaign(page.request,'Controls'), none=()=>expect(inside(page).locator('.card-window.card-back')).toHaveCount(0);
  await page.goto(`${frame}/b/${board}`);
  const open=async()=>{ await front(page,'Launch email').click(); await expect(window(page,'Launch email')).toBeVisible(); };
  await open();
  await inside(page).getByRole('button',{name:`+ ${en.addCard}`}).first().click();
  await none();
  await expect(inside(page).getByRole('textbox',{name:en.cardTitle})).toBeFocused();
  await page.keyboard.press('Escape');
  await open();
  await front(page,'Tasting box').hover();
  await front(page,'Tasting box').getByRole('button',{name:fill(en.quickEdit,'Tasting box')}).click();
  await expect(inside(page).getByRole('dialog',{name:fill(en.quickEditor,'Tasting box')})).toBeVisible();
  await inert(page,true);
  await expect(page).toHaveURL(`${frame}/b/${board}`);
  await page.keyboard.press('Escape');
  await open();
  await front(page,'Launch email').click();
  await none();
  await open();
  await inside(page).locator('#canvas').click({position:{x:40,y:600}});
  await none();
  await inert(page,false);
 } finally { await context.close(); }
});

test('the board moves beside the card, a list under it comes out, and Open full and a phone keep the board out of reach',async({browser})=>{
 const {context,page}=await signedIn(browser);
 try {
  const {board}=await campaign(page.request,'Wide'), canvas=inside(page).locator('#canvas'), left=()=>canvas.evaluate(one=>one.scrollLeft);
  await page.goto(`${frame}/b/${board}`);
  await front(page,'Tasting box').click();
  const card=window(page,'Tasting box');
  await expect(card).toBeVisible();
  // Dragging the board's background moves it, and leaves the card open.
  const at=(await canvas.boundingBox())!;
  await page.mouse.move(at.x+500,at.y+600);
  await page.mouse.down();
  await page.mouse.move(at.x+200,at.y+600,{steps:4});
  await page.mouse.up();
  await expect.poll(left).toBe(300);
  await expect(card).toBeVisible();
  // The wheel takes it to its end: the last list stands beside the card, and one press opens its card.
  await page.mouse.wheel(5000,0);
  await expect.poll(async()=>{ const [teaser,peek]=[(await front(page,'Teaser').boundingBox())!,(await card.boundingBox())!]; return teaser.x+teaser.width<peek.x; }).toBe(true);
  await front(page,'Teaser').click();
  await expect(window(page,'Teaser')).toBeVisible();
  await window(page,'Teaser').getByRole('button',{name:en.openFull}).click();
  await inert(page,true);
  await window(page,'Teaser').getByRole('button',{name:en.sidePeek}).click();
  await inert(page,false);
  // A phone, where the card takes the screen.
  await page.setViewportSize({width:390,height:844});
  await inert(page,true);
 } finally { await context.close(); }
});

test('in the Table, Calendar, Timeline and Map a press on another card opens it beside, and a Table cell opens its popover',async({browser})=>{
 const {context,page}=await signedIn(browser);
 try {
  const {board,ids}=await campaign(page.request,'Views');
  // This week's Monday: the week's last days stand under the open card in the Calendar.
  const monday=new Date(); monday.setHours(12,0,0,0); monday.setDate(monday.getDate()-monday.getDay()+1);
  for(const card of ['Tasting box','Launch email']) expect((await call(page.request,'PATCH',`cards/${ids[card]}`,{dates:{start:null,due:monday.toISOString(),repeat:null,reminder:null,zone:'UTC'}})).status).toBe(200);
  // On the Map, the first pressed stands to the east: its card opens over that end.
  expect((await call(page.request,'PATCH',`boards/${board}/features`,{feature:'map',on:true})).status).toBe(200);
  for(const [card,lng] of [['Tasting box',32],['Launch email',30]] as const) expect((await call(page.request,'PUT',`cards/${ids[card]}/location`,{name:card,address:card,lat:30,lng})).status).toBe(200);
  const canvas=inside(page).locator('#canvas');
  for(const view of ['table','calendar','timeline','map']) {
   await call(page.request,'PUT',`boards/${board}/view`,{view});
   await page.goto(`${frame}/b/${board}`);
   const name=(card:string)=>view==='map'?canvas.getByRole('button',{name:card}):canvas.locator('.row-name, .cal-open, .timeline-bar-name').filter({hasText:card}).first();
   // The name's first letters: a bar may run under the card.
   await name('Tasting box').click({position:{x:4,y:6}});
   await expect(window(page,'Tasting box'),view).toBeVisible();
   await name('Launch email').click({position:{x:4,y:6}});
   await expect(window(page,'Launch email'),view).toBeVisible();
   await expect(inside(page).locator('.card-window')).toHaveCount(1);
   if(view==='map') {
    // The bare map closes the card, and starts no card there.
    await canvas.locator('.map-viewport').click({position:{x:40,y:300}});
    await expect(inside(page).locator('.card-window')).toHaveCount(0);
    await expect(canvas.locator('.map-composer')).toHaveCount(0);
   }
   if(view!=='table') continue;
   await canvas.getByRole('row',{name:/Tasting box/}).locator('button.table-cell').first().click();
   await expect(inside(page).locator('.cell-host .popover')).toBeVisible();
   await inert(page,true);
  }
 } finally { await context.close(); }
});
