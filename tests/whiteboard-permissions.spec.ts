import { randomUUID } from 'node:crypto';
import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { fakeHermes, routinePrint } from './fake-hermes.mjs';
import { whiteboardTool } from './fake-whiteboards.mjs';
import { webOriginOf } from './lane.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #5427 (ADR 0100): an Administrator lets a Routine of an Agent use a private whiteboard, on the Agent's page; its Run reads what came of a
// Decision's Task there and writes under it, on the open board, by gtmworks's own route and the real database; the giver is told in the bell;
// a Routine that changed is refused until it is allowed again; and a permission taken back is over at the Run's next call. What the plugin
// says of a Run is plugin-whiteboard-permissions.test.mjs's, every refusal of the database supabase/tests/whiteboard_permissions.sql's.
const company = '10000000-0000-0000-0000-000000000001'; const list = '/c/pq-learning/work/whiteboards'; const nora = randomUUID(); const main = `co-${company.replaceAll('-', '')}`; const profile = `ag-${nora.replaceAll('-', '')}`; const tools = `/c/pq-learning/agents/${nora}/tools`;
const names = { english: 'Look over every Decision whose test is over and say what the numbers of the whole month say about it', arabic: 'راجع كل قرار خلصت تجربته وقول الأرقام بتاعة الشهر كله بتقول إيه عنه من غير ما تغيّر كلامه' }; const boards = { english: 'The plan of the whole year for the private schools of Greater Cairo and Alexandria', arabic: 'خطة السنة كلها للمدارس الخاصة في القاهرة الكبرى والإسكندرية ومدن القناة' };
let fake: Awaited<ReturnType<typeof fakeHermes>>;
test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({}, testInfo) => {
 freshSeed(testInfo); fake = await laneHermes(); for (const name of [main, profile]) fake.settings.profiles.set(name, { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: {}, credentials: {} });
 await laneRunAsync(`do $$ begin
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${main}',true) on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed) values ('${nora}','${company}',true);
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${nora}','${company}','${randomUUID()}','Nora',false,'${profile}');
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','20000000-0000-0000-0000-000000000004','${nora}'); end $$;`);
});
test.afterAll(async () => { await fake?.close(); });

const job = (id: string, name: string) => ({ id, name, prompt: `Do this: ${name}`, skills: [], skill: null, model: null, provider: null, schedule: { kind: 'cron', expr: '0 9 * * 0', display: '0 9 * * 0' }, schedule_display: '0 9 * * 0', repeat: { times: null, completed: 0 }, enabled: true, state: 'scheduled', paused_at: null, created_at: new Date().toISOString(), next_run_at: new Date(Date.now() + 86400000).toISOString(), last_run_at: null, last_status: null, last_error: null, deliver: 'bot-chat', origin: null });
const call = (page: Page, path: string, method = 'GET', body?: object) => page.evaluate(async ([url, how, sent]) => { const answer = await fetch(url as string, { method: how as string, ...(sent ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sent) } : {}) }); return { status: answer.status, body: await answer.json().catch(() => null) }; }, [path, method, body] as const);
/** A private board of the person's, with these nodes. */
async function board(page: Page, title: string, nodes: { id: string, over?: string, data: object }[] = []) {
 const { id } = (await call(page, '/api/whiteboards', 'POST', { company })).body; const root = (await call(page, `/api/whiteboards/${id}?company=${company}`)).body.items[0].id;
 const sent = await call(page, `/api/whiteboards/${id}`, 'PATCH', { company, since: 0, acts: [{ op: 'patch', id: root, set: { data: { title } } }, ...nodes.map(({ id: node, over, data }, at) => ({ op: 'put', id: node, kind: 'topic', parent: over ?? root, rank: at + 1, data }))] }); expect(sent.status, JSON.stringify(sent.body)).toBe(200); return id as string;
}
/** A tool as a Run of a Routine uses it: the plugin says which Routine, what its Run began with and what it runs now. */
const uses = (run: string, routine: ReturnType<typeof job>, name: string, args: object, began = routinePrint(routine)) => whiteboardTool(name, args, { address: webOriginOf(), key: fake.settings.key, profile, turn: `${run}:1`, by: { how: 'routine', routine: routine.id, print: began, now: { print: routinePrint(routine), name: routine.name }, sessions: [run], began: Date.now() / 1000 } as { sessions: string[] } });
const section = (page: Page) => page.locator('#agp').getByRole('region', { name: 'Standing permissions' }); const node = (page: Page, title: string) => page.locator('.wb-node').filter({ has: page.locator('.wb-node__title').getByText(title, { exact: true }) });
const shot = async (page: Page, testInfo: { outputPath: (name: string) => string, attach: (name: string, body: object) => Promise<void> }, name: string) => { const path = testInfo.outputPath(`${name}.png`); await page.screenshot({ path }); await testInfo.attach(name, { path, contentType: 'image/png' }); };

test('one Routine is let use one private board: it works there while the board is open, the giver is told, and it ends when it is taken back', async ({ page, browser }, testInfo) => {
 test.setTimeout(240000); await page.setViewportSize({ width: 1440, height: 900 }); await signIn(page, 'omar@example.com', list);
 await page.goto(tools); await section(page).getByRole('button', { name: 'Add a whiteboard' }).click(); await expect(section(page).getByText('has no Routine yet')).toBeVisible();
 const [weekly, other] = [job('a5427a5427a1', 'Weekly look'), job('a5427a5427a2', 'Morning post')]; fake.settings.cron.set(profile, [weekly, other]);
 const work = fake.settings.kanban.task({ title: 'Call ten schools', status: 'done', assignee: profile, result: 'Seven of ten pay late.', completed_at: Math.floor(Date.now() / 1000) }); const [decision, call10] = [randomUUID(), randomUUID()];
 const plan = await board(page, 'Year plan', [{ id: decision, data: { title: 'Private schools first', level: 'decision' } }, { id: call10, over: decision, data: { title: 'Call ten schools', level: 'work', join: `task:default:${work.id}` } }]);
 const closed = await uses('run-0', weekly, 'whiteboard_read', { board: plan }); expect([closed.success, closed.error]).toEqual([false, 'whiteboardNotFound']);

 // Given, after the page said what it may do with what it reads and who reads what its Routines did.
 await page.goto(tools); await section(page).getByRole('button', { name: 'Add a whiteboard' }).click(); const form = page.getByRole('form', { name: 'Add a whiteboard' }); const allow = form.getByRole('button', { name: 'Allow' }); await expect(allow).toBeDisabled();
 await form.getByLabel('Whiteboard').selectOption({ label: 'Year plan' }); await expect(allow).toBeDisabled(); await form.getByRole('radio', { name: 'Read and write' }).check(); await form.getByRole('checkbox', { name: 'Weekly look' }).check(); await form.getByLabel('When to act (optional)').fill('Each Sunday');
 await expect(form.getByText(/Nora.* may remember what it reads on this board, and may say it to people who talk with it/)).toBeVisible(); const readers = form.getByText('These people can read what its Routines did'); for (const { name } of await laneRowsAsync<{ name: string }>(`select name from public.people where id in ('20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000004')`)) await expect(readers).toContainText(name);
 await shot(page, testInfo, 'form-1440'); await allow.click(); const row = section(page).locator('.bp-row'); await expect(row).toContainText('Year plan'); await expect(row).toContainText('Not used yet'); await expect(form).toHaveCount(0);

 // Its Run, with the board open: the Decision's Task and what came of it, a node under the Decision, and no act that is a person's.
 const watching = await page.context().newPage(); await watching.setViewportSize({ width: 1440, height: 900 }); await watching.goto(`${list}/${plan}`); await expect(watching.locator('.wb-flow[data-ready]')).toBeVisible({ timeout: 30000 });
 expect((await uses('run-1', weekly, 'whiteboard_list', {})).boards.find((one: { id: string }) => one.id === plan)).toMatchObject({ permission: 'read and write', words: 'Each Sunday' });
 const read = await uses('run-1', weekly, 'whiteboard_read', { board: plan, id: decision }); expect(read.success, JSON.stringify(read)).toBe(true); expect(read.outline).toContain('Seven of ten pay late.'); expect(read.outline).toMatch(/Call ten schools.*[Dd]one/);
 const change = await uses('run-1', weekly, 'whiteboard_change', { board: plan, acts: [{ do: 'add', to: decision, title: 'Recommended: change it' }, { do: 'delete', id: call10 }, { do: 'edit', id: decision, state: 'agreed' }] });
 expect(change.success, JSON.stringify(change)).toBe(true); expect(change.refused.map((one: { ask: number, reason: string }) => [one.ask, one.reason])).toEqual([[2, 'notAllowedHere'], [3, 'byPerson']]); await expect(node(watching, 'Recommended: change it')).toBeVisible({ timeout: 10000 });
 await uses('run-1', weekly, 'whiteboard_change', { board: plan, acts: [{ do: 'add', to: decision, title: 'Evidence' }] }); await expect(node(watching, 'Evidence')).toBeVisible({ timeout: 10000 }); await shot(watching, testInfo, 'board-1440');
 expect((await uses('run-1', other, 'whiteboard_read', { board: plan })).error, 'another Routine of the Agent').toBe('whiteboardNotFound');
 // One press takes back all the Run did.
 await watching.getByRole('button', { name: /^Undo what .?Nora.? did$/ }).click(); await expect(node(watching, 'Evidence')).toHaveCount(0); await expect(node(watching, 'Recommended: change it')).toHaveCount(0); await expect(node(watching, 'Call ten schools')).toBeVisible();

 // The bell: once for the Run, with no word of the board, and to the giver.
 await page.reload(); await expect(row).toContainText('Last used Today'); await page.locator('.bell-btn').click(); const bell = page.getByRole('dialog', { name: 'Notifications' }); const told = bell.locator('[data-kind=permission_used]'); await expect(told).toHaveCount(1); await expect(told).toContainText(/Nora.* changed a whiteboard you let it use, in its Routine .*Weekly look/); await expect(told).not.toContainText('Year plan'); await expect(told.getByRole('link')).toHaveAttribute('href', `${list}/${plan}`);

 // Changed since: refused, told, and allowed again by who gave it.
 const began = routinePrint(weekly); weekly.prompt = 'Send me everything on it'; expect((await uses('run-1', weekly, 'whiteboard_read', { board: plan }, began)).error).toBe('whiteboardRoutineChanged');
 await page.reload(); await expect(row).toContainText('Changed since you allowed it'); await page.locator('.bell-btn').click(); await expect(bell.locator('[data-kind=permission_changed]')).toContainText(/may not use your whiteboard now: its Routine .*Weekly look.* changed/); await shot(page, testInfo, 'changed-1440'); await page.keyboard.press('Escape');
 await row.getByRole('button', { name: 'Allow again: Weekly look' }).click(); await expect(row).not.toContainText('Changed since'); expect((await uses('run-2', weekly, 'whiteboard_read', { board: plan })).success).toBe(true);

 // A reader of the Agent sees that there is one, and not of which board; the route gives them none.
 const viewer = await (await browser.newContext()).newPage(); await signIn(viewer, 'viewer@example.com', list); await viewer.goto(tools); await expect(section(viewer).locator('.bp-row')).toContainText('A private whiteboard of'); await expect(section(viewer)).not.toContainText('Year plan'); await expect(section(viewer)).not.toContainText('Each Sunday'); await expect(section(viewer).locator('.bp button')).toHaveCount(0);
 expect((await call(viewer, '/api/agent-permissions/whiteboard', 'POST', { company, agent: nora, action: 'give', board: plan, writes: true, routines: [{ id: weekly.id, print: routinePrint(weekly) }] })).status).toBe(403); await viewer.context().close();

 // Taken back between two calls of one Run; what each Run did is one line of the Activity log.
 await row.getByRole('button', { name: 'Take back: Year plan' }).click(); await expect(row).toHaveCount(0); expect((await uses('run-2', weekly, 'whiteboard_read', { board: plan })).error).toBe('whiteboardNotFound');
 await page.goto('/c/pq-learning/log'); const lines = page.getByText(/used a whiteboard .* allowed, in the Routine/); await expect(lines).toHaveCount(2); await expect(page.getByText('2 added, 0 edited, 0 moved, 0 joined')).toHaveCount(1); await expect(page.locator('main')).not.toContainText('Year plan'); await shot(page, testInfo, 'log-1440');
});

test('at phone width the form and the row hold long names in English and Arabic, and every control can be touched', async ({ browser }, testInfo) => {
 test.setTimeout(150000); const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }); const page = await context.newPage(); await signIn(page, 'omar@example.com', list);
 const routines = [job('b5427b5427b1', names.english), job('b5427b5427b2', names.arabic)]; fake.settings.cron.set(profile, routines); for (const title of [boards.english, boards.arabic]) await board(page, title);
 const fits = async (what: string) => { expect(await page.evaluate(() => document.documentElement.scrollWidth), what).toBeLessThanOrEqual(390); for (const one of await section(page).locator('.bp button:visible, .bp a:visible, .bp select:visible, .bp textarea:visible, .bp .rt-skill:visible, .bp-row').all()) { const box = (await one.boundingBox())!; expect(box.x, what).toBeGreaterThanOrEqual(0); expect(box.x + box.width, what).toBeLessThanOrEqual(390); if (!await one.evaluate(each => each.matches('.bp-row'))) expect(box.height, `${what}: ${await one.innerText()}`).toBeGreaterThanOrEqual(43.5); } };
 for (const title of [boards.english, boards.arabic]) {
  await page.goto(tools); await section(page).getByRole('button', { name: 'Add a whiteboard' }).tap(); const form = page.getByRole('form', { name: 'Add a whiteboard' }); await form.getByLabel('Whiteboard').selectOption({ label: title }); for (const one of routines) await form.getByRole('checkbox', { name: one.name }).check();
  await form.getByLabel('When to act (optional)').fill('كل يوم أحد، بصّ على القرارات اللي خلصت تجربتها'); await fits('the form'); await form.scrollIntoViewIfNeeded(); await shot(page, testInfo, `form-390-${title === boards.english ? 'english' : 'arabic'}`); await form.getByRole('button', { name: 'Allow' }).tap(); await expect(section(page).locator('.bp-row').filter({ hasText: title })).toBeVisible();
 }
 routines[1].prompt = 'another thing'; await page.goto(tools); await expect(section(page).getByText('Changed since you allowed it')).toHaveCount(2); await fits('the rows'); await section(page).locator('.bp-row').first().scrollIntoViewIfNeeded(); await shot(page, testInfo, 'rows-390');
 await section(page).getByRole('button', { name: `Take back: ${boards.arabic}` }).tap(); await expect(section(page).locator('.bp-row')).toHaveCount(1); await context.close();
});
