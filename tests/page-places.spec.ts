import { randomUUID } from 'node:crypto';
import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { signIn, openMore } from './sign-in';

// #5363: a long page comes back on Back and Forward as far down as it was left, and one opened by a link stands at its top.
const company = '10000000-0000-0000-0000-000000000001', at = '/c/pq-learning', omar = '20000000-0000-0000-0000-000000000001', profile = `co-${company.replaceAll('-', '')}`, lead = 'a5363000-0000-0000-0000-000000000001';
let fake: Awaited<ReturnType<typeof laneHermes>>;
test.beforeAll(async ({}, testInfo) => {
 freshSeed(testInfo); const made = randomUUID().slice(0, 8);
 await laneRunAsync(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','f5363000-0000-0000-0000-000000000001','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true) on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,created_at)
   select ('c5363000-0000-0000-0000-'||lpad(g::text,12,'0'))::uuid,'${company}','${omar}','${lead}','Lead','session-${made}-'||g,now()-make_interval(hours=>g) from generate_series(1,70) g;
 end $$;`);
 fake = await laneHermes();
 fake.settings.profiles.set(profile, { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: {}, credentials: {} });
 for (let g = 1; g <= 70; g++) fake.settings.sessions.set(`session-${made}-${g}`, { profile, messages: [{ role: 'user', content: `Plan number ${g}`, timestamp: Math.floor(Date.now() / 1000) - g * 3600 }] });
});
test.afterAll(async () => { await fake?.close(); });

const down = (page: Page, box: string) => page.locator(box).evaluate(one => Math.round(one.scrollTop));
/** What a reader has at the top of the page: its first words in view, and how much of them is above. Not how far down they are: a part
 * that arrives late above them moves that, and they stay on the same words. */
const reads = (page: Page, box: string) => page.locator(box).evaluate(one => {
 const top = one.getBoundingClientRect().top, first = [...one.querySelectorAll('*')].find(each => !each.childElementCount && each.textContent?.trim() && each.getBoundingClientRect().bottom > top + 1);
 return { words: first?.textContent?.trim(), above: Math.round(top - (first?.getBoundingClientRect().top ?? 0)) };
});
/** Reads on down the page once it is long, and says where. */
const readOn = async (page: Page, box: string) => {
 await expect.poll(() => page.locator(box).evaluate(one => one.scrollHeight - one.clientHeight), { message: `${box} is long`, timeout: 20000 }).toBeGreaterThan(150);
 await page.locator(box).hover(); await page.mouse.wheel(0, 150); await expect.poll(() => down(page, box)).toBeGreaterThanOrEqual(150); const left = await reads(page, box); expect(left.words).toBeTruthy(); return left;
};
/** Leaves by the side panel's own link, as far as the page asked for is drawn. */
const leave = async (page: Page) => { await page.locator('.sidebar, .shell-rail').getByRole('link', { name: 'Numbers' }).first().click(); await expect(page).toHaveURL(/\/numbers/); await expect(page.locator('.dash')).toBeVisible({ timeout: 20000 }); };

test('Settings, an Agent\'s page and All conversations come back where they were left, and a link opens them at their top', async ({ page }) => {
 test.setTimeout(120000); await page.setViewportSize({ width: 1280, height: 480 }); await signIn(page, 'omar@example.com', `${at}/numbers`);
 for (const [path, box] of [['settings?section=about', '.sov-main'], [`agents/${lead}`, '.ag-page']]) {
  await page.goto(`${at}/${path}`); const left = await readOn(page, box);
  await leave(page); await page.goBack(); await expect.poll(() => reads(page, box), `${path} by Back`).toEqual(left); expect(await down(page, box)).toBeGreaterThanOrEqual(150);
 }
 // The list of all conversations, with the rows Show more added.
 await page.goto(`${at}/conversations`); const rows = page.locator('.cv-list .cv-row'); await expect(rows).toHaveCount(50, { timeout: 20000 });
 await page.getByRole('main').getByRole('button', { name: 'Show more' }).click(); await expect(rows).toHaveCount(70);
 await page.locator('.cvp').evaluate(one => { one.scrollTop = one.scrollHeight; }); const end = await down(page, '.cvp'); expect(end).toBeGreaterThan(2000);
 await leave(page); await page.goBack(); await expect(rows).toHaveCount(70); await expect.poll(() => down(page, '.cvp')).toBe(end);
 // An Agent's page opened by a link: at its top, then where it was left by Forward, and at its top again by the link.
 const box = '.ag-page', list = page.getByRole('main').locator(`a[href="${at}/agents/${lead}"]`).first(); await page.goto(`${at}/agents`);
 const open = async () => { await list.click(); await expect(page).toHaveURL(new RegExp(`/agents/${lead}`)); };
 await open(); await expect(page.locator(box)).toBeVisible({ timeout: 20000 }); expect(await down(page, box)).toBe(0); const left = await readOn(page, box);
 await page.goBack(); await expect(list).toBeVisible({ timeout: 20000 }); await page.goForward(); await expect.poll(() => reads(page, box), 'by Forward').toEqual(left);
 await page.goBack(); await expect(list).toBeVisible({ timeout: 20000 }); await open(); await expect(page.locator(box)).toBeVisible({ timeout: 20000 }); expect(await down(page, box)).toBe(0);
});

// #5868: the log's rows are read again on Back, after its filters' frame, and it stands where it was left.
test('the Activity log comes back where it was left, and a link opens it at its top', async ({ page }) => {
 test.setTimeout(60000); await page.setViewportSize({ width: 1280, height: 480 });
 await laneRunAsync(`insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,action,details,source,source_id,created_at)
  select '${company}','${omar}','person','Omar','company','company_changed',jsonb_build_object('field','name','old','Plan','new','Plan '||g),'company_audit',5868000+g,now()-make_interval(mins=>g) from generate_series(1,40) g`);
 await signIn(page, 'omar@example.com', `${at}/log`); await expect(page.locator('.lgp-body .lg-row').nth(39)).toBeAttached({ timeout: 20000 });
 await page.locator('.lgp').hover(); await page.mouse.wheel(0, 900); await expect.poll(() => down(page, '.lgp')).toBe(900);
 await leave(page); await page.goBack(); await expect.poll(() => down(page, '.lgp'), 'by Back').toBe(900);
 await leave(page); await openMore(page); await page.getByRole('menu', { name: 'More sections' }).getByRole('menuitem', { name: 'Activity log' }).click(); await expect(page).toHaveURL(/\/log$/);
 await expect(page.locator('.lgp-body .lg-row').first()).toBeVisible({ timeout: 20000 }); expect(await down(page, '.lgp')).toBe(0);
});

// #5373: what the browser's keys move is the page, though the focus is on nothing after the search box and on the link after a press.
test('a page opened from the search box or by a press on its link is read on by PageDown and begins at Tab', async ({ page }) => {
 test.setTimeout(120000); await page.setViewportSize({ width: 1280, height: 480 }); await signIn(page, 'omar@example.com', `${at}/numbers`); await expect(page.locator('.dash')).toBeVisible({ timeout: 20000 });
 await page.keyboard.press('Control+K'); await page.keyboard.type('All conversations'); await expect(page.locator('.pal [role=option][aria-selected=true]')).toContainText('All conversations'); await page.keyboard.press('Enter');
 await expect(page.locator('.cv-list .cv-row')).toHaveCount(50, { timeout: 20000 }); expect(await down(page, '.cvp')).toBe(0);
 await page.keyboard.press('PageDown'); await expect.poll(() => down(page, '.cvp')).toBeGreaterThan(200);
 await page.locator('.shell-rail').getByRole('link', { name: 'Agents', exact: true }).click(); await expect(page).toHaveURL(/\/agents$/); const list = page.getByRole('main');
 await expect(list.locator(`a[href="${at}/agents/${lead}"]`).first()).toBeVisible({ timeout: 20000 });
 await page.keyboard.press('Tab'); await expect(list.locator(':focus')).toHaveCount(1); await page.keyboard.press('Shift+Tab'); await expect(list.locator(':focus')).toHaveCount(0);
});
