import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import Board, { type BoardCard } from '@/app/c/[slug]/[[...section]]/board';
import BoardViews from '@/app/c/[slug]/[[...section]]/board-views';
import { LanguageProvider } from '@/lib/i18n-client';
import { LooksProvider } from '@/lib/agent-looks-client';
import { Frame, PageFrame } from '@/app/frame';
import { i18n, type Language } from '@/lib/i18n.mjs';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/work/kanban', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: ({ prefetch: _prefetch, scroll: _scroll, ...props }: ComponentProps<'a'> & { prefetch?: unknown, scroll?: unknown }) => <a {...props}/> }));

// The board's head (#1780; design-reference-card: renderBoard's one .board-tools row): the board names itself once, in
// the top bar's heading on a phone and in its own heading for a screen reader wider (where the top bar is not drawn); it
// has no subtitle, and puts the Board / Calendar / List switch at the
// start of its one row of tools. On a phone that row stays one row ("New task" shows only its plus there) and the first
// Card starts near the top. The Calendar and List views have the same head.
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
 ({ column: 'ready', symbol: null, agent: null, person: null, comments: 0, line: null, publishOn: null, ...more });
const ads = { id: '3b000000-0000-0000-0000-000000000011', name: 'Ads' };
const lines = [{ slug: 'rs-learning', name: 'RS Learning' }, { slug: 'courses', name: 'Offline courses' }];
const cards = [
 card({ id: 't_idea', title: 'Ideas for Ramadan', column: 'triage', agent: ads, line: { kind: 'line', slug: 'rs-learning', name: 'RS Learning' } }),
 card({ id: 't_copy', title: 'December ad copy', agent: ads, line: { kind: 'whole' }, publishOn: '2026-12-24' }),
];
beforeEach(() => {
 company = `10000000-0000-0000-0000-${String(++companies).padStart(12, '0')}`;
 vi.stubGlobal('WebSocket', Socket);
 // The Calendar opens on this month, which holds "December ad copy".
 vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-10T10:00:00Z') });
 vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(url.startsWith(`/api/board?company=${company}`) ? { cards, main: null, lines, columns, manual } : {}),
  { status: url.startsWith(`/api/board?company=${company}`) ? 200 : 404, headers: { 'Content-Type': 'application/json' } }));
});
afterEach(async () => { vi.unstubAllGlobals(); vi.useRealTimers(); Object.assign(document.documentElement, { lang: 'en', dir: 'ltr' }); await page.viewport(1440, 900); });
const frame = (language: Language, body: React.ReactNode) => {
 Object.assign(document.documentElement, { lang: language, dir: language === 'ar' ? 'rtl' : 'ltr' });
 return render(<LanguageProvider language={language}><LooksProvider looks={{ agents: {}, removed: {} }}><Frame sidebar={null}>
  <PageFrame title={i18n(language).t('marketingBoard')}><main className="content">{body}</main></PageFrame></Frame></LooksProvider></LanguageProvider>);
};
const showBoard = (language: Language, writer = true) => frame(language, <Board company={company} slug="rs-learning" writer={writer} reviewer me="p-1"/>);
const showView = (language: Language, view: 'list' | 'calendar') => frame(language, <BoardViews company={company} slug="rs-learning" view={view} writer/>);
// As the app titles them (lib/navigation.ts sections), the board, its Calendar and its List are all "Marketing board".

// Every tool the row draws sits on one line, inside the window: their vertical middles agree.
const oneRow = () => {
 const tools = document.querySelector<HTMLElement>('.board-view .board-tools')!;
 const boxes = [...tools.children].map(child => child.getBoundingClientRect()).filter(box => box.width > 0 && box.height > 0);
 for (const box of boxes) { expect(box.left).toBeGreaterThanOrEqual(0); expect(box.right).toBeLessThanOrEqual(window.innerWidth); }
 const middles = boxes.map(box => box.top + box.height / 2);
 return Math.max(...middles) - Math.min(...middles);
};
const head = (language: Language) => {
 const { t } = i18n(language);
 // One h1 a screen reader reads, with the board's name: the top bar's on a phone, the board's own wider, drawn in no
 // space of its own.
 const headings = [...document.querySelectorAll('h1')].filter(heading => heading.checkVisibility());
 expect(headings).toHaveLength(1);
 expect(headings[0].textContent).toBe(t('marketingBoard'));
 if (window.innerWidth < 768) expect(headings[0].closest('.topbar')).not.toBeNull();
 else { expect(headings[0].closest('.board-view')).not.toBeNull(); expect(headings[0].getBoundingClientRect().height).toBeLessThanOrEqual(1); }
 expect(document.querySelector('.page-sub')).toBeNull();
 const views = document.querySelector('.board-tools')!.querySelector(`nav[aria-label="${t('boardViews')}"]`);
 expect(views).not.toBeNull();
 // The switch opens the row: nothing in it comes before.
 expect(document.querySelector('.board-tools')!.firstElementChild!.contains(views)).toBe(true);
};

for (const language of ['en', 'ar'] as const) test(`in ${language} at 390×844 the board names itself once, has one row of tools and its first Card starts within the top 200px`, async () => {
 await page.viewport(390, 844);
 const screen = await showBoard(language);
 const first = screen.getByRole('article').first();
 await expect.element(first).toBeVisible();
 head(language);
 expect(oneRow()).toBeLessThanOrEqual(2);
 expect(first.element().getBoundingClientRect().top).toBeLessThan(200);
 // "New task" shows only its plus, keeping its name and its tooltip.
 const make = screen.getByRole('button', { name: i18n(language).t('newCard') });
 await expect.element(make).toBeVisible();
 expect(make.element().getAttribute('title')).toBe(i18n(language).t('newCard'));
 expect(make.element().querySelector<HTMLElement>('.bt-new__t')!.getBoundingClientRect().width).toBe(0);
 expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
});

test('on a phone the Filter menu holds Assignee, Business line, Archived and "Select several tasks", and counts what is on', async () => {
 await page.viewport(390, 844);
 const screen = await showBoard('en');
 await expect.element(screen.getByRole('article').first()).toBeVisible();
 // The desktop's own filter buttons are not drawn there.
 await expect.element(screen.getByRole('button', { name: 'Assignee' })).not.toBeInTheDocument();
 const filter = screen.getByRole('button', { name: 'Filter' });
 await filter.click();
 const menu = screen.getByRole('menu', { name: 'Filter' });
 await expect.element(menu.getByRole('menuitemradio', { name: 'Everyone' })).toHaveAttribute('aria-checked', 'true');
 await expect.element(menu.getByRole('menuitemradio', { name: 'RS Learning' })).toBeVisible();
 await expect.element(menu.getByRole('menuitemcheckbox', { name: /Archived/ })).toHaveAttribute('aria-checked', 'false');
 await expect.element(menu.getByRole('menuitem', { name: 'Select several tasks' })).toBeVisible();
 const box = menu.element().getBoundingClientRect();
 expect(box.left).toBeGreaterThanOrEqual(0); expect(box.right).toBeLessThanOrEqual(390); expect(box.height).toBeGreaterThan(200);
 await menu.getByRole('menuitemradio', { name: 'No one' }).click();
 await expect.element(screen.getByRole('article').first()).not.toBeInTheDocument();
 await expect.element(screen.getByRole('button', { name: 'Filter: 1' })).toBeVisible();
 await screen.getByRole('button', { name: 'Filter: 1' }).click();
 await screen.getByRole('menuitem', { name: 'Clear filters' }).click();
 await expect.element(screen.getByRole('article').first()).toBeVisible();
 await screen.getByRole('button', { name: 'Filter' }).click();
 await screen.getByRole('menuitem', { name: 'Select several tasks' }).click();
 await expect.element(screen.getByRole('region', { name: 'Selecting tasks' })).toBeVisible();
 await screen.getByRole('button', { name: 'Cancel' }).click();
 await expect.element(screen.getByRole('button', { name: 'Filter' })).toHaveFocus();
});

test('at 390 a Viewer\'s board also keeps one row of tools', async () => {
 await page.viewport(390, 844);
 const screen = await showBoard('en', false);
 await expect.element(screen.getByRole('article').first()).toBeVisible();
 head('en');
 expect(oneRow()).toBeLessThanOrEqual(2);
});

// #1513: a press that opens a Card elsewhere (a modified press, or a link asking for another window or a download) is
// left to the browser; only a plain press opens the Card over the board.
test('a modified press on a Card\'s link leaves it to the browser and opens no Card over the board', async () => {
 const push = vi.spyOn(history, 'pushState').mockImplementation(() => {});
 const stay = (event: Event) => event.preventDefault();
 window.addEventListener('click', stay);
 try {
  const screen = await showBoard('en');
  await expect.element(screen.getByRole('article').first()).toBeVisible();
  const link = screen.getByRole('link', { name: 'December ad copy' }).element();
  link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, altKey: true }));
  expect(push, 'an alt press is left to the browser').not.toHaveBeenCalled();
  expect(document.querySelector('.cw'), 'no Card window over the board').toBeNull();
  // The same link with no modifier is the board's to open.
  link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  expect(push).toHaveBeenCalledWith(null, '', '/c/rs-learning/work/kanban?card=t_copy');
 } finally {
  window.removeEventListener('click', stay);
  push.mockRestore();
 }
});

test('at 1440 the views switch is in the board\'s one row of tools, and "New card" says its name', async () => {
 await page.viewport(1440, 900);
 const screen = await showBoard('en');
 await expect.element(screen.getByRole('article').first()).toBeVisible();
 head('en');
 expect(oneRow()).toBeLessThanOrEqual(2);
 await expect.element(screen.getByRole('button', { name: 'New task' })).toHaveTextContent('New task');
});

// On a phone the Calendar's and the List's own filters take the line under the switch and New card.
for (const language of ['en', 'ar'] as const) for (const view of ['calendar', 'list'] as const) for (const width of [390, 1440]) test(`in ${language} the ${view} view at ${width} has the board's head: no heading or subtitle of its own, the switch at the start of its tools`, async () => {
 await page.viewport(width, 844);
 const screen = await showView(language, view);
 await expect.element(screen.getByRole('link', { name: 'December ad copy' }).first()).toBeInTheDocument();
 head(language);
 if (width === 1440) expect(oneRow()).toBeLessThanOrEqual(2);
 const views = document.querySelector('.board-tools > .work-toolbar')!.getBoundingClientRect();
 const make = document.querySelector('.board-tools > .bt-new')!.getBoundingClientRect();
 expect(Math.abs((make.top + make.height / 2) - (views.top + views.height / 2))).toBeLessThanOrEqual(2);
 expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
});
