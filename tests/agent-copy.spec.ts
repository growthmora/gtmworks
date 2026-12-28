import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// Copying an Agent between Companies (#3998; design-reference-layout: app/agents.js): an Administrator exports an Agent
// from its page after the dialog says what travels and what does not, and imports the file from another Company's
// Agents page as a new Agent that starts with no connected App and no active Routine. Every other Role sees neither
// control and is refused by the route; the dialog and its states hold their width at 1440 and 390.
const rs = '10000000-0000-0000-0000-000000000001';
const other = '10000000-0000-0000-0000-000000000002';
const omar = '20000000-0000-0000-0000-000000000001';
const rsProfile = `co-${rs.replaceAll('-', '')}`;
let fake: Awaited<ReturnType<typeof laneHermes>>;
let writer = '';
let writerProfile = '';

test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({}, testInfo) => {
 freshSeed(testInfo);
 fake = await laneHermes();
 fake.settings.configSchema = { fields: { timezone: { type: 'select', options: ['UTC', 'Africa/Cairo', 'Europe/London'] } }, category_order: ['general'] };
 writer = randomUUID();
 writerProfile = `ag-${writer.replaceAll('-', '')}`;
 fake.settings.profiles.set(rsProfile, { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: {}, credentials: {} });
 fake.settings.profiles.set(writerProfile, {
  soul: 'You write weekly posts.', provider: 'openrouter', model: 'anthropic/claude-opus-4.6', key: fake.settings.key,
  config: { timezone: 'Africa/Cairo', terminal: { backend: 'local' } }, credentials: {}, display_name: 'Writer', description: 'Writes posts.',
 });
 await laneRunAsync(`do $$ begin
  insert into public.agent_profiles(agent_id,company_id) values ('${writer}','${rs}');
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${writer}','${rs}','${randomUUID()}','Writer',false,'${writerProfile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${rs}','${rsProfile}',true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async () => { await fake?.close(); });

const dialog = (page: Page) => page.getByRole('dialog');
const noSideScroll = async (page: Page) => {
 const over = await page.evaluate(() => Math.max(document.documentElement.scrollWidth - window.innerWidth, document.body.scrollWidth - window.innerWidth));
 expect(over).toBeLessThanOrEqual(0);
};

test('an Administrator exports an Agent, after the page says what travels and what does not, and imports it in another Company with the links to connect its Apps and Routines', async ({ page }) => {
 test.setTimeout(120000);
 await page.setViewportSize({ width: 1440, height: 900 });
 await signIn(page, 'omar@example.com', `/c/rs-learning/agents/${writer}`);
 const exportButton = page.getByRole('button', { name: 'Export Writer' });
 await expect(exportButton).toBeVisible();
 await exportButton.click();
 await expect(dialog(page)).toBeVisible();
 await expect(dialog(page).getByText('Travels: instructions, own Skills and settings.')).toBeVisible();
 await expect(dialog(page).getByText('Not included: keys, sign-ins, conversations, memory, files, Company knowledge, people, Apps and Routines.')).toBeVisible();
 await noSideScroll(page);
 // The export dialog holds at 390 too.
 await page.setViewportSize({ width: 390, height: 844 });
 await noSideScroll(page);
 await dialog(page).getByRole('button', { name: 'Cancel' }).click();
 await expect(dialog(page)).toHaveCount(0);
 await page.setViewportSize({ width: 1440, height: 900 });
 await exportButton.click();
 const downloading = page.waitForEvent('download');
 await dialog(page).getByRole('button', { name: 'Download file' }).click();
 const download = await downloading;
 expect(download.suggestedFilename()).toBe('Writer.tar.gz');
 const archive = await download.path();
 expect(archive).toBeTruthy();
 await expect(dialog(page)).toHaveCount(0);
 const exported = await laneRowsAsync(`select action,actor_id,details from public.company_log where company_id='${rs}' and action='agent_exported' order by id desc limit 1`);
 expect(exported).toHaveLength(1);
 expect(exported[0]).toMatchObject({ action: 'agent_exported', actor_id: omar, details: { agent_name: 'Writer' } });
 // The second Company's Agents page offers Import to an Administrator; the dialog holds at 390 and 1440.
 await page.goto('/c/rs-consultations/agents');
 const importButton = page.getByRole('button', { name: 'Import an Agent' });
 await expect(importButton).toBeVisible();
 await importButton.click();
 await expect(dialog(page)).toBeVisible();
 // This account is in several Companies, so the box says which the Agent goes to (#5463).
 await expect(dialog(page).getByRole('heading')).toHaveText('Import an Agent into R&S Consultations');
 await expect(dialog(page).getByText(/The Agent starts with no Apps and no Routines\./)).toBeVisible();
 await noSideScroll(page);
 await page.setViewportSize({ width: 390, height: 844 });
 await noSideScroll(page);
 await page.setViewportSize({ width: 1440, height: 900 });
 await dialog(page).getByLabel('Agent file').setInputFiles(String(archive));
 await dialog(page).getByRole('button', { name: 'Import', exact: true }).click();
 await expect(dialog(page).getByText('Imported Writer.')).toBeVisible();
 await expect(dialog(page).getByText(/Writer starts with no Apps and no Routines\./)).toBeVisible();
 const tools = dialog(page).getByRole('link', { name: 'Connect its Apps' });
 const routines = dialog(page).getByRole('link', { name: 'Add its Routines' });
 await expect(tools).toBeVisible();
 await expect(routines).toBeVisible();
 await expect.poll(() => tools.getAttribute('href')).toMatch(new RegExp(`^/c/rs-consultations/agents/[0-9a-f-]{36}/tools$`));
 await expect.poll(() => routines.getAttribute('href')).toMatch(new RegExp(`^/c/rs-consultations/agents/[0-9a-f-]{36}/routines$`));
 const imported = await laneRowsAsync(`select id,name,profile from public.hermes_agents where company_id='${other}' and name='Writer'`);
 expect(imported).toHaveLength(1);
 const profile = imported[0].profile as string;
 expect(profile).toBe(`ag-${String(imported[0].id).replaceAll('-', '')}`);
 const held = fake.settings.profiles.get(profile);
 expect(held?.soul).toBe('You write weekly posts.');
 expect(held?.config.timezone).toBe('Africa/Cairo');
 expect(held?.config.terminal?.backend).toBeUndefined();
 const logged = await laneRowsAsync(`select action,actor_id,details from public.company_log where company_id='${other}' and action='agent_imported' order by id desc limit 1`);
 expect(logged).toHaveLength(1);
 expect(logged[0]).toMatchObject({ action: 'agent_imported', actor_id: omar, details: { agent_name: 'Writer' } });
});

test('a Manager, a Contributor and a Viewer see neither control and are refused by the route', async ({ page }) => {
 for (const [role, email] of [['Manager', 'manager@example.com'], ['Contributor', 'reviewer@example.com'], ['Viewer', 'viewer@example.com']] as const) {
  await page.context().clearCookies();
  await signIn(page, email, `/c/rs-learning/agents/${writer}`);
  await expect(page.getByRole('button', { name: 'Export Writer' }), role).toHaveCount(0);
  await page.goto('/c/rs-learning/agents');
  await expect(page.getByRole('button', { name: 'Import an Agent' }), role).toHaveCount(0);
  const exported = await page.request.post('/api/agent-export', { data: { company: rs, agent: writer }, headers: { 'Content-Type': 'application/json' } });
  expect(exported.status(), role).toBe(403);
  expect((await exported.json()).error, role).toBe('agentExportNotAllowed');
  const refused = await page.request.post('/api/agent-import', { multipart: { company: rs } });
  expect(refused.status(), role).toBe(403);
 }
});
