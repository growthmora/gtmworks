import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { ComposerPlaceProvider } from '@/app/composer-place';
import TeamChat from '@/app/c/[slug]/team/[agent]/team-chat';
import en from '@/lib/messages/areas/team-chat.en.json';
import type { ConversationMessage } from '@/lib/conversations';
import { withCites } from '@/lib/cites.mjs';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/team/ag-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); sessionStorage.clear(); });

// A Team chat a year old: "Load earlier messages" put its page above and then threw the reader to the chat's end, and so did
// every message anyone else wrote, so its history could not be read back.
const message = (id: number): ConversationMessage => ({ id, author: 'person', author_name: 'Karim', body: `Message ${id}`, created_at: new Date(1_790_000_000_000 + id * 60_000).toISOString() });
const from = (first: number, count: number) => Array.from({ length: count }, (_, at) => message(first + at));

// The chat holds messages 1 to 129: its newest 30, then a page of `size` before each offset, each answer through `older` when given.
type Older = { messages: ConversationMessage[], more: boolean, nextOffset: number };
const pageAt = (offset: number, size = 30): Older => { const end = 130 - offset, first = Math.max(1, end - size); return { messages: from(first, end - first), more: first > 1, nextOffset: 130 - first }; };
// Each test's chat is another Agent's: one opened again while the page lives opens where it was left (#5339, chat-left-place.test.tsx).
let chats = 0;
async function open({ drawn = 30, change = message => message, older = async offset => Response.json(pageAt(offset)) }: { drawn?: number, change?: (message: ConversationMessage) => ConversationMessage, older?: (offset: number, nth: number) => Promise<Response> } = {}) {
 const agent = `ag-${++chats}`; let newest = from(130 - drawn, drawn).map(change), writing = true; const asked: number[] = [];
 vi.stubGlobal('fetch', vi.fn(async (url: string, options?: RequestInit) => {
  if (url.startsWith('/api/team-chat-live')) return new Response(new ReadableStream<Uint8Array>({ start: () => {} }));
  if (url.startsWith('/api/team-chat') && options?.method === 'POST') return Response.json({ run: 'r-1' });
  if (url.includes('offset=')) { const offset = Number(new URL(url, location.origin).searchParams.get('offset')); asked.push(offset); return older(offset, asked.length); }
  if (url.startsWith('/api/team-chat')) return Response.json({ messages: newest, writing, failedMessage: null, more: true, runEnd: null, nextOffset: newest.length });
  return Response.json({});
 }));
 const screen = await render(<div className="gw" style={{ height: 600, display: 'flex' }}><ComposerPlaceProvider place={{ company: 'co-1', owner: false, person: 'p-1' }}>
  <TeamChat slug="pq-learning" company="co-1" agent={{ id: agent, name: 'Mona' }} personName="Laila" writer writing more nextOffset={drawn}
   record={{ conversation: { id: agent, agent_id: agent, agent_name: 'Mona', face: agent }, messages: newest, usage: null, pending: false, failed: false, working: null, canStop: false }}/></ComposerPlaceProvider></div>);
 const view = screen.container.querySelector<HTMLElement>('.transcript')!;
 Object.assign(view.style, { height: '400px', overflowY: 'auto', flex: 'none' });
 const topOf = (id: number) => { const row = [...view.querySelectorAll<HTMLElement>('.turns > li')].find(each => each.textContent?.includes(`Message ${id}`) && !each.textContent.includes(`Message ${id}0`)); return row ? row.getBoundingClientRect().top - view.getBoundingClientRect().top : null; };
 const fromEnd = () => view.scrollHeight - view.scrollTop - view.clientHeight;
 // Told at once, as a person's own scroll is: a place set by a script is told a frame later, and the page's own read landing in
 // between puts a reader it still takes to be at the end back there.
 const scroll = async (top: number) => { view.scrollTop = top; view.dispatchEvent(new Event('scroll')); await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); };
 return { screen, view, asked, topOf, fromEnd, scroll, lands: (count: number) => { newest = from(100, 30 + count); writing = true; } };
}

const settles = (ms = 400) => new Promise(done => setTimeout(done, ms));

test('scrolling up reads the earlier messages with no press, and the reader stays on the message they were at', async () => {
 const chat = await open();
 await settles();
 expect(chat.asked, 'a chat opened at its end reads no history').toEqual([]);
 // Within a screen of the top, and not yet at it.
 await chat.scroll(300);
 const at = chat.topOf(105)!;
 await expect.poll(() => chat.topOf(70)).not.toBeNull();
 expect(Math.abs(chat.topOf(105)! - at), 'the message being read stands where it stood').toBeLessThan(2);
 expect(chat.fromEnd()).toBeGreaterThan(400);
 await settles();
 expect(chat.asked, 'a screen of messages stands above again').toEqual([30]);
});

test('scrolling on while the earlier messages are on their way asks for them once', async () => {
 let land = () => {}; const chat = await open({ older: async offset => { await new Promise<void>(done => { land = done; }); return Response.json(pageAt(offset)); } });
 for (const top of [300, 200, 100, 0]) await chat.scroll(top);
 expect(chat.asked).toEqual([30]);
 const at = chat.topOf(100)!;
 land();
 await expect.poll(() => chat.topOf(70)).not.toBeNull();
 expect(Math.abs(chat.topOf(100)! - at)).toBeLessThan(2);
});

test('earlier messages that did not load say so, are not asked for again by scrolling, and load on a press', async () => {
 const chat = await open({ older: async (offset, nth) => nth === 1 ? Response.json({ error: 'teamChatUnread' }, { status: 503 }) : Response.json(pageAt(offset)) });
 await chat.scroll(200);
 await expect.element(chat.screen.getByText(en.teamChatEarlierFailed)).toBeInTheDocument();
 for (const top of [300, 100, 0, 200, 0]) await chat.scroll(top);
 await settles();
 expect(chat.asked).toEqual([30]);
 const at = chat.topOf(100)!;
 const button = chat.screen.getByRole('button', { name: en.teamChatEarlier });
 (button.element() as HTMLElement).focus(); await userEvent.keyboard('{Enter}');
 await expect.poll(() => chat.topOf(70)).not.toBeNull();
 expect(Math.abs(chat.topOf(100)! - at)).toBeLessThan(2);
 expect(chat.asked).toEqual([30, 30]);
 expect(chat.view.textContent).not.toContain(en.teamChatEarlierFailed);
 expect(document.activeElement, 'the keyboard stays on the button').toBe(chat.screen.getByRole('button', { name: en.teamChatEarlier }).element());
});

test('a chat too short to scroll is filled, stays at its end, and reads no further', async () => {
 const chat = await open({ drawn: 1, older: async offset => Response.json(pageAt(offset, 3)) });
 await expect.poll(() => chat.view.scrollHeight > chat.view.clientHeight + 80).toBe(true);
 await settles();
 const { asked } = chat, before = chat.view.querySelectorAll('.turns > li').length;
 expect(asked).toEqual(asked.map((_, at) => 1 + at * 3));
 expect(chat.view.scrollHeight - 3 * chat.view.scrollHeight / before, 'the last load was the one that filled it').toBeLessThan(chat.view.clientHeight + 100);
 expect(chat.fromEnd()).toBeLessThan(2);
});

test('going to a cite near the top of what is drawn ends at its words, though the page before lands on the way', async () => {
 const chat = await open({
  change: message => message.id === 102 ? { ...message, author: 'agent', author_name: 'Mona' } : message.id === 129 ? { ...message, body: withCites('What is this?', [{ reply: 102, at: 0, quote: 'Message 102', comment: '' }]) } : message });
 chat.view.querySelector<HTMLButtonElement>('button.cite')!.click();
 await expect.poll(() => chat.topOf(70), { timeout: 5000 }).not.toBeNull();
 await settles();
 // The words stand in the upper part of the transcript, where a jump brings them, and not where the landing page met it.
 const words = chat.topOf(102)!;
 expect(words).toBeGreaterThan(40); expect(words).toBeLessThan(130);
});

test('one load goes on until it drew three messages, whatever each answer brings', async () => {
 const chat = await open({ older: async (offset, nth) => Response.json(nth === 1 ? { messages: [], more: true, nextOffset: offset + 500 } : { ...pageAt(30 + (nth - 2), 1), nextOffset: offset + 1 }) });
 await chat.scroll(390);
 await expect.poll(() => chat.topOf(97)).not.toBeNull();
 expect(chat.asked.slice(0, 4)).toEqual([30, 530, 531, 532]);
});

test('a message of another Member moves no one who reads back, follows one at the end, and one\'s own goes to it', async () => {
 const chat = await open();
 await chat.scroll(chat.view.scrollHeight);
 chat.lands(1);
 await expect.poll(() => chat.topOf(130), { timeout: 15000 }).not.toBeNull();
 await expect.poll(chat.fromEnd, { message: 'a reader at the end follows' }).toBeLessThan(2);
 await chat.scroll(300);
 const before = chat.topOf(105)!;
 chat.lands(2);
 await expect.poll(() => chat.topOf(131), { timeout: 15000 }).not.toBeNull();
 expect(Math.abs(chat.topOf(105)! - before), 'a reader who left the end stays').toBeLessThan(2);
 await userEvent.type(chat.screen.getByRole('textbox'), 'On it{Enter}');
 await expect.poll(chat.fromEnd, { message: 'a message sent takes its sender to the end' }).toBeLessThan(2);
}, 40000);

// A phone's keyboard opens, or a note comes in over the box, and the chat has less room: its newest message slid out of
// sight and stayed there, and a chat whose note came in as it opened never stood at its end.
test('a reader at the end stays there as the chat grows shorter and taller, and one who reads back is left where they are', async () => {
 const chat = await open();
 const tall = async (height: number) => { chat.view.style.height = `${height}px`; await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); };
 // Shorter before the event of the page's own scroll to the end has come.
 chat.view.scrollTop = chat.view.scrollHeight; await tall(330);
 await expect.poll(chat.fromEnd, { message: 'the note comes in' }).toBeLessThan(2);
 await tall(120);
 await expect.poll(chat.fromEnd, { message: 'the keyboard opens' }).toBeLessThan(2);
 await tall(400);
 await expect.poll(chat.fromEnd, { message: 'the keyboard closes' }).toBeLessThan(2);
 await chat.scroll(600);
 await tall(120);
 expect(chat.view.scrollTop, 'a reader who left the end').toBe(600);
});
