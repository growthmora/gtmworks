import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { openNavigation, signIn } from './sign-in';
import { moveServerClockOn } from './server-time';
import { readLaneClock } from './lane.mjs';

// #3909: a person snoozes a Conversation until a time. From the row's ⋯ menu they pick Later today, see it leave the
// panel's groups for the Snoozed fold and Unsnooze it; then from the right-click menu they pick a date and time, and the
// test moves the server's clock past it instead of waiting: it comes back at the top marked unread.
const company = '10000000-0000-0000-0000-000000000001';
const owner = '20000000-0000-0000-0000-000000000001';

async function attachNour() {
 const id = randomUUID(); const [profile, connection] = [`ag-${id.replaceAll('-', '')}`, randomUUID()];
 await laneRunAsync(`do $$ begin
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','co-'||replace('${company}','-',''),true)
   on conflict (company_id) do nothing;
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed) values ('${id}','${company}',true);
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${id}','${company}','${connection}','Nour',false,'${profile}');
 end $$;`);
 return { id, profile };
}

test.use({ actionTimeout: 15000, timezoneId: 'UTC' });

test('a person snoozes a Conversation from the row menu, sees it under Snoozed and Unsnoozes it; it returns at the top unread when the clock passes the picked time', async ({ page }, testInfo) => {
 test.setTimeout(180000);
 freshSeed(testInfo);
 const fake = await laneHermes();
 const nour = await attachNour();
 fake.settings.profiles.set(nour.profile, { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: {}, credentials: {} });
 const offset = await readLaneClock();
 const base = new Date(Math.ceil((Date.now() + offset) / 60000) * 60000);
 await page.clock.setFixedTime(base);
 await laneRunAsync(`delete from public.conversations where company_id='${company}'`);
 const seeded: Record<string, { id: string; session: string; title: string }> = {};
 for (const [index, title] of ['Launch plan', 'Budget notes'].entries()) {
  const id = randomUUID(); const session = `gtmworks-${id}`; const at = base.getTime() / 1000 - (index + 1) * 3600;
  fake.settings.sessions.set(session, { profile: nour.profile, messages: [{ role: 'user', content: title, timestamp: at }, { role: 'assistant', content: 'Done.', timestamp: at + 1 }] });
  await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,created_at,last_message_at,read_at)
   values ('${id}','${company}','${owner}','${nour.id}','Nour','${session}',now()-interval '${index + 2} hours',now()-interval '${index + 2} hours',now())`);
  seeded[title] = { id, session, title };
 }
 const sidebar = (p: Page) => p.locator('.sidebar');
 const rowOf = (p: Page, title: string) => sidebar(p).locator('#sb-recent .thread-row').filter({ hasText: title });
 async function openSnooze(p: Page, title: string, how: 'menu' | 'right-click' = 'menu') {
  const row = rowOf(p, title);
  if (how === 'menu') { await row.hover(); await row.getByRole('button', { name: `More: ${title}` }).click(); }
  else await row.click({ button: 'right' });
  const menu = p.getByRole('menu', { name: `More: ${title}` });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Snooze…' })).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Snooze…' }).click();
  const dialog = p.getByRole('dialog', { name: 'Snooze conversation' });
  await expect(dialog).toBeVisible();
  return dialog;
 }
 try {
  await laneRunAsync(`update public.people set language='en' where id='${owner}'`);
  await signIn(page, 'omar@example.com', '/c/rs-learning/home');
  await openNavigation(page);
  await expect(rowOf(page, 'Launch plan')).toBeVisible({ timeout: 20000 });

  // The browser's clock is held at a known minute: Later today is exactly three hours from it, not waited for.
  const dialog = await openSnooze(page, 'Launch plan');
  await expect(dialog.getByRole('button', { name: /Later today/ })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Tomorrow at 9:00' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: /Next week/ })).toBeVisible();
  await dialog.getByRole('button', { name: /Later today/ }).click();
  await expect(dialog).toHaveCount(0);
  const laterToday = new Date(base.getTime() + 3 * 3600 * 1000).toISOString();
  await expect.poll(async () => (await laneRowsAsync<{ until: string | null; at: string | null }>(`select snoozed_until as until, snoozed_at as at from public.conversations where id='${seeded['Launch plan'].id}'`))[0]?.until)
   .toBe(laterToday);

  // It leaves the panel's groups for the Snoozed fold at the end, where Unsnooze is.
  await expect(rowOf(page, 'Launch plan').locator('xpath=ancestor::details[contains(@class,"thread-group--snoozed")]')).toHaveCount(1);
  await expect(sidebar(page).locator('#sb-recent .thread-group--snoozed summary')).toHaveText('Snoozed · 1');
  await expect(sidebar(page).locator('#sb-recent .thread-group:not(.thread-group--snoozed)')).toContainText(['Budget notes']);
  await expect(sidebar(page).locator('#sb-recent .thread-group:not(.thread-group--snoozed)')).not.toContainText(['Launch plan']);
  await sidebar(page).locator('#sb-recent .thread-group--snoozed summary').click();
  const snoozedRow = rowOf(page, 'Launch plan');
  await expect(snoozedRow).toBeVisible();
  await snoozedRow.hover();
  await snoozedRow.getByRole('button', { name: 'Unsnooze', exact: true }).click();
  await expect.poll(async () => (await laneRowsAsync<{ until: string | null; at: string | null }>(`select snoozed_until as until, snoozed_at as at from public.conversations where id='${seeded['Launch plan'].id}'`))[0]?.until).toBeNull();
  await expect(sidebar(page).locator('#sb-recent .thread-group--snoozed')).toHaveCount(0);
  await expect(rowOf(page, 'Launch plan')).toHaveCount(1);

  // The right-click menu offers the same snooze; a picked date and time two minutes ahead is set on the row.
  const picked = new Date(base.getTime() + 2 * 60000);
  const pickedDialog = await openSnooze(page, 'Budget notes', 'right-click');
  await pickedDialog.getByLabel('Date and time').fill(picked.toISOString().slice(0, 16));
  await pickedDialog.getByRole('button', { name: 'Snooze', exact: true }).click();
  await expect(pickedDialog).toHaveCount(0);
  await expect.poll(async () => (await laneRowsAsync<{ until: string | null }>(`select snoozed_until as until from public.conversations where id='${seeded['Budget notes'].id}'`))[0]?.until)
   .toBe(picked.toISOString());
  await expect(sidebar(page).locator('#sb-recent .thread-group--snoozed summary')).toHaveText('Snoozed · 1');
  await expect(rowOf(page, 'Budget notes').locator('xpath=ancestor::details[contains(@class,"thread-group--snoozed")]')).toHaveCount(1);

  // The test moves the server's clock past the picked time and reloads: it comes back at the top, unread.
  await moveServerClockOn(4 * 60000);
  await page.reload();
  await openNavigation(page);
  await expect(sidebar(page).locator('#sb-recent .thread-group--snoozed')).toHaveCount(0, { timeout: 20000 });
  const groups = sidebar(page).locator('#sb-recent .thread-group:not(.thread-group--snoozed)');
  await expect(groups.first().locator('.thread-row').first()).toContainText('Budget notes');
  await expect(groups.first().locator('.thread-row').first().locator('a.thread-item')).toHaveClass(/is-unread/);
 } finally {
  await fake.close();
 }
});
