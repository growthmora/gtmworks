import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import Board, { type BoardCard } from '@/app/c/[slug]/[[...section]]/board';
import { LooksProvider } from '@/lib/agent-looks-client';
import { Frame, PageFrame } from '@/app/frame';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/nile/work/kanban', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: ({ prefetch: _prefetch, scroll: _scroll, ...props }: ComponentProps<'a'> & { prefetch?: unknown, scroll?: unknown }) => <a {...props}/> }));
afterEach(() => vi.unstubAllGlobals());

// #5319: a board that keeps a year's finished Tasks shows what a screen holds first, lays out only what is in sight, and
// still holds every Task.
class Socket extends EventTarget { readyState = 0; close() { this.readyState = 3; } }
const company = '10000000-0000-0000-0000-000000005319', finished = 200;
const columns = [['triage', 'Triage'], ['ready', 'Ready'], ['done', 'Done']].map(([key, label]) => ({ key, label, icon: '', dragTarget: true }));
const task = (id: string, title: string, column: string): BoardCard => ({ id, title, column, symbol: null, agent: null, comments: 0, line: null });
const cards = [task('t_open', 'Plan the spring launch', 'ready'), ...Array.from({ length: finished }, (_, index) => task(`t_${index}`, `Finished ${index + 1}`, 'done'))];
const tiles = () => document.querySelectorAll('#board-cols .kcard').length;
const tile = (id: string) => document.querySelector<HTMLElement>(`#board-cols .kcard[data-card="${id}"]`)!;
/** Whether the browser has laid the tile's inside out: a tile out of sight has its place on the board and nothing more. */
const drawn = (id: string) => tile(id).querySelector('a')!.checkVisibility({ contentVisibilityAuto: true });

test('a board of a year shows each column\'s first Tasks, then holds them all, and lays out only those in sight', async () => {
 await page.viewport(1440, 900);
 vi.stubGlobal('WebSocket', Socket);
 vi.stubGlobal('fetch', async (url: string) => { const board = url.startsWith('/api/board?company='); return new Response(JSON.stringify(board ? { cards, main: null, lines: [], columns, manual: { ready: ['triage', 'done'] } } : {}),
  { status: board ? 200 : 404, headers: { 'Content-Type': 'application/json' } }); });
 const counts: number[] = [];
 const watch = new MutationObserver(() => { const now = tiles(); if (now && counts.at(-1) !== now) counts.push(now); });
 watch.observe(document.body, { childList: true, subtree: true });
 const screen = await render(<LooksProvider looks={{ agents: {}, removed: {} }}><Frame sidebar={null}>
  <PageFrame title="Kanban board" actions={<div id="work-head-tools" className="work-head-tools"/>}><main className="content" data-kanban><Board company={company} name="Nile" slug="nile" writer manager me="p-1"/></main></PageFrame></Frame></LooksProvider>);
 await expect.poll(tiles).toBe(cards.length);
 watch.disconnect();
 // The open Task and the first of the finished ones came first, more of them than the screen is high.
 expect(counts[0]).toBeLessThan(cards.length); expect(counts[0]).toBeGreaterThan(900 / 62);
 const done = document.querySelector<HTMLElement>('.col[data-column="done"]')!;
 expect(done.querySelector('.col__head')!.textContent).toContain(String(finished));

 // The last one stands far below: it keeps its place, and is laid out only once it is scrolled to, or reached by the keyboard.
 const last = `t_${finished - 1}`;
 await expect.poll(() => drawn('t_open') && drawn('t_0')).toBe(true);
 expect(drawn(last)).toBe(false);
 expect(tile(last).getBoundingClientRect().height).toBe(80);
 tile(last).querySelector('a')!.focus();
 await expect.poll(() => drawn(last)).toBe(true);
 await expect.poll(() => { const box = tile(last).getBoundingClientRect(); return box.top >= 0 && box.bottom <= 900; }).toBe(true);

 // A press made as a tile is scrolled into sight, before its inside is laid out, is taken by the tile and opens its Task.
 const steps = vi.spyOn(history, 'pushState').mockImplementation(() => {});
 tile('t_120').click();
 expect(steps).toHaveBeenCalledExactlyOnceWith(null, '', expect.stringContaining('card=t_120'));
 steps.mockRestore();

 // The board's own search reaches it as before.
 await screen.getByRole('button', { name: 'Search tasks', exact: true }).click();
 await userEvent.keyboard(`Finished ${finished}`);
 await expect.poll(tiles).toBe(1); await expect.poll(() => drawn(last)).toBe(true);
});

test('the Task a carried one would land above stays drawn whole, so its line shows', async () => {
 const screen = await render(<div className="gw"><div className="board-view"><div className="col__body"><article className="kcard">One</article><article className="kcard is-drop-before">Two</article></div></div></div>);
 const cut = (name: string) => getComputedStyle(screen.getByText(name).element()).contentVisibility;
 expect([cut('One'), cut('Two')]).toEqual(['auto', 'visible']);
});

// The bulk bar goes with the choice, and took a keyboard that stood on it to the page: the next Tab began at the top.
test('the bulk bar that goes leaves the keyboard on the first Task that was chosen', async () => {
 await page.viewport(1440, 900);
 vi.stubGlobal('WebSocket', Socket);
 const few = [task('t_a', 'Plan the spring launch', 'ready'), task('t_b', 'Write the brief', 'ready')];
 vi.stubGlobal('fetch', async (url: string) => { const board = url.startsWith('/api/board?company='); return new Response(JSON.stringify(board ? { cards: few, main: null, lines: [], columns, manual: { read: true, dates: {} }, finishedAt: Date.now() } : {}),
  { status: board ? 200 : 404, headers: { 'Content-Type': 'application/json' } }); });
 await render(<LooksProvider looks={{ agents: {}, removed: {} }}><Frame sidebar={null}>
  <PageFrame title="Kanban board" actions={<div id="work-head-tools" className="work-head-tools"/>}><main className="content" data-kanban><Board company={company} name="Nile" slug="nile" writer manager me="p-1"/></main></PageFrame>
 </Frame></LooksProvider>);
 await expect.poll(tiles).toBe(2);
 const pick = () => tile('t_b').querySelector<HTMLInputElement>('.kt-pick')!;
 for (const leave of ['{Enter}', '{Escape}']) {
  pick().focus();
  await userEvent.keyboard(' ');
  await expect.poll(() => !!document.querySelector('.bbar')).toBe(true);
  [...document.querySelectorAll<HTMLButtonElement>('.bbar button')].find(one => one.textContent === 'Clear')!.focus();
  await userEvent.keyboard(leave);
  await expect.poll(() => !!document.querySelector('.bbar')).toBe(false);
  await expect.poll(() => document.activeElement).toBe(pick());
 }
});
