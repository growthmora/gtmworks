import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { openNavigation, signIn } from './sign-in';

// #3908: a person's own coloured labels on their Conversations. They make a label from a row's menu, put two
// Conversations under it (one from the row's ⋯ and one from its right-click menu), see the small coloured marks, group
// by label and filter by it, and reload to the same view, marks and server rows.
const company = '10000000-0000-0000-0000-000000000001';
const owner = '20000000-0000-0000-0000-000000000001';
const profile = `co-${company.replaceAll('-', '')}`;
const sidebar = (page: Page) => page.locator('.sidebar');
const rowOf = (page: Page, title: string) => sidebar(page).locator('#sb-recent .thread-row').filter({ hasText: title });
const viewMenuOf = (page: Page) => page.getByRole('menu', { name: 'View options for Conversations' });
const groupsShown = (page: Page) => sidebar(page).locator('#sb-recent .thread-group').evaluateAll(list => list.map(one => one.getAttribute('data-group') ?? ''));
async function openLabels(page: Page, title: string, how: 'menu' | 'right-click' = 'menu') {
 const row = rowOf(page, title);
 if (how === 'menu') {
  await row.hover();
  await row.getByRole('button', { name: `More: ${title}` }).click();
 } else await row.click({ button: 'right' });
 const menu = page.getByRole('menu', { name: `More: ${title}` });
 await expect(menu).toBeVisible();
 await menu.getByRole('menuitem', { name: 'Labels…' }).click();
 const dialog = page.getByRole('dialog', { name: 'Labels' });
 await expect(dialog).toBeVisible();
 return dialog;
}

test('a person makes a label, labels two Conversations, groups and filters by it, and reloads to the same', async ({ page }, testInfo) => {
 test.setTimeout(180000);
 freshSeed(testInfo);
 const fake = await laneHermes();
 try {
  const lead = randomUUID();
  const now = Math.floor(Date.now() / 1000) - 3600;
  await laneRunAsync(`do $$ begin
   delete from public.conversation_labels where company_id='${company}';
   delete from public.conversations where company_id='${company}';
   insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  end $$;`);
  await laneRunAsync(`update public.people set language='en' where id='${owner}'`);
  fake.settings.profiles.set(profile, { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: {}, credentials: {} });
  fake.settings.chat.projects.clear();
  const titles = ['Launch plan', 'Budget notes', 'Quiet notes'];
  for (const [index, title] of titles.entries()) {
   const id = randomUUID(); const session = `session-${id}`; const at = now - index * 60;
   fake.settings.sessions.set(session, { profile, messages: [{ role: 'user', content: title, timestamp: at }, { role: 'assistant', content: 'Done.', timestamp: at + 1 }] });
   fake.settings.sessionTitles.set(`${profile}:${session}`, title);
   await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,created_at,last_message_at,read_at)
    values ('${id}','${company}','${owner}','${lead}','Lead','${session}',now()-interval '${index + 1} hours',now()-interval '${index + 1} hours',now())`);
  }

  await signIn(page, 'omar@example.com', '/c/rs-learning/home');
  await openNavigation(page);
  await expect(rowOf(page, 'Launch plan')).toBeVisible({ timeout: 20000 });
  const labelName = 'Client work';

  // Make a label from the first row's ⋯ menu and put that Conversation under it.
  const dialog = await openLabels(page, 'Launch plan');
  await dialog.getByRole('textbox', { name: 'New label' }).fill(labelName);
  await dialog.getByRole('radio', { name: 'Jade' }).click();
  await expect(dialog.getByRole('radio', { name: 'Jade' })).toHaveAttribute('aria-checked', 'true');
  await dialog.getByRole('button', { name: 'Make label' }).click();
  const client = dialog.getByRole('checkbox', { name: labelName });
  await expect(client).toBeVisible();
  await client.click();
  await expect(client).toBeChecked();
  // A name as long as a label may have leaves Rename and Delete of every label in reach.
  const long = 'x'.repeat(60);
  await dialog.getByRole('textbox', { name: 'New label' }).fill(long);
  await dialog.getByRole('button', { name: 'Make label' }).click();
  await expect(dialog.getByRole('checkbox', { name: long })).toBeVisible();
  for (const one of [labelName, long]) for (const act of ['Rename', 'Delete']) await expect(dialog.getByRole('button', { name: `${act} ${one}` })).toBeInViewport({ ratio: 1 });
  await dialog.getByRole('button', { name: `Delete ${long}` }).click();
  await dialog.getByRole('button', { name: 'Delete label' }).click();
  await expect(dialog.getByRole('checkbox', { name: long })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(rowOf(page, 'Launch plan').locator('.thread-label-mark')).toHaveAttribute('aria-label', labelName);

  // Put the second Conversation under the label from its right-click menu.
  const rightDialog = await openLabels(page, 'Budget notes', 'right-click');
  const budget = rightDialog.getByRole('checkbox', { name: labelName });
  await budget.click();
  await expect(budget).toBeChecked();
  await rightDialog.getByRole('button', { name: 'Done' }).click();
  await expect(rightDialog).toHaveCount(0);
  await expect(rowOf(page, 'Budget notes').locator('.thread-label-mark')).toHaveAttribute('aria-label', labelName);
  await expect(rowOf(page, 'Quiet notes').locator('.thread-label-mark')).toHaveCount(0);

  // Group by label: both labelled Conversations are under the label and the third is under No label.
  await sidebar(page).getByRole('button', { name: 'View options for Conversations' }).click();
  const menu = viewMenuOf(page);
  await menu.getByRole('menuitemradio', { name: 'By label' }).click();
  await expect(menu.getByRole('menuitemradio', { name: 'By label' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await laneRowsAsync<{ id: string }>(`select id from public.conversation_labels where company_id='${company}' and person_id='${owner}'`))[0]?.id).toBeTruthy();
  const labelId = (await laneRowsAsync<{ id: string }>(`select id from public.conversation_labels where company_id='${company}' and person_id='${owner}'`))[0].id;
  await expect.poll(() => groupsShown(page)).toEqual([`label:${labelId}`, 'label:']);
  await expect(sidebar(page).locator('#sb-recent .thread-group .sb-label')).toHaveText([labelName, 'No label']);
  const labelGroup = sidebar(page).locator('#sb-recent .thread-group').filter({ hasText: labelName });
  await expect(labelGroup.locator('.thread-row .od-truncate')).toHaveText(['Launch plan', 'Budget notes']);
  await expect(sidebar(page).locator('#sb-recent .thread-group[data-group="label:"] .thread-row .od-truncate')).toHaveText(['Quiet notes']);

  // Filter by labels: only the labelled ones stay, and the head says what it hid.
  await sidebar(page).getByRole('button', { name: 'View options for Conversations' }).click();
  const filterMenu = viewMenuOf(page);
  await filterMenu.getByRole('menuitemcheckbox', { name: labelName }).click();
  await expect(filterMenu.getByRole('menuitemcheckbox', { name: labelName })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect.poll(() => groupsShown(page)).toEqual([`label:${labelId}`]);
  await expect(labelGroup.locator('.thread-row .od-truncate')).toHaveText(['Launch plan', 'Budget notes']);
  await expect(sidebar(page).locator('#sb-recent .thread-group[data-group="label:"]')).toHaveCount(0);
  await expect(sidebar(page).locator('#sb-recent .sb-filterline')).toContainText('Filtered · 1 hidden');

  // The server keeps the labels, both marks and the view, all the person's own.
  await expect.poll(async () => (await laneRowsAsync<{ n: number }>(`select count(*)::int as n from public.conversation_label_marks where company_id='${company}' and label_id='${labelId}'`))[0]?.n).toBe(2);
  await expect.poll(async () => (await laneRowsAsync<{ view: { conversations?: { group?: string; labels?: string[] } } }>(`select view from public.sidebar_views where person_id='${owner}' and company_id='${company}'`))[0]?.view?.conversations).toMatchObject({ group: 'label', labels: [labelId] });

  // Reload: the same labels, marks, groups, filter and view choices are drawn.
  await page.reload(); await openNavigation(page);
  await expect(rowOf(page, 'Launch plan')).toBeVisible({ timeout: 20000 });
  await expect(rowOf(page, 'Launch plan').locator('.thread-label-mark')).toHaveAttribute('aria-label', labelName);
  await expect(rowOf(page, 'Budget notes').locator('.thread-label-mark')).toHaveAttribute('aria-label', labelName);
  await expect(rowOf(page, 'Quiet notes')).toHaveCount(0);
  await expect.poll(() => groupsShown(page)).toEqual([`label:${labelId}`]);
  await expect(sidebar(page).locator('#sb-recent .thread-group').filter({ hasText: labelName }).locator('.thread-row .od-truncate')).toHaveText(['Launch plan', 'Budget notes']);
  await expect(sidebar(page).locator('#sb-recent .sb-filterline')).toContainText('Filtered · 1 hidden');
  await sidebar(page).getByRole('button', { name: 'View options for Conversations' }).click();
  const again = viewMenuOf(page);
  await expect(again.getByRole('menuitemradio', { name: 'By label' })).toHaveAttribute('aria-checked', 'true');
  await expect(again.getByRole('menuitemcheckbox', { name: labelName })).toHaveAttribute('aria-checked', 'true');
 } finally { await fake.close(); }
});
