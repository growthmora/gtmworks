import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import Board, { type BoardCard } from '@/app/c/[slug]/[[...section]]/board';
import Waiting from '@/app/c/[slug]/[[...section]]/waiting';
import { InboxPanel } from '@/app/inbox';
import { InboxDone } from '@/app/inbox-page';
import { LooksProvider } from '@/lib/agent-looks-client';
import type { DoneItem, WaitingItem } from '@/lib/approval-queue';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';

const address = vi.hoisted(() => ({ search: '' }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/approvals', useSearchParams: () => new URLSearchParams(address.search) }));
vi.mock('@/lib/link', () => ({ default: ({ prefetch: _prefetch, scroll: _scroll, ...props }: ComponentProps<'a'> & { prefetch?: unknown, scroll?: unknown }) => <a {...props}/> }));

// The Kanban board and "Waiting on you" (spec #2118, #2154): the board's columns are the Engine's own workflow, and
// Waiting on you is its own page, never a column: it lists the reader's waiting Tasks and their other rows, not a Task
// that waits on someone else. The board's live socket is stood in for by one that never opens.
class Socket extends EventTarget { readyState = 0; close() { this.readyState = 3; } }
let company = '';
let companies = 0;
let orchestrates = true;
const columns = [
 { key: 'triage', label: 'Triage', icon: '◇', dragTarget: true }, { key: 'todo', label: 'Todo', icon: '◻', dragTarget: true },
 { key: 'scheduled', label: 'Scheduled', icon: '⏱', dragTarget: false }, { key: 'ready', label: 'Ready', icon: '▶', dragTarget: true },
 { key: 'running', label: 'Running', icon: '●', dragTarget: false }, { key: 'blocked', label: 'Blocked', icon: '⊘', dragTarget: true },
 { key: 'review', label: 'Review', icon: '◎', dragTarget: false }, { key: 'done', label: 'Done', icon: '✓', dragTarget: true },
];
const manual = { ready: ['triage', 'todo', 'blocked', 'done'], blocked: ['ready', 'done'], done: ['triage', 'todo', 'ready'] };
const card = (more: Partial<BoardCard> & { id: string, title: string }): BoardCard =>
 ({ column: 'ready', symbol: null, agent: null, comments: 0, line: null, ...more });
const mine = card({ id: 't_mine', title: 'Which month?', column: 'blocked', symbol: { kind: 'question' }, waits: { mine: true, person: null } });
const theirs = card({ id: 't_theirs', title: 'Mona decides the copy', column: 'review', symbol: { kind: 'review' }, waits: { mine: false, person: { id: 'p-2', name: 'Mona' } } });
const planned = card({ id: 't_plan', title: 'December ad copy' });
const item: WaitingItem = { kind: 'test_kind', id: 9, title: 'Another kind', body: '', asked_by: '', card_id: null, conversation_id: null, created_at: '2026-12-10T09:00:00Z' };
beforeEach(() => {
 company = `10000000-0000-0000-0000-${String(++companies).padStart(12, '0')}`;
 vi.stubGlobal('WebSocket', Socket);
 vi.stubGlobal('fetch', async (url: string) => {
  const every=url.startsWith(`/api/board/every?company=${company}`), one=url.startsWith(`/api/board?company=${company}`);
  return new Response(JSON.stringify(every ? { cards: [mine, theirs, planned], boards: [{ slug: 'default', name: 'Default' }], columns, manual } : one ? { cards: [mine, theirs, planned], main: null, orchestrator: { auto: orchestrates }, columns, manual } : {}), { status: every || one ? 200 : 404, headers: { 'Content-Type': 'application/json' } });
 });
});
afterEach(() => { vi.unstubAllGlobals(); address.search = ''; });
const show = (which: 'board' | 'waiting', more: Partial<ComponentProps<typeof Waiting>> = {}) => render(<><LooksProvider looks={{ agents: {}, removed: {} }}><main className="content">
 {which === 'board' ? <Board company={company} name="PQ Learning" slug="pq-learning" writer manager me="p-1"/> : <Waiting company={company} slug="pq-learning" writer me="p-1" items={[item]} people={{ slug: 'pq-learning' }} {...more}/>}
</main></LooksProvider></>);

test('Waiting on you is its own page: the reader\'s waiting Tasks and their other rows, and no board column', async () => {
 const screen = await show('waiting');
 await expect.element(screen.getByRole('heading', { level: 1, name: 'Waiting on you' })).toBeVisible();
 await expect.element(screen.getByRole('article', { name: /^Which month\?/ })).toBeVisible();
 expect(document.querySelector('.col[data-column]')).toBeNull();
 expect(document.querySelector('.waiting-list')?.textContent).toContain('Another kind');
 expect(document.querySelector('.waiting-list')?.textContent).not.toContain('Mona decides the copy');
});

// #3997: Inbox has Done, with its count, listing the items the person decided, and its own empty line when there are none.
test('Inbox has Done with its count and lists what the person decided', async () => {
 const done: DoneItem[] = [
  { kind: 'test_kind', id: 3, title: 'Which plan?', body: 'The annual one', asked_by: 'Lead', card_id: null, conversation_id: null, created_at: '2026-12-10T09:00:00Z', resolved_at: '2026-12-10T10:00:00Z' },
 ];
 const screen = await render(<div className="gw"><InboxPanel slug="pq-learning" company={company} plan={false} drawnCount={0} drawnDone={{ count: 3, more: false }}/><InboxDone items={done}/></div>);
 const entry = screen.getByRole('link', { name: /^Done/ });
 await expect.element(entry).toHaveAttribute('href', '/c/pq-learning/approvals?view=done');
 expect(entry.element().textContent).toBe('Done3');
 const region = screen.getByRole('region', { name: 'Done' });
 await expect.element(region).toBeVisible();
 const words = region.element().textContent ?? '';
 for (const text of ['Which plan?', 'The annual one', 'Lead']) expect(words).toContain(text);
 await screen.unmount();
 const empty = await render(<InboxDone items={[]}/>);
 await expect.element(empty.getByText('Nothing done yet.')).toBeVisible();
});

test('the board draws the Engine\'s eight columns in its order and with its labels, and every Task on it', async () => {
 const screen = await show('board');
 await expect.element(screen.getByRole('article', { name: /^Mona decides the copy/ })).toBeVisible();
 await expect.poll(() => [...document.querySelectorAll('#board-cols .col__name')].map(node => node.textContent)).toEqual(['Triage', 'Todo', 'Scheduled', 'Ready', 'Running', 'Blocked', 'Review', 'Done']);
 await expect.element(screen.getByRole('article', { name: /^Which month\?/ })).toBeVisible();
 await expect.element(screen.getByRole('article', { name: /^December ad copy/ })).toBeVisible();
 // A writer chooses Tasks with the box on each (#2160); the bulk bar counts them and "Select all visible" takes every Task shown.
 await screen.getByRole('checkbox', { name: /^Select Mona decides the copy/ }).click();
 await expect.element(screen.getByRole('region', { name: 'Selected tasks' })).toBeVisible();
 await expect.poll(() => document.querySelector('.bbar__n b')?.textContent).toBe('1 selected');
 await screen.getByRole('button', { name: 'Select all visible' }).click();
 await expect.poll(() => document.querySelector('.bbar__n b')?.textContent).toBe('3 selected');
});

// #4908: a collapsed column stays so in this browser, and its Tasks, out of sight, are in no selection.
test('a collapsed column stays collapsed when the board is drawn again, and no selection reaches its Tasks', async () => {
 const screen = await show('board');
 await screen.getByRole('checkbox', { name: /^Select December ad copy/ }).click();
 await screen.getByRole('checkbox', { name: /^Select Mona decides the copy/ }).click();
 await expect.poll(() => document.querySelector('.bbar__n b')?.textContent).toBe('2 selected');
 await screen.getByRole('heading', { name: 'Ready' }).getByRole('button').click(); await screen.getByRole('button', { name: 'Collapse' }).click();
 await expect.element(screen.getByRole('button', { name: 'Open Ready (1)' })).toBeVisible();
 await expect.poll(() => document.querySelector('.bbar__n b')?.textContent).toBe('1 selected');
 await screen.getByRole('button', { name: 'Select all visible' }).click();
 await expect.poll(() => document.querySelector('.bbar__n b')?.textContent).toBe('2 selected');
 await screen.unmount();
 const again = await show('board');
 await again.getByRole('button', { name: 'Open Ready (1)' }).click();
 await expect.element(again.getByRole('article', { name: /^December ad copy/ })).toBeVisible();
});

// #4908: the Engine's own `include_archived_by_default` adds the archived Tasks and takes no live one away, and the list is
// drawn once beside an open Task's window.
test('where the Engine shows archived Tasks at first their list is under the board, which stays, and hiding it leaves the board', async () => {
 const rest = globalThis.fetch;
 vi.stubGlobal('fetch', async (url: string) => {
  const body = url.startsWith('/api/board/boards') ? { boards: [{ slug: 'default', name: 'Default', total: 3 }], defaults: { line: '', lanes: true, archived: true, markdown: true } }
   : url.startsWith('/api/board/archive') ? { cards: [{ id: 't_old', title: 'Last year’s brief', agent: null, line: null, createdAt: 1700000000 }], total: 1, next: null } : null;
  // The board answers after its archive, on a page opened at a Task's own address.
  if (!body) await new Promise(done => setTimeout(done, 400));
  return body ? new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } }) : rest(url);
 });
 address.search = 'card=t_0000beef';
 const screen = await show('board');
 await expect.element(screen.getByRole('list', { name: 'Archived tasks' }).getByText('Last year’s brief')).toBeVisible();
 await expect.element(screen.getByRole('article', { name: /^December ad copy/ })).toBeVisible();
 await expect.poll(() => document.querySelector('dialog.cw')).not.toBeNull();
 expect(document.querySelectorAll('.arch-row').length).toBe(1);
 address.search = '';
 await screen.rerender(<LooksProvider looks={{ agents: {}, removed: {} }}><main className="content"><Board company={company} name="PQ Learning" slug="pq-learning" writer manager me="p-1"/></main></LooksProvider>);
 await screen.getByRole('checkbox', { name: /^Show archived/ }).click();
 await expect.poll(() => document.querySelector('.arch')).toBeNull();
 await expect.element(screen.getByRole('article', { name: /^December ad copy/ })).toBeVisible();
});

// #4908: whether the Orchestrator works by itself is the Administrator's to change, and everyone's to read.
test('Triage says whether the Orchestrator works by itself, to a Viewer too', async () => {
 for (const [auto, words] of [[true, /breaks them up by itself/], [false, /waits until it is asked/]] as const) {
  orchestrates = auto; company = `10000000-0000-0000-0000-${String(++companies).padStart(12, '0')}`;
  const screen = await render(<Board company={company} name="PQ Learning" slug="pq-learning" writer={false} me="p-1"/>);
  const triage = screen.getByRole('heading', { name: 'Triage' }).getByRole('button');
  await expect.element(triage).toHaveAttribute('title', expect.stringMatching(words)); await triage.click();
  await expect.element(screen.getByText(words)).toBeVisible();
  await screen.unmount();
 }
 orchestrates = true;
});

test('a waiting list the server could not read says so, never "Nothing waiting on you" (#4231)', async () => {
 vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ chats: [], cards: [], boards: [{ slug: 'default', name: 'Default' }], columns, manual }), { headers: { 'Content-Type': 'application/json' } }));
 const screen = await show('waiting', { items: [], unread: true });
 await expect.element(screen.getByText('Some of what waits on you couldn’t be read.')).toBeVisible();
 await expect.poll(() => screen.container.querySelector('.waiting-view [role="status"]')).toBeNull();
 expect(screen.container.textContent).not.toContain('Nothing waiting on you');
});

// #5214: what waits is gone through one after another, without the mouse.
test('the row of a Task decided has left: closing its window puts the keyboard on the row in its place, and on the empty list\'s words when none is left', async () => {
 const first = { ...mine, id: 't_00000001' }, second = { ...mine, id: 't_00000002', title: 'Which price?' }; let left = [first, second];
 vi.stubGlobal('fetch', async (url: string) => Response.json(url.startsWith('/api/board/every') ? { cards: left, boards: [{ slug: 'default', name: 'Default' }], columns, manual } : {}, { status: url.startsWith('/api/board/every') ? 200 : 404 }));
 const readAgain = () => window.dispatchEvent(new Event('focus'));
 address.search = 'card=t_00000001&board=default';
 const screen = await show('waiting', { items: [] });
 await expect.element(screen.getByRole('article', { name: /^Which price\?/ })).toBeVisible();
 await expect.element(screen.getByRole('dialog')).toBeVisible();
 left = [second]; readAgain();
 await expect.element(screen.getByRole('article', { name: /^Which month\?/ })).not.toBeInTheDocument();
 (document.getElementById('cw-title') as HTMLElement).focus(); address.search = '';
 await userEvent.keyboard('{Escape}');
 await expect.element(screen.getByRole('link', { name: 'Which price?' })).toHaveFocus();
 // Decided by somebody else while the keyboard is on it.
 left = []; readAgain();
 await expect.element(screen.getByRole('note')).toHaveFocus();
 await expect.element(screen.getByRole('note')).toHaveTextContent('Nothing waiting on you');
});
