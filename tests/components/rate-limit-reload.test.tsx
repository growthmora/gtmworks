import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import ConversationView, { EngineLoaded } from '@/app/c/[slug]/conversations/[id]/conversation';
import { LanguageProvider } from '@/lib/i18n-client';
import { localeFor } from '@/lib/i18n.mjs';
import type { ConversationRecord } from '@/lib/conversation-frame';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

// A page opened after a provider's usage limit (#2520): the limit a Turn ended on is read again from the server, so a
// reset three days away still shows its day and offers Retry; the press arms the retry and the page then follows it,
// saying when it is sent. A reset today is retried by itself, so the page opened meanwhile follows the retry waiting.
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs/conversations/cv-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/app/conversation-archive-actions', () => ({ archiveConversations: vi.fn(), markConversations: vi.fn(async () => ({ state: 'refused' })) }));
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
