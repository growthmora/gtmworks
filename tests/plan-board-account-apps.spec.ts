import { test, expect, freshSeed, laneRows } from './fresh-seed';
import type { APIRequestContext, Browser, Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { dbContainerOf } from './lane.mjs';
import { signIn } from './sign-in';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { connectOutsideAssistant, outsideAssistantOrigin, outsideAssistantTokens } from './outside-assistant';

// #2584 (parent #2457, spec #2350): Applications, AI Settings and Labs in the Plan board's Personal Settings, drawn as the
// reference's account page draws them, in English and Arabic (mirrored), light and dark. Applications lists the person's
// Outside assistants (ADR 0051) with gtmworks's own Revoke and, under API tokens, the one token each holds, and its
// Power-Up admin portal opens the Power-Ups directory of the person's board. AI Settings keeps two choices of the person's
// own, whether a card offers them the AI acts and the Agent their @ list offers first, and changes nothing for anyone else.
// No Plan board feature is opt-in, so Labs draws the reference's empty state.
const people={omar:'20000000-0000-0000-0000-000000000001',manager:'20000000-0000-0000-0000-000000000002',reviewer:'20000000-0000-0000-0000-000000000003'};
const company='10000000-0000-0000-0000-000000000001';
const mia='a2584000-0000-4000-8000-000000000001', nour='a2584000-0000-4000-8000-000000000002', hidden='a2584000-0000-4000-8000-000000000003';
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const {en,ar}=cataloguesOf('addons/plan-board/messages');
const inside=(page:Page)=>page.frameLocator('iframe');
const query=(sql:string)=>execFileSync('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-qc',sql],{encoding:'utf8'});
const fill=(said:string,...values:string[])=>said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');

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
 query(`insert into public.hermes_agents(id,company_id,name,is_default,profile) values
   ('${mia}','${company}','Mia',false,'ag-mia2584'),('${nour}','${company}','Nour',false,'ag-nour2584'),('${hidden}','${company}','Hidden',false,'ag-hidden2584');
  insert into public.member_agent_access(company_id,person_id,agent_id) values
   ('${company}','${people.manager}','${mia}'),('${company}','${people.manager}','${nour}'),
   ('${company}','${people.reviewer}','${mia}'),('${company}','${people.reviewer}','${nour}'),('${company}','${people.reviewer}','${hidden}');`);
});

for(const language of ['en','ar'] as const) for(const theme of ['light','dark'] as const) {
 const t=language==='en'?en:ar;
 test(`Applications, AI Settings and Labs are drawn as the reference draws them, in ${language==='en'?'English':'Arabic'}, ${theme} (#2584)`,async({browser})=>{
  test.setTimeout(120_000);
  query(`update public.people set language='${language}',theme='${theme}' where id='${people.manager}'`);
  query(`delete from plan_board.person_settings where person_id='${people.manager}'`);
  const {context,page}=await signedIn(browser,'manager@example.com');
  try {
   const inner=inside(page);
   const personal=inner.getByRole('navigation',{name:t.personalSettings});
   // The three pages are in Personal Settings, after Settings, in the reference's order.
   await page.goto(`${frame}/apps`);
   await expect(inner.locator('html')).toHaveAttribute('dir',language==='ar'?'rtl':'ltr');
   await expect(inner.locator('html')).toHaveAttribute('data-theme',theme);
   await expect(personal.getByRole('link')).toHaveText([t.profileTab,t.myActivity,t.myCards,t.settingsTab,t.appsTab,t.aiTab,t.labsTab,t.searchTitle,t.helpTab,t.privacyTab,t.accountTab,t.switchTab]);

   // Applications: its lede, the empty state of an Outside assistant list, API tokens and the Power-Up admin portal.
   await expect(personal.getByRole('link',{name:t.appsTab,exact:true})).toHaveAttribute('aria-current','page');
   await expect(inner.getByRole('heading',{level:1,name:t.appsTab})).toHaveCSS('font-size','24px');
   await expect(inner.getByText(t.appsAuthSaid)).toBeVisible();
   await expect(inner.locator('#apps-list').getByText(t.appsAuthNone)).toBeVisible();
   await expect(inner.getByRole('heading',{name:t.tokensTitle})).toBeVisible();
   await expect(inner.locator('#tokens-list').getByText(t.tokensNone)).toBeVisible();
   // The manager is on no board yet: the portal says so and is not a link.
   await expect(inner.getByRole('button',{name:t.devPortal})).toBeDisabled();
   await expect(inner.getByText(t.devPortalNoBoard)).toBeVisible();
   await page.screenshot({path:test.info().outputPath(`account-apps-${language}-${theme}.png`)});

   // AI Settings: the reference's one switch, on, with what it does, and the Agent the @ list offers first.
   await personal.getByRole('link',{name:t.aiTab,exact:true}).click();
   await expect(personal.getByRole('link',{name:t.aiTab,exact:true})).toHaveAttribute('aria-current','page');
   await expect(inner.getByRole('heading',{level:1,name:t.aiTab})).toBeVisible();
   await expect(inner.getByText(t.aiSaid)).toBeVisible();
   const acts=inner.getByRole('checkbox',{name:t.aiActs});
   await expect(acts).toBeChecked();
   await expect(acts).toHaveAccessibleDescription(t.aiActsSaid);
   await expect(inner.getByRole('combobox',{name:t.aiAgent})).toHaveValue('');
   await page.screenshot({path:test.info().outputPath(`account-ai-${language}-${theme}.png`)});

   // Labs: no Plan board feature is opt-in, so the reference's empty state.
   await personal.getByRole('link',{name:t.labsTab,exact:true}).click();
   await expect(personal.getByRole('link',{name:t.labsTab,exact:true})).toHaveAttribute('aria-current','page');
   await expect(inner.getByRole('heading',{level:1,name:t.labsTab})).toBeVisible();
   await expect(inner.getByText(t.labsSaid)).toBeVisible();
   await expect(inner.locator('#labs-empty').getByText(t.labsNone)).toBeVisible();
   await expect(inner.locator('#labs-empty svg')).toBeVisible();
   await expect(inner.getByRole('checkbox')).toHaveCount(0);
   await page.screenshot({path:test.info().outputPath(`account-labs-${language}-${theme}.png`)});
   await expect(inner.getByText(/billing|premium|upgrade|الفاتورة|بريميوم|ترقية/i)).toHaveCount(0);
  } finally { await context.close(); }
 });
}

test('Applications lists the person\'s Outside assistants and their tokens, Revoke refuses the assistant\'s next call, and the portal opens the Power-Ups directory (#2584)',async({browser,request})=>{
 test.setTimeout(180_000);
 query(`update public.people set language='en',theme='light' where id='${people.manager}'`);
 const claude=await outsideAssistantTokens(browser,'manager@example.com','Claude Desk');
 const hermes=await outsideAssistantTokens(browser,'manager@example.com','Hermes Desk');
 // Another person's assistant is theirs alone: it never shows on the Manager's page.
 const omars=await outsideAssistantTokens(browser,'omar@example.com','Omar Desk');
 const {page}=claude;
 try {
  const board=(await call(page.request,'POST','boards',{name:'Applications board'})).body.id as string;
  // One call marks Claude Desk used; Hermes Desk has not acted.
  const connected=await connectOutsideAssistant(claude.tokens.access_token);
  expect((await connected.callTool({name:'list_companies',arguments:{}})).isError).toBeFalsy();
  await connected.close();

  await page.goto(`${frame}/apps`);
  const inner=inside(page);
  const apps=inner.locator('#apps-list .help-row'), tokens=inner.locator('#tokens-list .help-row');
  await expect(apps).toHaveCount(2);
  await expect(tokens).toHaveCount(2);
  await expect(inner.locator('#apps-list').getByText('Omar Desk')).toHaveCount(0);
  const claudeRow=inner.locator(`#apps-list [data-assistant="${claude.clientId}"]`), hermesRow=inner.locator(`#apps-list [data-assistant="${hermes.clientId}"]`);
  await expect(claudeRow).toContainText('Claude Desk');
  await expect(claudeRow).toContainText(fill(en.appsGranted,'').trim());
  await expect(claudeRow).toContainText(fill(en.appsLastUsed,'').trim());
  await expect(hermesRow).toContainText(en.appsNeverUsed);
  await expect(inner.locator(`#tokens-list [data-assistant="${claude.clientId}"]`)).toContainText(fill(en.tokenOf,'Claude Desk'));
  await expect(inner.locator(`#tokens-list [data-assistant="${claude.clientId}"]`)).toContainText(en.tokenKept);
  await page.screenshot({path:test.info().outputPath('account-apps-rows.png')});

  // The Power-Up admin portal opens the Power-Ups directory of the person's board, and the request leaves the address.
  await expect(inner.getByRole('link',{name:en.devPortal})).toHaveAttribute('href',`b/${board}?power-ups`);
  await inner.getByRole('link',{name:en.devPortal}).click();
  await expect(inner.locator('#power-ups-directory')).toBeVisible();
  await expect(inner.locator('html')).toHaveAttribute('data-theme','light');
  expect(await inner.locator('html').evaluate(()=>location.search)).toBe('');
  await page.goto(`${frame}/apps`);

  // Revoke on an application's row ends it at once: both its rows leave, and its next call is refused.
  await inner.locator(`#apps-list [data-assistant="${claude.clientId}"]`).getByRole('button',{name:fill(en.appsRevokeNamed,'Claude Desk')}).click();
  await expect(apps).toHaveCount(1);
  await expect(tokens).toHaveCount(1);
  await expect(inner.locator('#status')).toHaveText(fill(en.appsRevoked,'Claude Desk'));
  const refused=await request.post(`${outsideAssistantOrigin}/mcp`,{
   headers:{authorization:`Bearer ${claude.tokens.access_token}`,'content-type':'application/json'},
   data:{jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'test',version:'1'}}},
  });
  expect(refused.status()).toBe(401);
  await expect(connectOutsideAssistant(claude.tokens.access_token)).rejects.toThrow();
  // The other one still works, and Omar's was never touched.
  const still=await connectOutsideAssistant(hermes.tokens.access_token);
  expect((await still.callTool({name:'list_companies',arguments:{}})).isError).toBeFalsy();
  await still.close();
  const omarsClient=await connectOutsideAssistant(omars.tokens.access_token);
  await omarsClient.close();

  // Revoke on a token's row is the same Revoke: the list reads none again, and Hermes Desk's next call is refused.
  await inner.locator(`#tokens-list [data-assistant="${hermes.clientId}"]`).getByRole('button',{name:fill(en.appsRevokeNamed,'Hermes Desk')}).click();
  await expect(inner.locator('#apps-list').getByText(en.appsAuthNone)).toBeVisible();
  await expect(inner.locator('#tokens-list').getByText(en.tokensNone)).toBeVisible();
  await expect(connectOutsideAssistant(hermes.tokens.access_token)).rejects.toThrow();
  await page.reload();
  await expect(inner.locator('#apps-list').getByText(en.appsAuthNone)).toBeVisible();
  // gtmworks's own routes keep to the person: a signed-out caller is turned away, and a client id that is not an id is refused.
  expect((await request.get('/api/account/assistants')).status()).toBe(401);
  expect((await request.delete(`/api/account/assistants/${hermes.clientId}`)).status()).toBe(401);
  expect((await page.request.delete('/api/account/assistants/not-an-id')).status()).toBe(400);
 } finally { await claude.context.close(); await hermes.context.close(); await omars.context.close(); }
});

test('AI Settings: the Agent the @ list offers first and the card\'s AI acts are the person\'s own, and change nothing for anyone else (#2584)',async({browser})=>{
 test.setTimeout(180_000);
 query(`update public.people set language='en',theme='light' where id in ('${people.manager}','${people.reviewer}')`);
 query(`delete from plan_board.person_settings where person_id in ('${people.manager}','${people.reviewer}')`);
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
  await manager.page.goto(`${frame}/ai`);
  const inner=inside(manager.page);
  const select=inner.getByRole('combobox',{name:en.aiAgent});
  await expect(select.locator('option')).toHaveText([en.aiAgentAny,'Mia','Nour']);
  await select.selectOption({label:'Nour'});
  await expect(inner.locator('#status')).toHaveText(en.settingSaved);
  await expect.poll(()=>laneRows(`select ai_agent from plan_board.person_settings where person_id='${people.manager}'`)).toEqual([{ai_agent:nour}]);
  // Their @ list offers Nour first; the Contributor's list is as it was.
  expect(await names(manager.request)).toEqual(['Nour','Mia']);
  expect(await names(reviewer.request)).toEqual(['Hidden','Mia','Nour']);
  await manager.page.reload();
  await expect(inside(manager.page).getByRole('combobox',{name:en.aiAgent})).toHaveValue(nour);

  // An Agent that is not picked for the person, and a value that is no id, are refused; none puts no Agent first.
  expect((await call(manager.request,'PUT','me/settings',{aiAgent:hidden})).status).toBe(400);
  expect((await call(manager.request,'PUT','me/settings',{aiAgent:'not-an-id'})).status).toBe(400);
  expect((await call(manager.request,'PUT','me/settings',{aiActs:'no'})).status).toBe(400);
  expect(laneRows(`select ai_agent from plan_board.person_settings where person_id='${people.manager}'`)).toEqual([{ai_agent:nour}]);

  // The card offers the AI acts to the Manager and to the Contributor alike while the choice is on.
  await manager.page.goto(`${frame}/c/${card}`);
  const open=(page:Page,name='Launch post')=>inside(page).getByRole('dialog',{name});
  await expect(open(manager.page).getByRole('region',{name:en.actsHeading})).toBeVisible();
  await reviewer.page.goto(`${frame}/c/${theirCard}`);
  await expect(open(reviewer.page,'Their post').getByRole('region',{name:en.actsHeading})).toBeVisible();

  // Turning "Use AI features" off takes the acts off the Manager's card, for them alone.
  await manager.page.goto(`${frame}/ai`);
  const acts=inside(manager.page).getByRole('checkbox',{name:en.aiActs});
  await acts.uncheck();
  await expect(inside(manager.page).locator('#status')).toHaveText(en.settingSaved);
  await expect.poll(()=>laneRows(`select ai_acts from plan_board.person_settings where person_id='${people.manager}'`)).toEqual([{ai_acts:false}]);
  await manager.page.goto(`${frame}/c/${card}`);
  await expect(open(manager.page)).toBeVisible();
  await expect(inside(manager.page).locator('#board')).toHaveAttribute('data-ai-acts','false');
  await expect(open(manager.page).getByRole('region',{name:en.actsHeading})).toHaveCount(0);
  await manager.page.screenshot({path:test.info().outputPath('account-ai-card-off.png')});
  await reviewer.page.goto(`${frame}/c/${theirCard}`);
  await expect(inside(reviewer.page).locator('#board')).toHaveAttribute('data-ai-acts','true');
  await expect(open(reviewer.page,'Their post').getByRole('region',{name:en.actsHeading})).toBeVisible();
  // The Contributor has no row of settings: nothing of the Manager's choices is theirs.
  expect(laneRows(`select count(*)::int as n from plan_board.person_settings where person_id='${people.reviewer}'`)).toEqual([{n:0}]);
  // Back on: the card offers them again.
  await manager.page.goto(`${frame}/ai`);
  await inside(manager.page).getByRole('checkbox',{name:en.aiActs}).check();
  await expect.poll(()=>laneRows(`select ai_acts from plan_board.person_settings where person_id='${people.manager}'`)).toEqual([{ai_acts:true}]);
  await manager.page.goto(`${frame}/c/${card}`);
  await expect(open(manager.page).getByRole('region',{name:en.actsHeading})).toBeVisible();
  // An act already asked stays on the card, to follow and dismiss, after the offers are turned off: only new acts are not offered.
  const asked=await call(manager.request,'POST',`cards/${card}/acts`,{act:'summary'});
  expect(asked.status).toBe(201);
  await manager.page.goto(`${frame}/ai`);
  await inside(manager.page).getByRole('checkbox',{name:en.aiActs}).uncheck();
  await expect.poll(()=>laneRows(`select ai_acts from plan_board.person_settings where person_id='${people.manager}'`)).toEqual([{ai_acts:false}]);
  await manager.page.goto(`${frame}/c/${card}`);
  await expect(inside(manager.page).locator('#board')).toHaveAttribute('data-ai-acts','false');
  await expect(open(manager.page).locator(`[data-act="${asked.body.id}"]`)).toBeVisible();
  await expect(open(manager.page).getByRole('button',{name:en.actSummary})).toHaveCount(0);
  await manager.page.goto(`${frame}/ai`);
  await inside(manager.page).getByRole('checkbox',{name:en.aiActs}).check();
  await expect.poll(()=>laneRows(`select ai_acts from plan_board.person_settings where person_id='${people.manager}'`)).toEqual([{ai_acts:true}]);
  // No Agent first: the select's first choice puts none first, and the @ list is by name again.
  await manager.page.goto(`${frame}/ai`);
  await inside(manager.page).getByRole('combobox',{name:en.aiAgent}).selectOption({label:en.aiAgentAny});
  await expect.poll(()=>laneRows(`select ai_agent from plan_board.person_settings where person_id='${people.manager}'`)).toEqual([{ai_agent:null}]);
  expect(await names(manager.request)).toEqual(['Mia','Nour']);
 } finally { await manager.context.close(); await reviewer.context.close(); }
});

test('the @ list offers the Agent the person chose, else the Company\'s main Agent, first, then the rest by name, and ends with the line that opens the board\'s Share (#2940)',async({browser})=>{
 test.setTimeout(120_000);
 query(`update public.people set language='en',theme='light' where id in ('${people.manager}','${people.reviewer}')`);
 query(`delete from plan_board.person_settings where person_id in ('${people.manager}','${people.reviewer}')`);
 // Nour is the Company's main Agent for this test, on the Company's own profile as a main Agent is: shown to everyone,
 // and first for whoever chose none.
 query(`update public.hermes_agents set is_default=true,profile=public.company_engine_profile(company_id) where id='${nour}'`);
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
  query(`update public.hermes_agents set is_default=false,profile='ag-nour2584' where id='${nour}'`);
  query(`delete from plan_board.person_settings where person_id in ('${people.manager}','${people.reviewer}')`);
  await Promise.all([manager.context.close(),reviewer.context.close()]);
 }
});
