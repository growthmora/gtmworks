import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import Board from '@/app/c/[slug]/[[...section]]/board';
import { rereadBoard, useBoard } from '@/app/board-read';
import { AgentWork, HomeFigures, HomeNotMember, RecentCards } from '@/app/c/[slug]/[[...section]]/home-board';
import { AgentBoardTasks } from '@/app/agent-board-tasks';
import { LooksProvider } from '@/lib/agent-looks-client';
import { i18n } from '@/lib/i18n.mjs';
import '@/app/globals.css';
import '@/app/tokens.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/agents-test/work/kanban', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: ({ prefetch: _prefetch, scroll: _scroll, ...props }: ComponentProps<'a'> & { prefetch?: unknown, scroll?: unknown }) => <a {...props}/> }));

// #3403: a person removed from the Company while its board is open. The board's next read answers 404 (app/api/board/route.ts:
// a person who is no Member finds no board), and the board says they are no longer a member of the Company, with a way
// home, and stops showing the board it last read; a read that fails for any other reason keeps the last read and says so.
class Socket extends EventTarget { readyState = 0; close() { this.readyState = 3; } }
let company = '';
let companies = 0;
let answer: { status: number, body: object } = { status: 200, body: {} };
const columns = [{ key: 'todo', label: 'Todo', icon: '◻', dragTarget: true }, { key: 'done', label: 'Done', icon: '✓', dragTarget: true }];
const cards = [{ id: 't_0accf1e6', title: 'Excel course ad', column: 'todo', symbol: null, agent: null, comments: 0, line: null }];
const good = { status: 200, body: { cards, main: null, lines: [], columns, manual: { todo: ['done'], done: ['todo'] } } };
beforeEach(() => {
 company = `10000000-0000-0000-0000-${String(3403000 + ++companies).padStart(12, '0')}`;
 answer = good;
 vi.stubGlobal('WebSocket', Socket);
 vi.stubGlobal('fetch', async (url: string) => {
  const read = url.startsWith(`/api/board?company=${company}`);
  return new Response(JSON.stringify(read ? answer.body : {}), { status: read ? answer.status : 404, headers: { 'Content-Type': 'application/json' } });
 });
});
afterEach(() => { vi.unstubAllGlobals(); });
const showBoard = () => render(<><LooksProvider looks={{ agents: {}, removed: {} }}>
 <main className="content"><Board company={company} name="Agents Test" slug="agents-test" writer me="p-1"/></main></LooksProvider></>);

test('a read answering 404 after a good one says the person is no longer a member and shows no Task', async () => {
 const { t } = i18n();
 await showBoard();
 await expect.element(page.getByText('Excel course ad')).toBeVisible();
 answer = { status: 404, body: { error: 'boardNotFound' } };
 rereadBoard(company);
 await expect.element(page.getByRole('alert')).toHaveTextContent(`${t('boardNotMember', 'Agents Test')} ${t('boardNotMemberHome')}`);
 const home = page.getByRole('link', { name: t('boardNotMemberHome') });
 await expect.element(home).toHaveAttribute('href', '/');
 expect(document.querySelector('[data-card]'), 'the board it last read is gone').toBeNull();
 expect(document.body.textContent).not.toContain('Excel course ad');
 expect(document.body.textContent).not.toContain(t('boardRefreshFailed'));
 // A read that then fails (the Engine down, the network gone) knows nothing new: the line stays.
 answer = { status: 503, body: { error: 'boardUnreachable' } };
 rereadBoard(company);
 await new Promise(done => setTimeout(done, 300));
 await expect.element(page.getByRole('alert')).toHaveTextContent(`${t('boardNotMember', 'Agents Test')} ${t('boardNotMemberHome')}`);
});

test('a read that fails for another reason keeps the last read and says it could not refresh', async () => {
 const { t } = i18n();
 await showBoard();
 await expect.element(page.getByText('Excel course ad')).toBeVisible();
 answer = { status: 503, body: { error: 'boardUnreachable' } };
 rereadBoard(company);
 await expect.element(page.getByText(t('boardRefreshFailed'))).toBeVisible();
 await expect.element(page.getByText('Excel course ad')).toBeVisible();
});

// Code-review of #3403: a write's answer that lands after the read found the person no Member draws nothing, and a person
// added back sees the board again on the next read, with no reload.
function Writer({ onAccept }: { onAccept: (accept: ReturnType<typeof useBoard>['accept']) => void }) {
 const read = useBoard(company); onAccept(read.accept);
 return <p data-testid="state">{read.state}:{read.board?.cards.length ?? '-'}</p>;
}
test('a write answer landing after the removal does not draw the board again; a good read does', async () => {
 let accept: ReturnType<typeof useBoard>['accept'] = () => {};
 const screen = await render(<Writer onAccept={given => { accept = given; }}/>);
 await expect.element(screen.getByTestId('state')).toHaveTextContent('read:1');
 answer = { status: 404, body: { error: 'boardNotFound' } };
 rereadBoard(company);
 await expect.element(screen.getByTestId('state')).toHaveTextContent('gone:-');
 accept({ cards: cards as never, main: null });
 await new Promise(done => setTimeout(done, 100));
 await expect.element(screen.getByTestId('state')).toHaveTextContent('gone:-');
 answer = good;
 rereadBoard(company);
 await expect.element(screen.getByTestId('state')).toHaveTextContent('read:1');
});

// #3423: the removal is kept past the reader's teardown. The read answers 404, the last part showing the board goes, and a
// write's answer then lands: a part drawn again draws no Task until a read answers 200.
test('a write answer landing after the last part showing a removed board has gone draws no Task when a part comes back', async () => {
 let accept: ReturnType<typeof useBoard>['accept'] = () => {};
 const first = await render(<Writer onAccept={given => { accept = given; }}/>);
 await expect.element(first.getByTestId('state')).toHaveTextContent('read:1');
 answer = { status: 404, body: { error: 'boardNotFound' } };
 rereadBoard(company);
 await expect.element(first.getByTestId('state')).toHaveTextContent('gone:-');
 await first.unmount();
 accept({ cards: cards as never, main: null });
 // The read the part makes when it comes back is held until the test lets it answer.
 let answerRead: () => void = () => {};
 const held = new Promise<void>(done => { answerRead = done; });
 vi.stubGlobal('fetch', async (url: string) => {
  if (url.startsWith(`/api/board?company=${company}`)) await held;
  return new Response(JSON.stringify(good.body), { status: 200, headers: { 'Content-Type': 'application/json' } });
 });
 const again = await render(<Writer onAccept={given => { accept = given; }}/>);
 await new Promise(done => setTimeout(done, 100));
 expect(again.getByTestId('state').element().textContent, 'no Task before a read says the person may see it').toMatch(/:-$/);
 answerRead();
 await expect.element(again.getByTestId('state')).toHaveTextContent('read:1');
});

// #3423: New task open when the read finds the person removed stays as it was left, its title and its create's request key,
// for a read that then finds them a Member again.
test('a removed Member\'s open New task keeps its title and its request key when a read draws the board again', async () => {
 const { t } = i18n();
 const sent: string[] = [];
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  if (url.startsWith('/api/board/cards?') && init?.method === 'POST') { sent.push(JSON.parse(String(init.body)).key); throw new TypeError('the answer was lost'); }
  const read = url.startsWith(`/api/board?company=${company}`);
  return new Response(JSON.stringify(read ? answer.body : {}), { status: read ? answer.status : 404, headers: { 'Content-Type': 'application/json' } });
 });
 await showBoard();
 await expect.element(page.getByText('Excel course ad')).toBeVisible();
 await page.getByRole('button', { name: t('newCard') }).first().click();
 const title = page.getByLabelText(t('title'), { exact: true });
 await title.fill('Spring sale post');
 await page.getByRole('button', { name: t('ncAdd') }).click();
 await expect.poll(() => sent.length).toBe(1);
 answer = { status: 404, body: { error: 'boardNotFound' } };
 rereadBoard(company);
 await expect.poll(() => document.querySelector('[role="alert"]')?.textContent).toContain(t('boardNotMember', 'Agents Test'));
 answer = good;
 rereadBoard(company);
 await expect.element(page.getByRole('article', { name: /^Excel course ad/, includeHidden: true })).toBeInTheDocument();
 await expect.element(title).toHaveValue('Spring sale post');
 await page.getByRole('button', { name: t('ncAdd') }).click();
 await expect.poll(() => sent.length).toBe(2);
 expect(sent[1], 'the retry carries the create\'s own key').toBe(sent[0]);
});

// #3423: Home and an Agent's Tasks read the same board, and say what the board says when the person is removed: one line
// with the way home, and no figure.
test('Home says the person is no longer a member and its figures show no number', async () => {
 const { t } = i18n();
 const waiting = [{ ...cards[0], id: 't_question', title: 'Which month?', waits: { mine: true, person: null } }];
 vi.stubGlobal('fetch', async (url: string) => {
  const body = url.startsWith('/api/board/every?') ? { cards: waiting, boards: [{ slug: 'default', name: 'Default' }] } : url.startsWith(`/api/board?company=${company}`) ? answer.body : {};
  const status = url.startsWith(`/api/board?company=${company}`) ? answer.status : url.startsWith('/api/board/every?') ? 200 : 404;
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
 });
 await render(<><main className="content"><div className="home-dashboard">
  <HomeNotMember company={company} name="Agents Test"/>
  <article className="panel role-agent"><AgentWork company={company} slug="agents-test" agent="a-1"/></article>
  <section className="stats"><HomeFigures company={company} slug="agents-test" rows={0}/></section>
  <RecentCards company={company} slug="agents-test"/>
 </div></main></>);
 await expect.element(page.getByText('Excel course ad')).toBeVisible();
 const figure = (label: string) => [...document.querySelectorAll<HTMLElement>('.stats .stat')].find(stat => stat.textContent?.includes(label))!.querySelector('strong')?.textContent;
 await expect.poll(() => figure(t('boardColWaiting'))).toBe(new Intl.NumberFormat(i18n().locale).format(1));
 answer = { status: 404, body: { error: 'boardNotFound' } };
 rereadBoard(company);
 await expect.element(page.getByRole('alert')).toHaveTextContent(`${t('boardNotMember', 'Agents Test')} ${t('boardNotMemberHome')}`);
 await expect.element(page.getByRole('link', { name: t('boardNotMemberHome') })).toHaveAttribute('href', '/');
 expect(document.body.textContent).not.toContain('Excel course ad');
 expect(document.querySelector('.role-agent')!.textContent, 'an Agent\'s card claims nothing of the board').toBe('');
 for (const label of [t('boardColWaiting'), t('stoppedCards')]) expect(figure(label), label).toBe(t('unavailable'));
});

test('an Agent\'s Tasks say the person is no longer a member and list no Task', async () => {
 const { t } = i18n();
 const mine = [{ ...cards[0], agent: { id: 'a-1', name: 'Writer' } }];
 answer = { status: 200, body: { ...good.body, cards: mine } };
 await render(<><AgentBoardTasks company={company} companyName="Agents Test" slug="agents-test" agent="a-1"/></>);
 await expect.element(page.getByText('Excel course ad')).toBeVisible();
 answer = { status: 404, body: { error: 'boardNotFound' } };
 rereadBoard(company);
 await expect.element(page.getByRole('alert')).toHaveTextContent(`${t('boardNotMember', 'Agents Test')} ${t('boardNotMemberHome')}`);
 await expect.element(page.getByRole('link', { name: t('boardNotMemberHome') })).toHaveAttribute('href', '/');
 expect(document.body.textContent).not.toContain('Excel course ad');
});

// CodeRabbit on #3438: New task kept under the removal line sends nothing and shows none of the Agents it read before, and
// once a read finds the person a Member again it sends with the line and the Agent they chose.
test('a removed Member\'s New task sends nothing and names no Agent until a read draws the board, then sends the line chosen', async () => {
 const { t } = i18n();
 const sent: { line?: string, assignee?: string, key: string }[] = [];
 const lined = { status: 200, body: { ...good.body, lines: [{ slug: 'sales', name: 'Sales' }] } };
 answer = lined;
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  if (url.startsWith('/api/board/cards?') && init?.method === 'POST') { sent.push(JSON.parse(String(init.body))); throw new TypeError('the answer was lost'); }
  if (url.startsWith('/api/board/cards?')) return new Response(JSON.stringify({ agents: [{ id: 'a-1', name: 'Writer Agent' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  const read = url.startsWith(`/api/board?company=${company}`);
  return new Response(JSON.stringify(read ? answer.body : {}), { status: read ? answer.status : 404, headers: { 'Content-Type': 'application/json' } });
 });
 await showBoard();
 await expect.element(page.getByText('Excel course ad')).toBeVisible();
 await page.getByRole('button', { name: t('newCard') }).first().click();
 await page.getByLabelText(t('title'), { exact: true }).fill('Spring sale post');
 await page.getByRole('button', { name: t('ncAgentIs', t('ncNoOneYet')) }).click();
 await page.getByRole('menuitemradio', { name: 'Writer Agent' }).click();
 await page.getByRole('button', { name: t('ncLineIs', t('wholeCompany')) }).click();
 await page.getByRole('menuitemradio', { name: 'Sales' }).click();
 answer = { status: 404, body: { error: 'boardNotFound' } };
 rereadBoard(company);
 const dialog = page.getByRole('dialog');
 await expect.element(dialog.getByRole('alert')).toHaveTextContent(`${t('boardNotMember', 'Agents Test')} ${t('boardNotMemberHome')}`);
 await expect.element(dialog.getByRole('button', { name: t('ncAdd') })).toBeDisabled();
 expect(document.querySelector('dialog')!.textContent, 'no Agent read before the removal is shown').not.toContain('Writer Agent');
 // Enter in the title is the form's other way to send (CodeRabbit on #3448): pressed there, it sends nothing either.
 const title = page.getByLabelText(t('title'), { exact: true });
 (title.element() as HTMLInputElement).focus();
 await expect.element(title).toHaveFocus();
 await userEvent.keyboard('{Enter}');
 await new Promise(done => setTimeout(done, 100));
 expect(sent, 'nothing is sent while the person is no Member').toEqual([]);
 answer = lined;
 rereadBoard(company);
 await expect.element(dialog.getByRole('button', { name: t('ncAdd') })).toBeEnabled();
 await expect.element(dialog.getByRole('button', { name: t('ncAgentIs', 'Writer Agent') })).toBeVisible();
 await dialog.getByRole('button', { name: t('ncAdd') }).click();
 await expect.poll(() => sent.length).toBe(1);
 expect(sent[0]).toMatchObject({ line: 'sales', assignee: 'agent:a-1' });
});

// #4468: an open board follows a changed Role in place (#4402), so what a Viewer is not offered goes with the Role.
test('a New task left open goes when its person is lowered to Viewer, and the board stays', async () => {
 const { t } = i18n();
 const as = (writer: boolean) => <LooksProvider looks={{ agents: {}, removed: {} }}><main className="content"><Board company={company} name="Agents Test" slug="agents-test" writer={writer} me="p-1"/></main></LooksProvider>;
 const screen = await render(as(true));
 await expect.element(page.getByText('Excel course ad')).toBeVisible();
 await page.getByRole('button', { name: t('newCard') }).first().click();
 await expect.element(page.getByRole('dialog')).toBeVisible();
 await screen.rerender(as(false));
 await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
 await expect.element(page.getByText('Excel course ad')).toBeVisible();
});
