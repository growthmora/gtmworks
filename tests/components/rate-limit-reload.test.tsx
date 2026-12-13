import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import ConversationView, { EngineLoaded } from '@/app/c/[slug]/conversations/[id]/conversation';
import { SidebarLive } from '@/app/sidebar-live';
import { LanguageProvider } from '@/lib/i18n-client';
import { localeFor } from '@/lib/i18n.mjs';
import type { ConversationRecord } from '@/lib/conversation-frame';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';
import { toast } from '@/app/toast';

// A page opened after a provider's usage limit (#2520): the limit a Turn ended on is read again from the server, so a
// reset three days away still shows its day and offers Retry; the press arms the retry and the page then follows it,
// saying when it is sent. A reset today is retried by itself, so the page opened meanwhile follows the retry waiting.
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs/conversations/cv-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/app/conversation-archive-actions', () => ({ archiveConversations: vi.fn(), markConversations: vi.fn(async () => ({ state: 'refused' })) }));
vi.mock('@/app/toast', () => ({ toast: vi.fn() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
// Noon of a fixed day, so a retry minutes ahead is today whenever the suite runs.
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 11, 12, 0, 0)); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

const asked = { id: 1, author: 'person' as const, author_name: 'Omar', body: 'Plan the December campaign', created_at: '2026-12-10T17:05:00Z' };
const record: ConversationRecord = { conversation: { id: 'cv-limit', agent_id: 'ads', agent_name: 'Ads', face: 'ads' }, messages: [], usage: null, pending: false, failed: false, working: null, canStop: false };
const hours = 3600_000;
let opens = 0;
// The Engine's session holds the person's message and no reply; `posts` are the writes the page sent.
function server(live: object[]) {
 const posts: Record<string, unknown>[] = [];
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  if (init?.method === 'POST') { posts.push(JSON.parse(String(init.body))); return Promise.resolve(Response.json({ retry: { run: 't-armed', in: 78 * hours } })); }
  if (url.includes('&intent=read')) return Promise.resolve(Response.json({ state: 'found', messages: [asked], nextOffset: 1, hasMore: false }));
  if (url.includes('&intent=usage')) return Promise.resolve(Response.json({}));
  if (url.startsWith('/api/conversation-live?')) return Promise.resolve(new Response(live.map(line => `${JSON.stringify(line)}\n`).join(''), { headers: { 'Content-Type': 'application/x-ndjson' } }));
  return new Promise<Response>(() => {});
 });
 return posts;
}
const page = (language: 'en' | 'ar', { limited, open = false }: { limited?: string, open?: boolean }) => {
 const frame = { ...record, conversation: { ...record.conversation, id: `${record.conversation.id}-${++opens}` } };
 return <LanguageProvider language={language}><div dir={language === 'ar' ? 'rtl' : 'ltr'}><ConversationView slug="rs" agent={null} details={null} company="co-1" conversation={frame.conversation} title="" writer>
  <EngineLoaded initial={frame} team={false} open={open} limited={limited}/></ConversationView></div></LanguageProvider>;
};
const dayOf = (at: number, language: 'en' | 'ar') => new Intl.DateTimeFormat(localeFor(language), { weekday: 'long', day: 'numeric', month: 'short' }).format(at);
const note = (outcome: string) => document.querySelector(`.note[data-outcome="${outcome}"]`);

test.each([
 ['en', 'ran out of its allowance', 'Retry when it resets'],
 ['ar', 'خلّص الحصة بتاعته', 'جرّب تاني لما تتجدّد'],
] as const)('in the %s interface, a page opened after a limit three days away names the day, and Retry arms the retry and shows when it is sent', async (language, out, arm) => {
 const reset = Date.now() + 78 * hours;
 const posts = server([{ retry: { run: 't-armed', in: 78 * hours } }]);
 const screen = await render(page(language, { limited: new Date(reset).toISOString() }));
 await expect.poll(() => note('rate-limit')?.textContent).toContain(out);
 expect(note('rate-limit')?.textContent).toContain(dayOf(reset, language));
 expect(note('retry-at'), 'nothing is retried before the press').toBeNull();
 expect(posts).toEqual([]);
 await screen.getByRole('button', { name: arm, exact: true }).click();
 expect(posts).toEqual([{ company: 'co-1', conversation: expect.any(String), intent: 'arm', resetsAt: reset }]);
 // The press's retry is the Conversation's open Turn: its line names the day it is sent.
 await expect.poll(() => note('retry-at')?.textContent).toContain(dayOf(reset, language));
 expect(note('rate-limit'), 'the limit line gives way to the retry\'s').toBeNull();
});

test('a page opened while a retry today waits follows it and shows its time and count', async () => {
 server([{ retry: { run: 't-near', in: 5 * 60_000 } }]);
 await render(page('en', { open: true }));
 await expect.poll(() => note('retry-at')?.querySelector('[data-left]') ?? null).toBeTruthy();
});

// #3028: the person's Turn a usage limit ended is read from the session as its line under their message, with its reset,
// though the Engine's wake failed after it; that wake's end says it did not finish, never that anyone stopped it.
test('a usage limit read from the session is drawn under the person\'s message, and a wake that failed after it is no stop', async () => {
 const reset = Date.now() + 78 * hours;
 const session = [asked,
  { id: 2, author: 'engine', author_name: '', body: '', created_at: '2026-12-10T17:25:00Z', kind: 'limit', turn: '1', resets: new Date(reset).toISOString() },
  { id: 3, author: 'engine', author_name: '', body: 'Facebook post', created_at: '2026-12-11T09:51:00Z', kind: 'notice', turn: '3', notice: { task: 't_45be8db8', title: 'Facebook post', state: 'gaveUp' } },
  { id: 4, author: 'agent', author_name: 'Ads', body: '', created_at: '2026-12-11T09:54:00Z', turn: '3', cut: true, steps: { list: [], seconds: null } }];
 vi.stubGlobal('fetch', (url: string) => {
  if (url.includes('&intent=read')) return Promise.resolve(Response.json({ state: 'found', messages: session, nextOffset: session.length, hasMore: false }));
  if (url.includes('&intent=usage')) return Promise.resolve(Response.json({}));
  if (url.startsWith('/api/conversation-live?')) return Promise.resolve(new Response('{"end":"none"}\n', { headers: { 'Content-Type': 'application/x-ndjson' } }));
  return new Promise<Response>(() => {});
 });
 await render(page('en', {}));
 await expect.poll(() => note('rate-limit')?.textContent).toContain('ran out of its allowance');
 const limit = note('rate-limit')!;
 expect(limit.textContent).toContain(dayOf(reset, 'en'));
 expect(limit.getAttribute('role'), 'a line of the thread, not an alert').toBeNull();
 // Under the person's message, before the wake's line.
 const kinds = [...document.querySelectorAll('.turns > li')].map(item => item.getAttribute('data-kind') ?? item.getAttribute('data-author'));
 expect(kinds.slice(0, 3)).toEqual(['person', 'limit', 'notice']);
 expect(document.querySelector('.turns > li[data-author="person"]')?.nextElementSibling?.getAttribute('data-kind')).toBe('limit');
 expect(document.body.textContent).not.toContain('Stopped.');
 expect(note('cut')?.textContent).toContain('Cut off');
});

// #3028 review: the limit is the Turn's line, not a message that answered: the person's message is still the one with no
// reply, and Try again sends it once the limit has gone.
test('a usage limit read from the session keeps Try again under the person\'s message', async () => {
 const session = [asked, { id: 2, author: 'engine', author_name: '', body: '', created_at: '2026-12-10T17:25:00Z', kind: 'limit', turn: '1' }];
 vi.stubGlobal('fetch', (url: string) => {
  if (url.includes('&intent=read')) return Promise.resolve(Response.json({ state: 'found', messages: session, nextOffset: session.length, hasMore: false }));
  if (url.includes('&intent=usage')) return Promise.resolve(Response.json({}));
  if (url.startsWith('/api/conversation-live?')) return Promise.resolve(new Response('{"end":"none"}\n', { headers: { 'Content-Type': 'application/x-ndjson' } }));
  return new Promise<Response>(() => {});
 });
 await render(page('en', {}));
 await expect.poll(() => note('rate-limit')?.textContent).toContain('hit the rate limit');
 await expect.poll(() => note('no-reply')?.querySelector('button')?.textContent).toBe('Try again');
});

// #2924: a Cancel of the retry that fails says the retry was not cancelled and why, never a send's words about a message
// still in the box, in both languages.
test.each([
 ['en', 'conversationEngineNotReached', 'The retry was not cancelled: the agent engine could not be reached. Try again.'],
 ['en', 'conversationFailed', 'The retry was not cancelled: the request did not go through. Try again.'],
 ['ar', 'conversationEngineNotReached', 'ماقدرناش نلغي المحاولة: محرك الوكلاء مش متاح دلوقتي. جرّب تاني.'],
] as const)('in the %s interface, a Cancel of the retry refused with %s says the retry was not cancelled', async (language, error, said) => {
 const posts: Record<string, unknown>[] = [];
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  if (init?.method === 'POST') { posts.push(JSON.parse(String(init.body))); return Promise.resolve(Response.json({ error }, { status: error === 'conversationFailed' ? 500 : 502 })); }
  if (url.includes('&intent=read')) return Promise.resolve(Response.json({ state: 'found', messages: [asked], nextOffset: 1, hasMore: false }));
  if (url.includes('&intent=usage')) return Promise.resolve(Response.json({}));
  if (url.startsWith('/api/conversation-live?')) return Promise.resolve(new Response(`${JSON.stringify({ retry: { run: 't-near', in: 5 * 60_000 } })}\n`, { headers: { 'Content-Type': 'application/x-ndjson' } }));
  return new Promise<Response>(() => {});
 });
 vi.mocked(toast).mockClear();
 const screen = await render(page(language, { open: true }));
 await expect.poll(() => note('retry-at')).toBeTruthy();
 await screen.getByRole('button', { name: language === 'en' ? 'Cancel' : 'إلغاء', exact: true }).click();
 await expect.poll(() => vi.mocked(toast).mock.calls.length).toBe(1);
 expect(posts).toEqual([{ company: 'co-1', conversation: expect.any(String), run: 't-near', intent: 'stop' }]);
 const [text] = vi.mocked(toast).mock.calls[0];
 expect(text).toBe(said);
 expect(text).not.toMatch(/message|box|رسالت|المربع/);
});

// #2669: the Engine's wait line is the Turn's while it runs: the Turn's end line lets it go at once, not only once the
// session's read after it came back.
test('the wait line clears as the Turn\'s end is read, while the session\'s read after it is still on its way', async () => {
 const wait = 'rate limited — resets in ~3d 6h, retrying in 600s (attempt 1/3)';
 let push: (line: object) => void = () => {};
 const stream = new ReadableStream<Uint8Array>({ start: controller => { push = line => controller.enqueue(new TextEncoder().encode(`${JSON.stringify(line)}\n`)); } });
 let reads = 0;
 vi.stubGlobal('fetch', (url: string) => {
  // The page's first read of the session answers; the read after the Turn's end does not come back in this test.
  if (url.includes('&intent=read')) return ++reads === 1 ? Promise.resolve(Response.json({ state: 'found', messages: [asked], nextOffset: 1, hasMore: false })) : new Promise<Response>(() => {});
  if (url.includes('&intent=usage')) return Promise.resolve(Response.json({}));
  if (url.startsWith('/api/conversation-live?')) return Promise.resolve(new Response(stream, { headers: { 'Content-Type': 'application/x-ndjson' } }));
  return new Promise<Response>(() => {});
 });
 await render(page('en', { open: true }));
 push({ run: 't-wait', steps: [] });
 push({ wait });
 await expect.poll(() => document.querySelector('.activity')?.textContent ?? '').toContain(wait);
 push({ end: 'ended', run: 't-wait' });
 await expect.poll(() => document.querySelector('.activity__wait')).toBeNull();
 expect(document.body.textContent).not.toContain(wait);
});

// #2669: a tab left idle while another tab's Turn ended on a limit a day or more away learns of the held limit from the
// sidebar's poll, with no reload, and offers Retry; once the limit goes (armed or replaced elsewhere), the offer goes.
// #2669 review: a poll that tells the limit while the live read is still open waits for that read, which then ends with no
// Turn open; the offer is drawn then, though later polls tell the same limit.
test('a limit the poll told while the live read was open is offered once that read ends with no Turn', async () => {
 vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
 vi.setSystemTime(new Date(2026, 11, 11, 12, 0, 0));
 const reset = Date.now() + 78 * hours;
 const id = `${record.conversation.id}-${opens + 1}`;
 const chats = [[{ id, at: '2026-12-11T10:00:00Z', title: 'Plan', limited: reset }]];
 let release = () => {};
 const held = new Promise<Response>(resolve => { release = () => resolve(new Response('{"end":"none"}\n', { headers: { 'Content-Type': 'application/x-ndjson' } })); });
 let lives = 0;
 vi.stubGlobal('fetch', (url: string) => {
  if (url.startsWith('/api/sidebar?')) return Promise.resolve(Response.json({ agents: {}, chats: chats[0] }));
  if (url.includes('&intent=read')) return Promise.resolve(Response.json({ state: 'found', messages: [asked], nextOffset: 1, hasMore: false }));
  if (url.includes('&intent=usage')) return Promise.resolve(Response.json({}));
  if (url.startsWith('/api/conversation-live?')) return lives++ === 0 ? held : Promise.resolve(new Response('{"end":"none"}\n', { headers: { 'Content-Type': 'application/x-ndjson' } }));
  return new Promise<Response>(() => {});
 });
 await render(<SidebarLive company="co-1" person="p-1" agents={[]} states={{}}>{page('en', { open: true })}</SidebarLive>);
 await vi.advanceTimersByTimeAsync(10000);
 expect(lives, 'the live read is open').toBe(1);
 expect(note('rate-limit'), 'the poll does not replace an open read').toBeNull();
 release();
 await vi.advanceTimersByTimeAsync(100);
 await expect.poll(() => note('rate-limit')?.textContent).toContain('Retry when it resets');
});

// CodeRabbit on #3034: the Turn the open read followed ends well, and its end does not clear the newer limit the poll told
// meanwhile, which the poll does not tell again while it holds.
test('a limit the poll told while a Turn ran is offered once that Turn ends well', async () => {
 vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
 vi.setSystemTime(new Date(2026, 11, 11, 12, 0, 0));
 const reset = Date.now() + 78 * hours;
 const id = `${record.conversation.id}-${opens + 1}`;
 let push: (line: object) => void = () => {};
 let close = () => {};
 const stream = new ReadableStream<Uint8Array>({ start: controller => { push = line => controller.enqueue(new TextEncoder().encode(`${JSON.stringify(line)}\n`)); close = () => controller.close(); } });
 let lives = 0;
 vi.stubGlobal('fetch', (url: string) => {
  if (url.startsWith('/api/sidebar?')) return Promise.resolve(Response.json({ agents: {}, chats: [{ id, at: '2026-12-11T10:00:00Z', title: 'Plan', limited: reset }] }));
  if (url.includes('&intent=read')) return Promise.resolve(Response.json({ state: 'found', messages: [asked], nextOffset: 1, hasMore: false }));
  if (url.includes('&intent=usage')) return Promise.resolve(Response.json({}));
  if (url.startsWith('/api/conversation-live?')) return lives++ === 0 ? Promise.resolve(new Response(stream, { headers: { 'Content-Type': 'application/x-ndjson' } })) : Promise.resolve(new Response('{"end":"none"}\n', { headers: { 'Content-Type': 'application/x-ndjson' } }));
  return new Promise<Response>(() => {});
 });
 await render(<SidebarLive company="co-1" person="p-1" agents={[]} states={{}}>{page('en', { open: true })}</SidebarLive>);
 push({ run: 't-done', steps: [] });
 await vi.advanceTimersByTimeAsync(10000);
 expect(note('rate-limit'), 'the poll does not replace an open read').toBeNull();
 push({ end: 'ended', run: 't-done' });
 close();
 await vi.advanceTimersByTimeAsync(100);
 await expect.poll(() => note('rate-limit')?.textContent).toContain('Retry when it resets');
});

test('an idle tab offers Retry for a limit another tab\'s Turn reached, and takes the offer back once the limit goes', async () => {
 vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
 vi.setSystemTime(new Date(2026, 11, 11, 12, 0, 0));
 const reset = Date.now() + 78 * hours;
 const id = `${record.conversation.id}-${opens + 1}`;
 const chats = [[{ id, at: '2026-12-11T10:00:00Z', title: 'Plan' }], [{ id, at: '2026-12-11T10:00:00Z', title: 'Plan', limited: reset }], [{ id, at: '2026-12-11T10:00:00Z', title: 'Plan' }]];
 let poll = 0;
 vi.stubGlobal('fetch', (url: string) => {
  if (url.startsWith('/api/sidebar?')) return Promise.resolve(Response.json({ agents: {}, chats: chats[Math.min(poll++, chats.length - 1)] }));
  if (url.includes('&intent=read')) return Promise.resolve(Response.json({ state: 'found', messages: [asked], nextOffset: 1, hasMore: false }));
  if (url.includes('&intent=usage')) return Promise.resolve(Response.json({}));
  if (url.startsWith('/api/conversation-live?')) return Promise.resolve(new Response('{"end":"none"}\n', { headers: { 'Content-Type': 'application/x-ndjson' } }));
  return new Promise<Response>(() => {});
 });
 await render(<SidebarLive company="co-1" person="p-1" agents={[]} states={{}}>{page('en', {})}</SidebarLive>);
 await vi.advanceTimersByTimeAsync(5000);
 expect(note('rate-limit'), 'no limit is held yet').toBeNull();
 await vi.advanceTimersByTimeAsync(5000);
 await expect.poll(() => note('rate-limit')?.textContent).toContain('ran out of its allowance');
 expect(note('rate-limit')?.textContent).toContain(dayOf(reset, 'en'));
 expect(note('rate-limit')?.textContent).toContain('Retry when it resets');
 await vi.advanceTimersByTimeAsync(5000);
 await expect.poll(() => note('rate-limit')).toBeNull();
});
