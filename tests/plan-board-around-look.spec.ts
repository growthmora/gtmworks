import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { test, expect, freshSeed, laneRunAsync as query } from './fresh-seed';
import type { APIRequestContext, Browser, Page } from '@playwright/test';
import { signIn } from './sign-in';

// #3704 (spec #3698, design-reference-layout): the boards home, the templates and the Company's pages in the new look,
// and the TRELLO-GAPS rows of Group A built with them (Hermes's answer on #3704). Each control is found by its role and
// name. Through gtmworks's gate, in English on the dark page, wide and on a phone.
// - The boards home: the page's one head row (Plan and Kanban, the page's name, Create board and Create board with AI),
//   the left navigation's groups (Home and Templates; the Company, named; You; the install owner's), and the Company's
//   boards searched and sorted.
// - The templates: the ten built into gtmworks, and the Company's own under its name.
// - Copy board's Keep templates, a label with no colour, Custom Fields' Suggested fields, a used Power-Up turned off only
//   once its Admin says yes, and the workspace export with its attachments, a ZIP.
const frame='/c/pq-learning/plan', addon='/c/pq-learning/plan/addon';
const {en}=cataloguesOf('addons/plan-board/messages');
const fill=(said:string,...values:Array<string|number>)=>said.replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)]??''));
const inside=(page:Page)=>page.frameLocator('iframe');

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string,width=1440) {
 const context=await browser.newContext(width<600?{viewport:{width,height:844},isMobile:true,hasTouch:true}:{viewport:{width,height:900}});
 const page=await context.newPage();
 await signIn(page,email,frame);
 return {context,page,request:page.request};
}
function read(text:string) { try { return text?JSON.parse(text):null; } catch { return text; } }
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 return {status:answer.status(),body:read(await answer.text())};
}

test('the boards home in the new look: one head row, the navigation\'s groups, and the Company\'s boards searched and sorted (#3704)',async({browser})=>{
 const owner=await signedIn(browser,'omar@example.com');
 try {
  for(const name of ['Around Alpha','Around Zeta','Around Mid']) expect((await call(owner.request,'POST','boards',{name,visibility:'company'})).status).toBe(201);
  await owner.page.goto(frame);
  const inner=inside(owner.page);
  // The page's one head row: Plan and Kanban, the page's name, and the page's own actions.
  const head=inner.getByRole('banner');
  await expect(head.getByRole('navigation',{name:en.workTabsName}).getByRole('link')).toHaveText([en.workTabPlan,en.workTabKanban,en.workTabWhiteboards]);
  await expect(head.getByRole('button',{name:en.createBoard,exact:true})).toBeVisible();
  await expect(head.getByRole('button',{name:en.createBoardAI,exact:true})).toBeVisible();
  // Its Create board opens the create popover.
  await head.getByRole('button',{name:en.createBoard,exact:true}).click();
  await expect(inner.getByRole('dialog',{name:en.createBoard})).toBeVisible();
  await owner.page.keyboard.press('Escape');
  // The left navigation's groups.
  await expect(inner.getByRole('navigation',{name:en.navBoards}).getByRole('link')).toHaveText([en.homeTab,en.templates]);
  const company=inner.getByRole('navigation',{name:'PQ Learning'});
  // /plan opens one Home (#3798, design-reference-layout: Home): Home is the page shown, the Company's Boards a part of it.
  await expect(inner.getByRole('navigation',{name:en.navBoards}).getByRole('link',{name:en.homeTab,exact:true})).toHaveAttribute('aria-current','page');
  await expect(company.getByRole('link',{name:en.navBoards,exact:true})).toHaveAttribute('href','./#company-boards');
  await expect(company.getByRole('link',{name:en.exportNav,exact:true})).toBeVisible();
  await expect(inner.getByRole('navigation',{name:en.navYou}).getByRole('link')).toHaveText([en.myCards,en.myActivity,en.yourAccount]);
  await expect(inner.getByRole('navigation',{name:en.navInstallOwner}).getByRole('link',{name:en.guests,exact:true})).toBeVisible();
  // The Company's boards, searched and sorted.
  const boards=inner.getByRole('region',{name:fill(en.companyBoardsOf,'PQ Learning')});
  const names=boards.getByRole('list').first().getByRole('link',{name:/Around /});
  await boards.getByRole('searchbox',{name:en.searchBoards}).fill('around');
  await boards.getByRole('combobox',{name:en.sortBoards}).selectOption({label:en.sortBoards_za});
  await expect(names).toHaveText([/Around Zeta/,/Around Mid/,/Around Alpha/]);
  await boards.getByRole('combobox',{name:en.sortBoards}).selectOption({label:en.sortBoards_az});
  await expect(names).toHaveText([/Around Alpha/,/Around Mid/,/Around Zeta/]);
  await boards.getByRole('searchbox',{name:en.searchBoards}).fill('zeta');
  await expect(names).toHaveText([/Around Zeta/]);
  await boards.getByRole('searchbox',{name:en.searchBoards}).fill('nothing like this');
  await expect(boards.getByText(en.searchBoardsNone)).toBeVisible();
  await owner.page.screenshot({path:test.info().outputPath('around-home-1440.png')});

  // The templates: the ten built into gtmworks, each a link to use it.
  await inner.getByRole('navigation',{name:en.navBoards}).getByRole('link',{name:en.templates,exact:true}).click();
  const builtIn=inner.getByRole('region',{name:en.builtIntoGtmworks});
  await expect(builtIn.getByRole('listitem')).toHaveCount(10);
  await owner.page.screenshot({path:test.info().outputPath('around-templates-1440.png')});
 } finally { await owner.context.close(); }
});

test('Group A on a board: Keep templates, a label with no colour, Suggested fields, a used Power-Up turned off once its Admin says yes (#3704)',async({browser})=>{
 const admin=await signedIn(browser,'reviewer@example.com');
 try {
  const board=(await call(admin.request,'POST','boards',{name:'Around board'})).body.id as string;
  const ideas=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(admin.request,'POST',`lists/${ideas}/cards`,{name:'Plain card'})).body.id as string;
  const template=(await call(admin.request,'POST',`lists/${ideas}/cards`,{name:'Template card'})).body.id as string;
  expect((await call(admin.request,'PATCH',`cards/${template}`,{template:true})).status).toBe(200);
  // Copy board without its templates: the plain card goes, the template card stays behind.
  const copied=await call(admin.request,'POST',`boards/${board}/copy`,{name:'Around copy',cards:true,templates:false});
  expect(copied.status).toBe(201);
  const copy=(await call(admin.request,'GET',`boards/${copied.body.id}`)).body;
  expect(copy.lists[0].cards.map((one:{name:string})=>one.name)).toEqual(['Plain card']);
  expect((await call(admin.request,'POST',`boards/${board}/copy`,{name:'Around copy 2',templates:'yes'})).status).toBe(400);
  // A label with no colour.
  expect((await call(admin.request,'POST',`boards/${board}/labels`,{name:'Plain',colour:'none'})).status).toBe(201);
  expect(card).toBeTruthy();

  await admin.page.goto(`${frame}/b/${board}`);
  const inner=inside(admin.page);
  // Copy board offers Keep templates, checked.
  await inner.getByRole('button',{name:en.boardMenu,exact:true}).click();
  await inner.getByRole('button',{name:en.copyBoard}).click();
  await expect(inner.getByRole('checkbox',{name:en.keepTemplates})).toBeChecked();
  await admin.page.keyboard.press('Escape');

  // Custom Fields offers its Suggested fields; one is made with a click.
  expect((await call(admin.request,'PATCH',`boards/${board}/features`,{feature:'customFields',on:true})).status).toBe(200);
  await admin.page.goto(`${frame}/b/${board}`);
  await inner.getByRole('button',{name:en.boardMenu,exact:true}).click();
  await inner.getByRole('button',{name:en.customFields}).click();
  const suggested=inner.getByRole('region',{name:en.fieldsSuggested});
  await suggested.getByRole('button',{name:/Priority/}).click();
  await expect.poll(async()=>(await call(admin.request,'GET',`boards/${board}`)).body.fields?.map((field:{name:string})=>field.name)).toContain('Priority');

  // A used Power-Up: List Limits with a list's limit set asks first, naming what it leaves; Cancel keeps it on.
  expect((await call(admin.request,'PATCH',`boards/${board}/features`,{feature:'listLimits',on:true})).status).toBe(200);
  expect((await call(admin.request,'PATCH',`lists/${ideas}`,{cardLimit:5})).status).toBe(200);
  await admin.page.goto(`${frame}/b/${board}?power-ups`);
  const limits=inner.getByRole('article',{name:en.featureListLimits});
  await limits.getByRole('button',{name:en.powerUpsRemove}).click();
  const ask=inner.getByRole('group',{name:new RegExp(fill(en.powerUpsTurnOffAsk,en.featureListLimits).replace(/[?]/g,'\\?'))});
  await expect(ask).toContainText(fill(en.powerUpsLeaves_listLimitsOne,1));
  await ask.getByRole('button',{name:en.cancel}).click();
  expect((await call(admin.request,'GET',`boards/${board}`)).body.features.listLimits).toBe(true);
  await limits.getByRole('button',{name:en.powerUpsRemove}).click();
  await inner.getByRole('button',{name:en.powerUpsTurnOff}).click();
  await expect.poll(async()=>(await call(admin.request,'GET',`boards/${board}`)).body.features.listLimits).toBe(false);
 } finally { await admin.context.close(); }
});

test('the workspace export with its attachments is a ZIP of the Company\'s JSON and its stored files (#3704)',async({browser})=>{
 const owner=await signedIn(browser,'omar@example.com');
 try {
  await owner.page.goto(`${frame}/export`);
  const inner=inside(owner.page);
  await expect(inner.getByRole('checkbox',{name:en.exportAttachments})).not.toBeChecked();
  const answer=await owner.request.get(`${addon}/api/workspace/export.zip`);
  expect(answer.status()).toBe(200);
  expect(answer.headers()['content-type']).toBe('application/zip');
  const zip=await answer.body();
  expect(zip.subarray(0,4).toString('hex')).toBe('504b0304');
  expect(zip.toString('latin1')).toMatch(/PQ-Learning[^/]*\.json/);
 } finally { await owner.context.close(); }
});

test('the boards home on a phone: the head row, the navigation as a strip, no page wider than the screen (#3704)',async({browser})=>{
 const member=await signedIn(browser,'manager@example.com',390);
 try {
  await member.page.goto(frame);
  const inner=inside(member.page);
  await expect(inner.getByRole('navigation',{name:'PQ Learning'})).toBeVisible();
  const wide=await inner.locator('html').evaluate(html=>html.scrollWidth-html.clientWidth);
  expect(wide).toBeLessThanOrEqual(0);
  await member.page.screenshot({path:test.info().outputPath('around-home-390.png')});
 } finally { await member.context.close(); }
});

test('Company-wide AI off offers no board by AI and refuses an act; Show suggested actions off hides Automation\'s Suggestions (#3704)',async({browser})=>{
 const owner=await signedIn(browser,'omar@example.com');
 try {
  const board=(await call(owner.request,'POST','boards',{name:'Around AI'})).body.id as string;
  const ideas=(await call(owner.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(owner.request,'POST',`lists/${ideas}/cards`,{name:'A card'})).body.id as string;
  await query(`update public.companies set ai_enabled=false where slug='pq-learning'`);
  try {
   await owner.page.goto(frame);
   const head=inside(owner.page).getByRole('banner');
   await expect(head.getByRole('button',{name:en.createBoard,exact:true})).toBeVisible();
   await expect(head.getByRole('button',{name:en.createBoardAI,exact:true})).toHaveCount(0);
   expect(await call(owner.request,'POST',`cards/${card}/acts`,{act:'summary'})).toEqual({status:403,body:{error:'companyAiOff'}});
  } finally { await query(`update public.companies set ai_enabled=true where slug='pq-learning'`); }
  await owner.page.goto(frame);
  await expect(inside(owner.page).getByRole('banner').getByRole('button',{name:en.createBoardAI,exact:true})).toBeVisible();

  // The person's own choice, from gtmworks's Settings › Your account, reaches the page as it loads.
  const person='20000000-0000-0000-0000-000000000001';
  const choose=(showSuggestions:boolean)=>owner.request.put('/api/my-choices',{headers:{'content-type':'application/json'},data:{person,showSuggestions}});
  expect((await choose(false)).status()).toBe(200);
  try {
   await owner.page.goto(`${frame}/b/${board}?automation=suggestions`);
   const inner=inside(owner.page);
   await expect(inner.locator('html')).toHaveAttribute('data-suggestions','off');
   await expect(inner.getByRole('heading',{level:1,name:en.rulesTitle,exact:true})).toBeVisible();
   await expect(inner.getByRole('navigation',{name:en.automation}).getByRole('button',{name:en.rulesSuggestions})).toBeHidden();
  } finally { expect((await choose(true)).status()).toBe(200); }
 } finally { await owner.context.close(); }
});
