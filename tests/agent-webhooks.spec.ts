import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// An Agent's incoming webhooks (#3707 closing slice): on its Tools tab an Administrator turns the Engine's webhook
// platform on, adds a route and sees its secret once, copies its address, turns it off and on, and deletes it; every
// Member who sees the Agent reads the routes, while only an Administrator changes them and the route refuses the rest.
// Every call is the Engine's own management route, nothing is kept in gtmworks, and replies go to its log (ADR 0036).
// Screenshots for the delivery record are written to design/compare/3707 when DELIVERY_SHOTS is set.
const company = '10000000-0000-0000-0000-000000000001';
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

const panelOf = (page: Page) => page.getByRole('tabpanel', { name: 'Tools' });
const rowOf = (page: Page, name: string) => panelOf(page).getByRole('list', { name: 'Webhooks that wake it' }).getByRole('listitem').filter({ hasText: name });

test('an Administrator turns webhooks on, adds a route whose secret is shown once, copies and toggles it, deletes it, and a bad name never reaches the Engine', async ({ page }) => {
 await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
 await signIn(page, 'omar@example.com', `/c/rs-learning/agents/${lead}/tools`);
 const panel = panelOf(page);
 await expect(panel.getByRole('heading', { name: 'Webhooks that wake it' })).toBeVisible();
 await expect(panel.getByText('Webhooks are off for this Agent.')).toBeVisible();
 await expect(panel.getByText(/Replies go to the Engine’s log; messaging channels left the product \(ADR 0036\)\./)).toBeVisible();
 await panel.getByRole('button', { name: 'Turn webhooks on' }).click();
 await expect(panel.getByText('Webhooks are off for this Agent.')).toHaveCount(0);
 await expect(panel.getByText('No webhooks. Add one to let another system wake this Agent.')).toBeVisible();
 await expect.poll(() => fake.settings.webhooksOn).toBe(true);

 await panel.getByRole('button', { name: 'Add a webhook' }).click();
 await panel.getByLabel('Name', { exact: true }).fill('New-Lead');
 await panel.getByLabel('Events it accepts').fill('form.submitted');
 await panel.getByLabel('What it should do with the event').fill('A new lead arrived: {{payload.name}}. Add it to Triage.');
 await panel.getByRole('button', { name: 'Make the webhook' }).click();
 const made = panel.getByRole('status').filter({ hasText: 'Webhook made' });
 await expect(made).toBeVisible();
 const secret = (await made.locator('code').last().textContent())!.trim();
 expect(secret).toMatch(/^whsec_[0-9a-f]+$/);
 await expect(made).toContainText('https://engine.example/webhooks/new-lead');
 await expect(made).toContainText('The secret is shown once. Put it in the sender’s settings to sign each call.');
 expect(fake.settings.webhooks.get('new-lead')).toMatchObject({ events: ['form.submitted'], prompt: 'A new lead arrived: {{payload.name}}. Add it to Triage.', deliver: 'log', enabled: true, secret_set: true });
 await made.getByRole('button', { name: 'Done' }).click();
 await expect(made).toHaveCount(0);
 await expect(page.getByText(secret)).toHaveCount(0);

 const row = rowOf(page, 'new-lead');
 await expect(row).toContainText('On');
 await expect(row).toContainText('https://engine.example/webhooks/new-lead');
 await expect(row).toContainText('form.submitted');
 await expect(row).toContainText('A new lead arrived: {{payload.name}}. Add it to Triage.');
 await row.getByRole('button', { name: 'Copy address' }).click();
 await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('https://engine.example/webhooks/new-lead');
 await expect(row.getByText('Copied')).toBeVisible();

 await row.getByRole('button', { name: 'Turn off' }).click();
 await expect(rowOf(page, 'new-lead')).toContainText('Off');
 expect(fake.settings.webhooks.get('new-lead')?.enabled).toBe(false);
 await rowOf(page, 'new-lead').getByRole('button', { name: 'Turn on' }).click();
 await expect(rowOf(page, 'new-lead')).toContainText('On');
 expect(fake.settings.webhooks.get('new-lead')?.enabled).toBe(true);

 await rowOf(page, 'new-lead').getByRole('button', { name: 'Delete', exact: true }).click();
 const ask = panel.getByRole('group', { name: 'Delete “new-lead”? Calls to its address are refused now.' });
 await expect(ask).toBeVisible();
 await ask.getByRole('button', { name: 'Delete webhook' }).click();
 await expect(rowOf(page, 'new-lead')).toHaveCount(0);
 await expect(panel.getByText('No webhooks. Add one to let another system wake this Agent.')).toBeVisible();
 expect(fake.settings.webhooks.size).toBe(0);

 // A reload keeps the platform on and the route gone, and the secret is nowhere.
 await page.reload();
 await expect(panel.getByText('No webhooks. Add one to let another system wake this Agent.')).toBeVisible();
 await expect(page.getByText(secret)).toHaveCount(0);
 await panel.getByRole('button', { name: 'Add a webhook' }).click();
 await panel.getByLabel('Name', { exact: true }).fill('Bad Name');
 await panel.getByLabel('What it should do with the event').fill('x');
 await panel.getByRole('button', { name: 'Make the webhook' }).click();
 await expect(panel.getByRole('alert')).toHaveText('A name is lowercase letters, numbers, dashes or underscores, 64 at most.');
 await panel.getByLabel('Name', { exact: true }).fill('lead-form');
 await panel.getByLabel('What it should do with the event').fill('  ');
 await panel.getByRole('button', { name: 'Make the webhook' }).click();
 await expect(panel.getByRole('alert')).toHaveText('Say what it should do with the event.');
 expect(fake.settings.webhooks.size).toBe(0);
 await panel.getByRole('button', { name: 'Cancel' }).click();
});

test('a Manager, a Contributor and a Viewer read the Agent\'s webhooks with no way to change them, and the route refuses them', async ({ page }) => {
 fake.settings.webhooksOn = true;
 fake.settings.webhooks.set('lead-form', { name: 'lead-form', events: ['form.submitted'], prompt: 'Read the lead and add it.', deliver: 'log', url: 'https://engine.example/webhooks/lead-form', secret_set: true, enabled: true });
 for (const [role, email] of [['Manager', 'manager@example.com'], ['Contributor', 'reviewer@example.com'], ['Viewer', 'viewer@example.com']] as const) {
  await page.context().clearCookies();
  await signIn(page, email, `/c/rs-learning/agents/${lead}/tools`);
  const panel = panelOf(page);
  const row = rowOf(page, 'lead-form');
  await expect(row, role).toContainText('https://engine.example/webhooks/lead-form');
  await expect(row, role).toContainText('form.submitted');
  await expect(row.getByRole('button', { name: 'Copy address' }), role).toBeVisible();
  await expect(panel.getByRole('button', { name: /Add a webhook|Turn on|Turn off|Delete/ }), role).toHaveCount(0);
  await expect(panel.getByText('Only an Administrator adds or changes webhooks.'), role).toBeVisible();
  const create = await page.request.post('/api/agent-webhooks', { data: { company, agent: lead, action: 'create', name: 'other', events: [], prompt: 'x' } });
  expect(create.status(), role).toBe(403);
  expect((await create.json()).error, role).toBe('webhooksNotAllowed');
  const remove = await page.request.post('/api/agent-webhooks', { data: { company, agent: lead, action: 'remove', name: 'lead-form' } });
  expect(remove.status(), role).toBe(403);
  expect(fake.settings.webhooks.has('lead-form'), role).toBe(true);
 }
});

// Defined only when asked for (DELIVERY_SHOTS=1), as no test is skipped from inside it.
if (process.env.DELIVERY_SHOTS) test('the delivery screenshots', async ({ browser }) => {
 mkdirSync('design/compare/3707', { recursive: true });
 fake.settings.webhooksOn = true;
 fake.settings.webhooks.set('lead-form', { name: 'lead-form', events: ['form.submitted'], prompt: 'Read the lead and add it to Triage.', deliver: 'log', url: 'https://engine.example/webhooks/lead-form', secret_set: true, enabled: true });
 for (const [role, email] of [['admin', 'omar@example.com'], ['manager', 'manager@example.com'], ['contributor', 'reviewer@example.com'], ['viewer', 'viewer@example.com']]) for (const width of [1440, 390]) {
  const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, colorScheme: 'dark', hasTouch: width < 768 });
  const page = await context.newPage();
  await signIn(page, email, `/c/rs-learning/agents/${lead}/tools`);
  const panel = panelOf(page);
  await expect(panel.getByRole('heading', { name: 'Webhooks that wake it' })).toBeVisible();
  await expect(rowOf(page, 'lead-form')).toContainText('form.submitted');
  await panel.getByRole('heading', { name: 'Webhooks that wake it' }).scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: `design/compare/3707/agent-tools-webhooks-${role}-${width}.png` });
  await context.close();
 }
});
