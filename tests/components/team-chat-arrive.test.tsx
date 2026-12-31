import { afterEach, expect, test, vi } from 'vitest';
import { useSyncExternalStore, type ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { ComposerPlaceProvider } from '@/app/composer-place';
import TeamChat from '@/app/c/[slug]/team/[agent]/team-chat';
import { ToastHost } from '@/app/toast';
import { withCites } from '@/lib/cites.mjs';
import { seekWords } from '@/lib/team-chat-sought';
import en from '@/lib/messages/areas/team-chat.en.json';
import type { ConversationMessage } from '@/lib/conversations';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

// The page's query, as Next's router gives it: a change of the address's query, by a link or by the page itself, draws it again.
const place = vi.hoisted(() => ({ query: '', listeners: new Set<() => void>() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/team/ag-1',
 useSearchParams: () => new URLSearchParams(useSyncExternalStore(listener => { place.listeners.add(listener); return () => place.listeners.delete(listener); }, () => place.query)) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
// The test's own frame has an address too: the page's query stands beside what is there, and it is put back after.
const home = location.href, { replaceState } = window.history;
const asks = (query: string) => { const address = new URL(home); for (const [name, value] of new URLSearchParams(query)) address.searchParams.set(name, value); window.history.replaceState(window.history.state, '', address); };
const drawn: { unmount: () => unknown }[] = [];
afterEach(async () => { for (const one of drawn.splice(0)) await one.unmount(); vi.unstubAllGlobals(); vi.restoreAllMocks(); replaceState.call(window.history, window.history.state, '', home); place.query = ''; localStorage.clear(); sessionStorage.clear(); });

// #5082: a result of the search box opens the Team chat at its message, in the way a cite goes to its words (#5034).
const message = (id: number): ConversationMessage => ({ id, author: id % 2 ? 'agent' : 'person', author_name: id % 2 ? 'Mona' : 'Karim', body: id === 41 ? `A long answer.\n\n${'More of it. '.repeat(400)}\n\nThe **heron** plan is ready.` : `Message ${id}`, created_at: new Date(1_790_000_000_000 + id * 60_000).toISOString() });
const from = (first: number, count: number) => Array.from({ length: count }, (_, at) => message(first + at));
// Each test's chat is another Agent's: one opened again while the page lives opens where it was left (#5339, chat-left-place.test.tsx).
let chats = 0;
async function open(query: string, newest = from(100, 30), earlier = true) {
 const agent = `ag-${++chats}`; const read: number[] = []; let refuses = false, unread = false, held: Promise<void> | undefined, now = newest;
 vi.spyOn(window.history, 'replaceState').mockImplementation((...given) => { replaceState.apply(window.history, given); const message = new URLSearchParams(location.search).get('message'); place.query = message === null ? '' : `message=${message}`; for (const listener of place.listeners) listener(); });
 vi.stubGlobal('fetch', vi.fn(async (url: string) => {
  if (url.startsWith('/api/team-chat-live')) return new Response(new ReadableStream<Uint8Array>({ start: () => {} }));
  const offset = Number(/offset=(\d+)/.exec(url)?.[1] ?? 0);
  if (offset) { read.push(offset); await held; if (refuses) return Response.json({}, { status: 502 }); return Response.json({ messages: from(100 - offset, 30), more: offset < 90, nextOffset: offset + 30 }); }
  if (url.startsWith('/api/team-chat')) return unread ? Response.json({}, { status: 502 }) : Response.json({ messages: now, writing: false, failedMessage: null, more: earlier, runEnd: null, nextOffset: 30 });
  return Response.json({});
 }));
 asks(query);
 const screen = await render(<div className="gw" style={{ height: 600, display: 'flex' }}><ToastHost/><ComposerPlaceProvider place={{ company: 'co-1', owner: false, person: 'p-1' }}>
  <TeamChat slug="pq-learning" company="co-1" agent={{ id: agent, name: 'Mona' }} personName="Laila" writer writing={false} more={earlier} nextOffset={30}
   record={{ conversation: { id: agent, agent_id: agent, agent_name: 'Mona', face: agent }, messages: newest, usage: null, pending: false, failed: false, working: null, canStop: false }}/></ComposerPlaceProvider></div>);
 drawn.push(screen);
 const view = screen.container.querySelector<HTMLElement>('.transcript')!;
 Object.assign(view.style, { height: '400px', overflowY: 'auto', flex: 'none' });
 const bubble = (id: number) => view.querySelector<HTMLElement>(`[data-prompt="${id}"] .bubble, [data-reply="${id}"] .bubble`);
 const row = (id: number) => view.querySelector<HTMLElement>(`li:is([data-prompt="${id}"], [data-reply="${id}"])`);
 const inView = (element: Element | Range) => { const at = element.getBoundingClientRect(), frame = view.getBoundingClientRect(); return at.top >= frame.top && at.top < frame.bottom; };
 return { screen, view, row, bubble, inView, read, refuse: (yes: boolean) => { refuses = yes; }, refuseNewest: (yes: boolean) => { unread = yes; }, hold: (until: Promise<void>) => { held = until; }, lands: (...more: ConversationMessage[]) => { now = [...now, ...more]; } };
}
const lit = () => [...(CSS.highlights.get('gw-cited') ?? [])].map(range => String(range));

test('the chat reads back to the message, lights it with the words searched for, and the address is its own again', async () => {
 seekWords(41, 'heron plan');
 const chat = await open('message=41');
 await expect.poll(() => chat.row(41)?.dataset.cited).toBe('');
 expect(chat.read).toEqual([30, 60]);
 expect(lit()).toEqual(['heron', 'plan']);
 // A long reply is gone into, to the words themselves.
 await expect.poll(() => chat.inView([...CSS.highlights.get('gw-cited')!][0] as Range)).toBe(true);
 expect(document.activeElement).toBe(chat.row(41));
 expect(place.query).toBe('');
 // Lit for a moment.
 await expect.poll(() => chat.row(41)?.dataset.cited, { timeout: 4000 }).toBeUndefined();
 expect(lit()).toEqual([]);
 // Another result, a person's message, pressed while the chat is open; then the same one again.
 asks('message=70');
 await expect.poll(() => chat.row(70)?.dataset.cited).toBe('');
 await expect.poll(() => chat.inView(chat.bubble(70)!)).toBe(true);
 expect(place.query).toBe('');
 asks('message=41');
 await expect.poll(() => chat.row(41)?.dataset.cited).toBe('');
});

test('a message that is gone says so with the chat open, and one that could not be looked for can be tried again', async () => {
 const chat = await open('message=5');
 await expect.element(chat.screen.getByText(en.teamChatReplyGone)).toBeInTheDocument();
 expect(chat.bubble(129)).not.toBeNull();
 expect(place.query).toBe('');
 // An address that names no message is one that is not there.
 asks('message=nothing');
 await expect.poll(() => place.query).toBe('');
});

test('an earlier page that cannot be read is said, and Try again goes on from there', async () => {
 const chat = await open('');
 chat.refuse(true);
 asks('message=41');
 const said = chat.screen.getByRole('status').filter({ hasText: en.teamChatFindingUnread });
 await expect.element(said).toBeVisible();
 chat.refuse(false);
 await said.getByRole('button', { name: 'Try again' }).click();
 await expect.poll(() => chat.row(41)?.dataset.cited).toBe('');
 await expect.element(said).not.toBeInTheDocument();
});

test('a message said since the page last read the chat is gone to, and one of files alone is lit as a whole', async () => {
 const chat = await open('');
 chat.lands(message(130), { ...message(132), body: '@file:/work/a/heron.pdf' });
 asks('message=130');
 await expect.poll(() => chat.row(130)?.dataset.cited).toBe('');
 expect(chat.read, 'nothing earlier is read for it').toEqual([]);
 asks('message=132');
 await expect.poll(() => chat.row(132)?.dataset.cited).toBe('');
});

test('a newer message the page has read is waited for until it is drawn, however late, and never called gone', async () => {
 const chat = await open('', from(100, 30), false);
 chat.lands(message(130));
 // The browser's frames pass before the page draws what it read, as they may on a busy machine.
 vi.spyOn(window, 'requestAnimationFrame').mockImplementation(run => { queueMicrotask(() => run(0)); return 0; });
 asks('message=130');
 await expect.poll(() => chat.row(130)?.dataset.cited).toBe('');
 expect(chat.screen.getByText(en.teamChatReplyGone).query()).toBeNull();
});

test('a newer message whose read fails is not called gone, and Try again finds it', async () => {
 const chat = await open('', from(100, 30), false);
 chat.lands(message(130)); chat.refuseNewest(true);
 asks('message=130');
 const said = chat.screen.getByRole('status').filter({ hasText: en.teamChatFindingUnread });
 await expect.element(said).toBeVisible();
 expect(chat.screen.getByText(en.teamChatReplyGone).query()).toBeNull();
 chat.refuseNewest(false);
 await said.getByRole('button', { name: 'Try again' }).click();
 await expect.poll(() => chat.row(130)?.dataset.cited).toBe('');
});

test('Back while a message is looked for lets it go: the chat stays where it is', async () => {
 const chat = await open('');
 const { promise, resolve } = Promise.withResolvers<void>();
 chat.hold(promise);
 asks('message=71');
 await expect.element(chat.screen.getByText(en.teamChatReplyLooking)).toBeInTheDocument();
 await expect.poll(() => chat.read).toEqual([30]);
 asks('');
 await expect.element(chat.screen.getByText(en.teamChatReplyLooking)).not.toBeInTheDocument();
 resolve();
 await expect.poll(() => chat.bubble(71)).not.toBeNull();
 await new Promise(done => setTimeout(done, 300));
 expect(chat.row(71)!.dataset.cited).toBeUndefined();
 expect(chat.inView(chat.bubble(71)!)).toBe(false);
});

test('a cite pressed while a message is looked for goes to its words, and nothing says it is still looking', async () => {
 const cited = { ...message(128), body: withCites('Shorter', [{ reply: 101, at: 0, quote: 'Message 101', comment: '' }]) };
 const chat = await open('', [...from(100, 28), cited, message(129)]);
 const { promise, resolve } = Promise.withResolvers<void>();
 chat.hold(promise);
 asks('message=41');
 await expect.element(chat.screen.getByText(en.teamChatReplyLooking)).toBeInTheDocument();
 chat.view.querySelector<HTMLElement>('li[data-prompt="128"] .cite-card, li[data-prompt="128"] button')!.click();
 await expect.poll(() => lit().join()).toBe('Message 101');
 resolve();
 await expect.element(chat.screen.getByText(en.teamChatReplyLooking)).not.toBeInTheDocument();
 expect(place.query).toBe('');
});
