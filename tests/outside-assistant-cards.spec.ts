import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { test, expect, freshSeed } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { dbContainerOf } from './lane.mjs';
import { connectOutsideAssistant, outsideAssistantTokens } from './outside-assistant';

// #2138 (ADR 0051, ADR 0050): the Card tools of an Outside assistant, end to end. A real MCP client from the SDK, with a
// Member's own token, talks to the lane's real web server over the fake Engine's Kanban board. A Contributor reads the
// board and a Card, makes a Card with its Agent, changes it, comments under their name, stops it and lets it go on, and
// moves it; a Manager passes a Card in review and sends another back with their name on the review; a Contributor may not
// review, a Viewer's every write is refused with a reason that names the Role, and an Agent not picked for the Member is
// absent and refused. Each act is one Activity log row with the assistant's name in `via` and none of the Card's words.
const company = '10000000-0000-0000-0000-000000000001';
const contributor = '20000000-0000-0000-0000-000000000005';
const manager = '20000000-0000-0000-0000-000000000002';
const viewer = '20000000-0000-0000-0000-000000000004';
const nour = randomUUID();
const hidden = randomUUID();
const profileOf = (agent: string) => `ag-${agent.replaceAll('-', '')}`;
const leadProfile = `co-${company.replaceAll('-', '')}`;
const query = (sql: string) => execFileSync('docker', ['exec', '-i', dbContainerOf(), 'psql', '-U', 'supabase_admin', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qc', sql], { encoding: 'utf8' });
const read = (sql: string) => JSON.parse(execFileSync('docker', ['exec', '-i', dbContainerOf(), 'psql', '-U', 'supabase_admin', '-d', 'postgres', '-tA', '-qc',
 `select coalesce(json_agg(row_to_json(r)),'[]') from (${sql}) r`], { encoding: 'utf8' }));
const rows = () => read(`select via,action,actor_id,actor_kind,agent_id,body,details from public.company_log where via is not null and action like 'kanban_card_%' order by id`) as Array<{ via: string; action: string; actor_id: string; actor_kind: string; agent_id: string | null; body: string | null; details: Record<string, unknown> }>;
const nameOf = (person: string) => (read(`select name from public.people where id='${person}'`) as Array<{ name: string }>)[0].name;

let fake: Awaited<ReturnType<typeof laneHermes>>;
let flows: Record<'contributor' | 'manager' | 'viewer', Awaited<ReturnType<typeof outsideAssistantTokens>>>;
test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({ browser }, testInfo) => {
 test.setTimeout(150000);
 freshSeed(testInfo);
 fake = await laneHermes();
 // A title or description is written through gtmworks's plugin, as every install has it (#2977).
 fake.settings.bundledPlugin = true;
 query(`insert into public.agent_profiles(agent_id,company_id) values ('${nour}','${company}'),('${hidden}','${company}');
  insert into public.hermes_agents(id,company_id,name,is_default,profile) values
   ('${nour}','${company}','Nour',false,'${profileOf(nour)}'),
   ('${hidden}','${company}','Hidden',false,'${profileOf(hidden)}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${leadProfile}',true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.member_agent_access(company_id,person_id,agent_id)
   select '${company}',person,'${nour}' from unnest(array['${contributor}','${manager}','${viewer}']::uuid[]) person;
  update public.people set language='en' where id in ('${contributor}','${manager}','${viewer}');`);
 flows = {
  contributor: await outsideAssistantTokens(browser, 'multi@example.com', 'Claude'),
  manager: await outsideAssistantTokens(browser, 'manager@example.com', 'Claude'),
  viewer: await outsideAssistantTokens(browser, 'viewer@example.com', 'Claude'),
 };
});
test.afterAll(async () => {
 for (const flow of Object.values(flows || {})) await flow.context.close();
 await fake?.close();
});

async function as(who: keyof typeof flows, body: (client: Client) => Promise<void>) {
 const client = await connectOutsideAssistant(flows[who].tokens.access_token);
 try { await body(client); } finally { await client.close(); }
}
const textOf = (result: unknown) => ((result as { content: Array<{ type: string; text?: string }> }).content.find(part => part.type === 'text')?.text) || '';
/** One tool's answer, as the JSON its text carries. */
async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
 const result = await client.callTool({ name, arguments: args });
 expect(result.isError, textOf(result)).toBeFalsy();
 return JSON.parse(textOf(result));
}
/** One tool's refusal, as the plain reason its text carries. */
async function refused(client: Client, name: string, args: Record<string, unknown> = {}) {
 const result = await client.callTool({ name, arguments: args });
 expect(result.isError, textOf(result)).toBe(true);
 return textOf(result);
}
const taskOf = (id: string) => fake.settings.kanban.tasks.find(found => found.id === id);
const commentsOf = (id: string) => fake.settings.kanban.comments.filter(found => found.task_id === id);
/** A Card its Agent handed in for review, as a worker's kanban_request_review leaves it. */
function handedIn(title: string, summary = 'Wrote the post, 400 words.') {
 const kanban = fake.settings.kanban;
 const id = kanban.task({ title, status: 'ready', assignee: profileOf(nour) }).id;
 kanban.dispatch();
 kanban.requestReview(id, summary);
 return id;
}

let made = '';

test('a Contributor reads the board, makes a Card with its Agent, and reads it: it is theirs, it starts, and one row names the assistant', async () => {
 await as('contributor', async client => {
  const names = (await client.listTools()).tools.map(tool => tool.name);
  for (const name of ['read_board', 'read_card', 'make_card', 'move_card', 'change_card', 'comment_card', 'stop_card', 'continue_card', 'pass_card', 'send_back_card']) expect(names).toContain(name);
  const empty = await call(client, 'read_board', { company: 'rs-learning' });
  expect(empty.cards).toEqual([]);
  expect(empty.columns.map((column: { key: string }) => column.key)).toEqual(['triage', 'todo', 'scheduled', 'ready', 'running', 'blocked', 'review', 'done']);
  const ticks = fake.settings.kanban.ticks;
  made = (await call(client, 'make_card', { company: 'rs-learning', title: 'Launch post for the diploma', description: 'Three headlines.', agent: nour })).card;
  expect(taskOf(made)).toMatchObject({ title: 'Launch post for the diploma', body: 'Three headlines.', assignee: profileOf(nour) });
  // The Agent starts within seconds: the Engine's dispatcher was asked for a tick, as the browser's New task asks.
  expect(fake.settings.kanban.ticks).toBeGreaterThan(ticks);
  expect(read(`select made_by from public.kanban_cards where company_id='${company}' and task_id='${made}'`)).toEqual([{ made_by: contributor }]);
  const board = await call(client, 'read_board', { company: 'rs-learning' });
  expect(board.cards.find((card: { id: string }) => card.id === made)).toMatchObject({ title: 'Launch post for the diploma', agent: { id: nour, name: 'Nour' } });
  const card = await call(client, 'read_card', { company: 'rs-learning', card: made });
  expect(card.card).toMatchObject({ id: made, description: 'Three headlines.', agent: { id: nour, name: 'Nour' } });
  expect(card.columns.length).toBe(8);
 });
 // The Task's own row (the browser's make writes it too) names the assistant: one row, not two.
 const [row, ...more] = rows();
 expect(more).toEqual([]);
 expect(row).toMatchObject({ via: 'Claude', action: 'kanban_card_made', actor_id: contributor, actor_kind: 'person', agent_id: nour, body: null });
 expect(row.details).toMatchObject({ task_id: made });
 expect(read(`select count(*)::int as n from public.company_log where action='kanban_card_made' and details->>'task_id'='${made}'`)).toEqual([{ n: 1 }]);
});

test('a Card is changed, commented on under the Member\'s name, stopped, let go on and moved, each one a row', async () => {
 await as('contributor', async client => {
  expect(await call(client, 'change_card', { company: 'rs-learning', card: made, title: 'Launch post, shorter', description: 'Two headlines.' })).toEqual({ card: made, changed: ['title', 'description'] });
  expect(taskOf(made)).toMatchObject({ title: 'Launch post, shorter', body: 'Two headlines.' });
  expect(await refused(client, 'change_card', { company: 'rs-learning', card: made })).toContain('at least one');
  await call(client, 'comment_card', { company: 'rs-learning', card: made, comment: 'Use the diploma\'s real price.' });
  expect(commentsOf(made).map(({ author, body }) => ({ author, body }))).toEqual([{ author: nameOf(contributor), body: 'Use the diploma\'s real price.' }]);
  // Its Agent is working it now: Stop ends the Run and holds the Card, Continue lets it go on and the Engine ticks again.
  expect(taskOf(made)?.status).toBe('running');
  await call(client, 'stop_card', { company: 'rs-learning', card: made });
  expect(taskOf(made)?.status).not.toBe('running');
  expect(await refused(client, 'stop_card', { company: 'rs-learning', card: made })).toContain('nothing to stop');
  const ticks = fake.settings.kanban.ticks;
  await call(client, 'continue_card', { company: 'rs-learning', card: made });
  expect(fake.settings.kanban.ticks).toBeGreaterThan(ticks);
  expect(await refused(client, 'continue_card', { company: 'rs-learning', card: made })).toContain('not stopped');
  // A move the Engine's own allow-list gives, and one it does not.
  expect(await call(client, 'move_card', { company: 'rs-learning', card: made, column: 'todo' })).toEqual({ card: made, column: 'todo' });
  expect(taskOf(made)?.status).toBe('todo');
  expect(await refused(client, 'move_card', { company: 'rs-learning', card: made, column: 'running' })).toContain('does not take that move');
  expect(await refused(client, 'move_card', { company: 'rs-learning', card: made, column: 'nowhere' })).toContain('not valid');
  // A move to the column it is in, and a change to what it already says, are answered but are no act, so no row.
  expect(await call(client, 'move_card', { company: 'rs-learning', card: made, column: 'todo' })).toEqual({ card: made, column: 'todo' });
  expect(await call(client, 'change_card', { company: 'rs-learning', card: made, title: 'Launch post, shorter', description: 'Two headlines.' })).toEqual({ card: made, changed: ['title', 'description'] });
 });
 const acted = rows().slice(1);
 expect(acted.map(row => row.action)).toEqual(['kanban_card_changed', 'kanban_card_commented', 'kanban_card_stopped', 'kanban_card_continued', 'kanban_card_moved']);
 for (const row of acted) {
  expect(row).toMatchObject({ via: 'Claude', actor_id: contributor, actor_kind: 'person', agent_id: nour, body: null });
  expect(row.details).toEqual({ card: made, agent_name: 'Nour' });
 }
 // Never the Card's words, nor a comment's.
 expect(JSON.stringify(rows().slice(1))).not.toMatch(/Launch post|headlines|real price/);
});

test('a Manager passes a Card in review and sends another back, with their name on each, and a Contributor may not review', async () => {
 const passing = handedIn('Weekly report');
 const returning = handedIn('Meta campaign');
 const before = rows().length;
 await as('contributor', async client => {
  expect(await refused(client, 'pass_card', { company: 'rs-learning', card: passing })).toContain('Contributor');
  expect(await refused(client, 'send_back_card', { company: 'rs-learning', card: returning, reason: 'Change the price.' })).toContain('Contributor');
 });
 expect(taskOf(passing)?.status).toBe('review');
 expect(rows().length).toBe(before);
 await as('manager', async client => {
  await call(client, 'pass_card', { company: 'rs-learning', card: passing });
  expect(taskOf(passing)?.status).toBe('done');
  expect(fake.settings.kanban.runs.some(run => run.task_id === passing && String(run.summary).includes(`Passed by ${nameOf(manager)}`))).toBe(true);
  expect(await refused(client, 'pass_card', { company: 'rs-learning', card: passing })).toContain('not waiting on a review');
  expect(await refused(client, 'send_back_card', { company: 'rs-learning', card: returning, reason: '  ' })).toContain('not valid');
  await call(client, 'send_back_card', { company: 'rs-learning', card: returning, reason: 'Use the real price.' });
  expect(commentsOf(returning).map(({ author, body }) => ({ author, body }))).toEqual([{ author: nameOf(manager), body: 'Use the real price.' }]);
  expect(taskOf(returning)?.status).not.toBe('review');
 });
 const reviews = rows().slice(before);
 expect(reviews.map(row => row.action)).toEqual(['kanban_card_passed', 'kanban_card_sent_back']);
 for (const row of reviews) expect(row).toMatchObject({ via: 'Claude', actor_id: manager, agent_id: nour, body: null });
});

test('a Viewer reads but every write is refused with its reason, and an Agent not picked for the Member is absent and refused', async () => {
 const hiddenCard = fake.settings.kanban.task({ title: 'Secret plan', status: 'ready', assignee: profileOf(hidden) }).id;
 const before = rows().length;
 const writes = fake.settings.managed.filter(request => request.method !== 'GET' && String(request.path).startsWith('/api/plugins/kanban')).length;
 await as('viewer', async client => {
  expect((await call(client, 'read_board', { company: 'rs-learning' })).cards.some((card: { id: string }) => card.id === made)).toBe(true);
  expect((await call(client, 'read_card', { company: 'rs-learning', card: made })).card.id).toBe(made);
  for (const [name, args] of [
   ['make_card', { title: 'A Viewer\'s Card', agent: nour }],
   ['move_card', { card: made, column: 'ready' }],
   ['change_card', { card: made, title: 'Renamed' }],
   ['comment_card', { card: made, comment: 'Hello.' }],
   ['stop_card', { card: made }],
   ['continue_card', { card: made }],
   ['pass_card', { card: made }],
   ['send_back_card', { card: made, reason: 'No.' }],
  ] as const) expect(await refused(client, name, { company: 'rs-learning', ...args }), name).toContain('Viewer');
 });
 expect(fake.settings.managed.filter(request => request.method !== 'GET' && String(request.path).startsWith('/api/plugins/kanban')).length).toBe(writes);
 expect(taskOf(made)?.title).toBe('Launch post, shorter');
 await as('contributor', async client => {
  expect((await call(client, 'read_board', { company: 'rs-learning' })).cards.some((card: { id: string }) => card.id === hiddenCard)).toBe(false);
  expect(await refused(client, 'read_card', { company: 'rs-learning', card: hiddenCard })).toContain('not found');
  expect(await refused(client, 'comment_card', { company: 'rs-learning', card: hiddenCard, comment: 'Peek.' })).toContain('not found');
  expect(await refused(client, 'make_card', { company: 'rs-learning', title: 'For the hidden one', agent: hidden })).toContain('not picked');
  // A Company this Member does not belong to is not found.
  expect(await refused(client, 'read_board', { company: 'rs-consultations' })).toContain('not a Member');
 });
 expect(commentsOf(hiddenCard)).toEqual([]);
 expect(rows().length).toBe(before);
});

test('a make sent again with the same key is the same Card, not a second one', async () => {
 const key = randomUUID();
 await as('contributor', async client => {
  const first = await call(client, 'make_card', { company: 'rs-learning', title: 'Retried Card', agent: nour, key });
  const again = await call(client, 'make_card', { company: 'rs-learning', title: 'Retried Card', agent: nour, key });
  expect(again.card).toBe(first.card);
 });
 expect(fake.settings.kanban.tasks.filter(found => found.title === 'Retried Card')).toHaveLength(1);
});

test('a move to Done the Engine made but whose answer was lost is one move and one row, and sent again is no second row', async () => {
 const kanban = fake.settings.kanban;
 const id = kanban.task({ title: 'Lost answer Card', status: 'ready', assignee: profileOf(nour) }).id;
 const before = rows().length;
 kanban.loseAnswer = (task: string, body: { status?: string }) => task === id && body.status === 'done';
 try {
  await as('contributor', async client => {
   expect(await call(client, 'move_card', { company: 'rs-learning', card: id, column: 'done' })).toEqual({ card: id, column: 'done' });
   expect(taskOf(id)?.status).toBe('done');
   // The assistant sends it again, as one unsure of the first would: it is already there, and nothing more is logged.
   expect(await call(client, 'move_card', { company: 'rs-learning', card: id, column: 'done' })).toEqual({ card: id, column: 'done' });
  });
 } finally { kanban.loseAnswer = null; }
 const added = rows().slice(before);
 expect(added.map(row => row.action)).toEqual(['kanban_card_moved']);
 expect(added[0]).toMatchObject({ via: 'Claude', actor_id: contributor, agent_id: nour, details: { card: id, agent_name: 'Nour' } });
});

test('the Card tools take a board: the boards a Member may see are listed, a named board is read and made on, one not listed is missing, and a Viewer may not make there', async () => {
 fake.settings.kanban.makeBoard({ slug: 'launch', name: 'Launch plan' });
 const there = fake.settings.kanban.on('launch')!.task({ title: 'Banner for the launch', status: 'ready', assignee: profileOf(nour) }).id;
 const writes = () => fake.settings.managed.filter(request => request.method !== 'GET' && String(request.path).startsWith('/api/plugins/kanban')).length;
 let madeThere = '';
 await as('contributor', async client => {
  expect((await client.listTools()).tools.map(tool => tool.name)).toContain('list_boards');
  expect(await call(client, 'list_boards', { company: 'rs-learning' })).toEqual({ boards: [{ id: 'default', name: 'Default' }, { id: 'launch', name: 'Launch plan' }] });
  // Left out, `board` is the default board, so the Task of another board is not on it.
  expect((await call(client, 'read_board', { company: 'rs-learning' })).cards.some((card: { id: string }) => card.id === there)).toBe(false);
  expect((await call(client, 'read_board', { company: 'rs-learning', board: 'launch' })).cards.map((card: { id: string }) => card.id)).toEqual([there]);
  expect(await refused(client, 'read_card', { company: 'rs-learning', card: there })).toContain('list_boards');
  expect((await call(client, 'read_card', { company: 'rs-learning', card: there, board: 'launch' })).card.id).toBe(there);
  madeThere = (await call(client, 'make_card', { company: 'rs-learning', board: 'launch', title: 'Poster for the launch', agent: nour })).card;
  expect(fake.settings.kanban.on('launch')!.tasks.find(found => found.id === madeThere)).toMatchObject({ title: 'Poster for the launch', assignee: profileOf(nour) });
  expect(taskOf(madeThere)).toBeUndefined();
  expect(read(`select board from public.kanban_cards where company_id='${company}' and task_id='${madeThere}'`)).toEqual([{ board: 'launch' }]);
  // The other tools reach the Task on its own board.
  await call(client, 'comment_card', { company: 'rs-learning', card: there, board: 'launch', comment: 'Use the new logo.' });
  expect(fake.settings.kanban.on('launch')!.comments.filter(found => found.task_id === there).map(found => found.body)).toEqual(['Use the new logo.']);
  expect(await refused(client, 'comment_card', { company: 'rs-learning', card: there, comment: 'Wrong board.' })).toContain('list_boards');
  expect(await call(client, 'move_card', { company: 'rs-learning', card: there, board: 'launch', column: 'todo' })).toEqual({ card: there, column: 'todo' });
  // A move to Done writes to the Task's own board, not the default one.
  const finishing = fake.settings.kanban.on('launch')!.task({ title: 'Finish the banner', status: 'ready', assignee: profileOf(nour) }).id;
  expect(await call(client, 'move_card', { company: 'rs-learning', card: finishing, board: 'launch', column: 'done' })).toEqual({ card: finishing, column: 'done' });
  expect(fake.settings.kanban.on('launch')!.tasks.find(found => found.id === finishing)?.status).toBe('done');
  // A board the Engine does not list, or a slug it would not read, is missing, never revealed.
  for (const board of ['nowhere', 'Not A Slug']) {
   expect(await refused(client, 'read_board', { company: 'rs-learning', board }), board).toContain('board was not found');
   expect(await refused(client, 'make_card', { company: 'rs-learning', board, title: 'Nowhere' }), board).toContain('board was not found');
  }
 });
 await as('viewer', async client => {
  expect((await call(client, 'list_boards', { company: 'rs-learning' })).boards.map((board: { id: string }) => board.id)).toEqual(['default', 'launch']);
  expect((await call(client, 'read_board', { company: 'rs-learning', board: 'launch' })).cards.map((card: { id: string }) => card.id)).toContain(there);
  const before = writes();
  expect(await refused(client, 'make_card', { company: 'rs-learning', board: 'launch', title: 'A Viewer\'s Card', agent: nour })).toContain('Viewer');
  expect(await refused(client, 'move_card', { company: 'rs-learning', board: 'launch', card: there, column: 'ready' })).toContain('Viewer');
  expect(writes()).toBe(before);
 });
 // A Company this Member does not belong to has no boards to list.
 await as('contributor', async client => { expect(await refused(client, 'list_boards', { company: 'rs-consultations' })).toContain('not a Member'); });
});
