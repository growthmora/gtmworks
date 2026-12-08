import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps, ReactNode } from 'react';
import { render } from 'vitest-browser-react';
import { ConversationTurns } from '@/app/conversation-thread';
import ConversationView, { EngineLoaded } from '@/app/c/[slug]/conversations/[id]/conversation';
import { onThisClock } from '@/app/conversation/engine-run';
import { LanguageProvider } from '@/lib/i18n-client';
import type { ConversationRecord } from '@/lib/conversation-frame';
import type { LiveRun } from '@/app/run-activity';
import type { StepDetail } from '@/lib/step-detail.mjs';
import '@/app/tokens.css';
import '@/app/shell.css';

// #1549: while a Turn runs, the live line counts how long it has run, and the Step running now counts its own time, so a
// person never takes a long Turn for one that stopped. The page counts from the Turn's start its live read names, so a
// page opened mid-Turn shows the Turn's true time; the count stops at the Turn's end.
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/conversations/cv-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/app/conversation-archive-actions', () => ({ archiveConversations: vi.fn(), markConversations: vi.fn(async () => ({ state: 'refused' })) }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const at = '2026-12-07T10:14:00Z';
const asked = { id: 1, author: 'person' as const, author_name: 'Karim', body: 'Make me an Agent for the ads', created_at: at };
const working: ConversationRecord = { conversation: { id: 'cv-1', agent_id: 'a-1', agent_name: 'Lead', face: 'c-1' }, messages: [asked], usage: null, pending: true, failed: false, working: null, canStop: true };
const landed: ConversationRecord = { ...working, pending: false, canStop: false, messages: [asked,
 { id: 2, author: 'agent', author_name: 'Lead', body: 'Your Agent is ready.', created_at: at, steps: { list: [{ tool: 'skills_list', preview: null, state: 'done' }], seconds: 106 } }] };
const page = (language: 'en' | 'ar', children: ReactNode) => <LanguageProvider language={language}><div dir={language === 'ar' ? 'rtl' : 'ltr'}><div className="gw"><div className="chat">{children}</div></div></div></LanguageProvider>;
const chat = (language: 'en' | 'ar', record: ConversationRecord, view: LiveRun | null, details?: Map<string, StepDetail>) => page(language,
 <ConversationTurns slug="rs-learning" company="co-1" record={record} writer asked={() => {}} live={{ view, reply: '', working: record.pending, ...(details ? { details } : {}) }}/>);
const time = () => document.querySelector('.activity .activity__time');
const stepTime = () => document.querySelector('li[data-live] .step__time');
// The clock the page counts on: Date and the count's interval are the test's; the waits of `expect.poll` stay real.
const fakeClock = () => vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: new Date(at) });

test.each([
 ['en', 'Writing the reply…', 'Working for 1:13'],
 ['ar', 'بيكتب الرد…', 'شغّال بقاله 1:13'],
] as const)('in the %s interface, the live line shows how long the Turn has run, grows each second and stops at its end', async (language, writing, title) => {
 fakeClock();
 const view: LiveRun = { run: 'run_1', steps: [{ tool: 'skills_list', preview: null, state: 'done' }], now: null, since: Date.now() - 72_000 };
 const screen = await render(chat(language, working, view));
 await expect.poll(() => time()?.textContent).toBe('1:12');
 expect(document.querySelector('.activity__t')?.textContent).toBe(writing);
 // Left to right in both directions, and never told to the live region each second.
 expect(time()?.querySelector('bdi')?.getAttribute('dir')).toBe('ltr');
 expect(time()?.getAttribute('aria-hidden')).toBe('true');
 vi.advanceTimersByTime(1000);
 await expect.poll(() => time()?.textContent).toBe('1:13');
 expect(time()?.getAttribute('title')).toBe(title);
 vi.advanceTimersByTime(60_000);
 await expect.poll(() => time()?.textContent).toBe('2:13');
 // Its end was read: the count stops there while the reply is read.
 await screen.rerender(chat(language, working, { ...view, until: Date.now() }));
 vi.advanceTimersByTime(5000);
 await expect.poll(() => time()?.textContent).toBe('2:13');
});

test('a Turn whose start is not known shows no time, and a long one counts its hours', async () => {
 fakeClock();
 const screen = await render(chat('en', working, { run: 'run_1', steps: [], now: null }));
 await expect.poll(() => document.querySelector('.activity__t')?.textContent).toBe('Thinking…');
 expect(time()).toBeNull();
 await screen.rerender(chat('en', working, { run: 'run_1', steps: [], now: null, since: Date.now() - 3_725_000 }));
 await expect.poll(() => time()?.textContent).toBe('1:02:05');
});

test.each([
 ['en', 'Running', 'Running for 0:09'],
 ['ar', 'شغّال', 'شغّال بقاله 0:09'],
] as const)('in the %s interface, the Step running now counts its own time, and the finished reply reads Used N tools and its time as before', async (language, running, title) => {
 fakeClock();
 const now = { call: 'call_1', tool: 'terminal', preview: 'ls /work', since: Date.now() - 8000 };
 const detail: StepDetail = { fields: [], links: [], args: '{}', answer: null, error: null, seconds: null };
 const view: LiveRun = { run: 'run_1', steps: [], now, since: Date.now() - 40_000 };
 const screen = await render(chat(language, working, view, new Map([['call_1', detail]])));
 await expect.poll(() => stepTime()?.textContent).toBe('0:08');
 expect(time()?.textContent, 'the Turn counts its own time beside it').toBe('0:40');
 expect(stepTime()?.closest('.step__state')?.firstElementChild?.textContent).toBe(running);
 vi.advanceTimersByTime(1000);
 await expect.poll(() => stepTime()?.textContent).toBe('0:09');
 expect(stepTime()?.getAttribute('title')).toBe(title);
 expect(getComputedStyle(stepTime()!).animationName, 'only the number changes').toBe('none');
 // The reply landed: no count is left, and the reply's steps read as today.
 await screen.rerender(chat(language, landed, null));
 await expect.poll(() => document.querySelector('.steps__toggle')?.textContent).toBe(language === 'en' ? 'Used 1 tool · 1 min 46 sec' : 'استخدم 1 أداة · 1 دقيقة و46 ثانية');
 expect(document.querySelector('.activity__time, .step__time')).toBeNull();
});

// The page follows the open Turn on its live read (app/api/conversation-live): the view it reads says how long the Turn has
// run, and the page counts on from there, whenever it opened.
test('a page opened 40 seconds into a Turn shows about 40 seconds, not 0', async () => {
 const view = { run: 'run_1', steps: [], now: null, ran: 40_000 };
 // The read stays open, as it does while the Turn runs.
 const live = () => Promise.resolve(new Response(new ReadableStream({ start: control => control.enqueue(new TextEncoder().encode(`${JSON.stringify(view)}\n`)) }), { headers: { 'Content-Type': 'application/x-ndjson' } }));
 const read = () => Promise.resolve(Response.json({ state: 'found', messages: [asked], nextOffset: 1, hasMore: false }));
 vi.stubGlobal('fetch', (url: string) => url.startsWith('/api/conversation-live?') ? live() : url.includes('&intent=read') ? read() : url.includes('&intent=usage') ? Promise.resolve(Response.json({})) : new Promise<Response>(() => {}));
 const frame: ConversationRecord = { ...working, conversation: { ...working.conversation, id: 'cv-running-time' }, messages: [], pending: false };
 const screen = await render(<LanguageProvider language="en"><div className="gw"><ConversationView slug="rs-learning" agent={null} details={null} company="co-1" conversation={frame.conversation} title="" writer><EngineLoaded initial={frame} team={false} open/></ConversationView></div></LanguageProvider>);
 await expect.element(screen.getByText('Make me an Agent for the ads')).toBeVisible();
 await expect.poll(() => time()?.textContent).toMatch(/^0:4[01]$/);
});

// The views a Turn's live read sends arrive late by a varying delay: the start the page holds is the earliest reading of
// the same start, so the count never goes back; a start the server names anew (a retry began it again) is counted anew.
test('a view that arrives late does not move a running start forward, nor the start of a call after a view with none, and a new start is counted anew', () => {
 const first = onThisClock({ run: 'run_1', steps: [], now: { call: 'c1', tool: 'terminal', preview: null, ran: 5000 }, ran: 10_000, began: 1 }, null, 100_000);
 expect([first.since, first.now?.since]).toEqual([90_000, 95_000]);
 const late = onThisClock({ run: 'run_1', steps: [], now: { call: 'c1', tool: 'terminal', preview: null, ran: 6000 }, ran: 11_000, began: 1 }, first, 103_000);
 expect([late.since, late.now?.since]).toEqual([90_000, 95_000]);
 const sooner = onThisClock({ run: 'run_1', steps: [], now: null, ran: 14_000, began: 1 }, late, 103_500);
 expect(sooner.since).toBe(89_500);
 // A read opened again names no call made now first, then the same call, late: its start is still the one held.
 const back = onThisClock({ run: 'run_1', steps: [], now: { call: 'c1', tool: 'terminal', preview: null, ran: 8000 }, ran: 16_000, began: 1 }, sooner, 106_000);
 expect([back.since, back.now?.since]).toEqual([89_500, 95_000]);
 const again = onThisClock({ run: 'run_1', steps: [], now: null, ran: 1000, began: 2 }, sooner, 200_000);
 expect(again.since).toBe(199_000);
});
