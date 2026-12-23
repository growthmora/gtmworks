import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import ConversationView, { EngineLoaded } from '@/app/c/[slug]/conversations/[id]/conversation';
import { SidebarLive } from '@/app/sidebar-live';
import type { ConversationRecord } from '@/lib/conversation-frame';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

// #4477: the Engine writes a session's rows again in the middle of a Turn, as it does after a model switch. The person's
// message is then on another row than the one the live read names, with its own uid the same: a page that opens the
// Conversation (a reload, a second tab) draws it once, while the Turn runs and after it.
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs/conversations/cv-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/app/conversation-archive-actions', () => ({ archiveConversations: vi.fn(), markConversations: vi.fn(async () => ({ state: 'refused' })) }));
vi.mock('@/app/toast', () => ({ toast: vi.fn() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

const person = (id: number, row: number, uid: string, body: string) => ({ id, row, uid, turn: String(id), author: 'person' as const, author_name: 'Person', body, created_at: `2026-12-11T10:0${id}:00Z` });
const reply = (id: number, turn: number, body: string) => ({ id, turn: String(turn), author: 'agent' as const, author_name: 'Agent', body, created_at: `2026-12-11T10:0${turn}:30Z` });
const record: ConversationRecord = { conversation: { id: 'cv', agent_id: 'agent', agent_name: 'Agent', face: 'agent' }, messages: [], usage: null, pending: false, failed: false, working: null, canStop: false };

async function open(id: string, messages: object[]) {
 vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
 vi.setSystemTime(new Date('2026-12-11T10:05:00Z'));
 let push: (line: object) => void = () => {};
 let close = () => {};
 const stream = new ReadableStream<Uint8Array>({ start: controller => { push = line => controller.enqueue(new TextEncoder().encode(`${JSON.stringify(line)}\n`)); close = () => controller.close(); } });
 const state = { at: '2026-12-11T10:03:00Z', messages, lives: 0 };
 vi.stubGlobal('fetch', (url: string) => {
  if (url.startsWith('/api/sidebar?')) return Promise.resolve(Response.json({ agents: {}, chats: [{ id, at: state.at, title: 'Chat' }] }));
  if (url.includes('&intent=read')) return Promise.resolve(Response.json({ state: 'found', messages: state.messages, nextOffset: state.messages.length, hasMore: false }));
  if (url.includes('&intent=usage') || url.includes('&intent=branches')) return Promise.resolve(Response.json({}));
  if (url.startsWith('/api/conversation-live?')) return Promise.resolve(state.lives++ ? new Response(`${JSON.stringify({ end: 'none' })}\n`) : new Response(stream, { headers: { 'Content-Type': 'application/x-ndjson' } }));
  return new Promise<Response>(() => {});
 });
 const frame = { ...record, conversation: { ...record.conversation, id } };
 await render(<SidebarLive company="co-1" person="p-1" agents={[]} states={{}}><><ConversationView slug="rs" agent={null} details={null} company="co-1" conversation={frame.conversation} title="" writer>
  <EngineLoaded initial={frame} team={false} open/></ConversationView></></SidebarLive>);
 return { state, push: (line: object) => push(line), close: () => close() };
}
const drawn = () => [...document.querySelectorAll('.msg[data-author=person] .msg__body, .msg[data-author=person]')].filter(each => !each.querySelector('.msg__body')).map(each => each.textContent ?? '');
const people = (words: string) => drawn().filter(text => text.includes(words)).length;

test('a message the Engine wrote on another row is drawn once on a page opened while its Turn runs, and after the Turn', async () => {
 const before = [person(1, 1, 'u-1', 'First ask'), reply(2, 1, 'first answer')];
 const page = await open('cv-rewritten', [...before, person(3, 23, 'u-3', 'Second ask')]);
 page.push({ run: 't-1', steps: [], now: null });
 // The live read names the row the send was answered with, then the message's own uid once the server knows it.
 page.push({ sent: { turn: 't-1', text: 'Second ask', row: 3, uid: 'u-3' } });
 await vi.advanceTimersByTimeAsync(300);
 await expect.poll(() => document.querySelectorAll('.msg[data-live]').length).toBe(1);
 expect(people('Second ask'), 'while the Turn runs').toBe(1);
 page.state.messages = [...page.state.messages, reply(4, 3, 'second answer')];
 page.state.at = '2026-12-11T10:04:00Z';
 page.push({ end: 'ended', run: 't-1', row: 3, uid: 'u-3' }); page.close();
 await vi.advanceTimersByTimeAsync(10000);
 await expect.poll(() => document.body.textContent).toContain('second answer');
 expect(people('Second ask'), 'after the Turn').toBe(1);
});

test('the same words sent again are a second message, though the first is on a row of its own', async () => {
 // The session's read does not hold the second send yet: the live read alone names it.
 const page = await open('cv-twice', [person(1, 21, 'u-1', 'Go on'), reply(2, 1, 'went on')]);
 page.push({ run: 't-2', steps: [], now: null });
 page.push({ sent: { turn: 't-2', text: 'Go on', row: 3, uid: 'u-3' } });
 await vi.advanceTimersByTimeAsync(300);
 await expect.poll(() => people('Go on')).toBe(2);
 page.state.messages = [...page.state.messages, person(3, 23, 'u-3', 'Go on'), reply(4, 3, 'went on again')];
 page.state.at = '2026-12-11T10:04:00Z';
 page.push({ end: 'ended', run: 't-2', row: 3, uid: 'u-3' }); page.close();
 await vi.advanceTimersByTimeAsync(10000);
 await expect.poll(() => document.body.textContent).toContain('went on again');
 expect(people('Go on')).toBe(2);
});
