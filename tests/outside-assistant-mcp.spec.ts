import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { test, expect, freshSeed } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { dbContainerOf } from './lane.mjs';
import { signIn } from './sign-in';
import { connectOutsideAssistant, outsideAssistantAuth, outsideAssistantOrigin, outsideAssistantTokens } from './outside-assistant';

// #2134, #2135 (ADR 0051): the /mcp seam, end to end. A real MCP client from the SDK, with an Outside assistant's own
// token, talks to the lane's real web server. It lists the Member's Companies and the Agents picked for them in one
// Company, starts a Conversation and sends in it, reads its messages with their Steps, and sees its own mark in the
// browser and one Activity log row per message; it reads an Agent's Team chat and writes in it under the person's name, the
// head carrying the assistant's, drawn in the browser as the mark with one Activity log row each (#2137); an Agent not
// picked for them, another person's Conversation and a Viewer writing are refused. A Company they left is gone on the next call, the connection renews through its refresh token for
// 30 days, and a revoked grant refuses the next call with the OAuth error that makes a client sign in again.
const company = '10000000-0000-0000-0000-000000000001';
const aleem = '10000000-0000-0000-0000-000000000003';
const person = '20000000-0000-0000-0000-000000000005';
const manager = '20000000-0000-0000-0000-000000000002';
const lead = 'a1384000-0000-4000-8000-000000000001';
const nour = 'a1384000-0000-4000-8000-000000000002';
const hidden = 'a1384000-0000-4000-8000-000000000003';
// An Agent that is not the Company's main one runs on the profile its id names (public.agent_engine_profile).
const nourProfile = `ag-${nour.replaceAll('-', '')}`;
const hiddenProfile = `ag-${hidden.replaceAll('-', '')}`;
const query = (sql: string) => execFileSync('docker', ['exec', '-i', dbContainerOf(), 'psql', '-U', 'supabase_admin', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qc', sql], { encoding: 'utf8' });
/** The rows one SQL query reads, as JSON, in this worker's own process: a read between socket calls, never one the fake
 * Engine is answering while it runs. */
const read = (sql: string) => JSON.parse(execFileSync('docker', ['exec', '-i', dbContainerOf(), 'psql', '-U', 'supabase_admin', '-d', 'postgres', '-tA', '-qc',
 `select coalesce(json_agg(row_to_json(r)),'[]') from (${sql}) r`], { encoding: 'utf8' }));

let fake: Awaited<ReturnType<typeof laneHermes>>;
let flow: Awaited<ReturnType<typeof outsideAssistantTokens>>;
let current = '';
test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({ browser }, testInfo) => {
 test.setTimeout(120000);
 freshSeed(testInfo);
 fake = await laneHermes();
 // The main Agent every Member sees, the Agent picked for multi, and one picked for nobody.
 query(`insert into public.hermes_agents(id,company_id,name,speciality,is_default,profile) values
  ('${lead}','${company}','Lead','General',true,'co-${company.replaceAll('-','')}'),
  ('${nour}','${company}','Nour','Writes the posts.',false,'${nourProfile}'),
  ('${hidden}','${company}','Hidden','Kept from the Contributor.',false,'${hiddenProfile}');
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${person}','${nour}');
  insert into public.company_profiles(company_id,profile,tools_confirmed)
   select id,'co-${company.replaceAll('-','')}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  update public.people set language='en' where id in ('${person}','${manager}');`);
 // The Conversations' Turns run on the fake Engine's own profile of each Agent; it answers with the Turn's first line, so
 // the tests read back what the Agent saw at its head.
 for (const profile of [`co-${company.replaceAll('-', '')}`, nourProfile]) {
  fake.settings.profiles.set(profile, { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: {}, credentials: {} });
 }
 fake.settings.reply = (text: string) => text.split('\n')[0] ?? '';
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
  expect((await client.listTools()).tools.map(tool => tool.name).sort()).toEqual(['list_agents', 'list_companies', 'list_conversations', 'read_activity_log', 'read_messages', 'read_team_chat', 'send_message', 'send_team_chat', 'start_conversation']);
  expect(await call(client, 'list_companies')).toEqual({ companies: [{ slug: 'aleem', name: 'Aleem' }, { slug: 'rs-learning', name: 'RS Learning' }] });
  expect(await call(client, 'list_agents', { company: 'rs-learning' })).toEqual({ agents: [{ id: lead, name: 'Lead', speciality: 'General' }, { id: nour, name: 'Nour', speciality: 'Writes the posts.' }] });
  // The Contributor is not a Member of R&S Consultations, so that Company is refused.
  expect((await client.callTool({ name: 'list_agents', arguments: { company: 'rs-consultations' } })).isError).toBe(true);
 } finally { await client.close(); }
});

test('a Company the Member left is gone on the next call', async () => {
 query(`update public.members set removed_at=now() where company_id='${aleem}' and person_id='${person}'`);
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
  const [held] = read(`select hermes_session_id from public.conversations where id='${conversation}'`) as Array<{ hermes_session_id: string | null }>;
  const stored = (fake.settings.sessions.get(held.hermes_session_id || '')?.messages || []) as Array<{ role: string; content: string }>;
  expect(stored.filter(message => message.role === 'user').map(message => message.content)[0]).toBe('[from Claude]\nCALL skills_list {}\nWrite the launch post.');
  // Sent in the same Conversation: a second Turn, with its own mark and log row.
  await call(client, 'send_message', { conversation, message: 'Make it shorter.' });
  await expect.poll(async () => (await call(client, 'read_messages', { conversation })).messages.filter((message: { author: string }) => message.author === 'person').length, { timeout: 30000 }).toBe(2);
  const listed = await call(client, 'list_conversations', { company: 'rs-learning', agent: lead });
  expect(listed.conversations.some((row: { id: string }) => row.id === conversation)).toBe(true);
  const rows = read(`select via,action,actor_id,actor_kind,agent_id,body,details from public.company_log where source='outside_assistant' and details->>'conversation'='${conversation}' order by id`) as Array<{ via: string; action: string; actor_id: string; actor_kind: string; agent_id: string; body: string | null; details: Record<string, unknown> }>;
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

test('the Activity log is read with its filters, fifty at a time, only as the Member may see it, and the browser shows «from Claude» on each row', async ({ page }) => {
 test.setTimeout(120000);
 // Sixty older rows of the Company's own, so a page is full and a second one is older; and a row of the Manager's private
 // Conversation, which the Contributor's own log never shows (row-level security on `company_log`).
 query(`insert into public.company_log(company_id,actor_kind,subject,action,source,source_id,created_at)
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
  // An Agent's filter reads the acts made to it: the assistant's two messages to Lead, and no system row.
  const toLead = await call(client, 'read_activity_log', { company: 'rs-learning', who: `a:${lead}` });
  expect(toLead.entries.filter((entry: { via: string | null }) => entry.via)).toHaveLength(2);
  expect(toLead.entries.some((entry: { who: { kind: string } }) => entry.who.kind === 'system')).toBe(false);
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
 const weeks = read(metric!.trim().replace(/;\s*$/, '')) as Array<{ acts: number; people: number }>;
 expect(weeks.reduce((sum, week) => sum + week.acts, 0)).toBe(3);
 expect(weeks.every(week => week.people >= 1)).toBe(true);
});

test('an Agent\'s Team chat is read and written in under the Member\'s name, the assistant\'s mark is drawn in the browser, and each message is one Activity log row', async ({ page }) => {
 test.setTimeout(150000);
 const client = await connectOutsideAssistant(current);
 try {
  const [me] = read(`select name from public.people where id='${person}'`) as Array<{ name: string }>;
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
  const rows = read(`select via,action,actor_id,actor_kind,agent_id,body,details from public.company_log where action='team_chat_message'`) as Array<{ via: string; action: string; actor_id: string; actor_kind: string; agent_id: string; body: string | null; details: Record<string, unknown> }>;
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
  query(`update public.people set name='${me.name}, from Claude' where id='${person}'`);
  const box = page.getByLabel('Message', { exact: true });
  await box.fill('Looks good.');
  await box.press('Enter');
  await expect(page.locator('.msg[data-author=person]').filter({ hasText: 'Looks good.' })).toBeVisible();
  await expect.poll(() => fake.settings.runs.filter(run => run.session === chat.id).map(run => run.input).at(-1)).toBe(`Message from ${me.name}, from Claude: Looks good.`);
  await expect(page.locator('.msg[data-author=person]').filter({ hasText: 'Looks good.' }).locator('.msg-via')).toHaveCount(0);
  query(`update public.people set name='${me.name}' where id='${person}'`);
 } finally {
  query(`update public.people set name=regexp_replace(name,', from Claude$','') where id='${person}'`);
  await client.close();
 }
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
  query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${theirs}','${company}','${manager}','${lead}','Lead',null)`);
  expect(await refused(client, 'send_message', { conversation: theirs, message: 'Say hello.' })).toContain('not this person\'s');
  expect(await refused(client, 'read_messages', { conversation: theirs })).toContain('not this person\'s');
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
   expect(read(`select id from public.company_log where action='team_chat_message' and actor_id<>'${person}'`)).toEqual([]);
  } finally { await viewerClient.close(); }
 } finally { await viewer.context.close(); }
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
 query(`update auth.sessions set created_at=now()-interval '31 days' where user_id='${person}' and oauth_client_id='${flow.clientId}'`);
 await expect(connectOutsideAssistant(current)).rejects.toThrow();
});

test('a revoked token is refused with the OAuth error that makes a client sign in again', async ({ request }) => {
 const revoked = await request.delete(`${outsideAssistantAuth}/user/oauth/grants?client_id=${flow.clientId}`, { headers: { authorization: `Bearer ${current}` } });
 expect(revoked.status()).toBe(204);
 const refusedCall = await request.post(`${outsideAssistantOrigin}/mcp`, {
  headers: { authorization: `Bearer ${current}`, 'content-type': 'application/json' },
  data: { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } },
 });
 expect(refusedCall.status()).toBe(401);
 expect(refusedCall.headers()['www-authenticate']).toContain('error="invalid_token"');
 await expect(connectOutsideAssistant(current)).rejects.toThrow();
});
