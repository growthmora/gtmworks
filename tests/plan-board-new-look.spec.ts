import { test, expect, freshSeed } from './fresh-seed';
import type { APIRequestContext, Browser, FrameLocator, Page } from '@playwright/test';
import { signIn } from './sign-in';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import search from '../lib/messages/areas/command-search.en.json';

// #3702 (spec #3698): the Plan board's board and its six views in gtmworks's new look, inside the Work page's Plan tab
// (design-reference-layout). The board's head is the Work page's one row on a computer, with the Plan and Kanban tabs;
// ⌘K inside it opens gtmworks's search; the filter is said and cleared in every view; `@` on a card begins a mention; a
// face opens its person's card; a list's foot makes a card from a template; a card front counts its unread
// notifications; the watching eye; a drag by mouse scrolls the board at its edge; a phone pages its lists; and a person
// who cannot change the board is told their next step. Each control is found by its role and name, in English.
const en=cataloguesOf('addons/plan-board/messages').en;
const frame='/c/pq-learning/plan', addon='/c/pq-learning/plan/addon';
const fill=(said:string,...values:string[])=>said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');
const people={ manager:'20000000-0000-0000-0000-000000000002', viewer:'20000000-0000-0000-0000-000000000004' };
const desktop={width:1440,height:900}, phone={width:390,height:844};

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string,viewport=desktop,touch=false) {
 const context=await browser.newContext({viewport,hasTouch:touch,isMobile:touch});
 const page=await context.newPage();
 await signIn(page,email,frame);
 return {context,page};
}
/** One call of the Add-on's API through the gate, as its page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 const text=await answer.text();
 return {status:answer.status(),body:text?JSON.parse(text):null};
}
/** A board of `lists`, each with `cards` cards named after it. */
async function boardOf(request:APIRequestContext,name:string,lists:string[],cards=2) {
 const board=(await call(request,'POST','boards',{name})).body.id as string;
 const made:{id:string,name:string,cards:string[]}[]=[];
 for(const list of lists) {
  const id=(await call(request,'POST',`boards/${board}/lists`,{name:list})).body.id as string;
  const ids:string[]=[];
  for(let n=1;n<=cards;n++) ids.push((await call(request,'POST',`lists/${id}/cards`,{name:`${list} ${n}`})).body.id as string);
  made.push({id,name:list,cards:ids});
 }
 return {board,lists:made};
}
const inside=(page:Page):FrameLocator=>page.frameLocator('iframe');
const settled=async(inner:FrameLocator)=>expect(inner.locator('#canvas')).toHaveAttribute('aria-busy','false');
async function showView(inner:FrameLocator,view:string) {
 await inner.getByRole('button',{name:en.views,exact:true}).click();
 await inner.locator(`#views-menu .views-item[data-view="${view}"]`).click();
}

test('in the Work page the board\'s head is the page\'s one row: the Plan and Kanban tabs, the board\'s tools, Create and ⌘K for gtmworks\'s search',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 try {
  const {board}=await boardOf(page.request,'One row',['Ideas']);
  await page.goto(`${frame}/b/${board}`);
  const inner=inside(page);
  await settled(inner);
  const tabs=inner.getByRole('navigation',{name:en.workTabsName});
  await expect(tabs.getByRole('link',{name:en.workTabPlan})).toHaveAttribute('aria-current','page');
  await expect(tabs.getByRole('link',{name:en.workTabKanban})).toHaveAttribute('href',/\/c\/pq-learning\/work\/kanban$/);
  await expect(tabs.getByRole('link',{name:en.workTabWhiteboards})).toHaveAttribute('href',/\/c\/pq-learning\/work\/whiteboards$/);
  // gtmworks's own head row is not drawn above the board, and the Add-on's own top bar is not drawn inside it.
  await expect(page.locator('.frame-head')).toBeHidden();
  await expect(inner.locator('.top-bar')).toBeHidden();
  // The head is one 44 px row holding the tools and Create; the app bar's one bell is outside the frame (#4131).
  const head=await inner.locator('.board-head').boundingBox();
  expect(Math.abs(head!.height-44),'the head is one 44 px row').toBeLessThanOrEqual(1);
  for(const name of [en.share,en.boardMenu]) await expect(inner.locator('.board-head').getByRole('button',{name,exact:true})).toBeVisible();
  await expect(inner.locator('.board-head #tb-create')).toBeVisible();
  await expect(inner.locator('.board-head #bell')).toHaveCount(0);
  await expect(page.locator('.bell-btn')).toHaveCount(1);
  // The Views button says the view shown.
  await expect(inner.getByRole('button',{name:en.views,exact:true})).toContainText(en.viewBoard);
  // ⌘K inside the board opens gtmworks's one search box.
  await inner.locator('#canvas').click({position:{x:900,y:600}});
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('dialog',{name:search.search})).toBeVisible();
 } finally { await context.close(); }
});

test('the filter is kept in the address and said as “Showing n of m cards” with Clear in all six views',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 try {
  const {board,lists}=await boardOf(page.request,'Filtered',['Ideas','Doing'],3);
  // Two cards with dates, so the Timeline and the Calendar draw them.
  const due=new Date(Date.now()+86400000).toISOString();
  for(const card of [lists[0]!.cards[0]!,lists[1]!.cards[0]!]) await call(page.request,'PATCH',`cards/${card}`,{dates:{start:null,due,repeat:null,reminder:null}});
  await page.goto(`${frame}/b/${board}?filter=keyword:ideas`);
  const inner=inside(page);
  await settled(inner);
  const banner=inner.getByRole('status').filter({hasText:fill(en.filterShowing,'3','6')});
  await expect(banner).toBeVisible();
  for(const view of ['table','calendar','timeline','dashboard','board']) {
   await showView(inner,view);
   await expect(banner,`the banner in the ${view} view`).toBeVisible();
  }
  // The Timeline draws only the cards the filter shows, and Clear brings back the rest and leaves the address.
  await showView(inner,'timeline');
  await expect(inner.locator('.timeline-bar')).toHaveCount(1);
  await inner.getByRole('button',{name:en.filterClear,exact:true}).click();
  await expect(inner.locator('.timeline-bar')).toHaveCount(2);
  await expect(inner.locator('#filter-banner')).toBeHidden();
  await expect.poll(()=>new URL(page.url()).searchParams.get('filter')).toBeNull();
  // The Dashboard counts only what the filter shows.
  await page.goto(`${frame}/b/${board}?filter=keyword:doing`);
  await settled(inner);
  await showView(inner,'dashboard');
  await expect(inner.getByRole('status').filter({hasText:fill(en.filterShowing,'3','6')})).toBeVisible();
  await showView(inner,'board');
 } finally { await context.close(); }
});

test('@ on a card under the pointer opens its comment box with a mention begun; a face opens its person\'s card',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 try {
  const {board}=await boardOf(page.request,'Mentions',['Ideas'],1);
  await page.goto(`${frame}/b/${board}`);
  const inner=inside(page);
  await settled(inner);
  await inner.locator('#canvas').click({position:{x:900,y:600}});
  await inner.locator('[data-card]').first().hover();
  await page.keyboard.press('@');
  const comment=inner.getByRole('textbox',{name:en.writeComment});
  await expect(comment).toBeFocused();
  await expect(comment).toHaveValue('@');
  // The board again, the card closed.
  await page.goto(`${frame}/b/${board}`);
  await settled(inner);
  // The face of the board's one member: their name, their role here and View profile.
  const me=(await call(page.request,'GET',`boards/${board}/members`)).body.you as {name:string};
  await inner.locator('#board-members').getByRole('button',{name:me.name}).click();
  const card=inner.getByRole('dialog',{name:me.name});
  await expect(card).toContainText(fill(en.faceCardRole,en.roleAdmin));
  await expect(card.getByRole('link',{name:en.viewProfile})).toHaveAttribute('target','_top');
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();
 } finally { await context.close(); }
});

test('a list\'s foot makes a card from one of the board\'s templates, in that list; a card front counts its unread notifications; the watching eye',async({browser})=>{
 const admin=await signedIn(browser,'reviewer@example.com');
 const member=await signedIn(browser,'manager@example.com');
 try {
  const {board,lists}=await boardOf(admin.page.request,'From templates',['Ideas','Doing'],1);
  const [ideas,doing]=lists as [typeof lists[0],typeof lists[0]];
  expect((await call(admin.page.request,'PATCH',`cards/${ideas.cards[0]}`,{template:true})).status).toBe(200);
  expect((await call(admin.page.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  expect((await call(admin.page.request,'PUT',`cards/${doing.cards[0]}/watch`,{watching:true})).status).toBe(200);
  expect((await call(admin.page.request,'PUT',`boards/${board}/watch`,{watching:true})).status).toBe(200);
  expect((await call(member.page.request,'POST',`cards/${doing.cards[0]}/comments`,{body:'Ready for review'})).status).toBe(201);
  const page=admin.page;
  await page.goto(`${frame}/b/${board}`);
  const inner=inside(page);
  await settled(inner);
  await expect(inner.getByRole('img',{name:en.watchingBoard})).toBeVisible();
  await expect(inner.locator(`[data-card="${doing.cards[0]}"]`).getByRole('img',{name:fill(en.unreadBadgeOne,'1')})).toBeVisible();
  // Create from a template, in Doing.
  await inner.getByRole('button',{name:fill(en.createFromTemplateIn,'Doing')}).click();
  const menu=inner.getByRole('menu',{name:en.cardTemplates});
  await menu.getByRole('menuitem',{name:'Ideas 1'}).click();
  await expect(inner.getByRole('combobox',{name:en.list,exact:true})).toHaveValue(doing.id);
 } finally { await Promise.all([admin.context.close(),member.context.close()]); }
});

test('the Card templates menu at a list\'s foot closes with Escape, on its button, and on a press outside it, and another menu or a card\'s quick edit lets it go',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 try {
  // Doing is longer than the page is high: its foot moves when the menu under it goes.
  const {board,lists}=await boardOf(page.request,'One menu',['Ideas','Doing'],24);
  const [ideas,doing]=lists as [typeof lists[0],typeof lists[0]];
  await page.goto(`${frame}/b/${board}`);
  const inner=inside(page);
  await settled(inner);
  const button=inner.getByRole('button',{name:fill(en.createFromTemplateIn,'Doing')});
  const templates=inner.getByRole('menu',{name:en.cardTemplates});
  const menus=inner.locator('#canvas').getByRole('menu');
  const opened=async()=>{ await button.click(); await expect(templates).toBeVisible(); await expect(button).toHaveAttribute('aria-expanded','true'); };
  const closed=async()=>{ await expect(templates).toHaveCount(0); await expect(button).toHaveAttribute('aria-expanded','false'); };
  // Escape, on a board with no template and then with one: the keyboard goes back to the button.
  await opened();
  await expect(templates).toContainText(en.noCardTemplates);
  await page.keyboard.press('Escape');
  await closed();
  await expect(button).toBeFocused();
  expect((await call(page.request,'PATCH',`cards/${ideas.cards[0]}`,{template:true})).status).toBe(200);
  await expect(inner.locator(`[data-card="${ideas.cards[0]}"] .badge.template`)).toBeVisible();
  await button.press('Enter');
  await expect(templates.getByRole('menuitem',{name:'Ideas 1',exact:true})).toBeFocused();
  await page.keyboard.press('Escape');
  await closed();
  await expect(button).toBeFocused();
  // List actions, from its button and by a right-click on the head, leaves one menu on the page.
  const head=inner.locator(`[data-list="${ideas.id}"] .list-head`);
  const actions=inner.getByRole('menu',{name:fill(en.listActions,'Ideas')});
  for(const how of ['its button','a right-click'] as const) {
   await opened();
   if(how==='its button') await inner.getByRole('button',{name:fill(en.listActions,'Ideas')}).click();
   else await head.click({button:'right',position:{x:120,y:4}});
   await expect(actions,how).toBeVisible();
   await expect(menus,how).toHaveCount(1);
   await closed();
   // And the other way round: the templates opened from the keyboard, no press having closed List actions.
   if(how==='its button') { await button.press('Enter'); await expect(templates).toBeVisible(); await expect(menus).toHaveCount(1); }
   await page.keyboard.press('Escape');
   await expect(menus).toHaveCount(0);
  }
  // A card's quick edit, from its button and by a right-click, which is no click.
  const front=inner.locator(`[data-card="${ideas.cards[1]}"]`);
  const title=inner.getByRole('textbox',{name:en.cardTitle});
  for(const how of ['its button','a right-click'] as const) {
   await opened();
   await front.hover();
   if(how==='its button') await front.getByRole('button',{name:fill(en.quickEdit,'Ideas 2')}).click();
   else await front.click({button:'right'});
   await expect(title,how).toBeFocused();
   await closed();
   await page.keyboard.press('Escape');
   await expect(title).toHaveCount(0);
  }
  // The keys that open the board switcher, the filter and a card's composer, from the board's name.
  for(const [key,box] of [['b',inner.getByRole('searchbox',{name:en.switchSearch})],['f',inner.locator('#filter-keyword')],['n',title]] as const) {
   await opened();
   if(key==='n') await front.hover();
   await inner.locator('#switcher-button').focus();
   await page.keyboard.press(key);
   await expect(box,key).toBeFocused();
   await closed();
   await page.keyboard.press('Escape');
   await expect(box,key).toBeHidden();
  }
  // A press outside: on the board's background, and on the same list's Add a card, which still does its own work.
  await opened();
  await inner.locator('#canvas').click({position:{x:900,y:500}});
  await closed();
  await opened();
  await inner.locator(`[data-list="${doing.id}"]`).getByRole('button',{name:en.addCard}).click();
  await expect(inner.getByRole('textbox',{name:en.cardName})).toBeFocused();
  await expect(templates).toHaveCount(0);
  await page.keyboard.press('Escape');
  await closed();
 } finally { await context.close(); }
});

test('a card dragged by the mouse to the board\'s edge scrolls the board',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com');
 try {
  const {board}=await boardOf(page.request,'Wide',['One','Two','Three','Four','Five','Six','Seven','Eight'],1);
  await page.goto(`${frame}/b/${board}`);
  const inner=inside(page);
  await settled(inner);
  const card=await inner.locator('[data-card]').first().boundingBox();
  const canvas=await inner.locator('#canvas').boundingBox();
  await page.mouse.move(card!.x+40,card!.y+15);
  await page.mouse.down();
  await page.mouse.move(card!.x+80,card!.y+30,{steps:5});
  await page.mouse.move(canvas!.x+canvas!.width-8,card!.y+60,{steps:10});
  await expect.poll(()=>inner.locator('#canvas').evaluate(element=>element.scrollLeft),{message:'the board scrolls at its edge'}).toBeGreaterThan(0);
  await page.mouse.up();
 } finally { await context.close(); }
});

test('a phone pages the board\'s lists from chips under the head',async({browser})=>{
 const {context,page}=await signedIn(browser,'reviewer@example.com',phone,true);
 try {
  const {board,lists}=await boardOf(page.request,'Paged',['Ideas','Doing','Done'],2);
  await page.goto(`${frame}/b/${board}`);
  const inner=inside(page);
  await settled(inner);
  const pager=inner.getByRole('navigation',{name:en.listPagerName});
  await expect(pager.getByRole('button')).toHaveCount(3);
  await expect(pager.getByRole('button',{name:fill(en.listPagerChip,'Ideas','2')})).toHaveAttribute('aria-current','true');
  await pager.getByRole('button',{name:fill(en.listPagerChip,'Done','2')}).tap();
  await expect(pager.getByRole('button',{name:fill(en.listPagerChip,'Done','2')})).toHaveAttribute('aria-current','true');
  await expect(inner.locator(`[data-list="${lists[2]!.id}"]`)).toBeInViewport();
  // On a phone the board's own head holds the Work tabs under gtmworks's top bar (#3798), each a finger's 44 px, and
  // gtmworks's head row with its own tabs is not drawn: the tabs are drawn once (#3849).
  const tabs=inner.getByRole('navigation',{name:en.workTabsName});
  await expect(tabs.getByRole('link',{name:en.workTabPlan})).toHaveAttribute('aria-current','page');
  for(const name of [en.workTabPlan,en.workTabKanban,en.workTabWhiteboards]){
   const tab=await tabs.getByRole('link',{name}).boundingBox();
   expect(Math.min(tab!.width,tab!.height),`the ${name} tab is a finger's 44 px`).toBeGreaterThanOrEqual(44);
  }
  await expect(page.locator('.frame-head')).toBeHidden();
 } finally { await context.close(); }
});

test('a person who cannot change the board is told their next step, on a computer and on a phone, comments included, and one the board rules let change it is not told to join',async({browser})=>{
 const admin=await signedIn(browser,'reviewer@example.com');
 try {
  const {board,lists}=await boardOf(admin.page.request,'Read here',['Ideas'],1);
  // A board the Company sees (the default): a Company Viewer reads it and is told what lets a person change it.
  for(const [email,said,comment] of [['viewer@example.com',en.nextViewer,en.nextViewerComment]] as const) {
   for(const [size,touch] of [[desktop,false],[phone,true]] as const) {
    const reader=await signedIn(browser,email,size,touch);
    try {
     await reader.page.goto(`${frame}/b/${board}`);
     const inner=inside(reader.page);
     await settled(inner);
     await expect(inner.locator('#next-step')).toHaveText(said);
     await expect(inner.locator('#next-step')).toBeVisible();
     if(!touch) {
      await inner.locator(`[data-card="${lists[0]!.cards[0]}"]`).click();
      await expect(inner.locator('.card-window').getByText(comment)).toBeVisible();
     }
    } finally { await reader.context.close(); }
   }
  }
  // The board rules decide who is told to join (#3702, Hermes on #3702; tests/plan-board-board-menu.spec.ts): a Member of
  // the Company on a board the Company edits changes it already, so Join board keeps its words, on a phone too, and no
  // line tells them to join to change it.
  expect((await call(admin.page.request,'PATCH',`boards/${board}`,{companyEditing:true})).status).toBe(200);
  for(const [size,touch] of [[desktop,false],[phone,true]] as const) {
   const member=await signedIn(browser,'agent1@example.com',size,touch);
   try {
    await member.page.goto(`${frame}/b/${board}`);
    const inner=inside(member.page);
    await settled(inner);
    await expect(inner.getByRole('button',{name:en.joinBoard,exact:true})).toBeVisible();
    await expect(inner.getByRole('button',{name:en.joinBoard,exact:true})).toHaveText(en.joinBoard);
    await expect(inner.locator('#next-step')).toBeHidden();
    await expect(inner.getByText(en.nextJoin)).toHaveCount(0);
   } finally { await member.context.close(); }
  }
 } finally { await admin.context.close(); }
});
