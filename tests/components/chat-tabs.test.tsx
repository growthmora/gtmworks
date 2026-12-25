import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { useSyncExternalStore, type ComponentProps, type MouseEvent } from 'react';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { ChatTabs } from '@/app/chat-tabs';
import { newChatTab } from '@/app/chat-tabs-store';
import { SidebarLive } from '@/app/sidebar-live';
import { ShellPlace } from '@/app/shell-place';
import { setPageBeingOpened } from '@/lib/page-opening';
import type { SidebarChat } from '@/lib/sidebar-chats';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';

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
vi.mock('@/lib/link', () => ({ default: ({ onClick, ...props }: ComponentProps<'a'>) => <a {...props} onClick={(event: MouseEvent<HTMLAnchorElement>) => { onClick?.(event); event.preventDefault(); at.go(props.href!); }}/> }));

const agents = [{ id: 'a5035000-0000-4000-8000-000000000001', name: 'Lead', is_default: true }, { id: 'a5035000-0000-4000-8000-000000000002', name: 'Ads', is_default: false }];
const [lead, ads] = agents.map(agent => agent.id);
const id = (n: number) => `c5035000-0000-4000-8000-00000000000${n}`;
const chat = (n: number, more: Partial<SidebarChat> = {}): SidebarChat => ({ id: id(n), at: '2026-12-01T10:00:00Z', title: `Chat ${n}`, agent: ads, owner: 'p-1', status: 'completed', ...more } as SidebarChat);
const conversation = (n: number) => `/c/acme/conversations/${id(n)}`;

// What the server says when the side panel's poll asks: the list, and of each tab asked for.
let server: { chats: SidebarChat[], tabs: Record<string, SidebarChat | null>, asked: string[], team?: Record<string, string> };
beforeEach(async () => {
 localStorage.clear(); await page.viewport(1440, 900); at.go('/c/acme/chat');
 server = { chats: [chat(1), chat(2), chat(3)], tabs: {}, asked: [] };
 vi.stubGlobal('fetch', vi.fn(async (url: string) => {
  server.asked.push(url); const tabs = new URL(url, 'http://app').searchParams.get('tabs')?.split(',') ?? [];
  return new Response(JSON.stringify({ agents: { [lead]: 'idle', [ads]: 'idle' }, chats: server.chats, team: server.team, ...(tabs.length ? { tabs: Object.fromEntries(tabs.map(tab => [tab, server.tabs[tab] ?? server.chats.find(one => one.id === tab) ?? null])) } : {}) }));
 }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); setPageBeingOpened(null); });

// Each test is a person of their own, as the browser keeps each person's tabs apart.
let people = 0;
const show = async ({ person = `p-${++people}`, writer = true, team = {}, box = false }: { person?: string, writer?: boolean, team?: Record<string, string>, box?: boolean } = {}) => {
 const screen = await render(<div className="gw"><SidebarLive company="co-1" person={person} agents={[lead, ads]} states={{ [lead]: 'idle', [ads]: 'idle' }}><ShellPlace lead={lead} chatAgents={{}}>
  <ChatTabs slug="acme" company="co-1" person={person} agents={agents} lead={lead} chats={server.chats} team={team} writer={writer}/>{box && <textarea aria-label="Message"/>}
 </ShellPlace></SidebarLive></div>);
 return { ...screen, person, tabs: () => [...screen.container.querySelectorAll('.chat-tab')].map(tab => `${tab.classList.contains('is-current') ? '*' : ''}${tab.querySelector('.chat-tab__t')!.textContent}`) };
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
 // "+" goes to the empty new chat already open, and a page that is no chat has no strip and loses no tab.
 await userEvent.click(getByRole('link', { name: 'New chat' }).last()); expect(at.get()).toBe('/c/acme/chat');
 await expect.poll(tabs).toEqual(['*New chat', 'Chat 1', 'Ads · Team']);
 at.go('/c/acme/work'); await expect.poll(tabs).toEqual([]); expect(document.querySelector('.chat-tabs')).toBeNull();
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
 await userEvent.click(getByRole('button', { name: 'More for open chats' })); await userEvent.click(getByRole('menuitem', { name: 'Close all' })); await expect.poll(tabs).toEqual(['*New chat']);
});

test('a right-click on the open tab opens the ⋯ menu\'s own items, for a Viewer too (ADR 0053)', async () => {
 for (const writer of [true, false]) {
  at.go(conversation(1)); const { tabs, getByRole, container, unmount } = await show({ writer }); await expect.poll(tabs).toEqual(['*Chat 1']);
  const items = async () => { await expect.element(getByRole('menu')).toBeVisible(); const all = [...container.querySelectorAll('[role="menuitem"]')].map(item => item.textContent); await userEvent.keyboard('{Escape}'); await expect.poll(() => container.querySelector('[role="menu"]')).toBeNull(); return all; };
  await userEvent.click(getByRole('button', { name: 'More for open chats' })); const dots = await items();
  await userEvent.click(container.querySelector('.chat-tab')!, { button: 'right' }); expect(await items()).toEqual(dots); expect(dots).toHaveLength(7);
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

test('a chat renamed is renamed on its tab, one outside the list has its title from the same poll, and one archived or gone loses its tab with no error', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const { tabs, getByRole } = await show(); await openAll(tabs);
 server.chats = [chat(1, { title: 'Launch week' })]; server.tabs = { [id(2)]: chat(2), [id(3)]: null };
 await poll(); await expect.poll(tabs).toEqual(['New chat', 'Launch week', 'Chat 2']);
 expect(new URL(server.asked.at(-1)!, 'http://app').searchParams.get('tabs')!.split(',').sort()).toEqual([id(1), id(2), id(3)]);
 expect(at.get(), 'the page itself is left to say so').toBe(conversation(3));
 // It is not reopened either, and brought back while it is on screen (an Undo) it has its tab again.
 await userEvent.click(getByRole('button', { name: 'More for open chats' })); await expect.element(getByRole('menuitem', { name: 'Reopen closed tab' })).toBeDisabled(); await userEvent.keyboard('{Escape}');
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
 await userEvent.click(getByRole('button', { name: 'More for open chats' })); await userEvent.click(getByRole('menuitem', { name: 'Reopen closed tab' }));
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
