import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import ConversationView, { EngineLoaded } from '@/app/c/[slug]/conversations/[id]/conversation';
import { SidebarLive } from '@/app/sidebar-live';
import type { ConversationRecord } from '@/lib/conversation-frame';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';
import { readsApart } from './reads-apart';

// #3028: the session's read can hold a Turn's reply before the live read tells that Turn's steps, words or end (the Engine
// stores the reply as it ends, while its events to the page are still on their way). The reply is then drawn once, from
// the session, and the live turn of that Turn is no longer drawn beside it.
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq/conversations/cv-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/app/conversation-archive-actions', () => ({ archiveConversations: vi.fn(), markConversations: vi.fn(async () => ({ state: 'refused' })) }));
vi.mock('@/app/toast', () => ({ toast: vi.fn() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

const asked = { id: 1, row: 1, turn: '1', author: 'person' as const, author_name: 'Omar', body: 'Count it', created_at: '2026-12-11T10:00:00Z' };
const reply = { id: 3, turn: '1', author: 'agent' as const, author_name: 'Ads', body: 'counted', created_at: '2026-12-11T10:00:02Z', steps: { list: [{ tool: 'skills_list', label: 'skills_list', state: 'done' as const }], seconds: 1 } };
const record: ConversationRecord = { conversation: { id: 'cv-ahead', agent_id: 'ads', agent_name: 'Ads', face: 'ads' }, messages: [], usage: null, pending: false, failed: false, working: null, canStop: false };

function engine(id: string) {
 let push: (line: object) => void = () => {};
 const stream = new ReadableStream<Uint8Array>({ start: controller => { push = line => controller.enqueue(new TextEncoder().encode(`${JSON.stringify(line)}\n`)); } });
 const state = { replied: false, at: '2026-12-11T10:00:00Z', messages: null as object[] | null };
 vi.stubGlobal('fetch', (url: string) => {
  if (url.startsWith('/api/sidebar?')) return Promise.resolve(Response.json({ agents: {}, chats: [{ id, at: state.at, title: 'Count', turn: 't-1' }] }));
  if (url.includes('&intent=read')) return Promise.resolve(Response.json({ state: 'found', messages: state.messages ?? (state.replied ? [asked, reply] : [asked]), nextOffset: 2, hasMore: false }));
  if (url.includes('&intent=usage')) return Promise.resolve(Response.json({}));
  // The live read stays open on the Turn: its steps, its words and its end are still on their way.
  if (url.startsWith('/api/conversation-live?')) return Promise.resolve(new Response(stream, { headers: { 'Content-Type': 'application/x-ndjson' } }));
  return new Promise<Response>(() => {});
 });
 return { state, pushLine: (line: object) => push(line) };
}

test('a session read that holds the open Turn\'s reply draws it once, and the live turn of that Turn goes', async () => {
 vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
 vi.setSystemTime(new Date(2026, 11, 11, 12, 0, 0));
 const id = 'cv-ahead-1';
 const fake = engine(id);
 const frame = { ...record, conversation: { ...record.conversation, id } };
 await render(<SidebarLive company="co-1" person="p-1" agents={[]} states={{}}><><ConversationView slug="pq" agent={null} details={null} company="co-1" conversation={frame.conversation} title="" writer>
  <EngineLoaded initial={frame} team={false} open/></ConversationView></></SidebarLive>);
 // The page found the Turn open: the person's message (row 1) and the Agent at work on it.
 fake.pushLine({ run: 't-1', steps: [], now: null });
 fake.pushLine({ sent: { turn: 't-1', text: asked.body, row: 1 } });
 await vi.advanceTimersByTimeAsync(100);
 await expect.poll(() => document.querySelectorAll('.msg[data-live]').length).toBe(1);
 // The sidebar's first read is the page's baseline (the open while the Turn is still at its activity).
 await vi.advanceTimersByTimeAsync(5000);
 // The Turn ends in the Engine, which stores its reply; the sidebar's poll names newer activity and the page reads the session.
 fake.state.replied = true; fake.state.at = '2026-12-11T10:00:02Z';
 await vi.advanceTimersByTimeAsync(10000);
 await expect.poll(() => document.querySelector('.msg[data-author=agent]:not([data-live])')?.textContent ?? '').toContain('counted');
 expect(document.querySelectorAll('.msg[data-live]').length, 'the live turn is not drawn beside its reply').toBe(0);
 expect(document.querySelectorAll('.msg[data-author=agent]').length).toBe(1);
});

test('a session read that holds only an earlier Turn\'s reply keeps the live turn of the Turn at work on a newer row', async () => {
 vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
 vi.setSystemTime(new Date(2026, 11, 11, 12, 0, 0));
 const id = 'cv-ahead-2';
 const fake = engine(id);
 const newer = { id: 4, row: 4, turn: '4', author: 'person' as const, author_name: 'Omar', body: 'Count again', created_at: '2026-12-11T10:01:00Z' };
 fake.state.messages = [asked, reply, newer];
 const frame = { ...record, conversation: { ...record.conversation, id } };
 await render(<SidebarLive company="co-1" person="p-1" agents={[]} states={{}}><><ConversationView slug="pq" agent={null} details={null} company="co-1" conversation={frame.conversation} title="" writer>
  <EngineLoaded initial={frame} team={false} open/></ConversationView></></SidebarLive>);
 fake.pushLine({ run: 't-1', steps: [], now: null });
 fake.pushLine({ sent: { turn: 't-1', text: newer.body, row: 4 } });
 fake.state.at = '2026-12-11T10:01:02Z';
 await vi.advanceTimersByTimeAsync(10000);
 await expect.poll(() => document.querySelector('.msg[data-author=agent]:not([data-live])')?.textContent ?? '').toContain('counted');
 expect(document.querySelectorAll('.msg[data-live]').length, 'the newer Turn still works').toBe(1);
});

// #3891: the sidebar's first read names the Conversation the page opened, at the activity it already had: that is the
// page's baseline, not a change, so the open reads its newest page and its usage once, never again on the first poll.
test('an open reads its newest page and its usage once, though the sidebar names the Conversation', async () => {
 vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
 vi.setSystemTime(new Date(2026, 11, 11, 12, 0, 0));
 const id = 'cv-ahead-once';
 const reads: string[] = [];
 let usage = 0;
 const messages = [asked, reply];
 vi.stubGlobal('fetch', readsApart((url: string) => {
  if (url.startsWith('/api/sidebar?')) return Promise.resolve(Response.json({ agents: {}, chats: [{ id, at: '2026-12-11T10:00:02Z', title: 'Count' }] }));
  if (url.includes('&intent=read')) { reads.push(url); return Promise.resolve(Response.json({ state: 'found', messages, nextOffset: messages.length, hasMore: false })); }
  if (url.includes('&intent=usage')) { usage += 1; return Promise.resolve(Response.json({})); }
  if (url.includes('&intent=branches')) return Promise.resolve(Response.json({}));
  if (url.startsWith('/api/conversation-live?')) return Promise.resolve(new Response(`${JSON.stringify({ end: 'none' })}\n`));
  return new Promise<Response>(() => {});
 }));
 const frame = { ...record, conversation: { ...record.conversation, id } };
 await render(<SidebarLive company="co-1" person="p-1" agents={[]} states={{}}><><ConversationView slug="pq" agent={null} details={null} company="co-1" conversation={frame.conversation} title="" writer>
  <EngineLoaded initial={frame} team={false}/></ConversationView></></SidebarLive>);
 await vi.advanceTimersByTimeAsync(100);
 await expect.poll(() => document.querySelectorAll('.msg[data-author=person]').length).toBe(1);
 await vi.advanceTimersByTimeAsync(5100);
 await vi.advanceTimersByTimeAsync(2000);
 expect(reads.length).toBe(1);
 expect(usage).toBe(1);
});

// #5302: a page drawn while a Turn was open, which ended before the page's live read began. The live read finds no Turn and
// the session cannot be read yet: nothing works, so the Agent is not drawn thinking while the read is asked again.
test('a page opened on a Turn already over does not keep the Agent thinking while the session cannot be read', async () => {
 vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
 vi.setSystemTime(new Date(2026, 11, 11, 12, 0, 0));
 const id = 'cv-over-unread';
 const over = Promise.withResolvers<void>();
 let fails = true; let failed = 0;
 vi.stubGlobal('fetch', (url: string) => {
  if (url.startsWith('/api/sidebar?')) return Promise.resolve(Response.json({ agents: {}, chats: [{ id, at: asked.created_at, title: 'Count', turn: null }] }));
  if (url.includes('&intent=read')) { if (fails) { failed += 1; return Promise.reject(new TypeError('Failed to fetch')); } return Promise.resolve(Response.json({ state: 'found', messages: [asked, reply], nextOffset: 2, hasMore: false })); }
  if (url.includes('&intent=usage')) return Promise.resolve(Response.json({}));
  if (url.startsWith('/api/conversation-live?')) return over.promise.then(() => new Response(`${JSON.stringify({ end: 'none' })}\n`, { headers: { 'Content-Type': 'application/x-ndjson' } }));
  return new Promise<Response>(() => {});
 });
 const frame = { ...record, conversation: { ...record.conversation, id } };
 await render(<SidebarLive company="co-1" person="p-1" agents={[]} states={{}}><><ConversationView slug="pq" agent={null} details={null} company="co-1" conversation={frame.conversation} title="" writer>
  <EngineLoaded initial={frame} team={false} open/></ConversationView></></SidebarLive>);
 await vi.advanceTimersByTimeAsync(100);
 await expect.poll(() => document.querySelectorAll('.msg[data-live]').length).toBe(1); // until the live read answers, the Turn is thought open
 over.resolve();
 await vi.advanceTimersByTimeAsync(3000);
 await expect.poll(() => document.querySelectorAll('.msg[data-live]').length).toBe(0);
 expect(failed).toBeGreaterThan(1);
 // The read is still asked again: once it lands the reply is drawn.
 fails = false;
 await vi.advanceTimersByTimeAsync(20000);
 await expect.poll(() => document.querySelector('.msg[data-author=agent]:not([data-live])')?.textContent ?? '').toContain('counted');
});

// #5302: the same, but the page had drawn words of the reply before its connection was lost: they are the only copy, so they stay.
test('words already drawn stay when the connection comes back to a Turn that is over and the session cannot be read', async () => {
 vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
 vi.setSystemTime(new Date(2026, 11, 11, 12, 0, 0));
 const id = 'cv-over-words'; let lives = 0, failed = 0;
 const lines = (all: object[], more: boolean) => new Response(new ReadableStream<Uint8Array>({ start: controller => { for (const one of all) controller.enqueue(new TextEncoder().encode(`${JSON.stringify(one)}\n`)); if (!more) controller.close(); } }));
 vi.stubGlobal('fetch', (url: string) => {
  if (url.startsWith('/api/sidebar?')) return Promise.resolve(Response.json({ agents: {}, chats: [{ id, at: asked.created_at, title: 'Count', turn: null }] }));
  if (url.includes('&intent=read')) { failed += 1; return Promise.reject(new TypeError('Failed to fetch')); }
  if (url.includes('&intent=usage')) return Promise.resolve(Response.json({}));
  if (url.startsWith('/api/conversation-live?')) { lives += 1; return Promise.resolve(lives === 1 ? lines([{ run: 't-1', steps: [], now: null }, { delta: 'Half a reply' }], true) : lines([{ end: 'none' }], false)); }
  return new Promise<Response>(() => {});
 });
 const frame = { ...record, conversation: { ...record.conversation, id } };
 await render(<SidebarLive company="co-1" person="p-1" agents={[]} states={{}}><><ConversationView slug="pq" agent={null} details={null} company="co-1" conversation={frame.conversation} title="" writer>
  <EngineLoaded initial={frame} team={false} open/></ConversationView></></SidebarLive>);
 const live = () => document.querySelector('.msg[data-live]')?.textContent ?? '';
 await vi.advanceTimersByTimeAsync(1000);
 await expect.poll(live).toContain('Half a reply');
 const before = failed;
 window.dispatchEvent(new Event('online'));
 await vi.advanceTimersByTimeAsync(5000);
 expect(lives).toBe(2); expect(failed).toBeGreaterThan(before);
 expect(live()).toContain('Half a reply');
});
