import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { test, expect, freshSeed, laneRowsAsync, laneRunAsync } from './fresh-seed';
import { heldCall } from './held-call.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { connectOutsideAssistant, outsideAssistantAuth, outsideAssistantOrigin, outsideAssistantTokens } from './outside-assistant';

// #2134 to #2136 (ADR 0051): the /mcp seam, end to end. A real MCP client from the SDK, with an Outside assistant's own
// token, talks to the lane's real web server. It lists the Member's Companies and the Agents picked for them in one
// Company, starts a Conversation and sends in it, reads its messages with their Steps, and sees its own mark in the
// browser and one Activity log row per message; it reads an Agent's Team chat and writes in it under the person's name, the
// head carrying the assistant's, drawn in the browser as the mark with one Activity log row each (#2137); an Agent not picked for them, another person's Conversation and a Viewer
// writing are refused. A Company they left is gone on the next call, the connection renews through its refresh token for
// 30 days, and a revoked grant refuses the next call with the OAuth error that makes a client sign in again. The Turn's own
// acts (#2136): the reply is waited for (still working, then the reply and the file the Agent sent, fetched with the token),
// a Permission request is answered and the Turn goes on, a question is answered with a pick, a steer lands with the
// assistant's mark, a stop stops the Turn, and each act is one Activity log row with `via`.
const company = '10000000-0000-0000-0000-000000000001';
const aleem = '10000000-0000-0000-0000-000000000003';
const person = '20000000-0000-0000-0000-000000000005';
const manager = '20000000-0000-0000-0000-000000000002';
const lead = 'a1384000-0000-4000-8000-000000000001';
const nour = 'a1384000-0000-4000-8000-000000000002';
const leadProfile = `co-${company.replaceAll('-', '')}`;
const pdf = '%PDF the plan';
const hidden = 'a1384000-0000-4000-8000-000000000003';
// An Agent that is not the Company's main one runs on the profile its id names (public.agent_engine_profile).
const nourProfile = `ag-${nour.replaceAll('-', '')}`;
const hiddenProfile = `ag-${hidden.replaceAll('-', '')}`;
const viewerPerson = '20000000-0000-0000-0000-000000000004';
const engineText = async (conversation: string) => {
 const [held] = (await read(`select hermes_session_id from public.conversations where id='${conversation}'`)) as Array<{ hermes_session_id: string | null }>;
 return { session: held?.hermes_session_id || '', rows: ((fake.settings.sessions.get(held?.hermes_session_id || '')?.messages || []) as Array<{ role: string; content: string; display_kind?: string; display_content?: string }>) };
};
const query = (sql: string) => laneRunAsync(sql);
/** The rows one SQL query reads, without blocking this process, so the fake Engine it hosts goes on answering (#2659). */
const read = (sql: string) => laneRowsAsync(sql) as Promise<unknown[]>;

let fake: Awaited<ReturnType<typeof laneHermes>>;
let flow: Awaited<ReturnType<typeof outsideAssistantTokens>>;
let current = '';
test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({ browser }, testInfo) => {
 test.setTimeout(120000);
 freshSeed(testInfo);
 fake = await laneHermes();
 // The main Agent every Member sees, the Agent picked for multi, and one picked for nobody.
 await query(`insert into public.hermes_agents(id,company_id,name,is_default,profile) values
  ('${lead}','${company}','Lead',true,'co-${company.replaceAll('-','')}'),
  ('${nour}','${company}','Nour',false,'${nourProfile}'),
  ('${hidden}','${company}','Hidden',false,'${hiddenProfile}');
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${person}','${nour}');
  insert into public.company_profiles(company_id,profile,tools_confirmed)
   select id,'co-${company.replaceAll('-','')}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  update public.people set language='en' where id in ('${person}','${manager}');`);
 // The Conversations' Turns run on the fake Engine's own profile of each Agent; it answers with the Turn's first line, so
 // the tests read back what the Agent saw at its head.
 // Each profile's description is the About list_agents answers (#2104, #2317): the Engine's, never a column of gtmworks's.
 for (const [profile, description] of [[`co-${company.replaceAll('-', '')}`, 'General'], [nourProfile, 'Writes the posts.']]) {
  fake.settings.profiles.set(profile, { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: {}, credentials: {}, description, description_auto: false });
 }
 // It answers with the Turn's first line, so the tests read back what the Agent saw at its head; a Turn asked for the report
 // answers with the file it made, named by a MEDIA line in the Agent's own work folder.
 fake.settings.reply = (text: string) => text.includes('SEND THE REPORT') ? `Here is the report.\nMEDIA:/work/${leadProfile}/report.pdf` : text.split('\n')[0] ?? '';
 fake.settings.files.set(`/opt/data/work/${leadProfile}`, [{ name: 'report.pdf', size: pdf.length }]);
 fake.settings.fileBytes.set(`/opt/data/work/${leadProfile}/report.pdf`, { body: pdf, type: 'application/pdf' });
 flow = await outsideAssistantTokens(browser, 'multi@example.com', 'Claude');
 current = flow.tokens.access_token;
});
test.afterAll(async () => { await flow?.context.close(); await fake?.close(); });

/** One tool's answer, as the JSON its text carries. */
async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
 const result = await client.callTool({ name, arguments: args });
 const text = (result.content as Array<{ type: string; text?: string }>).find(part => part.type === 'text')?.text || '';
 expect(result.isError, text).toBeFalsy();
 return JSON.parse(text);
}

/** One tool's refusal, as the plain reason its text carries. */
async function refused(client: Client, name: string, args: Record<string, unknown> = {}) {
 const result = await client.callTool({ name, arguments: args });
 expect(result.isError).toBe(true);
 return (result.content as Array<{ type: string; text?: string }>).find(part => part.type === 'text')?.text || '';
}

test('the tools list the Member\'s Companies and the Agents picked for them, and one not picked is absent', async () => {
 const client = await connectOutsideAssistant(current);
 try {
  expect((await client.listTools()).tools.map(tool => tool.name).sort()).toEqual(['answer_permission', 'answer_question', 'change_card', 'change_question', 'comment_card', 'continue_card', 'get_file', 'get_screen_note_picture', 'leave_question', 'list_agents', 'list_boards', 'list_companies', 'list_conversations', 'list_questions', 'list_screen_notes', 'make_card', 'move_card', 'pass_card', 'read_activity_log', 'read_board', 'read_card', 'read_messages', 'read_team_chat', 'send_back_card', 'send_message', 'send_team_chat', 'set_screen_note_state', 'start_conversation', 'steer_turn', 'stop_card', 'stop_turn', 'wait_for_reply', 'withdraw_question']);
  expect(await call(client, 'list_companies')).toEqual({ companies: [{ slug: 'aleem', name: 'Aleem' }, { slug: 'rs-learning', name: 'RS Learning' }] });
  expect(await call(client, 'list_agents', { company: 'rs-learning' })).toEqual({ agents: [{ id: lead, name: 'Lead', about: 'General' }, { id: nour, name: 'Nour', about: 'Writes the posts.' }] });
  // The Contributor is not a Member of R&S Consultations, so that Company is refused.
  expect((await client.callTool({ name: 'list_agents', arguments: { company: 'rs-consultations' } })).isError).toBe(true);
 } finally { await client.close(); }
});

test('a Company the Member left is gone on the next call', async () => {
 await query(`update public.members set removed_at=now() where company_id='${aleem}' and person_id='${person}'`);
 const client = await connectOutsideAssistant(current);
 try {
  expect(await call(client, 'list_companies')).toEqual({ companies: [{ slug: 'rs-learning', name: 'RS Learning' }] });
  expect((await client.callTool({ name: 'list_agents', arguments: { company: 'aleem' } })).isError).toBe(true);
 } finally { await client.close(); }
});

test('a Conversation is started, sent in and read with its Steps, the mark is drawn in the browser, and each message is one Activity log row', async ({ page }) => {
 test.setTimeout(150000);
 const client = await connectOutsideAssistant(current);
 let conversation = '';
 try {
  const started = await call(client, 'start_conversation', { company: 'rs-learning', agent: lead, message: 'CALL skills_list {}\nWrite the launch post.' });
  conversation = started.conversation;
  expect(typeof conversation).toBe('string');
  // The Engine plays the Turn; the tools read it back as the browser does, the person's message carrying its assistant.
  await expect.poll(async () => {
   const result = await client.callTool({ name: 'read_messages', arguments: { conversation, limit: 50 } });
   if (result.isError) return false;
   const body = JSON.parse((result.content as Array<{ type: string; text?: string }>).find(part => part.type === 'text')?.text || '{}');
   return (body.messages || []).some((message: { author: string }) => message.author === 'agent');
  }, { timeout: 30000 }).toBe(true);
  const settled = await call(client, 'read_messages', { conversation });
  const mine = settled.messages.find((message: { author: string }) => message.author === 'person');
  expect(mine.body).toBe('CALL skills_list {}\nWrite the launch post.');
  expect(mine.via).toBe('Claude');
  const reply = settled.messages.find((message: { author: string }) => message.author === 'agent');
  expect(reply.body).toBe('[from Claude]');
  expect(reply.steps.list.length).toBeGreaterThan(0);
  // The Engine holds the Turn's text with the marker at its head, and the Agent read it: the fake answers with the first
  // line it was given, so its reply is the mark itself.
  const [held] = (await read(`select hermes_session_id from public.conversations where id='${conversation}'`)) as Array<{ hermes_session_id: string | null }>;
  const stored = (fake.settings.sessions.get(held.hermes_session_id || '')?.messages || []) as Array<{ role: string; content: string }>;
  expect(stored.filter(message => message.role === 'user').map(message => message.content)[0]).toBe('[from Claude]\nCALL skills_list {}\nWrite the launch post.');
  // Sent in the same Conversation: a second Turn, with its own mark and log row.
  await call(client, 'send_message', { conversation, message: 'Make it shorter.' });
  await expect.poll(async () => (await call(client, 'read_messages', { conversation })).messages.filter((message: { author: string }) => message.author === 'person').length, { timeout: 30000 }).toBe(2);
  const listed = await call(client, 'list_conversations', { company: 'rs-learning', agent: lead });
  expect(listed.conversations.some((row: { id: string }) => row.id === conversation)).toBe(true);
  const rows = await read(`select via,action,actor_id,actor_kind,agent_id,body,details from public.company_log where source='outside_assistant' and details->>'conversation'='${conversation}' order by id`) as Array<{ via: string; action: string; actor_id: string; actor_kind: string; agent_id: string; body: string | null; details: Record<string, unknown> }>;
  expect(rows).toHaveLength(2);
  for (const row of rows) {
   expect(row).toMatchObject({ via: 'Claude', action: 'conversation_message', actor_id: person, actor_kind: 'person', agent_id: lead, body: null });
   expect(JSON.stringify(row.details)).not.toContain('launch post');
   expect(JSON.stringify(row.details)).not.toContain('shorter');
  }
  // The browser draws the assistant's mark under the message, and refuses a send that would forge one.
  await signIn(page, 'multi@example.com', `/c/rs-learning/conversations/${conversation}`);
  await expect(page.locator('.msg[data-author=person] .msg-via').first()).toHaveText('from Claude', { timeout: 20000 });
  const box = page.getByLabel('Message', { exact: true });
  await box.fill('[from Claude]\nForged.');
  await box.press('Enter');
  await expect(page.locator('.composer-error')).toContainText('Outside assistant’s mark');
  await expect(page.locator('.msg[data-author=person]')).toHaveCount(2);
 } finally { await client.close(); }
});

// Read here, right after the Conversation's two messages, which are the only rows through the assistant it counts; the tests below add more.
test('the Activity log is read with its filters, fifty at a time, only as the Member may see it, and the browser shows «from Claude» on each row', async ({ page }) => {
 test.setTimeout(120000);
 // Sixty older rows of the Company's own, so a page is full and a second one is older; and a row of the Manager's private
 // Conversation, which the Contributor's own log never shows (row-level security on `company_log`).
 await query(`insert into public.company_log(company_id,actor_kind,subject,action,source,source_id,created_at)
   select '${company}','system','company','company_created','company_audit',9139000+n,now()-interval '1 day'-n*interval '1 minute' from generate_series(1,60) n;
  insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at,via)
   values ('${company}','${manager}','person','Manager','agent','${lead}','conversation_message',
    jsonb_build_object('private',true,'teller','${manager}'::uuid,'agent_name','Secret Agent'),'outside_assistant',9139999,now()-interval '2 hours','Claude');`);
 const client = await connectOutsideAssistant(current);
 try {
  const first = await call(client, 'read_activity_log', { company: 'rs-learning' });
  expect(first.entries).toHaveLength(50);
  expect(first.hasMore).toBe(true);
  expect(typeof first.next).toBe('string');
  // The assistant's own two messages lead, newest first, each naming the person and the assistant, never the words.
  const marked = first.entries.filter((entry: { via: string | null }) => entry.via);
  expect(marked).toHaveLength(2);
  expect(marked.map((entry: { via: string; act: string; who: { id: string; name: string } }) => [entry.via, entry.act, entry.who.id])).toEqual([['Claude', 'sent a message to Lead', person], ['Claude', 'sent a message to Lead', person]]);
  expect(first.entries.slice(0, 2).every((entry: { via: string | null }) => entry.via === 'Claude')).toBe(true);
  expect(JSON.stringify(first)).not.toContain('launch post');
  expect(JSON.stringify(first)).not.toContain('Secret Agent');
  // The second page is the rows older than the first, with none repeated and the Manager's private row still unseen.
  const second = await call(client, 'read_activity_log', { company: 'rs-learning', before: first.next });
  expect(second.entries.length).toBeGreaterThan(0);
  const ids = [...first.entries, ...second.entries].map((entry: { id: number }) => entry.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(Math.min(...first.entries.map((entry: { id: number; at: string }) => Date.parse(entry.at)))).toBeGreaterThanOrEqual(Math.max(...second.entries.map((entry: { at: string }) => Date.parse(entry.at))));
  expect(JSON.stringify(second)).not.toContain('Secret Agent');
  expect(first.count).toBe(second.count);
  // The browser's filters: one person's acts, one Agent's, gtmworks's own.
  const mine = await call(client, 'read_activity_log', { company: 'rs-learning', who: `p:${person}` });
  expect(mine.entries.length).toBeGreaterThanOrEqual(2);
  expect(mine.entries.every((entry: { who: { id: string } }) => entry.who.id === person)).toBe(true);
  // An Agent's filter names the doer, as a person's does (#3284): Lead's own acts, never the assistant's two messages to it.
  const byLead = await call(client, 'read_activity_log', { company: 'rs-learning', who: `a:${lead}` });
  expect(byLead.entries.every((entry: { who: { kind: string; id: string } }) => entry.who.kind === 'agent' && entry.who.id === lead)).toBe(true);
  expect(byLead.entries.filter((entry: { via: string | null }) => entry.via)).toHaveLength(0);
  // Everything about an Agent (t:) reads the acts made to it too: the assistant's two messages to Lead, and no system row.
  const aboutLead = await call(client, 'read_activity_log', { company: 'rs-learning', who: `t:${lead}` });
  expect(aboutLead.entries.filter((entry: { via: string | null }) => entry.via)).toHaveLength(2);
  expect(aboutLead.entries.some((entry: { who: { kind: string } }) => entry.who.kind === 'system')).toBe(false);
  const system = await call(client, 'read_activity_log', { company: 'rs-learning', who: 's' });
  expect(system.entries.every((entry: { who: { kind: string } }) => entry.who.kind === 'system')).toBe(true);
  expect(system.entries.some((entry: { via: string | null }) => entry.via)).toBe(false);
  // A cursor no call answered, and a Company the Member left, are refused with a reason.
  expect(await refused(client, 'read_activity_log', { company: 'rs-learning', before: 'yesterday' })).toContain('cursor');
  expect(await refused(client, 'read_activity_log', { company: 'aleem' })).toContain('not a Member');
 } finally { await client.close(); }
 // The Activity log screen names the assistant on each of those rows (#2139).
 await signIn(page, 'multi@example.com', '/c/rs-learning/log');
 await expect(page.locator('.lg-via')).toHaveCount(2);
 await expect(page.locator('.lg-via').first()).toHaveText('from Claude');
 await expect(page.locator('.lg-row', { has: page.locator('.lg-via') }).first()).toContainText('sent a message to Lead');
 // The metric (docs/outside-assistant-metric.md, vault decision 0154) counts the same rows per week: the assistant's two
 // messages and the Manager's, not the filler rows, and the Contributor's two come from one person.
 const doc = readFileSync('docs/outside-assistant-metric.md', 'utf8');
 const metric = /```sql\n([\s\S]*?)```/.exec(doc)?.[1];
 expect(metric, 'the metric document holds its query').toBeTruthy();
 const weeks = (await read(metric!.trim().replace(/;\s*$/, ''))) as Array<{ acts: number; people: number }>;
 expect(weeks.reduce((sum, week) => sum + week.acts, 0)).toBe(3);
 expect(weeks.every(week => week.people >= 1)).toBe(true);
});

test('an Agent\'s Team chat is read and written in under the Member\'s name, the assistant\'s mark is drawn in the browser, and each message is one Activity log row', async ({ page }) => {
 test.setTimeout(150000);
 const client = await connectOutsideAssistant(current);
 try {
  const [me] = (await read(`select name from public.people where id='${person}'`)) as Array<{ name: string }>;
  const sent = await call(client, 'send_team_chat', { company: 'rs-learning', agent: nour, message: 'Draft the launch post.' });
  expect(typeof sent.run).toBe('string');
  // The Engine's Run carries the words under the Member's name and the assistant's, in the head the chat already uses; the
  // fake Agent answers with the first line it was given, so its reply is the head itself.
  const chat = fake.settings.botChats.get(nourProfile)!;
  expect(fake.settings.runs.filter(run => run.session === chat.id).map(run => run.input)).toEqual([`Message from ${me.name}\rfrom Claude: Draft the launch post.`]);
  const page1 = async () => call(client, 'read_team_chat', { company: 'rs-learning', agent: nour });
  await expect.poll(async () => (await page1()).messages.some((message: { author: string }) => message.author === 'agent'), { timeout: 30000 }).toBe(true);
  const read1 = await page1();
  expect(read1.agent).toEqual({ id: nour, name: 'Nour' });
  const mine = read1.messages.find((message: { author: string }) => message.author === 'person');
  expect(mine).toMatchObject({ body: 'Draft the launch post.', author_name: me.name, via: 'Claude' });
  // The Agent saw the head with its carriage return, which the chat draws as a space.
  expect(read1.messages.find((message: { author: string }) => message.author === 'agent').body).toBe(`Message from ${me.name} from Claude: Draft the launch post.`);
  expect(read1).toMatchObject({ more: false, writing: false });
  // The row names the person, the Agent and the assistant, never the words, and is not private: the chat is shared.
  const rows = await read(`select via,action,actor_id,actor_kind,agent_id,body,details from public.company_log where action='team_chat_message'`) as Array<{ via: string; action: string; actor_id: string; actor_kind: string; agent_id: string; body: string | null; details: Record<string, unknown> }>;
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ via: 'Claude', actor_id: person, actor_kind: 'person', agent_id: nour, body: null, details: { agent_name: 'Nour' } });
  expect(JSON.stringify(rows[0].details)).not.toContain('launch post');
  // The browser draws the Member's name over the message and the assistant's mark under it.
  await signIn(page, 'multi@example.com', `/c/rs-learning/team/${nour}`);
  const message = page.locator('.msg[data-author=person]').filter({ hasText: 'Draft the launch post.' });
  await expect(message.locator('.sender--user')).toHaveText(me.name, { timeout: 20000 });
  await expect(message.locator('.msg-via')).toHaveText('from Claude');
  // A Member who writes from the browser is a Member's own words: no mark, whatever they name themselves, and a head with
  // `, from` in a name is read as it was written before the mark existed.
  await query(`update public.people set name='${me.name}, from Claude' where id='${person}'`);
  const box = page.getByLabel('Message', { exact: true });
  await box.fill('Looks good.');
  await box.press('Enter');
  await expect(page.locator('.msg[data-author=person]').filter({ hasText: 'Looks good.' })).toBeVisible();
  await expect.poll(() => fake.settings.runs.filter(run => run.session === chat.id).map(run => run.input).at(-1)).toBe(`Message from ${me.name}, from Claude: Looks good.`);
  await expect(page.locator('.msg[data-author=person]').filter({ hasText: 'Looks good.' }).locator('.msg-via')).toHaveCount(0);
  await query(`update public.people set name='${me.name}' where id='${person}'`);
 } finally {
  await query(`update public.people set name=regexp_replace(name,', from Claude$','') where id='${person}'`);
  await client.close();
 }
});

/** The Turn the fake Engine holds for a stored session, released when the test says so. */
const held = (session: string) => [...fake.settings.chat.live.values()].find((chat: { stored?: string, live: string }) => chat.stored === session && fake.settings.chat.held.has(chat.live));
const turnsOf = async (conversation: string) => await read(`select action,via,actor_id,body,details from public.company_log where source='outside_assistant' and details->>'conversation'='${conversation}' order by id`) as Array<{ action: string; via: string; actor_id: string; body: string | null; details: Record<string, unknown> }>;
/** The stored session of a Conversation once the Engine opened it. */
const sessionOf = async (conversation: string) => {
 await expect.poll(async () => (await engineText(conversation)).session, { timeout: 30000 }).not.toBe('');
 return (await engineText(conversation)).session;
};

test('a Turn that hands work to a background sub-agent is waited for to the Agent\'s answer to its result, not its interim line (#3400)', async () => {
 test.setTimeout(150000);
 const client = await connectOutsideAssistant(current);
 try {
  const goal = 'Critic pass on the draft';
  const context = ['CALL read_file {"path":"draft"}', 'DELAY 1', 'REPLY The draft reads well.'].join('\n');
  const started = await call(client, 'start_conversation', { company: 'rs-learning', agent: lead, message: `Have the critic read the draft\nCALL delegate_task ${JSON.stringify({ goal, context })}\nREPLY The critic is reading it.` });
  const conversation = started.conversation as string;
  const chat = fake.settings.chat as unknown as { held: Map<string, () => void>; release: (id: string) => boolean; subagents: Map<string, { goal: string }> };
  await expect.poll(() => [...chat.subagents].find(([, sub]) => sub.goal === goal)?.[0] ?? '', { timeout: 30000 }).not.toBe('');
  const sub = [...chat.subagents].find(([, sub]) => sub.goal === goal)![0];
  await expect.poll(() => chat.held.has(sub), { timeout: 30000 }).toBe(true);
  // The Turn ended at its interim line while the sub-agent works: the wait answers still working, never that line as the reply.
  const working = await call(client, 'wait_for_reply', { conversation, seconds: 3 });
  expect(working.state).toBe('working');
  expect(working.reply).toBeUndefined();
  // The Engine answers the sub-agent's result in a Turn of its own: that answer is the reply of the person's Turn. The sub-agent
  // goes on while the wait is under way, so the one wait follows that Turn to its end.
  const waiting = call(client, 'wait_for_reply', { conversation, seconds: 30 });
  chat.release(sub);
  const done = await waiting;
  expect(done).toMatchObject({ state: 'ended', outcome: 'done' });
  expect(done.reply.body).toBe('The draft reads well. (status=completed) ---');
  expect(done.note).toBeUndefined();
  // read_messages draws the person's message and the Agent's answer, and no row of the Engine's result as the person's.
  const page = await call(client, 'read_messages', { conversation });
  const said = page.messages.filter((message: { author: string }) => message.author === 'person' || message.author === 'agent').map((message: { author: string; body: string }) => `${message.author}: ${message.body.split('\n')[0]}`);
  expect(said).toEqual(['person: Have the critic read the draft', 'agent: The critic is reading it.', 'agent: The draft reads well. (status=completed) ---']);
 } finally {
  await client.close();
 }
});

test('a Conversation whose sub-agent\'s row lost its mark is read as its own: its messages and the Agent\'s reply, on the page and to the assistant (#3534, #3400)', async ({ page }) => {
 test.setTimeout(150000);
 const client = await connectOutsideAssistant(current);
 const chat = fake.settings.chat as unknown as { markless: boolean; subagents: Map<string, { goal: string }> };
 // As on the live install: the sub-agent's row lost the Engine's _delegate_from mark, so the Engine's own read of the
 // Conversation's session resolves forward into the sub-agent's. gtmworks reads it with its plugin, which never does.
 chat.markless = true;
 try {
  const goal = 'Second critic pass';
  const started = await call(client, 'start_conversation', { company: 'rs-learning', agent: lead, message: `Have the critic read it again\nCALL delegate_task ${JSON.stringify({ goal, context: 'REPLY Still reads well.' })}\nREPLY The critic is on it.` });
  const conversation = started.conversation as string;
  const session = await sessionOf(conversation);
  // The sub-agent wrote its own rows under the Conversation's session, with no mark.
  await expect.poll(() => (fake.settings.sessions.get(session)?.messages as Array<{ display_kind?: string }> | undefined)?.some(row => row.display_kind === 'async_delegation_complete') ?? false, { timeout: 30000 }).toBe(true);
  const child = [...fake.settings.sessions].find(([, row]) => (row as { source?: string }).source === 'subagent' && (row as { parent_session_id?: string }).parent_session_id === session);
  expect(child).toBeTruthy();
  expect((child![1] as { delegate_from?: string }).delegate_from).toBeUndefined();
  // The Conversation's history before this Turn spans a second page (50 rows a page): 30 earlier exchanges, older than it.
  const own = fake.settings.sessions.get(session) as { messages: Array<Record<string, unknown>> };
  const earlier = Array.from({ length: 30 }, (_, at) => [
   { id: 900000 + at * 2, role: 'user', content: `Earlier question ${at}`, timestamp: 1000 + at * 2 },
   { id: 900001 + at * 2, role: 'assistant', content: `Earlier answer ${at}`, timestamp: 1001 + at * 2 },
  ]).flat();
  own.messages.unshift(...earlier);
  // wait_for_reply answers the Agent's reply to the sub-agent's result, from the Conversation's own session.
  const done = await call(client, 'wait_for_reply', { conversation, seconds: 30 });
  expect(done).toMatchObject({ state: 'ended', outcome: 'done' });
  expect(done.reply.body).toBe('Still reads well. (status=completed) ---');
  // read_messages reads the Conversation's own messages on both pages, in order and each once: the earlier exchanges, then
  // the person's, the Agent's words and its reply, and never the sub-agent's goal as the person's words.
  const newest = await call(client, 'read_messages', { conversation });
  expect(newest.hasMore).toBe(true);
  const older = await call(client, 'read_messages', { conversation, offset: newest.nextOffset });
  expect(older.hasMore).toBe(false);
  const both = [...older.messages, ...newest.messages] as Array<{ id: number; author: string; body: string }>;
  expect(new Set(both.map(message => message.id)).size).toBe(both.length);
  const said = both.filter(message => message.author === 'person' || message.author === 'agent').map(message => `${message.author}: ${message.body.split('\n')[0]}`);
  expect(said).toEqual([
   ...Array.from({ length: 30 }, (_, at) => [`person: Earlier question ${at}`, `agent: Earlier answer ${at}`]).flat(),
   'person: Have the critic read it again', 'agent: The critic is on it.', 'agent: Still reads well. (status=completed) ---',
  ]);
  const childWords = ((child![1] as { messages: Array<{ content: unknown }> }).messages).map(row => String(row.content)).filter(Boolean);
  expect(childWords.length).toBeGreaterThan(0);
  expect(both.filter(message => childWords.includes(message.body))).toEqual([]);
  // The Conversation's page draws the same: the person's message and the Agent's reply, no could-not-be-read state.
  await signIn(page, 'multi@example.com', `/c/rs-learning/conversations/${conversation}`);
  await expect(page.locator('.msg[data-author=person]').last()).toContainText('Have the critic read it again', { timeout: 20000 });
  await expect(page.locator('.msg[data-author=agent]').last()).toContainText('Still reads well.');
  await expect(page.locator('.msg[data-author=person]').filter({ hasText: 'Have the critic read it again' })).toHaveCount(1);
  await expect(page.locator('.msg[data-author=person]').filter({ hasText: 'Earlier question 29' })).toHaveCount(1);
 } finally {
  chat.markless = false;
  await client.close();
 }
});

test('a Conversation whose sub-agent\'s session the Engine reads in its place is never answered as that session (#3400)', async () => {
 test.setTimeout(150000);
 const client = await connectOutsideAssistant(current);
 const chat = fake.settings.chat as unknown as { markless: boolean };
 // The guard behind the plugin's read (#3447): had the read walked as the Engine's does, the sub-agent's rows are never
 // the Conversation's.
 chat.markless = true;
 fake.settings.pluginReadStrays = true;
 try {
  const goal = 'Third critic pass';
  const started = await call(client, 'start_conversation', { company: 'rs-learning', agent: lead, message: `Have the critic read it once more\nCALL delegate_task ${JSON.stringify({ goal, context: 'REPLY Reads well still.' })}\nREPLY The critic is on it again.` });
  const conversation = started.conversation as string;
  const session = await sessionOf(conversation);
  await expect.poll(() => (fake.settings.sessions.get(session)?.messages as Array<{ display_kind?: string }> | undefined)?.some(row => row.display_kind === 'async_delegation_complete') ?? false, { timeout: 30000 }).toBe(true);
  const result = await client.callTool({ name: 'read_messages', arguments: { conversation } });
  const words = (result.content as Array<{ type: string; text?: string }>).find(part => part.type === 'text')?.text || '';
  expect(result.isError, words).toBe(true);
  expect(words).not.toContain(goal);
  expect(words).not.toContain('Reads well still.');
  const waited = await client.callTool({ name: 'wait_for_reply', arguments: { conversation, seconds: 5 } });
  const waitedWords = (waited.content as Array<{ type: string; text?: string }>).find(part => part.type === 'text')?.text || '';
  expect(waitedWords).not.toContain('Reads well still.');
  expect(waitedWords).not.toContain(goal);
 } finally {
  chat.markless = false;
  fake.settings.pluginReadStrays = false;
  await client.close();
 }
});

test('a reply is waited for: still working at the limit, then the reply with the file the Agent sent, fetched with the token', async () => {
 test.setTimeout(150000);
 const client = await connectOutsideAssistant(current);
 try {
  const started = await call(client, 'start_conversation', { company: 'rs-learning', agent: lead, message: 'DELAY 1\nSEND THE REPORT' });
  const conversation = started.conversation as string;
  const session = await sessionOf(conversation);
  await expect.poll(() => !!held(session), { timeout: 30000 }).toBe(true);
  // The Turn is held on the Engine: the wait answers "still working" at its limit, with what to call next.
  const working = await call(client, 'wait_for_reply', { conversation, seconds: 1 });
  expect(working.state).toBe('working');
  expect(working.run).toBe(started.run);
  expect(working.next).toContain('wait_for_reply');
  fake.settings.chat.release(held(session).live);
  const done = await call(client, 'wait_for_reply', { conversation, seconds: 30 });
  expect(done.state).toBe('ended');
  expect(done.reply.body).toBe('Here is the report.');
  expect(done.reply.files).toHaveLength(1);
  expect(done.reply.files[0]).toMatchObject({ name: 'report.pdf', uri: expect.stringMatching(/^gtmworks:\/\/conversation\/.+\/file\//) });
  // Once the Turn is over, a wait answers the reply at once, and a page read names the same file by its address.
  expect((await call(client, 'wait_for_reply', { conversation, seconds: 1 })).reply.body).toBe('Here is the report.');
  const page = await call(client, 'read_messages', { conversation });
  const reply = page.messages.find((message: { author: string }) => message.author === 'agent');
  expect(reply.files.map((file: { uri: string }) => file.uri)).toEqual([done.reply.files[0].uri]);
  // The file comes through the token, as embedded content, with its own bytes; the same address reads as a resource.
  const fetched = await client.callTool({ name: 'get_file', arguments: { conversation, file: done.reply.files[0].key } });
  expect(fetched.isError).toBeFalsy();
  const embedded = (fetched.content as Array<{ type: string; resource?: { uri: string; mimeType?: string; blob?: string } }>).find(part => part.type === 'resource');
  // The type is the one the browser's own file route serves it as: a picture by its name, anything else as plain bytes.
  expect(embedded?.resource?.mimeType).toBe('application/octet-stream');
  expect(Buffer.from(embedded?.resource?.blob || '', 'base64').toString()).toBe(pdf);
  const resource = await client.readResource({ uri: done.reply.files[0].uri });
  expect(Buffer.from((resource.contents[0] as { blob: string }).blob, 'base64').toString()).toBe(pdf);
  expect(await refused(client, 'get_file', { conversation, file: 'f999-0' })).toContain('not found');
 } finally { await client.close(); }
});

test('a Permission request is answered and the Turn goes on, once, with a choice the Role may not send refused, and one Activity log row with via', async () => {
 test.setTimeout(150000);
 fake.settings.chat.tools.set('publish', { approval: () => ({ command: 'publish the post', description: 'Publish to the page', pattern_key: `publish:${randomUUID()}` }), run: () => ({ published: true }) });
 const client = await connectOutsideAssistant(current);
 try {
  const started = await call(client, 'start_conversation', { company: 'rs-learning', agent: lead, message: 'CALL publish {}\nREPLY Published' });
  const conversation = started.conversation as string;
  const asking = await call(client, 'wait_for_reply', { conversation, seconds: 30 });
  expect(asking).toMatchObject({ state: 'permission', permission: { description: 'Publish to the page', command: 'publish the post' } });
  // The Contributor's Role never sends "always": the request offers what it may.
  expect(asking.permission.choices).toEqual(['once', 'session', 'deny']);
  expect(asking.next).toContain('answer_permission');
  expect(await refused(client, 'answer_permission', { conversation, permission: asking.permission.id, choice: 'always' })).toContain('Role may not choose');
  // The request is still waiting after the refusal, and the choice that is allowed lets the Turn go on.
  expect((await call(client, 'wait_for_reply', { conversation, seconds: 2 })).state).toBe('permission');
  expect(await call(client, 'answer_permission', { conversation, permission: asking.permission.id, choice: 'once' })).toMatchObject({ decided: 'once', first: true });
  const done = await call(client, 'wait_for_reply', { conversation, seconds: 30 });
  expect(done).toMatchObject({ state: 'ended', reply: { body: 'Published' } });
  // Answered once only: a second answer finds nothing waiting.
  expect(await refused(client, 'answer_permission', { conversation, permission: asking.permission.id, choice: 'deny' })).toContain('no longer waiting');
  const rows = (await turnsOf(conversation)).filter(row => row.action === 'conversation_permission');
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ via: 'Claude', actor_id: person, body: null, details: expect.objectContaining({ choice: 'once' }) });
  expect(JSON.stringify(rows[0].details)).not.toContain('publish the post');
 } finally { await client.close(); }
});

// #5144: the Engine's own text of an App's call stops at 600 characters; the assistant reads the change past it.
test('a permission request for an App\'s tool gives the assistant the whole call past the Engine\'s cut', async () => {
 test.setTimeout(150000);
 fake.settings.chat.tools.set('mcp__meta_ads__update', { approval: () => heldCall('mcp__meta_ads__update', { advertiser_request: 'It spends with no result. '.repeat(40), fields: { status: 'PAUSED' } }), run: () => ({ updated: true }) });
 const client = await connectOutsideAssistant(current);
 try {
  const started = await call(client, 'start_conversation', { company: 'rs-learning', agent: lead, message: 'CALL mcp__meta_ads__update {}\nREPLY Paused' });
  const conversation = started.conversation as string;
  const asking = await call(client, 'wait_for_reply', { conversation, seconds: 30 });
  expect(asking).toMatchObject({ state: 'permission', permission: { description: 'Meta Ads: update' } });
  expect(asking.permission.command).toContain('fields: {"status":"PAUSED"}');
  expect(asking.next).not.toContain('not shown');
  expect(await call(client, 'answer_permission', { conversation, permission: asking.permission.id, choice: 'once' })).toMatchObject({ decided: 'once' });
  expect(await call(client, 'wait_for_reply', { conversation, seconds: 30 })).toMatchObject({ state: 'ended', reply: { body: 'Paused' } });
 } finally { await client.close(); }
});

test('a question the Agent asks is answered with a pick, and the Turn goes on with the Engine reading the choice\'s own words', async () => {
 test.setTimeout(150000);
 const client = await connectOutsideAssistant(current);
 try {
  const started = await call(client, 'start_conversation', { company: 'rs-learning', agent: lead, message: 'CALL clarify {"question":"Which angle first?","choices":["Graduates","Excel and Odoo"]}\nREPLY Angle chosen' });
  const conversation = started.conversation as string;
  const asking = await call(client, 'wait_for_reply', { conversation, seconds: 30 });
  expect(asking).toMatchObject({ state: 'question', question: { parts: [{ text: 'Which angle first?', choices: ['Graduates', 'Excel and Odoo'], multiple: false }] } });
  expect(asking.next).toContain('answer_question');
  // An answer that fits no choice is refused before anything is sent.
  expect(await refused(client, 'answer_question', { conversation, question: asking.question.id, answers: [{ pick: 3 }] })).toContain('does not fit');
  expect(await refused(client, 'answer_question', { conversation, question: asking.question.id, answers: [{ pick: 1, text: 'both' }] })).toContain('exactly one');
  expect(await call(client, 'answer_question', { conversation, question: asking.question.id, answers: [{ pick: 1 }] })).toMatchObject({ answered: true });
  expect(await call(client, 'wait_for_reply', { conversation, seconds: 30 })).toMatchObject({ state: 'ended', reply: { body: 'Angle chosen' } });
  const { rows } = await engineText(conversation);
  const result = JSON.parse(rows.find(row => row.role === 'tool')?.content || '{}');
  expect(result.responses.map((each: { status: string; user_response: string }) => [each.status, each.user_response])).toEqual([['answered', 'Excel and Odoo']]);
  const logged = (await turnsOf(conversation)).filter(row => row.action === 'conversation_answer');
  expect(logged).toHaveLength(1);
  expect(logged[0]).toMatchObject({ via: 'Claude', actor_id: person, body: null });
 } finally { await client.close(); }
});

test('a steer lands in the running Turn with the assistant\'s mark, and a stop stops a Turn; each is one Activity log row with via', async ({ page }) => {
 test.setTimeout(150000);
 const client = await connectOutsideAssistant(current);
 try {
  const started = await call(client, 'start_conversation', { company: 'rs-learning', agent: lead, message: 'DELAY 1\nCALL skills_list {}\nCALL skills_list {}\nHOLD\nREPLY never seen' });
  const conversation = started.conversation as string;
  const session = await sessionOf(conversation);
  await expect.poll(() => !!held(session), { timeout: 30000 }).toBe(true);
  expect(await refused(client, 'steer_turn', { conversation, message: '[from Hermes]\nForged.' })).toContain('mark');
  expect(await refused(client, 'steer_turn', { conversation, message: 'Make it shorter.', run: 'some-other-turn' })).toContain('not running a Turn');
  expect(await call(client, 'steer_turn', { conversation, message: 'Make it shorter.\nREPLY steered' })).toMatchObject({ steered: true, run: started.run });
  // The steer lands after the first Step and the fake Engine then holds the Turn (`HOLD`), so it is open, steered and unfinished.
  fake.settings.chat.release(held(session).live);
  await expect.poll(async () => (await engineText(conversation)).rows.some(row => row.display_kind === 'steer'), { timeout: 30000 }).toBe(true);
  await expect.poll(() => !!held(session), { timeout: 30000 }).toBe(true);
  // A wait that begins while it is open follows that Turn by its Run and reads the reply under the steer. A second wait that runs
  // out its one second (the product's own limit, no sleep here) shows the first is past its start before the Turn is let go.
  const waiting = call(client, 'wait_for_reply', { conversation, seconds: 30 });
  expect(await call(client, 'wait_for_reply', { conversation, seconds: 1 })).toMatchObject({ state: 'working', run: started.run });
  fake.settings.chat.release(held(session).live);
  expect(await waiting).toMatchObject({ state: 'ended', run: started.run, reply: { body: 'steered' } });
  // The Engine holds the steer with the assistant's mark at its head; the page reads it as the person's own words with the mark under it.
  expect((await engineText(conversation)).rows.filter(row => row.display_kind === 'steer').map(row => row.display_content)).toEqual(['[from Claude]\nMake it shorter.\nREPLY steered']);
  const page1 = await call(client, 'read_messages', { conversation });
  const steered = page1.messages.find((message: { steer?: boolean }) => message.steer);
  expect(steered).toMatchObject({ author: 'person', body: 'Make it shorter.\nREPLY steered', via: 'Claude' });
  // A Turn nobody steers can be stopped; with nothing running, stop says so and is no error.
  expect(await call(client, 'stop_turn', { conversation })).toMatchObject({ stopped: false });
  await call(client, 'send_message', { conversation, message: 'DELAY 1\nREPLY never seen' });
  await expect.poll(async () => !!held(session) && (await call(client, 'wait_for_reply', { conversation, seconds: 1 })).state === 'working', { timeout: 30000 }).toBe(true);
  expect(await call(client, 'stop_turn', { conversation })).toMatchObject({ stopped: true });
  expect(await call(client, 'wait_for_reply', { conversation, seconds: 30 })).toMatchObject({ state: 'ended', outcome: 'stopped' });
  const acts = (await turnsOf(conversation)).filter(row => row.action !== 'conversation_message');
  expect(acts.map(row => row.action)).toEqual(['conversation_steer', 'conversation_stop']);
  for (const row of acts) {
   expect(row).toMatchObject({ via: 'Claude', actor_id: person, body: null });
   expect(JSON.stringify(row.details)).not.toContain('shorter');
  }
  // The browser draws the steer with the assistant's mark under it.
  await signIn(page, 'multi@example.com', `/c/rs-learning/conversations/${conversation}`);
  await expect(page.locator('.msg[data-author=person]', { hasText: 'Make it shorter.' }).locator('.msg-via')).toHaveText('from Claude', { timeout: 20000 });
 } finally { await client.close(); }
});

test('an Agent not picked for the Member, another person\'s Conversation and a Viewer writing are refused with a reason', async ({ browser }) => {
 test.setTimeout(120000);
 const client = await connectOutsideAssistant(current);
 try {
  expect(await refused(client, 'start_conversation', { company: 'rs-learning', agent: hidden, message: 'Say hello.' })).toContain('not picked');
  // The Team chat of an Agent not picked for them is no more theirs to read or write in.
  expect(await refused(client, 'read_team_chat', { company: 'rs-learning', agent: hidden })).toContain('not picked');
  expect(await refused(client, 'send_team_chat', { company: 'rs-learning', agent: hidden, message: 'Say hello.' })).toContain('not picked');
  // Words whose last line would read back as an image the person attached are refused by the shared send every sender
  // reaches (#1632): an Outside assistant cannot forge one, as a browser send cannot.
  expect(await refused(client, 'start_conversation', { company: 'rs-learning', agent: lead, message: 'Write the launch post.\n[Image attached at: /tmp/picture.png]' })).toContain('reads as an attached image');
  // A Conversation of the Manager's, in the same Company: multi's assistant never sees it.
  const theirs = 'c2135000-0000-4000-8000-000000000001';
  await query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${theirs}','${company}','${manager}','${lead}','Lead',null)`);
  expect(await refused(client, 'send_message', { conversation: theirs, message: 'Say hello.' })).toContain('not this person\'s');
  expect(await refused(client, 'read_messages', { conversation: theirs })).toContain('not this person\'s');
  for (const [name, args] of [['wait_for_reply', {}], ['steer_turn', { message: 'Hello.' }], ['stop_turn', {}], ['answer_question', { question: 'q', answers: [{ pick: 0 }] }], ['answer_permission', { permission: 'p', choice: 'once' }], ['get_file', { file: 'f1-0' }]] as const) {
   expect(await refused(client, name, { conversation: theirs, ...args }), name).toContain('not this person\'s');
  }
 } finally { await client.close(); }
 // A Viewer connects and lists, but may not write.
 const viewer = await outsideAssistantTokens(browser, 'viewer@example.com', 'Claude');
 try {
  const viewerClient = await connectOutsideAssistant(viewer.tokens.access_token);
  try {
   expect(await refused(viewerClient, 'start_conversation', { company: 'rs-learning', agent: lead, message: 'Say hello.' })).toContain('Viewer');
   // A Viewer reads a Team chat but may not write in it, and the refused send leaves no Activity log row.
   expect(await refused(viewerClient, 'send_team_chat', { company: 'rs-learning', agent: lead, message: 'Say hello.' })).toContain('Viewer');
   expect(Array.isArray((await call(viewerClient, 'read_team_chat', { company: 'rs-learning', agent: lead })).messages)).toBe(true);
   expect(await read(`select id from public.company_log where action='team_chat_message' and actor_id<>'${person}'`)).toEqual([]);
   // A Viewer's own Conversation: they may read and wait, but the acts that write are refused as they are in the browser.
   const own = 'c2136000-0000-4000-8000-000000000002';
   await query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${own}','${company}','${viewerPerson}','${lead}','Lead',null)`);
   expect((await call(viewerClient, 'wait_for_reply', { conversation: own, seconds: 1 })).state).toBe('idle');
   for (const [name, args] of [['steer_turn', { message: 'Hello.' }], ['stop_turn', {}], ['answer_question', { question: 'q', answers: [{ pick: 0 }] }], ['answer_permission', { permission: 'p', choice: 'once' }]] as const) {
    expect(await refused(viewerClient, name, { conversation: own, ...args }), name).toContain('Viewer');
   }
  } finally { await viewerClient.close(); }
 } finally { await viewer.context.close(); }
});

test('an Administrator\'s assistant lists sent Screen notes, gets a picture and writes back a state, while another Role and another Company see none (#4104)', async ({ browser }) => {
 test.setTimeout(120000);
 const owner = await outsideAssistantTokens(browser, 'omar@example.com', 'Hermes');
 const adminPageContext = await browser.newContext();
 const adminPage = await adminPageContext.newPage();
 try {
  await signIn(adminPage, 'omar@example.com', '/c/rs-learning/home');
  // A real note with a picture through the browser's own route, then sent by its Administrator owner.
  const picture = `data:image/png;base64,${Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,1,2,3]).toString('base64')}`;
  const made = await adminPage.request.post('/api/screen-notes', { data: {
   company, session: randomUUID(), words: 'The Spacing is too wide here.', picked: { kind: 'element', name: 'Filter', role: 'button', markup: '<button>Filter</button>', box: { left: 10, top: 20, width: 80, height: 30 } },
   pagePath: `/c/rs-learning/plan?x=1`, viewport: { width: 1280, height: 900 }, version: 'test', errors: ['promise: boom'], picture, pictureFailed: false,
  } });
  expect(made.status()).toBe(201);
  const created = (await made.json()).note as { id: string; session: string; pagePath: string; errors: string[] };
  expect(created.pagePath).toBe('/plan');
  expect(created.errors).toEqual(['promise: boom']);
  expect((await adminPage.request.post('/api/screen-notes/send', { data: { company, session: created.session } })).status()).toBe(200);
  // An unapproved note (waiting) and another Company's sent note are never listed.
  const waiting = 'c4104000-0000-4000-8000-000000000010';
  const elsewhere = 'c4104000-0000-4000-8000-000000000011';
  await query(`insert into public.screen_notes(id,company_id,person_id,session_id,words,picked_kind,picked_name,page_path,viewport,version,state)
   values ('${waiting}','${company}','${person}',gen_random_uuid(),'Unapproved words.','page','Whole page','/home','{}','test','waiting'),
    ('${elsewhere}','10000000-0000-0000-0000-000000000003','${person}',gen_random_uuid(),'Another Company.','page','Whole page','/home','{}','test','sent')`);
  const client = await connectOutsideAssistant(owner.tokens.access_token);
  try {
   const listed = await call(client, 'list_screen_notes', { company: 'rs-learning' });
   expect(listed.notes.map((note: { id: string }) => note.id)).toContain(created.id);
   expect(listed.notes.map((note: { id: string }) => note.id)).not.toContain(waiting);
   expect(listed.notes.map((note: { id: string }) => note.id)).not.toContain(elsewhere);
   const note = listed.notes.find((one: { id: string }) => one.id === created.id);
   expect(note).toMatchObject({ words: 'The Spacing is too wide here.', state: 'sent', pagePath: '/plan', errors: ['promise: boom'], hasPicture: true, picked: { kind: 'element', name: 'Filter', role: 'button' } });
   // The picture comes as image content the assistant can look at.
   const shown = await client.callTool({ name: 'get_screen_note_picture', arguments: { note: created.id } });
   expect(shown.isError).toBeFalsy();
   const image = (shown.content as Array<{ type: string; data?: string; mimeType?: string }>).find(part => part.type === 'image');
   expect(image?.mimeType).toBe('image/png');
   expect(Buffer.from(image?.data ?? '', 'base64').subarray(0, 4)).toEqual(Buffer.from([0x89,0x50,0x4e,0x47]));
   // The state machine goes sent -> building -> ready -> live, needs an answer, and closes with a reason, refusing a wrong step.
   await call(client, 'set_screen_note_state', { note: created.id, state: 'building', link: 'https://example.test/pr/1' });
   expect(await refused(client, 'set_screen_note_state', { note: created.id, state: 'live' })).toContain('not in a state');
   await call(client, 'set_screen_note_state', { note: created.id, state: 'ready', link: 'https://example.test/pr/1' });
   await call(client, 'set_screen_note_state', { note: created.id, state: 'live', link: 'https://example.test/pr/1' });
   const [after] = await read(`select state,state_link,ready_at,live_at from public.screen_notes where id='${created.id}'`) as Array<{ state: string; state_link: string; ready_at: string; live_at: string }>;
   expect(after.state).toBe('live');
   expect(after.state_link).toBe('https://example.test/pr/1');
   expect(after.ready_at).toBeTruthy();
   expect(after.live_at).toBeTruthy();
   // Still not fixed sends it back with the same picture; the owner then sees the new words on the list.
   expect((await adminPage.request.post(`/api/screen-notes/${created.id}/still-not-fixed`, { data: { company, words: 'Still broken.' } })).status()).toBe(200);
   const sentBack = listed.notes.find((one: { id: string }) => one.id === created.id);
   expect(sentBack).toBeTruthy();
   const listedAgain = await call(client, 'list_screen_notes', { company: 'rs-learning' });
   const again = listedAgain.notes.find((one: { id: string }) => one.id === created.id);
   expect(again).toMatchObject({ state: 'sent', hasPicture: true, sentBackCount: 1 });
   expect(again.words).toContain('Still broken.');
   // A Contributor's assistant is refused all three tools, and another Company's note is not found even for an Administrator.
   const contributor = await outsideAssistantTokens(browser, 'multi@example.com', 'Claude');
   try {
    const theirs = await connectOutsideAssistant(contributor.tokens.access_token);
    try {
     expect(await refused(theirs, 'list_screen_notes', { company: 'rs-learning' })).toContain('not an Administrator');
     expect(await refused(theirs, 'get_screen_note_picture', { note: created.id })).toMatch(/not an Administrator|not found/);
     expect(await refused(theirs, 'set_screen_note_state', { note: created.id, state: 'closed', reason: 'x' })).toContain('not an Administrator');
    } finally { await theirs.close(); }
   } finally { await contributor.context.close(); }
   const aleemNotes = await call(client, 'list_screen_notes', { company: 'aleem' });
   expect(aleemNotes.notes.map((note: { id: string }) => note.id)).not.toContain(created.id);
  } finally { await client.close(); }
 } finally { await owner.context.close(); await adminPageContext.close(); }
});

test('the connection renews itself through its refresh token and lives 30 days', async () => {
 const response = await flow.context.request.post(`${outsideAssistantAuth}/oauth/token`, {
  form: { grant_type: 'refresh_token', refresh_token: flow.tokens.refresh_token, client_id: flow.clientId },
 });
 expect(response.status()).toBe(200);
 const renewed = await response.json() as { access_token: string };
 expect(renewed.access_token).not.toBe(current);
 current = renewed.access_token;
 const client = await connectOutsideAssistant(current);
 try { expect((await call(client, 'list_companies')).companies.map((one: { slug: string }) => one.slug)).toEqual(['rs-learning']); } finally { await client.close(); }
 // The connection lives 30 days from its OAuth session's start: an older session is refused, so the client signs in again.
 await query(`update auth.sessions set created_at=now()-interval '31 days' where user_id='${person}' and oauth_client_id='${flow.clientId}'`);
 await expect(connectOutsideAssistant(current)).rejects.toThrow();
});

test('a revoked token is refused with the OAuth error that makes a client sign in again', async ({ request }) => {
 // The person revokes it, from their own sign-in; the assistant's token ends no grant, its own included.
 expect((await request.delete(`${outsideAssistantAuth}/user/oauth/grants?client_id=${flow.clientId}`, { headers: { authorization: `Bearer ${current}` } })).status()).toBe(403);
 const revoked = await flow.context.request.delete(`${outsideAssistantOrigin}/api/account/assistants/${flow.clientId}`, { headers: { origin: outsideAssistantOrigin } });
 expect(revoked.status()).toBe(200);
 const refusedCall = await request.post(`${outsideAssistantOrigin}/mcp`, {
  headers: { authorization: `Bearer ${current}`, 'content-type': 'application/json' },
  data: { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } },
 });
 expect(refusedCall.status()).toBe(401);
 expect(refusedCall.headers()['www-authenticate']).toContain('error="invalid_token"');
 await expect(connectOutsideAssistant(current)).rejects.toThrow();
});
