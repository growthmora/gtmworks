import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// Settings › Engine logs and system (#3707 closing slice): the install owner's Administrator opens the Engine's own logs
// (file by file, warnings and errors alone), runs its doctor, security audit and prompt-size checks, reads its host stats
// and configured hooks, and reaches the raw Engine dashboard from the page. The install owner is the seeded Omar; every
// other Role is offered no section and refused by the route. Screenshots for the delivery record are written to
// design/compare/3707 when DELIVERY_SHOTS is set.
const company = '10000000-0000-0000-0000-000000000001';
const omar = '20000000-0000-0000-0000-000000000001';
const profile = `co-${company.replaceAll('-', '')}`;
let fake: Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({}, testInfo) => {
 freshSeed(testInfo);
 fake = await laneHermes();
 fake.settings.profiles.set(profile, { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: {}, credentials: {} });
 fake.settings.logFiles.set('agent', [
  '2026-12-22 10:00:00 INFO agent started',
  '2026-12-22 10:01:00 WARNING a warning',
  '2026-12-22 10:02:00 ERROR a sample error',
 ]);
 fake.settings.hooks = [
  { event: 'pre_tool_call', command: 'scripts/check.sh', allowed: true, executable: true },
  { event: 'post_tool_call', command: 'scripts/log.py', allowed: false, executable: false },
 ];
 await laneRunAsync(`do $$ begin
  update public.people set language='en' where id='${omar}';
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${randomUUID()}','${company}','${randomUUID()}','Lead',true,'${profile}')
   on conflict do nothing;
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async () => { await fake?.close(); });

const main = (page: Page) => page.getByRole('main', { name: 'Settings' });

test('the install owner reads the Engine\'s logs, runs its checks, reads its system and hooks, and opens its dashboard', async ({ page }) => {
 await signIn(page, 'omar@example.com', '/c/rs-learning/settings?section=hermes');
 const view = main(page);
 await expect(view.getByRole('heading', { name: 'Engine logs and system (advanced)' })).toBeVisible();
 // Logs: each line split into its timestamp, level tag, source and message, each file, the level chips, and an empty match.
 const logs = view.getByRole('list', { name: 'Logs' });
 const rows = logs.getByRole('listitem');
 await expect(rows).toHaveCount(3);
 await expect(rows.nth(0)).toHaveAttribute('title', '2026-12-22 10:00:00 INFO agent started');
 await expect(rows.nth(0).locator('.st-log__t')).toHaveText('2026-12-22 10:00:00');
 await expect(rows.nth(0).locator('.st-log__level')).toHaveText('info');
 await expect(rows.nth(0).locator('.st-log__source')).toHaveText('agent');
 await expect(rows.nth(0).locator('.st-log__message')).toHaveText('agent started');
 await expect(rows.nth(1).locator('.st-log__level')).toHaveText('warning');
 await expect(rows.nth(1).locator('.st-log__level')).toHaveClass(/st-log__level--warning/);
 await expect(rows.nth(1).locator('.st-log__message')).toHaveText('a warning');
 await expect(rows.nth(2).locator('.st-log__level')).toHaveText('error');
 await expect(rows.nth(2).locator('.st-log__level')).toHaveClass(/st-log__level--error/);
 await expect(rows.nth(2).locator('.st-log__message')).toHaveText('a sample error');
 await view.getByRole('combobox', { name: 'Log file' }).selectOption('gateway');
 await expect(rows).toHaveCount(1);
 await expect(rows.nth(0).locator('.st-log__t')).toHaveText('2026-12-22 10:02:00');
 await expect(rows.nth(0).locator('.st-log__level')).toHaveText('info');
 await expect(rows.nth(0).locator('.st-log__source')).toHaveText('gateway');
 await expect(rows.nth(0).locator('.st-log__message')).toHaveText('gateway ready');
 const level = view.getByRole('group', { name: 'Level' });
 await level.getByRole('button', { name: 'Errors' }).click();
 await expect(view.getByText('No log lines match.')).toBeVisible();
 await view.getByRole('combobox', { name: 'Log file' }).selectOption('agent');
 await expect(rows).toHaveCount(1);
 await expect(rows.nth(0).locator('.st-log__level')).toHaveText('error');
 await expect(rows.nth(0).locator('.st-log__message')).toHaveText('a sample error');
 await level.getByRole('button', { name: 'Warnings' }).click();
 await expect(rows).toHaveCount(2);
 await expect(rows.nth(0).locator('.st-log__level')).toHaveText('warning');
 await expect(rows.nth(0).locator('.st-log__message')).toHaveText('a warning');
 await expect(rows.nth(1).locator('.st-log__level')).toHaveText('error');
 await level.getByRole('button', { name: 'Everything' }).click();
 await expect(rows).toHaveCount(3);

 // Health: the three Engine checks, each printing its own lines.
 for (const [button, line] of [['Run the doctor', 'doctor: all checks passed'], ['Run a security audit', 'security audit: no findings'], ['Measure prompt size', 'prompt size: 12000 tokens']] as const) {
  const action = view.getByRole('button', { name: button });
  await action.click();
  await expect(view.getByRole('status').filter({ hasText: line })).toHaveText(line);
  await expect(action).toBeEnabled();
 }
 // System: its host stats in words.
 for (const text of ['Engine version', 'v0.23.0', 'Linux 6.8.0', 'x86_64 · engine.local', '13% · 4 cores', '2 GB / 8 GB · 25%', '20 GB / 100 GB · 20%', '1 d 2 h']) {
  await expect(view.getByText(text, { exact: true })).toBeVisible();
 }
 // Hooks are shown read-only, each with whether it is approved.
 await expect(view.getByRole('heading', { name: 'Hooks', exact: true })).toBeVisible();
 await expect(view.getByText(/They run on the Engine, so they are shown read-only here\./)).toBeVisible();
 for (const text of ['pre_tool_call', 'scripts/check.sh', 'Approved', 'post_tool_call', 'scripts/log.py', 'Not approved']) {
  await expect(view.getByText(text, { exact: true })).toBeVisible();
 }
 await expect(view.getByRole('heading', { name: 'Training data', exact: true })).toBeVisible();
 // Nobody can turn it on, so it is a fact and never a switch that does nothing (ADR 0073).
 await expect(view.locator('#en-training')).toContainText('Off');
 await expect(view.getByRole('switch', { name: 'Save run trajectories' })).toHaveCount(0);
 // The raw dashboard is linked from its own section.
 await expect(view.getByRole('link', { name: 'Open the Engine dashboard' })).toHaveAttribute('href', '/c/rs-learning/hermes');

 // A failed check says so rather than staying on Running.
 fake.settings.managedFail = (method, path) => method === 'POST' && path.startsWith('/api/ops/doctor') ? 500 : null;
 try {
  await view.getByRole('button', { name: 'Run the doctor' }).click();
  await expect(view.getByRole('status').filter({ hasText: 'The Engine did not answer. Try again.' })).toBeVisible();
 } finally { fake.settings.managedFail = null; }
});

test('a Manager is offered no Engine logs and system section and the route refuses their read and their action', async ({ page }) => {
 await signIn(page, 'manager@example.com', '/c/rs-learning/settings?section=hermes');
 const view = main(page);
 await expect(view.getByRole('heading', { name: 'Company', exact: true })).toBeVisible();
 await expect(view.getByRole('heading', { name: 'Logs', exact: true })).toHaveCount(0);
 await expect(view.getByRole('link', { name: 'Engine logs and system (advanced)', exact: true })).toHaveCount(0);
 const before = fake.settings.managementRequests.length;
 const read = await page.request.get(`/api/engine-ops?company=${company}&what=logs`);
 expect(read.status()).toBe(403);
 expect((await read.json()).error).toBe('engineOpsNotAllowed');
 const action = await page.request.post('/api/engine-ops', { data: { company, action: 'doctor' } });
 expect(action.status()).toBe(403);
 expect(fake.settings.managementRequests.slice(before).some(request => request.path?.startsWith('/api/ops/doctor'))).toBe(false);
});

// Defined only when asked for (DELIVERY_SHOTS=1), as no test is skipped from inside it.
if (process.env.DELIVERY_SHOTS) test('the delivery screenshots', async ({ browser }) => {
 mkdirSync('design/compare/3707', { recursive: true });
 for (const width of [1440, 390]) {
  const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, colorScheme: 'dark', hasTouch: width < 768 });
  const page = await context.newPage();
  await signIn(page, 'omar@example.com', '/c/rs-learning/settings?section=hermes');
  await expect(main(page).getByRole('heading', { name: 'Engine logs and system (advanced)' })).toBeVisible();
  await expect(main(page).getByText('v0.23.0')).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: `design/compare/3707/settings-engine-ops-admin-${width}.png` });
  await context.close();
 }
});
