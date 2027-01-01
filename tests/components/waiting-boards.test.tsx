import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { CountPill } from '@/app/approvals-count-pill';
import Waiting from '@/app/c/[slug]/[[...section]]/waiting';
import { HomeFigures } from '@/app/c/[slug]/[[...section]]/home-board';
import { AgentsWeek, WaitingPanel } from '@/app/c/[slug]/numbers/numbers-board';
import { forgetBoardReads, type BoardCard } from '@/app/board-read';
import type { CompanyCard } from '@/lib/company-card.mjs';
import { i18n } from '@/lib/i18n.mjs';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/board.css';
import '@/app/numbers.css';

// The address the page reads: a test that opens a Card over Waiting on you sets `date.search` (its id and its board).
const address = { search: '' };
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
 usePathname: () => '/c/pq-learning/approvals', useSearchParams: () => new URLSearchParams(address.search) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
// The Engine's live stream (#840) is not followed here: a read again is the window's focus, as in approvals-count.test.tsx.
vi.mock('@/app/board-live', () => ({ followBoard: () => () => {}, useCardChanges: () => {} }));

// What waits on the reader is the Company's, not the board this browser chose (#3338): the menu's count, Waiting on you,
// Home's "Waiting on you" and Numbers read every board the Company's Engine holds, each Card naming its board, whichever
// board is chosen; one answered leaves the other waiting, never "Nothing waiting on you".
const now = Math.floor(Date.now() / 1000);
const columns = ['triage', 'todo', 'scheduled', 'ready', 'running', 'blocked', 'review', 'done']
 .map(key => ({ key, label: key[0].toUpperCase() + key.slice(1), icon: '', dragTarget: true }));
const card = (more: Partial<BoardCard> & { id: string, title: string, board: { slug: string, name: string } }): BoardCard =>
 ({ column: 'blocked', symbol: { kind: 'question' }, agent: null, waits: { mine: true, person: null }, comments: 0, createdAt: now - 3600, ...more });
const here = card({ id: 't_here0001', title: 'Plan the launch', agent: { id: 'a1', name: 'Ads' }, stoppedAt: now - 600, board: { slug: 'default', name: 'Default' } });
const there = card({ id: 't_there002', title: 'The client asked which month', agent: { id: 'a2', name: 'Seo' }, createdAt: now - 7200, stoppedAt: now - 1200, board: { slug: 'nile', name: 'Nile Academy' } });
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let company = '';
let companies = 0;
let waiting: BoardCard[] = [];
// The next read of every board may be made to fail, as a Company whose Engine does not answer.
let everyFails = false;
const asked: string[] = [];
const read = (board: string) => board === 'nile' ? [there] : [here];
const stub = () => {
 vi.stubGlobal('fetch', async (url: string) => {
  asked.push(url);
  if (url.startsWith('/api/board/every?')) return everyFails ? answer({ error: 'boardUnreachable' }, 503)
   : answer({ cards: waiting, boards: [{ slug: 'default', name: 'Default' }, { slug: 'nile', name: 'Nile Academy' }], columns, manual: {} });
  if (url.startsWith('/api/board?')) return answer({ cards: read(new URL(url, 'http://x').searchParams.get('board') ?? 'default'), main: null, columns, manual: {} });
  return answer({}, 404);
 });
};
const show = async () => {
 const screen = await render(<><div className="gw">
  <CountPill href="/c/pq-learning/approvals" company={company} count={0}/>
  <Waiting company={company} slug="pq-learning" writer me="p1" items={[]} people={{ slug: 'pq-learning' }}/>
  <section className="stats" aria-label={i18n().t('workFigures')}><HomeFigures company={company} slug="pq-learning" rows={0}/></section>
  <main className="numbers-page"><WaitingPanel company={company} slug="pq-learning" writer count={0}><i/></WaitingPanel>
   <AgentsWeek company={company} slug="pq-learning" role="owner" logged={[]}/></main>
 </div></>);
 return screen;
};
const tiles = () => [...document.querySelectorAll<HTMLElement>('.waiting-list .kcard')];
const rows = () => [...document.querySelectorAll<HTMLElement>('.panel--wait .panel-row')];
const feed = () => [...document.querySelectorAll<HTMLElement>('.feed li')];
const statOf = (label: string) => [...document.querySelectorAll<HTMLElement>('.stats .stat')].find(article => article.textContent?.includes(label))!;
beforeEach(() => {
 company = `10000000-0000-0000-0000-${String(++companies).padStart(12, '0')}`;
 waiting = [here, there];
 everyFails = false;
 asked.length = 0;
 stub();
});
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); address.search = ''; Object.assign(document.documentElement, { lang: 'en', dir: 'ltr' }); });

test('the menu, Waiting on you, Home and Numbers list the Cards of every board, each naming its board', async () => {
 const screen = await show();
 await expect.poll(() => tiles().length).toBe(2);
 expect(tiles().map(tile => tile.textContent)).toEqual([expect.stringContaining('Plan the launch'), expect.stringContaining('The client asked which month')]);
 for (const name of ['Default', 'Nile Academy']) expect(tiles().some(tile => tile.textContent?.includes(name)), name).toBe(true);
 await expect.element(screen.getByRole('link', { name: i18n().t('thingsWaitingOnYouTwo') })).toHaveTextContent('2');
 await expect.poll(() => statOf(i18n().t('boardColWaiting')).querySelector('strong')?.textContent).toBe('2');
 await expect.poll(() => rows().length).toBe(2);
 expect(rows().map(row => row.textContent).join(' ')).toContain('Nile Academy');
 await expect.poll(() => document.querySelector('.panel--wait .panel__h .muted')?.textContent).toBe('2');
 await expect.poll(() => feed().length).toBe(2);
 expect(feed().map(line => [line.querySelector('a')?.getAttribute('href'), line.textContent])).toEqual(expect.arrayContaining([
  [expect.stringContaining('board=default'), expect.stringContaining('Default')],
  [expect.stringContaining('board=nile'), expect.stringContaining('Nile Academy')],
 ]));
 // Each opens on its own board: Waiting on you and Numbers name it in the address.
 expect(tiles().map(tile => tile.querySelector('a')?.getAttribute('href'))).toEqual(expect.arrayContaining([
  expect.stringContaining('board=default'), expect.stringContaining('board=nile')]));
});

test('whichever board this browser chose, both Cards are read and listed', async () => {
 localStorage.setItem(`gtmworks.kanban.${company}`, 'nile');
 const screen = await show();
 await expect.poll(() => tiles().length).toBe(2);
 await expect.element(screen.getByRole('link', { name: i18n().t('thingsWaitingOnYouTwo') })).toHaveTextContent('2');
 expect(asked.some(url => url.startsWith('/api/board?') && url.includes('board=nile')), 'the chosen board was read for Home').toBe(true);
 expect(tiles().map(tile => tile.textContent).join(' ')).toContain('Nile Academy');
});

test('one Card answered leaves the other counted and listed, never "Nothing waiting on you"', async () => {
 const screen = await show();
 await expect.poll(() => tiles().length).toBe(2);
 waiting = [here];
 window.dispatchEvent(new Event('focus'));
 await expect.element(screen.getByRole('link', { name: i18n().t('thingsWaitingOnYouOne') })).toHaveTextContent('1');
 await expect.poll(() => tiles().length).toBe(1);
 expect(document.querySelector('.waiting-view')!.textContent).not.toContain(i18n().t('nothingWaitingOnYou'));
 await expect.poll(() => statOf(i18n().t('boardColWaiting')).querySelector('strong')?.textContent).toBe('1');
 await expect.poll(() => document.querySelector('.panel--wait .panel__h .muted')?.textContent).toBe('1');
});

// #3338 review: an import keeps a board's Task ids, so two boards may hold one id. Each week line opens its own board's
// Card, never the other's, and the list keys them apart.
test('two boards\' Cards with one id each open on their own board', async () => {
 const sand = (board: string, name: string, completedAt: number): BoardCard =>
  ({ id: 't_same0001', title: 'Weekly report', column: 'done', symbol: null, agent: { id: 'a1', name: 'Ads' }, comments: 0,
   createdAt: now - 3 * 86400, completedAt, warnings: null, board: { slug: board, name } });
 waiting = [sand('default', 'Default', now - 3600), sand('nile', 'Nile Academy', now - 7200)];
 const screen = await show();
 await expect.poll(() => feed().length).toBe(2);
 expect(feed().map(line => line.querySelector('a')?.getAttribute('href'))).toEqual(expect.arrayContaining([
  expect.stringContaining('board=default'), expect.stringContaining('board=nile')]));
 expect(feed().map(line => line.textContent).join(' ')).toContain('Nile Academy');
 expect(screen.container.querySelectorAll('.feed a[data-card="t_same0001"]').length).toBe(2);
});

// #3338 review (Claude round 3): an address that names a board picks that board's Card, even when another board holds
// the same id, so the window never previews another board's Card while its own read is on its way.
test('a Card opened by an address that names its board previews that board\'s Card, not another board\'s with one id', async () => {
 const sand = (board: string, name: string, title: string, agent: string): BoardCard =>
  ({ id: 't_same0001', title, column: 'blocked', symbol: { kind: 'question' }, agent: { id: 'a1', name: agent }, waits: { mine: true, person: null },
   comments: 0, createdAt: now - 900, stoppedAt: now - 600, board: { slug: board, name } });
 waiting = [sand('default', 'Default', 'The default board card', 'Ads'), sand('nile', 'Nile Academy', 'The Nile card', 'Seo')];
 address.search = 'card=t_same0001&board=nile';
 // The window's own read cannot answer here, so what it draws is the preview the page passed it.
 await render(<><div className="gw"><main className="content">
  <Waiting company={company} slug="pq-learning" writer me="p1" items={[]} people={{ slug: 'pq-learning' }}/>
 </main></div></>);
 await expect.poll(() => document.querySelector('dialog')?.textContent ?? '').toContain('The Nile card');
 expect(document.querySelector('dialog')!.textContent).not.toContain('The default board card');
});

// #5944: a link may name no board, and the window then opens on the board this browser chose until the read of every board
// says where the Task lives. That answer redraws the window only when it is another board's.
const openedBeforeEveryBoard = async (lives: BoardCard) => {
 address.search = `card=${lives.id}`;
 let land = () => {};
 const landed = new Promise<void>(done => { land = done; });
 const boards = window.fetch;
 vi.stubGlobal('fetch', async (url: string) => {
  if (url.startsWith('/api/board/every?')) await landed;
  if (!url.startsWith('/api/board/card?')) return boards(url);
  const board = new URL(url, 'http://x').searchParams.get('board');
  return answer({ card: { id: lives.id, title: `${lives.title} (${board})`, column: 'blocked', archived: false, symbol: null, agent: null, question: null, limit: null, line: null, madeBy: null,
   createdAt: now, completedAt: null, description: '', summary: null, result: null, fieldsRead: false, priority: 0, workspaceKind: null, workspacePath: null, skills: [], goalMode: false, goalMaxTurns: null,
   modelOverride: null, providerOverride: null, effort: null, blocks: 0, failures: 0, cause: null, latest: null, steps: [], waitsFor: [], waitedBy: [], childResults: [], diagnostics: [], comments: [],
   review: null, activity: [], runs: [], files: [] } satisfies CompanyCard, columns, manual: {} });
 });
 const screen = await render(<><div className="gw"><main className="content">
  <Waiting company={company} slug="pq-learning" writer me="p1" items={[]} people={{ slug: 'pq-learning' }}/>
 </main></div></>);
 return { screen, land };
};

test('a title field opened before every board is read stays open once they are', async () => {
 const { screen, land } = await openedBeforeEveryBoard(here);
 await screen.getByRole('button', { name: 'Plan the launch (default)' }).click();
 const field = screen.getByRole('textbox', { name: 'Task title' });
 await expect.element(field).toHaveFocus();
 const drawn = field.element();
 land();
 await expect.poll(() => tiles().length).toBe(2);
 expect(drawn.isConnected, 'the field is the one the person opened').toBe(true);
 await expect.element(field).toHaveFocus();
});

test('a Task that turns out to live on another board than the chosen one is drawn again from its own', async () => {
 const { screen, land } = await openedBeforeEveryBoard(there);
 await screen.getByRole('button', { name: 'The client asked which month (default)' }).click();
 await expect.element(screen.getByRole('textbox', { name: 'Task title' })).toBeVisible();
 land();
 await expect.element(screen.getByRole('button', { name: 'The client asked which month (nile)' })).toBeVisible();
 expect(document.querySelector('#cw-title-in'), 'no field of the other board\'s Task is left open').toBeNull();
});

// #5945: the read of every board leaves archived Tasks out. Once it has named the open Task's board, the window stays on
// it when the Task leaves the read, whether no board holds its id any more or another board's Task still does (an import).
test.each([
 ['no other board holds its id', [here]],
 ['another board holds a Task with its id', [here, { ...there, title: 'The default board one', board: here.board! }]],
])('a Task archived while open by a link that names no board keeps its window on its own board: %s', async (_, left) => {
 const { screen, land } = await openedBeforeEveryBoard(there);
 land();
 await screen.getByRole('button', { name: 'The client asked which month (nile)' }).click();
 const field = screen.getByRole('textbox', { name: 'Task title' });
 await expect.element(field).toHaveFocus();
 const drawn = field.element();
 waiting = left;
 window.dispatchEvent(new Event('focus'));
 await expect.poll(() => tiles().map(tile => tile.textContent).join(' ')).not.toContain('The client asked which month');
 expect(drawn.isConnected, 'the window is the one the person opened').toBe(true);
 await expect.element(field).toHaveFocus();
});

// #3338 review: a read that failed with nothing kept is not "nothing waits". The menu holds its place, Waiting on you says
// it could not refresh and claims no empty list, and Numbers says the same (CWE-524 is the sign-in case below).
test('a Company whose read never answered says it does not know, never that nothing waits', async () => {
 everyFails = true;
 const screen = await show();
 await expect.element(screen.getByRole('link', { name: i18n().t('approvals') })).toBeInTheDocument();
 await expect.poll(() => document.querySelector('.waiting-view')?.textContent ?? '').toContain(i18n().t('waitingRefreshFailed'));
 expect(document.querySelector('.waiting-view')!.textContent).not.toContain(i18n().t('nothingWaitingOnYou'));
 expect(document.querySelector('.panel--wait .panel__h .muted')?.textContent).toBe('');
 await expect.poll(() => document.querySelector('.panel--wait .wait-empty')?.textContent ?? '').toContain(i18n().t('numbersBoardUnread'));
});

// #3338 review (CWE-524): what one account's read kept is dropped when another person signs in on the tab, and the read is
// asked again. The server answers each person its own Cards.
test('what the last read kept is dropped when another person signs in', async () => {
 const screen = await show();
 await expect.poll(() => tiles().length).toBe(2);
 const before = asked.filter(url => url.startsWith('/api/board/every?')).length;
 // The next read cannot answer, so the pill stays without a count if the kept Cards are really gone.
 everyFails = true;
 forgetBoardReads();
 await expect.poll(() => asked.filter(url => url.startsWith('/api/board/every?')).length).toBeGreaterThan(before);
 await expect.element(screen.getByRole('link', { name: i18n().t('approvals') })).toBeInTheDocument();
 await expect.poll(() => tiles().length).toBe(0);
 expect(document.querySelector('.waiting-view')!.textContent).not.toContain(i18n().t('nothingWaitingOnYou'));
});
