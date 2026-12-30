import { createHash, randomUUID } from 'node:crypto';
import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #5560: the chats that ended on a question nobody answered, one closed line under what waits in their person's Inbox, read from the
// Engine as it opens. How the line and its rows draw, at 390 px too, is components/chats-left.test.tsx's; what a last sentence is, and
// that a sub-agent's session is never read as the chat's, plugin-session-reads.test.mjs's.
const company = '10000000-0000-0000-0000-000000000001'; const omar = '20000000-0000-0000-0000-000000000001';
const profile = `co-${company.replaceAll('-', '')}`; const lead = randomUUID(); const inbox = '/c/rs-learning/approvals'; const day = 86_400;
let fake: Awaited<ReturnType<typeof fakeHermes>>;
test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({}, testInfo) => {
 freshSeed(testInfo); fake = await laneHermes(); fake.settings.profiles.set(profile, { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: {}, credentials: {} });
 await laneRunAsync(`do $$ begin
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true) on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Mona',true,'${profile}'); end $$;`);
});
test.afterEach(() => { fake.settings.pluginWordsFail = false; });
test.afterAll(async () => { await fake?.close(); });

let row = 5000;
/** A session whose Agent's last reply was written `days` ago. */
const session = (reply: string, days: number, more: object = {}) => {
 const id = `gtmworks-${randomUUID()}`; const at = Date.now() / 1000 - days * day;
 fake.settings.sessions.set(id, { profile, started_at: at, messages: [{ id: ++row, message_uid: randomUUID(), role: 'user', content: 'Plan it', timestamp: at - 5 }, { id: ++row, message_uid: randomUUID(), role: 'assistant', content: reply, finish_reason: 'stop', timestamp: at }], ...more }); return id;
};
async function chat(reply: string, days = 3, person = omar) {
 const conversation = randomUUID(); const id = session(reply, days);
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,created_at,last_message_at) values ('${conversation}','${company}','${person}','${lead}','Mona','${id}',now()-interval '40 days',now()-interval '${days} days')`);
 return { conversation, session: id, path: `/c/rs-learning/conversations/${conversation}` };
}
const line = (page: Page) => page.locator('.chats-left button.chats-left__line'); const rows = (page: Page) => page.locator('.chats-left__row');
const says = (page: Page) => page.locator('.chats-left__words').allTextContents();
const open = async (page: Page, count: number) => { await expect(line(page)).toContainText(`${count} chat${count === 1 ? '' : 's'} ended on a question nobody answered`, { timeout: 20000 }); await line(page).click(); await expect(rows(page)).toHaveCount(count); };

test('the chats whose last reply asked something a day to thirty days ago are listed for their person alone, and nothing else is; the count of what waits is as it was', async ({ page, browser }, testInfo) => {
 test.setTimeout(120000); await page.setViewportSize({ width: 1440, height: 900 });
 const english = await chat('Both are ready.\n\nWhich of the three headlines do you prefer?', 2); await chat('البوست جاهز. ننزله الأحد ولا الاتنين؟', 3); await chat('Shall I send this one?\n\nMEDIA:/work/report.pdf', 4);
 await chat('It is done.', 3); await chat('Asked today?', 0.5); await chat('Asked last season?', 31); await chat('A question of another Member\'s?', 3, '20000000-0000-0000-0000-000000000002');
 const kept = await chat('Which split, then?', 3); await laneRunAsync(`insert into public.agent_questions(company_id,person_id,agent_id,conversation_id,key,question,answers,pick,reason) values ('${company}','${omar}','${lead}','${kept.conversation}','key-left-1','Which split for July?','{a,b}','a','because it is.')`);
 const archived = await chat('Put away?', 3); fake.settings.archivedSessions.add(`${profile}:${archived.session}`);
 // The Agent's other work, in the same store: a Routine's Run, a board Task's, and a sub-agent's under a chat that ended on a statement.
 session('Routine asks?', 3, { source: 'cron' }); session('Task asks?', 3, { source: 'kanban' }); const helped = await chat('All of it is done.', 3); session('Sub-agent asks?', 3, { source: 'subagent', parent_session_id: helped.session });
 await signIn(page, 'omar@example.com', inbox); await expect(page.locator('.qcard')).toHaveCount(1, { timeout: 20000 }); await expect(rows(page)).toHaveCount(0); await expect(page.locator('.inbox-nav .inbox-count.is-wait')).toHaveText('1');
 await open(page, 3); expect(await says(page)).toEqual(['Which of the three headlines do you prefer?', 'ننزله الأحد ولا الاتنين؟', 'Shall I send this one?']); await expect(rows(page).first()).toContainText('Mona');
 await expect(page.locator('.inbox-nav .inbox-count.is-wait')).toHaveText('1'); await page.screenshot({ path: testInfo.outputPath('chats-left-1440.png') }); await testInfo.attach('chats-left-1440', { path: testInfo.outputPath('chats-left-1440.png'), contentType: 'image/png' });
 await page.setViewportSize({ width: 390, height: 844 }); await rows(page).last().scrollIntoViewIfNeeded(); expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
 await page.screenshot({ path: testInfo.outputPath('chats-left-390.png') }); await testInfo.attach('chats-left-390', { path: testInfo.outputPath('chats-left-390.png'), contentType: 'image/png' }); await page.setViewportSize({ width: 1440, height: 900 });
 const context = await browser.newContext(); const other = await context.newPage(); await signIn(other, 'manager@example.com', inbox); await open(other, 1); expect(await says(other)).toEqual(['A question of another Member\'s?']); await context.close();
 // A row opens its chat at that reply.
 const uid = fake.settings.sessions.get(english.session)!.messages.at(-1)!.message_uid; const number = Number.parseInt(createHash('sha1').update(uid).digest('hex').slice(0, 10), 16);
 const link = rows(page).first().getByRole('link'); await expect(link).toHaveAttribute('href', `${english.path}?message=${number}`); await link.click(); await expect(page).toHaveURL(new RegExp(english.path)); await expect(page.locator('.msg[data-author=agent]').last()).toContainText('Which of the three headlines do you prefer?', { timeout: 20000 });
 // The chat found that message: it takes the number off its address, and says of none that it is gone.
 await expect(page).toHaveURL(new RegExp(`${english.path}$`)); await expect(page.locator('.toast')).toHaveCount(0);
});

test('Not needed holds after a reload and in another browser, and a new question in that chat is listed again; a message takes a row away', async ({ page, browser }) => {
 test.setTimeout(120000); await laneRunAsync(`delete from public.conversations where agent_id='${lead}'`); const one = await chat('Do you want me to look at the landing page too?', 5); const two = await chat('Which one first?', 6);
 await signIn(page, 'omar@example.com', inbox); await open(page, 2); await rows(page).first().getByRole('button', { name: /^Not needed/ }).click(); await expect(rows(page)).toHaveCount(1); await page.reload(); await open(page, 1); expect(await says(page)).toEqual(['Which one first?']);
 expect(await laneRowsAsync(`select count(*)::int as n from public.conversations where question_not_needed is not null`)).toEqual([{ n: 1 }]);
 const context = await browser.newContext(); const other = await context.newPage(); await signIn(other, 'omar@example.com', inbox); await open(other, 1); await context.close();
 const say = (id: string, role: string, content: string, days: number) => fake.settings.sessions.get(id)!.messages.push({ id: ++row, message_uid: randomUUID(), role, content, timestamp: Date.now() / 1000 - days * day });
 say(two.session, 'user', 'The second', 2); say(one.session, 'user', 'And the prices?', 3); say(one.session, 'assistant', 'They are old. Shall I write new ones?', 2);
 await page.reload(); await open(page, 1); expect(await says(page)).toEqual(['Shall I write new ones?']);
});

test('when the Engine cannot be read the line says so and gives no number, and Try again reads it', async ({ page }) => {
 test.setTimeout(90000); fake.settings.pluginWordsFail = true; await signIn(page, 'omar@example.com', inbox); const left = page.locator('.chats-left');
 await expect(left).toContainText('The chats that ended on a question couldn’t be read just now.', { timeout: 20000 }); expect(await left.textContent()).not.toMatch(/\d/);
 fake.settings.pluginWordsFail = false; await left.getByRole('button', { name: 'Try again' }).click(); await expect(line(page)).toContainText('1 chat ended', { timeout: 20000 });
});
