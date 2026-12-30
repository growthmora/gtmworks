import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { useRef, type ComponentProps } from 'react';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import Board, { type BoardCard } from '@/app/c/[slug]/[[...section]]/board';
import { useBoardPlace } from '@/app/board-place';
import { chooseBoard } from '@/app/board-read';
import { LooksProvider } from '@/lib/agent-looks-client';
import { Frame, PageFrame } from '@/app/frame';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/nile/work/kanban', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: ({ prefetch: _prefetch, scroll: _scroll, ...props }: ComponentProps<'a'> & { prefetch?: unknown, scroll?: unknown }) => <a {...props}/> }));

// #5353: the Kanban board opens again where its reader left it in this browser tab: as far along, and with the same Task at the
// top of each column.
class Socket extends EventTarget { readyState = 0; close() { this.readyState = 3; } }
const columns = ['triage', 'todo', 'scheduled', 'ready', 'running', 'blocked', 'review', 'done'].map(key => ({ key, label: key, icon: '', dragTarget: true }));
const task = (id: string, column: string): BoardCard => ({ id, title: `Task ${id}`, column, symbol: null, agent: null, comments: 0, line: null });
const all = [...Array.from({ length: 20 }, (_, n) => task(`r${n}`, 'ready')), ...Array.from({ length: 90 }, (_, n) => task(`d${n}`, 'done'))];
let cards: BoardCard[], made = 0, company = '';

beforeEach(async () => {
 cards = all; made += 1; company = `10000000-0000-0000-0000-0000000053${String(made).padStart(2, '0')}`;
 await page.viewport(1280, 800); vi.stubGlobal('WebSocket', Socket);
 vi.stubGlobal('fetch', async (url: string) => { const board = url.startsWith('/api/board?company='); return new Response(JSON.stringify(board ? { cards, main: null, lines: [], columns, manual: {} } : {}),
  { status: board ? 200 : 404, headers: { 'Content-Type': 'application/json' } }); });
});
afterEach(() => { vi.unstubAllGlobals(); sessionStorage.clear(); localStorage.clear(); });

const cols = () => document.querySelector<HTMLElement>('#board-cols')!;
const body = (column: string) => document.querySelector<HTMLElement>(`#board-cols [data-column="${column}"] > .col__body`)!;
const tiles = () => document.querySelectorAll('#board-cols .kcard').length;
/** The Task at the top of a column's view, and how much of it is above. */
const top = (column: string) => { const box = body(column).getBoundingClientRect(); for (const one of body(column).querySelectorAll<HTMLElement>('.kcard')) { const at = one.getBoundingClientRect(); if (at.bottom > box.top + 1) return `${one.dataset.card} ${Math.round(box.top - at.top)}`; } return ''; };
const open = async () => {
 const shown = await render(<LooksProvider looks={{ agents: {}, removed: {} }}><Frame sidebar={null}>
  <PageFrame title="Kanban board" actions={<div id="work-head-tools" className="work-head-tools"/>}><main className="content" data-kanban><Board company={company} name="Nile" slug="nile" writer manager me="p-1"/></main></PageFrame></Frame></LooksProvider>);
 await expect.poll(tiles).toBe(cards.length); return shown;
};
/** Two frames: a scroll is told at the next one. */
const told = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
const settled = async (read: () => unknown) => { let was: unknown; await expect.poll(async () => { const now = read(); const same = JSON.stringify(now) === JSON.stringify(was); was = now; await told(); return same; }).toBe(true); };
const goTo = async (left: number, tops: Record<string, number>) => { cols().scrollLeft = left; for (const [column, at] of Object.entries(tops)) body(column).scrollTop = at; await settled(() => [cols().scrollLeft, ...Object.keys(tops).map(top)]); };

test('it opens as far along and as far down each column as it was left, one past its first Tasks too', async () => {
 const first = await open(); expect([cols().scrollLeft, body('ready').scrollTop, body('done').scrollTop]).toEqual([0, 0, 0]);
 await goTo(600, { ready: 300, done: 4321 }); const left = [cols().scrollLeft, top('ready'), top('done')]; expect(left[0]).toBe(600); expect(Number(/^d(\d+)/.exec(String(left[2]))![1])).toBeGreaterThan(30);
 await first.unmount(); await open();
 await expect.poll(() => [cols().scrollLeft, top('ready'), top('done')]).toEqual(left);
 // Still there once what is above has been laid out.
 await told(); expect([cols().scrollLeft, top('ready'), top('done')]).toEqual(left);
});

test('each board of a Company has its own place, and one not seen yet opens at its start', async () => {
 const first = await open(); await goTo(400, { done: 900 }); const left = [cols().scrollLeft, top('done')];
 chooseBoard(company, 'launch'); await expect.poll(tiles).toBe(cards.length); await expect.poll(() => [cols().scrollLeft, body('done').scrollTop]).toEqual([0, 0]);
 chooseBoard(company, 'default'); await expect.poll(() => [cols().scrollLeft, top('done')]).toEqual(left); await first.unmount();
});

// The place alone, on a board of plain boxes: each Task 50 high in columns of 200, 400 wide on a board of 600.
const Plain = ({ tasks, drawn }: { tasks: string[], drawn: 'nothing' | 'first' | 'all' }) => {
 const box = useRef<HTMLDivElement>(null); useBoardPlace(box, company, drawn);
 return <div ref={box} id="board-cols" style={{ display: 'flex', width: 600, overflow: 'auto' }}>{['ready', 'done', 'late'].map(column => <section key={column} data-column={column} style={{ flex: 'none', width: 400 }}>
  <div className="col__body" style={{ height: 200, overflow: 'auto', display: 'block', padding: 0 }}>{drawn !== 'nothing' && column === 'done' && tasks.slice(0, drawn === 'first' ? 8 : undefined).map(id => <article key={id} className="kcard" data-card={id} data-card-id={id} style={{ height: 50, margin: 0, padding: 0, border: 0 }}>{id}</article>)}</div></section>)}</div>;
};
const tasks = Array.from({ length: 30 }, (_, n) => `d${n}`);
const leave = async (at: number) => { const shown = await render(<Plain tasks={tasks} drawn="all"/>); await goTo(300, { done: at }); await shown.unmount(); };

test('the Task at the top keeps its place when others came above it, and a column whose Task is gone is as far down as it was, or at its end', async () => {
 await leave(620); expect(Object.keys(sessionStorage).filter(key => key.includes(company))).toHaveLength(1);
 let again = await render(<Plain tasks={['new1', 'new2', ...tasks]} drawn="all"/>); expect([top('done'), body('done').scrollTop]).toEqual(['d12 20', 720]); await told(); await again.unmount();
 await leave(620); again = await render(<Plain tasks={tasks.filter(id => id !== 'd12')} drawn="all"/>); expect([top('done'), body('done').scrollTop]).toEqual(['d13 20', 620]); await told(); await again.unmount();
 await leave(620); await render(<Plain tasks={tasks.slice(0, 9)} drawn="all"/>); expect(body('done').scrollTop).toBe(9 * 50 - 200);
});

test('a column drawn in part stands along the board at once, and where it was left once the rest is there, however long that takes', async () => {
 await leave(620); const again = await render(<Plain tasks={tasks} drawn="nothing"/>); await told();
 await again.rerender(<Plain tasks={tasks} drawn="first"/>); expect([cols().scrollLeft, body('done').scrollTop]).toEqual([300, 200]); await told();
 await again.rerender(<Plain tasks={tasks} drawn="all"/>); expect([cols().scrollLeft, top('done')]).toEqual([300, 'd12 20']);
});

test('a browser that keeps nothing opens the board at its start, and says nothing', async () => {
 const wrong = vi.fn((event: ErrorEvent) => event.preventDefault()); addEventListener('error', wrong);
 const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('no storage'); });
 await leave(620); await render(<Plain tasks={tasks} drawn="all"/>); expect([cols().scrollLeft, body('done').scrollTop]).toEqual([0, 0]); expect(wrong).not.toHaveBeenCalled(); set.mockRestore(); removeEventListener('error', wrong);
});
