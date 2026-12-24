import { openedMember } from './opened-row';
import { test, expect, freshSeed } from './fresh-seed';
import { asAdmin } from './slow-reads';
import { signIn } from './sign-in';

// Spec #760: a read that fails says so and is tried again; what was on the page stays, and a Company that cannot be read
// is never "not found". The failure is made at the database, as a person meets it: every signed-in read of one table
// errors (a restrictive policy that divides by zero on each row it checks).
const failing = (table: string) => ({
 on: () => asAdmin(`drop policy if exists test_failed_read on public.${table}; create policy test_failed_read on public.${table} as restrictive for select to authenticated using ((1/(select 0))=1);`),
 off: () => asAdmin(`drop policy if exists test_failed_read on public.${table};`),
});

const given = 'e0300000-0000-0000-0000-000000000001';
test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({}, testInfo) => { freshSeed(testInfo); });
test.afterEach(async () => {
 for (const table of ['companies', 'members', 'member_agent_access', 'member_notes']) await failing(table).off();
});

// #776: the sidebar's poll answers only for the reader it was drawn for. After another tab signed in as someone else, the
// poll this tab sends names its own reader, gets nothing, and the sidebar keeps what it shows.
test('a sidebar poll for another reader than the one signed in gets nothing', async ({ page }) => {
 await signIn(page, 'reviewer@example.com', '/c/rs-learning/home');
 const company = '10000000-0000-0000-0000-000000000001';
 const reviewer = '20000000-0000-0000-0000-000000000003', owner = '20000000-0000-0000-0000-000000000001';
 const mine = await page.request.get(`/api/sidebar?company=${company}&person=${reviewer}`);
 expect(mine.status()).toBe(200);
 const answer = await mine.json();
 expect(typeof answer.agents).toBe('object');
 expect(answer.channels, 'the poll carries no channels since #922').toBeUndefined();
 const theirs = await page.request.get(`/api/sidebar?company=${company}&person=${owner}`);
 expect(theirs.status()).toBe(409);
 expect(await theirs.json()).toEqual({ error: 'readerChanged' });
});

// #777
test('a Company that cannot be read shows could not be read on every page, never not found', async ({ page, clientErrors }) => {
 clientErrors.expect({ source: 'error-page' }); // every page the broken read sends to the error page
 await signIn(page, 'omar@example.com', '/c/rs-learning/home');
 const companies = failing('companies'); await companies.on();
 for (const path of ['/c/rs-learning/work/kanban', '/c/rs-learning/conversations', '/c/rs-learning/work/new', '/c/rs-learning/numbers', '/c/rs-learning/log']) {
  const opened = await page.goto(path);
  expect(opened?.status(), path).toBe(500);
  await expect(page.getByRole('heading', { name: 'Could not load this page' }), path).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Page not found' }), path).toHaveCount(0);
 }
 await companies.off();
 await page.getByRole('button', { name: 'Try again' }).click();
 await expect(page.getByRole('heading', { name: 'Could not load this page' })).toHaveCount(0);
 await expect(page).toHaveURL(/\/c\/rs-learning\/log$/);
});

test('an Owner whose membership cannot be read is not shown the page without their controls', async ({ page, clientErrors }) => {
 clientErrors.expect({ source: 'error-page' }); // the page the broken membership read sends to the error page
 // Settings › Members, where an Administrator changes a Member's Role (#1351).
 await signIn(page, 'omar@example.com', '/c/rs-learning/settings?section=members');
 await openedMember(page.getByRole('main', { name: 'Settings' }), 'مشاهد');
 await expect(page.getByRole('button', { name: 'Save · مشاهد' })).toBeVisible();
 const members = failing('members'); await members.on();
 const opened = await page.goto('/c/rs-learning/settings?section=members');
 expect(opened?.status()).toBe(500);
 await expect(page.getByRole('heading', { name: 'Could not load this page' })).toBeVisible();
 await expect(page.getByRole('combobox', { name: 'Member role · مشاهد' })).toHaveCount(0);
 await members.off();
 await page.getByRole('button', { name: 'Try again' }).click();
 await openedMember(page.getByRole('main', { name: 'Settings' }), 'مشاهد');
 await expect(page.getByRole('button', { name: 'Save · مشاهد' })).toBeVisible();
});

test('Members whose Agents cannot be read are never listed as seeing none', async ({ page, clientErrors }) => {
 clientErrors.expect({ source: 'error-page' }); // the page the broken read sends to the error page
 await signIn(page, 'omar@example.com', '/c/rs-learning/home');
 // A second Agent the Viewer was given, so there is a row whose read can fail.
 await asAdmin(`insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${given}','10000000-0000-0000-0000-000000000001','${given}','Given',false,'given-30');
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000004','${given}');`);
 const access = failing('member_agent_access'); await access.on();
 await page.goto('/c/rs-learning/settings?section=members');
 await expect(page.getByRole('heading', { name: 'Could not load this page' })).toBeVisible();
 await access.off();
 await page.getByRole('button', { name: 'Try again' }).click();
 await openedMember(page.getByRole('main', { name: 'Settings' }), 'مشاهد');
 await expect(page.getByRole('switch', { name: 'مشاهد · Given' })).toHaveAttribute('aria-checked', 'true');
});

test('a note for the Agents that could not be read is not drawn as an empty box, whose save would replace it', async ({ page }) => {
 await signIn(page, 'omar@example.com', '/c/rs-learning/settings?section=account');
 const box = page.getByRole('textbox', { name: 'Your note for the agents' });
 await box.fill('Answer in short points.');
 await page.getByRole('button', { name: 'Save note' }).click();
 await expect(page.getByText('Note saved.')).toBeVisible();
 const notes = failing('member_notes'); await notes.on();
 await page.reload();
 const unread = page.getByRole('alert').filter({ hasText: 'Your note could not be read.' });
 await expect(unread).toBeVisible();
 await expect(box).toHaveCount(0);
 await notes.off();
 await unread.getByRole('button', { name: 'Try again' }).click();
 await expect(box).toHaveValue('Answer in short points.');
});

test('a person who is not a Member of a Company still gets not found, with nothing that tells them it exists', async ({ page }) => {
 await signIn(page, 'multi@example.com', '/c/rs-learning/home');
 const outside = await page.goto('/c/rs-consultations/home');
 expect(outside?.status()).toBe(404);
 await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
 expect((await page.request.get('/c/rs-consultations/files/1')).status()).toBe(404);
});

// A Company's first pages took a read that failed for an empty answer: no Company, no Agent, nothing in the log yet, which
// sends a person to ask for what they already have.
test('the first pages of a Company never take a failed read for an empty Company', async ({ page, clientErrors }) => {
 clientErrors.expect({ source: 'error-page' }); // every page the broken read sends to the error page
 await signIn(page, 'omar@example.com', '/c/rs-learning/log');
 await expect(page.locator('.lg-row').first()).toBeVisible();
 // The policy that fails a read runs on each row, so the Company has an Agent to fail on.
 await asAdmin(`insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('e0310000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','e0310000-0000-0000-0000-000000000011','Unread',false,'unread-31');`);
 const unread = page.getByRole('heading', { name: 'Could not load this page' });
 try {
  for (const [table, paths] of [['companies', ['/']], ['hermes_agents', ['/c/rs-learning/chats', '/c/rs-learning/chat', '/c/rs-learning/agents']], ['company_log', ['/c/rs-learning/log']]] as const) {
   await failing(table).on();
   for (const path of paths) {
    await page.goto(path);
    await expect(unread, path).toBeVisible();
    for (const empty of ['No company yet', 'Nothing in the log yet.']) await expect(page.getByText(empty), path).toHaveCount(0);
   }
   await failing(table).off();
  }
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('.lg-row').first()).toBeVisible();
 } finally { for (const table of ['companies', 'hermes_agents', 'company_log']) await failing(table).off(); }
});
