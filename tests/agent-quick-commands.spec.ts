import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// An Agent's quick commands (#3707 closing slice): an Administrator adds an alias to a gtmworks command on the Agent's
// Engine profile, a bad name or a duplicate is refused, it is listed in the Agent's chats and typed there resolves to the
// command it names with the person's Role checked, and removing it takes it away from the profile and the chats. Every
// Member who sees the Agent reads the list; only an Administrator changes it, and the route refuses the rest. Shell quick
// commands are never written or shown (ADR 0018). Screenshots for the delivery record are written to design/compare/3707
// when DELIVERY_SHOTS is set.
const company = '10000000-0000-0000-0000-000000000001';
const omar = '20000000-0000-0000-0000-000000000001';
const profile = `co-${company.replaceAll('-', '')}`;
let lead = '';
let fake: Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({}, testInfo) => {
 freshSeed(testInfo);
 fake = await laneHermes();
 fake.settings.profiles.set(profile, { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: {}, credentials: {} });
 const id = randomUUID(); lead = id;
 await laneRunAsync(`do $$ begin
  update public.people set language='en' where id in ('20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000004');
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${id}','${company}','${randomUUID()}','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async () => { await fake?.close(); });

const panelOf = (page: Page) => page.getByRole('tabpanel', { name: 'Settings' });
const quickOf = (page: Page) => panelOf(page).getByRole('region', { name: 'Quick commands' });
const configOf = () => fake.settings.profiles.get(profile)?.config ?? {};

test('an Administrator adds an alias quick command, sees it refused twice, removes it, adds it back, and a chat lists and runs it as its target', async ({ page }) => {
 test.setTimeout(120000);
 await signIn(page, 'omar@example.com', `/c/rs-learning/agents/${lead}/settings`);
 const quick = quickOf(page);
 await expect(panelOf(page).getByRole('heading', { name: 'Quick commands' })).toBeVisible();
 await expect(quick.getByText('None yet.')).toBeVisible();
 const name = quick.getByLabel('Quick command name', { exact: true }), target = quick.getByLabel('What it runs');
 await name.fill('weekly');
 await target.fill('/goal Write the weekly report');
 await quick.getByRole('button', { name: 'Add', exact: true }).click();
 const list = quick.getByRole('list', { name: 'Quick commands' });
 await expect(list.getByRole('listitem')).toHaveCount(1);
 await expect(list.getByRole('listitem')).toContainText('/weekly');
 await expect(list.getByRole('listitem')).toContainText('/goal Write the weekly report');
 await expect(name).toHaveValue('');
 await expect(target).toHaveValue('');
 expect(configOf().quick_commands).toEqual({ weekly: { type: 'alias', target: '/goal Write the weekly report' } });
 expect(fake.settings.chat.quick.get('weekly')).toBe('alias → /goal Write the weekly report');

 // A duplicate name and an invalid name or target are refused in the page.
 await name.fill('weekly');
 await target.fill('/goal Another report');
 await quick.getByRole('button', { name: 'Add', exact: true }).click();
 await expect(quick.getByRole('alert')).toHaveText('A quick command of that name is already set.');
 await name.fill('Bad Name');
 await target.fill('no slash');
 await quick.getByRole('button', { name: 'Add', exact: true }).click();
 await expect(quick.getByRole('alert')).toHaveText('Use a lowercase name and a command starting with /.');
 expect(configOf().quick_commands).toEqual({ weekly: { type: 'alias', target: '/goal Write the weekly report' } });

 // Removed from the profile and the Engine's catalogue at once.
 await name.fill('');
 await target.fill('');
 await quick.getByRole('button', { name: 'Remove /weekly' }).click();
 await expect(quick.getByText('None yet.')).toBeVisible();
 expect(configOf().quick_commands).toEqual({});
 expect(fake.settings.chat.quick.size).toBe(0);

 // Added back for the chat. An alias to a held command is kept as typed but never listed or run by the chat gate.
 await name.fill('weekly');
 await target.fill('/goal Write the weekly report');
 await quick.getByRole('button', { name: 'Add', exact: true }).click();
 await expect(list.getByRole('listitem')).toHaveCount(1);
 await name.fill('locked');
 await target.fill('/model reset');
 await quick.getByRole('button', { name: 'Add', exact: true }).click();
 await expect(list.getByRole('listitem')).toHaveCount(2);

 const conversation = randomUUID();
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${lead}','Lead',null)`);
 await page.goto(`/c/rs-learning/conversations/${conversation}`);
 const box = page.getByLabel('Message', { exact: true });
 await expect(box).toBeVisible({ timeout: 20000 });
 await box.fill('/');
 const menu = page.getByRole('listbox', { name: 'Commands and Skills' });
 await expect(menu.getByRole('option', { name: /\/weekly/ })).toBeVisible({ timeout: 20000 });
 await expect(menu.getByRole('option', { name: /\/locked/ })).toHaveCount(0);
 await box.fill('/weekly March');
 await box.press('Escape');
 await box.press('Enter');
 await expect.poll(() => fake.settings.chat.ran.some((row: { method: string; name: string; arg: string }) => row.method === 'slash.exec' && row.name === 'goal' && row.arg === 'Write the weekly report March'), { timeout: 20000 }).toBe(true);
 // Drawn once, by the words the session holds of it (#5571): /goal's message is the goal's own words, before a reload and after it.
 const sent = page.locator('.msg[data-author=person] .bubble');
 await expect(sent).toHaveText(['Write the weekly report March']);
 await expect(page.locator('.msg[data-author=agent]:not([data-live])')).toHaveCount(1, { timeout: 30000 });
 await expect(sent).toHaveText(['Write the weekly report March']);
 await page.reload();
 await expect(sent).toHaveText(['Write the weekly report March'], { timeout: 20000 });
});

test('a Manager, a Contributor and a Viewer read the Agent\'s quick commands with no way to change them, and the route refuses them', async ({ page }) => {
 for (const [role, email] of [['Manager', 'manager@example.com'], ['Contributor', 'reviewer@example.com'], ['Viewer', 'viewer@example.com']] as const) {
  await page.context().clearCookies();
  await signIn(page, email, `/c/rs-learning/agents/${lead}/settings`);
  const quick = quickOf(page);
  const list = quick.getByRole('list', { name: 'Quick commands' });
  await expect(list, role).toContainText('/weekly');
  await expect(list, role).toContainText('/goal Write the weekly report');
  await expect(quick.getByRole('button', { name: /Add|Remove/ }), role).toHaveCount(0);
  await expect(quick.getByLabel('Quick command name', { exact: true }), role).toHaveCount(0);
  await expect(quick.getByText('Only an Administrator changes quick commands.'), role).toBeVisible();
  const create = await page.request.post('/api/agent-quick-commands', { data: { company, agent: lead, action: 'create', name: 'other', target: '/goal x' } });
  expect(create.status(), role).toBe(403);
  expect((await create.json()).error, role).toBe('quickCommandsNotAllowed');
  const remove = await page.request.post('/api/agent-quick-commands', { data: { company, agent: lead, action: 'remove', name: 'weekly' } });
  expect(remove.status(), role).toBe(403);
  expect(Object.keys(configOf().quick_commands ?? {}), role).toContain('weekly');
 }
});

// Defined only when asked for (DELIVERY_SHOTS=1), as no test is skipped from inside it.
if (process.env.DELIVERY_SHOTS) test('the delivery screenshots', async ({ browser }) => {
 mkdirSync('design/compare/3707', { recursive: true });
 for (const [role, email] of [['admin', 'omar@example.com'], ['manager', 'manager@example.com'], ['contributor', 'reviewer@example.com'], ['viewer', 'viewer@example.com']]) for (const width of [1440, 390]) {
  const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, colorScheme: 'dark', hasTouch: width < 768 });
  const page = await context.newPage();
  await signIn(page, email, `/c/rs-learning/agents/${lead}/settings`);
  const quick = quickOf(page);
  await expect(quick.getByRole('list', { name: 'Quick commands' })).toContainText('/weekly');
  await expect(panelOf(page).getByText('Reading…', { exact: true })).toHaveCount(0, { timeout: 30000 });
  await quick.scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: `design/compare/3707/agent-settings-quick-commands-${role}-${width}.png` });
  await context.close();
 }
});
