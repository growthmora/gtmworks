import { randomUUID } from 'node:crypto';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Browser, type Page } from './fresh-seed';
import { questionCall } from './fake-questions.mjs';
import { askedBy } from './fake-whiteboards.mjs';
import { laneHermes } from './lane-hermes';
import { webOriginOf } from './lane.mjs';
import { connectOutsideAssistant, outsideAssistantOrigin, outsideAssistantTokens } from './outside-assistant';
import { signIn } from './sign-in';

// #5561 (ADR 0107): an Outside assistant leaves the person who signed it in a question, which stands in their Inbox beside the Agents',
// and reads the answer they press there. A real MCP client goes through /mcp with each assistant's own token. The database's rules are
// supabase/tests/assistant_questions.sql's, and how the card draws components/question-cards.test.tsx's.
const company = '10000000-0000-0000-0000-000000000001'; const manager = '20000000-0000-0000-0000-000000000002';
const profile = `co-${company.replaceAll('-', '')}`; const lead = randomUUID(); const inbox = '/c/pq-learning/approvals';
type Flow = Awaited<ReturnType<typeof outsideAssistantTokens>>;
let fake: Awaited<ReturnType<typeof laneHermes>>; let claude: Flow; let other: Flow;
test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({ browser }, testInfo) => {
 test.setTimeout(150000); freshSeed(testInfo); fake = await laneHermes();
 fake.settings.profiles.set(profile, { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: {}, credentials: {} });
 await laneRunAsync(`do $$ begin
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true) on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Mona',true,'${profile}'); end $$;`);
 claude = await outsideAssistantTokens(browser, 'manager@example.com', 'Claude'); other = await outsideAssistantTokens(browser, 'manager@example.com', 'ChatGPT');
});
test.afterAll(async () => { for (const flow of [claude, other]) await flow?.context.close(); await fake?.close(); });

const words = (question: string, more: object = {}) => ({ company: 'pq-learning', question, facts: ['Meta brought 60 of the last 100 leads.'], answers: ['60 / 40', '50 / 50'], pick: '60 / 40', reason: 'because Meta still brings more leads.', without_answer: 'waits', ...more });
const card = (page: Page, question: string) => page.locator('.qcard').filter({ has: page.getByRole('heading', { name: question }) });
const as = async <T>(flow: Flow, body: (client: Client) => Promise<T>) => { const client = await connectOutsideAssistant(flow.tokens.access_token); try { return await body(client); } finally { await client.close(); } };
const callTool = async (client: Client, name: string, args: object) => { const result = await client.callTool({ name, arguments: args as Record<string, unknown> }); return { refused: !!result.isError, text: (result.content as Array<{ text?: string }>)[0]?.text ?? '' }; };
const call = async (flow: Flow, name: string, args: object) => { const { refused, text } = await as(flow, client => callTool(client, name, args)); expect(refused, text).toBe(false); return JSON.parse(text); };
const listed = async (flow: Flow) => (await call(flow, 'list_questions', { company: 'pq-learning' })).questions as Array<Record<string, unknown>>;
const elsewhere = async (browser: Browser, email: string, look: (page: Page) => Promise<void>) => { const context = await browser.newContext(); try { const page = await context.newPage(); await signIn(page, email, inbox); await look(page); } finally { await context.close(); } };

test('a question left through the tool stands in its person\'s Inbox alone, with the assistant\'s name, once however often it is sent, and the answer is read back by that assistant alone', async ({ browser }, testInfo) => {
 test.setTimeout(150000); const page = claude.page; const question = 'How do you want the 40,000 split?'; const key = randomUUID();
 const first = await call(claude, 'leave_question', { ...words(question), key }); expect(first).toMatchObject({ done: true, question: { state: 'open', question } }); const id = first.question.id;
 const again = await call(claude, 'leave_question', { ...words(question), key }); expect(again).toMatchObject({ done: false, question: { id } }); expect(again.note).toContain('already');
 expect(await laneRowsAsync(`select person_id,assistant from public.agent_questions where question='${question}'`)).toEqual([{ person_id: manager, assistant: 'Claude' }]);
 await page.setViewportSize({ width: 1440, height: 900 }); await page.goto(inbox); const one = card(page, question); await expect(one).toBeVisible({ timeout: 20000 }); await expect(one).toContainText('Claude (your outside assistant) asks'); await expect(one).toContainText('Without an answer:');
 await page.screenshot({ path: testInfo.outputPath('assistant-question-1440.png') }); await testInfo.attach('assistant-question-1440', { path: testInfo.outputPath('assistant-question-1440.png'), contentType: 'image/png' });
 for (const email of ['omar@example.com', 'viewer@example.com']) await elsewhere(browser, email, async theirs => { await expect(theirs.getByText('Nothing waiting on you')).toBeVisible({ timeout: 20000 }); await expect(theirs.locator('.qcard')).toHaveCount(0); });
 expect((await listed(claude)).map(row => [row.id, row.state])).toEqual([[id, 'open']]); expect(await listed(other)).toEqual([]);
 await one.getByRole('button', { name: 'Answer in words' }).click(); await page.getByRole('textbox', { name: 'Your answer' }).fill('Make it 70 / 30'); await one.getByRole('button', { name: 'Send', exact: true }).click();
 await expect(page.locator('.toast')).toContainText('Your answer is kept.'); await expect(one).toHaveCount(0);
 const [answered] = await listed(claude); expect(answered).toMatchObject({ id, state: 'answered', answer: 'Make it 70 / 30' }); expect(Math.abs(Date.parse(String(answered.answered_at)) - Date.now())).toBeLessThan(120_000); expect(await listed(other)).toEqual([]);
 await page.goto(`${inbox}?view=done`); await expect(page.locator('.inbox-card').filter({ hasText: question })).toContainText('You answered in your Inbox: Make it 70 / 30');
});

test('the assistant changes its question, so an answer to the earlier words is refused, and withdraws it; another assistant can do neither, and the Activity log names it on each', async () => {
 test.setTimeout(120000); const page = claude.page; const question = 'Which split for next month?'; const { question: { id } } = await call(claude, 'leave_question', { ...words(question), key: randomUUID() });
 await page.route('**/api/agent-questions?*', route => route.abort()); await page.goto(inbox); await expect(card(page, question)).toBeVisible({ timeout: 20000 });
 const anew = 'Which split for the next two weeks?'; const changed = 'It now asks about two weeks, not a month.';
 for (const [name, args] of [['change_question', { ...words(anew), id, changed }], ['withdraw_question', { company: 'pq-learning', id, why: 'Not mine.' }]] as const) { const { refused, text } = await as(other, client => callTool(client, name, args)); expect(refused).toBe(true); expect(text).toContain('You left no question with that id'); }
 expect(await call(claude, 'change_question', { ...words(anew), id, changed })).toMatchObject({ done: true, question: { version: 2, question: anew } });
 await card(page, question).getByRole('button', { name: '60 / 40' }).click(); await expect(card(page, anew).getByRole('alert')).toContainText(`your answer was not sent. ${changed}`); expect((await listed(claude)).find(row => row.id === id)).toMatchObject({ state: 'open', version: 2 }); await page.unroute('**/api/agent-questions?*');
 expect(await call(claude, 'withdraw_question', { company: 'pq-learning', id, why: 'The budget was cut.' })).toMatchObject({ done: true, question: { state: 'withdrawn' } });
 await page.goto(`${inbox}?view=done`); await expect(page.locator('.inbox-card').filter({ hasText: anew })).toContainText(/Claude.? withdrew it: .?The budget was cut\./);
 expect(await laneRowsAsync(`select via,action,actor_id from public.company_log where (details->>'question')::bigint=${id} order by id`)).toEqual(['left', 'changed', 'withdrawn'].map(act => ({ via: 'Claude', action: `assistant_question_${act}`, actor_id: manager })));
 await page.goto('/c/pq-learning/log'); for (const said of ['left a question in their own Inbox', 'changed a question in their own Inbox', 'withdrew a question from their own Inbox']) { const row = page.locator('.lg-row').filter({ hasText: said }).first(); await expect(row).toBeVisible({ timeout: 20000 }); await expect(row).toContainText('from Claude'); }
});

test('no way in answers a question with an assistant\'s sign-in: not a tool, not the Inbox\'s route, not the Agents\', not the database\'s API, and not through an Agent it writes to', async ({ browser, request }) => {
 test.setTimeout(150000); const own = (await call(claude, 'leave_question', { ...words('Send the letter now?'), key: randomUUID() })).question.id as number;
 // An Agent's question to the same person, left in their private Conversation, which the assistant may write in.
 const conversation = randomUUID(); const session = `gtmworks-${randomUUID()}`; await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${manager}','${lead}','Mona','${session}')`); fake.settings.sessions.set(session, { profile, messages: [] });
 await laneRunAsync(`insert into public.agent_questions(company_id,person_id,agent_id,conversation_id,key,question,facts,answers,pick,reason) values ('${company}','${manager}','${lead}','${conversation}','key-5561','Pause the ads?','{}',array['Yes','No'],'Yes','because they cost more.')`); const agents = Number((await laneRowsAsync(`select id from public.agent_questions where key='key-5561'`))[0].id);
 const states = () => laneRowsAsync(`select id,state,answer from public.agent_questions where id in (${own},${agents}) order by id`); const before = await states(); expect(before.map((row: { state?: unknown }) => row.state)).toEqual(['open', 'open']);
 const token = { authorization: `Bearer ${claude.tokens.access_token}` }; const { anonKey } = await request.get('/api/config').then(async answer => await answer.json()) as { anonKey: string };
 // The assistant's token as the browser's session cookie is no session of the app's.
 const name = (await claude.context.cookies()).map(cookie => cookie.name.replace(/\.\d+$/, '')).find(found => found.endsWith('-auth-token'))!; const session64 = Buffer.from(JSON.stringify({ ...claude.tokens, expires_at: Math.floor(Date.now() / 1000) + 3000, token_type: 'bearer', user: null })).toString('base64url');
 const asBrowser = await browser.newContext(); await asBrowser.addCookies([{ name, value: `base64-${session64}`, url: outsideAssistantOrigin }]);
 try {
  for (const id of [own, agents]) {
   const press = { company, person: manager, id, version: 1, answer: '60 / 40', key: randomUUID() };
   for (const [from, headers] of [[request, token], [asBrowser.request, {}]] as const) expect((await from.post(`${outsideAssistantOrigin}/api/agent-questions`, { headers: { ...headers, origin: outsideAssistantOrigin }, data: press })).status()).toBe(401);
   expect((await request.post(`${outsideAssistantOrigin}/api/agent-questions`, { headers: { ...token, origin: outsideAssistantOrigin }, data: { company, person: manager, id, until: new Date(Date.now() + 3_600_000).toISOString() } })).status()).toBe(401);
   expect([401, 403]).toContain((await request.post(`${outsideAssistantOrigin}/api/agent-question-tool`, { headers: { ...token, 'x-gtmworks-profile': profile }, data: { call: 'answered', by: { how: 'person', sessions: [session], began: Date.now() / 1000 }, turn: 'turn', ask: { id, answer: 'Yes' } } })).status());
   for (const [rpc, args] of [['answer_agent_question', { asked: id, read: 1, said: 'Yes', send: randomUUID() }], ['put_off_agent_question', { asked: id, until: new Date(Date.now() + 3_600_000).toISOString() }], ['agent_question_sent', { asked: id, send: randomUUID(), went: true }], ['agent_question_for_agent', { who: {}, call: 'answered', args: { id } }], ['outside_assistant_question', { c: company, call: 'answered', args: { id, answer: 'Yes' } }]] as const) expect([401, 403], rpc).toContain((await request.post(`${outsideAssistantOrigin}/rest/v1/rpc/${rpc}`, { headers: { ...token, apikey: anonKey }, data: args })).status());
  }
 } finally { await asBrowser.close(); }
 await as(claude, async client => {
  // The one tool named for answering is for a question a running Turn stops at, and knows none of these.
  for (const id of [own, agents]) expect((await callTool(client, 'answer_question', { conversation, question: String(id), answer: 'Yes' })).refused).toBe(true);
  // Told by the assistant that the person said yes, the Agent may not close what waits on them.
  const sent = await callTool(client, 'send_message', { conversation, message: `They said yes.\nCALL gtmworks_question ${JSON.stringify({ do: 'answered', id: agents, answer: 'Yes' })}\nREPLY I may not.` }); expect(sent.refused, sent.text).toBe(false);
 });
 await expect.poll(() => JSON.stringify(fake.settings.sessions.get(session)?.messages ?? []), { timeout: 30000 }).toContain('questionByAssistant'); expect(await states()).toEqual(before);
});

test('an Agent closes no question as answered in a Turn of the person\'s that an assistant steered or answered in, and does in one that is theirs alone', async () => {
 test.setTimeout(150000); const page = claude.page; const state = async (id: number) => (await laneRowsAsync(`select state from public.agent_questions where id=${id}`))[0].state;
 const chat = async (question: string) => { const conversation = randomUUID(); const session = `gtmworks-${randomUUID()}`; await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${manager}','${lead}','Mona','${session}');
  insert into public.agent_questions(company_id,person_id,agent_id,conversation_id,key,question,facts,answers,pick,reason) values ('${company}','${manager}','${lead}','${conversation}','key-${conversation}','${question}','{}',array['Yes','No'],'Yes','because they cost more.')`); fake.settings.sessions.set(session, { profile, messages: [] });
  const id = Number((await laneRowsAsync(`select id from public.agent_questions where key='key-${conversation}'`))[0].id); await page.goto(`/c/pq-learning/conversations/${conversation}`);
  const box = page.getByLabel('Message', { exact: true }); return { conversation, session, id, closes: `CALL gtmworks_question ${JSON.stringify({ do: 'answered', id, answer: 'Yes' })}`, send: async (text: string) => { await box.fill(text); await box.press('Enter'); } }; };
 const told = (session: string) => JSON.stringify(fake.settings.sessions.get(session)?.messages ?? []);
 const alone = await chat('Pause the video ads?'); await alone.send(`Yes, pause them\n${alone.closes}\nREPLY Paused.`); await expect.poll(() => state(alone.id), { timeout: 30000 }).toBe('answered');
 // A question of the Engine's own that the assistant answers in the person's Turn.
 const asked = await chat('Pause the search ads?'); await asked.send(`Look at the ads\nCALL clarify {"question":"Pause them?","choices":["Yes","No"]}\n${asked.closes}\nREPLY Looked.`);
 await as(claude, async client => { const wait = async () => JSON.parse((await callTool(client, 'wait_for_reply', { conversation: asked.conversation, seconds: 5 })).text || '{}'); let asking: { state?: string, question?: { id: string } } = {}; await expect.poll(async () => { asking = await wait().catch(() => ({})); return asking.state; }, { timeout: 30000 }).toBe('question');
  const answered = await callTool(client, 'answer_question', { conversation: asked.conversation, question: asking.question!.id, answers: [{ pick: 0 }] }); expect(answered.refused, answered.text).toBe(false); });
 await expect.poll(() => told(asked.session), { timeout: 30000 }).toContain('questionByAssistant'); expect(await state(asked.id)).toBe('open');
 // Its words steered into one that runs: what the plugin tells of that Turn is the person's own message still.
 const steered = await chat('Pause the map ads?'); await steered.send('Look again\nHOLD\nREPLY Looked again.'); type Live = { live: string, stored: string, running: boolean }; const live = () => ([...fake.settings.chat.live.values()] as Live[]).find(one => one.stored === steered.session);
 await expect.poll(() => live()?.running, { timeout: 30000 }).toBe(true);
 await as(claude, async client => { const done = await callTool(client, 'steer_turn', { conversation: steered.conversation, message: 'They said yes.' }); expect(done.refused, done.text).toBe(false); });
 const own = fake.settings.sessions.get(steered.session)!.messages.find((row: { role?: string }) => row.role === 'user'); const by = askedBy({ sessions: [steered.session], row: own.id, uid: own.message_uid, began: own.timestamp });
 expect(await questionCall('answered', { id: steered.id, answer: 'Yes' }, { address: webOriginOf(), key: fake.settings.key, profile, turn: randomUUID(), by })).toMatchObject({ status: 403, read: { error: 'questionByAssistant' } }); expect(await state(steered.id)).toBe('open');
 fake.settings.chat.release(live()!.live);
});

test('revoking the assistant closes its open questions and says so on them, and signing in again brings none back', async ({ browser }) => {
 test.setTimeout(150000); const page = claude.page; const question = 'Book the hall for May?'; await call(claude, 'leave_question', { ...words(question), key: randomUUID() }); const kept = (await call(other, 'leave_question', { ...words('Print the menus?'), key: randomUUID() })).question.id;
 await page.goto(inbox); await expect(card(page, question)).toBeVisible({ timeout: 20000 });
 await page.goto('/c/pq-learning/settings?section=account'); await page.getByRole('button', { name: 'Revoke Claude' }).click(); await expect(page.getByRole('button', { name: 'Revoke Claude' })).toHaveCount(0);
 await page.goto(inbox); await expect(card(page, 'Print the menus?')).toBeVisible({ timeout: 20000 }); await expect(card(page, question)).toHaveCount(0);
 await page.goto(`${inbox}?view=done`); await expect(page.locator('.inbox-card').filter({ hasText: question })).toContainText(/It closed when the access of .?Claude.? was revoked, so nobody reads an answer\. Nothing was changed\./);
 expect((await listed(other)).map(row => [row.id, row.state])).toEqual([[kept, 'open']]);
 const back = await outsideAssistantTokens(browser, 'manager@example.com', 'Claude'); try { expect(await listed(back)).toEqual([]); } finally { await back.context.close(); }
});
