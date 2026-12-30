import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { cleanup, render } from 'vitest-browser-react';
import ConversationView, { EngineLoaded } from '@/app/c/[slug]/conversations/[id]/conversation';
import { SidebarLive } from '@/app/sidebar-live';
import type { ConversationRecord } from '@/lib/conversation-frame';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

// #4477: the Engine writes a session's rows again in the middle of a Turn, as it does after a model switch. The person's
// message is then on another row than the one the live read names, with its own uid the same: a page that opens the
// Conversation (a reload, a second tab) draws it once, while the Turn runs and after it. #5220: the rest of what such a page draws
// of a Turn it joins on its way: a request restated by a compaction, the page of a long Turn that holds no message, and the time.
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs/conversations/cv-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/app/conversation-archive-actions', () => ({ archiveConversations: vi.fn(), markConversations: vi.fn(async () => ({ state: 'refused' })) }));
vi.mock('@/app/toast', () => ({ toast: vi.fn() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

const person = (id: number, row: number, uid: string, body: string) => ({ id, row, uid, turn: String(id), author: 'person' as const, author_name: 'Person', body, created_at: `2026-12-11T10:0${id}:00Z` });
const reply = (id: number, turn: number, body: string) => ({ id, turn: String(turn), author: 'agent' as const, author_name: 'Agent', body, created_at: `2026-12-11T10:0${turn}:30Z` });
const record: ConversationRecord = { conversation: { id: 'cv', agent_id: 'agent', agent_name: 'Agent', face: 'agent' }, messages: [], usage: null, pending: false, failed: false, working: null, canStop: false };

type Agent = ComponentProps<typeof ConversationView>['agent'];
async function open(id: string, messages: object[], { agent = null, hasMore = false, older = [], turn = true }: { agent?: Agent, hasMore?: boolean, older?: object[] | 'never' | 'fails', turn?: boolean } = {}) {
 vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
 vi.setSystemTime(new Date('2026-12-11T10:05:00Z'));
 let push: (line: object) => void = () => {};
 let close = () => {};
 const stream = new ReadableStream<Uint8Array>({ start: controller => { push = line => controller.enqueue(new TextEncoder().encode(`${JSON.stringify(line)}\n`)); close = () => controller.close(); } });
 const state = { at: '2026-12-11T10:03:00Z', messages, lives: turn ? 0 : 1 };
 vi.stubGlobal('fetch', (url: string) => {
  if (url.startsWith('/api/sidebar?')) return Promise.resolve(Response.json({ agents: {}, chats: [{ id, at: state.at, title: 'Chat' }] }));
  if (url.includes('&intent=read') && /offset=[1-9]/.test(url)) return older === 'never' ? new Promise<Response>(() => {}) : Promise.resolve(older === 'fails' ? new Response(null, { status: 502 }) : Response.json({ state: 'found', messages: older, nextOffset: 100, hasMore: false }));
  if (url.includes('&intent=read')) return Promise.resolve(Response.json({ state: 'found', messages: state.messages, nextOffset: hasMore ? 50 : state.messages.length, hasMore }));
  if (url.includes('&intent=usage') || url.includes('&intent=branches')) return Promise.resolve(Response.json({}));
  if (url.startsWith('/api/conversation-live?')) return Promise.resolve(state.lives++ ? new Response(`${JSON.stringify({ end: 'none' })}\n`) : new Response(stream, { headers: { 'Content-Type': 'application/x-ndjson' } }));
  return new Promise<Response>(() => {});
 });
 const frame = { ...record, conversation: { ...record.conversation, id } };
 await render(<SidebarLive company="co-1" person="p-1" agents={[]} states={{}}><><ConversationView slug="rs" agent={agent} details={null} company="co-1" conversation={frame.conversation} title="" writer>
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

const main = { id: 'ag-1', connection_id: 'c-1', name: 'Lead', main: true };
const welcome = () => document.querySelectorAll('.empty-chat').length;
const placeholder = () => document.querySelectorAll('.transcript .sk-msg').length;

// #5220: the Engine answers a request restated by a compaction alone, in its original's place, so the page never holds the
// original: the read's own row says which uids it stands for.
test('a request a compaction restated is one bubble while its Turn runs, before the session is read and after, and once it ended', async () => {
 const page = await open('cv-restated', []);
 page.push({ run: 't-1', steps: [], now: null });
 page.push({ sent: { turn: 't-1', text: 'The big job', row: 3, uid: 'u-3' } });
 await vi.advanceTimersByTimeAsync(300);
 await expect.poll(() => people('The big job')).toBe(1);
 page.state.messages = [{ ...person(1, 90, 'u-90', 'The big job'), standsFor: ['u-3'] }];
 page.state.at = '2026-12-11T10:04:00Z';
 page.push({ end: 'ended', run: 't-1', row: 3, uid: 'u-3' }); page.close();
 await vi.advanceTimersByTimeAsync(10000);
 await expect.poll(() => document.querySelector('.msg[data-live]')).toBeNull();
 expect(people('The big job'), 'after the read').toBe(1);
});

test('a page whose read holds only the restated request draws one bubble, though the live read names the original', async () => {
 const page = await open('cv-carrier', [{ ...person(1, 90, 'u-90', 'The big job'), standsFor: ['u-3'] }]);
 page.push({ run: 't-1', steps: [], now: null });
 page.push({ sent: { turn: 't-1', text: 'The big job', row: 3, uid: 'u-3' } });
 await vi.advanceTimersByTimeAsync(300);
 await expect.poll(() => document.querySelectorAll('.msg[data-live]').length).toBe(1);
 expect(people('The big job')).toBe(1);
});

// #5220: the newest page of a long Turn is all calls, so it draws no message: months of them may stand before it.
const calls = { run: 't-1', steps: [{ call: 'a', tool: 'terminal', preview: 'ls', state: 'done' }], now: null };
test('a main Agent\'s Conversation whose newest page is all one Turn\'s calls shows the placeholder, never the new chat\'s welcome', async () => {
 const page = await open('cv-long', [], { agent: main, hasMore: true, older: 'never' });
 page.push(calls);
 await vi.advanceTimersByTimeAsync(300);
 await expect.poll(() => document.querySelectorAll('.msg[data-live]').length).toBe(1);
 expect(placeholder()).toBeGreaterThan(0);
 // Its lines are as wide as the transcript's column, not shrunk into a strip in the middle of it.
 const line = document.querySelector('.transcript .sk-msg:last-child')!; const column = document.querySelector('.transcript > .transcript__col')!;
 expect(line.getBoundingClientRect().width).toBeGreaterThan(column.getBoundingClientRect().width * 0.8);
 expect(welcome()).toBe(0);
});

test('the messages before that Turn take the placeholder\'s place, and a read of them that failed says so', async () => {
 const page = await open('cv-long-read', [], { agent: main, hasMore: true, older: [person(1, 1, 'u-1', 'First ask'), reply(2, 1, 'first answer')] });
 page.push(calls);
 await vi.advanceTimersByTimeAsync(300);
 await expect.poll(() => people('First ask')).toBe(1);
 expect([placeholder(), welcome()]).toEqual([0, 0]);
 await cleanup();
 const failed = await open('cv-long-failed', [], { agent: main, hasMore: true, older: 'fails' });
 failed.push(calls);
 await vi.advanceTimersByTimeAsync(300);
 await expect.poll(() => document.querySelector('.transcript [data-outcome="unread"]')).not.toBeNull();
 expect([placeholder(), welcome()]).toEqual([0, 0]);
});

test('an empty Conversation with a main Agent and no Turn shows the welcome', async () => {
 await open('cv-new', [], { agent: main, turn: false });
 await vi.advanceTimersByTimeAsync(300);
 await expect.poll(welcome).toBe(1);
 expect(placeholder()).toBe(0);
});

// #5220: a message sent long ago is not dated by when this page was opened.
test('a message drawn from the live read shows when it was sent, not when the page was opened', async () => {
 const page = await open('cv-sent-time', []);
 page.push({ run: 't-1', steps: [], now: null });
 page.push({ sent: { turn: 't-1', text: 'Sent a while ago', ago: 26 * 60_000, row: 3, uid: 'u-3' } });
 await vi.advanceTimersByTimeAsync(300);
 await expect.poll(() => people('Sent a while ago')).toBe(1);
 const at = new Date('2026-12-11T09:39:00Z');
 const time = document.querySelector('.msg[data-author=person] time');
 expect(new Date(time!.getAttribute('datetime')!).getTime() - at.getTime()).toBeLessThan(60_000);
 expect(new Date(time!.getAttribute('datetime')!).getTime()).toBeGreaterThanOrEqual(at.getTime());
});
