import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import Board, { type BoardCard } from '@/app/c/[slug]/[[...section]]/board';
import { LooksProvider } from '@/lib/agent-looks-client';
import { NewTaskKey } from '@/app/new-chat-key';
import { Frame, PageFrame } from '@/app/frame';
import { i18n } from '@/lib/i18n.mjs';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
// The New task form's code is fetched when it is first drawn (lib/later). Loaded here, before any press: on a busy runner
// that first load alone can outlast the second the form is waited for below.
import '@/app/c/[slug]/[[...section]]/new-card';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/work/kanban', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: ({ prefetch: _prefetch, scroll: _scroll, ...props }: ComponentProps<'a'> & { prefetch?: unknown, scroll?: unknown }) => <a {...props}/> }));

// The board's head (#1780; design-reference-card: renderBoard's one .board-tools row): the board names itself once, in
// the top bar's heading on a phone and in its own heading for a screen reader wider (where the top bar is not drawn); it
// has no subtitle and no views switch, and its filters open its one row of tools. On a phone that row stays one row
// ("New task" shows only its plus there) and the first Task starts near the top.
class Socket extends EventTarget { readyState = 0; close() { this.readyState = 3; } }
let company = '';
let companies = 0;
const columns = [
 { key: 'triage', label: 'Triage', icon: '◇', dragTarget: true }, { key: 'todo', label: 'Todo', icon: '◻', dragTarget: true },
 { key: 'scheduled', label: 'Scheduled', icon: '⏱', dragTarget: false }, { key: 'ready', label: 'Ready', icon: '▶', dragTarget: true },
 { key: 'running', label: 'Running', icon: '●', dragTarget: false }, { key: 'blocked', label: 'Blocked', icon: '⊘', dragTarget: true },
 { key: 'review', label: 'Review', icon: '◎', dragTarget: false }, { key: 'done', label: 'Done', icon: '✓', dragTarget: true },
];
const manual = { triage: ['todo', 'ready'], todo: ['triage', 'scheduled', 'ready'], scheduled: ['triage', 'todo', 'ready'], ready: ['triage', 'todo', 'scheduled', 'blocked', 'review', 'done'], blocked: ['triage', 'todo', 'scheduled', 'ready', 'done'], review: ['triage', 'todo', 'ready', 'done'], done: ['triage', 'todo', 'ready'] };
const card = (more: Partial<BoardCard> & { id: string, title: string }): BoardCard =>
 ({ column: 'ready', symbol: null, agent: null, comments: 0, line: null, ...more });
const ads = { id: '3b000000-0000-0000-0000-000000000011', name: 'Ads' };
const lines = [{ slug: 'pq-learning', name: 'PQ Learning' }, { slug: 'courses', name: 'Offline courses' }];
const cards = [
 card({ id: 't_idea', title: 'Ideas for Ramadan', column: 'triage', agent: ads, line: { kind: 'line', slug: 'pq-learning', name: 'PQ Learning' } }),
 card({ id: 't_copy', title: 'December ad copy', agent: ads, line: { kind: 'whole' } }),
];
beforeEach(() => {
 company = `10000000-0000-0000-0000-${String(++companies).padStart(12, '0')}`;
 vi.stubGlobal('WebSocket', Socket);
 vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(url.startsWith(`/api/board?company=${company}`) ? { cards, main: null, lines, columns, manual } : {}),
  { status: url.startsWith(`/api/board?company=${company}`) ? 200 : 404, headers: { 'Content-Type': 'application/json' } }));
});
afterEach(async () => { vi.unstubAllGlobals(); Object.assign(document.documentElement, { lang: 'en', dir: 'ltr' }); await page.viewport(1440, 900); });
const frame = (body: React.ReactNode) => {
 return render(<><LooksProvider looks={{ agents: {}, removed: {} }}><Frame sidebar={null}>
  <PageFrame title={i18n().t('kanbanBoard')} actions={<div id="work-head-tools" className="work-head-tools"/>}><main className="content">{body}</main></PageFrame></Frame></LooksProvider></>);
};
const showBoard = (writer = true) => frame(<Board company={company} name="PQ Learning" slug="pq-learning" writer={writer} manager me="p-1"/>);
// As the app titles it (lib/navigation.ts sections), the board is "Kanban board".

// Every tool the row draws sits on one line, inside the window: their vertical middles agree.
const oneRow = () => {
 const tools = document.querySelector<HTMLElement>('.board-view .board-tools')!;
 const boxes = [...tools.children].map(child => child.getBoundingClientRect()).filter(box => box.width > 0 && box.height > 0);
 for (const box of boxes) { expect(box.left).toBeGreaterThanOrEqual(0); expect(box.right).toBeLessThanOrEqual(window.innerWidth); }
 const middles = boxes.map(box => box.top + box.height / 2);
 return Math.max(...middles) - Math.min(...middles);
};
const head = () => {
 const { t } = i18n();
 // One h1 a screen reader reads, with the board's name: the page head's at every width (#3701), the board's own not drawn.
 const headings = [...document.querySelectorAll('h1')].filter(heading => heading.checkVisibility());
 expect(headings).toHaveLength(1);
 expect(headings[0].textContent).toBe(t('kanbanBoard'));
 expect(headings[0].closest('.topbar')).not.toBeNull();
 expect(document.querySelector('.page-sub')).toBeNull();
 // No views switch: the board is the one view.
 expect(document.querySelector('.work-toolbar')).toBeNull();
 // The tools sit in the page's head (#3705), the board switcher and its docs first, beside the Work page's tabs.
 const tools = document.querySelector('.board-tools')!;
 expect(tools.closest('.frame-head')).not.toBeNull();
 expect(tools.firstElementChild!.classList.contains('bt-lead')).toBe(true);
 expect(tools.firstElementChild!.querySelector('.bsw__button')).not.toBeNull();
};

test(`at 390×844 the board names itself once, has one row of tools and its first Card starts within the top 200px`, async () => {
 await page.viewport(390, 844);
 const screen = await showBoard();
 const first = screen.getByRole('article').first();
 await expect.element(first).toBeVisible();
 head();
 expect(oneRow()).toBeLessThanOrEqual(2);
 expect(first.element().getBoundingClientRect().top).toBeLessThan(200);
 // "New task" shows only its plus, keeping its name and its tooltip.
 const make = screen.getByRole('button', { name: i18n().t('newCard') });
 await expect.element(make).toBeVisible();
 expect(make.element().getAttribute('title')).toBe(i18n().t('newCard'));
 expect(make.element().querySelector<HTMLElement>('.bt-new__t')!.getBoundingClientRect().width).toBe(0);
 expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
});

test('on a phone the Filter menu holds Assignee, Business line and Archived, and counts what is on', async () => {
 await page.viewport(390, 844);
 const screen = await showBoard();
 await expect.element(screen.getByRole('article').first()).toBeVisible();
 // The desktop's own filter buttons are not drawn there.
 await expect.element(screen.getByRole('button', { name: 'Assignee' })).not.toBeInTheDocument();
 const filter = screen.getByRole('button', { name: 'Filter' });
 await filter.click();
 const menu = screen.getByRole('menu', { name: 'Filter' });
 await expect.element(menu.getByRole('menuitemradio', { name: 'Everyone' })).toHaveAttribute('aria-checked', 'true');
 await expect.element(menu.getByRole('menuitemradio', { name: 'PQ Learning' })).toBeVisible();
 await expect.element(menu.getByRole('menuitemcheckbox', { name: /Archived/ })).toHaveAttribute('aria-checked', 'false');
 const box = menu.element().getBoundingClientRect();
 expect(box.left).toBeGreaterThanOrEqual(0); expect(box.right).toBeLessThanOrEqual(390); expect(box.height).toBeGreaterThan(200);
 await menu.getByRole('menuitemradio', { name: 'No one' }).click();
 await expect.element(screen.getByRole('article').first()).not.toBeInTheDocument();
 await expect.element(screen.getByRole('button', { name: 'Filter: 1' })).toBeVisible();
 await screen.getByRole('button', { name: 'Filter: 1' }).click();
 await screen.getByRole('menuitem', { name: 'Clear filters' }).click();
 await expect.element(screen.getByRole('article').first()).toBeVisible();
});

test('at 390 a Viewer\'s board also keeps one row of tools', async () => {
 await page.viewport(390, 844);
 const screen = await showBoard(false);
 await expect.element(screen.getByRole('article').first()).toBeVisible();
 head();
 expect(oneRow()).toBeLessThanOrEqual(2);
});

// #1513: a press that opens a Card elsewhere (a modified press, or a link asking for another window or a download) is
// left to the browser; only a plain press opens the Card over the board.
test('a modified press on a Card\'s link leaves it to the browser and opens no Card over the board', async () => {
 const push = vi.spyOn(history, 'pushState').mockImplementation(() => {});
 const stay = (event: Event) => event.preventDefault();
 window.addEventListener('click', stay);
 try {
  const screen = await showBoard();
  await expect.element(screen.getByRole('article').first()).toBeVisible();
  const link = screen.getByRole('link', { name: 'December ad copy' }).element();
  link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, altKey: true }));
  expect(push, 'an alt press is left to the browser').not.toHaveBeenCalled();
  expect(document.querySelector('.cw'), 'no Card window over the board').toBeNull();
  // The same link with no modifier is the board's to open.
  link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  expect(push).toHaveBeenCalledWith(null, '', '/c/pq-learning/work/kanban?card=t_copy&board=default');
 } finally {
  window.removeEventListener('click', stay);
  push.mockRestore();
 }
});

test('at 1440 the board keeps one row of tools, and "New task" says its name', async () => {
 await page.viewport(1440, 900);
 const screen = await showBoard();
 await expect.element(screen.getByRole('article').first()).toBeVisible();
 head();
 expect(oneRow()).toBeLessThanOrEqual(2);
 await expect.element(screen.getByRole('button', { name: 'New task' })).toHaveTextContent('New task');
});

// Chrome sends a dialog's `close` at the next frame. "T" or "New task" pressed before it opens the form all the same: the
// closing and the next press are one turn of the page, so the event cannot get in between.
for (const [how, press] of [
 ['"T"', () => document.body.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyT', bubbles: true, cancelable: true }))],
 ['the "New task" button', () => document.querySelector<HTMLElement>('.bt-new')!.click()],
] as const) test(`${how} pressed right after New task closed opens it again`, async () => {
 await page.viewport(1440, 900);
 const screen = await frame(<><NewTaskKey slug="pq-learning"/><Board company={company} name="PQ Learning" slug="pq-learning" writer manager me="p-1"/></>);
 await expect.element(screen.getByRole('article').first()).toBeVisible();
 await screen.getByRole('button', { name: 'New task' }).click();
 await expect.poll(() => document.querySelector('dialog.nc-dlg:modal')).not.toBeNull();
 const first = document.querySelector<HTMLDialogElement>('dialog.nc-dlg')!; let closed = false; first.addEventListener('close', () => { closed = true; });
 first.querySelector<HTMLElement>('[data-close]')!.click();
 expect(first.open).toBe(false);
 press();
 expect(closed).toBe(false);
 // The late event has landed: the form it closes is not the one now open.
 await expect.poll(() => closed).toBe(true);
 await expect.poll(() => document.querySelector('dialog.nc-dlg:modal')).not.toBeNull();
 await expect.element(screen.getByRole('textbox', { name: i18n().t('title'), exact: true })).toHaveFocus();
});
