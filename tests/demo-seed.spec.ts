import { test, expect, freshSeed, laneRowsAsync } from './fresh-seed';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { laneHermes } from './lane-hermes';
import { laneEngineRecords } from './spec-engine-records';
import { signIn } from './sign-in';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// #3921: one command fills the local app with one believable marketing team, with no model call and no provider key. The
// company, its people and their Roles live in gtmworks; every Agent-side record (profiles, Team chat, Conversations,
// Kanban Tasks, Routines) lives in the Engine, written through its own routes. A second run leaves one copy.

const slug = 'copperleaf-coffee';
const demoEmails = ['maya.chen@example.com', 'jonah.reed@example.com', 'layla.haddad@example.com', 'theo.park@example.com'];
test.setTimeout(180000);
let fake: Awaited<ReturnType<typeof laneHermes>>;
let first: Awaited<ReturnType<typeof import('../scripts/demo-seed.mjs').seedDemo>>;
let second: Awaited<ReturnType<typeof import('../scripts/demo-seed.mjs').seedDemo>>;

type DemoSummary = {
  company: { id: string, slug: string, name: string },
  agents: Record<string, { id: string, profile: string, name: string }>,
  conversations: { key: string, id: string, session: string, agent: string }[],
  leadProfile: string,
  planBoard: { id: string, name: string, lists: number, cards: number },
};

// Run in a child Node process: Playwright compiles the spec's static imports to CommonJS, and the seed's native ESM
// modules (lib/engine/handle.mjs among them) are reached by that graph, so they must load outside the test runner.
const execFileAsync = promisify(execFile);
const runSeed = async () => {
  const target = pathToFileURL(resolve('scripts/demo-seed.mjs')).href;
  const { stdout } = await execFileAsync(process.execPath, ['--input-type=module', '-e',
    `const { seedDemo } = await import(${JSON.stringify(target)}); process.stdout.write(JSON.stringify(await seedDemo()));`],
    { cwd: process.cwd(), encoding: 'utf8', timeout: 120000, env: process.env });
  return JSON.parse(stdout) as Awaited<ReturnType<typeof import('../scripts/demo-seed.mjs').seedDemo>>;
};

test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({}, testInfo) => {
  freshSeed(testInfo);
  laneEngineRecords();
  fake = await laneHermes();
  first = await runSeed();
});
test.afterAll(async () => { await fake?.close(); });

const counts = async () => {
  const company = String((await laneRowsAsync<{ id: string }>(`select id from public.companies where slug='${slug}'`))[0]?.id);
  const one = async (sql: string) => Number((await laneRowsAsync<{ n: number }>(sql))[0]?.n);
  return {
    company,
    companies: await one(`select count(*)::int as n from public.companies where slug='${slug}'`),
    people: await one(`select count(*)::int as n from public.people p join public.members m on m.person_id=p.id join public.companies c on c.id=m.company_id where c.slug='${slug}'`),
    roles: (await laneRowsAsync<{ role: string, n: number }>(`select m.role::text as role,count(*)::int as n from public.members m join public.companies c on c.id=m.company_id where c.slug='${slug}' group by m.role order by m.role::text`)).map(row => `${row.role}:${Number(row.n)}`),
    agents: await one(`select count(*)::int as n from public.hermes_agents a join public.companies c on c.id=a.company_id where c.slug='${slug}'`),
    looks: await one(`select count(distinct l.colour)::int as n from public.agent_looks l join public.hermes_agents a on a.id=l.agent_id join public.companies c on c.id=a.company_id where c.slug='${slug}'`),
    conversations: await one(`select count(*)::int as n from public.conversations v join public.companies c on c.id=v.company_id where c.slug='${slug}'`),
    writers: await one(`select count(*)::int as n from public.team_chat_writers w join public.companies c on c.id=w.company_id where c.slug='${slug}'`),
    boards: await one(`select count(*)::int as n from plan_board.boards b join public.companies c on c.id=b.company_id where c.slug='${slug}' and b.name='Autumn Campaign'`),
    lists: await one(`select count(*)::int as n from plan_board.lists l join plan_board.boards b on b.id=l.board_id join public.companies c on c.id=b.company_id where c.slug='${slug}' and b.name='Autumn Campaign'`),
    cards: await one(`select count(*)::int as n from plan_board.cards k join plan_board.boards b on b.id=k.board_id join public.companies c on c.id=b.company_id where c.slug='${slug}' and b.name='Autumn Campaign'`),
    boardMembers: await one(`select count(*)::int as n from plan_board.members m join plan_board.boards b on b.id=m.board_id join public.companies c on c.id=b.company_id where c.slug='${slug}' and b.name='Autumn Campaign'`),
    comments: await one(`select count(*)::int as n from plan_board.comments k join plan_board.cards d on d.id=k.card_id join plan_board.boards b on b.id=d.board_id join public.companies c on c.id=b.company_id where c.slug='${slug}' and b.name='Autumn Campaign'`),
    checklistItems: await one(`select count(*)::int as n from plan_board.checklist_items i join plan_board.checklists k on k.id=i.checklist_id join plan_board.cards d on d.id=k.card_id join plan_board.boards b on b.id=d.board_id join public.companies c on c.id=b.company_id where c.slug='${slug}' and b.name='Autumn Campaign'`),
  };
};

test('one command fills one believable marketing team, and every Agent-side record is in the Engine with no model call', async () => {
  test.setTimeout(120000);
  const demo = first as unknown as DemoSummary;
  const before = await counts();
  expect(before.companies).toBe(1);
  expect(before.people).toBe(4);
  expect(before.roles).toEqual(['contributor:1', 'manager:1', 'owner:1', 'viewer:1']);
  expect(before.agents).toBe(5);
  expect(before.looks).toBe(5);
  expect(before.conversations).toBe(3);
  expect(before.writers).toBe(3);
  expect(before.boards).toBe(1);
  expect(before.lists).toBe(5);
  expect(before.cards).toBe(8);
  expect(before.boardMembers).toBe(4);
  expect(before.comments).toBe(10);
  expect(before.checklistItems).toBe(20);

  const emails = (await laneRowsAsync<{ email: string }>(`select u.email from auth.users u join public.people p on p.id=u.id join public.members m on m.person_id=p.id join public.companies c on c.id=m.company_id where c.slug='${slug}' order by u.email`)).map(row => row.email);
  expect(emails).toEqual([...demoEmails].sort());
  for (const email of emails) expect(email.endsWith('@example.com')).toBe(true);

  // Each Agent has its own Engine profile with an About, and the four made Agents are in the Company's list.
  expect(Object.keys(demo.agents).sort()).toEqual(['ads', 'copywriter', 'designer', 'lead', 'seo']);
  for (const [key, agent] of Object.entries(demo.agents)) {
    const profile = fake.settings.profiles.get(agent.profile);
    expect(profile, `${key}'s Engine profile`).toBeTruthy();
    expect(profile?.description?.length ?? 0).toBeGreaterThan(20);
  }
  // The Company itself is one row and its people have their Roles.
  const roles = await laneRowsAsync<{ name: string, role: string }>(`select p.name,m.role::text as role from public.members m join public.people p on p.id=m.person_id join public.companies c on c.id=m.company_id where c.slug='${slug}' order by m.role::text`);
  expect(roles).toEqual([
    { name: 'Layla Haddad', role: 'contributor' }, { name: 'Jonah Reed', role: 'manager' },
    { name: 'Maya Chen', role: 'owner' }, { name: 'Theo Park', role: 'viewer' },
  ]);

  // The Board has a Task in every Engine workflow column, all in the Engine and none started by a model.
  const board = fake.settings.kanban.board();
  const byColumn = Object.fromEntries(board.columns.map(column => [column.name, column.tasks.length]));
  expect(Object.keys(byColumn)).toEqual(['triage', 'todo', 'scheduled', 'ready', 'running', 'blocked', 'review', 'done']);
  for (const [column, total] of Object.entries(byColumn)) expect(total, `${column} column`).toBeGreaterThan(0);
  expect(Object.values(byColumn).reduce((a, b) => a + b, 0)).toBe(9);
  expect(fake.settings.runs).toHaveLength(0);
  expect(fake.settings.modelCalls).toHaveLength(0);
  expect(fake.settings.requests.some(request => /\/v1\/runs(?:\/|$)/.test(String(request.path)))).toBe(false);

  // The Routines live on the Agents' own Engine profiles.
  const routineNames = [...fake.settings.cron.values()].flatMap(jobs => jobs.map(job => job.name)).sort();
  expect(routineNames).toEqual(['Newsletter draft', 'Search ranking check', 'Weekly ad spend check', 'Weekly shot list']);

  // The Team chat and the three private Conversations are Engine sessions; the people's Arabic messages are preserved.
  expect(fake.settings.sessions.size).toBe(4);
  const team = fake.settings.sessions.get('copperleaf-team-chat');
  expect(team?.profile).toBe(demo.leadProfile);
  expect(team?.messages).toHaveLength(6);
  expect(fake.settings.sessionTitles.get(`${demo.leadProfile}:copperleaf-team-chat`)).toBe('Bot Chat');
  for (const chat of demo.conversations) {
    const session = fake.settings.sessions.get(chat.session);
    expect(session?.messages, chat.session).toHaveLength(4);
    expect(session?.messages.some(message => message.role === 'user' && /[\u0600-\u06FF]/.test(String(message.content)))).toBe(chat.key === 'arabic-search');
  }
  const peopleArabic = [...fake.settings.sessions.values()].flatMap(session => session.messages.filter(message => message.role === 'user' && /[\u0600-\u06FF]/.test(String(message.content))));
  expect(peopleArabic).toHaveLength(2);
  // Every stored Conversation row names an Engine session, and no words of a message are in gtmworks's database.
  expect(demo.conversations.map(chat => chat.id).sort()).toEqual(['d0c0ffee-0000-4000-8000-000000000001', 'd0c0ffee-0000-4000-8000-000000000002', 'd0c0ffee-0000-4000-8000-000000000003']);
  const stored = await laneRowsAsync<{ n: number }>(`select count(*)::int as n from public.conversations where company_id='${before.company}' and hermes_session_id is not null and agent_id is not null`);
  expect(stored[0]?.n).toBe(3);
  const wordsInDb = await laneRowsAsync<{ n: number }>(`select count(*)::int as n from public.conversations where company_id='${before.company}' and (agent_name ilike '%Morning Lead%' or agent_name ilike '%autumn roast%')`);
  expect(wordsInDb[0]?.n).toBe(0);

  // Numbers has finished Tasks from this week on the board, and the Plan board has its labels and cards.
  expect(board.columns.find(column => column.name === 'done')?.tasks).toHaveLength(2);
  const labels = await laneRowsAsync<{ name: string }>(`select l.name from plan_board.labels l join plan_board.boards b on b.id=l.board_id join public.companies c on c.id=b.company_id where c.slug='${slug}' and b.name='Autumn Campaign' order by l.name`);
  expect(labels.map(row => row.name)).toEqual(expect.arrayContaining(['Design', 'Email', 'Launch', 'Paid', 'SEO', 'Social']));
});

test('running it twice leaves one copy, and Lead\'s imported Bot Chat is found and accepts a team-chat send', async ({ page }) => {
  test.setTimeout(120000);
  const demo = first as unknown as DemoSummary;
  const again = second as unknown as DemoSummary;
  const before = await counts();
  const tasksBefore = fake.settings.kanban.board().columns.map(column => [column.name, column.tasks.map(task => task.id).sort()]);
  const sessionsBefore = [...fake.settings.sessions].map(([id, session]) => [id, session.messages.length, session.messages.map(message => message.content)]);
  const routinesBefore = [...fake.settings.cron.values()].reduce((total, jobs) => total + jobs.length, 0);

  second = await runSeed();
  const after = await counts();
  expect(after).toEqual(before);
  expect(again.planBoard).toEqual(demo.planBoard);
  expect(fake.settings.kanban.board().columns.map(column => [column.name, column.tasks.map(task => task.id).sort()])).toEqual(tasksBefore);
  expect([...fake.settings.sessions].map(([id, session]) => [id, session.messages.length, session.messages.map(message => message.content)])).toEqual(sessionsBefore);
  expect([...fake.settings.cron.values()].reduce((total, jobs) => total + jobs.length, 0)).toBe(routinesBefore);
  expect(fake.settings.runs).toHaveLength(0);
  expect(fake.settings.modelCalls).toHaveLength(0);

  // Lead's Team chat is the imported Bot Chat, found by gtmworks's team-chat read, with its people named by the writer rows.
  await signIn(page, 'maya.chen@example.com', `/c/${slug}/chats`);
  const leadId = demo.agents.lead!.id;
  const read = await page.request.get(`/api/team-chat?company=${demo.company.id}&agent=${leadId}`);
  expect(read.ok()).toBe(true);
  const readBody = await read.json() as { messages: { author: string, author_name: string, body: string }[] };
  const fromPeople = readBody.messages.filter(message => message.author === 'person');
  expect(fromPeople.map(message => message.author_name)).toEqual(['Maya Chen', 'Layla Haddad', 'Maya Chen']);
  expect(fromPeople[1]?.body).toContain('صباح الخير يا فريق');
  expect(readBody.messages.some(message => message.author === 'agent' && message.body.includes('I have pulled the plan together'))).toBe(true);

  // One send on the imported session is taken by the Engine's Run API, with no model call and without waiting for a reply.
  const sendKey = randomUUID();
  const sent = await page.request.post('/api/team-chat', { data: { company: demo.company.id, agent: leadId, message: 'One more thing for the launch week.', sendKey } });
  expect(sent.status()).toBe(202);
  const sentBody = await sent.json() as { state: string, run: string };
  expect(sentBody.state).toBe('started');
  const run = fake.settings.runs.find(one => one.id === sentBody.run);
  expect(run?.profile).toBe(demo.leadProfile);
  expect(run?.session).toBe('copperleaf-team-chat');
  expect(run?.input).toBe('Message from Maya Chen: One more thing for the launch week.');
  expect(fake.settings.modelCalls).toHaveLength(0);
});
