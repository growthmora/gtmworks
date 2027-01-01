import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { useSyncExternalStore, type ComponentProps, type MouseEvent } from 'react';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { ChatTabs } from '@/app/chat-tabs';
import { newChatTab, pressTabKey } from '@/app/chat-tabs-store';
import { SidebarLive } from '@/app/sidebar-live';
import { ShellPlace } from '@/app/shell-place';
import { setPageBeingOpened } from '@/lib/page-opening';
import { planOpenEvent, setPlanBoardShown } from '@/lib/plan-board-open';
import type { SidebarChat } from '@/lib/sidebar-chats';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import { personAction } from '@/lib/person-use.mjs';

// #5035: every chat a person opens is a tab above the chat (app/chat-tabs.tsx). The address is the test's: a link or the router
// moves it, and what is drawn from it is drawn again, as Next's own does.
const at = vi.hoisted(() => {
 let href = '/c/acme/chat'; const heard = new Set<() => void>();
 return { get: () => href, go: (next: string) => { href = next; heard.forEach(one => one()); }, subscribe: (one: () => void) => { heard.add(one); return () => { heard.delete(one); }; } };
});
vi.mock('next/navigation', () => {
 const useHref = () => useSyncExternalStore(at.subscribe, at.get, at.get);
 return { usePathname: () => useHref().split('?')[0], useSearchParams: () => new URLSearchParams(useHref().split('?')[1]), useSelectedLayoutSegments: () => useHref().split('?')[0].split('/').slice(3),
  useRouter: () => ({ push: at.go, replace: at.go, refresh: vi.fn(), prefetch: vi.fn() }) };
});
vi.mock('@/lib/link', () => ({ default: ({ onClick, open, ...props }: ComponentProps<'a'> & { open?: () => Promise<string | null> }) => <a {...props} onClick={async (event: MouseEvent<HTMLAnchorElement>) => { onClick?.(event); event.preventDefault(); const to = open ? await open() : props.href!; if (to) at.go(to); }}/> }));

const agents = [{ id: 'a5035000-0000-4000-8000-000000000001', name: 'Lead', is_default: true }, { id: 'a5035000-0000-4000-8000-000000000002', name: 'Ads', is_default: false }];
const [lead, ads] = agents.map(agent => agent.id);
const id = (n: number) => `c5035000-0000-4000-8000-00000000000${n}`;
const chat = (n: number, more: Partial<SidebarChat> = {}): SidebarChat => ({ id: id(n), at: '2026-12-01T10:00:00Z', title: `Chat ${n}`, agent: ads, owner: 'p-1', status: 'completed', ...more } as SidebarChat);
const conversation = (n: number) => `/c/acme/conversations/${id(n)}`;

// What the server says when the side panel's poll asks: the list, and of each tab asked for.
let server: { chats: SidebarChat[], tabs: Record<string, SidebarChat | null>, asked: string[], shown?: Record<string, string>, team?: Record<string, string>, boards: Record<string, string | null> };
// The install's list of the person's tabs (#5795), as public.keep_open_tabs keeps it, whose answer `lose` lets be lost; `down`: no connection.
let install: { revision: string | null, tabs: string[], past: string[], writes: number, down: boolean, lose: boolean, used: boolean[] };
beforeEach(async () => {
 localStorage.clear(); await page.viewport(1440, 900); at.go('/c/acme/chat');
 server = { chats: [chat(1), chat(2), chat(3)], tabs: {}, asked: [], boards: {} };
 install = { revision: null, tabs: [], past: [], writes: 0, down: false, lose: false, used: [] };
 vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
  if (url === '/api/open-tabs') install.used.push(personAction({ method: 'POST', headers: new Headers(init!.headers) }));
  if (install.down) throw new TypeError('Failed to fetch');
  if (url === '/api/open-tabs') {
   const write = JSON.parse(String(init!.body)); if (write.was === install.revision) { if (install.revision) install.past.push(install.revision); install.revision = write.revision; install.tabs = write.tabs; install.writes++; }
   if (install.lose) { install.lose = false; throw new TypeError('Failed to fetch'); }
   return new Response(JSON.stringify({ revision: install.revision, tabs: install.tabs, past: install.past }));
  }
  server.asked.push(url); const { searchParams } = new URL(url, 'http://app'), tabs = searchParams.get('tabs')?.split(',') ?? [], boards = searchParams.get('boards')?.split(',') ?? [];
  const had = searchParams.get('open');
  return new Response(JSON.stringify({ ...(had !== null && (had || null) !== install.revision ? { open: { was: had || null, revision: install.revision, tabs: install.tabs, past: install.past } } : {}), agents: { [lead]: 'idle', [ads]: 'idle', ...server.shown }, chats: server.chats, team: server.team, ...(tabs.length ? { tabs: Object.fromEntries(tabs.map(tab => [tab, server.tabs[tab] ?? server.chats.find(one => one.id === tab) ?? null])) } : {}), ...(boards.length ? { boards: Object.fromEntries(boards.flatMap(board => board in server.boards ? [[board, server.boards[board]]] : [])) } : {}) }));
 }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); setPageBeingOpened(null); });

// Each test is a person of their own, as the browser keeps each person's tabs apart.
let people = 0;
const show = async ({ person = `p-${++people}`, writer = true, team = {}, box = false, plan = true, open = false }: { person?: string, writer?: boolean, team?: Record<string, string>, box?: boolean, plan?: boolean, open?: boolean } = {}) => {
 const drawn = (plan: boolean) => <div className="gw"><SidebarLive company="co-1" person={person} agents={[lead, ads]} states={{ [lead]: 'idle', [ads]: 'idle' }}><ShellPlace lead={lead} chatAgents={{}}>
  <ChatTabs slug="acme" company="co-1" person={person} agents={agents} lead={lead} chats={server.chats} team={team} writer={writer} plan={plan} hadTabs={open}/>{box && <textarea aria-label="Message"/>}
 </ShellPlace></SidebarLive></div>;
 const screen = await render(drawn(plan));
 return { ...screen, person, turn: (on: boolean) => screen.rerender(drawn(on)), tabs: () => [...screen.container.querySelectorAll('.chat-tab')].map(tab => `${tab.classList.contains('is-current') ? '*' : ''}${tab.querySelector('.chat-tab__t')!.textContent}`) };
};
const poll = async () => { await vi.advanceTimersByTimeAsync(5000); };
const openAll = async (tabs: () => string[]) => { for (const n of [1, 2, 3]) { at.go(conversation(n)); await expect.poll(tabs).toContain(`*Chat ${n}`); } };

test('each chat opened is a tab, once; the open one is marked, and its Agent\'s Team chat and a new chat are tabs beside it', async () => {
 const { tabs, getByRole } = await show();
 await expect.poll(tabs).toEqual(['*New chat']);
 at.go(conversation(1)); await expect.poll(tabs).toEqual(['New chat', '*Chat 1']);
 at.go(`/c/acme/team/${ads}`); await expect.poll(tabs).toEqual(['New chat', 'Chat 1', '*Ads · Team']);
 at.go(conversation(1)); await expect.poll(tabs).toEqual(['New chat', '*Chat 1', 'Ads · Team']);
 await expect.element(getByRole('link', { name: 'Chat 1' })).toHaveAttribute('aria-current', 'page');
 // "+" goes to the empty new chat already open, and a page with no tab of its own has the strip with none marked (#5171).
 await userEvent.click(getByRole('link', { name: 'New chat' }).last()); expect(at.get()).toBe('/c/acme/chat');
 await expect.poll(tabs).toEqual(['*New chat', 'Chat 1', 'Ads · Team']);
 at.go('/c/acme/agents'); await expect.poll(tabs).toEqual(['New chat', 'Chat 1', 'Ads · Team']); expect(document.querySelector('.chat-tabs [aria-current]')).toBeNull();
 at.go(conversation(1)); await expect.poll(tabs).toEqual(['New chat', '*Chat 1', 'Ads · Team']);
});

test('the keys work by their place on the keyboard, an Arabic one too, from the message box, which gets no letter of them', async () => {
 const { tabs, getByRole } = await show({ box: true }); await openAll(tabs);
 const box = getByRole('textbox', { name: 'Message' }); await userEvent.click(box);
 const press = (code: string, key: string, more: KeyboardEventInit = { altKey: true }) => !document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { code, key, bubbles: true, cancelable: true, ...more }));
 expect(press('BracketLeft', 'ج')).toBe(true); await expect.poll(tabs).toEqual(['New chat', 'Chat 1', '*Chat 2', 'Chat 3']);
 expect(press('BracketRight', 'د')).toBe(true); await expect.poll(tabs).toContain('*Chat 3'); expect(press('BracketRight', 'د')).toBe(true); await expect.poll(tabs).toContain('*New chat');
 expect(press('BracketLeft', '[')).toBe(true); await expect.poll(tabs).toContain('*Chat 3');
 expect(press('KeyW', 'ص')).toBe(true); await expect.poll(tabs).toEqual(['New chat', 'Chat 1', '*Chat 2']);
 expect(press('KeyT', 'لإ', { altKey: true, shiftKey: true })).toBe(true); await expect.poll(tabs).toEqual(['New chat', 'Chat 1', 'Chat 2', '*Chat 3']);
 expect(press('KeyT', 'ف')).toBe(true); await expect.poll(tabs).toContain('*New chat');
 // A plain letter, another chord and a key held down are the page's own.
 for (const more of [{}, { ctrlKey: true }, { altKey: true, ctrlKey: true }, { metaKey: true, ctrlKey: true }]) expect(press('KeyW', 'w', more)).toBe(false);
 expect(press('KeyW', 'w', { altKey: true, repeat: true })).toBe(true); await expect.poll(tabs).toHaveLength(4);
 await expect.element(box).toHaveValue('');
});

test('on a Mac the keys are ⌘ Ctrl with the same letters, and Alt keeps typing its own', async () => {
 vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel'); vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)');
 const { tabs } = await show(); await openAll(tabs);
 const press = (code: string, more: KeyboardEventInit) => !document.body.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true, ...more }));
 expect(press('KeyW', { altKey: true })).toBe(false);
 expect(press('KeyW', { metaKey: true })).toBe(false);
 expect(press('KeyW', { metaKey: true, ctrlKey: true })).toBe(true); await expect.poll(tabs).toEqual(['New chat', 'Chat 1', '*Chat 2']);
 expect(press('KeyT', { metaKey: true, ctrlKey: true, shiftKey: true })).toBe(true); await expect.poll(tabs).toContain('*Chat 3');
 vi.restoreAllMocks();
});

test('the menu closes the others, those to the right and all, and closing the last tab opens a new chat', async () => {
 const { tabs, getByRole, container } = await show(); await openAll(tabs);
 const menuOf = async (title: string, item: string) => { await userEvent.click([...container.querySelectorAll('.chat-tab')].find(tab => tab.textContent!.includes(title))!, { button: 'right' }); await userEvent.click(getByRole('menuitem', { name: item, exact: true })); };
 await menuOf('Chat 1', 'Close to the right'); await expect.poll(tabs).toEqual(['New chat', '*Chat 1']);
 await menuOf('New chat', 'Reopen closed tab'); await expect.poll(tabs).toEqual(['New chat', 'Chat 1', '*Chat 2']);
 await menuOf('Chat 1', 'Close others'); await expect.poll(tabs).toEqual(['*Chat 1']);
 await menuOf('Chat 1', 'Close'); await expect.poll(tabs).toEqual(['*New chat']); expect(at.get()).toBe('/c/acme/chat');
 at.go(conversation(2)); await expect.poll(tabs).toHaveLength(2);
 // The strip's own ⋯ is the open tab's.
 await userEvent.click(getByRole('button', { name: 'More for open tabs' })); await userEvent.click(getByRole('menuitem', { name: 'Close all' })); await expect.poll(tabs).toEqual(['*New chat']);
});

test('a right-click on the open tab opens the ⋯ menu\'s own items, for a Viewer too (ADR 0053)', async () => {
 for (const writer of [true, false]) {
  at.go(conversation(1)); const { tabs, getByRole, container, unmount } = await show({ writer }); await expect.poll(tabs).toEqual(['*Chat 1']);
  const items = async () => { await expect.element(getByRole('menu')).toBeVisible(); const all = [...container.querySelectorAll('[role="menuitem"]')].map(item => item.textContent); await userEvent.keyboard('{Escape}'); await expect.poll(() => container.querySelector('[role="menu"]')).toBeNull(); return all; };
  await userEvent.click(getByRole('button', { name: 'More for open tabs' })); const dots = await items();
  await userEvent.click(container.querySelector('.chat-tab')!, { button: 'right' }); expect(await items()).toEqual(dots); expect(dots).toHaveLength(8); expect(dots[0]).toMatch(/^Open beside/);
  await unmount();
 }
});

test('the closing key on a chat with no tab, an archived one, closes nothing and goes nowhere', async () => {
 server.tabs = { [id(9)]: null };
 const { tabs } = await show(); await openAll(tabs); at.go(conversation(9)); await expect.poll(tabs).toEqual(['New chat', 'Chat 1', 'Chat 2', 'Chat 3']);
 document.body.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', altKey: true, bubbles: true, cancelable: true }));
 await new Promise(resolve => requestAnimationFrame(resolve)); expect(at.get()).toBe(conversation(9)); expect(tabs()).toHaveLength(4);
});

test('Alt and an arrow move a tab, the focus stays on it, and a screen reader is told its new place', async () => {
 const { tabs, getByRole, container } = await show(); await openAll(tabs);
 container.querySelectorAll<HTMLElement>('.chat-tab > a')[1].focus();
 await userEvent.keyboard('{Alt>}{ArrowRight}{/Alt}'); await expect.poll(tabs).toEqual(['New chat', 'Chat 2', 'Chat 1', '*Chat 3']);
 await expect.element(getByRole('status')).toHaveTextContent('Chat 1 is now tab 3 of 4');
 expect(document.activeElement!.textContent).toContain('Chat 1');
 await userEvent.keyboard('{Alt>}{ArrowLeft}{ArrowLeft}{ArrowLeft}{/Alt}'); await expect.poll(tabs).toEqual(['Chat 1', 'New chat', 'Chat 2', '*Chat 3']);
 await expect.element(getByRole('status')).toHaveTextContent('Chat 1 is now tab 1 of 4');
});

test('a tab wears the list\'s marks: working, waiting and finished, and opening it clears the unread one', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const { tabs, container } = await show({ person: 'p-1', team: { [ads]: '2026-12-01T10:00:00Z' } });
 const marks = () => [...container.querySelectorAll('.chat-tab')].map(tab => tab.querySelector('.sr-only')?.textContent ?? '');
 await expect.poll(tabs).toEqual(['*New chat']); at.go(`/c/acme/team/${ads}`); await expect.poll(tabs).toHaveLength(2); await openAll(tabs); at.go('/c/acme/chat'); await expect.poll(tabs).toContain('*New chat');
 server.chats = [chat(1, { status: 'running' }), chat(2, { asks: true }), chat(3, { unread: true })];
 await poll(); await expect.poll(marks).toEqual(['', '', 'Working', 'Waiting on you', 'Finished']);
 // A Team chat read stays read until its Agent says something newer, whether or not the list has changed.
 server.team = { [ads]: '2026-12-01T10:05:00Z' }; await poll(); await expect.poll(marks).toEqual(['', 'Finished', 'Working', 'Waiting on you', 'Finished']);
 // Opened, it is read at once; left again before the next answer, it stays read.
 at.go(conversation(3)); await expect.poll(tabs).toContain('*Chat 3'); expect(marks().at(-1)).toBe('');
 at.go(conversation(1)); await expect.poll(tabs).toContain('*Chat 1'); expect(marks()).toEqual(['', 'Finished', 'Working', 'Waiting on you', '']);
});

test('a tab whose answer never came says No reply, not Finished, until it is opened (#5385)', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const { tabs, container } = await show({ person: 'p-1' }); await openAll(tabs); at.go('/c/acme/chat'); await expect.poll(tabs).toContain('*New chat');
 const mark = () => { const all = [...container.querySelectorAll('.chat-tab')].find(tab => tab.textContent!.includes('Chat 2'))!.querySelector<HTMLElement>('.thread-end'); return all && [all.dataset.stands, all.title, all.querySelector('[data-icon]')?.getAttribute('data-icon')]; };
 server.chats = [chat(1), chat(2, { unread: true, unanswered: true }), chat(3)];
 await poll(); await expect.poll(mark).toEqual(['unanswered', 'No reply', 'alert']);
 at.go(conversation(2)); await expect.poll(tabs).toContain('*Chat 2'); expect(mark()).toBeNull();
});

test('a chat renamed is renamed on its tab, one outside the list has its title from the same poll, and one archived or gone loses its tab with no error', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const { tabs, getByRole } = await show(); await openAll(tabs);
 server.chats = [chat(1, { title: 'Launch week' })]; server.tabs = { [id(2)]: chat(2), [id(3)]: null };
 await poll(); await expect.poll(tabs).toEqual(['New chat', 'Launch week', 'Chat 2']);
 expect(new URL(server.asked.at(-1)!, 'http://app').searchParams.get('tabs')!.split(',').sort()).toEqual([id(1), id(2), id(3)]);
 expect(at.get(), 'the page itself is left to say so').toBe(conversation(3));
 // It is not reopened either, and brought back while it is on screen (an Undo) it has its tab again.
 await userEvent.click(getByRole('button', { name: 'More for open tabs' })); await expect.element(getByRole('menuitem', { name: 'Reopen closed tab' })).toBeDisabled(); await userEvent.keyboard('{Escape}');
 server.tabs = { [id(2)]: chat(2), [id(3)]: chat(3) };
 await poll(); await expect.poll(tabs).toEqual(['New chat', 'Launch week', 'Chat 2', '*Chat 3']);
});

test('the tabs are the person\'s own, and two windows change one list without wiping each other\'s', async () => {
 const first = await show(); await openAll(first.tabs);
 const key = `gtmworks.chat-tabs.${first.person}.co-1`; const kept = () => JSON.parse(localStorage[key]).tabs.map((tab: { key: string }) => tab.key);
 expect(localStorage[key], 'no title is kept').not.toContain('Chat');
 // Another window opens a chat and closes another; this one hears of it, then opens one of its own over what is kept now.
 const other = JSON.parse(localStorage[key]); other.tabs = [...other.tabs.filter((tab: { key: string }) => !tab.key.endsWith(id(1))), { key: `team/${ads}` }];
 localStorage[key] = JSON.stringify(other); window.dispatchEvent(new StorageEvent('storage', { key }));
 await expect.poll(first.tabs).toEqual(['New chat', 'Chat 2', '*Chat 3', 'Ads · Team']);
 const silent = JSON.parse(localStorage[key]); silent.tabs.push({ key: `chat/${ads}` }); localStorage[key] = JSON.stringify(silent);
 at.go(`/c/acme/team/${lead}`); await expect.poll(kept).toEqual(['chat', `conversations/${id(2)}`, `conversations/${id(3)}`, `team/${ads}`, `chat/${ads}`, `team/${lead}`]);
 // The one on screen, closed by the other window, stays here until the person leaves it.
 const without = JSON.parse(localStorage[key]); without.tabs = without.tabs.filter((tab: { key: string }) => tab.key !== `team/${lead}`); localStorage[key] = JSON.stringify(without); window.dispatchEvent(new StorageEvent('storage', { key }));
 await expect.poll(first.tabs).toContain('*Lead · Team');
 // Opened again by the other window, a change made here leaves it in the list.
 const back = JSON.parse(localStorage[key]); back.tabs.push({ key: `team/${lead}` }); localStorage[key] = JSON.stringify(back); window.dispatchEvent(new StorageEvent('storage', { key }));
 await userEvent.click(first.getByRole('button', { name: 'Close Chat 2' })); await expect.poll(kept).toEqual(['chat', `conversations/${id(3)}`, `team/${ads}`, `chat/${ads}`, `team/${lead}`]);
 localStorage[key] = JSON.stringify(without); window.dispatchEvent(new StorageEvent('storage', { key })); await expect.poll(first.tabs).toContain('*Lead · Team'); at.go('/c/acme/chat'); await expect.poll(first.tabs).not.toContain('Lead · Team');
 await first.unmount();
 // Back in Chats, what another window closed meanwhile is gone, and the chat on screen has its tab.
 localStorage[key] = JSON.stringify({ tabs: [{ key: `team/${ads}` }], closed: [] });
 const again = await show({ person: first.person }); await expect.poll(again.tabs).toEqual(['Ads · Team', '*New chat']); await again.unmount();
 const second = await show(); await expect.poll(second.tabs).toEqual(['*New chat']);
});

test('a chat restored in another window has its tab back there and here, though this window was last told it was archived', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const { tabs, person } = await show(); await openAll(tabs); at.go('/c/acme/chat');
 const key = `gtmworks.chat-tabs.${person}.co-1`, before = localStorage[key];
 server.chats = [chat(1), chat(2)]; server.tabs = { [id(3)]: null }; await poll(); await expect.poll(tabs).toEqual(['*New chat', 'Chat 1', 'Chat 2']);
 localStorage[key] = before; window.dispatchEvent(new StorageEvent('storage', { key })); await new Promise(resolve => requestAnimationFrame(resolve));
 expect(localStorage[key]).toBe(before);
 server.tabs = { [id(3)]: chat(3) }; await poll(); await expect.poll(tabs).toEqual(['*New chat', 'Chat 1', 'Chat 2', 'Chat 3']);
});

test('a browser that refuses to store keeps the tabs for this visit', async () => {
 const refuse = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
 try { const { tabs } = await show(); await openAll(tabs); expect(tabs()).toEqual(['New chat', 'Chat 1', 'Chat 2', '*Chat 3']); } finally { refuse.mockRestore(); }
});

test('reopening opens the chat it brings back, though another window has closed one more that is not heard of yet', async () => {
 const { tabs, person, getByRole } = await show(); await openAll(tabs); await userEvent.click(getByRole('button', { name: 'Close Chat 1' })); await expect.poll(tabs).toHaveLength(3);
 const key = `gtmworks.chat-tabs.${person}.co-1`, silent = JSON.parse(localStorage[key]); silent.tabs = silent.tabs.filter((tab: { key: string }) => !tab.key.endsWith(id(2))); silent.closed.push({ key: `conversations/${id(2)}`, at: 1 }); localStorage[key] = JSON.stringify(silent);
 await userEvent.click(getByRole('button', { name: 'More for open tabs' })); await userEvent.click(getByRole('menuitem', { name: 'Reopen closed tab' }));
 await expect.poll(tabs).toEqual(['New chat', '*Chat 2', 'Chat 3']);
});

test('a new chat\'s first message makes its tab the Conversation\'s, and a person who left it for another tab stays there', async () => {
 const { tabs } = await show(); await expect.poll(tabs).toEqual(['*New chat']);
 newChatTab()!.becomes(id(1), ads, false); await expect.poll(tabs).toEqual(['*Chat 1']);
 at.go(conversation(1)); await expect.poll(tabs).toEqual(['*Chat 1']);
 at.go('/c/acme/chat'); await expect.poll(tabs).toEqual(['Chat 1', '*New chat']);
 const sent = newChatTab()!; at.go(`/c/acme/team/${ads}`); await expect.poll(tabs).toHaveLength(3);
 sent.becomes(id(2), ads, true); await expect.poll(tabs).toEqual(['Chat 1', 'Chat 2', '*Ads · Team']);
});

test('a phone has no strip and keeps no tab, and a Viewer has no "+"', async () => {
 await page.viewport(390, 844);
 const { tabs, person } = await show(); at.go(conversation(1)); await new Promise(resolve => requestAnimationFrame(resolve));
 expect(tabs()).toEqual([]); expect(localStorage[`gtmworks.chat-tabs.${person}.co-1`]).toBeUndefined();
 await page.viewport(1440, 900);
 const viewer = await show({ writer: false }); await expect.poll(viewer.tabs).toEqual(['*Chat 1']);
 expect(viewer.container.querySelector('.chat-tabs > a')).toBeNull();
});

// #5171: a Plan board, a Kanban board and a whiteboard are tabs beside the chats, and the strip stays above every page.
const board = (n: number) => `b5171000-0000-4000-8000-00000000000${n}`;
const planBoard = `plan/b/${board(1)}`, map = `work/whiteboards/${board(2)}`, launch = 'work/kanban?board=launch';
const named = { [planBoard]: 'Spring plan', [launch]: 'Launch', 'work/kanban?board=ads': 'Ads tasks', [map]: '' };
// The Kanban page goes from board to board by its address alone, as Next hears of it.
const followed = () => vi.spyOn(history, 'pushState').mockImplementation((_state, _title, url) => at.go(String(url)));
const openBoards = async (tabs: () => string[]) => { for (const [key, name] of [[planBoard, 'Spring plan'], [launch, 'Launch'], [map, 'Untitled whiteboard']]) { at.go(`/c/acme/${key}`); await expect.poll(tabs).toContain(`*${name}`); } };

test('each kind of board opened is a tab beside the chats, once, with its kind\'s icon and its kind said; what is open on it is its own, and a page with no tab keeps the strip', async () => {
 server.boards = named; const { tabs, getByRole, container } = await show(); await expect.poll(tabs).toEqual(['*New chat']); await openBoards(tabs);
 expect(tabs()).toEqual(['New chat', 'Spring plan', 'Launch', '*Untitled whiteboard']);
 at.go(`/c/acme/work/kanban?card=t_1&board=launch`); await expect.poll(tabs).toEqual(['New chat', 'Spring plan', '*Launch', 'Untitled whiteboard']);
 await expect.element(getByRole('link', { name: 'Spring plan Plan board' })).toHaveAttribute('title', 'Spring plan'); await expect.element(getByRole('link', { name: 'Launch Kanban board' })).toBeVisible(); await expect.element(getByRole('link', { name: 'Untitled whiteboard Whiteboard' })).toBeVisible();
 expect([...container.querySelectorAll('.chat-tab')].map(tab => tab.querySelectorAll(':scope > a > .gw-icon').length)).toEqual([0, 1, 1, 1]);
 // The places and the lists of boards have none: from each of them a press goes back.
 for (const place of ['agents', 'approvals', 'numbers', 'settings', 'plan', 'work/whiteboards', 'work/kanban?list=1']) { at.go(`/c/acme/${place}`); await expect.poll(tabs).toEqual(['New chat', 'Spring plan', 'Launch', 'Untitled whiteboard']); }
 const pushed = followed(); await userEvent.click(getByRole('link', { name: 'Launch Kanban board' })); pushed.mockRestore(); await expect.poll(at.get).toBe(`/c/acme/${launch}`); await expect.poll(tabs).toContain('*Launch');
 await userEvent.click(getByRole('link', { name: 'New chat', exact: true }).first()); await expect.poll(tabs).toContain('*New chat');
});

test('a Plan card\'s page is its board\'s once the page inside says so, and the strip has its place until then', async () => {
 server.boards = named; at.go(`/c/acme/plan/c/${board(9)}`); const { tabs, container } = await show();
 expect(container.querySelector('.chat-tabs')).not.toBeNull(); expect(tabs()).toEqual([]);
 setPlanBoardShown(board(1)); await expect.poll(tabs).toEqual(['*Spring plan']);
 // Gone from board to board inside the frame, the router's address stays.
 server.boards = { ...named, [`plan/b/${board(3)}`]: 'Autumn plan' }; setPlanBoardShown(board(3)); await expect.poll(tabs).toEqual(['Spring plan', '*Autumn plan']);
 setPlanBoardShown(null); await expect.poll(tabs).toEqual(['Spring plan', 'Autumn plan']);
 setPlanBoardShown(undefined);
});

test('closing the last tab on a board goes to its kind\'s list, with no strip there, and reopening brings the board back', async () => {
 server.boards = named; const { tabs, container } = await show(); const press = (code: string, shiftKey = false) => document.body.dispatchEvent(new KeyboardEvent('keydown', { code, altKey: true, shiftKey, bubbles: true, cancelable: true }));
 await expect.poll(tabs).toEqual(['*New chat']); at.go('/c/acme/agents'); await userEvent.click(container.querySelector('.chat-tab__x')!); await expect.poll(() => container.querySelector('.chat-tabs')).toBeNull(); expect(at.get()).toBe('/c/acme/agents');
 const pushed = followed();
 for (const [key, name, list] of [[planBoard, 'Spring plan', 'plan'], [launch, 'Launch', 'work/kanban?list=1'], [map, 'Untitled whiteboard', 'work/whiteboards']]) {
  at.go(`/c/acme/${key}`); await expect.poll(tabs).toEqual([`*${name}`]); press('KeyW'); await expect.poll(at.get).toBe(`/c/acme/${list}`); await expect.poll(() => container.querySelector('.chat-tabs')).toBeNull();
  press('KeyT', true); await expect.poll(tabs).toEqual([`*${name}`]); expect(at.get()).toBe(`/c/acme/${key}`); press('KeyW'); await expect.poll(tabs).toEqual([]);
 }
 expect(pushed, 'the Kanban page goes there itself').toHaveBeenCalled(); pushed.mockRestore();
});

test('a board renamed is renamed on its tab, one closed or gone loses it and says its name no more, and a read that fails takes none away', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 server.boards = named; const { tabs, person, container } = await show(); await expect.poll(tabs).toEqual(['*New chat']); await openBoards(tabs); at.go('/c/acme/agents');
 server.boards = { [planBoard]: 'Summer plan', [map]: 'Launch map' }; await poll(); await expect.poll(tabs).toEqual(['New chat', 'Summer plan', 'Launch', 'Launch map']);
 server.boards = { [planBoard]: null }; await poll(); await expect.poll(tabs).toEqual(['New chat', 'Launch', 'Launch map']); expect(container.innerHTML).not.toContain('Summer plan');
 expect(localStorage[`gtmworks.chat-tabs.${person}.co-1`], 'addresses alone are kept').not.toMatch(/Launch|map|Summer/);
});

test('with the Plan board off its tabs are not drawn nor reopened, and they are back when it is on', async () => {
 server.boards = named; const { tabs, turn, getByRole } = await show(); await expect.poll(tabs).toEqual(['*New chat']); await openBoards(tabs);
 await turn(false); await expect.poll(tabs).toEqual(['New chat', 'Launch', '*Untitled whiteboard']);
 await userEvent.click(getByRole('button', { name: 'More for open tabs' })); await expect.element(getByRole('menuitem', { name: 'Reopen closed tab' })).toBeDisabled(); await userEvent.keyboard('{Escape}');
 await turn(true); await expect.poll(tabs).toEqual(['New chat', 'Spring plan', 'Launch', '*Untitled whiteboard']);
});

test('on a page with no tab the strip\'s place is there from the first frame where the server was told of tabs, and names on their way leave it as it is', async () => {
 server.boards = named; const first = await show(); await expect.poll(first.tabs).toEqual(['*New chat']); await openBoards(first.tabs); expect(document.cookie).not.toContain('gw-tabs'); await first.unmount();
 at.go('/c/acme/agents'); server.boards = {}; const again = await show({ person: first.person, open: true }); const height = () => again.container.querySelector('.chat-tabs')!.getBoundingClientRect().height;
 const before = height(); await expect.poll(again.tabs).toEqual(['New chat', 'Plan board', 'Kanban board', 'Whiteboard']); expect(height()).toBe(before);
 await again.unmount(); const none = await show({ open: false }); expect(none.container.querySelector('.chat-tabs')).toBeNull();
});

test('a key pressed in the Plan board\'s frame is the strip\'s, and a name being typed is left as a press leaves it', async () => {
 server.boards = named; const { tabs, getByRole } = await show({ box: true }); await expect.poll(tabs).toEqual(['*New chat']); await openBoards(tabs);
 const frame = document.body.appendChild(document.createElement('iframe')); const inside = frame.contentWindow!; inside.document.body.innerHTML = '<input value="Name">'; const input = inside.document.querySelector('input')!; let left = 0; input.addEventListener('blur', () => { left++; });
 try {
  inside.addEventListener('keydown', pressTabKey, true); let heard = 0; inside.document.addEventListener('keydown', () => { heard++; }); input.focus();
  const event = new (inside as Window & typeof globalThis).KeyboardEvent('keydown', { code: 'BracketLeft', key: 'ج', altKey: true, bubbles: true, cancelable: true, view: inside }); input.dispatchEvent(event);
  expect([event.defaultPrevented, heard, input.value]).toEqual([true, 0, 'Name']); await expect.poll(tabs).toContain('*Launch'); expect(left).toBe(1);
  await userEvent.click(getByRole('textbox', { name: 'Message' })); document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { code: 'BracketLeft', altKey: true, bubbles: true, cancelable: true })); await expect.poll(tabs).toContain('*Spring plan'); expect(document.activeElement).toBe(document.body);
 } finally { frame.remove(); }
});

test('a tab pressed while another page is on its way is the router\'s to open, though the page still on screen could go there itself', async () => {
 const other = `plan/b/${board(3)}`; server.boards = { ...named, [other]: 'Autumn plan' }; const { tabs } = await show(); await expect.poll(tabs).toEqual(['*New chat']);
 for (const [key, name] of [[other, 'Autumn plan'], [planBoard, 'Spring plan']]) { at.go(`/c/acme/${key}`); await expect.poll(tabs).toContain(`*${name}`); }
 // The Plan board's frame takes each address asked of it.
 const inside = vi.fn((event: Event) => event.preventDefault()); window.addEventListener(planOpenEvent, inside); const went = vi.spyOn(at, 'go'); const back = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { code: 'BracketLeft', altKey: true, bubbles: true, cancelable: true }));
 try {
  back(); expect([inside.mock.calls.length, went.mock.calls.length]).toEqual([1, 0]);
  setPageBeingOpened('/c/acme/work/kanban'); await new Promise(done => setTimeout(done, 50)); back(); await expect.poll(() => went.mock.calls).toEqual([[`/c/acme/${other}`]]); expect(inside).toHaveBeenCalledTimes(1);
 } finally { window.removeEventListener(planOpenEvent, inside); went.mockRestore(); }
});

test('a title that grows is no size told to the strip, whose list it widens; a narrower strip keeps the open tab in view (#5215)', async () => {
 const told: Element[] = []; const Real = window.ResizeObserver;
 vi.stubGlobal('ResizeObserver', class extends Real { constructor(heard: ResizeObserverCallback) { super((sizes, self) => { told.push(...sizes.map(one => one.target)); heard(sizes, self); }); } });
 const { tabs, container } = await show(); await openAll(tabs); const strip = container.querySelector<HTMLElement>('.chat-tabs')!; const list = strip.querySelector<HTMLElement>('.chat-tabs__list')!;
 const frames = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); await frames(); await frames(); const wide = list.clientWidth; told.length = 0;
 list.querySelector('.chat-tab__t')!.textContent += ' and more'; await frames(); expect(list.clientWidth).toBeGreaterThan(wide); expect(told.filter(one => strip.contains(one))).toEqual([]);
 strip.style.width = '200px'; const current = list.querySelector('.is-current')!;
 await expect.poll(() => current.getBoundingClientRect().right <= list.getBoundingClientRect().right + 1 && list.scrollLeft > 0).toBe(true);
});

test('a board left by a full load before the poll told of it has its tab once the next page is told, before the one opened after it (#5765)', async () => {
 const person = `p-${++people}`, [first, second] = ['plan/b/d5765000-0000-4000-8000-000000000001', 'work/whiteboards/d5765000-0000-4000-8000-000000000002'];
 // Each load of the app has its modules, and so its store, anew; what the browser keeps is all that passes between them.
 // @ts-expect-error -- the query is Vite's: the same module, made again
 const loaded = await import('@/app/chat-tabs-store?left') as typeof import('@/app/chat-tabs-store');
 loaded.chatTabs(person, 'co-1').show({ key: first });
 expect(localStorage[`gtmworks.chat-tabs.${person}.co-1`], 'no tab is kept before the server says the board is theirs').toBeUndefined();
 server.boards = { [first]: 'Summer', [second]: 'Map' }; at.go(`/c/acme/${second}`);
 const { tabs } = await show({ person });
 await expect.poll(tabs).toEqual(['Summer', '*Map']);
 expect(sessionStorage[`gtmworks.chat-tabs.${person}.co-1.waiting`], 'nothing waits once it is told').toBeUndefined();
});

// #5795: the install keeps the list, so the person's other device has it; here the other device writes to the install's list itself.
const elsewhere = (...tabs: string[]) => { if (install.revision) install.past.push(install.revision); install.revision = crypto.randomUUID(); install.tabs = tabs; };
const chatKey = (n: number) => `conversations/${id(n)}`;

test('what the browser holds becomes the install\'s list the first time, as addresses alone, and each change after it follows (#5795)', async () => {
 const { tabs, getByRole } = await show(); await openAll(tabs);
 await expect.poll(() => install.tabs).toEqual(['chat', chatKey(1), chatKey(2), chatKey(3)]);
 await userEvent.click(getByRole('button', { name: 'Close Chat 1' })); await expect.poll(() => install.tabs).toEqual(['chat', chatKey(2), chatKey(3)]);
 getByRole('link', { name: 'Chat 3' }).element().focus(); await userEvent.keyboard('{Alt>}{ArrowLeft}{/Alt}'); await expect.poll(() => install.tabs).toEqual(['chat', chatKey(3), chatKey(2)]);
});

test('the page\'s own writes of the list, sent again while they fail, are no person\'s use of the install; a tab the person closes is', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 install.down = true; at.go(conversation(1)); const { tabs, getByRole } = await show(); await expect.poll(tabs).toEqual(['*Chat 1']);
 for (let sent = 0; sent < 3; sent++) await poll();
 expect(install.used.length).toBeGreaterThan(2); expect(install.used).not.toContain(true);
 install.down = false; await poll(); await expect.poll(() => install.tabs).toEqual([chatKey(1)]);
 at.go(conversation(2)); await expect.poll(() => install.tabs).toEqual([chatKey(1), chatKey(2)]); expect(install.used).not.toContain(true);
 await userEvent.click(getByRole('button', { name: 'Close Chat 1' })); await expect.poll(() => install.tabs).toEqual([chatKey(2)]); expect(install.used.at(-1)).toBe(true);
});

test('a new device takes the install\'s tabs, and what another opens, moves and closes comes with the poll, but for the tab on screen, which stays until it is left (#5795)', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 elsewhere(chatKey(1), chatKey(2)); at.go('/c/acme/agents'); const { tabs } = await show(); await vi.advanceTimersByTimeAsync(0); await expect.poll(tabs).toEqual(['Chat 1', 'Chat 2']);
 at.go(conversation(2)); await expect.poll(tabs).toEqual(['Chat 1', '*Chat 2']);
 elsewhere(chatKey(3), chatKey(2), chatKey(1)); await poll(); await expect.poll(tabs).toEqual(['Chat 3', '*Chat 2', 'Chat 1']);
 elsewhere(chatKey(3)); await poll(); await expect.poll(tabs).toEqual(['Chat 3', '*Chat 2']); expect(at.get()).toBe(conversation(2));
 // A change made here meanwhile does not put it back.
 at.go(conversation(1)); await expect.poll(tabs).toEqual(['Chat 3', '*Chat 1']); await expect.poll(() => install.tabs).toEqual([chatKey(3), chatKey(1)]);
});

test('a device cut off keeps what it opens and closes, and both devices\' changes are joined when the connection is back (#5795)', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const { tabs, getByRole } = await show(); at.go(conversation(1)); await expect.poll(() => install.tabs).toEqual(['chat', chatKey(1)]);
 install.down = true; at.go(conversation(2)); await expect.poll(tabs).toEqual(['New chat', 'Chat 1', '*Chat 2']); await userEvent.click(getByRole('button', { name: 'Close New chat' }));
 elsewhere('chat', chatKey(1), chatKey(3)); await poll(); expect(tabs()).toEqual(['Chat 1', '*Chat 2']);
 install.down = false; await poll(); await poll(); await expect.poll(() => [...install.tabs].sort()).toEqual([1, 2, 3].map(chatKey)); await expect.poll(tabs).toHaveLength(3);
});

test('a write the install took, whose answer was lost, is known for this device\'s own: a tab closed since does not come back (#5795)', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const { tabs, getByRole } = await show(); at.go(conversation(1)); await expect.poll(() => install.tabs).toEqual(['chat', chatKey(1)]);
 install.lose = true; at.go(conversation(2)); await expect.poll(() => install.tabs).toEqual(['chat', chatKey(1), chatKey(2)]); install.down = true;
 at.go(conversation(1)); await userEvent.click(getByRole('button', { name: 'Close Chat 2' })); await expect.poll(tabs).toEqual(['New chat', '*Chat 1']);
 install.down = false; await poll(); await poll(); await expect.poll(() => install.tabs).toEqual(['chat', chatKey(1)]); expect(tabs()).toEqual(['New chat', '*Chat 1']);
 // Nothing left to send: nothing is written again.
 const writes = install.writes; await poll(); await poll(); expect(install.writes).toBe(writes);
});

test('a board of the install\'s list that this person may no longer open is not drawn (#5795)', async () => {
 server.boards = { [planBoard]: null, [launch]: 'Launch' }; elsewhere(planBoard, launch, `team/${id(9)}`); at.go('/c/acme/agents');
 const { tabs } = await show(); await expect.poll(tabs).toEqual(['Launch']); await expect.poll(() => install.tabs).toEqual([launch]);
});

test('a write whose answer was lost is known though another device wrote since: what that one closed goes, and what it opened again stays (#5795)', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const { tabs, getByRole } = await show(); at.go(conversation(1)); await expect.poll(() => install.tabs).toEqual(['chat', chatKey(1)]);
 // Opened here, taken, and closed on the other device before this one hears of either.
 install.lose = true; at.go(conversation(2)); await expect.poll(() => install.tabs).toHaveLength(3); at.go(conversation(1));
 elsewhere('chat', chatKey(1)); await poll(); await poll(); await expect.poll(tabs).toEqual(['New chat', '*Chat 1']); expect(install.tabs).toEqual(['chat', chatKey(1)]);
 // Closed here, taken, and opened again there.
 install.lose = true; await userEvent.click(getByRole('button', { name: 'Close New chat' })); await expect.poll(() => install.tabs).toEqual([chatKey(1)]);
 elsewhere(chatKey(1), 'chat'); await poll(); await poll(); await expect.poll(tabs).toEqual(['*Chat 1', 'New chat']); expect(install.tabs).toEqual([chatKey(1), 'chat']);
});

test('the tab of an Agent just shown to the person, opened on another device, is not closed by a page drawn before (#5795)', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const { tabs } = await show(); at.go(conversation(1)); await expect.poll(() => install.tabs).toEqual(['chat', chatKey(1)]);
 server.shown = { [id(9)]: 'idle' }; elsewhere('chat', chatKey(1), `team/${id(9)}`); await poll(); await expect.poll(tabs).toHaveLength(3); await poll();
 expect(install.tabs).toEqual(['chat', chatKey(1), `team/${id(9)}`]);
});
