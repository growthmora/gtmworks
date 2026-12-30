import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { createHmac, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { laneHermes } from './lane-hermes';
import { giveWebhook } from './fake-hermes-webhooks.mjs';
import { signIn } from './sign-in';

// An Agent's incoming webhooks (#3707 closing slice, #4203): on its Tools tab an Administrator adds a route and sees its
// secret once with how to sign, copies its public address, turns it off and on, and deletes it; an event signed with that
// secret and sent to that address with no session starts a Run, and the Activity log says so, as it says who added, switched
// and deleted the webhook (#5335). Every Member who sees the
// Agent reads the routes, while only an Administrator changes them and the route refuses the rest.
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

test('an Administrator adds a route whose secret is shown once with how to sign, an event sent to its address starts a Run, it is toggled and deleted, and a bad name never reaches the Engine', async ({ page }) => {
 await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
 await signIn(page, 'omar@example.com', `/c/pq-learning/agents/${lead}/tools`);
 const panel = panelOf(page);
 await expect(panel.getByRole('heading', { name: 'Webhooks that wake it' })).toBeVisible();
 await expect(panel.getByText('None yet. A form, a CRM or n8n can wake this Agent.')).toBeVisible();

 const held = () => fake.settings.webhooks.get(`${profile}-new-lead`);
 await panel.getByRole('button', { name: 'Add a webhook' }).click();
 await panel.getByLabel('Name', { exact: true }).fill('New-Lead');
 await panel.getByLabel('Events it accepts').fill('form.submitted');
 await panel.getByLabel('What to do with the event').fill('A new lead arrived: {name}. Sum it up.');
 await panel.getByRole('button', { name: 'Make the webhook' }).click();
 const made = panel.getByRole('status').filter({ hasText: 'Webhook made' });
 await expect(made).toBeVisible();
 const secret = (await made.locator('code').last().textContent())!.trim();
 expect(secret).toMatch(/^[\w-]{20,}$/);
 const address = (await made.locator('code').first().textContent())!.trim();
 expect(new URL(address).pathname).toBe(`/api/agent-events/${lead}/new-lead`);
 await expect(made).toContainText('Shown once. Put it in the sender’s settings.');
 await expect(made).toContainText('X-Webhook-Signature-V2: the hex HMAC-SHA256 of that time, a dot and the body');
 expect(held()).toMatchObject({ events: ['form.submitted'], prompt: 'A new lead arrived: {name}. Sum it up.', deliver: 'log', enabled: true });
 await made.getByRole('button', { name: 'Done' }).click();
 await expect(made).toHaveCount(0);
 await expect(page.getByText(secret)).toHaveCount(0);

 const row = rowOf(page, 'new-lead');
 await expect(row.locator('.badge')).toHaveCount(0);
 await expect(row).toContainText(address);
 await expect(row).toContainText('form.submitted');
 await expect(row).toContainText('A new lead arrived: {name}. Sum it up.');
 await row.getByRole('button', { name: 'Copy address' }).click();
 await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(address);
 await expect(row.getByText('Copied')).toBeVisible();


 // The event comes from outside, through the front door, with no session.
 const at = String(Math.floor(Date.now() / 1000)), body = JSON.stringify({ type: 'form.submitted', name: 'Mona' });
 const post = (id: string) => {
  return fetch(new URL(new URL(address).pathname, page.url()), { method: 'POST', body, headers: { 'x-webhook-timestamp': at, 'x-request-id': id,
   'x-webhook-signature-v2': createHmac('sha256', secret).update(`${at}.${body}`).digest('hex') } }).then(answer => answer.status);
 };
 expect(await post('lead-1')).toBe(202);
 expect(await post('lead-1'), 'the same event again').toBe(200);
 // What is signed, the time and the body, makes an event the same one; the id beside it does not (ADR 0078, #4864).
 expect(await post('lead-other'), 'the same event under another id').toBe(200);
 expect(fake.settings.events.map(event => event.body)).toEqual([body]);
 // GitHub signs by itself, as the page says: its own signature is taken too.
 expect(await fetch(new URL(new URL(address).pathname, page.url()), { method: 'POST', body: '{"zen":"Keep it"}', headers: { 'x-github-event': 'form.submitted', 'x-github-delivery': 'gh-1',
  'x-hub-signature-256': `sha256=${createHmac('sha256', secret).update('{"zen":"Keep it"}').digest('hex')}` } }).then(answer => answer.status), 'signed by GitHub').toBe(202);

 await row.getByRole('button', { name: 'Turn off' }).click();
 await expect(rowOf(page, 'new-lead').locator('.badge')).toHaveText('Off');
 expect(held()?.enabled).toBe(false);
 expect(await post('lead-2'), 'a webhook switched off').toBe(401);
 await rowOf(page, 'new-lead').getByRole('button', { name: 'Turn on' }).click();
 await expect(rowOf(page, 'new-lead').locator('.badge')).toHaveCount(0);
 expect(held()?.enabled).toBe(true);

 await rowOf(page, 'new-lead').getByRole('button', { name: 'Delete', exact: true }).click();
 const ask = panel.getByRole('group', { name: 'Delete “new-lead”? Calls to its address are refused now.' });
 await expect(ask).toBeVisible();
 await ask.getByRole('button', { name: 'Delete webhook' }).click();
 await expect(rowOf(page, 'new-lead')).toHaveCount(0);
 await expect(panel.getByText('None yet. A form, a CRM or n8n can wake this Agent.')).toBeVisible();
 expect(fake.settings.webhooks.size).toBe(0);

 // A reload keeps the route gone, and the secret is nowhere.
 await page.reload();
 await expect(panel.getByText('None yet. A form, a CRM or n8n can wake this Agent.')).toBeVisible();
 await expect(page.getByText(secret)).toHaveCount(0);
 await panel.getByRole('button', { name: 'Add a webhook' }).click();
 await panel.getByLabel('Name', { exact: true }).fill('Bad Name');
 await panel.getByLabel('What to do with the event').fill('x');
 await panel.getByRole('button', { name: 'Make the webhook' }).click();
 await expect(panel.getByRole('alert')).toHaveText('Use lowercase letters, numbers, dashes or underscores, 64 at most.');
 await panel.getByLabel('Name', { exact: true }).fill('lead-form');
 await panel.getByLabel('What to do with the event').fill('  ');
 await panel.getByRole('button', { name: 'Make the webhook' }).click();
 await expect(panel.getByRole('alert')).toHaveText('Say what to do with the event.');
 expect(fake.settings.webhooks.size).toBe(0);
 await panel.getByRole('button', { name: 'Cancel' }).click();

 // The log says each event started a Run and through which webhook, once, and nothing of what it said.
 await page.goto('/c/pq-learning/log');
 const line = page.getByText(/started a run of .*Lead.* for an outside event, through the webhook/);
 await expect(line).toHaveCount(2);
 // And who added the webhook, turned it off and on and deleted it (#5335); the two that were refused left no line.
 for (const act of ['made for Lead', 'switched off for Lead', 'switched on for Lead', 'deleted from Lead']) await expect(page.getByText(new RegExp(`${act} the webhook`)), act).toHaveCount(1);
 await expect(page.getByText('new-lead')).toHaveCount(6);
 await expect(page.getByText('lead-form')).toHaveCount(0);
 await expect(page.getByText(secret)).toHaveCount(0);
 await expect(page.getByText('Mona')).toHaveCount(0);
});

// Somebody else deletes a webhook while its row is on this page (#5090).
test('a webhook that is already gone is deleted with no error, and turning one off says it was already deleted', async ({ page }) => {
 giveWebhook(fake.settings, profile, 'gone-delete'); giveWebhook(fake.settings, profile, 'gone-toggle');
 await signIn(page, 'omar@example.com', `/c/pq-learning/agents/${lead}/tools`);
 const panel = panelOf(page);
 await rowOf(page, 'gone-delete').getByRole('button', { name: 'Delete', exact: true }).click();
 await expect(rowOf(page, 'gone-toggle')).toBeVisible();
 fake.settings.webhooks.delete(`${profile}-gone-delete`);
 await panel.getByRole('button', { name: 'Delete webhook' }).click();
 await expect(rowOf(page, 'gone-delete')).toHaveCount(0);
 await expect(panel.getByRole('alert')).toHaveCount(0);

 fake.settings.webhooks.delete(`${profile}-gone-toggle`);
 await rowOf(page, 'gone-toggle').getByRole('button', { name: 'Turn off' }).click();
 await expect(panel.getByRole('alert')).toHaveText('This webhook was already deleted.');
 await expect(rowOf(page, 'gone-toggle')).toHaveCount(0);

 // Neither was this person's act, so the log does not say they did it (#5335).
 await page.goto('/c/pq-learning/log');
 await expect(page.getByText(/deleted from Lead the webhook/)).toHaveCount(1);
 await expect(page.getByText(/gone-(delete|toggle)/)).toHaveCount(0);
});

test('a Manager, a Contributor and a Viewer read the Agent\'s webhooks with no way to change them, and the route refuses them', async ({ page }) => {
 giveWebhook(fake.settings, profile, 'lead-form', { events: ['form.submitted'], prompt: 'Read the lead and add it.' });
 for (const [role, email] of [['Manager', 'manager@example.com'], ['Contributor', 'reviewer@example.com'], ['Viewer', 'viewer@example.com']] as const) {
  await page.context().clearCookies();
  await signIn(page, email, `/c/pq-learning/agents/${lead}/tools`);
  const panel = panelOf(page);
  const row = rowOf(page, 'lead-form');
  await expect(row, role).toContainText(`/api/agent-events/${lead}/lead-form`);
  await expect(row, role).toContainText('form.submitted');
  await expect(row.getByRole('button', { name: 'Copy address' }), role).toBeVisible();
  await expect(panel.getByRole('button', { name: /Add a webhook|Turn on|Turn off|Delete/ }), role).toHaveCount(0);
  await expect(panel.getByText('Only an Administrator changes webhooks.'), role).toBeVisible();
  const create = await page.request.post('/api/agent-webhooks', { data: { company, agent: lead, action: 'create', name: 'other', events: [], prompt: 'x' } });
  expect(create.status(), role).toBe(403);
  expect((await create.json()).error, role).toBe('webhooksNotAllowed');
  const remove = await page.request.post('/api/agent-webhooks', { data: { company, agent: lead, action: 'remove', name: 'lead-form' } });
  expect(remove.status(), role).toBe(403);
  expect(fake.settings.webhooks.has(`${profile}-lead-form`), role).toBe(true);
 }
});

// Defined only when asked for (DELIVERY_SHOTS=1), as no test is skipped from inside it.
if (process.env.DELIVERY_SHOTS) test('the delivery screenshots', async ({ browser }) => {
 mkdirSync('design/compare/3707', { recursive: true });
 giveWebhook(fake.settings, profile, 'lead-form', { events: ['form.submitted'], prompt: 'Read the lead and add it to Triage.' });
 for (const [role, email] of [['admin', 'omar@example.com'], ['manager', 'manager@example.com'], ['contributor', 'reviewer@example.com'], ['viewer', 'viewer@example.com']]) for (const width of [1440, 390]) {
  const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, colorScheme: 'dark', hasTouch: width < 768 });
  const page = await context.newPage();
  await signIn(page, email, `/c/pq-learning/agents/${lead}/tools`);
  const panel = panelOf(page);
  await expect(panel.getByRole('heading', { name: 'Webhooks that wake it' })).toBeVisible();
  await expect(rowOf(page, 'lead-form')).toContainText('form.submitted');
  await panel.getByRole('heading', { name: 'Webhooks that wake it' }).scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: `design/compare/3707/agent-tools-webhooks-${role}-${width}.png` });
  await context.close();
 }
});
