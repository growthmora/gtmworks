import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps, ReactNode } from 'react';
import { render } from 'vitest-browser-react';
import { ConversationTurns } from '@/app/conversation-thread';
import ConversationView, { EngineLoaded } from '@/app/c/[slug]/conversations/[id]/conversation';
import { onThisClock } from '@/app/conversation/engine-run';
import type { ConversationRecord } from '@/lib/conversation-frame';
import type { LiveRun } from '@/app/run-activity';
import type { StepDetail } from '@/lib/step-detail.mjs';
import '@/app/tokens.css';
import '@/app/shell.css';

// #1549, #5660: while a Turn runs, the line in its reply counts how long what it says now has run: the call made now, else the thinking,
// since the Turn began or its last call ended, so a person never takes a long Turn for one that stopped. The page counts from the
// start its live read names, so a page opened mid-Turn shows the true time; the count goes with the Turn's end.
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/conversations/cv-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/app/conversation-archive-actions', () => ({ archiveConversations: vi.fn(), markConversations: vi.fn(async () => ({ state: 'refused' })) }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const at = '2026-12-07T10:14:00Z';
const asked = { id: 1, author: 'person' as const, author_name: 'Karim', body: 'Make me an Agent for the ads', created_at: at };
const working: ConversationRecord = { conversation: { id: 'cv-1', agent_id: 'a-1', agent_name: 'Lead', face: 'c-1' }, messages: [asked], usage: null, pending: true, failed: false, working: null, canStop: true };
const landed: ConversationRecord = { ...working, pending: false, canStop: false, messages: [asked,
 { id: 2, author: 'agent', author_name: 'Lead', body: 'Your Agent is ready.', created_at: at, steps: { list: [{ tool: 'skills_list', preview: null, state: 'done' }], seconds: 106 } }] };
const page = (children: ReactNode) => <><div><div className="gw"><div className="chat">{children}</div></div></div></>;
const chat = (record: ConversationRecord, view: LiveRun | null, details?: Map<string, StepDetail>) => page(
 <ConversationTurns slug="rs-learning" company="co-1" record={record} writer asked={() => {}} live={{ view, reply: '', working: record.pending, ...(details ? { details } : {}) }}/>);
const time = () => document.querySelector('li[data-live] .steps__time');
const saying = () => document.querySelector('.steps__said')?.textContent;
// The clock the page counts on: Date and the count's interval are the test's; the waits of `expect.poll` stay real.
const fakeClock = () => vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: new Date(at) });

test('the live line shows how long the Agent has thought, grows each second and goes at the Turn\'s end', async () => {
 fakeClock();
 const view: LiveRun = { run: 'run_1', steps: [], now: null, since: Date.now() - 72_000 };
 const screen = await render(chat(working, view));
 await expect.poll(() => time()?.textContent).toBe('1m 12s');
 expect(saying()).toBe('Thinking');
 // Left to right in both directions, and never told to the live region each second.
 expect(time()?.querySelector('bdi')?.getAttribute('dir')).toBe('ltr');
 expect(time()?.getAttribute('aria-hidden')).toBe('true');
 expect(document.querySelector('li[data-live] [role=status]')?.textContent).toBe('Thinking');
 vi.advanceTimersByTime(1000);
 await expect.poll(() => time()?.textContent).toBe('1m 13s');
 expect(time()?.getAttribute('title')).toBe('Working for 1m 13s');
 await screen.rerender(chat(working, { ...view, until: Date.now() }));
 await expect.poll(time).toBeNull();
});

test('what started at a time not known shows none, and a long one counts its hours', async () => {
 fakeClock();
 const screen = await render(chat(working, { run: 'run_1', steps: [], now: null }));
 await expect.poll(saying).toBe('Thinking');
 expect(time()).toBeNull();
 await screen.rerender(chat(working, { run: 'run_1', steps: [], now: null, since: Date.now() - 3_725_000 }));
 await expect.poll(() => time()?.textContent).toBe('1h 2m');
});

test('the call made now counts its own time, the thinking after it since it ended, and the finished reply none', async () => {
 fakeClock();
 const now = { call: 'call_1', tool: 'terminal', preview: 'ls /work', since: Date.now() - 8000 };
 const detail: StepDetail = { fields: [], links: [], args: '{}', answer: null, error: null, seconds: null };
 const view: LiveRun = { run: 'run_1', steps: [], now, since: Date.now() - 40_000 };
 const screen = await render(chat(working, view, new Map([['call_1', detail]])));
 await expect.poll(() => [saying(), time()?.textContent]).toEqual(['Running a command', '8s']);
 vi.advanceTimersByTime(1000);
 await expect.poll(() => time()?.textContent).toBe('9s');
 expect(getComputedStyle(time()!).animationName, 'only the number changes').toBe('none');
 const steps = [{ call: 'call_1', tool: 'terminal', preview: 'ls /work', state: 'done' as const }];
 await screen.rerender(chat(working, { ...view, steps, now: null, rested: Date.now() - 2000 }));
 await expect.poll(() => [saying(), time()?.textContent]).toEqual(['Thinking', '2s']);
 // The reply landed: no count is left, and its line says what was done.
 await screen.rerender(chat(landed, null));
 await expect.poll(() => document.querySelector('.steps__toggle')?.textContent).toBe('Looked at its Skills');
 expect(document.querySelector('.activity__time, .steps__time')).toBeNull();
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
 const screen = await render(<><div className="gw"><ConversationView slug="rs-learning" agent={null} details={null} company="co-1" conversation={frame.conversation} title="" writer><EngineLoaded initial={frame} team={false} open/></ConversationView></div></>);
 await expect.element(screen.getByText('Make me an Agent for the ads')).toBeVisible();
 await expect.poll(() => time()?.textContent).toMatch(/^4[01]s$/);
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
 expect([late.rested, sooner.rested], 'the call ended as this page read it').toEqual([undefined, 103_500]);
 expect(onThisClock({ run: 'run_1', steps: [], now: null, ran: 20_000, began: 1 }, sooner, 109_500).rested).toBe(103_500);
 // The end the server tells is held as a start is, and a page that opened after it counts from it too (#5660).
 expect(onThisClock({ run: 'run_1', steps: [], now: null, ran: 14_000, idle: 4000, began: 1 }, null, 103_500).rested).toBe(99_500);
 const rests = onThisClock({ run: 'run_1', steps: [], now: null, ran: 14_000, idle: 4000, began: 1 }, null, 103_500);
 expect(onThisClock({ run: 'run_1', steps: [], now: null, ran: 15_000, idle: 5000, began: 1 }, rests, 105_000).rested).toBe(99_500);
 // A read opened again names no call made now first, then the same call, late: its start is still the one held.
 const back = onThisClock({ run: 'run_1', steps: [], now: { call: 'c1', tool: 'terminal', preview: null, ran: 8000 }, ran: 16_000, began: 1 }, sooner, 106_000);
 expect([back.since, back.now?.since]).toEqual([89_500, 95_000]);
 const again = onThisClock({ run: 'run_1', steps: [], now: null, ran: 1000, began: 2 }, sooner, 200_000);
 expect(again.since).toBe(199_000);
});
