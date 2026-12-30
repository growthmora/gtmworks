import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ComponentProps, ReactNode } from 'react';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { ShellRail } from '@/app/shell-rail';
import { SidebarViewProvider } from '@/app/sidebar-view';
import { whiteboardOpened, whiteboardsOpened } from '@/lib/whiteboards/opened';
import { fakeClock, nextTask, untilDrawn } from './fake-clock';
import '@/app/tokens.css';
import '@/app/shell.css';

// #5147: resting on Work opens its places and the boards opened last beside the rail; passing over it opens nothing, and a press
// on Work is what it was.
const every = vi.hoisted(() => ({ cards: [] as { column: string }[] }));
vi.mock('@/app/board-read', () => ({ useEveryBoardCards: () => ({ cards: every.cards }), useWaitingCards: () => [] }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined, prefetch: () => undefined }), usePathname: () => '/c/nile/chat', useSearchParams: () => new URLSearchParams(), useSelectedLayoutSegments: () => ['chat'], useParams: () => ({}) }));
type Opens = ComponentProps<'a'> & { open?: unknown, opening?: string };
const pressed = vi.hoisted(() => ({ hrefs: [] as string[] }));
vi.mock('@/lib/link', () => ({ default: ({ open, opening, ...props }: Opens) => { void open; void opening; return <a {...props} onClick={event => { event.preventDefault(); pressed.hrefs.push(props.href!); props.onClick?.(event); }}/>; } }));

const id = (n: number) => `51470000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [omar, sara] = [id(901), id(902)], company = id(900);
const long = 'Launch plan of the new branch with all the preparations and the ad campaigns it needs before its first week';
const at = (minutes: number) => new Date(Date.now() - minutes * 60000).toISOString();
const white = (n: number, title: string | null, more = {}) => ({ id: id(n), title, topic: null, archived: false, ...more });
let answers: { plans: () => unknown, whiteboards: () => unknown }; let asked: string[]; let signedIn: string; let hold: Promise<void> | null;
beforeEach(() => {
 asked = []; signedIn = omar; pressed.hrefs = []; hold = null; every.cards = [];
 answers = { plans: () => ({ boards: [{ id: id(1), name: 'Launch plan', viewedAt: at(3) }, { id: id(2), name: long, viewedAt: at(30) }] }), whiteboards: () => ({ boards: [white(11, 'Coffee shop'), white(12, 'Old map', { archived: true }), white(13, null), white(14, 'A colleague opened this')] }) };
 vi.stubGlobal('fetch', async (input: string) => {
  asked.push(input); await hold;
  const body = input.includes('/plan/addon/') ? answers.plans() : answers.whiteboards();
  return body === null ? new Response('no', { status: 500 }) : new Response(JSON.stringify({ ...body, person: signedIn }));
 });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
/** Omar opened the coffee shop a minute ago, and before it an archived one, one with no name and one that is gone. */
const opened = () => { const now = vi.spyOn(Date, 'now'); const base = performance.timeOrigin + performance.now(); for (const [n, minutes] of [[15, 9], [13, 8], [12, 7], [11, 1]]) { now.mockReturnValue(base - minutes * 60000); whiteboardOpened(omar, company, id(n)); } now.mockRestore(); };
const Around = ({ children }: { children: ReactNode }) => <div className="gw app-layout has-rail" style={{ height: '100vh' }}>{children}<main><button type="button">On the page</button></main></div>;
const rail = (person = omar, work = 'plan') => <Around><SidebarViewProvider company={company} person={person} initial={{ known: true, view: null, revision: 0 }} agents={[]} drawn={[]} admin={false}>
 <ShellRail slug="nile" company={company} companies={[{ slug: 'nile', name: 'Nile' }]} role="contributor" person={{ id: person, name: 'Omar', role: 'Owner' }} installOwner={false} work={work}/></SidebarViewProvider></Around>;
const show = async (person?: string, work?: string) => { await page.viewport(1440, 900); const screen = await render(rail(person, work)); await userEvent.hover(screen.getByRole('button', { name: 'On the page' })); return { screen, work: screen.getByRole('link', { name: /^Work/ }), list: screen.getByRole('menu', { name: 'Work' }) }; };
const items = () => [...document.querySelectorAll('.work-list [role=menuitem] .menu__t')].map(one => one.textContent);
const wait = (ms: number) => new Promise(done => setTimeout(done, ms));

test('resting on Work opens its places at once, then the boards opened last, the latest first, and nothing in the list moves', async () => {
 opened(); let go = () => {}; hold = new Promise(done => { go = done; });
 const { work, list } = await show();
 expect(asked).toEqual([]);
 await work.hover();
 expect(document.querySelector('.work-list')).toBeNull();
 await expect.element(list).toBeVisible();
 expect(items()).toEqual(['Plan', 'Kanban', 'Whiteboards']);
 const places = () => [...document.querySelectorAll('.work-list [role=menuitem]')].slice(0, 3).map(one => JSON.stringify(one.getBoundingClientRect())); const before = places();
 go();
 await expect.poll(items).toEqual(['Plan', 'Kanban', 'Whiteboards', 'Coffee shop', 'Launch plan', 'Untitled whiteboard', long]);
 expect(places()).toEqual(before);
 // Asked once, for both, and the focus was never taken.
 expect(asked).toEqual([`/c/nile/plan/addon/api/me/recent-boards?limit=5`, `/api/whiteboards?company=${company}`]);
 expect(document.querySelector('.work-list')!.contains(document.activeElement)).toBe(false);
 expect([...document.querySelectorAll('.work-list a')].map(one => one.getAttribute('href'))).toEqual(['/c/nile/work', '/c/nile/work/kanban', '/c/nile/work/whiteboards', `/c/nile/work/whiteboards/${id(11)}`, `/c/nile/plan/b/${id(1)}`, `/c/nile/work/whiteboards/${id(13)}`, `/c/nile/plan/b/${id(2)}`]);
 // A long name is cut inside the list, whole in its tooltip.
 const name = [...document.querySelectorAll<HTMLElement>('.work-list__n')].at(-1)!;
 expect(name.scrollWidth).toBeGreaterThan(name.clientWidth); expect(getComputedStyle(name).textOverflow).toBe('ellipsis'); expect(name.closest('a')!.title).toBe(long);
});

test('a page that opens under a pointer at rest on Work asks for nothing and opens nothing', async () => {
 const first = await show(); await first.work.hover(); await first.screen.unmount(); asked = [];
 await render(rail()); await wait(600);
 expect(asked).toEqual([]); expect(document.querySelector('.work-list')).toBeNull();
});

test('passing over Work opens nothing, and the pointer crosses to the list without losing it, which leaving closes', async () => {
 const { screen, work, list } = await show();
 await work.hover(); await screen.getByRole('link', { name: 'Agents' }).hover(); await wait(600);
 expect(document.querySelector('.work-list')).toBeNull();
 await work.hover(); await expect.element(list).toBeVisible();
 // The test moves the clock from here. A real hover is done before the pointer leaves Work, and none is made until it is back:
 // while one is awaited Vitest moves the fake clock too, so on a busy machine the list closed before the hover landed (#5405).
 fakeClock(); const drawn = () => document.querySelector('.work-list');
 const kanban = screen.getByRole('menuitem', { name: 'Kanban' }); await kanban.hover();
 // The strip between the rail and the list belongs to neither.
 const send = (type: string, from: Element, to: EventTarget | null = null) => from.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'mouse', relatedTarget: to }));
 send('pointerout', work.element().closest('.rail-menu')!, document.body); await vi.advanceTimersByTimeAsync(60);
 send('pointermove', kanban.element()); await vi.advanceTimersByTimeAsync(500); await nextTask();
 expect(drawn()?.checkVisibility()).toBe(true);
 await screen.getByRole('button', { name: 'On the page' }).hover(); await vi.advanceTimersByTimeAsync(500);
 await untilDrawn(() => !drawn(), 'the list closing');
});

test('a press, Escape and scrolling close it, and a press on Work goes where it goes', async () => {
 const { screen, work, list } = await show(); const away = () => screen.getByRole('button', { name: 'On the page' }).hover();
 await work.hover(); await expect.element(list).toBeVisible();
 await work.click(); await expect.element(list).not.toBeInTheDocument();
 expect(pressed.hrefs).toEqual(['/c/nile/work']);
 // Still on Work after the press, it stays closed.
 await wait(600); await expect.element(list).not.toBeInTheDocument();
 await away(); await work.hover(); await expect.element(list).toBeVisible();
 const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }); document.body.dispatchEvent(escape);
 await expect.element(list).not.toBeInTheDocument(); expect(escape.defaultPrevented).toBe(true);
 await away(); await work.hover(); await expect.element(list).toBeVisible();
 work.element().dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 40 }));
 await expect.element(list).not.toBeInTheDocument();
 await away(); await work.hover(); await expect.element(list).toBeVisible();
 await screen.getByRole('menuitem', { name: 'Whiteboards' }).click();
 await expect.element(list).not.toBeInTheDocument(); expect(pressed.hrefs.at(-1)).toBe('/c/nile/work/whiteboards');
});

test('a press as the pointer comes asks for no board beside its own, and one later drops what was asked', async () => {
 opened(); const { work, screen, list } = await show();
 await work.click(); await wait(300); expect(asked).toEqual([]); expect(pressed.hrefs).toEqual(['/c/nile/work']);
 let go = () => {}; hold = new Promise(done => { go = done; });
 await screen.getByRole('button', { name: 'On the page' }).hover(); await work.hover(); await expect.poll(() => asked.length).toBe(2);
 await work.click(); go(); await wait(600); await expect.element(list).not.toBeInTheDocument();
});

test('a browser whose clock is wrong puts a whiteboard opened here in its right place among the Plan boards', async () => {
 opened(); const real = globalThis.fetch; const away = 20 * 60000;
 // The server is 20 minutes ahead of this browser: its boards say so, and so does the hour of its answer.
 answers.plans = () => ({ boards: [{ id: id(1), name: 'Launch plan', viewedAt: at(3 - 20) }, { id: id(2), name: long, viewedAt: at(30 - 20) }] });
 vi.stubGlobal('fetch', async (input: string) => { const answer = await real(input); return new Response(await answer.text(), { headers: { date: new Date(Date.now() + away).toUTCString() } }); });
 const { work } = await show(); await work.hover();
 await expect.poll(items).toEqual(['Plan', 'Kanban', 'Whiteboards', 'Coffee shop', 'Launch plan', 'Untitled whiteboard', long]);
});

test('the right arrow opens it with its first item in focus, and the arrows, Home, End and Escape work as in the other menus', async () => {
 const { work } = await show(undefined, 'work/kanban'); const on = () => document.activeElement?.querySelector('.menu__t')?.textContent;
 (work.element() as HTMLElement).focus(); expect(asked).toEqual([]);
 await userEvent.keyboard('{ArrowRight}'); await expect.poll(on).toBe('Kanban');
 for (const [key, to] of [['{ArrowDown}', 'Whiteboards'], ['{ArrowDown}', 'Kanban'], ['{ArrowUp}', 'Whiteboards'], ['{Home}', 'Kanban'], ['{End}', 'Whiteboards']]) { await userEvent.keyboard(key); expect(on()).toBe(to); }
 await userEvent.keyboard('{Escape}');
 expect(document.querySelector('.work-list')).toBeNull(); expect(document.activeElement).toBe(work.element());
 await userEvent.keyboard('{ArrowRight}{ArrowDown}{ArrowLeft}');
 expect(document.querySelector('.work-list')).toBeNull(); expect(document.activeElement).toBe(work.element());
 await userEvent.keyboard('{ArrowRight}{Tab}');
 expect(document.querySelector('.work-list')).toBeNull();
});

test('boards that could not be read leave the places, one kind failing leaves the other, and with the Plan board off neither it nor its boards are there', async () => {
 opened(); answers.plans = () => null;
 const first = await show(); await first.work.hover();
 await expect.poll(items).toEqual(['Plan', 'Kanban', 'Whiteboards', 'Coffee shop', 'Untitled whiteboard']);
 await first.screen.unmount();
 answers.whiteboards = () => null; const second = await show(); await second.work.hover(); await expect.element(second.list).toBeVisible(); await wait(100);
 expect(items()).toEqual(['Plan', 'Kanban', 'Whiteboards']); expect(document.querySelector('[role=alert]')).toBeNull();
 await second.screen.unmount();
 asked = []; answers.whiteboards = () => ({ boards: [white(11, 'Coffee shop')] }); const off = await show(omar, 'work/kanban'); await off.work.hover();
 await expect.poll(items).toEqual(['Kanban', 'Whiteboards', 'Coffee shop']); expect(asked).toEqual([`/api/whiteboards?company=${company}`]);
});

test('another person signed in on the same browser finds none of the first one\'s whiteboards, and no more than five boards show', async () => {
 opened(); expect(whiteboardsOpened(omar, company)).toHaveLength(4); expect(whiteboardsOpened(sara, company)).toEqual([]);
 signedIn = sara; const { work, screen } = await show(sara); await work.hover();
 await expect.poll(items).toEqual(['Plan', 'Kanban', 'Whiteboards', 'Launch plan', long]);
 expect(asked).toHaveLength(1); await screen.unmount(); signedIn = omar;
 answers.plans = () => ({ boards: Array.from({ length: 5 }, (_, n) => ({ id: id(20 + n), name: `Plan ${n}`, viewedAt: at(n * 2) })) });
 const mine = await show(); await mine.work.hover();
 await expect.poll(items).toEqual(['Plan', 'Kanban', 'Whiteboards', 'Plan 0', 'Coffee shop', 'Plan 1', 'Plan 2', 'Plan 3']);
});

test('a sign-in in another tab, and one in this page, leave no board of one person in the list of the other', async () => {
 opened(); signedIn = sara; const { work, screen, list } = await show(); await work.hover(); await expect.element(list).toBeVisible();
 await expect.poll(() => asked.length).toBe(2); await wait(100); expect(items()).toEqual(['Plan', 'Kanban', 'Whiteboards']);
 // The page is Sara's now, the pointer still on Work: Omar's open list is gone with what it held.
 await screen.getByRole('button', { name: 'On the page' }).hover(); await expect.element(list).not.toBeInTheDocument();
 signedIn = omar; await work.hover(); await expect.poll(items).toContain('Coffee shop');
 await screen.rerender(rail(sara)); expect(document.querySelector('.work-list')).toBeNull();
});

test('the number of Tasks stays in sight beside the open list, and a finger opens nothing', async () => {
 every.cards = ['running', 'ready'].map(column => ({ column }));
 const { screen, work, list } = await show();
 expect(work.element().getAttribute('title')).toBe('Work: 1 running, 1 ready');
 await work.hover(); await expect.element(list).toBeVisible();
 const badge = work.element().querySelector('.rail-badge')!.getBoundingClientRect(), box = list.element().getBoundingClientRect();
 expect(badge.right).toBeLessThanOrEqual(box.left); expect(document.elementFromPoint(badge.x + badge.width / 2, badge.y + badge.height / 2)?.className).toContain('rail-badge');
 // The browser's own tooltip would lie over the list; Kanban, whose number it is, says it.
 expect(work.element().hasAttribute('title')).toBe(false); expect(screen.getByRole('menuitem', { name: 'Kanban' }).element().getAttribute('title')).toBe('Work: 1 running, 1 ready');
 await screen.getByRole('button', { name: 'On the page' }).hover(); await expect.element(list).not.toBeInTheDocument();
 asked = []; const row = work.element().closest('.rail-menu')!;
 row.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'touch' })); await wait(600);
 expect(document.querySelector('.work-list')).toBeNull(); expect(asked).toEqual([]);
});
