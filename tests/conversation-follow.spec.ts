import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #1574: a private Conversation follows its end while its person has not scrolled away from it, though a long message and
// its reply make the transcript taller than its view and its own size changes after the page last drew it: the composer
// takes its height as the words are typed, a long reply's fold and its Steps are measured once they are drawn, and the
// pictures and diagrams of a reply come in after it landed. The fake Engine answers the words with them ("Reply to: …"),
// so each message of thirty lines has a reply about as long.
// A person who scrolled up more than 80 px keeps their place as a reply lands, with Scroll to bottom shown; pressing it
// follows the next reply again. Their own message takes them to the end first (#5328).
const company = '10000000-0000-0000-0000-000000000001';
const omar = '20000000-0000-0000-0000-000000000001';
const profile = `co-${company.replaceAll('-', '')}`;
const agent = randomUUID();
let fake: Awaited<ReturnType<typeof fakeHermes>>;

test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({}, testInfo) => {
 freshSeed(testInfo);
 fake = await laneHermes();
 fake.settings.profiles.set(profile, { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: {}, credentials: {} });
 await laneRunAsync(`do $$ begin
  update public.people set language='en' where id='${omar}';
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async () => { await fake.close(); });

// A Conversation with the Agent with no session yet, opened on its empty box: its first message makes one.
const fresh = async () => {
 const conversation = randomUUID();
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${agent}','Lead',null)`);
 return conversation;
};
// Thirty lines of about one line each, and no line the fake Engine reads as its own (CALL, DELAY, REPLY, ERROR…).
const long = (part: number) => Array.from({ length: 30 }, (_, line) => `Week ${line + 1} of part ${part}: two posts, one reel, and a check of the numbers.`).join('\n');
const box = (page: Page) => page.getByLabel('Message', { exact: true });
const transcript = (page: Page) => page.locator('.transcript:not(.sk-hold):not(.transcript--first)');
const fromEnd = (page: Page) => transcript(page).evaluate((view) => view.scrollHeight - view.scrollTop - view.clientHeight);
const top = (page: Page) => transcript(page).evaluate((view) => view.scrollTop);
const replies = (page: Page) => page.locator('.msg[data-author=agent]');
const send = async (page: Page, text: string) => { await box(page).fill(text); await box(page).press('Enter'); };
// The reply holds the message's last line, its Turn ended and the session's read drew it in the live turn's place: the
// box sends again.
const answered = async (page: Page, part: number) => {
 await expect(replies(page).last()).toContainText(`Week 30 of part ${part}`, { timeout: 30000 });
 await expect(page.getByRole('button', { name: 'Stop Lead', exact: true })).not.toBeVisible({ timeout: 30000 });
 await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeVisible({ timeout: 30000 });
 await expect(replies(page)).toHaveCount(part, { timeout: 30000 });
};
// The end, after everything the reply changed once it landed (a fold measured, a diagram drawn) has settled.
const followed = async (page: Page, reply: number) => {
 await expect.poll(() => fromEnd(page), { timeout: 15000, message: `the transcript is at its end after reply ${reply}` }).toBeLessThanOrEqual(80);
 await page.evaluate(() => new Promise(requestAnimationFrame));
 await expect.poll(() => fromEnd(page), { timeout: 5000, message: `and stays at its end after reply ${reply}` }).toBeLessThanOrEqual(80);
};
const open = async (page: Page, conversation: string) => {
 await page.setViewportSize({ width: 1440, height: 900 });
 await signIn(page, 'omar@example.com', `/c/rs-learning/conversations/${conversation}`);
 await expect(box(page)).toBeVisible({ timeout: 20000 });
};

test('four messages of thirty lines each, and their replies, leave the transcript at its end every time, though its person never scrolled', async ({ page }) => {
 test.setTimeout(180000);
 await open(page, await fresh());
 for (let part = 1; part <= 4; part++) {
  // The box takes the view's height as the words are typed, so the transcript is shorter and its end moves up; the
  // person has not scrolled, so the end is still theirs.
  await box(page).fill(long(part));
  await expect.poll(() => fromEnd(page), { timeout: 10000, message: `the transcript is still at its end as message ${part} is typed` }).toBeLessThanOrEqual(80);
  await box(page).press('Enter');
  await answered(page, part);
  await followed(page, part);
 }
});

test('scrolled up after a reply, the next reply leaves the person where they are with Scroll to bottom shown, and pressing it follows the reply after that', async ({ page }) => {
 test.setTimeout(180000);
 await open(page, await fresh());
 // Three exchanges, so the thread scrolls far more than the 400 px the person goes back up.
 for (const part of [1, 2, 3]) {
  await send(page, long(part));
  await answered(page, part);
  await followed(page, part);
 }
 // A message of their own takes the person to it from higher up (#5328), and its reply is not there yet.
 const up = () => transcript(page).evaluate((view) => { view.scrollTop = Math.max(0, view.scrollTop - 400); view.dispatchEvent(new Event('scroll')); });
 await up();
 await expect(page.getByRole('button', { name: /^Scroll to bottom/ })).toBeVisible();
 await send(page, `DELAY 5\n${long(4)}`);
 await expect(page.locator('.msg[data-author=person]').last()).toContainText('Week 30 of part 4');
 await expect.poll(() => fromEnd(page), { timeout: 5000, message: 'the message sent from higher up is in sight' }).toBeLessThanOrEqual(80);
 const { held, release } = fake.settings.chat;
 await expect.poll(() => held.size, { timeout: 15000 }).toBeGreaterThan(0);
 // Up the thread by more than the 80 px within which the page counts the person as at the end, before the reply lands.
 await up();
 const away = await top(page);
 await expect(page.getByRole('button', { name: /^Scroll to bottom/ })).toBeVisible();
 for (const live of [...held.keys()]) release(live);
 await answered(page, 4);
 expect(await top(page), 'the reply lands with the thread where they left it').toBeGreaterThanOrEqual(away - 1);
 expect(await top(page), 'the reply lands with the thread where they left it').toBeLessThanOrEqual(away + 1);
 expect(await fromEnd(page), 'still away from the end they left').toBeGreaterThan(80);
 await expect(page.getByRole('button', { name: /^Scroll to bottom/ })).toBeVisible();
 // Back to the end, and the reply after that is followed again.
 await page.getByRole('button', { name: /^Scroll to bottom/ }).click();
 await expect.poll(() => fromEnd(page), { timeout: 5000 }).toBeLessThanOrEqual(80);
 await expect(page.getByRole('button', { name: /^Scroll to bottom/ })).not.toBeVisible();
 await send(page, long(5));
 await answered(page, 5);
 await followed(page, 5);
});
