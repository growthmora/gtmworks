import { test, expect } from '@playwright/test';
import { addInstall, choose, drawn, freshComputer, pageAt, picture, standIn, startProgram, type Program, type StandIn } from './program';

// What waits on the person in every install (#5797), against stand-ins that answer the contract; two whole installs are
// installs.spec.ts's.
type Thing = { key: string, who: string, what: string, since: string, address: string };
type Said = { person: string, companies: { company: string, name: string, count: number | null, things: Thing[] }[] } | number;
let program: Program, computer: string;
const installs: StandIn[] = [];
test.beforeEach(async () => { computer = freshComputer(); program = await startProgram(computer); });
test.afterEach(async () => { await program.app.close(); for (const one of installs.splice(0)) await one.stop().catch(() => {}); });

const thing = (key: string, day: number, given: Partial<Thing> = {}): Thing => ({ key, who: 'Mira', what: `The ${key} question`, since: new Date(Date.UTC(2026, 0, day, 10)).toISOString(), address: `/c/a-company/approvals?card=${key}`, ...given });
const list = (...things: Thing[]): Said => ({ person: 'nour', companies: [{ company: 'a-company', name: 'A Company', count: things.length, things }] });
/** A stand-in with something waiting: what it says is the test's to change, a number being a status alone. */
async function waits(name: string, first: Said, contract = 1) {
  const held = { said: first, asked: 0, slow: null as Promise<void> | null };
  const made = await standIn({
    '/api/device/v1/install': (_request, response) => { response.end(JSON.stringify({ name, release: 'v0.5.1', contract })); },
    '/api/device/v1/waiting': async (_request, response) => { held.asked++; const { said } = held; await held.slow; response.statusCode = typeof said === 'number' ? said : 200; response.end(typeof said === 'number' ? '{}' : JSON.stringify(said)); },
    '/c/a-company/approvals': '<h1>Inbox</h1>',
  });
  installs.push(made);
  if (installs.length > 1) await choose(program.app, 'Installs', 'Add an install…');
  await addInstall(program, made.origin);
  await pageAt(program.app, made.origin);
  await expect.poll(() => drawn(program.app, made.origin)).toBe(true);
  return Object.assign(held, made);
}
const mark = (name: string) => program.frame.getByRole('navigation', { name: 'Installs' }).getByRole('button', { name });
const all = () => program.frame.getByRole('button', { name: 'Waiting on you', exact: true });
const lines = () => program.frame.locator('.thing');
/** The window comes forward, which asks every install again. */
const again = () => program.app.evaluate(({ BaseWindow }) => { BaseWindow.getAllWindows()[0]!.emit('focus'); });

test('each install shows its count, the program their sum, and one list of it all opens each thing where it stands', async () => {
  const { app, frame, badge } = program;
  const one = await waits('North Studio', list(thing('newest', 9), thing('oldest', 1)));
  await expect.poll(badge).toBe(2);
  const two = await waits('Harbour Foods', list(thing('middle', 5, { who: '' })));
  await expect(mark('North Studio')).toHaveAccessibleDescription('2 waiting');
  await expect(mark('Harbour Foods')).toHaveAccessibleDescription('1 waiting');
  await expect(all()).toHaveAccessibleDescription('3 waiting');
  await expect.poll(badge).toBe(3);
  await all().click();
  await expect(lines().locator('.thing__what')).toHaveText(['The oldest question', 'The middle question', 'The newest question']);
  await expect(lines().first()).toContainText('Mira · North Studio · A Company · Jan 1');
  await expect(lines().nth(1).locator('.thing__where')).toHaveText(/^Harbour Foods · A Company · Jan 5/);
  expect(await drawn(app, two.origin)).toBe(false);
  await picture(app, 'waiting-list');
  await lines().first().click();
  await expect.poll(() => drawn(app, `${one.origin}/c/a-company/approvals?card=oldest`)).toBe(true);
  await expect(mark('North Studio')).toHaveAttribute('aria-current', 'true');

  // Nothing is left: the strip and the icon say so, and the list in words.
  one.said = list(); two.said = list();
  await choose(app, 'Installs', 'Waiting on you');
  await expect(frame.getByText('Nothing is waiting on you.')).toBeVisible();
  await expect.poll(badge).toBe(0);
  await expect(mark('North Studio')).toHaveAccessibleDescription('');
  await picture(app, 'waiting-empty');
  await frame.getByRole('button', { name: 'Close' }).click();
  await expect.poll(() => drawn(app, one.origin)).toBe(true);
});

test('an install that stops, or where the person is signed out, says so on its mark and in the list, and the others are right', async () => {
  const { app, frame, badge } = program;
  const one = await waits('North Studio', list(thing('first', 1)));
  const two = await waits('Harbour Foods', list(thing('second', 2)));
  await expect(all()).toHaveAccessibleDescription('2 waiting');
  await two.stop();
  one.said = list(thing('first', 1), thing('third', 3));
  await all().click();
  await expect(mark('Harbour Foods')).toHaveAccessibleDescription('1 waiting, not answering');
  await expect(mark('North Studio')).toHaveAccessibleDescription('2 waiting');
  await expect(frame.getByText('Harbour Foods isn’t answering. Anything shown from it is what it said last.')).toBeVisible();
  await expect(lines()).toHaveCount(3);
  await expect(lines().filter({ hasText: 'Last known' }).locator('.thing__what')).toHaveText(['The second question']);
  await picture(app, 'waiting-stopped');
  // The line of the one that is stopped opens its view, which says so and comes back at that address.
  await lines().nth(1).click();
  await expect(frame.getByRole('heading')).toHaveText('Harbour Foods does not answer');
  await two.start();
  await frame.getByRole('button', { name: 'Try again' }).click();
  await expect.poll(() => drawn(app, `${two.origin}/c/a-company/approvals?card=second`)).toBe(true);

  two.said = 401;
  await again();
  await expect(mark('Harbour Foods')).toHaveAccessibleDescription('signed out');
  await expect.poll(badge).toBe(2);
  await all().click();
  await expect(frame.getByText('You are signed out of Harbour Foods, so what waits there isn’t shown.')).toBeVisible();
  await expect(lines()).toHaveCount(2);
  // One from before the question is no fault of its, and only the list says it.
  two.said = 404;
  await again();
  await expect(frame.getByText('Harbour Foods needs an update before it can say what waits there.')).toBeVisible();
  await expect(mark('Harbour Foods')).toHaveAccessibleDescription('needs an update to say what waits');
  await expect(all()).toHaveAccessibleDescription('2 waiting, and some installs couldn’t say');
  // A Company read in part says so, and nothing is told as nothing.
  two.said = { person: 'nour', companies: [{ company: 'a-company', name: 'A Company', count: null, things: [] }, { company: 'another', name: 'Another', count: null, things: [] }] };
  await again();
  await expect(mark('Harbour Foods')).toHaveAccessibleDescription('some of it couldn’t be read');
  await expect(frame.getByText('Some of what waits in Harbour Foods · A Company, Another couldn’t be read.')).toBeVisible();
});

test('the computer is told of a new thing by who asks and where alone, for the installs that are on', async () => {
  const { app, told, press } = program;
  const one = await waits('North Studio', list(thing('first', 1)));
  const two = await waits('Harbour Foods', list());
  await expect(all()).toHaveAccessibleDescription('1 waiting');
  // What waited already is no news.
  expect(await told()).toEqual([]);
  one.said = list(thing('first', 1), thing('second', 2), thing('third', 3, { who: '' }));
  await again();
  await expect.poll(told).toEqual(['Mira is waiting on you | North Studio · A Company', 'Something is waiting on you | North Studio · A Company']);
  await press('Mira is waiting on you | North Studio · A Company');
  await expect.poll(() => drawn(app, `${one.origin}/c/a-company/approvals?card=second`)).toBe(true);
  // Many at once are one.
  two.said = list(...[1, 2, 3, 4].map(n => thing(`k${n}`, n)));
  await again();
  await expect.poll(told).toHaveLength(3);
  expect((await told())[2]).toBe('4 things are waiting on you | Harbour Foods');
  await press('4 things are waiting on you | Harbour Foods');
  await expect(lines()).toHaveCount(7);
  // Turned off for one install, kept between starts, while its count goes on.
  await choose(app, 'Installs', 'North Studio');
  await choose(app, 'Installs', 'Notify me of what waits');
  one.said = list(thing('later', 4)); two.said = list(thing('k1', 1), thing('k9', 9));
  await again();
  await expect.poll(told).toHaveLength(4);
  expect((await told())[3]).toBe('Mira is waiting on you | Harbour Foods · A Company');
  await expect(mark('North Studio')).toHaveAccessibleDescription('1 waiting');
  await app.close();
  program = await startProgram(computer);
  await expect(all()).toHaveAccessibleDescription('3 waiting');
  one.said = list(thing('later', 4), thing('latest', 5));
  await again();
  await expect(all()).toHaveAccessibleDescription('4 waiting');
  expect(await program.told()).toEqual([]);
});

test('an install asked again while its answer is on its way is asked once more, so the count is never the older one', async () => {
  const one = await waits('North Studio', list(thing('first', 1)));
  await expect.poll(program.badge).toBe(1);
  const before = one.asked;
  let answered = () => {};
  one.slow = new Promise(done => { answered = done; });
  await again();
  await expect.poll(() => one.asked).toBe(before + 1);
  one.said = list(thing('first', 1), thing('second', 2));
  await again(); await again();
  answered();
  await expect.poll(program.badge).toBe(2);
});

test('sixty things, and a long title in Arabic, are a list a person reads and keeps their place in', async () => {
  const { app, frame } = program;
  const title = 'هل نرسل رسالة المتابعة إلى كل العملاء الذين لم يكملوا الطلب خلال الأسبوع الماضي، أم ننتظر حتى تنتهي مراجعة الأسعار الجديدة وصفحة الشحن، ثم نكتب لهم مرة واحدة بكل ما تغيّر في المتجر وفي مواعيد التسليم خلال الشهر القادم؟ نحتاج إلى قرار قبل نهاية اليوم حتى يلحق الموعد';
  const many = Array.from({ length: 59 }, (_, n) => thing(`number-${n + 1}`, n + 2));
  const one = await waits('North Studio', list(...many, thing('arabic', 1, { what: title, who: 'منى' })));
  await waits('Harbour Foods', list());
  await all().click();
  await expect(lines()).toHaveCount(60);
  await expect(frame.getByRole('heading')).toHaveText('Waiting on you · 60');
  const first = lines().first().locator('.thing__what');
  expect(await first.evaluate(node => getComputedStyle(node).direction)).toBe('rtl');
  // Two lines at most, and nothing wider than the page.
  expect(await first.evaluate(node => node.getBoundingClientRect().height)).toBeLessThan(45);
  expect(await frame.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  await picture(app, 'waiting-sixty');
  // Drawn again with one more, the place and the line under the keyboard stay.
  await lines().nth(40).focus();
  const at = await frame.evaluate(() => document.getElementById('page')!.scrollTop);
  expect(at).toBeGreaterThan(0);
  one.said = list(...many, thing('arabic', 1, { what: title }), thing('one-more', 70));
  await again();
  await expect(lines()).toHaveCount(61);
  expect(await frame.evaluate(() => document.getElementById('page')!.scrollTop)).toBe(at);
  await expect(lines().nth(40)).toBeFocused();
  await frame.keyboard.press('Enter');
  await expect.poll(() => drawn(app, `${one.origin}/c/a-company/approvals?card=number-40`)).toBe(true);
});

test('an install on a contract this program is too old for says so in its view, and the others work', async () => {
  const { app, frame } = program;
  const one = await waits('North Studio', list(thing('first', 1)));
  const made = await standIn({ '/api/device/v1/install': (_request, response) => { response.end(JSON.stringify({ name: 'Harbour Foods', release: 'v9.0.0', contract: 2 })); } });
  installs.push(made);
  await choose(app, 'Installs', 'Add an install…'); await addInstall(program, made.origin);
  await expect(frame.getByRole('heading')).toHaveText('Harbour Foods needs a newer version of this program');
  expect(await drawn(app, made.origin)).toBe(false);
  await expect(mark('Harbour Foods')).toHaveAccessibleDescription('needs a newer program');
  await picture(app, 'too-old');
  await mark('North Studio').click();
  await expect.poll(() => drawn(app, one.origin)).toBe(true);
  // About says the program's release and each install's.
  await choose(app, 'Installs', 'About gtmworks');
  await expect(frame.locator('dt')).toHaveText(['This program', 'North Studio', 'Harbour Foods']);
  await expect(frame.locator('dd').nth(1)).toHaveText('v0.5.1');
  await expect(frame.locator('dd').nth(2)).toHaveText('v9.0.0');
});
