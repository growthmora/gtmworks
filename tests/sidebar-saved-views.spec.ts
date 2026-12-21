import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import type { Locator } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { openNavigation, signIn } from './sign-in';

// #3911: a person saves two views of the Conversations panel under names, switches between them, reloads, and sees
// both kept in their sidebar view on the server.
const company = '10000000-0000-0000-0000-000000000001';
const owner = '20000000-0000-0000-0000-000000000001';
const profile = `co-${company.replaceAll('-', '')}`;
const sidebar = (page: Page) => page.locator('.sidebar');
const menuOf = (page: Page) => page.getByRole('menu', { name: 'View options for Conversations' });
const rowsShown = (page: Page) => sidebar(page).locator('#sb-conversations .thread-row .thread-item__txt > .od-truncate:not(.thread-item__line)').allInnerTexts();
const storedView = async () => (await laneRowsAsync<{ view: { saved?: { name: string }[], conversations?: { sort?: string, group?: string, unread?: boolean } } }>(`select view from public.sidebar_views where person_id='${owner}' and company_id='${company}'`))[0]?.view;

async function openMenu(page: Page) {
 await sidebar(page).getByRole('button', { name: 'View options for Conversations' }).click();
 const menu = menuOf(page);
 await expect(menu).toBeVisible();
 return menu;
}
async function saveView(page: Page, menu: Locator, name: string) {
 await menu.getByRole('menuitem', { name: 'Save view…' }).click();
 const dialog = page.getByRole('dialog', { name: 'Save view' });
 await expect(dialog).toBeVisible();
 await dialog.getByRole('textbox', { name: 'View name' }).fill(name);
 await dialog.getByRole('button', { name: 'Save view', exact: true }).click();
 await expect(dialog).toHaveCount(0);
}

test.use({ actionTimeout: 15000 });

test('a person saves two views, switches between them, reloads and sees them kept', async ({ page }, testInfo) => {
 test.setTimeout(180000);
 freshSeed(testInfo);
 const fake = await laneHermes();
 try {
  const lead = randomUUID();
  const now = Math.floor(Date.now() / 1000) - 3600;
  await laneRunAsync(`do $$ begin
   delete from public.sidebar_views where person_id='${owner}' and company_id='${company}';
   delete from public.conversations where company_id='${company}';
   insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  end $$;`);
  await laneRunAsync(`update public.people set language='en' where id='${owner}'`);
  fake.settings.profiles.set(profile, { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: {}, credentials: {} });
  fake.settings.chat.projects.clear();
  const chats = [['Alpha plan', 3, true], ['Bravo draft', 2, false], ['Charlie notes', 1, true]] as const;
  for (const [title, hoursAgo, read] of chats) {
   const id = randomUUID(); const session = `session-${id}`; const at = now - (hoursAgo - 1) * 3600;
   fake.settings.sessions.set(session, { profile, messages: [{ role: 'user', content: title, timestamp: at }, { role: 'assistant', content: 'Done.', timestamp: at + 1 }] });
   fake.settings.sessionTitles.set(`${profile}:${session}`, title);
   await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,created_at,last_message_at,read_at)
    values ('${id}','${company}','${owner}','${lead}','Lead','${session}',now()-interval '${hoursAgo} hours',now()-interval '${hoursAgo} hours',${read ? 'now()' : 'null'})`);
  }

  await signIn(page, 'omar@example.com', '/c/rs-learning/home');
  await openNavigation(page);
  await expect(sidebar(page).getByRole('link', { name: 'Charlie notes' })).toBeVisible({ timeout: 20000 });
  await expect.poll(() => rowsShown(page)).toEqual(['Charlie notes', 'Bravo draft', 'Alpha plan']);

  // Save one view: Name, None, Unread only.
  let menu = await openMenu(page);
  await expect(menu.getByRole('menuitem', { name: 'Save view…' })).toBeVisible();
  await menu.getByRole('menuitemradio', { name: 'Name' }).click();
  await menu.getByRole('group', { name: 'Group' }).getByRole('menuitemradio', { name: 'None' }).click();
  await menu.getByRole('menuitemcheckbox', { name: 'Unread only' }).click();
  await saveView(page, menu, 'Waiting');
  await expect.poll(() => rowsShown(page)).toEqual(['Bravo draft']);
  await expect(sidebar(page).locator('#sb-recent .sb-filterline')).toContainText('Filtered · 2 hidden');

  // Save a second: the default sort and day groups with no filter.
  menu = await openMenu(page);
  await menu.getByRole('menuitemcheckbox', { name: 'Unread only' }).click();
  await menu.getByRole('menuitemradio', { name: 'By day' }).click();
  await menu.getByRole('menuitemradio', { name: 'Last activity' }).click();
  await saveView(page, menu, 'Recent');
  await expect.poll(() => rowsShown(page)).toEqual(['Charlie notes', 'Bravo draft', 'Alpha plan']);
  await expect(sidebar(page).locator('#sb-recent .sb-filterline')).toHaveCount(0);
  await expect.poll(async () => (await storedView())?.saved?.map(view => view.name)).toEqual(['Waiting', 'Recent']);

  // The menu lists both at the top; choosing Waiting applies its choices and closes the menu.
  menu = await openMenu(page);
  await expect(menu.getByRole('menuitem', { name: 'Waiting', exact: true })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Recent', exact: true })).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Waiting', exact: true }).click();
  await expect.poll(() => rowsShown(page)).toEqual(['Bravo draft']);
  await expect(sidebar(page).locator('#sb-recent .sb-filterline')).toContainText('Filtered · 2 hidden');
  await expect.poll(async () => (await storedView())?.conversations).toMatchObject({ sort: 'name', group: 'none', unread: true });

  // Choosing Recent switches back to all three.
  menu = await openMenu(page);
  await expect(menu.getByRole('menuitemradio', { name: 'Name' })).toHaveAttribute('aria-checked', 'true');
  await expect(menu.getByRole('group', { name: 'Group' }).getByRole('menuitemradio', { name: 'None' })).toHaveAttribute('aria-checked', 'true');
  await expect(menu.getByRole('menuitemcheckbox', { name: 'Unread only' })).toHaveAttribute('aria-checked', 'true');
  await menu.getByRole('menuitem', { name: 'Recent', exact: true }).click();
  await expect.poll(() => rowsShown(page)).toEqual(['Charlie notes', 'Bravo draft', 'Alpha plan']);
  await expect(sidebar(page).locator('#sb-recent .sb-filterline')).toHaveCount(0);
  await expect.poll(async () => (await storedView())?.conversations).toMatchObject({ sort: 'activity', group: 'day', unread: false });

  // Reload: both views are still listed, and applying Waiting again brings back its arrangement.
  await page.reload(); await openNavigation(page);
  await expect(sidebar(page).getByRole('link', { name: 'Charlie notes' })).toBeVisible({ timeout: 20000 });
  menu = await openMenu(page);
  await expect(menu.getByRole('menuitem', { name: 'Waiting', exact: true })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Recent', exact: true })).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Waiting', exact: true }).click();
  await expect.poll(() => rowsShown(page)).toEqual(['Bravo draft']);
  await expect(sidebar(page).locator('#sb-recent .sb-filterline')).toContainText('Filtered · 2 hidden');
  menu = await openMenu(page);
  await expect(menu.getByRole('menuitemradio', { name: 'Name' })).toHaveAttribute('aria-checked', 'true');
  await expect(menu.getByRole('group', { name: 'Group' }).getByRole('menuitemradio', { name: 'None' })).toHaveAttribute('aria-checked', 'true');
  await expect(menu.getByRole('menuitemcheckbox', { name: 'Unread only' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
 } finally { await fake.close(); }
});
