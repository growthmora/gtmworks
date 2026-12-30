import { randomUUID } from 'node:crypto';
import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { fakeHermes } from './fake-hermes.mjs';
import { askedBy, whiteboardTool } from './fake-whiteboards.mjs';
import { webOriginOf } from './lane.mjs';
import { laneHermes } from './lane-hermes';
import { motionEnded } from './settled';
import { giveSharedSpace } from './shared-space';
import { signIn } from './sign-in';

// #5243 (ADR 0096): what came back when a Task was done, on its node and on the Decision over it, in the browser with the Engine's board
// behind it: at three widths, in English and Arabic; for a reader who may not open the Task, on the page and through an Agent; that the
// whiteboard's rows keep nothing of it; and what the answer for a hundred finished Tasks weighs. Which Decision and when are
// whiteboard-came-back.test.mjs's, and every kind of answer in the panel components/whiteboard-came-back.test.tsx's.
const company = '10000000-0000-0000-0000-000000000001'; const list = '/c/pq-learning/work/whiteboards'; const manager = '20000000-0000-0000-0000-000000000002';
const profile = `co-${company.replaceAll('-', '')}`; const [mona, payroll] = [randomUUID(), randomUUID()]; const profileOf = (agent: string) => `ag-${agent.replaceAll('-', '')}`;
let fake: Awaited<ReturnType<typeof fakeHermes>>;
test.describe.configure({ mode: 'default' });
test.beforeAll(async ({}, testInfo) => {
 freshSeed(testInfo); fake = await laneHermes();
 await laneRunAsync(`do $$ begin
  insert into public.agent_profiles(agent_id,company_id) values ('${mona}','${company}'),('${payroll}','${company}');
  insert into public.hermes_agents(id,company_id,name,is_default,profile) values ('${mona}','${company}','Mona',false,'${profileOf(mona)}'),('${payroll}','${company}','Payroll',false,'${profileOf(payroll)}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true) on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.member_agent_access(company_id,person_id,agent_id) select company_id,person_id,'${mona}' from public.members where company_id='${company}' and removed_at is null and role<>'owner' on conflict do nothing; end $$;`);
 fake.settings.profiles.set(profile, { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: {}, credentials: {} }); await giveSharedSpace(fake, company, { key: null });
});
test.afterAll(async () => { await fake?.close(); });

const call = (page: Page, path: string, method = 'GET', body?: object) => page.evaluate(async ([url, how, sent]) => { const answer = await fetch(url as string, { method: how as string, ...(sent ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sent) } : {}) }); return { status: answer.status, body: await answer.json().catch(() => null) }; }, [path, method, body] as const);
const ready = (page: Page) => expect(page.locator('.wb-flow[data-ready]')).toBeVisible({ timeout: 30000 });
const node = (page: Page, title: string) => page.locator('.wb-node').filter({ has: page.locator('.wb-node__title').getByText(title, { exact: true }) }); const side = (page: Page, title: string) => page.getByRole('complementary', { name: title }); const state = (page: Page, title: string) => node(page, title).locator('.wb-node__state');
const now = () => Math.floor(Date.now() / 1000);
/** A Task of an Agent's, which may be done already: what it says it brought back, at this second or another. */
const task = (title: string, agent = mona, more: object = {}): Omit<ReturnType<typeof fake.settings.kanban.task>, 'completed_at'> & { completed_at: number | null } => fake.settings.kanban.task({ title, status: 'running', assignee: profileOf(agent), ...more });
const finish = (one: ReturnType<typeof task>, result: string, at = now()) => { Object.assign(one, { status: 'done', result, completed_at: at }); };
type Node = { title: string, level?: string, note?: string, over?: string, join?: string };
/** A shared board of these nodes, its Decisions agreed to, opened. */
async function board(page: Page, nodes: Node[]) {
 const { id } = (await call(page, '/api/whiteboards', 'POST', { company })).body; const root = (await call(page, `/api/whiteboards/${id}?company=${company}`)).body.items[0].id; const ids = new Map(nodes.map(({ title }) => [title, randomUUID() as string]));
 const acts = [{ op: 'patch', id: root, set: { data: { title: 'Year' } } }, ...nodes.map(({ title, over, ...data }, at) => ({ op: 'put', id: ids.get(title), kind: 'topic', parent: over ? ids.get(over) : root, rank: at + 1, data: { title, ...data } }))]; const sent = await call(page, `/api/whiteboards/${id}`, 'PATCH', { company, acts, since: 0 }); expect(sent.status, JSON.stringify(sent.body)).toBe(200);
 for (const { title, level, note = '' } of nodes) if (level === 'decision') expect((await call(page, `/api/whiteboards/${id}/marks`, 'POST', { company, node: ids.get(title), do: 'agree', saw: { title, note, level, mark: null } })).status).toBe(200);
 await call(page, `/api/whiteboards/${id}`, 'POST', { company, do: 'share' }); await page.goto(`${list}/${id}`); await ready(page); return { id: id as string, ids };
}
const english = 'Private schools before the public ones'; const arabic = 'مفيش خصومات قبل نهاية الموسم'; const call10 = 'Call ten private schools'; const ask10 = 'اسأل عشر مدارس عن الخصم';
const reasons = 'They decide in a week.\n\n## What would change our mind\nHalf of them pay late.'; const [saidEnglish, saidArabic] = ['**Seven of ten** pay after the end of the term.\n\n- Three pay on time\n- Two asked for a discount\n\n| School | Pays |\n|---|---|\n| Nile | late |', '**سبعة من عشرة** قالوا إن الـ discount مش هو السبب.\n\n![صورة](https://evil.example/chart.png)\n\n<img src="https://evil.example/a.png">\n\n- المدرسة الأولى هترد بعد العيد'];

for (const [width, height] of [[1440, 900], [900, 900], [390, 844]] as const) test(`at ${width} a Task finished while the board is open comes back to its Decision, which needs a look until it is kept, in English and Arabic`, async ({ browser }, testInfo) => {
 test.setTimeout(150000); const phone = width === 390; const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, ...(phone ? { hasTouch: true, isMobile: true } : {}) }); const page = await context.newPage(); await signIn(page, 'omar@example.com', list); const outside: string[] = []; page.on('request', one => { if (one.url().includes('evil.example')) outside.push(one.url()); });
 const shot = async (name: string) => { const path = testInfo.outputPath(`${name}-${width}.png`); await page.screenshot({ path }); await testInfo.attach(`${name}-${width}`, { path, contentType: 'image/png' }); }; const fit = () => page.getByRole('button', { name: 'Fit to screen' }).click();
 const show = async (title: string) => { await expect(side(page, title)).toBeVisible(); await motionEnded(side(page, title), 'the panel'); return side(page, title); };
 const open = async (title: string) => { await fit(); const name = node(page, title).locator('.wb-node__title'); await (phone ? name.tap() : name.click()); await page.getByRole('button', { name: 'Open', exact: true }).click(); return show(title); };
 // From the list of its Decision, which is how a phone reaches work that is not on its screen.
 const work = async (decision: string, title: string) => { await (await open(decision)).getByRole('region', { name: 'What came back' }).getByRole('button', { name: title }).click(); return show(title); }; const close = async () => { await page.keyboard.press('Escape'); await expect(page.locator('.wb-side')).toHaveCount(0); };
 const [first, second, before] = [task(call10), task(ask10), task('Read last year')]; finish(before, 'Nothing new.', now() - 3600); const join = (one: { id: string }) => `task:default:${one.id}`;
 await board(page, [{ title: english, level: 'decision', note: reasons }, { title: call10, level: 'work', over: english, join: join(first) }, { title: 'Read last year', level: 'work', over: english, join: join(before) }, { title: arabic, level: 'decision', note: 'الكل بيستنى الموسم الجاي.' }, { title: ask10, level: 'work', over: arabic, join: join(second) }]);
 const look = page.getByRole('button', { name: /^Needs a look: / }); await expect(node(page, 'Read last year').locator('.wb-work[data-done]')).toBeVisible({ timeout: 10000 }); await expect(page.locator('.wb-node__state'), 'one finished before it was agreed to marks nothing').toHaveText(['Agreed', 'Agreed']); await expect(look).toHaveCount(0);

 // Finished: within one round of the read that is there, on the Work and on its Decision, and said once.
 finish(first, saidEnglish); await expect(state(page, english)).toHaveText('Needs a look', { timeout: 10000 }); await expect(state(page, arabic)).toHaveText('Agreed'); await expect(look).toHaveAccessibleName('Needs a look: 1'); await expect(page.locator('.wb-told').filter({ hasText: 'needs a look' })).toHaveText(/Private schools before the public ones.? needs a look: 1 Task came back\.$/); await expect(page.locator(`[role=treeitem][aria-label^="Decision: ${english}"]`)).toHaveAttribute('aria-label', /Needs a look: 1 Task came back/);
 finish(second, saidArabic); await expect(state(page, arabic)).toHaveText('Needs a look', { timeout: 10000 }); await fit(); await shot('map');
 let box = await work(english, call10); await expect(box.locator('.wb-came__of b').getByText('Seven of ten')).toBeVisible(); await expect(box.locator('.wb-came__of table')).toBeVisible(); await box.locator('.wb-came__of').evaluate(one => one.scrollIntoView({ block: 'center' })); await shot('work'); await close();
 box = await work(arabic, ask10); await expect(box.locator('.wb-came__of [dir=rtl]').first()).toContainText('سبعة من عشرة'); await expect(box.locator('.wb-came__of img')).toHaveCount(0); await box.locator('.wb-came__of').evaluate(one => one.scrollIntoView({ block: 'center' })); await shot('work-arabic'); await close();
 box = await open(arabic); const cameArabic = box.getByRole('region', { name: 'What came back' }); await expect(cameArabic.locator('.wb-came__words')).toContainText('سبعة من عشرة'); await shot('decision-arabic'); await close();
 box = await open(english); const came = box.getByRole('region', { name: 'What came back' }); await expect(box.locator('.wb-agree__now')).toContainText('1 Task came back'); await expect(came.locator('ul').first().locator('> li').first()).toContainText(call10); await expect(came.locator('ul').first().locator('> li').first()).toContainText('New'); await expect(came.locator('ul').first().locator('> li').first()).toContainText('Mona'); await expect(came.locator('ul').first().locator('> li').nth(1)).toContainText('Nothing new.'); await shot('decision');
 for (const one of await box.locator('button:visible').all()) { const own = (await one.boundingBox())!; expect(own.x + own.width).toBeLessThanOrEqual(width); if (phone) expect(own.height, await one.innerText()).toBeGreaterThanOrEqual(43.5); } expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

 // Kept, in a later second than it was finished in; and a Task finished after that brings the mark back.
 await expect.poll(() => now()).toBeGreaterThan(first.completed_at!); await box.getByRole('button', { name: 'Keep it' }).click(); await expect(box.locator('.wb-agree__now')).toContainText(/^Agreed Kept by /); await expect(came.getByText('New', { exact: true })).toHaveCount(0); await close(); await expect(look).toHaveAccessibleName('Needs a look: 1');
 finish(before, 'It changed after all.'); await expect(state(page, english)).toHaveText('Needs a look', { timeout: 10000 });
 // Taken out of Done, it takes its words and its mark with it.
 Object.assign(before, { status: 'ready', completed_at: null }); await expect(state(page, english)).toHaveText('Agreed', { timeout: 10000 }); box = await open(english); await expect(box).not.toContainText('It changed after all.'); await expect(box.getByRole('region', { name: 'What came back' })).toContainText('Still going'); await close();
 // The Engine does not answer: the board says so, and no mark comes or goes.
 await page.route('**/api/whiteboards/works', route => route.abort()); const unread = page.getByRole('status').filter({ hasText: 'What came back could not be read now.' }); await expect(unread).toBeVisible({ timeout: 10000 }); await expect(page.locator('.wb-node__state')).toHaveText(['Agreed', 'Needs a look']); await fit(); await shot('unread');
 await page.unroute('**/api/whiteboards/works'); await unread.getByRole('button', { name: 'Try again' }).click(); await expect(unread).toHaveCount(0); expect(outside).toEqual([]); await context.close();
});

test('a reader who may not open the Task gets neither its words nor its title, on the page and through an Agent, and the whiteboard keeps nothing of it', async ({ page, browser }, testInfo) => {
 test.setTimeout(120000); await page.setViewportSize({ width: 1440, height: 900 }); await signIn(page, 'omar@example.com', list); const secret = task('Salaries of the new teachers', payroll); const open = task(call10); const nobodys = task('Count the leftovers', mona, { assignee: null }); const join = `task:default:${secret.id}`;
 const { id, ids } = await board(page, [{ title: english, level: 'decision', note: reasons }, { title: 'A piece of work', level: 'work', over: english, join }, { title: call10, level: 'work', over: english, join: `task:default:${open.id}` }, { title: 'No Agent has it', level: 'work', over: english, join: `task:default:${nobodys.id}` }]); finish(nobodys, 'Forty boxes were left.'); finish(secret, 'Each is paid 9000 a month.'); finish(open, saidEnglish); await expect(page.locator('.wb-node__state')).toHaveText('Needs a look', { timeout: 10000 });
 await node(page, 'A piece of work').click(); await page.getByRole('button', { name: 'Open', exact: true }).click(); await expect(side(page, 'A piece of work')).toContainText('Each is paid 9000 a month.');

 const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }); const other = await context.newPage(); const answers: string[] = []; other.on('response', async answer => { if (answer.url().includes('/api/whiteboards')) answers.push(await answer.text().catch(() => '')); }); await signIn(other, 'manager@example.com', `${list}/${id}`); await ready(other); await expect(state(other, english)).toHaveText('Needs a look', { timeout: 10000 });
 await node(other, english).locator('.wb-node__title').click(); await other.getByRole('button', { name: 'Open', exact: true }).click(); const came = side(other, english).getByRole('region', { name: 'What came back' }); await expect(came).toContainText('Something came back that you cannot read.'); await expect(came).toContainText('Seven of ten'); await motionEnded(side(other, english), 'the panel'); { const path = testInfo.outputPath('closed-1440.png'); await other.screenshot({ path }); await testInfo.attach('closed-1440', { path, contentType: 'image/png' }); }
 // The secret's own words: a random id holds a bare 9000 now and then.
 expect(answers.join()).toContain('Seven of ten'); expect(answers.join()).not.toMatch(/Salaries|9000 a month|leftovers|Forty/); expect((await call(other, '/api/whiteboards/works', 'POST', { company, joins: [join] })).body.works[join]).toEqual({ state: 'closed', done: true, at: secret.completed_at! * 1000 + 999 }); await context.close();

 // An Agent answering that person, and the same Agent answering who may read it.
 const reads = (person: string) => { const session = randomUUID(); return whiteboardTool('whiteboard_read', { board: id, id: ids.get(english) }, { address: webOriginOf(), key: fake.settings.key, profile: profileOf(mona), turn: `${session}:1`, by: askedBy({ sessions: [session], author: `gtmworks:${person}:${randomUUID()}`, began: Date.now() / 1000 }) }); };
 const [theirs, mine] = [await reads(manager), await reads('20000000-0000-0000-0000-000000000001')]; expect(theirs).toMatchObject({ success: true }); expect(theirs.outline).toContain('that this person may not read'); expect(theirs.outline).toContain('needs a look: 3 Tasks came back since'); expect(theirs.outline).toContain('| **Seven of ten** pay after'); expect(JSON.stringify(theirs)).not.toMatch(/Salaries|9000 a month|leftovers|Forty/); expect(mine.outline).toContain('| Each is paid 9000 a month.');
 // A Task with no Agent, whose leave stands on gtmworks's own row beside it.
 expect(mine.outline).toContain('| Forty boxes were left.'); expect(mine.outline).not.toContain('could not be read');

 // Nothing of what came back is on any row of the whiteboard's.
 const tables = (await laneRowsAsync<{ name: string }>("select tablename as name from pg_tables where schemaname='public' and tablename like 'whiteboard%'")).map(one => one.name); expect(tables.length).toBeGreaterThan(2);
 for (const table of tables) expect((await laneRowsAsync<{ row: string }>(`select t::text as row from public.${table} t`)).map(one => one.row).join('\n'), table).not.toMatch(/Seven of ten|9000 a month|Salaries|Forty|leftovers/);
});

test('the words of a hundred finished Tasks come with the read that is there, once', async ({ page }, testInfo) => {
 test.setTimeout(120000); await page.setViewportSize({ width: 1440, height: 900 }); await signIn(page, 'omar@example.com', list); const words = (at: number) => `School ${at} answered: قالوا إن السعر مناسب لو الدفع على مرتين. ${'They stay for three years and ask for one visit. '.repeat(30)}`;
 const tasks = Array.from({ length: 100 }, (_, at) => { const one = task(`Call school ${at}`); finish(one, words(at), now() - 60); return one; }); const joins = tasks.map(one => `task:default:${one.id}`);
 const rounds: { held: number, whole: number, zipped: number, today: number, todayZipped: number }[] = []; const weigh = async (text: string) => page.evaluate(async said => [new Blob([said]).size, (await new Response(new Blob([said]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()).byteLength], text);
 const answers: { sent: string, said: string }[] = []; page.on('response', async answer => { if (answer.url().endsWith('/api/whiteboards/works')) answers.push({ sent: answer.request().postData() ?? '', said: await answer.text() }); }); const engine = () => fake.settings.managementRequests.filter(request => (String(request.path).match(/[?&]task=/g) ?? []).length === 100).length; const asked = engine();
 await board(page, [{ title: english, level: 'decision' }, ...joins.map((join, at) => ({ title: `Node ${at}`, level: 'work', over: english, join }))]); await expect.poll(() => answers.length, { timeout: 25000 }).toBeGreaterThanOrEqual(2);
 for (const { sent, said } of answers.slice(0, 2)) {
  // The same answer as it was before this ticket: each Task's title, status and Agent.
  const before = JSON.stringify({ ...JSON.parse(said), works: Object.fromEntries(Object.entries(JSON.parse(said).works as Record<string, object>).map(([join, work]) => [join, Object.fromEntries(Object.entries(work).filter(([key]) => !['came', 'at'].includes(key)))])) }); const [[whole, zipped], [today, todayZipped]] = [await weigh(said), await weigh(before)]; rounds.push({ held: Object.keys(JSON.parse(sent).held ?? {}).length, whole, zipped, today, todayZipped });
 }
 const said = rounds.map(one => `holding ${one.held}: ${one.whole} bytes (${one.zipped} gzipped), before #5243 ${one.today} (${one.todayZipped})`).join('; '); console.log(`100 finished Tasks, ${said}`); testInfo.annotations.push({ type: 'size', description: said });
 expect(rounds.map(one => one.held)).toEqual([0, 100]); expect(answers[1].said).not.toContain('They stay for three years'); expect(rounds[1].whole).toBeLessThan(rounds[1].today * 1.8); expect(rounds[0].whole).toBeLessThan(120_000); expect(engine() - asked, 'one read of the Engine for each round, as before').toBe(answers.length);
 await expect(state(page, english)).toHaveText('Agreed');
});

test('an Agent joins the Task it made with the key it read, and a press on the same node answers that Task (#5425): its status on the page, its Decision to look over once it is done, one press back, and another key once a person unjoined it', async ({ page }) => {
 test.setTimeout(150000); await page.setViewportSize({ width: 1440, height: 900 }); await signIn(page, 'omar@example.com', list); const omar = '20000000-0000-0000-0000-000000000001'; const flyers = 'Print the flyers';
 const { id, ids } = await board(page, [{ title: english, level: 'decision', note: reasons }, { title: call10, level: 'work', over: english }, { title: flyers, level: 'work', over: english }]);
 const tool = (name: 'whiteboard_read' | 'whiteboard_change', args: object, turn = 'one') => { const session = randomUUID(); return whiteboardTool(name, { board: id, ...args }, { address: webOriginOf(), key: fake.settings.key, profile: profileOf(mona), turn: `${session}:${turn}`, by: askedBy({ sessions: [session], author: `gtmworks:${omar}:${randomUUID()}`, began: Date.now() / 1000 }) }); };
 const keyOf = async (title: string) => /no Task, key: ([0-9a-f-]{36})/.exec((await tool('whiteboard_read', { id: ids.get(title) })).outline as string)?.[1]; const kanban = fake.settings.kanban; const keyed = (key: string) => kanban.tasks.filter(one => one.idempotency_key === key);
 const joinOf = async (title: string) => (await laneRowsAsync<{ join: string | null }>(`select data->>'join' as join from public.whiteboard_items where board_id='${id}' and id='${ids.get(title)}'`))[0].join;

 // Made as the Engine's kanban_create makes it, then joined: drawn and followed as a join of a person's is.
 const key = (await keyOf(call10))!; const made = kanban.create({ title: call10, assignee: profileOf(mona), idempotency_key: key }); Object.assign(made, { created_by: profileOf(mona), status: 'running' });
 expect(await tool('whiteboard_change', { acts: [{ do: 'edit', id: ids.get(call10), task: made.id }] })).not.toHaveProperty('refused'); const mark = node(page, call10).locator('.wb-work'); await expect(mark).toContainText('Running', { timeout: 10000 }); expect(await joinOf(call10)).toBe(`task:default:${made.id}`);
 finish(made as ReturnType<typeof task>, saidEnglish); await expect(state(page, english)).toHaveText('Needs a look', { timeout: 10000 });

 // One press takes the last turn back, the join with the rest of it; the Task stays.
 const theirs = (await keyOf(flyers))!; const flyer = kanban.create({ title: flyers, assignee: profileOf(mona), idempotency_key: theirs }); flyer.created_by = profileOf(mona);
 await tool('whiteboard_change', { acts: [{ do: 'edit', id: ids.get(flyers), task: flyer.id }, { do: 'add', to: ids.get(english), title: 'Ask the bank' }] }, 'two'); await expect(node(page, flyers).locator('.wb-work')).toBeVisible({ timeout: 10000 }); await expect(node(page, 'Ask the bank')).toBeVisible();
 const undo = page.getByRole('button', { name: /^Undo what .?Mona.? did$/ }); await undo.click({ timeout: 20000 }); await expect(node(page, 'Ask the bank')).toHaveCount(0); await expect(node(page, flyers).locator('.wb-work')).toHaveCount(0); await expect.poll(() => joinOf(flyers)).toBeNull(); expect(keyed(theirs)).toHaveLength(1);

 // A person's own press on that node, by Kanban's form: the one Task there is, and it is still the Agent's.
 await node(page, flyers).locator('.wb-node__title').click(); await page.getByRole('button', { name: 'Open', exact: true }).click(); await side(page, flyers).getByRole('button', { name: 'Make a Task' }).click(); const form = page.getByRole('dialog').filter({ hasText: 'New task' }); await form.getByRole('button', { name: 'Add task' }).click();
 await form.getByRole('button', { name: 'Open the task' }).click({ timeout: 15000 }); await expect(form).toHaveCount(0); await expect.poll(() => joinOf(flyers)).toBe(`task:default:${flyer.id}`); expect(keyed(theirs)).toHaveLength(1); expect(await laneRowsAsync(`select 1 from public.kanban_cards where task_id='${flyer.id}'`)).toEqual([]);

 // Unjoined by a person, the node asks for another Task; and nothing of the Task's is on the board's rows but its id.
 await page.getByRole('toolbar', { name: 'Node tools' }).getByRole('button', { name: 'Task or Plan card' }).click(); await page.getByRole('button', { name: 'Unjoin' }).click(); await expect.poll(() => joinOf(flyers)).toBeNull(); const next = await keyOf(flyers); expect(next).toMatch(/^[0-9a-f-]{36}$/); expect(next).not.toBe(theirs);
 expect((await laneRowsAsync<{ row: string }>(`select t::text as row from public.whiteboard_items t where board_id='${id}'`)).map(one => one.row).join('\n')).not.toMatch(/Seven of ten|unning/);
});
