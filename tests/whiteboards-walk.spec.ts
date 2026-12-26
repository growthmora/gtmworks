import { randomUUID } from 'node:crypto';
import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { motionEnded } from './settled';
import { giveSharedSpace } from './shared-space';
import { signIn } from './sign-in';

// #5244: a whiteboard walked through by a person who did not build it, in the browser with the server and the Engine's board: at three widths, on
// a board written in English and one in Arabic, with what that person may not open counted and never named, and with no request more. Which pages
// there are is whiteboard-walk.test.mjs's, and each word, key and change components/whiteboard-walk.test.tsx's.
const company = '10000000-0000-0000-0000-000000000001'; const list = '/c/rs-learning/work/whiteboards';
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
const task = (title: string, status = 'running', agent = mona) => `task:default:${fake.settings.kanban.task({ title, status, assignee: profileOf(agent) }).id}`;
type Node = { title: string, level?: string, note?: string, over?: string, join?: string, folded?: boolean, said?: 'agree' | 'stop', why?: string };
/** A shared board of these nodes, each agreed to or stopped where it says so. */
async function board(page: Page, root: string, nodes: Node[]) {
 const { id } = (await call(page, '/api/whiteboards', 'POST', { company })).body; const top = (await call(page, `/api/whiteboards/${id}?company=${company}`)).body.items[0].id; const ids = new Map(nodes.map(({ title }) => [title, randomUUID() as string]));
 const acts = [{ op: 'patch', id: top, set: { data: { title: root } } }, ...nodes.map(({ title, over, level, note, join, folded }, at) => ({ op: 'put', id: ids.get(title), kind: 'topic', parent: over ? ids.get(over) : top, rank: at + 1, data: { title, ...(level && { level }), ...(note && { note }), ...(join && { join }), ...(folded && { folded }) } }))];
 const sent = await call(page, `/api/whiteboards/${id}`, 'PATCH', { company, acts, since: 0 }); expect(sent.status, JSON.stringify(sent.body)).toBe(200);
 for (const { title, level, note = '', said, why } of nodes) if (said) expect((await call(page, `/api/whiteboards/${id}/marks`, 'POST', { company, node: ids.get(title), do: said, ...(why && { why }), saw: { title, note, level, mark: null } })).status).toBe(200);
 await call(page, `/api/whiteboards/${id}`, 'POST', { company, do: 'share' }); return { id: id as string, ids };
}
const long = Array.from({ length: 60 }, (_, n) => `- School ${n + 1} pays in the first week of the term, and asks for one visit`).join('\n');
const english = (): Node[] => { const goal = 'Forty private schools on the yearly plan'; const [first, second] = ['Private schools before the public ones', 'A visit before every offer']; const trial = 'No discounts before June'; return [
 { title: goal, level: 'goal', note: 'Forty schools pay for the whole year by the end of June.\n\n## The numbers\n\n| | Now | June |\n|---|---|---|\n| Schools | 11 | 40 |\n| Visits a week | 3 | 10 |', said: 'agree' },
 { title: first, level: 'strategy', over: goal, folded: true, note: `They decide in a week, and the owner is the one who signs.\n\n## Why\nThey **pay on time**, and they talk to each other.\n\n${long}`, said: 'agree' }, { title: trial, level: 'decision', over: first, note: 'Who pays less in March waits for March every year.', said: 'agree' }, { title: 'A free month for the first ten', level: 'decision', over: first, said: 'stop', why: 'Nobody who took it stayed.' }, { title: 'Two people on every call', level: 'decision', over: first },
 { title: 'The calls', level: 'work', over: trial, join: task('Call ten private schools') }, { title: 'The list', level: 'work', over: first, join: task('List fifty private schools with the name of the owner', 'done') }, { title: 'Kept to itself', level: 'work', over: first, join: task('Salaries of the new teachers', 'running', payroll) }, { title: 'Write the script', level: 'work', over: first },
 { title: second, level: 'strategy', over: goal }, { title: 'Radio in the morning', level: 'strategy', over: goal, said: 'stop', why: 'Nobody listens to it on the way to school.' }, { title: 'Ask Nour for the old list', level: 'work', over: goal }, { title: 'A thought' }]; };
const arabic = (): Node[] => { const goal = 'أربعين مدرسة خاصة على الاشتراك السنوي'; const first = 'المدارس الخاصة قبل الحكومية'; const trial = 'مفيش خصومات قبل نهاية الموسم'; return [
 { title: goal, level: 'goal', note: 'أربعين مدرسة تدفع السنة كلها قبل آخر يونيو.\n\n## الأرقام\n- ٤٠ مدرسة\n- ١٠ زيارات في الأسبوع', said: 'agree' }, { title: first, level: 'strategy', over: goal, note: 'بيقرروا في أسبوع، وصاحب المدرسة هو اللي بيمضي.\n\n## ليه\n**بيدفعوا في ميعادهم**، وبيكلموا بعض على WhatsApp.' },
 { title: trial, level: 'decision', over: first, note: 'الخصم بيخلّي الكل يستنى الموسم الجاي.', said: 'agree' }, { title: 'المكالمات', level: 'work', over: trial, join: task('اتصل بعشر مدارس خاصة') }, { title: 'إعلانات الراديو', level: 'strategy', over: goal, said: 'stop', why: 'محدش بيسمعها.' }]; };

for (const [width, height] of [[1440, 900], [900, 900], [390, 844]] as const) test(`at ${width} a person who did not build it walks through a board, in English and in Arabic`, async ({ browser }, testInfo) => {
 test.setTimeout(150000); const phone = width === 390; const maker = await browser.newContext(); const by = await maker.newPage(); await signIn(by, 'omar@example.com', list); const [plan, خطة] = [await board(by, 'The year', english()), await board(by, 'السنة', arabic())]; await maker.close();
 const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, ...(phone ? { hasTouch: true, isMobile: true } : {}) }); const page = await context.newPage(); const walk = page.getByRole('dialog', { name: /^Walk through: / }); const title = walk.getByRole('heading', { level: 2 }); const place = walk.locator('.wb-walk__place bdi');
 const next = walk.getByRole('button', { name: 'Next', exact: true }); const section = (name: string) => walk.locator('.wb-walk__parts > section').filter({ has: page.getByRole('heading', { name, exact: true }) }); const room = walk.locator('.wb-walk__room');
 const shot = async (name: string) => { await motionEnded(walk.locator('.wb-walk__page'), 'the page'); const path = testInfo.outputPath(`${name}-${width}.png`); await page.screenshot({ path }); await testInfo.attach(`${name}-${width}`, { path, contentType: 'image/png' }); };
 /** The parts beside each other, or one under another on a phone; nothing wider than the window; and on a phone all that is pressed as large as a finger. */
 const fits = async () => {
  await motionEnded(walk.locator('.wb-walk__page'), 'the page'); expect(await room.evaluate(one => one.scrollWidth - one.clientWidth)).toBe(0); const parts = await Promise.all((await walk.locator('.wb-walk__parts > section').all()).map(one => one.boundingBox()));
  for (const [at, part] of parts.entries()) if (at) { const before = parts[at - 1]!; if (phone) expect(part!.y).toBeGreaterThanOrEqual(before.y + before.height); else expect(part!.y).toBe(before.y); }
  if (phone) for (const one of await walk.locator('button:visible, a:visible').all()) { const box = (await one.boundingBox())!; expect(Math.min(box.width, box.height), await one.innerText()).toBeGreaterThanOrEqual(43.5); }
 };
 const start = async (id: string) => { await page.goto(`${list}/${id}`); await expect(page.locator('.wb-flow[data-ready]')).toBeVisible({ timeout: 30000 }); await expect(page.locator('.wb-work[data-state="reading"]')).toHaveCount(0); const button = page.locator('.wb-btn[data-act="walk"]'); await expect(button).toHaveAccessibleName('Walk through'); const at = (await button.boundingBox())!; expect(at.x).toBeGreaterThanOrEqual(0); expect(at.x + at.width).toBeLessThanOrEqual(width); return button; };
 await signIn(page, 'manager@example.com', `${list}/${plan.id}`); let button = await start(plan.id); await page.screenshot({ path: testInfo.outputPath(`map-${width}.png`) });

 // Opening it, and going through it, asks for nothing of the board: the one read is the page's own of each few seconds, held unanswered here so no other follows it.
 await page.route('**/api/whiteboards/works', () => {}); const asked: string[] = []; page.on('request', request => { const { pathname } = new URL(request.url()); if (pathname.startsWith('/api/whiteboards')) asked.push(pathname); });
 await (phone ? button.tap() : button.click()); await expect(place).toHaveText('1 of 5'); expect(await walk.boundingBox()).toEqual({ x: 0, y: 0, width, height }); await expect(title).toHaveText('Forty private schools on the yearly plan'); await expect(section('The numbers').getByRole('table')).toContainText('Visits a week'); await expect(section('Strategies').getByRole('listitem')).toHaveText([/before the public ones/, /^A visit before every offerProposed$/, /^Radio in the morningStopped$/]); await fits(); await shot('goal');
 await next.click(); await expect(title).toHaveText('Private schools before the public ones'); await expect(section('What we decided').getByRole('listitem')).toHaveText([/^No discounts before JuneAgreedWho pays less/, /^A free month for the first tenStoppedNobody who took it stayed\.$/, 'Two people on every callProposed']);
 await expect(section('Who is on what').getByRole('listitem')).toHaveText([/^Call ten private schools.*Mona$/, /^List fifty private schools.*Done, complete.*Mona$/, 'Write the scriptNot a Task or a Plan card yet']); await expect(section('Who is on what')).toContainText('1 piece of work you cannot open'); await expect(walk).not.toContainText(/Salaries|Kept to itself/); await fits(); await shot('strategy');
 // Longer than the window, it scrolls to its end; the next page is read from its top.
 const last = section('Why').getByText('School 60 pays'); await expect(last).not.toBeInViewport(); await last.scrollIntoViewIfNeeded(); await expect(last).toBeInViewport(); await next.click(); await expect(title).toHaveText('A visit before every offer'); expect(await room.evaluate(one => one.scrollTop)).toBe(0); await fits(); await shot('empty');
 await next.click(); await expect(title).toHaveText('Stopped Strategies'); await expect(walk).toContainText('Nobody listens to it on the way to school.'); expect((await walk.getByRole('button', { name: /Radio in the morning/ }).boundingBox())!.height, 'its short title is on one line').toBeLessThan(50); await shot('stopped'); await next.click(); await expect(title).toHaveText('Under no Strategy'); await expect(walk).toContainText('Ask Nour for the old list'); await expect(next).toHaveAttribute('aria-disabled', 'true'); await fits(); await shot('elsewhere');
 expect(asked.filter(one => one !== '/api/whiteboards/works')).toEqual([]); expect(asked.length).toBeLessThanOrEqual(1); await page.unroute('**/api/whiteboards/works'); await page.keyboard.press('Escape'); await expect(walk).toHaveCount(0); await expect(button).toBeFocused();
 // A Decision in a folded branch, opened beside the map in the walk's place.
 await (phone ? button.tap() : button.click()); await next.click(); await walk.getByRole('button', { name: /^Open the details: .No discounts/ }).click(); await expect(walk).toHaveCount(0); await expect(page.getByRole('complementary', { name: 'No discounts before June' })).toBeVisible();

 // Written in Arabic, it is read from right to left.
 button = await start(خطة.id); await (phone ? button.tap() : button.click()); await expect(place).toHaveText('1 of 3'); await expect(section('The numbers')).toContainText('٤٠ مدرسة'); await fits(); await shot('goal-arabic'); await page.keyboard.press('ArrowLeft'); await expect(title).toHaveText('المدارس الخاصة قبل الحكومية'); await expect(section('Who is on what')).toContainText('اتصل بعشر مدارس خاصة'); await fits(); await shot('strategy-arabic');
 await page.keyboard.press('ArrowRight'); await expect(place).toHaveText('1 of 3'); await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); await expect(walk).toContainText('محدش بيسمعها.'); await shot('stopped-arabic'); await context.close();
});
