import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { test, expect, freshSeed } from './fresh-seed';
import type { APIRequestContext, Browser, Page } from '@playwright/test';

import { signIn } from './sign-in';

// #2595 (spec #2350, ADR 0045 item 5): the Automation screens the approved reference draws and the Plan board lacked. In the
// Automation panel a board's Admin finds Suggestions (three automations drawn from the board's lists, each with Add, and
// Added once the board has that rule), the video overview and its note on a view with no rules, a rule's Log popover (its
// last runs) and Copy (a second rule equal to the first, with its own name), and App automations with its link to Connect apps.
// The panel in the browser, in English on the dark page.
const people={omar:'20000000-0000-0000-0000-000000000001',manager:'20000000-0000-0000-0000-000000000002',reviewer:'20000000-0000-0000-0000-000000000003'};
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const {en}=cataloguesOf('addons/plan-board/messages');
const fill=(said:string,...values:string[])=>said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');

test.describe.configure({mode:'serial'});
test.beforeAll(({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string) {
 const context=await browser.newContext({viewport:{width:1400,height:900}});
 const page=await context.newPage();
 await signIn(page,email,frame);
 return {context,page,request:page.request};
}
/** One call of the Add-on's API through the gate, as its page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 return {status:answer.status(),body:read(await answer.text())};
}
function read(text:string) { try { return text?JSON.parse(text):null; } catch { return text; } }
const inside=(page:Page)=>page.frameLocator('iframe');
const rulesOf=async(request:APIRequestContext,board:string)=>(await call(request,'GET',`boards/${board}/rules`)).body.rules as Array<{id:string,name:string,trigger:unknown,actions:unknown}>;

test(`the Automation panel's Suggestions, video overview, a rule's Log and Copy, and App automations (#2595)`,async({browser})=>{
 test.setTimeout(180000);
 const admin=await signedIn(browser,'reviewer@example.com');
 admin.page.setDefaultTimeout(10000);
 const member=await signedIn(browser,'manager@example.com');
 member.page.setDefaultTimeout(10000);
 try {
  const api=admin.request;
  const board=(await call(api,'POST','boards',{name:'More en dark',visibility:'company'})).body.id as string;
  expect((await call(api,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  // Made one after another, so the lists stand in the order they are named.
  const lists:string[]=[];
  for(const name of ['Ideas','Review','Done']) lists.push((await call(api,'POST',`boards/${board}/lists`,{name})).body.id as string);
  const [ideas,,done]=lists;
  await call(api,'POST',`lists/${ideas}/cards`,{name:'Launch post',due:'2027-03-01T10:00:00.000Z'});
  await call(api,'POST',`lists/${ideas}/cards`,{name:'Teaser'});
  await admin.page.goto(`${frame}/b/${board}`);
  const inner=inside(admin.page);
  await inner.locator('#automation-button').click();
  const panel=inner.getByRole('dialog',{name:en.automation,exact:true});
  await expect(inner.locator('html')).toHaveAttribute('lang','en');

  // The side menu keeps the reference's order: App automations' View apps, then Suggestions, Reports and Activity.
  await expect(panel.locator('.au-side h3')).toHaveText([en.rulesGroupAutomations,en.rulesGroupButtons,en.rulesGroupApps,en.rulesGroupMore]);
  await expect(panel.locator('.au-side button').locator('.fill')).toHaveText([en.rulesTitle,en.rulesScheduled,en.rulesDue,en.rulesCardButtons,en.rulesBoardButtons,en.rulesViewApps,en.rulesSuggestions,en.rulesReports,en.ruleActivity]);

  // The overview on a Rules page with no rules (#3704): a link to the Automation guide in a new tab, and its note saying so.
  const video=panel.locator('.au-video-play');
  await expect(video).toBeVisible();
  await expect(video).toHaveAttribute('target','_blank');
  await expect(video).toHaveAttribute('rel',/noopener/);
  await expect(video).toHaveAttribute('href',/^https:\/\/.*\/blob\/main\/docs\/plan-board-automation\.md$/);
  // A link opened as a link is, so it opens in a new tab, never in the board (the suite opens no outside address, so it is not pressed).
  await expect(video).toHaveAccessibleDescription(en.ruleVideoNote);
  await expect(panel.locator('.au-video-note')).toHaveText(en.ruleVideoNote);
  await expect(panel.locator('.au-video-play .cap')).toHaveText(en.ruleVideoCaption);
  await admin.page.screenshot({path:test.info().outputPath(`more-video-en-dark.png`)});
  await expect(panel.locator('#automation-title')).toHaveText(en.rulesTitle);

  // Suggestions: three, each with Add; Add makes the rule as its sentence says, and the suggestion is Added from then on.
  await panel.locator('[data-auv="suggestions"]').click();
  await expect(panel.locator('#automation-title')).toHaveText(en.suggestionsTitle);
  await expect(panel.locator('.st-lede')).toHaveText(en.suggestionsSaid);
  const items=panel.locator('.au-suggestion');
  await expect(items).toHaveCount(3);
  await expect(items.locator('button')).toHaveText([en.suggestionAdd,en.suggestionAdd,en.suggestionAdd]);
  await expect(items.nth(0).locator('.rule-says')).toContainText(fill(en.ruleWhenMoved,'Review'));
  await admin.page.screenshot({path:test.info().outputPath(`more-suggestions-en-dark.png`)});
  await items.nth(1).locator('button').click();
  await expect(panel.locator('.au-said')).toHaveText(fill(en.suggestionMade,fill(en.suggestionFinishedName,'Done')));
  await expect(items.nth(1)).toHaveAttribute('data-made','true');
  await expect(items.nth(1).locator('.au-suggestion-added')).toHaveText(en.suggestionAdded);
  await expect(items.nth(1).locator('button')).toHaveCount(0);
  await expect(items.nth(0).locator('button')).toHaveText(en.suggestionAdd);
  await expect(items.nth(2).locator('button')).toHaveText(en.suggestionAdd);
  const made=await rulesOf(api,board);
  expect(made).toHaveLength(1);
  expect(made[0]).toMatchObject({name:fill(en.suggestionFinishedName,'Done'),trigger:{kind:'card',event:'completed',list:null,by:'anyone'},actions:[{do:'move',list:done,at:'bottom'}]});
  await admin.page.screenshot({path:test.info().outputPath(`more-suggestion-added-en-dark.png`)});
  // It stays Added after a reload, and is addable again once its rule is gone.
  await admin.page.reload();
  // Automation keeps its view in the address (#3704): the reload opens it again on Suggestions.
  await expect(panel.locator('[data-auv="suggestions"]')).toHaveAttribute('aria-current','page');
  await expect(items.nth(1)).toHaveAttribute('data-made','true');
  // The other two are made too; a sorted-every-morning rule is a calendar rule of the first list.
  await items.nth(0).locator('button').click();
  await expect(items.nth(0)).toHaveAttribute('data-made','true');
  await items.nth(2).locator('button').click();
  await expect(items.nth(2)).toHaveAttribute('data-made','true');
  expect((await rulesOf(api,board)).map(rule=>rule.name)).toEqual([fill(en.suggestionFinishedName,'Done'),fill(en.suggestionDueName,'Review'),fill(en.suggestionSortName,'Ideas')]);
  const finished=(await rulesOf(api,board))[0];
  expect((await call(api,'DELETE',`rules/${finished.id}`)).status).toBe(200);
  await admin.page.reload();
  await expect(panel.locator('[data-auv="suggestions"]')).toHaveAttribute('aria-current','page');
  await expect(items.nth(1).locator('button')).toHaveText(en.suggestionAdd);
  await expect(items.nth(0)).toHaveAttribute('data-made','true');

  // Copy: a second rule equal to the first, with its own name, then a third.
  await panel.locator('[data-auv="rules"]').click();
  const first=(await rulesOf(api,board)).find(rule=>rule.name===fill(en.suggestionDueName,'Review'))!;
  await panel.locator(`#rule-copy-${first.id}`).click();
  await expect(panel.locator('.au-said')).toContainText(first.name);
  const [firstCopy]=(await rulesOf(api,board)).filter(rule=>rule.name===`${first.name} (2)`);
  expect(firstCopy).toBeTruthy();
  expect(firstCopy.id).not.toBe(first.id);
  expect({trigger:firstCopy.trigger,actions:firstCopy.actions}).toEqual({trigger:first.trigger,actions:first.actions});
  await expect(panel.locator(`#rule-edit-${firstCopy.id}`)).toBeFocused();
  await panel.locator(`#rule-copy-${first.id}`).click();
  await expect(panel.locator('.rule')).toHaveCount(3);
  expect((await rulesOf(api,board)).map(rule=>rule.name)).toContain(`${first.name} (3)`);
  await admin.page.screenshot({path:test.info().outputPath(`more-copy-en-dark.png`)});
  // A rule that is off is copied off; the copy is then deleted and the rule turned on again, as the rest of the journey finds them.
  await panel.locator(`#rule-on-${firstCopy.id}`).click();
  await expect(panel.locator(`#rule-on-${firstCopy.id}`)).toHaveAttribute('aria-checked','false');
  await panel.locator(`#rule-copy-${firstCopy.id}`).click();
  await expect(panel.locator('.rule')).toHaveCount(4);
  const offCopy=(await rulesOf(api,board)).find(rule=>rule.name===`${firstCopy.name} (2)`)!;
  expect(offCopy).toBeTruthy();
  expect((await call(api,'GET',`boards/${board}/rules`)).body.rules.find((rule:{id:string})=>rule.id===offCopy.id).enabled).toBe(false);
  await panel.locator(`#rule-delete-${offCopy.id}`).click();
  await panel.locator(`#rule-delete-${offCopy.id}`).click();
  await expect(panel.locator('.rule')).toHaveCount(3);
  await panel.locator(`#rule-on-${firstCopy.id}`).click();
  await expect(panel.locator(`#rule-on-${firstCopy.id}`)).toHaveAttribute('aria-checked','true');

  // A rule's Log: its last runs in a popover under its button, not a jump to the Activity view.
  await panel.locator(`#rule-log-${first.id}`).click();
  const log=inner.locator('#rule-log-popover');
  await expect(log).toBeVisible();
  await expect(log).toHaveAccessibleName(fill(en.ruleLogTitle,first.name));
  await expect(log.locator('[data-empty="rule-log"]')).toHaveText(en.ruleLogNeverRan);
  await expect(panel.locator('#automation-title')).toHaveText(en.rulesTitle);
  await expect(panel.locator('#rule-log-of')).toHaveCount(0);
  await admin.page.keyboard.press('Escape');
  await expect(log).toHaveCount(0);
  await expect(panel.locator(`#rule-log-${first.id}`)).toBeFocused();
  await expect(panel).toBeVisible();
  // The morning sort is on the Scheduled view: run now, and its popover tells the run, with its time.
  await panel.locator('[data-auv="scheduled"]').click();
  const sort=(await rulesOf(api,board)).find(rule=>rule.name===fill(en.suggestionSortName,'Ideas'))!;
  await panel.locator(`#rule-run-${sort.id}`).click();
  await expect(panel.locator('.au-said')).toBeVisible();
  await panel.locator(`#rule-log-${sort.id}`).click();
  await expect(log.locator('.rule-log li')).toHaveCount(1);
  await expect(log.locator('.rule-log li p')).toContainText(sort.name);
  await expect(log.locator('.rule-log li time')).toHaveAttribute('datetime',/^20/);
  await admin.page.screenshot({path:test.info().outputPath(`more-log-en-dark.png`)});
  // A press outside closes it; the button toggles it.
  await inner.locator('.au-main h1').click();
  await expect(log).toHaveCount(0);
  await panel.locator(`#rule-log-${sort.id}`).click();
  await panel.locator(`#rule-log-${sort.id}`).click();
  await expect(log).toHaveCount(0);

  // App automations: the empty state and a link to Connect apps, no catalogue of apps of its own.
  await panel.locator('[data-auv="apps"]').click();
  await expect(panel.locator('#automation-title')).toHaveText(en.appsTitle);
  await expect(panel.locator('.st-lede')).toHaveText(en.appsSaid);
  await expect(panel.locator('[data-empty="apps"] strong')).toHaveText(en.appsNone);
  const connect=panel.locator('#automation-connect-apps');
  await expect(connect).toHaveText(en.appsConnect);
  await expect(connect).toHaveAttribute('target','_top');
  await expect(connect).toHaveAttribute('href',/\/settings\?section=apps$/);
  await expect(panel.locator('[data-empty="apps"] a')).toHaveCount(1);
  await admin.page.screenshot({path:test.info().outputPath(`more-apps-en-dark.png`)});

  // A Member reads Suggestions and App automations but adds, copies and deletes nothing.
  const there=inside(member.page);
  await member.page.goto(`${frame}/b/${board}`);
  await there.locator('#automation-button').click();
  const theirs=there.getByRole('dialog',{name:en.automation,exact:true});
  await theirs.locator('[data-auv="suggestions"]').click();
  await expect(theirs.locator('.au-suggestion')).toHaveCount(3);
  await expect(theirs.locator('.au-suggestion button')).toHaveCount(0);
  await expect(theirs.locator('.au-suggestion .au-suggestion-added')).toHaveCount(2);
  await theirs.locator('[data-auv="rules"]').click();
  await expect(theirs.locator('.rule')).toHaveCount(3);
  await expect(theirs.locator('[id^="rule-copy-"]')).toHaveCount(0);
 } finally {
  await admin.context.close();
  await member.context.close();
 }
});
