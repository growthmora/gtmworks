import { randomUUID } from 'node:crypto';
import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { giveSharedSpace } from './shared-space';
import { signIn } from './sign-in';

// #5053 (ADR 0092): a node of a whiteboard becomes a Task or a Plan card, or is joined to one that is there, and shows how it is
// going. The Tasks are the Engine's board's and the cards the Plan board's, both for real behind the page; the database's own
// rules are supabase/tests/whiteboards.sql's, and each kind of answer tests/whiteboard-works.test.mjs's.
const company = '10000000-0000-0000-0000-000000000001'; const slug = 'rs-learning'; const list = `/c/${slug}/work/whiteboards`; const omar = '20000000-0000-0000-0000-000000000001';
const profile = `co-${company.replaceAll('-', '')}`; const ads = randomUUID(); const adsProfile = `ag-${ads.replaceAll('-', '')}`;
const longEnglish = 'Print the flyers for the opening week and hand them out at the gate of the university every morning'; const longArabic = 'تصميم منشورات افتتاح المحل وتوزيعها على طلبة الجامعة وسكان وسط البلد كل صباح طول الأسبوع الأول';
/** A node's details (#5207), which go with its Task or its card line by line. */
const details = '# Why\n\n- [ ] Print them\n- [x] الأسعار: 10%\n\nThe API is slow'; const carries = (id: string) => new RegExp(`^${details.replace(/[[\]]/g, '\\$&')}\\n\\n[^]*${list}/${id}`);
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
const plan = async (page: Page, path: string, method = 'GET', body?: object) => { const answer = await ask(page, `/c/${slug}/plan/addon/api/${path}`, method, body); expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300); return answer.body; };
const ready = (page: Page) => expect(page.locator('.wb-flow[data-ready]')).toBeVisible({ timeout: 30000 });
const node = (page: Page, title: string) => page.locator('.wb-node').filter({ has: page.locator('.wb-node__title').getByText(title, { exact: true }) });
const saved = (page: Page) => expect(page.locator('.wb-state')).toHaveText('Saved'); const panel = async (page: Page) => page.getByRole('toolbar', { name: 'Node tools' }).getByRole('button', { name: 'Task or Plan card' }).click();
const shot = async (page: Page, name: string, testInfo: { outputPath: (name: string) => string, attach: (name: string, at: { path: string, contentType: string }) => Promise<void> }) => { const path = testInfo.outputPath(`${name}.png`); await page.screenshot({ path }); await testInfo.attach(name, { path, contentType: 'image/png' }); };
/** A shared board with these nodes under its central topic, opened. */
async function board(page: Page, nodes: { title: string, join?: string, note?: string }[]) {
 const id = (await ask(page, '/api/whiteboards', 'POST', { company })).body.id as string; const root = (await ask(page, `/api/whiteboards/${id}?company=${company}`)).body.items[0].id;
 const acts = [{ op: 'patch', id: root, set: { data: { title: 'Opening' } } }, ...nodes.map(({ title, join, note }, at) => ({ op: 'put', id: randomUUID(), kind: 'topic', parent: root, rank: at + 1, data: { title, ...join ? { join } : {}, ...note ? { note } : {} } }))];
 const sent = await ask(page, `/api/whiteboards/${id}`, 'PATCH', { company, acts, since: 0 }); expect(sent.status, JSON.stringify(sent.body)).toBe(200); expect((await ask(page, `/api/whiteboards/${id}`, 'POST', { company, do: 'share' })).status).toBe(200); await page.goto(`${list}/${id}`); await ready(page); return id;
}
async function planBoard(page: Page, name: string, visibility = 'company') { const made = await plan(page, 'boards', 'POST', { name, visibility }); const doing = await plan(page, `boards/${made.id}/lists`, 'POST', { name: 'Doing' }); const done = await plan(page, `boards/${made.id}/lists`, 'POST', { name: 'قيد المراجعة' }); return { id: made.id as string, doing: doing.id as string, done: done.id as string }; }

for (const [width, height] of [[1440, 900], [900, 900], [390, 844]] as const) test(`at ${width} a node becomes a Task and another a Plan card, once each, and what changes there shows here`, async ({ browser }, testInfo) => {
 test.setTimeout(180000); const phone = width === 390; const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, ...(phone ? { hasTouch: true, isMobile: true } : {}) }); const page = await context.newPage(); await signIn(page, 'omar@example.com', list);
 const on = await planBoard(page, `Marketing ${width}`); const id = await board(page, [{ title: longEnglish, note: details }, { title: longArabic, note: details }]); const side = (title: string) => page.getByRole('complementary', { name: title }); const press = (title: string) => phone ? node(page, title).tap() : node(page, title).click(); const mine = () => fake.settings.kanban.tasks.filter(task => task.title === longEnglish && String(task.body).includes(id));

 // Nothing is made before the form's own button; the form is Kanban's, filled with the node's words and the way back.
 await press(longEnglish); await panel(page); await page.getByRole('button', { name: 'Make a Task' }).click(); const form = page.getByRole('dialog').filter({ hasText: 'New task' }); await expect(form.getByLabel('Title')).toHaveValue(longEnglish); await expect(form.locator('textarea').first(), 'the details with their lines (#5207), then the way back').toHaveValue(carries(id)); expect(mine()).toHaveLength(0);
 // The answer to the press is lost on the way: pressed again, the same Task is the node's.
 let lost = 0; await page.route(/\/api\/board\/cards/, async route => { if (route.request().method() !== 'POST' || lost++) return route.fallback(); await route.fetch(); await route.abort(); }); await form.getByRole('button', { name: 'Add task' }).click(); await expect.poll(() => lost).toBe(1); await expect.poll(() => mine().length).toBe(1);
 await form.getByRole('button', { name: 'Add task' }).click(); const already = form.getByRole('button', { name: 'Open the task' }); await expect(form.or(node(page, longEnglish).locator('.wb-work')).first()).toBeVisible(); if (await already.isVisible().catch(() => false)) await already.click(); await expect(form).toHaveCount(0); await expect(node(page, longEnglish).locator('.wb-work')).toBeVisible({ timeout: 10000 }); expect(mine()).toHaveLength(1); await page.unroute(/\/api\/board\/cards/);

 await press(longArabic); await page.getByRole('button', { name: 'Open', exact: true }).click(); await side(longArabic).getByRole('button', { name: 'Make a Plan card' }).click(); const card = page.getByRole('dialog', { name: 'New Plan card' }); await card.getByLabel('Plan board').selectOption(on.id); await expect(card.getByLabel('Name')).toHaveValue(longArabic); await expect(card.getByLabel('Description')).toHaveValue(carries(id)); await shot(page, `new-plan-card-${width}`, testInfo);
 let asked = 0; await page.route('**/api/whiteboards/cards', async route => { if (asked++) return route.fallback(); await route.fetch(); await route.abort(); }); await card.getByRole('button', { name: 'Create' }).click(); await expect(card.getByRole('alert')).toBeVisible(); await card.getByRole('button', { name: 'Create' }).click(); await expect(card).toHaveCount(0); await page.unroute('**/api/whiteboards/cards');
 const mark = node(page, longArabic).locator('.wb-work'); await expect(mark).toContainText('Doing', { timeout: 10000 }); await expect(side(longArabic)).toContainText('Plan card: Doing'); await saved(page);
 const kept = (await ask(page, `/api/whiteboards/${id}?company=${company}`)).body.items; const join = kept.find((one: { data: { title?: string } }) => one.data.title === longArabic).data.join as string; const cardId = join.slice(5); const made = await plan(page, `cards/${cardId}`); expect(JSON.stringify(made)).toContain(`${list}/${id}`);
 // One key sent twice at once, as two presses would, makes one card.
 const twice = { request: randomUUID(), list: on.doing, name: 'Twice' }; const both = await Promise.all([0, 1].map(() => plan(page, 'whiteboards/cards', 'POST', twice))); expect(both[0].id).toBe(both[1].id);
 // The node keeps the id alone.
 expect(Object.keys(kept.find((one: { data: { title?: string } }) => one.data.title === longEnglish).data).filter(key => !['title', 'color', 'by', 'agent', 'note'].includes(key))).toEqual(['join']);

 // Moved on each board, both nodes say so within ten seconds, in words, and by a mark when it is done.
 mine()[0].status = 'done'; mine()[0].assignee = adsProfile; await plan(page, `cards/${cardId}`, 'PATCH', { list: on.done, position: 1 }); await plan(page, `cards/${cardId}`, 'PATCH', { complete: true });
 await expect(side(longArabic)).toContainText('Plan card: قيد المراجعة, complete', { timeout: 10000 }); await expect(side(longArabic).getByRole('link', { name: 'Open Plan card' })).toBeVisible(); await side(longArabic).getByRole('button', { name: 'Close' }).click(); await expect(side(longArabic)).toHaveCount(0);
 await expect(node(page, longEnglish).locator('.wb-work[data-done]')).toContainText('Done', { timeout: 10000 }); await expect(node(page, longEnglish).locator('.wb-work')).toContainText('Ads'); await expect(mark).toContainText('قيد المراجعة', { timeout: 10000 }); await expect(mark).toHaveAttribute('data-done', 'true');
 await press(longEnglish); await page.getByRole('button', { name: 'Open', exact: true }).click(); await expect(side(longEnglish)).toContainText('Task: Done'); await expect(side(longEnglish)).toContainText('Ads'); await side(longEnglish).getByRole('button', { name: 'Close' }).click();
 await expect(page.locator(`[role=treeitem][aria-label^="${longArabic}"]`)).toHaveAttribute('aria-label', /Plan card: قيد المراجعة, complete/);
 await shot(page, `joined-${width}`, testInfo); const [opened] = await Promise.all([context.waitForEvent('page'), mark.click()]); await expect(opened).toHaveURL(new RegExp(`/plan/c/${cardId}`)); await opened.close(); await context.close();
});

test('an address pasted on a node joins them; what is not theirs to read, gone, off, and unread each says so, and the work stays when a node or its board goes', async ({ page, browser }, testInfo) => {
 test.setTimeout(180000); await page.setViewportSize({ width: 1440, height: 900 }); await signIn(page, 'omar@example.com', list);
 const secret = await planBoard(page, 'Secret plan', 'private'); const hidden = await plan(page, `lists/${secret.doing}/cards`, 'POST', { name: 'Salary of the new barista' }); const task = fake.settings.kanban.task({ title: longEnglish, status: 'ready', assignee: adsProfile });
 const id = await board(page, [{ title: 'Pay', join: `card:${hidden.id}` }, { title: longEnglish }]); await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
 await node(page, longEnglish).click(); await page.evaluate(text => navigator.clipboard.writeText(text), `${new URL(page.url()).origin}/c/${slug}/work/kanban?card=${task.id}`); await page.keyboard.press('Control+v'); const joined = node(page, longEnglish).locator('.wb-work'); await expect(joined).toContainText('Ready', { timeout: 10000 }); await saved(page); await expect(node(page, 'Pay').locator('.wb-work')).toContainText('Doing');

 // Another Member reads the board and not the private Plan board: nothing of the card reaches their page.
 const context = await browser.newContext({ viewport: { width: 390, height: 844 } }); const other = await context.newPage(); const answers: string[] = []; other.on('response', async answer => { if (answer.url().includes('/api/whiteboards')) answers.push(await answer.text().catch(() => '')); }); await signIn(other, 'manager@example.com', `${list}/${id}`); await ready(other); await expect(node(other, 'Pay').locator('.wb-work')).toContainText('Joined to a Plan card you cannot open'); expect(answers.join()).not.toContain('Salary'); expect(answers.join()).not.toContain('Doing'); for (const [width, height] of [[390, 844], [900, 900], [1440, 900]]) { await other.setViewportSize({ width, height }); await other.getByRole('button', { name: 'Fit to screen' }).click(); await expect(node(other, 'Pay').locator('.wb-work')).toBeInViewport({ ratio: 0.99 }); await shot(other, `closed-card-${width}`, testInfo); } await context.close();
 // A Viewer is offered neither, and is refused both.
 const reads = await browser.newContext(); const viewer = await reads.newPage(); await signIn(viewer, 'viewer@example.com', `${list}/${id}`); await ready(viewer); expect((await ask(viewer, '/api/whiteboards/works', 'POST', { company, joins: [], may: true })).body.may).toEqual({ task: false, card: false }); expect((await ask(viewer, '/api/board/cards', 'POST', { company, key: randomUUID(), title: 'x', assignee: '' })).status).toBe(403); expect((await ask(viewer, `/c/${slug}/plan/addon/api/whiteboards/cards`, 'POST', { request: randomUUID(), list: secret.doing, name: 'x' })).status).toBeGreaterThanOrEqual(403); await reads.close();

 // The Engine does not answer: the node keeps its text, and is asked for again.
 await page.route('**/api/whiteboards/works', route => route.abort()); await page.reload(); await ready(page); await expect(joined).toContainText('its status could not be read', { timeout: 10000 }); await node(page, longEnglish).click(); await panel(page); await page.unroute('**/api/whiteboards/works'); await page.getByRole('button', { name: 'Try again' }).click(); await expect(joined).toContainText('Ready');
 // Deleted there, it is gone here: the node stays and can be let go. Whole in view is 0.99: a zoomed board's node measures a hair under 1.
 fake.settings.kanban.tasks.splice(fake.settings.kanban.tasks.indexOf(task), 1); await expect(joined).toContainText('The Task is gone', { timeout: 10000 }); for (const [width, height] of [[390, 844], [900, 900], [1440, 900]]) { await page.setViewportSize({ width, height }); await page.getByRole('button', { name: 'Fit to screen' }).click(); await expect(joined).toBeInViewport({ ratio: 0.99 }); await shot(page, `gone-${width}`, testInfo); } await node(page, longEnglish).click(); await panel(page); await page.getByRole('button', { name: 'Unjoin' }).click(); await expect(joined).toHaveCount(0); await expect(node(page, longEnglish)).toBeVisible();
 // Copied, the words go and the join stays behind. Deleted, the card stays as it was.
 await node(page, 'Pay').locator('.wb-node__title').click(); await page.keyboard.press('Control+d'); await expect(node(page, 'Pay')).toHaveCount(2); await expect(page.locator('.wb-work')).toHaveCount(1); await page.keyboard.press('Control+z'); await expect(node(page, 'Pay')).toHaveCount(1);
 await node(page, 'Pay').locator('.wb-node__title').click(); await page.keyboard.press('Delete'); await expect(page.getByText('The Task or Plan card it was joined to stays as it is.')).toBeVisible(); expect((await ask(page, `/c/${slug}/plan/addon/api/cards/${hidden.id}`)).status).toBe(200); await page.keyboard.press('Control+z'); await saved(page);
 // With the Add-on off.
 await laneRunAsync(`insert into public.company_addons (company_id,addon,turned_on,changed_by) values ('${company}','plan-board',false,'${omar}') on conflict (company_id,addon) do update set turned_on=false`);
 try { await page.reload(); await ready(page); await expect(node(page, 'Pay').locator('.wb-work')).toContainText('The Plan board is off', { timeout: 10000 }); await node(page, longEnglish).click(); await panel(page); await expect(page.getByRole('button', { name: 'Make a Task' })).toBeVisible(); await expect(page.getByRole('button', { name: 'Make a Plan card' })).toHaveCount(0); }
 finally { await laneRunAsync(`update public.company_addons set turned_on=true where company_id='${company}' and addon='plan-board'`); }
});

test('a board of a hundred joined nodes asks for them all together, and a hidden tab asks nothing', async ({ page }) => {
 test.setTimeout(120000); await page.setViewportSize({ width: 1440, height: 900 }); await signIn(page, 'omar@example.com', list); const on = await planBoard(page, 'A hundred'); const joins: string[] = [];
 for (let at = 0; at < 50; at++) joins.push(`task:default:${fake.settings.kanban.task({ title: `Task ${at}`, status: 'ready', assignee: adsProfile }).id}`);
 for (let at = 0; at < 50; at += 10) joins.push(...await Promise.all(Array.from({ length: 10 }, async (_, more) => `card:${(await plan(page, `lists/${on.doing}/cards`, 'POST', { name: `Card ${at + more}` })).id}`)));
 const asked: number[] = []; page.on('request', request => { if (request.url().endsWith('/api/whiteboards/works')) asked.push((JSON.parse(request.postData() ?? '{}').joins ?? []).length); }); const engine = () => fake.settings.managementRequests.filter(request => (String(request.path).match(/[?&]task=/g) ?? []).length === 50).length;
 await page.clock.install(); await board(page, joins.map((join, at) => ({ title: `Node ${at}`, join }))); await expect(page.locator('.wb-work[data-state=found]').first()).toBeVisible({ timeout: 15000 }); asked.length = 0; const before = engine();
 // The page's own clock: one request for all of them, and not before eight seconds have gone since the last.
 for (const turn of [1, 2, 3]) { let gone = 0; while (asked.length < turn) { await page.clock.runFor(1000); gone += 1000; } expect(gone).toBeGreaterThanOrEqual(7000); }
 expect(asked).toEqual([100, 100, 100]); await expect.poll(() => engine() - before, 'and the Engine for all fifty Tasks at once').toBe(3);
 await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); }); asked.length = 0; await page.clock.runFor(60000);
 // A request of the page's own after that minute: whatever the minute had asked would have been seen before it.
 await page.evaluate(url => fetch(url).then(answer => answer.text()), `/api/whiteboards?company=${company}`); expect(asked).toEqual([]);
});
