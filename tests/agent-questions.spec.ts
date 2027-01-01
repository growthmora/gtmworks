import { randomUUID } from 'node:crypto';
import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { queuedRow } from '../lib/queued-rows.mjs';
import { fakeHermes } from './fake-hermes.mjs';
import { questionCall, questionTool } from './fake-questions.mjs';
import { askedBy } from './fake-whiteboards.mjs';
import { laneHermes } from './lane-hermes';
import { webOriginOf } from './lane.mjs';
import { signIn } from './sign-in';

// #5559 (ADR 0103): a question an Agent leaves waits in its person's Inbox until it ends, and an answer there starts the work in the
// chat it came from. The fake Engine runs the tool (fake-questions.mjs) against gtmworks's own route; the tool's own code is
// plugin-questions.test.mjs's, the database's rules supabase/tests/agent_questions.sql's, and how the cards draw, at 390 px too,
// components/question-cards.test.tsx's.
const company = '10000000-0000-0000-0000-000000000001'; const omar = '20000000-0000-0000-0000-000000000001';
const profile = `co-${company.replaceAll('-', '')}`; const lead = randomUUID(); const inbox = '/c/pq-learning/approvals';
let fake: Awaited<ReturnType<typeof fakeHermes>>;
const setProfile = () => fake.settings.profiles.set(profile, { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: {}, credentials: {} });
test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({}, testInfo) => {
 freshSeed(testInfo); fake = await laneHermes(); setProfile();
 await laneRunAsync(`do $$ begin
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true) on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Mona',true,'${profile}'); end $$;`);
});
type Live = { live: string, stored: string, running: boolean };
const live = (session: string) => ([...fake.settings.chat.live.values()] as Live[]).find(one => one.stored === session);
test.afterEach(() => { for (const one of [...fake.settings.chat.live.values()] as Live[]) fake.settings.chat.release(one.live); fake.settings.liveSteps = () => []; });
test.afterAll(async () => { await fake?.close(); });

const words = (question: string, more: object = {}) => ({ question, facts: ['Meta brought 60 of the last 100 leads.'], answers: ['60 / 40', '50 / 50'], pick: '60 / 40', reason: 'because Meta still brings more leads.', without_answer: 'waits', ...more });
const send = async (page: Page, text: string) => { const box = page.getByLabel('Message', { exact: true }); await box.fill(text); await box.press('Enter'); };
const card = (page: Page, question: string) => page.locator('.qcard').filter({ has: page.getByRole('heading', { name: question }) });
const inChat = (page: Page, question: string) => page.locator('[data-reply] .qleft').filter({ hasText: question }).last();
/** The person's messages the chat's session holds. */
const sentIn = (session: string) => (fake.settings.sessions.get(session)?.messages ?? []).filter((row: { role?: string }) => row.role === 'user').map((row: { content?: unknown }) => String(row.content));
const count = async (page: Page) => Number(await page.locator('.inbox-nav .inbox-entry').filter({ hasText: 'Waiting on you' }).locator('.inbox-count').textContent({ timeout: 1000 }).catch(() => '0'));
async function chat() {
 const conversation = randomUUID(); const session = `gtmworks-${randomUUID()}`;
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${lead}','Mona','${session}')`);
 fake.settings.sessions.set(session, { profile, messages: [] }); return { conversation, session, path: `/c/pq-learning/conversations/${conversation}` };
}
/** Asks the Agent something, and it leaves its question; what the tool is given comes with the words, for the fake Engine has no model. */
const leave = async (page: Page, asked: object & { question: string }) => { await send(page, `Plan next month's ads\nCALL gtmworks_question ${JSON.stringify(asked)}\nREPLY The plan is ready but for one thing.`); await expect(inChat(page, asked.question)).toContainText('Waiting on you', { timeout: 30000 });
 return Number((await laneRowsAsync(`select id from public.agent_questions where question='${asked.question}'`))[0].id); };

test('a question left in a private chat stands whole in its person\'s Inbox alone; a press there sends one message with it whole and a Turn begins', async ({ page, browser }, testInfo) => {
 test.setTimeout(120000); await page.setViewportSize({ width: 1440, height: 900 }); const { session, path } = await chat(); await signIn(page, 'omar@example.com', path); const question = 'How do you want the 40,000 split?';
 await leave(page, words(question, { without_answer: 'closes', closes_on: new Date(Date.now() + 4 * 86_400_000).toISOString().slice(0, 10) }));
 await page.screenshot({ path: testInfo.outputPath('question-in-chat-1440.png') }); await testInfo.attach('question-in-chat-1440', { path: testInfo.outputPath('question-in-chat-1440.png'), contentType: 'image/png' });
 await inChat(page, question).getByRole('link', { name: 'also in your Inbox' }).click(); await expect(page).toHaveURL(new RegExp(`${inbox}$`));
 const one = card(page, question); await expect(one).toBeVisible(); for (const said of ['Mona asks', 'Meta brought 60 of the last 100 leads.', 'Its pick: 60 / 40, because Meta still brings more leads.']) await expect(one).toContainText(said); await expect(one).toContainText(/Without an answer: It closes on .+ with nothing changed\./);
 await expect.poll(() => count(page), { timeout: 15000 }).toBe(1); await page.screenshot({ path: testInfo.outputPath('inbox-1440.png') }); await testInfo.attach('inbox-1440', { path: testInfo.outputPath('inbox-1440.png'), contentType: 'image/png' });
 const context = await browser.newContext(); const other = await context.newPage(); await signIn(other, 'manager@example.com', inbox); await expect(other.getByText('Nothing waiting on you')).toBeVisible({ timeout: 20000 }); await expect(other.locator('.qcard')).toHaveCount(0); await context.close();
 const before = sentIn(session).length; await one.getByRole('button', { name: '60 / 40' }).click(); await expect(page.locator('.toast')).toContainText('Your answer is in the chat.'); await expect(one).toHaveCount(0); await expect.poll(() => count(page), { timeout: 15000 }).toBe(0);
 await expect.poll(() => sentIn(session).length).toBe(before + 1); const message = sentIn(session).at(-1)!; for (const said of [`> ${question}`, '> Meta brought 60 of the last 100 leads.', '> Answers: 60 / 40 · 50 / 50', '> Its pick: 60 / 40, because Meta still brings more leads.']) expect(message).toContain(said); expect(message.endsWith('\n\n60 / 40')).toBe(true);
 // A Turn answered it, and the chat holds it as the person's own words.
 await page.goto(path); await expect(page.locator('.msg[data-author=person]').last()).toContainText('60 / 40', { timeout: 20000 }); await expect(page.locator('.msg[data-author=agent]')).toHaveCount(2, { timeout: 20000 }); await expect(inChat(page, question)).toContainText('You answered in your Inbox: 60 / 40');
 await page.goto(`${inbox}?view=done`); await expect(page.locator('.inbox-card').filter({ hasText: question })).toContainText('You answered in your Inbox: 60 / 40');
});

test('while a Turn runs in that chat the answer waits in its queue, and two presses from two browsers send one', async ({ page, browser }) => {
 test.setTimeout(120000); const { session, path } = await chat(); await signIn(page, 'omar@example.com', path); const question = 'Pause the ads this week?'; await leave(page, words(question)); await send(page, 'Go on meanwhile\nHOLD\nREPLY Went on.'); await expect.poll(() => live(session)?.running, { timeout: 20000 }).toBe(true);
 const context = await browser.newContext(); const second = await context.newPage(); await Promise.all([page.goto(inbox), signIn(second, 'omar@example.com', inbox)]); await Promise.all([page, second].map(each => expect(card(each, question)).toBeVisible({ timeout: 20000 })));
 await Promise.all([page, second].map(each => card(each, question).getByRole('button', { name: '50 / 50' }).click()));
 for (const each of [page, second]) await expect(card(each, question)).toHaveCount(0, { timeout: 15000 }); await context.close();
 expect(live(session)?.running, 'the Turn that ran goes on').toBe(true); const answers = () => (fake.settings.sessions.get(session)?.messages ?? []).filter((row: { role?: string, content?: unknown }) => row.role === 'user' && String(row.content).endsWith('\n\n50 / 50')).map(queuedRow);
 expect(answers(), 'one answer, which waits').toEqual([true]);
 fake.settings.chat.release(live(session)!.live); await expect.poll(answers, { timeout: 20000, message: 'then it begins a Turn of its own' }).toEqual([false]); await expect.poll(() => live(session)?.running ?? false, { timeout: 20000 }).toBe(false); expect(answers()).toEqual([false]);
});

test('a chat opened again from the Inbox while its answer is still on the way follows the Turn it started, with no Try again, and a press of it from a page that still shows one starts nothing', async ({ page }) => {
 test.setTimeout(120000); const { conversation, session, path } = await chat(); await signIn(page, 'omar@example.com', path); const question = 'Book the hall now?'; await leave(page, words(question));
 // The chat is opened from the sidebar inside the app, so the browser keeps its page as it was before the answer, until the answer is told to the Inbox.
 const chatLink = page.locator(`aside a[href="${path}"], nav a[href="${path}"]`).first(); const toInbox = () => inChat(page, question).getByRole('link', { name: 'also in your Inbox' }).click();
 await toInbox(); await expect(card(page, question)).toBeVisible(); await chatLink.click(); await expect(page).toHaveURL(new RegExp(`${path}$`)); await toInbox(); const one = card(page, question); await expect(one).toBeVisible();
 // From before the answer, no poll of the sidebar's tells the page of the Turn: it asks for itself.
 await page.route('**/api/sidebar*', route => route.abort());
 // A slow Engine: the Turn has begun, and the Inbox is not answered yet when the person opens the chat.
 let answered = () => {}; const told = new Promise<void>(done => { answered = done; }); await page.route('**/api/agent-questions', async route => { if (route.request().method() !== 'POST') return route.continue(); const response = await route.fetch(); await told; await route.fulfill({ response }); });
 await one.getByRole('button', { name: 'Answer in words' }).click(); await page.getByRole('textbox', { name: 'Your answer' }).fill('Yes\nHOLD\nREPLY Booked.'); await one.getByRole('button', { name: 'Send', exact: true }).click(); await expect.poll(() => live(session)?.running).toBe(true);
 // Counted outside the page: the Device app opens the chat as a document of its own.
 let offered = 0; await page.exposeFunction('triedAgain', () => { offered++; }); const watch = () => { new MutationObserver(() => { if (document.querySelector('[data-outcome=no-reply]')) (window as unknown as { triedAgain: () => void }).triedAgain(); }).observe(document, { childList: true, subtree: true }); }; await page.addInitScript(watch); await page.evaluate(watch);
 await chatLink.click(); await expect(page).toHaveURL(new RegExp(`${path}$`)); await expect(page.locator('.msg[data-author=person]').last()).toContainText('HOLD', { timeout: 20000 }); await expect(page.locator('.steps__toggle.is-live, .steps.is-live, .steps .is-live').first()).toBeVisible({ timeout: 20000 });
 expect(offered, 'Try again was never offered').toBe(0);
 answered(); const before = sentIn(session); const read = await page.request.get(`/api/conversations?company=${company}&conversation=${conversation}&intent=read&offset=0&limit=50`); const last = (await read.json()).messages.findLast((each: { author: string }) => each.author === 'person');
 const pressed = await page.request.post('/api/conversations', { headers: { origin: new URL(page.url()).origin }, data: { company, conversation, message: last.body, messageId: last.id, sendKey: randomUUID(), rerun: true } });
 expect(await pressed.json()).toMatchObject({ running: true, run: expect.any(String) }); expect(sentIn(session)).toEqual(before);
 fake.settings.chat.release(live(session)!.live); await expect(page.locator('.msg[data-author=agent]').last()).toContainText('Booked.', { timeout: 20000 }); expect(sentIn(session)).toEqual(before);
});

test('a press on words that have since changed sends nothing, says so and shows the new ones', async ({ page, browser }) => {
 test.setTimeout(120000); const { session, path } = await chat(); await signIn(page, 'omar@example.com', path); const question = 'Which split for next month?'; const id = await leave(page, words(question));
 // This browser's reads are held back, so its card shows the words from before.
 const context = await browser.newContext(); const stale = await context.newPage(); await stale.route('**/api/agent-questions?*', route => route.abort()); await signIn(stale, 'omar@example.com', inbox); await expect(card(stale, question)).toBeVisible({ timeout: 20000 });
 const anew = 'Which split for the next two weeks?'; await send(page, `Two weeks only\nCALL gtmworks_question ${JSON.stringify({ ...words(anew), do: 'change', id, changed: 'It now asks about two weeks, not a month.' })}\nREPLY Asked again.`); await expect(inChat(page, anew)).toBeVisible({ timeout: 30000 });
 const before = sentIn(session).length; await card(stale, question).getByRole('button', { name: '60 / 40' }).click(); await expect(stale.locator('.toast')).toContainText('Not sent: the question changed. Read it as it is now.');
 await expect(card(stale, anew).getByRole('alert')).toContainText('The question changed after you read it, so your answer was not sent. It now asks about two weeks, not a month.'); expect(sentIn(session).length).toBe(before);
 expect(await laneRowsAsync(`select state,version from public.agent_questions where id=${id}`)).toEqual([{ state: 'open', version: 2 }]); await context.close();
});

test('an answer typed in the chat closes it, and Done says so; put off to tomorrow, one leaves the count and comes back with its words', async ({ page }) => {
 test.setTimeout(120000); const { path } = await chat(); await signIn(page, 'omar@example.com', path); const question = 'Print the menus in colour?'; const id = await leave(page, words(question, { answers: ['Yes', 'No'], pick: 'Yes', reason: 'because the photos need it.' }));
 await send(page, `Yes, in colour\nCALL gtmworks_question ${JSON.stringify({ do: 'answered', id, answer: 'Yes, in colour' })}\nREPLY Printing.`); await expect(inChat(page, question)).toContainText('Answered in the chat: Yes, in colour', { timeout: 30000 });
 await page.goto(inbox); await expect(page.locator('.board-view, .content').first()).toBeVisible(); await expect(card(page, question)).toHaveCount(0); await page.goto(`${inbox}?view=done`); await expect(page.locator('.inbox-card').filter({ hasText: question })).toContainText('Answered in the chat: Yes, in colour');
 await page.goto(path); const later = 'Open on Sunday or Monday?'; const put = await leave(page, words(later)); await page.goto(inbox); await expect(card(page, later)).toBeVisible(); await expect.poll(() => count(page), { timeout: 15000 }).toBeGreaterThan(0); const waited = await count(page);
 await card(page, later).getByRole('button', { name: 'Tomorrow' }).click(); await expect(page.locator('.toast')).toContainText('It comes back tomorrow at 9:00'); await expect.poll(() => count(page), { timeout: 15000 }).toBe(waited - 1); await page.reload(); await expect(page.getByRole('heading', { name: /Inbox|Waiting on you/ }).first()).toBeVisible(); await expect(card(page, later)).toHaveCount(0);
 await laneRunAsync(`update public.agent_questions set snoozed_until=now()-interval '1 second' where id=${put}`); await expect(card(page, later)).toContainText('Its pick: 60 / 40', { timeout: 15000 }); await expect.poll(() => count(page), { timeout: 15000 }).toBe(waited);
});

test('a question outlives a compaction and an Engine that started again, and an answer brings its archived chat back', async ({ page }) => {
 test.setTimeout(150000); const { conversation, session, path } = await chat(); await signIn(page, 'omar@example.com', path); const question = 'Keep the old price list?'; const id = await leave(page, words(question));
 // The Engine sums the chat up, which goes on as the same Conversation, and then starts again with what it keeps on its disk.
 const kept = fake.settings.sessions.get(session)!; const summed = [...kept.messages.map((row: object) => ({ ...row, compacted: 1 })), { id: 900, role: 'user', content: '[CONTEXT COMPACTION — REFERENCE ONLY] Earlier turns were compacted for this session.', timestamp: Date.now() / 1000 }];
 await page.goto(inbox); await fake.close(); fake = await laneHermes(); setProfile(); fake.settings.sessions.set(session, { ...kept, messages: summed });
 // A compaction gives the chat's next part a session of its own, which the plugin names with the ones it goes on from.
 const later = `${session}-later`; await page.reload(); await expect(card(page, question)).toContainText('Its pick: 60 / 40', { timeout: 20000 });
 const asked = kept.messages.findLast((row: { role?: string }) => row.role === 'user'); const by = askedBy({ sessions: [later, session], row: asked.id, uid: asked.message_uid, began: Date.now() / 1000 }); const run = { address: webOriginOf(), key: fake.settings.key, profile, turn: randomUUID(), by };
 expect((await questionCall('begun', {}, run)).read.open.map((one: { id: number }) => one.id), 'and the Agent is told of it as its next Turn begins').toContain(id);
 fake.settings.archivedSessions.add(`${profile}:${session}`); await page.reload(); await card(page, question).getByRole('button', { name: '60 / 40' }).click(); await expect(card(page, question)).toHaveCount(0, { timeout: 20000 });
 await expect.poll(() => sentIn(session).filter(one => one.includes(`> ${question}`)).length, { timeout: 20000 }).toBe(1); await expect.poll(() => fake.settings.archivedSessions.has(`${profile}:${session}`), { timeout: 20000 }).toBe(false); expect(await laneRowsAsync(`select archived_at from public.conversations where id='${conversation}'`)).toEqual([{ archived_at: null }]);
});

test('a question left in the Team chat waits on its writer, whom every reader sees, and its answer goes there in their name; a Turn that is nobody\'s leaves none', async ({ page, browser }) => {
 test.setTimeout(120000); await signIn(page, 'omar@example.com', `/c/pq-learning/team/${lead}`); const question = 'Which day do we open?'; const began = Date.now() / 1000;
 fake.settings.liveSteps = () => [{ tool: 'gtmworks_question', args: words(question), result: async (run: { author?: string, id: string }) => JSON.stringify(await questionTool(words(question), { address: webOriginOf(), key: fake.settings.key, profile, turn: run.id, by: askedBy({ sessions: ['bot'], author: run.author, began }) })) }];
 await send(page, 'Plan the opening'); await expect(inChat(page, question)).toContainText('Waiting on you', { timeout: 30000 }); fake.settings.liveSteps = () => [];
 const context = await browser.newContext(); const other = await context.newPage(); await signIn(other, 'manager@example.com', `/c/pq-learning/team/${lead}`); await expect(inChat(other, question)).toContainText('Waiting on', { timeout: 20000 }); await expect(inChat(other, question)).not.toContainText('Waiting on you'); await expect(inChat(other, question).getByRole('link')).toHaveCount(0); await context.close();
 await page.goto(inbox); await card(page, question).getByRole('button', { name: 'Answer in words' }).click(); await page.getByRole('textbox', { name: 'Your answer' }).fill('Next Sunday'); await card(page, question).getByRole('button', { name: 'Send', exact: true }).click(); await expect(card(page, question)).toHaveCount(0, { timeout: 20000 });
 await page.goto(`/c/pq-learning/team/${lead}`); await expect(page.locator('.msg').filter({ hasText: 'Next Sunday' }).first()).toBeVisible({ timeout: 20000 });
 const nobody = await questionTool(words('Send it?'), { address: webOriginOf(), key: fake.settings.key, profile, turn: randomUUID(), by: askedBy({ sessions: ['cron'], began: Date.now() / 1000 }) }); expect(nobody).toMatchObject({ success: false, reason: 'questionNobody' }); expect(await laneRowsAsync(`select id from public.agent_questions where question='Send it?'`)).toEqual([]);
});

test('at 390 px the Inbox itself, with none, with fifty and with long ones in Arabic and English, does not scroll sideways and its buttons are 44 px high', async ({ page }, testInfo) => {
 test.setTimeout(120000); await page.setViewportSize({ width: 390, height: 844 }); await laneRunAsync('delete from public.agent_questions'); await signIn(page, 'omar@example.com', inbox);
 const wide = () => page.evaluate(() => Math.max(document.documentElement.scrollWidth, ...[...document.querySelectorAll('main')].map(one => one.scrollWidth)));
 await expect(page.getByText('Nothing waiting on you')).toBeVisible({ timeout: 20000 }); expect(await wide()).toBeLessThanOrEqual(390);
 const arabic = 'إزاي تحب نقسم ميزانية الإعلانات بين ميتا وجوجل الشهر الجاي بعد ما تكلفة العميل زادت في آخر أسبوعين؟'; const english = 'Which of the four landing pages should every one of the July campaigns lead to while the new one is still being written?';
 await laneRunAsync(`insert into public.agent_questions(company_id,person_id,agent_id,key,question,facts,answers,pick,reason,asked_at) select '${company}','${omar}','${lead}','key-long-'||n,case when n%2=0 then '${arabic} ${arabic}' else '${english} ${english}' end,array['${arabic}','https://example.com/an-address-with-no-break-in-it-anywhere/that-goes-on-and-on-and-on-and-on'],case when n%2=0 then array['ميتا','جوجل'] else array['The new page, once it is written and somebody has read it through','The old one'] end,
  case when n%2=0 then 'ميتا' else 'The old one' end,'because it is what people know.',now()-n*interval '1 hour' from generate_series(1,50) n`);
 await expect(page.locator('.qcard')).toHaveCount(50, { timeout: 15000 }); expect(await wide()).toBeLessThanOrEqual(390);
 // The page is waited for once and every button measured in one step: a wait for each of 200 is longer than any one measure may take (tests/at-rest.ts).
 const buttons = await page.locator('main').filter({ has: page.locator('.qcard') }).first().evaluate(main => [...main.querySelectorAll('.qcard__acts > *')].map(one => { const { height, left, right } = one.getBoundingClientRect(); return { height, left, right }; }));
 expect(buttons.length).toBeGreaterThanOrEqual(200); expect(buttons.filter(({ height, left, right }) => height < 44 || left < 0 || right > 390)).toEqual([]);
 await page.screenshot({ path: testInfo.outputPath('inbox-390.png') }); await testInfo.attach('inbox-390', { path: testInfo.outputPath('inbox-390.png'), contentType: 'image/png' });
});
