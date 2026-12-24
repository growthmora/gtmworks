import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { ComposerPlaceProvider } from '@/app/composer-place';
import TeamChat from '@/app/c/[slug]/team/[agent]/team-chat';
import en from '@/lib/messages/areas/team-chat.en.json';
import type { ConversationMessage } from '@/lib/conversations';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/team/ag-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); sessionStorage.clear(); });

// A Team chat a year old: "Load earlier messages" put its page above and then threw the reader to the chat's end, and so did
// every message anyone else wrote, so its history could not be read back.
const message = (id: number): ConversationMessage => ({ id, author: 'person', author_name: 'Karim', body: `Message ${id}`, created_at: new Date(1_790_000_000_000 + id * 60_000).toISOString() });
const from = (first: number, count: number) => Array.from({ length: count }, (_, at) => message(first + at));

async function open() {
 let newest = from(100, 30), writing = true;
 vi.stubGlobal('fetch', vi.fn(async (url: string, options?: RequestInit) => {
  if (url.startsWith('/api/team-chat-live')) return new Response(new ReadableStream<Uint8Array>({ start: () => {} }));
  if (url.startsWith('/api/team-chat') && options?.method === 'POST') return Response.json({ run: 'r-1' });
  if (url.includes('offset=')) return Response.json({ messages: from(70, 30), writing, failedMessage: null, more: true, runEnd: null, nextOffset: 60 });
  if (url.startsWith('/api/team-chat')) return Response.json({ messages: newest, writing, failedMessage: null, more: true, runEnd: null, nextOffset: newest.length });
  return Response.json({});
 }));
 const screen = await render(<div className="gw" style={{ height: 600, display: 'flex' }}><ComposerPlaceProvider place={{ company: 'co-1', owner: false, person: 'p-1' }}>
  <TeamChat slug="rs-learning" company="co-1" agent={{ id: 'ag-1', name: 'Mona' }} personName="Laila" writer writing more nextOffset={30}
   record={{ conversation: { id: 'ag-1', agent_id: 'ag-1', agent_name: 'Mona', face: 'ag-1' }, messages: newest, usage: null, pending: false, failed: false, working: null, canStop: false }}/></ComposerPlaceProvider></div>);
 const view = screen.container.querySelector<HTMLElement>('.transcript')!;
 Object.assign(view.style, { height: '400px', overflowY: 'auto', flex: 'none' });
 const topOf = (id: number) => { const row = [...view.querySelectorAll<HTMLElement>('.turns > li')].find(each => each.textContent?.includes(`Message ${id}`) && !each.textContent.includes(`Message ${id}0`)); return row ? row.getBoundingClientRect().top - view.getBoundingClientRect().top : null; };
 const fromEnd = () => view.scrollHeight - view.scrollTop - view.clientHeight;
 const scroll = async (top: number) => { view.scrollTop = top; await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); };
 return { screen, view, topOf, fromEnd, scroll, lands: (count: number) => { newest = from(100, 30 + count); writing = true; } };
}

test('earlier messages are read above the reader, who stays on the message they were at', async () => {
 const chat = await open();
 await chat.scroll(0);
 const before = chat.topOf(100)!;
 await chat.screen.getByRole('button', { name: en.teamChatEarlier }).click();
 await expect.poll(() => chat.topOf(70)).not.toBeNull();
 expect(Math.abs(chat.topOf(100)! - before), 'the first message read before stands where it stood').toBeLessThan(2);
 expect(chat.fromEnd()).toBeGreaterThan(400);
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
 await chat.scroll(300);
 await tall(120);
 expect(chat.view.scrollTop, 'a reader who left the end').toBe(300);
});
