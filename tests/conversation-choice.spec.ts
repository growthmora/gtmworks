import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { laneHermes } from './lane-hermes';
import { giveSharedSpace } from './shared-space';
import { signIn } from './sign-in';

// The model and the thinking level of one Conversation (#5604, ADR 0111): a Manager and an Administrator pick them under the
// message box of their own private Conversation, on the Engine's session alone; nobody else reads or changes them, and no control
// stands anywhere else. Screenshots for the delivery record go to design/compare/5604 when DELIVERY_SHOTS is set.
const company = '10000000-0000-0000-0000-000000000001'; const profile = `co-${company.replaceAll('-', '')}`;
const people = { admin: ['20000000-0000-0000-0000-000000000001', 'omar@example.com'], manager: ['20000000-0000-0000-0000-000000000002', 'manager@example.com'], contributor: ['20000000-0000-0000-0000-000000000003', 'reviewer@example.com'], viewer: ['20000000-0000-0000-0000-000000000004', 'viewer@example.com'] } as const;
type Who = keyof typeof people;
const lead = randomUUID();
let fake: Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({}, testInfo) => {
 freshSeed(testInfo);
 fake = await laneHermes();
 // openrouter is held as a key, beside the two subscriptions.
 const env = { OPENROUTER_API_KEY: 'router-key-choice' }; fake.settings.providerModels.openrouter = ['maker/router-one'];
 await giveSharedSpace(fake, company, { env });
 fake.settings.profiles.set(profile, { env, soul: '', provider: 'openai-codex', model: 'gpt-5.5', key: fake.settings.key, config: { agent: { reasoning_effort: 'low' } }, credentials: {} });
 Object.assign(fake.settings.defaultCredentials, { 'openai-codex': 'codex-token-choice', anthropic: 'claude-token-choice' });
 Object.assign(fake.settings.subscriptionModels, { 'openai-codex': ['gpt-5.5', 'gpt-5.5-codex-max', 'gpt-plain'], anthropic: ['claude-opus-4-6', long] });
 fake.settings.modelCapabilities = { 'gpt-5.5': { reasoning: true }, 'gpt-5.5-codex-max': { reasoning: true, reasoning_efforts: ['low', 'medium', 'high'] }, 'gpt-plain': { reasoning: false }, 'claude-opus-4-6': { reasoning: true }, [long]: { reasoning: true } };
 await laneRunAsync(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async () => { await fake?.close(); });
test.beforeEach(() => { test.setTimeout(120000); });

const long = 'claude-opus-4-6-with-a-very-long-name-that-no-phone-has-room-for-on-one-line';
const boxOf = (page: Page) => page.getByLabel('Message', { exact: true });
const control = (page: Page) => page.getByRole('button', { name: /^Model and thinking level/ });
const menu = (page: Page) => page.getByRole('menu', { name: 'Model and thinking level' });
const model = (page: Page, name: string) => menu(page).getByRole('menuitemradio', { name, exact: true });
const chatOf = async (who: Who) => {
 const conversation = randomUUID();
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${people[who][0]}','${lead}','Lead',null)`);
 return conversation;
};
const address = (conversation: string) => `/c/rs-learning/conversations/${conversation}`;
const send = async (page: Page, words: string) => { await boxOf(page).fill(words); await boxOf(page).press('Enter'); };
const say = async (page: Page, reply: string) => { await send(page, `REPLY ${reply}`); await expect(page.locator('.msg[data-author=agent]:not([data-live])').last()).toContainText(reply, { timeout: 20000 }); };
const open = async (page: Page, who: Who) => {
 const conversation = await chatOf(who);
 await signIn(page, people[who][1], address(conversation));
 await expect(boxOf(page)).toBeVisible({ timeout: 20000 });
 await say(page, `Hello from ${who}.`);
 return { conversation, session: await sessionOf(conversation) };
};
const sessionOf = async (conversation: string) => (await laneRowsAsync(`select hermes_session_id from public.conversations where id='${conversation}'`))[0].hermes_session_id as string;
const live = (session: string) => [...fake.settings.chat.live.values()].find((chat: { stored: string }) => chat.stored === session) as { live: string; model: string; provider: string | null; reasoning: string; runs: string; fast: boolean; showReasoning: boolean; running: boolean };
const post = (page: Page, conversation: string, key: string, value?: unknown) => page.request.post('/api/conversation-options', { data: { company, conversation, key, ...(value !== undefined ? { value } : {}) } });
const readOf = (page: Page, conversation: string, more = '') => page.request.get(`/api/conversation-options?company=${company}&conversation=${conversation}${more}`);
const sets = () => fake.settings.chat.modelSets.length + fake.settings.chat.effortSets.length;

for (const who of ['manager', 'admin'] as const) test(`${who}: a model and a thinking level picked under the box are this Conversation's alone, run its next Turn, and go back in one press`, async ({ page }) => {
 const before = structuredClone(fake.settings.profiles.get(profile));
 const { conversation, session } = await open(page, who);
 await expect(control(page)).toHaveText('gpt-5.5Low', { timeout: 20000 });
 // Two presses: open, pick.
 await control(page).click();
 await expect(menu(page).getByRole('group', { name: 'anthropic' }).getByRole('menuitemradio')).toHaveText(['claude-opus-4-6', long]);
 await expect(model(page, 'gpt-5.5')).toBeFocused();
 await expect(menu(page).getByRole('group', { name: 'Thinking level' }).getByRole('menuitemradio')).toHaveCount(8);
 await model(page, 'gpt-5.5-codex-max').click();
 await expect(control(page)).toHaveText('gpt-5.5-codex-maxLow', { timeout: 20000 });
 await control(page).click();
 // The levels it declares, and those alone.
 await expect(menu(page).getByRole('group', { name: 'Thinking level' }).getByRole('menuitemradio')).toHaveText(['Low', 'Medium', 'High']);
 await model(page, 'High').click();
 await expect(control(page)).toHaveText('gpt-5.5-codex-maxHigh', { timeout: 20000 });
 const mine = live(session).live;
 expect(fake.settings.chat.modelSets.at(-1)).toMatchObject({ live: mine, value: 'gpt-5.5-codex-max --provider openai-codex --session' });
 expect(fake.settings.chat.effortSets.at(-1)).toEqual({ live: mine, value: 'high' });
 expect(fake.settings.profiles.get(profile)).toEqual(before);
 await say(page, 'On the pick.');
 expect(fake.settings.chat.turnsOn.at(-1)).toEqual({ stored: session, model: 'gpt-5.5-codex-max', effort: 'high' });
 // The Engine's note of the change is in the session and nowhere on the page, after a reload too.
 expect(fake.settings.sessions.get(session)!.messages.some((row: { display_kind?: string }) => row.display_kind === 'model_switch')).toBe(true);
 await expect(page.getByText('The active model for this chat')).toHaveCount(0);
 await page.reload();
 await expect(control(page)).toHaveText('gpt-5.5-codex-maxHigh', { timeout: 20000 });
 await expect(page.locator('.msg[data-author=person]')).toHaveCount(2);
 // A level outside the model's own is refused by the route too.
 expect([(await post(page, conversation, 'effort', 'max')).status(), (await post(page, conversation, 'model', 'openrouter/nowhere')).status()]).toEqual([400, 400]);
 await control(page).click();
 await menu(page).getByRole('menuitem', { name: /^Use the Agent’s default/ }).click();
 await expect(control(page)).toHaveText('gpt-5.5Low', { timeout: 20000 });
 await say(page, 'As the Agent is.');
 expect(fake.settings.chat.turnsOn.at(-1)).toEqual({ stored: session, model: 'gpt-5.5', effort: 'low' });
 await expect(page.getByText('The active model for this chat')).toHaveCount(0);
 // A model without reasoning names no level, on the button and in the menu.
 await control(page).click(); await model(page, 'gpt-plain').click();
 await expect(control(page)).toHaveText('gpt-plain', { timeout: 20000 });
 await control(page).click(); await expect(model(page, 'gpt-plain')).toBeVisible();
 await expect(menu(page).getByRole('group', { name: 'Thinking level' })).toHaveCount(0);
 await page.keyboard.press('Escape'); await expect(menu(page)).toHaveCount(0); await expect(control(page)).toBeFocused();
 expect(fake.settings.profiles.get(profile)).toEqual(before);
});

test('a pick shows after a reload and an Engine restart, and another Conversation with the same Agent keeps the Agent\'s', async ({ page }) => {
 const { session } = await open(page, 'manager');
 await control(page).click(); await model(page, 'claude-opus-4-6').click();
 await expect(control(page)).toHaveText('claude-opus-4-6Low', { timeout: 20000 });
 await control(page).click(); await model(page, 'Extra high').click();
 await expect(control(page)).toHaveText('claude-opus-4-6Extra high', { timeout: 20000 });
 fake.settings.chat.restart();
 await page.reload();
 await expect(control(page)).toHaveText('claude-opus-4-6Extra high', { timeout: 20000 });
 await say(page, 'After the restart.');
 expect(fake.settings.chat.turnsOn.at(-1)).toEqual({ stored: session, model: 'claude-opus-4-6', effort: 'xhigh' });
 const other = await chatOf('manager');
 await page.goto(address(other)); await expect(boxOf(page)).toBeVisible({ timeout: 20000 });
 // Nothing to pick for before its first message.
 await expect(page.getByText('Lead', { exact: true }).first()).toBeVisible();
 await expect(control(page)).toHaveCount(0);
 await say(page, 'Another chat.');
 await expect(control(page)).toHaveText('gpt-5.5Low', { timeout: 20000 });
 expect(fake.settings.chat.turnsOn.at(-1)).toMatchObject({ model: 'gpt-5.5', effort: 'low' });
});

test('opening a Conversation and sending three messages asks the Engine for no model list, and opening the control asks for one', async ({ page }) => {
 const { conversation } = await open(page, 'manager');
 const lists = () => fake.settings.managed.filter((call: { path?: string }) => String(call.path).startsWith(`/api/model/options?profile=${profile}`)).length;
 await page.goto('/c/rs-learning/inbox'); const before = lists();
 await page.goto(address(conversation)); await expect(control(page)).toHaveText('gpt-5.5Low', { timeout: 20000 });
 for (const words of ['One.', 'Two.', 'Three.']) await say(page, words);
 expect(lists() - before).toBe(0);
 await control(page).click(); await expect(model(page, 'gpt-5.5')).toBeFocused({ timeout: 20000 });
 expect(lists() - before).toBe(1);
});

test('while a Turn runs the control only names what it runs on, a change is answered 409, and the Turn goes on as it was', async ({ page }) => {
 const { conversation, session } = await open(page, 'manager');
 await expect(control(page)).toHaveText('gpt-5.5Low', { timeout: 20000 });
 const before = sets();
 await send(page, 'DELAY 1\nREPLY A long one.');
 await expect.poll(() => live(session).running).toBe(true);
 await expect(control(page)).toHaveAttribute('aria-disabled', 'true');
 // Pressed all the same: Playwright waits for a disabled button to be enabled.
 await control(page).click({ force: true });
 await expect(page.getByText('The model and the thinking level can change once the reply ends.')).toBeVisible();
 await expect(menu(page)).toHaveCount(0);
 for (const [key, value] of [['model', 'anthropic/claude-opus-4-6'], ['effort', 'high'], ['default', undefined]] as const) {
  const answer = await post(page, conversation, key, value); expect([answer.status(), (await answer.json()).error], key).toEqual([409, 'chatChoiceRunning']);
 }
 expect([sets(), live(session).model, live(session).runs]).toEqual([before, 'gpt-5.5', 'low']);
 fake.settings.chat.release(live(session).live);
 await expect(page.locator('.msg[data-author=agent]:not([data-live])').last()).toContainText('A long one.', { timeout: 20000 });
 await expect(control(page)).not.toHaveAttribute('aria-disabled', 'true');
 await expect(page.getByText('can change once the reply ends')).toHaveCount(0);
 expect((await post(page, conversation, 'effort', 'high')).status()).toBe(200);
});

test('a Contributor and a Viewer find no control, read none of it and change none of it; a Contributor still shows and hides reasoning', async ({ page }) => {
 const { conversation, session } = await open(page, 'contributor');
 await expect(page.locator('.chat-usage')).toBeVisible();
 await expect(control(page)).toHaveCount(0);
 const read = await (await readOf(page, conversation, '&models=1')).json();
 expect([read.state, read.options, read.models]).toEqual(['found', { showReasoning: false }, []]);
 expect(JSON.stringify(read)).not.toMatch(/gpt|codex|"model"|effort|fast|provider/i);
 expect((await readOf(page, conversation, '&choice=1&models=1')).status()).toBe(403);
 // What the session is set to: the rest of what the fake holds of it is its socket's own traffic.
 const held = () => { const { model, provider, reasoning, runs, fast, showReasoning } = live(session); return [sets(), model, provider, reasoning, runs, fast, showReasoning]; };
 const before = held();
 for (const [key, value] of [['model', 'anthropic/claude-opus-4-6'], ['fast', true], ['effort', 'high'], ['default', undefined]] as const) expect((await post(page, conversation, key, value)).status(), key).toBe(403);
 expect(held()).toEqual(before);
 // Their Activity tab keeps the gauge, Show its reasoning and Plan first.
 await page.goto(`/c/rs-learning/agents/${lead}`);
 const row = page.locator(`[data-conversation="${conversation}"]`);
 await row.getByRole('button', { name: 'This chat’s options' }).click({ timeout: 20000 });
 const options = row.getByRole('region', { name: 'This chat’s options' });
 const reasoning = options.getByRole('switch', { name: 'Show its reasoning' });
 await reasoning.click(); await expect(reasoning).toHaveAttribute('aria-checked', 'true');
 await expect(options.getByRole('button', { name: 'Plan first' })).toBeVisible();
 await expect(options.getByRole('combobox')).toHaveCount(0); await expect(options.getByRole('switch', { name: 'Fast mode' })).toHaveCount(0);
 // A model that is gone: they are answered as before, and told nothing of either model.
 Object.assign(fake.settings.sessions.get(session)!, { model: 'gone-model', provider: 'openai-codex' }); fake.settings.chat.restart();
 await page.goto(address(conversation)); await expect(boxOf(page)).toBeVisible({ timeout: 20000 });
 await say(page, 'Moved quietly.');
 expect(fake.settings.chat.modelSets.at(-1)).toMatchObject({ model: 'gpt-5.5' });
 await expect(page.getByText(/no longer offered|gone-model/)).toHaveCount(0);
 await page.context().clearCookies();
 await signIn(page, people.viewer[1], '/c/rs-learning/home');
 const now = sets();
 for (const [key, value] of [['model', 'anthropic/claude-opus-4-6'], ['fast', true], ['effort', 'high'], ['reasoning', true]] as const) expect((await post(page, conversation, key, value)).status(), key).toBe(403);
 expect(sets()).toBe(now);
 expect((await readOf(page, conversation, '&models=1')).status()).toBe(404);
 await page.goto(`/c/rs-learning/agents/${lead}`);
 await expect(page.getByRole('heading', { name: 'Conversations' })).toBeVisible({ timeout: 20000 });
 await expect(page.getByRole('combobox', { name: 'Model for this chat' })).toHaveCount(0); await expect(control(page)).toHaveCount(0);
});

test('no control in a new chat, the Team chat or another person\'s Conversation, whose model an Administrator does not pick either', async ({ page, browser }) => {
 const theirs = await open(page, 'contributor');
 const context = await browser.newContext(); const admin = await context.newPage();
 await signIn(admin, people.admin[1], address(theirs.conversation));
 await expect(boxOf(admin)).toBeVisible({ timeout: 20000 });
 await expect(admin.locator('.msg').first()).toBeVisible({ timeout: 20000 });
 await expect(admin.locator('.chat-usage')).toBeAttached();
 await expect(control(admin)).toHaveCount(0);
 expect([(await post(admin, theirs.conversation, 'effort', 'high')).status(), (await readOf(admin, theirs.conversation, '&choice=1')).status()]).toEqual([403, 403]);
 await admin.goto(`/c/rs-learning/chat/${lead}`); await expect(boxOf(admin)).toBeVisible({ timeout: 20000 }); await expect(control(admin)).toHaveCount(0);
 await admin.goto(`/c/rs-learning/team/${lead}`); await expect(admin.locator('.team-chat .composer')).toBeVisible({ timeout: 20000 }); await expect(control(admin)).toHaveCount(0);
 await context.close();
});

test('with the models unread the control says so and the box still sends; a change the Engine refuses leaves the old value and says why; a switched-off Provider\'s models are not offered', async ({ page }) => {
 const { conversation } = await open(page, 'manager');
 fake.settings.modelOptionsFail = true;
 try {
  await control(page).click();
  await expect(menu(page).getByText('The models could not be read. You can still send your message.')).toBeVisible({ timeout: 20000 });
  await page.keyboard.press('Escape'); await say(page, 'Still sent.');
 } finally { fake.settings.modelOptionsFail = false; }
 fake.settings.chat.refuseModelSet = 'Credentials for anthropic are not valid.';
 try {
  await control(page).click(); await model(page, 'claude-opus-4-6').click();
  await expect(page.getByRole('alert').filter({ hasText: 'The Engine refused the change. Credentials for anthropic are not valid.' })).toBeVisible({ timeout: 20000 });
  await expect(control(page)).toHaveText('gpt-5.5Low');
 } finally { fake.settings.chat.refuseModelSet = false; }
 await control(page).click(); await expect(model(page, 'router-one')).toBeVisible({ timeout: 20000 }); await page.keyboard.press('Escape');
 await laneRunAsync(`insert into public.provider_order(company_id,provider,account,ordered,enabled) values ('${company}','openrouter','key',false,false)`);
 try {
  await control(page).click(); await expect(model(page, 'gpt-5.5')).toBeVisible({ timeout: 20000 });
  await expect(model(page, 'claude-opus-4-6')).toBeVisible(); await expect(model(page, 'router-one')).toHaveCount(0);
  const refused = await post(page, conversation, 'model', 'openrouter/maker/router-one'); expect([refused.status(), (await refused.json()).error]).toEqual([400, 'chatOptionNotOffered']);
 } finally { await laneRunAsync(`delete from public.provider_order where company_id='${company}'`); }
});

test('a picked model no Provider serves any more gives way to the Agent\'s, and one line names both; /model and /reasoning open the control', async ({ page }) => {
 const { session } = await open(page, 'manager');
 await control(page).click(); await model(page, 'gpt-5.5-codex-max').click();
 await expect(control(page)).toHaveText('gpt-5.5-codex-maxLow', { timeout: 20000 });
 const models = fake.settings.subscriptionModels['openai-codex'];
 fake.settings.subscriptionModels['openai-codex'] = ['gpt-5.5'];
 try {
  await say(page, 'Answered all the same.');
  await expect(page.getByText('gpt-5.5-codex-max is no longer offered. This conversation now runs on gpt-5.5, its Agent’s model.')).toBeVisible({ timeout: 20000 });
  await expect(control(page)).toHaveText('gpt-5.5Low');
  expect(fake.settings.chat.turnsOn.at(-1)).toMatchObject({ stored: session, model: 'gpt-5.5' });
 } finally { fake.settings.subscriptionModels['openai-codex'] = models; }
 const ran = fake.settings.chat.ran.length; const before = sets();
 for (const typed of ['/model', '/reasoning']) {
  // Listed for a Manager: Enter picks it from "/", and Enter again sends it.
  await boxOf(page).fill(typed); await expect(page.getByRole('listbox', { name: 'Commands and Skills' }).getByRole('option', { name: new RegExp(`${typed}$`) })).toBeVisible({ timeout: 20000 });
  await boxOf(page).press('Enter'); await expect(boxOf(page)).toHaveValue(`${typed} `); await boxOf(page).press('Enter');
  await expect(model(page, 'gpt-5.5')).toBeFocused({ timeout: 20000 }); await expect(boxOf(page)).toHaveValue('');
  await page.keyboard.press('Escape'); await expect(menu(page)).toHaveCount(0);
 }
 await boxOf(page).fill('/model claude-opus-4-6'); await boxOf(page).press('Escape'); await boxOf(page).press('Enter');
 await expect(page.getByText('/model takes no words here. Choose the model and the thinking level under the message box.')).toBeVisible({ timeout: 20000 });
 expect([fake.settings.chat.ran.length, sets()], 'nothing reached the Engine').toEqual([ran, before]);
});

test('on a phone a long model name and a long Arabic message stand apart from Send, and the open menu stays on the screen', async ({ browser }) => {
 const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, colorScheme: 'dark' }); const page = await context.newPage();
 await open(page, 'manager');
 await control(page).click(); await model(page, long).click();
 await expect(control(page)).toContainText('claude-opus-4-6-with', { timeout: 20000 });
 await boxOf(page).fill('اكتب لنا خطة إطلاق المنتج الجديد في الأسواق الثلاثة مع ميزانية كل قناة ومواعيد النشر والرسائل الأساسية لكل جمهور '.repeat(4));
 const boxes = await Promise.all([control(page), boxOf(page), page.getByRole('button', { name: 'Send', exact: true })].map(async part => (await part.boundingBox())!));
 const apart = (a: typeof boxes[0], b: typeof boxes[0]) => a.x + a.width <= b.x + .5 || b.x + b.width <= a.x + .5 || a.y + a.height <= b.y + .5 || b.y + b.height <= a.y + .5;
 expect([apart(boxes[0], boxes[1]), apart(boxes[0], boxes[2]), apart(boxes[1], boxes[2])]).toEqual([true, true, true]);
 for (const box of boxes) { expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(390); }
 await control(page).click(); await expect(model(page, long)).toBeVisible({ timeout: 20000 });
 await expect(menu(page).getByRole('menuitem', { name: /^Use the Agent/ })).toBeVisible();
 const shown = (await menu(page).boundingBox())!;
 expect([shown.x >= 0, shown.y >= 0, shown.x + shown.width <= 390, shown.y + shown.height <= 844]).toEqual([true, true, true, true]);
 expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
 await context.close();
});

// Defined only when asked for (DELIVERY_SHOTS=1), as no test is skipped from inside it.
if (process.env.DELIVERY_SHOTS) test('the delivery screenshots', async ({ browser }) => {
 mkdirSync('design/compare/5604', { recursive: true });
 for (const width of [1440, 390]) {
  const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, hasTouch: width === 390, colorScheme: 'dark', deviceScaleFactor: 2 }); const page = await context.newPage();
  await open(page, 'manager'); await expect(control(page)).toHaveText('gpt-5.5Low', { timeout: 20000 });
  await page.screenshot({ path: `design/compare/5604/closed-${width}.png` });
  await control(page).click(); await expect(model(page, 'gpt-5.5')).toBeFocused({ timeout: 20000 });
  await page.screenshot({ path: `design/compare/5604/open-${width}.png` });
  await context.close();
 }
});
