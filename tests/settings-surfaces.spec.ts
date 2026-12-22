import { test, expect, freshSeed, laneRunAsync, laneRowsAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { laneHermes } from './lane-hermes';
import { giveSharedSpace } from './shared-space';
import { hermesHostOf } from './lane.mjs';
import { signIn } from './sign-in';
import { settled } from './settled';

// The closing slice's Settings surfaces (#3707): Settings › Providers' read-only sub-agent routing list (and the ADR 0076
// note for what the pinned Engine does not offer), Settings › Apps' Editors and the API rows with one-press Copy buttons
// and the held Plugins note, Settings › Usage's Insights from the Engine's analytics, and Your profile without the pets
// box (#4130). Screenshots for the delivery record are written to design/compare/3707 when DELIVERY_SHOTS is set.
const company = '10000000-0000-0000-0000-000000000001';
const profile = `co-${company.replaceAll('-', '')}`;
const roles = [['admin', 'omar@example.com'], ['manager', 'manager@example.com'], ['contributor', 'reviewer@example.com'], ['viewer', 'viewer@example.com']] as const;
let fake: Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({}, testInfo) => {
 freshSeed(testInfo);
 fake = await laneHermes();
 const base = { soul: '', provider: 'openai-codex', model: 'gpt-5.5', key: fake.settings.key, config: {}, credentials: {} };
 fake.settings.profiles.set(profile, base);
 await giveSharedSpace(fake, company, base);
 fake.settings.delegationRouting = {
  configured: 'default', blocked_reason: null,
  backends: [
   { name: 'default', label: 'Default', description: 'Runs each sub-agent on the delegation model or the parent model.', available: true, reason: '' },
   { name: 'sandbox', label: 'Sandbox', description: 'Runs each sub-agent in the Company work sandbox.', available: false, reason: 'Not built in this Engine.' },
  ],
  model_map: { options: [], default: null }, profile_routes: { profiles: [], default: null }, profiles: [],
 };
  const call=(name:string,args:string='{}')=>({function:{name,arguments:args}});
  const insightMessages: { role:string, content?:string, tool_calls?:unknown, display_kind?:string, display_metadata?:unknown, timestamp?:number }[]=[{role:'assistant',tool_calls:[
   ...Array.from({length:12},()=>call('web_search',JSON.stringify({query:'x'}))),
   ...Array.from({length:4},()=>call('kanban',JSON.stringify({action:'list'}))),
   ...Array.from({length:3},()=>call('skill_view',JSON.stringify({name:'weekly-report'}))),
   call('skill_manage',JSON.stringify({name:'weekly-report'})),
   ...Array.from({length:2},()=>call('skill_view',JSON.stringify({name:'brand-voice'}))),
  ]}];
  insightMessages.push({ role: 'assistant', content: 'Your request was not processed. Send it again if you still want me to carry it out.', display_kind: 'failed_turn', display_metadata: { error: '429' }, timestamp: Date.now() / 1000 - 10 * 86400 });
  fake.settings.sessions.set('insight-1', { profile, messages: insightMessages, input_tokens: 1200, output_tokens: 12, model: 'openai-codex/gpt-5.5', started_at: Date.now() / 1000 - 3600 });
 await laneRunAsync(`do $$ begin
  update public.people set language='en' where id in ('20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000004');
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${randomUUID()}','${company}','${randomUUID()}','Lead',true,'${profile}')
   on conflict do nothing;
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async () => { await fake?.close(); });

const main = (page: Page) => page.getByRole('main', { name: 'Settings' });

test('Settings › Providers lists the Engine\'s sub-agent backends read-only and names the ADR holding other routing', async ({ page }) => {
 for (const [role, email] of [['Administrator', 'omar@example.com'], ['Manager', 'manager@example.com']] as const) {
  await page.context().clearCookies();
  await signIn(page, email, '/c/rs-learning/settings?section=models');
  const head = main(page).getByRole('button', { name: /^Send sub-tasks to/ });
  await expect(head, role).toContainText('Default', { timeout: 30000 });
  await head.click();
  const row = main(page).getByRole('region', { name: /^Send sub-tasks to/ });
  await expect(row.getByText('Where the agent engine sends the work it hands to sub-agents.'), role).toBeVisible();
  const backends = row.getByRole('list', { name: 'Sub-agent backends' });
  await expect(backends.getByRole('listitem'), role).toContainText([
   /Default[\s\S]*Runs each sub-agent on the delegation model or the parent model\.[\s\S]*Available/,
   /Sandbox[\s\S]*Runs each sub-agent in the Company work sandbox\.[\s\S]*Not built in this Engine\.[\s\S]*Unavailable/,
  ]);
  await expect(row.getByText('Sending sub-tasks to another model or Agent profile is held: the pinned Engine ships only its default backend (ADR 0076).'), role).toBeVisible();
  for (const kind of ['button', 'combobox', 'switch', 'textbox'] as const) await expect(row.getByRole(kind), `${role} ${kind}`).toHaveCount(0);
  const read = await page.request.get(`/api/subagent-routing?company=${company}`);
  expect(read.ok(), role).toBe(true);
  expect((await read.json()).backends).toHaveLength(2);
 }
});

test('Settings › Apps has the editor, API and MCP rows with Copy buttons and the held Plugins note for every Role that reaches it', async ({ page, context }) => {
 await context.grantPermissions(['clipboard-read', 'clipboard-write']);
 await signIn(page, 'omar@example.com', '/c/rs-learning/settings?section=apps');
 const expectedApi = `http://${hermesHostOf()}:8642/p/${profile}/v1`;
 let origin = '';
 for (const [role, email] of [['Administrator', 'omar@example.com'], ['Manager', 'manager@example.com'], ['Contributor', 'reviewer@example.com']] as const) {
  await page.context().clearCookies();
  await signIn(page, email, '/c/rs-learning/settings?section=apps');
  origin = new URL(page.url()).origin;
  const editors = main(page).getByRole('region', { name: 'Editors and the API' });
  await expect(editors.getByRole('heading', { name: 'Editors and the API' }), role).toBeVisible();
  await expect(editors.getByText(expectedApi, { exact: true }), role).toBeVisible();
  await expect(editors.getByRole('button', { name: 'Copy address' }), role).toHaveCount(2);
  await expect(editors.getByRole('button', { name: 'Copy command' }), role).toHaveCount(1);
  await expect(editors.getByText(`${origin}/mcp`, { exact: true }), role).toBeVisible();
  await expect(editors.getByText(/Zed and other ACP editors: run the ACP command in the work sandbox/), role).toBeVisible();
  await expect(main(page).getByRole('region', { name: 'Plugins' }).getByText(/Plugins are held to gtmworks’s own plugin for every Agent \(ADR 0040\)\./), role).toBeVisible();
  if (role === 'Administrator') {
   const copies = editors.getByRole('button', { name: 'Copy address' });
   await copies.first().click();
   await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(expectedApi);
   await expect(copies.first().getByText('Copied')).toBeVisible();
   await copies.last().click();
   await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(`${origin}/mcp`);
   const command = editors.getByRole('button', { name: 'Copy command' });
   await command.click();
   await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('hermes acp');
   await expect(command.getByText('Copied')).toBeVisible();
  }
 }
});

test('Settings › Usage shows Insights from the Engine\'s analytics for the Roles that open it, and says when there is none', async ({ page }) => {
 for (const [role, email] of [['Administrator', 'omar@example.com'], ['Manager', 'manager@example.com']] as const) {
  await page.context().clearCookies();
  await signIn(page, email, '/c/rs-learning/settings?section=usage');
  const insights = main(page).getByRole('region', { name: 'Insights' });
  await expect(insights.getByRole('heading', { name: /Insights/ }), role).toBeVisible({ timeout: 30000 });
  const tools = insights.getByRole('group', { name: 'Tool use' });
  await expect(tools.getByRole('listitem'), role).toContainText([/web_search[\s\S]*12 calls/, /skill_view[\s\S]*5 calls/, /kanban[\s\S]*4 calls/, /skill_manage[\s\S]*1 calls/]);
  const skills = insights.getByRole('group', { name: 'Skills used' });
  await expect(skills.getByRole('listitem'), role).toContainText([/weekly-report[\s\S]*3 views · 1 changes/, /brand-voice[\s\S]*2 views · 0 changes/]);
  await expect(insights.getByRole('group', { name: 'Runs by hour of the day' }).locator('.st-hour'), role).toHaveCount(24);
  await expect(insights.getByText('Busiest hours'), role).toBeVisible();
  await expect(insights.getByText(/busiest \d{2}:00–\d{2}:00/), role).toBeVisible();
  const hourTitles = await insights.locator('.st-hours .st-hour').evaluateAll(elements => elements.map(element => element.getAttribute('title')));
  expect(hourTitles.some(title => title?.endsWith('· 1 runs')), role).toBe(true);
  await expect(insights.getByText('10 days without a failed run'), role).toBeVisible();
  await expect(insights.locator('.st-bar-t').first(), role).toHaveCSS('background-color', 'rgb(90, 88, 222)');
  await expect(insights.locator('.st-hour').first(), role).toHaveCSS('background-color', 'rgb(90, 88, 222)');
 }
 const session = fake.settings.sessions.get('insight-1')!;
 const originalMessages = session.messages;
 session.messages = [];
 try {
  await page.reload();
  await expect(main(page).getByRole('region', { name: 'Insights' }).getByText('No tool or skill use in this period.'), 'Administrator sees the empty insights').toBeVisible({ timeout: 30000 });
 } finally {
  session.messages = originalMessages;
 }
});

test('Your profile has no pets box, and the pets capability row says gtmworks does not show them', async ({ page }) => {
 for (const [role, email] of roles) {
  await page.context().clearCookies();
  await signIn(page, email, '/c/rs-learning/settings?section=profile');
  await expect(main(page).getByRole('region', { name: 'Pets, achievements and skins' }), role).toHaveCount(0);
  await expect(main(page).getByText('The Engine has pets, badges and skins for its terminal.', { exact: false }), role).toHaveCount(0);
 }
 for (const [role, email] of roles.filter(([role]) => role !== 'viewer')) {
  await page.context().clearCookies();
  await signIn(page, email, '/c/rs-learning/settings?section=capabilities');
  const pets = main(page).getByRole('listitem').filter({ has: page.getByText('Pets, achievements, skins', { exact: true }) });
  await expect(pets, role).toContainText('Not shown');
  await expect(pets, role).toContainText('gtmworks does not show the Engine’s pets, achievements or skins; it keeps one calm look.');
  await expect(pets.getByRole('link'), role).toHaveCount(0);
 }
});

// Defined only when asked for (DELIVERY_SHOTS=1), as no test is skipped from inside it.
if (process.env.DELIVERY_SHOTS) test('the delivery screenshots', async ({ browser }) => {
 mkdirSync('design/compare/3707', { recursive: true });
 for (const [role, email] of [['admin', 'omar@example.com'], ['manager', 'manager@example.com'], ['contributor', 'reviewer@example.com']] as const) for (const width of [1440, 390]) {
  const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, colorScheme: 'dark', hasTouch: width < 768 });
  const page = await context.newPage();
  await signIn(page, email, '/c/rs-learning/settings?section=models');
  const head = main(page).getByRole('button', { name: /^Send sub-tasks to/ });
  await expect(head).toContainText('Default', { timeout: 30000 });
  await head.click();
  const row = main(page).getByRole('region', { name: /^Send sub-tasks to/ });
  await expect(row).toBeVisible();
  await row.scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: `design/compare/3707/settings-providers-routing-${role}-${width}.png` });
  await context.close();
  const apps = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, colorScheme: 'dark', hasTouch: width < 768 });
  const appsPage = await apps.newPage();
  await signIn(appsPage, email, '/c/rs-learning/settings?section=apps');
  const editors = main(appsPage).getByRole('region', { name: 'Editors and the API' });
  await expect(editors).toBeVisible();
  await expect(editors.getByRole('button', { name: 'Copy address' })).toHaveCount(2);
  await settled(main(appsPage).locator('#apps-body'), 'the Apps list');
  await appsPage.evaluate(() => document.fonts.ready.then(() => undefined));
  await editors.evaluate(element => element.scrollIntoView({ block: 'center' }));
  await expect(editors).toBeInViewport();
  await appsPage.screenshot({ path: `design/compare/3707/settings-apps-editors-${role}-${width}.png` });
  await apps.close();
 }
 for (const [role, email] of [['admin', 'omar@example.com'], ['manager', 'manager@example.com']] as const) for (const width of [1440, 390]) {
  const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, colorScheme: 'dark', hasTouch: width < 768 });
  const page = await context.newPage();
  await signIn(page, email, '/c/rs-learning/settings?section=usage');
  const insights = main(page).getByRole('region', { name: 'Insights' });
  await expect(insights.getByRole('heading', { name: /Insights/ })).toBeVisible({ timeout: 30000 });
  await insights.scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: `design/compare/3707/settings-usage-insights-${role}-${width}.png` });
  await context.close();
 }
});

// #4130: pictures of Settings › Agents, an Agent's Settings tab, Inbox, Your account and Your profile at both widths.
if (process.env.DELIVERY_SHOTS) test('the delivery screenshots of #4130', async ({ browser }) => {
 mkdirSync('design/compare/4130', { recursive: true });
 const lead = (await laneRowsAsync<{ id: string }>(`select id from public.hermes_agents where company_id='${company}' and is_default`))[0].id;
 const shots: [string, string, (page: Page) => Promise<void>][] = [
  ['settings-agents', '/c/rs-learning/settings?section=agents', async page => { await expect(page.getByRole('main', { name: 'Settings' }).locator(`#sov-ag-${lead}`)).toBeVisible({ timeout: 30000 }); }],
  ['agent-settings', `/c/rs-learning/agents/${lead}/settings`, async page => { await expect(page.locator('#set-h-identity')).toBeVisible({ timeout: 30000 }); await expect(page.locator('#set-desc, #set-about').first()).toBeVisible({ timeout: 30000 }); }],
  ['inbox', '/c/rs-learning/approvals', async page => { await expect(page.getByRole('main')).toBeVisible({ timeout: 30000 }); }],
  ['your-account', '/c/rs-learning/settings?section=account', async page => { await expect(page.getByRole('main', { name: 'Settings' }).getByRole('heading', { name: 'Your account', exact: true })).toBeVisible({ timeout: 30000 }); }],
  ['your-profile', '/c/rs-learning/settings?section=profile', async page => { await expect(page.locator('#pf-name')).toBeVisible({ timeout: 30000 }); }],
 ];
 for (const width of [1440, 390]) for (const [name, path, ready] of shots) {
  const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, colorScheme: 'dark', hasTouch: width < 768 });
  const page = await context.newPage();
  await signIn(page, 'omar@example.com', path);
  await ready(page);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: `design/compare/4130/${name}-admin-${width}.png` });
  await context.close();
 }
});
