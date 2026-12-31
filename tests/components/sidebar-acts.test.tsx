import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import RecentChats, { type Chat } from '@/app/recent-chats';
import { SidebarViewProvider } from '@/app/sidebar-view';
import { ToastHost } from '@/app/toast';
import { archiveConversations } from '@/app/conversation-archive-actions';
import '@/app/globals.css';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/c/pq/home', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/app/conversation-rename', () => ({ useConversationRename: () => ({ rename: vi.fn(), dialog: null }) }));
vi.mock('@/app/conversation-archive-actions', () => ({ archiveConversations: vi.fn(), markConversations: vi.fn(async () => ({ state: 'refused' })) }));

// #4435: Done and Snooze each offer Undo, which puts the row back as it was; an answer that was lost offers none; and a row
// rested on shows the whole of it in a card, each word once to a screen reader.
type Snoozed = { chats: string[], until: string | null };
let snoozes: Snoozed[] = []; let answer: (body: Snoozed) => Response | Promise<Response>;
beforeEach(async () => {
 await page.viewport(1440, 900);
 snoozes = []; answer = body => Response.json({ done: body.chats });
 vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
  if (url !== '/api/conversation-snooze') return Response.json({});
  const body = JSON.parse(String(init?.body)) as Snoozed; snoozes.push(body); return answer(body);
 }));
 vi.mocked(archiveConversations).mockReset().mockImplementation(async (_company, intent, chats) => intent === 'stops' ? { state: 'stops', stops: [] } : { state: 'done', done: chats, ...(intent === 'archive' ? { pinned: chats.filter(id => list.find(chat => chat.id === id)?.pinned) } : {}) });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const ago = (minutes: number) => new Date(Date.now() - minutes * 60000).toISOString();
const chats = (): Chat[] => [
 { id: 'asks', title: 'Three ad angles for the June offer, with a second line for the landing page', at: ago(12), agent: 'ag-1', asks: true, last: 'Three are ready. Which one first?' },
 { id: 'top', title: 'Spring plan', at: ago(20), agent: 'ag-1', pinned: true },
 { id: 'mid', title: 'Budget split', at: ago(30), agent: 'ag-1', pinned: true, unread: true },
 { id: 'low', title: 'Price list', at: ago(40), agent: 'ag-1', pinned: true },
 { id: 'news', title: 'Pricing page', at: ago(8), agent: 'ag-1', unread: true, last: 'Five headlines are ready.' },
 { id: 'hers', title: 'Mona plan', at: ago(5), agent: 'ag-1', owner: 'p-2', ownerName: 'Mona' },
];
const tree = () => <div className="gw"><SidebarViewProvider company="co-1" person="p-1" admin initial={{ known: true, view: { conversations: { everyone: true } }, revision: 1 }} agents={[{ id: 'ag-1', name: 'Growth Manager' }]} drawn={['conversations']}>
 <aside className="sidebar" style={{ width: 300, height: 400, overflow: 'auto' }}><RecentChats person="p-1" slug="pq" company="co-1" chats={list} admin people={[{ id: 'p-2', name: 'Mona', photo: null }]}/></aside><ToastHost/>
</SidebarViewProvider></div>;
const show = () => render(tree());
let list: Chat[]; beforeEach(() => { list = chats(); });
const rowsIn = (group: string) => [...document.querySelectorAll(`[data-group="${group}"] .thread-item__txt > .od-truncate`)].map(one => one.textContent);
const link = (id: string) => document.querySelector<HTMLAnchorElement>(`a[href$="/conversations/${id}"]`)!;
const row = (id: string) => link(id).closest<HTMLElement>('.thread-row')!;
const said = () => document.querySelector('.toast')?.textContent ?? '';
const card = () => document.querySelector<HTMLElement>('.thread-card');
const over = (id: string) => userEvent.hover(link(id));

test('Done takes the row out at once, and Undo puts it back at its place in Pinned, unread', async () => {
 const screen = await show();
 await over('mid');
 await userEvent.click(row('mid').querySelector('.thread-done')!);
 await expect.poll(() => rowsIn('pinned')).toEqual(['Spring plan', 'Price list']);
 await expect.poll(said).toBe('ArchivedUndo');
 await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
 await expect.poll(() => rowsIn('pinned')).toEqual(['Spring plan', 'Budget split', 'Price list']);
 expect(link('mid').classList.contains('is-unread')).toBe(true);
 expect(vi.mocked(archiveConversations).mock.calls.at(-1)).toEqual(['co-1', 'restore', ['mid'], ['mid']]);
 await expect.poll(said).toBe('Restored');
});

test('a list read again between Done and Undo has the row back at its place, and an Undo that could not pin it says so', async () => {
 const screen = await show();
 await userEvent.click(row('mid').querySelector('.thread-done')!);
 await expect.poll(said).toBe('ArchivedUndo');
 list = chats().filter(chat => chat.id !== 'mid');
 await screen.rerender(tree());
 vi.mocked(archiveConversations).mockResolvedValue({ state: 'done', done: ['mid'], unpinned: true });
 await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
 await expect.poll(() => rowsIn('pinned')).toEqual(['Spring plan', 'Budget split', 'Price list']);
 await expect.poll(said).toBe('Restored, but not pinned. Pin it again from its menu.');
});

test('a menu opened on a row Undo just brought back stays open as the list is read again, and one opened after Done brings nothing back', async () => {
 const screen = await show();
 await userEvent.click(row('mid').querySelector('.thread-done')!);
 await expect.poll(said).toBe('ArchivedUndo');
 list = chats().filter(chat => chat.id !== 'mid');
 await screen.rerender(tree());
 await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
 await userEvent.click(screen.getByRole('button', { name: 'More: Budget split' }));
 await expect.element(screen.getByRole('menuitem', { name: 'Unpin' })).toBeVisible();
 list = chats();
 await screen.rerender(tree());
 await expect.element(screen.getByRole('menuitem', { name: 'Unpin' })).toBeVisible();
 expect(rowsIn('pinned')).toEqual(['Spring plan', 'Budget split', 'Price list']);
 await userEvent.keyboard('{Escape}');
 // Done, then another row's menu before the list is read without it.
 await userEvent.click(row('mid').querySelector('.thread-done')!);
 await expect.poll(() => rowsIn('pinned')).toEqual(['Spring plan', 'Price list']);
 await userEvent.click(screen.getByRole('button', { name: 'More: Price list' }));
 await expect.element(screen.getByRole('menuitem', { name: 'Unpin' })).toBeVisible();
 list = chats().filter(chat => chat.id !== 'mid');
 await screen.rerender(tree());
 expect(rowsIn('pinned')).toEqual(['Spring plan', 'Price list']);
});

test('Snooze says until when, and Undo puts the row back unread where it was, also when an earlier snooze had brought it there', async () => {
 const screen = await show(); const at = list.find(chat => chat.id === 'news')!.at;
 await userEvent.click(screen.getByRole('button', { name: 'More: Pricing page' }));
 await userEvent.click(screen.getByRole('menuitem', { name: 'Snooze…' }));
 await userEvent.click(screen.getByRole('button', { name: 'Tomorrow at 9:00' }));
 await expect.poll(said).toBe('Snoozed until tomorrow, 9:00 AMUndo');
 expect(rowsIn('finished')).toEqual([]);
 await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
 await expect.poll(() => rowsIn('finished')).toEqual(['Pricing page']);
 // Its last activity, a time past: the server then has it as it was, whatever had brought it there (sidebar.test.mjs).
 expect(snoozes.map(one => one.until)).toEqual([expect.any(String), at]);
 await expect.poll(said).toBe('Unsnoozed');
});

test('Unsnooze is undone to the same time', async () => {
 const until = new Date(Date.now() + 86400000).toISOString();
 list = [...chats(), { id: 'late', title: 'Late plan', at: ago(50), agent: 'ag-1', snoozedUntil: until }];
 const screen = await show();
 await userEvent.click(screen.getByRole('button', { name: 'Snoozed 1' }));
 await userEvent.click(screen.getByRole('button', { name: 'Unsnooze' }));
 await expect.poll(said).toBe('UnsnoozedUndo');
 await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
 await expect.poll(() => rowsIn('snoozed')).toEqual(['Late plan']);
 expect(snoozes.map(one => one.until)).toEqual([null, until]);
});

test.each([['no answer at all', () => { throw new TypeError('Failed to fetch'); }], ['a page of a proxy\'s', () => new Response('<h1>Bad gateway</h1>', { status: 502 })]])('a snooze whose answer was lost (%s) says it is not clear, offers no Undo and closes its dialog', async (_what, lost) => {
 answer = lost as () => Response;
 const screen = await show();
 await userEvent.click(screen.getByRole('button', { name: 'More: Pricing page' }));
 await userEvent.click(screen.getByRole('menuitem', { name: 'Snooze…' }));
 await userEvent.click(screen.getByRole('button', { name: 'Tomorrow at 9:00' }));
 await expect.poll(said).toContain('this may be done');
 expect(document.querySelector('.toast button')).toBeNull();
 await expect.poll(() => document.querySelector('dialog')).toBeNull();
 expect(rowsIn('finished')).toEqual(['Pricing page']);
});

test('a snooze the server refused says so in its dialog, and Done whose answer was lost offers no Undo', async () => {
 answer = () => Response.json({ error: 'conversationSnoozeUnavailable' }, { status: 503 });
 const screen = await show();
 await userEvent.click(screen.getByRole('button', { name: 'More: Pricing page' }));
 await userEvent.click(screen.getByRole('menuitem', { name: 'Snooze…' }));
 await userEvent.click(screen.getByRole('button', { name: 'Tomorrow at 9:00' }));
 await expect.element(screen.getByRole('alert')).toHaveTextContent('The snooze didn’t save. Try again.');
 await userEvent.keyboard('{Escape}');
 vi.mocked(archiveConversations).mockResolvedValueOnce({ state: 'stops', stops: [] }).mockRejectedValueOnce(new TypeError('Failed to fetch'));
 await userEvent.click(row('news').querySelector('.thread-done')!);
 await expect.poll(said).toContain('this may be done');
 expect(document.querySelector('.toast button')).toBeNull();
});

test('another person\'s row has no Done, on the row or in its menu', async () => {
 const screen = await show();
 expect(row('hers').querySelector('.thread-done')).toBeNull();
 await userEvent.click(screen.getByRole('button', { name: 'More: Mona plan' }));
 await expect.element(screen.getByRole('menuitem', { name: 'Labels…' })).toBeVisible();
 expect(screen.getByRole('menuitem', { name: 'Done' }).query()).toBeNull();
});

test('by the keyboard Done moves the focus to the next row, and Undo brings it back to the row', async () => {
 const screen = await show();
 link('mid').focus();
 await userEvent.keyboard('{Tab}{Enter}');
 await expect.poll(() => document.activeElement).toBe(link('low'));
 (screen.getByRole('button', { name: 'Undo' }).element() as HTMLElement).focus();
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => link('mid') && document.activeElement === link('mid')).toBe(true);
});

test('the card opens once the pointer has rested 400 ms, at once on the next row, and closes on leaving, Escape, scrolling and a press', async () => {
 await show();
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const enter = (id: string) => link(id).dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
 const leave = (id: string) => link(id).dispatchEvent(new PointerEvent('pointerout', { bubbles: true, pointerType: 'mouse', relatedTarget: document.body }));
 const shown = () => vi.waitFor(() => expect(card()).not.toBeNull());
 const gone = () => vi.waitFor(() => expect(card()).toBeNull());
 enter('asks');
 vi.advanceTimersByTime(399);
 expect(card()).toBeNull();
 vi.advanceTimersByTime(1); await shown();
 expect(card()!.querySelector('.thread-facts__t')!.textContent).toBe(list[0].title);
 expect(card()!.querySelector('.thread-facts__who')!.textContent).toBe('Growth Manager');
 expect(card()!.querySelector('.thread-end')!.textContent).toBe('Waiting on you · 12m');
 expect(card()!.querySelector('.thread-facts__last')!.textContent).toBe('Three are ready. Which one first?');
 // Beside the panel, never on it, and out of the pointer's way.
 expect(card()!.getBoundingClientRect().left).toBeGreaterThanOrEqual(document.querySelector('.sidebar')!.getBoundingClientRect().right);
 expect(getComputedStyle(card()!).pointerEvents).toBe('none');
 expect(document.activeElement).toBe(document.body);
 leave('asks'); enter('news'); await vi.waitFor(() => expect(card()?.textContent).toContain('Five headlines are ready.'));
 await userEvent.keyboard('{Escape}'); await gone();
 leave('news'); vi.advanceTimersByTime(1000);
 // Rested on again, then scrolled.
 enter('news'); vi.advanceTimersByTime(400); await shown();
 document.querySelector('.sidebar')!.scrollTop = 20; await gone();
 leave('news'); enter('news'); vi.advanceTimersByTime(400); await shown();
 leave('news'); await gone();
 enter('news'); vi.advanceTimersByTime(400); await shown();
 link('news').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' })); await gone();
 // A finger rests on nothing.
 link('asks').dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'touch' })); vi.advanceTimersByTime(400);
 expect(card()).toBeNull();
});

test('by the keyboard the card shows for the row in focus, whose words a screen reader is given once', async () => {
 const screen = await show();
 (screen.getByRole('button', { name: 'Waiting on you 1' }).element() as HTMLElement).focus();
 await userEvent.keyboard('{Tab}');
 await expect.poll(() => card()?.querySelector('.thread-facts__t')?.textContent).toBe(list[0].title);
 // The row's own words are its title, its Agent and how it stands; the card adds the last words alone.
 await expect.element(page.elementLocator(link('asks'))).toHaveAccessibleName(/^Three ad angles for the June offer, with a second line for the landing page ?, Growth Manager ?, Waiting on you, 12m$/);
 await expect.element(page.elementLocator(link('asks'))).toHaveAccessibleDescription('Three are ready. Which one first?');
 expect(document.activeElement).toBe(link('asks'));
 // Its own buttons keep the card; the next row with no last words of its own says no more than the row does.
 await userEvent.keyboard('{Tab}');
 expect(card()).not.toBeNull();
 await userEvent.keyboard('{Tab}{Tab}');
 (link('top')).focus();
 await expect.poll(() => card()?.querySelector('.thread-facts__t')?.textContent).toBe('Spring plan');
 expect(link('top').hasAttribute('aria-describedby')).toBe(false);
 await userEvent.keyboard('{Escape}');
 await expect.poll(card).toBeNull();
 expect(document.activeElement).toBe(link('top'));
});

test('by the keyboard a snooze from the menu keeps the focus on the pressed time while it is written, then gives it to the next row', async () => {
 const held = Promise.withResolvers<Response>(); answer = () => held.promise;
 const screen = await show();
 const press = async (element: Element) => { (element as HTMLElement).focus(); await userEvent.keyboard('{Enter}'); };
 await press(screen.getByRole('button', { name: 'More: Budget split' }).element());
 await press(screen.getByRole('menuitem', { name: 'Snooze…' }).element());
 const preset = screen.getByRole('button', { name: 'Tomorrow at 9:00' }).element();
 await press(preset);
 await expect.poll(() => snoozes.length).toBe(1);
 await expect.poll(() => preset.getAttribute('aria-disabled')).toBe('true');
 expect(document.activeElement).toBe(preset);
 held.resolve(Response.json({ done: ['mid'] }));
 await expect.poll(() => document.activeElement).toBe(link('low'));
});
