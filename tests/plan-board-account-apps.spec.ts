import { test, expect, freshSeed, laneRowsAsync, laneRunAsync as query } from './fresh-seed';
import type { APIRequestContext, Browser, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { signIn } from './sign-in';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';

// #2584 (parent #2457, spec #2350): two choices of the person's own on the Plan board, whether a card offers them the AI
// acts and the Agent their @ list offers first, change nothing for anyone else. Since #3420 they are made in gtmworks's
// Settings › Your account (its Plan board part, app/settings-account-parts.tsx), which writes them through the gate; the
// Plan board's own Applications, AI Settings and Labs pages left it (Outside assistants are Settings' own,
// outside-assistant.spec.ts).
const people={omar:'20000000-0000-0000-0000-000000000001',manager:'20000000-0000-0000-0000-000000000002',reviewer:'20000000-0000-0000-0000-000000000003'};
const company='10000000-0000-0000-0000-000000000001';
const mia='a2584000-0000-4000-8000-000000000001', nour='a2584000-0000-4000-8000-000000000002', hidden='a2584000-0000-4000-8000-000000000003';
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const {en}=cataloguesOf('addons/plan-board/messages');
const inside=(page:Page)=>page.frameLocator('iframe');
/** gtmworks's own words for Settings › Your account (lib/messages/areas/settings-account.en.json). */
const accountWords=JSON.parse(readFileSync('lib/messages/areas/settings-account.en.json','utf8')) as Record<string,string>;
/** Settings › Your account, where the person's Plan board choices are made (#3420), once its Plan board part has read them. */
async function aiSettings(page:Page) {
 await page.goto('/c/rs-learning/settings?section=account');
 const settings=page.getByRole('dialog',{name:'Settings'});
 await expect(settings.getByRole('switch',{name:accountWords.accountAiActs})).toBeVisible();
 return settings;
}

async function signedIn(browser:Browser,email:string,path=frame) {
 const context=await browser.newContext({viewport:{width:1440,height:741}});
 const page=await context.newPage();
 await signIn(page,email,path);
 return {context,page,request:page.request};
}
/** One call of the Add-on's API through the gate, as its page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 return {status:answer.status(),body:await answer.json().catch(()=>null)};
}

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 // Mia and Nour are picked for the Manager and the Contributor; Hidden for the Contributor alone.
 await query(`insert into public.hermes_agents(id,company_id,name,is_default,profile) values
   ('${mia}','${company}','Mia',false,'ag-mia2584'),('${nour}','${company}','Nour',false,'ag-nour2584'),('${hidden}','${company}','Hidden',false,'ag-hidden2584');
  insert into public.member_agent_access(company_id,person_id,agent_id) values
   ('${company}','${people.manager}','${mia}'),('${company}','${people.manager}','${nour}'),
   ('${company}','${people.reviewer}','${mia}'),('${company}','${people.reviewer}','${nour}'),('${company}','${people.reviewer}','${hidden}');`);
});

test('Settings\' AI choices: the Agent the @ list offers first and the card\'s AI acts are the person\'s own, and change nothing for anyone else (#2584, #3420)',async({browser})=>{
 test.setTimeout(180_000);
 await query(`update public.people set language='en',theme='light' where id in ('${people.manager}','${people.reviewer}')`);
 await query(`delete from plan_board.person_settings where person_id in ('${people.manager}','${people.reviewer}')`);
 const manager=await signedIn(browser,'manager@example.com');
 const reviewer=await signedIn(browser,'reviewer@example.com');
 try {
  const names=async(request:APIRequestContext)=>((await call(request,'GET','me/agents')).body as Array<{id:string,name:string}>).map(agent=>agent.name);
  // Before a choice: the Agents picked for each, by name.
  expect(await names(manager.request)).toEqual(['Mia','Nour']);
  expect(await names(reviewer.request)).toEqual(['Hidden','Mia','Nour']);
  const board=(await call(manager.request,'POST','boards',{name:'AI Settings board'})).body.id as string;
  const list=(await call(manager.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(manager.request,'POST',`lists/${list}/cards`,{name:'Launch post'})).body.id as string;
  // The Contributor works on a board of their own, so their card offers the acts as the Manager's does.
  const theirBoard=(await call(reviewer.request,'POST','boards',{name:'Contributor board'})).body.id as string;
  const theirList=(await call(reviewer.request,'POST',`boards/${theirBoard}/lists`,{name:'Ideas'})).body.id as string;
  const theirCard=(await call(reviewer.request,'POST',`lists/${theirList}/cards`,{name:'Their post'})).body.id as string;

  // Both choices are offered: the card's AI acts are there, and the Agent select lists the Agents picked for the person alone.
  const select=(await aiSettings(manager.page)).getByRole('combobox',{name:accountWords.accountAiAgent});
  await expect(select.locator('option')).toHaveText([accountWords.accountAiAgentAny,'Mia','Nour']);
  await select.selectOption({label:'Nour'});
  await expect.poll(async ()=>(await laneRowsAsync(`select ai_agent from plan_board.person_settings where person_id='${people.manager}'`))).toEqual([{ai_agent:nour}]);
  // Their @ list offers Nour first; the Contributor's list is as it was.
  expect(await names(manager.request)).toEqual(['Nour','Mia']);
  expect(await names(reviewer.request)).toEqual(['Hidden','Mia','Nour']);
  await expect((await aiSettings(manager.page)).getByRole('combobox',{name:accountWords.accountAiAgent})).toHaveValue(nour);

  // An Agent that is not picked for the person, and a value that is no id, are refused; none puts no Agent first.
  expect((await call(manager.request,'PUT','me/settings',{aiAgent:hidden})).status).toBe(400);
  expect((await call(manager.request,'PUT','me/settings',{aiAgent:'not-an-id'})).status).toBe(400);
  expect((await call(manager.request,'PUT','me/settings',{aiActs:'no'})).status).toBe(400);
  expect((await laneRowsAsync(`select ai_agent from plan_board.person_settings where person_id='${people.manager}'`))).toEqual([{ai_agent:nour}]);

  // The card offers the AI acts to the Manager and to the Contributor alike while the choice is on.
  await manager.page.goto(`${frame}/c/${card}`);
  const open=(page:Page,name='Launch post')=>inside(page).getByRole('dialog',{name});
  await expect(open(manager.page).getByRole('region',{name:en.actsHeading})).toBeVisible();
  await reviewer.page.goto(`${frame}/c/${theirCard}`);
  await expect(open(reviewer.page,'Their post').getByRole('region',{name:en.actsHeading})).toBeVisible();

  // Turning "Use AI features" off takes the acts off the Manager's card, for them alone.
  const acts=(await aiSettings(manager.page)).getByRole('switch',{name:accountWords.accountAiActs});
  await expect(acts).toHaveAttribute('aria-checked','true');
  await acts.click();
  await expect.poll(async ()=>(await laneRowsAsync(`select ai_acts from plan_board.person_settings where person_id='${people.manager}'`))).toEqual([{ai_acts:false}]);
  await manager.page.goto(`${frame}/c/${card}`);
  await expect(open(manager.page)).toBeVisible();
  await expect(inside(manager.page).locator('#board')).toHaveAttribute('data-ai-acts','false');
  await expect(open(manager.page).getByRole('region',{name:en.actsHeading})).toHaveCount(0);
  await manager.page.screenshot({path:test.info().outputPath('account-ai-card-off.png')});
  await reviewer.page.goto(`${frame}/c/${theirCard}`);
  await expect(inside(reviewer.page).locator('#board')).toHaveAttribute('data-ai-acts','true');
  await expect(open(reviewer.page,'Their post').getByRole('region',{name:en.actsHeading})).toBeVisible();
  // The Contributor has no row of settings: nothing of the Manager's choices is theirs.
  expect((await laneRowsAsync(`select count(*)::int as n from plan_board.person_settings where person_id='${people.reviewer}'`))).toEqual([{n:0}]);
  // Back on: the card offers them again.
  await (await aiSettings(manager.page)).getByRole('switch',{name:accountWords.accountAiActs}).click();
  await expect.poll(async ()=>(await laneRowsAsync(`select ai_acts from plan_board.person_settings where person_id='${people.manager}'`))).toEqual([{ai_acts:true}]);
  await manager.page.goto(`${frame}/c/${card}`);
  await expect(open(manager.page).getByRole('region',{name:en.actsHeading})).toBeVisible();
  // An act already asked stays on the card, to follow and dismiss, after the offers are turned off: only new acts are not offered.
  const asked=await call(manager.request,'POST',`cards/${card}/acts`,{act:'summary'});
  expect(asked.status).toBe(201);
  await (await aiSettings(manager.page)).getByRole('switch',{name:accountWords.accountAiActs}).click();
  await expect.poll(async ()=>(await laneRowsAsync(`select ai_acts from plan_board.person_settings where person_id='${people.manager}'`))).toEqual([{ai_acts:false}]);
  await manager.page.goto(`${frame}/c/${card}`);
  await expect(inside(manager.page).locator('#board')).toHaveAttribute('data-ai-acts','false');
  await expect(open(manager.page).locator(`[data-act="${asked.body.id}"]`)).toBeVisible();
  await expect(open(manager.page).getByRole('button',{name:en.actSummary})).toHaveCount(0);
  await (await aiSettings(manager.page)).getByRole('switch',{name:accountWords.accountAiActs}).click();
  await expect.poll(async ()=>(await laneRowsAsync(`select ai_acts from plan_board.person_settings where person_id='${people.manager}'`))).toEqual([{ai_acts:true}]);
  // No Agent first: the select's first choice puts none first, and the @ list is by name again.
  await (await aiSettings(manager.page)).getByRole('combobox',{name:accountWords.accountAiAgent}).selectOption({label:accountWords.accountAiAgentAny});
  await expect.poll(async ()=>(await laneRowsAsync(`select ai_agent from plan_board.person_settings where person_id='${people.manager}'`))).toEqual([{ai_agent:null}]);
  expect(await names(manager.request)).toEqual(['Mia','Nour']);
 } finally { await manager.context.close(); await reviewer.context.close(); }
});

test('the @ list offers the Agent the person chose, else the Company\'s main Agent, first, then the rest by name, and ends with the line that opens the board\'s Share (#2940)',async({browser})=>{
 test.setTimeout(120_000);
 await query(`update public.people set language='en',theme='light' where id in ('${people.manager}','${people.reviewer}')`);
 await query(`delete from plan_board.person_settings where person_id in ('${people.manager}','${people.reviewer}')`);
 // Nour is the Company's main Agent for this test, on the Company's own profile as a main Agent is: shown to everyone,
 // and first for whoever chose none.
 await query(`update public.hermes_agents set is_default=true,profile=public.company_engine_profile(company_id) where id='${nour}'`);
 const manager=await signedIn(browser,'manager@example.com');
 const reviewer=await signedIn(browser,'reviewer@example.com');
 try {
  const names=async(request:APIRequestContext)=>((await call(request,'GET','me/agents')).body as Array<{id:string,name:string}>).map(agent=>agent.name);
  expect(await names(manager.request)).toEqual(['Nour','Mia']);
  expect(await names(reviewer.request)).toEqual(['Nour','Hidden','Mia']);
  // The Agent chosen comes first in place of the main Agent, and the rest by name.
  expect((await call(manager.request,'PUT','me/settings',{aiAgent:mia})).status).toBe(200);
  expect(await names(manager.request)).toEqual(['Mia','Nour']);
  expect((await call(reviewer.request,'PUT','me/settings',{aiAgent:hidden})).status).toBe(200);
  expect(await names(reviewer.request)).toEqual(['Hidden','Mia','Nour']);
  expect((await call(manager.request,'PUT','me/settings',{aiAgent:null})).status).toBe(200);
  expect(await names(manager.request)).toEqual(['Nour','Mia']);

  // In the comment box: the board's members, then the Agents in that order, and last the line that opens Share.
  const board=(await call(manager.request,'POST','boards',{name:'Mentions board'})).body.id as string;
  const list=(await call(manager.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(manager.request,'POST',`lists/${list}/cards`,{name:'Launch post'})).body.id as string;
  await manager.page.goto(`${frame}/c/${card}`);
  const inner=inside(manager.page);
  const open=inner.getByRole('dialog',{name:'Launch post'});
  await open.getByRole('button',{name:en.writeComment}).click();
  const box=open.getByRole('textbox',{name:en.writeComment}).or(open.locator('textarea.comment-input')).first();
  await box.pressSequentially('@');
  const options=open.getByRole('listbox',{name:en.mentionSomeone}).getByRole('option');
  await expect(options.last()).toHaveText(en.mentionNotOnBoard);
  await expect(open.locator('.mention-list [data-agent]')).toHaveText([/Nour/,/Mia/]);
  await expect(open.locator('.mention-list [data-person]')).toHaveCount(1);
  await box.press('ArrowUp');
  await box.press('Enter');
  // Share opens over the card: its invitation box takes the focus and what is typed, and Escape gives the focus back
  // to the comment, the card still open with what was typed in it.
  await expect(inner.locator('#share')).toBeVisible();
  const invite=inner.locator('#invite-who');
  await expect(invite).toBeFocused();
  await invite.pressSequentially('someone');
  await expect(invite).toHaveValue('someone');
  await invite.press('Escape');
  await expect(inner.locator('#share')).toBeHidden();
  await expect(open).toBeVisible();
  await expect(box).toBeFocused();
  await expect(box).toHaveValue('@');
 } finally {
  await query(`update public.hermes_agents set is_default=false,profile='ag-nour2584' where id='${nour}'`);
  await query(`delete from plan_board.person_settings where person_id in ('${people.manager}','${people.reviewer}')`);
  await Promise.all([manager.context.close(),reviewer.context.close()]);
 }
});
