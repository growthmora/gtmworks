import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { cdp, page, userEvent } from 'vitest/browser';
import '@/app/tokens.css';
import '@/app/shell.css';
import Canvas from '@/app/c/[slug]/work/whiteboards/canvas/canvas';
import { ToastHost } from '@/app/toast';
import type { Answer, Thing } from '@/lib/whiteboards/doc.mjs';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push() {}, prefetch() {}, refresh() {} }), usePathname: () => '/c/acme/work/whiteboards/b', useSearchParams: () => new URLSearchParams() }));

// #5244: a whiteboard walked through, on the page: what each page says, how it is gone through by hand and by keyboard, what a screen reader is told,
// and what happens to the page being read when the board changes. Which pages there are is tests/whiteboard-walk.test.mjs's, and the same with
// the server and the Engine at three widths tests/whiteboards-walk.spec.ts's.
const id = (n: number) => `00000000-0000-4000-8000-0000000007${String(n).padStart(2, '0')}`; const root = id(0);
type Marks = Thing['marks']; const mark = (how: string, more: object = {}) => [{ id: 1, how, by: 'p', at: '2026-12-20T10:00:00Z', ...more }] as unknown as Marks;
const put = (n: number, title: string, parent: number | null, data: Record<string, unknown> = {}, marks?: Marks): Thing => ({ id: id(n), seq: 1, kind: 'topic', parent: parent === null ? null : id(parent), rank: n, x: null, y: null, data: { title, ...data }, ...marks ? { marks } : {} });
const items = () => [put(0, 'Plan', null), put(1, 'Forty schools', 0, { level: 'goal', note: 'Forty schools pay for the year.\n\n## The numbers\n- 40 schools\n- 3 visits' }, mark('agreed')),
 put(2, 'Private schools first', 1, { level: 'strategy', folded: true, note: 'They decide in a week.\n\n## Why\nThey **pay** on time.\n\n## Measure\nTen a month' }), put(3, 'No discounts', 2, { level: 'decision', note: 'Never before June.' }, mark('agreed')), put(4, 'Flyers', 2, { level: 'decision' }, mark('stopped', { why: 'Too dear' })),
 put(5, 'Call ten', 3, { level: 'work', join: 'task:default:t1' }), put(6, 'Salaries', 3, { level: 'work', join: 'task:default:t2' }), put(7, 'Write the script', 2, { level: 'work' }),
 put(8, 'Radio', 1, { level: 'strategy' }, mark('stopped', { why: 'Nobody listens' })), put(9, 'Public schools', 1, { level: 'strategy' }), put(10, 'Ask Nour', 1, { level: 'work' }), put(11, 'A thought', 0)];
class Socket extends EventTarget { static OPEN = 1; static last: Socket | null = null; readyState = 1; constructor() { super(); Socket.last = this; } close() {} send() {} }
let fetched: string[]; let seq: number; let board: Answer['board'];
const still = (on: boolean) => cdp().send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: on ? 'reduce' : 'no-preference' }] });
beforeEach(async () => { sessionStorage.clear(); localStorage.clear(); vi.stubGlobal('WebSocket', Socket); fetched = []; seq = 1; await page.viewport(1400, 900); }); afterEach(async () => { vi.unstubAllGlobals(); await still(false); });
async function open(all = items(), edits = false) {
 board = { id: 'b', company: 'c', title: null, shared: true, grows: 'right', root, seq: 1, archived: false, mine: false, maker: 'Omar', edits, restores: false, people: { p: { name: 'Omar', here: true } } } as Answer['board'];
 const works = { 'task:default:t1': { state: 'found', title: 'Call ten schools', status: 'Running', done: false, who: [{ id: 'a', name: 'Mona', agent: true }, { id: 'b', name: 'نور' }] }, 'task:default:t2': { state: 'closed' } };
 vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => { fetched.push(String(input)); return String(input).includes('/works') ? Response.json({ works }) : Response.json({ board, items: all }); }));
 await render(<div className="gw" style={{ height: 880, width: 1400 }}><Canvas company="c" slug="acme" person="p" first={{ board, items: all }} back="/c/acme/work/whiteboards" /><ToastHost /></div>);
 await expect.poll(() => document.querySelector('.wb-flow[data-ready]')).not.toBeNull(); await expect.poll(() => document.querySelector('.wb-work[data-state="reading"]')).toBeNull();
}
/** What another person changed, as the server sends it to an open board. */
const elsewhere = (...changed: Answer['items']) => { seq += 1; Socket.last!.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ changes: { board: { ...board, seq }, items: changed.map(one => ({ ...one, seq })) } }) })); };
const gone = (n: number) => ({ id: id(n), seq: 1, removed: true as const });
const bar = () => document.querySelector<HTMLButtonElement>('.wb-btn[data-act="walk"]'); const walk = () => document.querySelector<HTMLDialogElement>('dialog.wb-walk'); const room = () => document.querySelector<HTMLElement>('.wb-walk__room')!;
const title = () => walk()?.querySelector('h2')?.textContent; const place = () => walk()?.querySelector('.wb-walk__place bdi')?.textContent; const said = () => walk()?.querySelector('[role="status"]')?.textContent?.replace(/[\u2068\u2069]/g, ''); const plain = (words: string | null | undefined) => words?.replace(/[\u2068\u2069]/g, '');
const button = (name: string) => page.getByRole('button', { name, exact: true }); const start = async () => { await userEvent.click(bar()!); await expect.poll(walk).not.toBeNull(); };
/** Each part of the page by its heading, with its lines. */
const parts = () => Object.fromEntries([...walk()!.querySelectorAll('.wb-walk__parts > section')].map(one => [one.querySelector('h3')!.textContent, [...one.querySelectorAll('li, .de-b, .wb-walk__quiet')].map(line => line.textContent)]));

test('a board is walked through from its Goal to each Strategy, what was stopped and what is under none, and opening it asks for nothing', async () => {
 await open(); const before = fetched.length; await start(); expect(fetched.length).toBe(before);
 const box = walk()!.getBoundingClientRect(); expect([box.x, box.y, box.width, box.height]).toEqual([0, 0, innerWidth, innerHeight]);
 expect(place()).toBe('1 of 5'); expect(title()).toBe('Forty schools'); expect(walk()!.querySelector('.wb-walk__level')?.textContent).toBe('GoalAgreed'); expect(walk()!.querySelector('.wb-walk__sum')?.textContent).toBe('Forty schools pay for the year.');
 expect(parts()).toEqual({ 'The numbers': ['40 schools', '3 visits'], Strategies: ['Private schools firstProposed', 'RadioStopped', 'Public schoolsProposed'] });
 await button('Next').click(); expect(title()).toBe('Private schools first'); expect(walk()!.querySelectorAll('.wb-walk__dots i')).toHaveLength(5); expect([...walk()!.querySelectorAll('.wb-walk__dots i')].findIndex(one => one.hasAttribute('data-on'))).toBe(1);
 expect(parts()).toEqual({ Why: ['They pay on time.'], 'What we decided': ['No discountsAgreedNever before June.', 'FlyersStoppedToo dear'], 'Who is on what': ['Call ten schoolsRunningMonaنور', 'Write the scriptNot a Task or a Plan card yet', '1 piece of work you cannot open'] }); expect(walk()!.textContent).not.toContain('Salaries');
 await button('Next').click(); expect(title()).toBe('Public schools'); expect(walk()!.textContent).toContain('No summary is written yet.'); expect(parts()).toEqual({ Why: ['The reason is not written yet.'], 'What we decided': ['No Decision is written here yet.'], 'Who is on what': ['There is no work here yet.'] });
 await button('Next').click(); expect(title()).toBe('Stopped Strategies'); expect(walk()!.querySelector('.wb-walk__stopped')?.textContent).toBe('RadioStoppedNobody listens');
 await button('Next').click(); expect(title()).toBe('Under no Strategy'); expect(parts()).toEqual({ 'Who is on what': ['Ask NourNot a Task or a Plan card yet'] }); expect(walk()!.textContent).toContain('1 other thing on the whiteboard has no level');
 await expect.element(button('Next')).toHaveAttribute('aria-disabled', 'true'); await userEvent.keyboard('{Enter}'); expect(place()).toBe('5 of 5'); expect(fetched.length).toBe(before);
});

test('it is gone through by the keyboard, each page said with its place, the keyboard kept inside and given back to the button', async () => {
 await open(); await start(); expect(document.activeElement).toBe(room()); expect(plain(room().getAttribute('aria-label'))).toBe('1 of 5. Goal: Forty schools'); expect(plain(walk()!.getAttribute('aria-label'))).toBe('Walk through: Plan'); expect(said()).toBe('');
 await userEvent.keyboard('{ArrowRight}'); expect(title()).toBe('Private schools first'); expect(said()).toBe('2 of 5. Strategy: Private schools first'); await userEvent.keyboard('{ArrowLeft}'); expect(place()).toBe('1 of 5'); await userEvent.keyboard('{ArrowLeft}'); expect(place()).toBe('1 of 5');
 for (let n = 0; n < 12; n += 1) { await userEvent.keyboard('{Tab}'); expect(walk()!.contains(document.activeElement) || document.activeElement === document.body, `Tab ${n}`).toBe(true); }
 // A Strategy's name on the Goal's page goes to its own page, and one that was stopped to where it is told; the button that was pressed went with its page.
 await button('Radio').click(); expect(title()).toBe('Stopped Strategies'); await expect.poll(() => document.activeElement).toBe(room());
 await userEvent.keyboard('{Escape}'); await expect.poll(walk).toBeNull(); expect(document.activeElement).toBe(bar());
 await start(); await button('Close').click(); await expect.poll(walk).toBeNull(); expect(document.activeElement).toBe(bar());
 // The details of the page, and of a thing on it, one in a folded branch too.
 await start(); await button('Open the details').click(); await expect.poll(walk).toBeNull(); await expect.poll(() => document.querySelector('.wb-side__title')?.textContent).toBe('Forty schools'); await expect.poll(() => document.activeElement?.className).toBe('wb-side');
 await start(); await userEvent.keyboard('{ArrowRight}'); await userEvent.click(page.getByRole('button', { name: /^Open the details: .No discounts/ })); await expect.poll(() => document.querySelector('.wb-side__title')?.textContent).toBe('No discounts'); expect(walk()).toBeNull();
});

test('a change made while it is open shows on the page being read; a page that goes leaves the reader at the nearest, which says so', async () => {
 await open(); await start(); await userEvent.keyboard('{ArrowRight}'); const heard = said();
 elsewhere(put(2, 'Private schools, then nurseries', 1, { level: 'strategy', note: 'They decide in a day.' })); await expect.poll(title).toBe('Private schools, then nurseries'); expect(walk()!.querySelector('.wb-walk__sum')?.textContent).toBe('They decide in a day.'); expect(said(), 'a title being written is not said at every letter').toBe(heard);
 elsewhere(put(12, 'Nurseries', 1, { level: 'strategy' })); await expect.poll(place).toBe('2 of 6'); expect(title()).toBe('Private schools, then nurseries');
 elsewhere(...[2, 3, 4, 5, 6, 7].map(gone)); await expect.poll(title).toBe('Public schools'); expect(plain(walk()!.querySelector('.wb-walk__moved')?.textContent)).toBe('“Private schools, then nurseries” was deleted. This is the page nearest to it.'); expect(said()).toBe('“Private schools, then nurseries” was deleted. This is the page nearest to it. 2 of 5. Strategy: Public schools');
 elsewhere(put(9, 'Public schools', 1, { level: 'strategy' }, mark('stopped'))); await expect.poll(title).toBe('Stopped Strategies'); expect(plain(walk()!.querySelector('.wb-walk__moved')?.textContent)).toBe('“Public schools” was stopped, so it is here now.'); expect(walk()!.textContent).toContain('Nobody wrote why it was stopped.');
 await userEvent.keyboard('{ArrowLeft}'); expect(title()).toBe('Nurseries'); expect(walk()!.querySelector('.wb-walk__moved')).toBeNull();
 elsewhere(put(12, 'Nurseries', 1)); await expect.poll(title).toBe('Stopped Strategies'); expect(plain(walk()!.querySelector('.wb-walk__moved')?.textContent)).toBe('“Nurseries” is no longer a page. This is the one nearest to it.');
 // Nothing left to walk through: it closes, says so, and its button has gone.
 elsewhere(...[1, 8, 9, 10, 12].map(gone)); await expect.poll(walk).toBeNull(); expect(bar()).toBeNull(); await expect.element(page.getByText('The whiteboard has no Goal or Strategy any more, so the walk closed.')).toBeVisible();
});

test('the keyboard comes back to the page when another person takes away what held it', async () => {
 await open(); await start(); await userEvent.keyboard('{ArrowRight}'); const held = page.getByRole('button', { name: /^Open the details: .No discounts/ }).element() as HTMLElement; held.focus(); elsewhere(gone(3), gone(5), gone(6)); await expect.poll(() => held.isConnected).toBe(false);
 expect(document.activeElement).toBe(room()); await userEvent.keyboard('{ArrowRight}'); expect(title()).toBe('Public schools');
});

test('a board with neither a Goal nor a Strategy has no button; one read from right to left goes on with the left arrow', async () => {
 await open([put(0, 'Plan', null), put(1, 'No discounts', 0, { level: 'decision' })]); expect(bar()).toBeNull(); expect(document.querySelector('.wb-btn[data-act="picture"]')).not.toBeNull();
 elsewhere(put(2, 'أربعين مدرسة', 0, { level: 'goal' }), put(3, 'المدارس الخاصة الأول', 2, { level: 'strategy', note: '## ليه\nبيدفعوا في ميعادهم' })); await expect.poll(bar).not.toBeNull(); await start(); expect(getComputedStyle(walk()!).direction).toBe('rtl');
 await userEvent.keyboard('{ArrowRight}'); expect(place()).toBe('1 of 3'); await userEvent.keyboard('{ArrowLeft}'); expect(place()).toBe('2 of 3'); expect(parts().Why).toEqual(['بيدفعوا في ميعادهم']);
 // The interface's own English titles do not turn it round.
 await userEvent.keyboard('{Escape}'); elsewhere(put(2, 'النمو', 0, { level: 'goal' }), put(3, 'المدارس', 2, { level: 'strategy' }), put(4, 'الراديو', 2, { level: 'strategy' }, mark('stopped'))); await start(); expect(place()).toBe('1 of 4'); expect(getComputedStyle(walk()!).direction).toBe('rtl'); await userEvent.keyboard('{ArrowLeft}');
 const [back, next] = ['Back', 'Next'].map(name => button(name).element().getBoundingClientRect().x); expect(next).toBeLessThan(back); await userEvent.keyboard('{ArrowRight}'); expect(place()).toBe('1 of 4');
});

test('a page slides in from the side it comes from, and does not with reduced motion', async () => {
 await still(false); await open(); await start(); const from = () => walk()!.querySelector<HTMLElement>('.wb-walk__page')!.style.getPropertyValue('--wb-from'); const slides = () => getComputedStyle(walk()!.querySelector('.wb-walk__page')!).animationName;
 await userEvent.keyboard('{ArrowRight}'); expect([slides(), from()]).toEqual(['wb-walk-in', '48px']); await userEvent.keyboard('{ArrowLeft}'); expect(from()).toBe('-48px'); await still(true); await userEvent.keyboard('{ArrowRight}'); expect(slides()).toBe('none'); expect(getComputedStyle(walk()!).animationName).toBe('none');
});

test('details at their longest and forty pieces of work are all there, reached by scrolling, and nothing is cut or folded', async () => {
 const long = Array.from({ length: 230 }, (_, n) => `- ${String(n + 1).padStart(3, '0')} ${'school '.repeat(6)}`).join('\n'); const note = `Sum.\n\n## Why\n${long}`.slice(0, 9990) + '\n- the end'; expect(note.length).toBeGreaterThan(9900);
 await open([put(0, 'Plan', null), put(1, 'Schools', 0, { level: 'strategy', note }), ...Array.from({ length: 40 }, (_, n) => put(n + 2, `Piece ${n + 1}`, 1, { level: 'work' }))]); await start();
 expect(walk()!.querySelectorAll('.wb-walk__parts li')).toHaveLength(40); expect(walk()!.querySelector('.de-more')).toBeNull(); const lines = [...walk()!.querySelectorAll('.de-b')]; expect(lines.at(-1)!.textContent).toBe('the end'); expect(room().scrollHeight).toBeGreaterThan(room().clientHeight); expect(room().scrollWidth).toBe(room().clientWidth);
 for (const one of [...walk()!.querySelectorAll<HTMLElement>('.wb-walk__page *')]) if (getComputedStyle(one).overflowY !== 'visible') expect(one.scrollHeight, one.className).toBeLessThanOrEqual(one.clientHeight + 1);
 await userEvent.keyboard('{End}'); await expect.poll(() => { const end = lines.at(-1)!.getBoundingClientRect(); return end.bottom <= room().getBoundingClientRect().bottom && end.top > 0; }).toBe(true);
});

test('the arrows move a wide table with the keyboard on a link in it, and turn the page from a link outside one', async () => {
 const wide = (cell: string) => `|${Array.from({ length: 12 }, () => cell).join('|')}|`; const note = `Sum.\n\n## The numbers\n[outside](https://a.test)\n\n${wide('a'.repeat(30))}\n${wide('---')}\n${wide('[inside](https://b.test)')}`;
 await open([put(0, 'Plan', null), put(1, 'Schools', 0, { level: 'goal', note }), put(2, 'Private', 1, { level: 'strategy' })]); await start(); const table = walk()!.querySelector<HTMLElement>('.de-tw')!; expect(table.scrollWidth).toBeGreaterThan(table.clientWidth);
 table.querySelector('a')!.focus(); await userEvent.keyboard('{ArrowRight}'); expect(place()).toBe('1 of 2'); await expect.poll(() => table.scrollLeft).toBeGreaterThan(0);
 [...walk()!.querySelectorAll('a')].find(one => one.textContent === 'outside')!.focus(); await userEvent.keyboard('{ArrowRight}'); expect(place()).toBe('2 of 2');
});

test('on a phone two short links side by side are each 44 px to press, and neither lies over the other', async () => {
 await page.viewport(390, 844); await open([put(0, 'Plan', null), put(1, 'Schools', 0, { level: 'strategy', note: 'Sum.\n\n## Why\n[i](https://a.test)[j](https://b.test)' })]); await start();
 const [i, j] = [...walk()!.querySelectorAll('.de-a')].map(one => one.getBoundingClientRect()); for (const one of [i, j]) { expect(one.width).toBeGreaterThanOrEqual(44); expect(one.height).toBeGreaterThanOrEqual(44); }
 expect(j.left >= i.right || j.top >= i.bottom).toBe(true);
});

test('on the narrowest phone the bar over the map is whole with a node that needs a look, and no other bar lies over it', async () => {
 await page.viewport(360, 740); await open([put(0, 'Plan', null), put(1, 'Schools', 0, { level: 'goal' }, mark('agreed', { look: '2026-01-01' }))], true); document.querySelector<HTMLElement>('.gw')!.style.width = '360px';
 const box = (name: string) => document.querySelector(`.wb-bar--${name}`)!.getBoundingClientRect(); await expect.poll(() => box('board').right).toBeLessThanOrEqual(360); expect([...document.querySelectorAll('.wb-bar--board .wb-btn')].slice(0, 2).map(one => one.getAttribute('data-act'))).toEqual(['look', 'walk']);
 expect(box('board').left).toBeGreaterThanOrEqual(0); expect(box('place').top).toBeGreaterThanOrEqual(box('board').bottom);
});
