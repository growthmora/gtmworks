import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { useLayoutEffect, useRef, type ComponentProps } from 'react';
import { page as browser } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { ConversationTurns } from '@/app/conversation-thread';
import { useStandsStill } from '@/app/conversation/scroll-place';
import type { ConversationRecord } from '@/lib/conversation-frame';
import type { LiveRun } from '@/app/run-activity';
import type { ShownSteer } from '@/app/conversation/engine-run';
import '@/app/tokens.css';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/conversations/cv-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
beforeEach(() => { localStorage.clear(); });
afterEach(async () => { getSelection()?.removeAllRanges(); vi.unstubAllGlobals(); await browser.viewport(1440, 900); });

// #5811: the rows of an Agent's work come in and fold away with no press of the reader's, and what they read stays where it is
// (app/conversation/held-work.tsx). `anchored` false: a browser that holds no place by itself, as Safari does not.
const at = '2026-06-10T10:14:00Z';
const long = Array.from({ length: 40 }, (_, n) => `Line ${n} of the plan.`).join('\n\n');
const asked = [{ id: 1, author: 'person' as const, author_name: 'Omar', body: long, created_at: at }, { id: 2, author: 'agent' as const, author_name: 'Ads', body: long, created_at: at }, { id: 3, author: 'person' as const, author_name: 'Omar', body: 'Plan the campaign', created_at: at }];
const record: ConversationRecord = { conversation: { id: 'cv-1', agent_id: 'a-1', agent_name: 'Ads', face: 'c-1' }, messages: asked, usage: null, pending: true, failed: false, working: null, canStop: true };
const steps = (count: number) => Array.from({ length: count }, (_, n) => ({ call: `call_${n}`, tool: `tool_${n}`, preview: null, state: 'done' as const }));
const words = (count: number) => Array.from({ length: count }, (_, n) => `Part ${n} of the reply.`).join('\n\n');
function Chat({ now, live, anchored = true, names = false }: { now: ConversationRecord, live: { view: LiveRun | null, reply?: string, steers?: ShownSteer[], working: boolean }, anchored?: boolean, names?: boolean }) {
 const view = useRef<HTMLDivElement>(null);
 const stands = useStandsStill(view, () => {});
 // The page keeps who is at the end there, as useReaderPlace does.
 useLayoutEffect(() => { if (view.current?.dataset.follows && !stands(view.current)) view.current.scrollTop = view.current.scrollHeight; });
 return <div className="gw"><div className="transcript" ref={view} style={{ height: 600, overflowAnchor: anchored ? 'auto' : 'none' }}><div className="transcript__col">
  <ConversationTurns slug="pq-learning" company="co-1" record={now} writer names={names} asked={() => {}} live={{ reply: '', ...live }}/></div></div></div>;
}
const working = (count: number, reply = words(12), more: Partial<ComponentProps<typeof Chat>> = {}, steers?: ShownSteer[]) => <Chat {...more} now={record} live={{ view: { run: 'run_1', steps: steps(count), now: null }, reply, steers, working: true }}/>;
const landed = (count: number, reply = words(12), more: Partial<ComponentProps<typeof Chat>> = {}) => <Chat {...more} now={{ ...record, pending: false, canStop: false, messages: [...asked, { id: 4, author: 'agent', author_name: 'Ads', body: reply, created_at: at, steps: { list: steps(count).map(({ call: _, ...step }) => step), seconds: 9 } }] }} live={{ view: null, working: false }}/>;
const view = () => document.querySelector<HTMLElement>('.transcript')!;
const line = () => [...document.querySelectorAll<HTMLElement>('.steps__toggle')].at(-1)!;
const part = (n: number) => [...document.querySelectorAll<HTMLElement>('.bubble--agent p')].find(each => each.textContent === `Part ${n} of the reply.`)!;
const from = (what: Element) => what.getBoundingClientRect().top - view().getBoundingClientRect().top;
const end = () => view().scrollHeight - view().scrollTop - view().clientHeight;
const drawn = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
const put = async (what: Element, top: number) => { view().scrollTop += from(what) - top; await drawn(); };

for (const anchored of [true, false]) for (const names of [false, true]) {
 const where = `${names ? 'a Team chat' : 'a private Conversation'}${anchored ? '' : ', in a browser that holds no place'}`;
 const more = { anchored, names };

 test(`the words read under the card stay put as rows come over them and as they fold (${where})`, async () => {
  const screen = await render(working(3, words(40), more));
  await expect.poll(() => document.querySelectorAll('.step').length).toBe(3);
  await put(part(8), 200);
  for (const count of [5, 8, 12]) { await screen.rerender(working(count, words(40), more)); await drawn(); expect(from(part(8)), `${count} calls`).toBeCloseTo(200, 0); }
  await screen.rerender(landed(12, words(40), more)); await drawn();
  expect(line().getAttribute('aria-expanded')).toBe('false');
  expect(from(part(8)), 'folded').toBeCloseTo(200, 0);
 });

 test(`the words read over the card stay put though the chat grows too short to reach them, and no gap is left behind (${where})`, async () => {
  const screen = await render(working(9, words(3), more));
  await expect.poll(() => document.querySelectorAll('.step').length).toBe(8);
  const message = document.querySelectorAll('.turns > li')[2];
  await put(line(), view().clientHeight - 250);
  const place = from(message); expect(end()).toBeGreaterThan(80);
  await screen.rerender(landed(9, words(3), more)); await drawn();
  expect(line().getAttribute('aria-expanded')).toBe('false');
  expect(from(message)).toBeCloseTo(place, 0);
  // Scrolled up and down again, the chat ends at its last message.
  view().scrollTop -= 500; await drawn(); view().scrollTop = view().scrollHeight; await drawn();
  const last = document.querySelector('.transcript__col')!.lastElementChild!.previousElementSibling ?? document.querySelector('.turns')!;
  expect(view().getBoundingClientRect().bottom - last.getBoundingClientRect().bottom).toBeLessThan(60);
 });

 test(`a reader in the middle of the rows is left at the line that says what they were (${where})`, async () => {
  const screen = await render(working(9, '', more));
  await expect.poll(() => document.querySelectorAll('.step').length).toBe(8);
  view().style.height = '160px'; await drawn();
  await put(document.querySelectorAll('.step')[1], 50); expect(end()).toBeGreaterThan(80);
  await screen.rerender(landed(9, words(40), more)); await drawn();
  expect(from(line())).toBeCloseTo(44, 0);
 });
}

test('a part a steer cut folds with the words under it where they were', async () => {
 const screen = await render(working(6, words(40)));
 await expect.poll(() => document.querySelectorAll('.step').length).toBe(6);
 await put(part(8), 200);
 await screen.rerender(working(6, words(40), {}, [{ id: 's1', text: 'Totals only', state: 'landed', after: 6 }])); await drawn();
 expect(document.querySelector('.steps__toggle')!.getAttribute('aria-expanded')).toBe('false');
 expect(from(part(8))).toBeCloseTo(200, 0);
});

test('a reader at the end is left to the page, which keeps them there', async () => {
 const screen = await render(working(9));
 view().dataset.follows = '1'; await screen.rerender(working(9)); await drawn();
 expect(end()).toBeLessThan(1);
 await screen.rerender(landed(9)); await drawn();
 expect(end()).toBeLessThan(1);
 expect(document.querySelector<HTMLElement>('.transcript__col')!.style.minHeight, 'no room held').toBe('');
});

test('words chosen at the end stay under the hand as the rows fold', async () => {
 const screen = await render(working(9));
 view().dataset.follows = '1'; await screen.rerender(working(9)); await drawn();
 const chosen = part(10); getSelection()!.selectAllChildren(chosen);
 const place = from(chosen);
 await screen.rerender(landed(9)); await drawn();
 expect(from(chosen)).toBeCloseTo(place, 0);
});

test('in a chat shorter than its screen, which stands at the bottom, words chosen over the card stay under the hand as the rows fold', async () => {
 const short = { ...record, messages: asked.slice(2) };
 const shown = (live: boolean) => <Chat now={live ? short : { ...short, pending: false, canStop: false, messages: [...short.messages, { id: 4, author: 'agent' as const, author_name: 'Ads', body: words(1), created_at: at, steps: { list: steps(6).map(({ call: _, ...step }) => step), seconds: 9 } }] }}
  live={live ? { view: { run: 'run_1', steps: steps(6), now: null }, reply: words(1), working: true } : { view: null, working: false }}/>;
 const screen = await render(shown(true));
 view().style.height = '800px'; await expect.poll(() => document.querySelectorAll('.step').length).toBe(6); await drawn();
 expect(view().scrollHeight).toBe(view().clientHeight);
 const chosen = document.querySelector('.bubble--user')!; getSelection()!.selectAllChildren(chosen);
 const place = from(chosen); expect(place).toBeGreaterThan(100);
 await screen.rerender(shown(false)); await drawn();
 expect(line().getAttribute('aria-expanded')).toBe('false');
 expect(from(chosen)).toBeCloseTo(place, 0);
});
