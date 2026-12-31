import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { laneHermes } from './lane-hermes';
import { giveSharedSpace } from './shared-space';
import { signIn } from './sign-in';

// A Conversation's own options and context gauge (#3707 closing slice, in the Agent's Activity › Conversations section
// since #4042): its session's usage and context count, its model (only one the Company's Providers offer), fast mode and
// whether its reasoning shows, and Plan first, all kept on the Engine's session (`config.set` with the session id) and
// never on the Agent's profile. A writer changes them; a Viewer is refused and never opens a private Conversation.
// Screenshots for the delivery record are written to design/compare/3707 when DELIVERY_SHOTS is set.
const company = '10000000-0000-0000-0000-000000000001';
const profile = `co-${company.replaceAll('-', '')}`;
const omar = '20000000-0000-0000-0000-000000000001';
const people = { admin: omar, manager: '20000000-0000-0000-0000-000000000002', contributor: '20000000-0000-0000-0000-000000000003', viewer: '20000000-0000-0000-0000-000000000004' } as const;
let lead = '';
let adminConversation = '';
let fake: Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({}, testInfo) => {
 freshSeed(testInfo);
 fake = await laneHermes();
 // The models a pick may name are the Company's Providers' (#5604), which are read through its shared space.
 await giveSharedSpace(fake, company);
 fake.settings.profiles.set(profile, { soul: '', provider: 'openai-codex', model: 'gpt-5.5', key: fake.settings.key, config: {}, credentials: {} });
 fake.settings.defaultCredentials['openai-codex'] = 'codex-token-chat-options';
 fake.settings.subscriptionModels['openai-codex'] = ['gpt-5.5', 'gpt-5.5-codex-max'];
 const id = randomUUID(); lead = id;
 await laneRunAsync(`do $$ begin
  update public.people set language='en' where id in ('${Object.values(people).join("','")}');
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${id}','${company}','${randomUUID()}','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async () => { await fake?.close(); });

const boxOf = (page: Page) => page.getByLabel('Message', { exact: true });
const activityOf = () => `/c/pq-learning/agents/${lead}`;
const fresh = async (person: string) => {
 const conversation = randomUUID();
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${person}','${lead}','Lead',null)`);
 return conversation;
};
const sendTurn = async (page: Page, name: string) => {
 const box = boxOf(page);
 await expect(box).toBeVisible({ timeout: 20000 });
 await box.fill(`CALL skills_list {}\nREPLY ${name}`);
 await box.press('Enter');
 await expect(page.locator('.msg[data-author=agent]:not([data-live])').last()).toContainText(name, { timeout: 20000 });
};

test('an Administrator reads a chat\'s context gauge and changes its options on its Agent\'s Activity tab, and Plan first opens the chat with /plan in its box', async ({ page }) => {
 test.setTimeout(180000);
 adminConversation = await fresh(omar);
 await signIn(page, 'omar@example.com', `/c/pq-learning/conversations/${adminConversation}`);
 await sendTurn(page, 'Hello options.');
 // The Conversation keeps none of its own options under the composer: they live on the Agent's Activity tab (#4042).
 await expect(page.locator('.chat').getByRole('button', { name: 'This chat’s options' })).toHaveCount(0);
 await page.goto(activityOf());
 const chat = page.locator(`[data-conversation="${adminConversation}"]`);
 await expect(chat).toBeVisible({ timeout: 20000 });
 const gauge = chat.getByRole('group', { name: 'Context used in this chat' });
 await expect(gauge).toBeVisible({ timeout: 20000 });
 await expect(gauge.getByText('1.2k of 200k tokens · 1%')).toBeVisible();
 await expect(chat.getByRole('progressbar', { name: 'Context used in this chat' })).toHaveAttribute('aria-valuenow', '1');
 await expect(gauge.getByText('Nearly full: it compresses itself soon')).toHaveCount(0);
 const toggle = chat.getByRole('button', { name: 'This chat’s options' });
 await expect(toggle).toHaveAttribute('aria-expanded', 'false');
 await toggle.click();
 const options = chat.getByRole('region', { name: 'This chat’s options' });
 await expect(options).toBeVisible();
 const model = options.getByRole('combobox', { name: 'Model for this chat' });
 await expect(model.getByRole('option')).toHaveText(['gpt-5.5 · openai-codex', 'gpt-5.5-codex-max · openai-codex']);
 const profileBefore = structuredClone(fake.settings.profiles.get(profile));
 await model.selectOption('openai-codex/gpt-5.5-codex-max');
 await expect.poll(() => fake.settings.chat.modelSets.some((row: { value: string; confirmed: boolean }) => row.value === 'gpt-5.5-codex-max --provider openai-codex --session' && row.confirmed)).toBe(true);
 await expect(model).toHaveValue('openai-codex/gpt-5.5-codex-max');
 // How much this chat thinks: the Agent's level until one is picked here.
 const effort = options.getByRole('combobox', { name: 'Thinking effort for this chat' });
 await expect(effort).toHaveValue('medium', { timeout: 20000 });
 await expect(effort.getByRole('option')).toHaveText(['None', 'Minimal', 'Low', 'Medium', 'High', 'Extra high', 'Max', 'Ultra']);
 await effort.selectOption('high');
 await expect(effort).toHaveValue('high');
 await expect(effort).toBeEnabled();
 const fast = options.getByRole('switch', { name: 'Fast mode' });
 await expect(fast).toHaveAttribute('aria-checked', 'false');
 await fast.click();
 await expect(fast).toHaveAttribute('aria-checked', 'true');
 const reasoning = options.getByRole('switch', { name: 'Show its reasoning' });
 await expect(reasoning).toHaveAttribute('aria-checked', 'false');
 await reasoning.click();
 await expect(reasoning).toHaveAttribute('aria-checked', 'true');
 await options.getByRole('button', { name: 'Plan first' }).click();
 await expect(page).toHaveURL(new RegExp(`/c/pq-learning/conversations/${adminConversation}$`));
 await expect(boxOf(page)).toHaveValue('/plan ');
 // Session-only: the Agent's profile is as it was.
 expect(fake.settings.profiles.get(profile)).toEqual(profileBefore);

 // A reload of the Agent's Activity reads the same session back: its model, fast mode and reasoning display stay.
 await page.goto(activityOf());
 const againChat = page.locator(`[data-conversation="${adminConversation}"]`);
 await expect(againChat.getByRole('button', { name: 'This chat’s options' })).toBeVisible({ timeout: 20000 });
 await againChat.getByRole('button', { name: 'This chat’s options' }).click();
 const again = againChat.getByRole('region', { name: 'This chat’s options' });
 await expect(again.getByRole('combobox', { name: 'Model for this chat' })).toHaveValue('openai-codex/gpt-5.5-codex-max');
 await expect(again.getByRole('combobox', { name: 'Thinking effort for this chat' })).toHaveValue('high', { timeout: 20000 });
 await expect(again.getByRole('switch', { name: 'Fast mode' })).toHaveAttribute('aria-checked', 'true');
 await expect(again.getByRole('switch', { name: 'Show its reasoning' })).toHaveAttribute('aria-checked', 'true');

 // A model no Provider offers and a wrong value are refused by the route.
 const notOffered = await page.request.post('/api/conversation-options', { data: { company, conversation: adminConversation, key: 'model', value: 'openrouter/not-offered' } });
 expect(notOffered.status()).toBe(400);
 expect((await notOffered.json()).error).toBe('chatOptionNotOffered');
 const invalid = await page.request.post('/api/conversation-options', { data: { company, conversation: adminConversation, key: 'fast', value: 'yes' } });
 expect(invalid.status()).toBe(400);
 expect((await invalid.json()).error).toBe('chatOptionInvalid');
 const noLevel = await page.request.post('/api/conversation-options', { data: { company, conversation: adminConversation, key: 'effort', value: 'hardest' } });
 expect(noLevel.status()).toBe(400);
 expect(fake.settings.profiles.get(profile)).toEqual(profileBefore);
});

test('a Manager changes their own chat\'s model and fast mode, a Contributor whether its reasoning shows alone, and a Viewer is refused and opens no private chat', async ({ page }) => {
 test.setTimeout(180000);
 for (const [role, email] of [['Manager', 'manager@example.com'], ['Contributor', 'reviewer@example.com']] as const) {
  const person = role === 'Manager' ? people.manager : people.contributor;
  const conversation = await fresh(person);
  await page.context().clearCookies();
  await signIn(page, email, `/c/pq-learning/conversations/${conversation}`);
  await sendTurn(page, `Hello from ${role}.`);
  await expect(page.locator('.chat').getByRole('button', { name: 'This chat’s options' })).toHaveCount(0);
  await page.goto(activityOf());
  const chat = page.locator(`[data-conversation="${conversation}"]`);
  const toggle = chat.getByRole('button', { name: 'This chat’s options' });
  await expect(toggle, role).toBeVisible({ timeout: 20000 });
  await toggle.click();
  const options = chat.getByRole('region', { name: 'This chat’s options' });
  // The model, the thinking effort and fast mode are a Manager's and an Administrator's (#5604).
  const fast = options.getByRole('switch', { name: 'Fast mode' }), models = options.getByRole('combobox', { name: 'Model for this chat' });
  const reasoning = options.getByRole('switch', { name: 'Show its reasoning' });
  await reasoning.click();
  await expect(reasoning, role).toHaveAttribute('aria-checked', 'true');
  if (role === 'Manager') { await fast.click(); await expect(fast, role).toHaveAttribute('aria-checked', 'true'); await expect(models).toBeEnabled(); }
  else { for (const theirs of [fast, models, options.getByRole('combobox', { name: 'Thinking effort for this chat' })]) await expect(theirs, role).toHaveCount(0); }
  await expect(options.getByRole('button', { name: 'Plan first' }), role).toBeVisible();
 }
 await page.context().clearCookies();
 await signIn(page, 'viewer@example.com', '/c/pq-learning/home');
 const opened = await page.goto(`/c/pq-learning/conversations/${adminConversation}`);
 expect(opened!.status(), 'a Viewer opens no private Conversation').toBe(404);
 await page.goto(activityOf());
 await expect(page.getByRole('heading', { name: 'Conversations' })).toBeVisible({ timeout: 20000 });
 await expect(page.locator(`[data-conversation="${adminConversation}"]`), 'a Viewer sees none of another person\'s chat options').toHaveCount(0);
 const read = await page.request.get(`/api/conversation-options?company=${company}&conversation=${adminConversation}`);
 expect(read.status(), 'a Viewer reads no other person\'s chat options').toBe(404);
 const write = await page.request.post('/api/conversation-options', { data: { company, conversation: adminConversation, key: 'fast', value: true } });
 expect(write.status(), 'a Viewer changes no chat options').toBe(403);
 expect((await write.json()).error).toBe('chatOptionNotAllowed');
});

test('the first message in an empty chat brings that chat into its Agent\'s Conversations beside it, with no reload', async ({ page }) => {
 test.setTimeout(120000);
 // A Conversation opened before anything was said in it has no session yet, so the list read with the page lacks it (#4132).
 const conversation = await fresh(omar);
 await signIn(page, 'omar@example.com', `/c/pq-learning/conversations/${conversation}`);
 const details = page.getByRole('complementary', { name: 'Details: Lead', exact: true });
 const pill = page.locator('#btn-details');
 await expect(pill).toBeWired();
 if (await pill.getAttribute('aria-pressed') === 'false') await pill.click();
 const listed = details.locator(`[data-conversation="${conversation}"]`);
 await expect(details.getByRole('region', { name: 'Conversations' })).not.toHaveAttribute('aria-busy', 'true', { timeout: 20000 });
 await expect(listed).toHaveCount(0);
 await sendTurn(page, 'First words.');
 // A row's gauge and options are read once it is on the screen.
 await expect(listed).toBeAttached({ timeout: 20000 });
 await expect(listed.getByRole('link'), 'listed by its first words, never by its Agent\'s name').toContainText('First words.');
 await listed.scrollIntoViewIfNeeded();
 await expect(listed.getByRole('button', { name: 'This chat’s options' })).toBeVisible({ timeout: 20000 });
});

// Defined only when asked for (DELIVERY_SHOTS=1), as no test is skipped from inside it.
if (process.env.DELIVERY_SHOTS) test('the delivery screenshots', async ({ browser }) => {
 mkdirSync('design/compare/3707', { recursive: true });
 for (const [role, email] of [['admin', 'omar@example.com'], ['manager', 'manager@example.com'], ['contributor', 'reviewer@example.com']] as const) {
  const person = people[role];
  for (const width of [1440, 390]) {
   const conversation = await fresh(person);
   const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, colorScheme: 'dark', hasTouch: width < 768 });
   const page = await context.newPage();
   await signIn(page, email, `/c/pq-learning/conversations/${conversation}`);
   await sendTurn(page, 'Ready.');
   await page.goto(activityOf());
   const chat = page.locator(`[data-conversation="${conversation}"]`);
   const toggle = chat.getByRole('button', { name: 'This chat’s options' });
   await expect(toggle).toBeVisible({ timeout: 20000 });
   await toggle.click();
   await expect(chat.getByRole('region', { name: 'This chat’s options' })).toBeVisible();
   await page.evaluate(() => document.fonts.ready.then(() => undefined));
   await page.screenshot({ path: `design/compare/3707/conversation-options-${role}-${width}.png` });
   await context.close();
  }
 }
});
