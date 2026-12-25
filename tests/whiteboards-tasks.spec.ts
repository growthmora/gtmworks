import { randomUUID } from 'node:crypto';
import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { giveSharedSpace } from './shared-space';
import { signIn } from './sign-in';

// #5149: a branch of a whiteboard becomes Tasks that wait for each other, read back from the test Engine. Which Tasks and which order
// is tests/whiteboard-branch-tasks.test.mjs's, the window alone tests/components/whiteboard-tasks.test.tsx's.
const company = '10000000-0000-0000-0000-000000000001'; const slug = 'rs-learning'; const list = `/c/${slug}/work/whiteboards`; const omar = '20000000-0000-0000-0000-000000000001';
const profile = `co-${company.replaceAll('-', '')}`; const ads = randomUUID(); const adsProfile = `ag-${ads.replaceAll('-', '')}`;
const longEnglish = 'Print the flyers for the opening week and hand them out at the gate of the university every morning'; const longArabic = 'تصميم منشورات افتتاح المحل وتوزيعها على طلبة الجامعة وسكان وسط البلد كل صباح طول الأسبوع الأول';
let fake: Awaited<ReturnType<typeof fakeHermes>>;
test.describe.configure({ mode: 'default' });
test.beforeAll(async ({}, testInfo) => {
 freshSeed(testInfo); fake = await laneHermes();
 await laneRunAsync(`do $$ begin
  insert into public.agent_profiles(agent_id,company_id) values ('${ads}','${company}'); insert into public.hermes_agents(id,company_id,name,is_default,profile) values ('${ads}','${company}','Ads',false,'${adsProfile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true) on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.member_agent_access(company_id,person_id,agent_id) select company_id,person_id,'${ads}' from public.members where company_id='${company}' and removed_at is null and role<>'owner' on conflict do nothing; end $$;`);
 fake.settings.profiles.set(profile, { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: {}, credentials: {} }); await giveSharedSpace(fake, company, { key: null });
});
test.afterAll(async () => { await fake?.close(); });

const ask = (page: Page, path: string, method = 'GET', body?: object) => page.evaluate(async ([url, how, sent]) => { const answer = await fetch(url as string, { method: how as string, headers: sent ? { 'content-type': 'application/json' } : {}, body: sent ? JSON.stringify(sent) : undefined }); const said = await answer.text(); return { status: answer.status, body: said ? JSON.parse(said) : null }; }, [path, method, body] as const);
const ready = (page: Page) => expect(page.locator('.wb-flow[data-ready]')).toBeVisible({ timeout: 30000 });
const node = (page: Page, title: string) => page.locator('.wb-node').filter({ has: page.locator('.wb-node__title').getByText(title, { exact: true }) });
/** A shared board whose lines are nodes, each under the one it is indented below, and arrows by their nodes' titles; opened. */
async function board(page: Page, lines: string[], arrows: [string, string][] = []) {
 const id = (await ask(page, '/api/whiteboards', 'POST', { company })).body.id as string; const root = (await ask(page, `/api/whiteboards/${id}?company=${company}`)).body.items[0].id as string; const path = [root]; const ids = new Map<string, string>();
 const nodes = lines.map((line, at) => { const title = line.trim(); const depth = line.length - line.trimStart().length; const made = randomUUID(); ids.set(title, made); path.length = depth + 1; const parent = path[depth]; path.push(made); return { op: 'put', id: made, kind: 'topic', parent, rank: at + 1, data: { title, note: `Note of ${title}` } }; });
 const sent = await ask(page, `/api/whiteboards/${id}`, 'PATCH', { company, since: 0, acts: [{ op: 'patch', id: root, set: { data: { title: 'Opening' } } }, ...nodes, ...arrows.map(([from, to]) => ({ op: 'put', id: randomUUID(), kind: 'arrow', data: { from: ids.get(from), to: ids.get(to) } }))] });
 expect(sent.status, JSON.stringify(sent.body)).toBe(200); expect((await ask(page, `/api/whiteboards/${id}`, 'POST', { company, do: 'share' })).status).toBe(200); await page.goto(`${list}/${id}`); await ready(page); return id;
}
const windowOf = (page: Page) => page.getByRole('dialog', { name: 'Turn into Tasks' });
const turn = async (page: Page, title: string) => { await node(page, title).locator('.wb-node__title').click(); await page.getByRole('button', { name: 'Turn into Tasks' }).click(); const box = windowOf(page); await expect(box).toBeVisible(); await expect(box.locator('option', { hasText: 'Ads' }).first()).toBeAttached(); return box; };
const madeOn = (id: string) => fake.settings.kanban.tasks.filter(task => String(task.body).includes(`${list}/${id}`));
/** Each Task made on a board with the titles of those it waits for, as the Engine holds them. */
const waits = (id: string) => Object.fromEntries(madeOn(id).map(task => [task.title, (fake.settings.kanban.detail(task.id)?.links.parents ?? []).map((parent: string) => fake.settings.kanban.tasks.find(one => one.id === parent)?.title).sort().join(' + ')]));
const statusOf = (id: string, title: string) => madeOn(id).find(task => task.title === title)?.status ?? '';

test('ten nodes become ten Tasks by one window and one press, each waiting for the right one, and the next becomes ready by itself', async ({ page }) => {
 test.setTimeout(120000); await page.setViewportSize({ width: 1440, height: 900 }); await signIn(page, 'omar@example.com', list);
 const id = await board(page, ['Launch', ' Words', '  Draft', '  Check', '  Translate', ' Film', '  Shoot', '  Cut', ' Site', '  Page', '  Form', ' Ads plan', ' Budget', ' Party']); const all = fake.settings.kanban.tasks.length;
 // Shut, it leaves everything as it was.
 const first = await turn(page, 'Launch'); await expect(first).toContainText('10 Tasks will be made'); const before = (await ask(page, `/api/whiteboards/${id}?company=${company}`)).body.board.seq; await first.getByRole('button', { name: 'Cancel' }).click(); await expect(first).toHaveCount(0);
 expect(fake.settings.kanban.tasks.length).toBe(all); expect((await ask(page, `/api/whiteboards/${id}?company=${company}`)).body.board.seq).toBe(before);
 const box = await turn(page, 'Launch'); await box.getByLabel('Agent for all of them').selectOption('Ads'); await expect(box).toContainText('10 Tasks will be made, 1 can start at once'); await box.getByLabel('Agent for Party').selectOption('No Agent'); await expect(box.locator('li', { has: page.getByLabel('Agent for Party') })).toContainText('No Agent, so it will not start');
 await box.getByRole('button', { name: 'Make 10 Tasks' }).click(); await expect(box).toHaveCount(0, { timeout: 60000 });
 expect(waits(id)).toEqual({ Draft: '', Check: 'Draft', Translate: 'Check', Shoot: 'Translate', Cut: 'Shoot', Page: 'Cut', Form: 'Page', 'Ads plan': 'Form', Budget: 'Ads plan', Party: 'Budget' }); expect(madeOn(id)).toHaveLength(10);
 expect(String(madeOn(id).find(task => task.title === 'Check')?.body)).toMatch(/^Under: Opening › Launch › Words\n\nNote of Check\n\nFrom a whiteboard: /); expect(madeOn(id).find(task => task.title === 'Party')?.assignee ?? null).toBeNull();
 // Only the first could start; done, the next is ready with nobody's help.
 expect(['ready', 'running']).toContain(statusOf(id, 'Draft')); for (const task of madeOn(id)) if (task.title !== 'Draft') expect(task.status, task.title).toBe('todo');
 fake.settings.kanban.status(madeOn(id)[0].id, 'done', { summary: 'Written' }); expect(statusOf(id, 'Check')).toBe('ready'); expect(statusOf(id, 'Translate')).toBe('todo');
 // Every node says its Task, and the log says who made each.
 await expect(page.locator('.wb-node .wb-work')).toHaveCount(10); await expect(node(page, 'Draft').locator('.wb-work')).toContainText('Done', { timeout: 10000 });
 const logged = await laneRowsAsync<{ actor_id: string, title: string }>(`select actor_id, details->>'title' as title from public.company_log where action='kanban_card_made' and details->>'task_id' in (${madeOn(id).map(task => `'${task.id}'`).join(',')})`); expect(logged).toHaveLength(10); expect(new Set(logged.map(row => row.actor_id))).toEqual(new Set([omar]));
});

test('side by side an arrow still holds its two; an answer lost, a second press and a reload in the middle make no Task twice', async ({ page }) => {
 test.setTimeout(120000); await page.setViewportSize({ width: 1440, height: 900 }); await signIn(page, 'omar@example.com', list); const id = await board(page, ['Week', ' One', ' Two', ' Three', ' Four', ' Five'], [['Four', 'Two']]);
 const box = await turn(page, 'Week'); await box.getByRole('switch', { name: 'Side by side' }).click(); await box.getByLabel('Agent for all of them').selectOption('Ads'); await expect(box).toContainText('5 Tasks will be made, 4 can start at once');
 // The second answer is lost on its way; the fourth Task is never asked for, and the page is loaded again in the middle.
 let asked = 0; let held = () => {}; const out = new Promise<void>(done => { held = done; });
 await page.route('**/api/whiteboards/*/tasks**', async route => { asked += 1; if (asked === 2) { await route.fetch(); await route.abort(); } else if (asked === 5) held(); else await route.fallback(); });
 await box.getByRole('button', { name: 'Make 5 Tasks' }).dblclick(); await out; expect(madeOn(id)).toHaveLength(3); await page.reload(); await page.unroute('**/api/whiteboards/*/tasks**'); await ready(page); await expect(page.locator('.wb-node .wb-work')).toHaveCount(3);
 const again = await turn(page, 'Week'); await expect(again).toContainText('2 Tasks will be made'); await again.getByRole('switch', { name: 'Side by side' }).click(); await again.getByRole('button', { name: 'Make 2 Tasks' }).click(); await expect(again).toHaveCount(0, { timeout: 30000 });
 expect(waits(id)).toEqual({ One: '', Two: 'Four', Three: '', Four: '', Five: '' }); expect(madeOn(id)).toHaveLength(5);
 // One node asked for twice at once, as two people would.
 const two = await board(page, ['Alone', ' Only']); const only = (await ask(page, `/api/whiteboards/${two}?company=${company}`)).body.items.find((one: { data: { title: string } }) => one.data.title === 'Only').id; const body = { company, node: only, after: [], title: 'Only', description: `${list}/${two}`, assignee: '', line: null, since: 0 };
 const both = await Promise.all([0, 1].map(() => ask(page, `/api/whiteboards/${two}/tasks?board=default`, 'POST', body))); expect(both.map(one => one.status)).toEqual([200, 200]); expect(madeOn(two)).toHaveLength(1);
});

test('two people on one board: the second sees the nodes joined as they are made and cannot make them again; a Viewer has no such act', async ({ page, browser }) => {
 test.setTimeout(120000); await page.setViewportSize({ width: 1440, height: 900 }); await signIn(page, 'omar@example.com', list); const id = await board(page, ['Sale', ' Price', ' Poster', ' Stock']);
 const other = await (await browser.newContext({ viewport: { width: 900, height: 900 } })).newPage(); await signIn(other, 'manager@example.com', `${list}/${id}`); await ready(other); const theirs = await turn(other, 'Sale'); await expect(theirs).toContainText('3 Tasks will be made');
 const box = await turn(page, 'Sale'); await box.getByLabel('Make a Task of Stock').uncheck(); await box.getByRole('button', { name: 'Make 2 Tasks' }).click(); await expect(box).toHaveCount(0, { timeout: 30000 });
 await expect(theirs).toContainText('1 Task will be made', { timeout: 15000 }); await expect(theirs.getByLabel('Make a Task of Price')).toHaveCount(0); await expect(theirs.locator('li', { has: other.getByLabel('Make a Task of Stock') }), 'the Engine says Poster waits for Price already').toContainText('Waits for Poster', { timeout: 20000 }); await theirs.getByRole('button', { name: 'Make 1 Task' }).click(); await expect(theirs).toHaveCount(0, { timeout: 30000 });
 expect(waits(id)).toEqual({ Price: '', Poster: 'Price', Stock: 'Poster' }); await expect(node(page, 'Stock').locator('.wb-work')).toBeVisible({ timeout: 15000 });
 const viewer = await (await browser.newContext()).newPage(); await signIn(viewer, 'viewer@example.com', `${list}/${id}`); await ready(viewer); await node(viewer, 'Sale').click(); await expect(viewer.getByRole('button', { name: 'Turn into Tasks' })).toHaveCount(0);
 expect((await ask(viewer, `/api/whiteboards/${id}/tasks?board=default`, 'POST', { company, node: randomUUID(), after: [], title: 'x', description: '', assignee: '' })).status).toBe(403); expect(madeOn(id)).toHaveLength(3);
});

test('on a phone, with long Arabic and English titles, the branch is corrected and made by touch', async ({ browser }, testInfo) => {
 test.setTimeout(120000); const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })).newPage(); await signIn(page, 'omar@example.com', list); const id = await board(page, ['Shop', ` ${longEnglish}`, ` ${longArabic}`, ' Sign']);
 await node(page, 'Shop').tap(); await page.getByRole('button', { name: 'Turn into Tasks' }).tap(); const box = windowOf(page); await expect(box).toContainText('3 Tasks will be made'); await box.getByLabel('Agent for all of them').selectOption('Ads'); await box.getByRole('button', { name: /^Move Sign up/ }).tap();
 expect(await box.locator('.modal__body').evaluate(body => body.scrollWidth <= body.clientWidth)).toBe(true); const path = testInfo.outputPath('tasks-390.png'); await page.screenshot({ path }); await testInfo.attach('tasks-390', { path, contentType: 'image/png' });
 await box.getByRole('button', { name: 'Make 3 Tasks' }).tap(); await expect(box).toHaveCount(0, { timeout: 30000 }); expect(waits(id)).toEqual({ [longEnglish]: '', Sign: longEnglish, [longArabic]: 'Sign' });
});
