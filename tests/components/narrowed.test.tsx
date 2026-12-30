import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import Board, { type BoardCard } from '@/app/c/[slug]/[[...section]]/board';
import Library from '@/app/c/[slug]/[[...section]]/library';
import AllConversations from '@/app/c/[slug]/conversations/all-conversations';
import { chooseBoard } from '@/app/board-read';
import { PartsReader } from '@/app/settings-part-read';
import { LooksProvider } from '@/lib/agent-looks-client';
import { Frame, PageFrame } from '@/app/frame';
import type { ConversationAsked, ConversationPage, ListedChat } from '@/lib/all-conversations';
import type { LibraryFile } from '@/lib/library-files.mjs';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/nile/work/kanban', useSearchParams: () => new URLSearchParams(), useParams: () => ({ slug: 'nile' }) }));
vi.mock('@/app/conversation-archive-actions', () => ({ archiveConversations: vi.fn(), deleteConversation: vi.fn(), markConversations: vi.fn() }));
vi.mock('@/lib/link', () => ({ default: ({ prefetch: _prefetch, scroll: _scroll, ...props }: ComponentProps<'a'> & { prefetch?: unknown, scroll?: unknown }) => <a {...props}/> }));

// #5420: a list a person narrowed by words or a filter is there again as it was when they come back to it. A board is, however it is come
// to; the list of a page is by Back and a reload, where the page's entry in the browser's history is the same one, and is whole at a new one.
class Socket extends EventTarget { readyState = 0; close() { this.readyState = 3; } }
const columns = ['triage', 'ready', 'done'].map(key => ({ key, label: key, icon: '', dragTarget: true }));
const agent = { id: 'a-1', name: 'Mona' };
const task = (id: string, title: string, mine = false): BoardCard => ({ id, title, column: 'ready', symbol: null, agent: mine ? agent : null, comments: 0, line: null });
const cards = [task('t_1', 'Brew guide'), task('t_2', 'Brew caption', true), task('t_3', 'Price list', true)];
const file = (key: string, name: string): LibraryFile => ({ key, name, kind: 'report', image: false, at: '2026-12-10T12:00:00.000Z', agent: { id: 'a-1', name: 'Mona' }, origin: { type: 'conversation', id: 'c-1', name: 'Reports' }, waiting: false, archived: false });
const chat = (id: string, title: string) => ({ id, title, line: '', at: '2026-12-20T09:00:00Z', created: '2026-12-20T08:00:00Z', archived: false, status: 'idle', tokens: null, face: { id: 'a-1', name: 'Mona' } }) as unknown as ListedChat;
const listed = (items: ListedChat[]) => ({ items, next: null, counts: { current: items.length, archived: 0 }, settling: false, choices: { agents: [], owners: [] }, agents: [], statuses: {} }) as unknown as ConversationPage;
const chats = [chat('c-june', 'Ads for June'), chat('c-tea', 'Tea prices')];

let company = '', made = 0;
beforeEach(async () => {
 made += 1; company = `10000000-0000-0000-0000-0000000054${String(made).padStart(2, '0')}`;
 await page.viewport(1280, 800); vi.stubGlobal('WebSocket', Socket);
 vi.stubGlobal('fetch', async (url: string) => {
  const body = url.startsWith('/api/board?company=') ? { cards, main: null, lines: [], columns, manual: {} } : url.endsWith('/files/library') ? { files: [file('f1', 'brew.md'), file('f2', 'prices.md')], agents: [agent] } : null;
  return new Response(JSON.stringify(body ?? {}), { status: body ? 200 : 404, headers: { 'Content-Type': 'application/json' } });
 });
 newEntry();
});
afterEach(() => { vi.unstubAllGlobals(); sessionStorage.clear(); localStorage.clear(); });

/** The page is come to by a link: an entry of its own in the browser's history, with nothing of this list on it. */
const newEntry = () => history.replaceState(null, '');
/** The page is loaded again: its entry in the history is as it was, and this list's own memory of it is gone. */
const reloaded = () => history.replaceState({ gwList: (history.state as { gwList?: string } | null)?.gwList }, '');

const openBoard = async (reader = 'p-1') => {
 const screen = await render(<><PartsReader person={reader}/><LooksProvider looks={{ agents: {}, removed: {} }}><Frame sidebar={null}>
  <PageFrame title="Kanban board" actions={<div id="work-head-tools" className="work-head-tools"/>}><main className="content"><Board company={company} name="Nile" slug="nile" writer/></main></PageFrame></Frame></LooksProvider></>);
 await expect.poll(() => document.querySelector('#board-cols')).not.toBeNull(); return screen;
};
const tasks = () => [...document.querySelectorAll<HTMLElement>('#board-cols .kcard')].map(one => one.dataset.cardId);
const words = () => document.querySelector<HTMLInputElement>('#bf-q')?.value ?? null;

test('the Kanban board opens as it was narrowed, and says by what: its words, its Agent, each board its own', async () => {
 let screen = await openBoard(); await expect.poll(tasks).toEqual(['t_1', 't_2', 't_3']);
 await userEvent.click(screen.getByRole('button', { name: 'Search tasks' })); await userEvent.fill(document.querySelector('#bf-q')!, 'brew'); await expect.poll(tasks).toEqual(['t_1', 't_2']);
 await userEvent.click(document.querySelector('#bf-who')!); await userEvent.click(screen.getByRole('menuitemradio', { name: 'Mona' })); await expect.poll(tasks).toEqual(['t_2']);
 await screen.unmount(); newEntry();
 screen = await openBoard(); await expect.poll(tasks).toEqual(['t_2']); expect(words()).toBe('brew'); await expect.element(document.querySelector('#bf-who') as HTMLElement).toHaveAccessibleName('Assignee: Mona');
 chooseBoard(company, 'second'); await expect.poll(tasks).toEqual(['t_1', 't_2', 't_3']); expect(words()).toBeNull();
 chooseBoard(company, 'default'); await expect.poll(tasks).toEqual(['t_2']); expect(words()).toBe('brew');
 await userEvent.click(screen.getByRole('button', { name: 'Clear filters' })); await expect.poll(tasks).toEqual(['t_1', 't_2', 't_3']);
 await screen.unmount(); screen = await openBoard(); await expect.poll(tasks).toEqual(['t_1', 't_2', 't_3']); expect(words()).toBeNull(); await screen.unmount();
});

test('what one person narrowed the board by is not there for the next one who signs in, nor in a browser that keeps nothing', async () => {
 let screen = await openBoard(); await userEvent.click(screen.getByRole('button', { name: 'Search tasks' })); await userEvent.fill(document.querySelector('#bf-q')!, 'price'); await expect.poll(tasks).toEqual(['t_3']);
 await screen.unmount(); screen = await openBoard('p-2'); await expect.poll(tasks).toEqual(['t_1', 't_2', 't_3']); await screen.unmount();
 const refused = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('refused'); });
 screen = await openBoard('p-3'); await userEvent.click(screen.getByRole('button', { name: 'Search tasks' })); await userEvent.fill(document.querySelector('#bf-q')!, 'price'); await expect.poll(tasks).toEqual(['t_3']);
 refused.mockRestore(); await screen.unmount();
});

const files = () => [...document.querySelectorAll<HTMLElement>('[data-file]')].map(one => one.dataset.file);
test('the Library is as it was narrowed at the same place in the history, a file opened from it or not, and whole at a new one', async () => {
 const open = () => render(<><PartsReader person="p-1"/><Library slug="nile"/></>);
 let screen = await open(); await expect.poll(() => files().length).toBe(2); const both = files();
 await userEvent.fill(screen.getByRole('searchbox', { name: 'Search files' }), 'brew'); await expect.poll(files).toEqual([both[0]]);
 await screen.unmount(); screen = await open(); await expect.element(screen.getByRole('searchbox', { name: 'Search files' })).toHaveValue('brew'); await expect.poll(files).toEqual([both[0]]);
 const kept = history.state as { gwList?: string }; expect(kept.gwList).toBeTruthy();
 await userEvent.click(document.querySelector(`[data-file="${CSS.escape(both[0]!)}"] .lib-open`)!); await expect.poll(() => new URLSearchParams(location.search).get('file')).toBe(both[0]); expect(history.state).toMatchObject({ gwList: kept.gwList });
 history.back(); await expect.poll(() => new URLSearchParams(location.search).has('file')).toBe(false);
 await screen.unmount(); newEntry(); screen = await open(); await expect.poll(files).toEqual(both); await expect.element(screen.getByRole('searchbox', { name: 'Search files' })).toHaveValue(''); await screen.unmount();
});

test('All conversations is read again as it was narrowed after a reload, and is whole at a new place in the history', async () => {
 const read = vi.fn(async (_company: string, _show: string, asked: ConversationAsked) => listed(chats.filter(one => one.title.toLowerCase().includes((asked.q ?? '').toLowerCase()))));
 const open = () => render(<div className="gw"><AllConversations slug="nile" company={company} person="p-1" tab="current" first={listed(chats)} conversationListPage={read}/></div>);
 const rows = () => [...document.querySelectorAll('a[href*="/conversations/c-"]')].map(one => new URL((one as HTMLAnchorElement).href).pathname.split('/').at(-1));
 let screen = await open(); await expect.poll(rows).toEqual(['c-june', 'c-tea']);
 await userEvent.fill(document.querySelector('input[type="search"]')!, 'tea'); await expect.poll(rows).toEqual(['c-tea']);
 await screen.unmount(); reloaded(); screen = await open(); await expect.poll(rows).toEqual(['c-tea']); expect(document.querySelector<HTMLInputElement>('input[type="search"]')!.value).toBe('tea');
 await screen.unmount(); newEntry(); screen = await open(); await expect.poll(rows).toEqual(['c-june', 'c-tea']); await screen.unmount();
});
