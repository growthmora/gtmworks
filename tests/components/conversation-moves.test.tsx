import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import { createRef, type ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { cdp, page, userEvent } from 'vitest/browser';
// Gives cdp() Playwright's session type (its send), as the config's provider does at run time.
import type {} from '@vitest/browser-playwright';
import ConversationView, { EngineLoaded } from '@/app/c/[slug]/conversations/[id]/conversation';
import { keepsEnd, newBelow, placeOf } from '@/lib/conversation-moves';
import { TranscriptMoves } from '@/app/conversation-moves';
import type { ConversationRecord } from '@/lib/conversation-frame';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';
import '@/app/conversation.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/chat', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/app/conversation-archive-actions', () => ({ archiveConversations: vi.fn() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));

// Moving inside a long Conversation (#1480): the rail of the person's prompts, the prompt kept in view over its long
// answer, and Scroll to bottom with the count of the messages that landed below.
type Messages = ConversationRecord['messages'];
// The Engine's session, newest last; a read gives the newest `page` messages from its offset back, as the route does.
let session: Messages = [];
let pageSize = 1000;
const reads: number[] = [];
// A read of an older page waits for this, when a test holds it.
let held: Promise<void> | null = null;
const never = () => new Promise<Response>(() => {});
beforeEach(() => {
 session = []; pageSize = 1000; reads.length = 0; held = null;
 vi.stubGlobal('fetch', async (url: string) => {
  if (url.includes('&intent=usage')) return Response.json({});
  if (!url.includes('&intent=read')) return never();
  const offset = Number(new URLSearchParams(url.slice(url.indexOf('?'))).get('offset') ?? 0);
  reads.push(offset);
  if (offset && held) await held;
  const end = session.length - offset, start = Math.max(0, end - pageSize);
  return Response.json({ state: 'found', messages: session.slice(start, end), nextOffset: offset + (end - start), hasMore: start > 0 });
 });
});
afterEach(() => { vi.unstubAllGlobals(); });

const long = (n: number) => Array.from({ length: 40 }, (_, line) => `Day ${line + 1} of part ${n}: two posts, one reel, a check of the numbers.`).join('\n');
const at = (minute: number) => `2026-06-10T10:${String(minute).padStart(2, '0')}:00Z`;
// `count` prompts, each followed by a long answer; ids count up from `from`.
const talk = (count: number, from = 1): Messages => Array.from({ length: count }, (_, index) => {
 const n = from + index;
 return [
  { id: n * 10, author: 'person' as const, author_name: 'Nour', body: `Prompt ${n}: draft part ${n} of the plan\nwith the numbers`, created_at: at(n) },
  { id: n * 10 + 1, author: 'agent' as const, author_name: 'Mira', body: long(n), created_at: at(n) },
 ];
}).flat();

const scrollTo = (view: HTMLElement, top: number) => { view.scrollTop = top; view.dispatchEvent(new Event('scroll')); };
let opens = 0;
const open = async (messages: Messages, { width = 1440 }: { width?: number } = {}) => {
 await page.viewport(width, 800);
 session = messages;
 const id = `cv-moves-${++opens}`;
 const frame: ConversationRecord = { conversation: { id, agent_id: null, agent_name: 'Mira', face: 'c-2' }, messages: [], usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false };
 const screen = await render(<div className="gw" style={{ height: '800px' }}><>
  <ConversationView slug="pq-learning" agent={null} details={null} company="co-1" conversation={frame.conversation} title="Week 2" writer><EngineLoaded initial={frame} team={false}/></ConversationView>
 </></div>);
 const transcript = () => screen.container.querySelector<HTMLElement>('.transcript')!;
 await expect.poll(() => screen.container.querySelectorAll('[data-prompt]').length).toBeGreaterThan(0);
 // Put the reader at the end this Conversation opened on.
 scrollTo(transcript(), transcript().scrollHeight);
 // The rail marks the prompt in view a frame later, later still on a busy machine: the last one, before a test goes on (#5518).
 await expect.poll(() => screen.container.querySelector('.rail') && !screen.container.querySelector('.rail__i:last-child [aria-current="true"]')).toBeFalsy();
 return { screen, transcript };
};
// How far a prompt's top sits below the transcript's own top, as the reader sees it.
const below = (view: HTMLElement, id: number) => view.querySelector(`[data-prompt="${id}"]`)!.getBoundingClientRect().top - view.getBoundingClientRect().top;
// The scroll top that puts a prompt's top at `y` below the transcript's top.
// A smooth scroll runs for about a second: a jump is awaited until it lands, for as long as that takes.
const landing = 5000;
const topFor = (view: HTMLElement, id: number, y: number) => view.scrollTop + below(view, id) - y;

test('the prompt in view is the last one past a third of the way down; it is kept while its answer is read, and Scroll to bottom shows past 240px', () => {
 const prompts = [{ id: 1, top: 100, bottom: 160 }, { id: 2, top: 1000, bottom: 1060 }, { id: 3, top: 2000, bottom: 2060 }];
 const view = (scrollTop: number) => ({ scrollTop, clientHeight: 600, scrollHeight: 3000, head: 64 });
 expect(placeOf(prompts, view(0))).toEqual({ current: 1, kept: null, away: true });
 expect(placeOf(prompts, view(900))).toEqual({ current: 2, kept: null, away: true });
 expect(placeOf(prompts, view(1200)), 'scrolled into the answer, the prompt is kept').toEqual({ current: 2, kept: 2, away: true });
 expect(placeOf(prompts, view(1900)), 'the next prompt takes its place').toEqual({ current: 3, kept: null, away: true });
 expect(placeOf(prompts, view(2400)), 'at the end, nothing is left under it to read').toEqual({ current: 3, kept: null, away: false });
 expect(placeOf([], view(0))).toEqual({ current: null, kept: null, away: true });
});

test('only messages drawn below the first one the reader had count, never their own and never older pages', () => {
 const m = (key: number, mine = false) => ({ key, mine });
 const seen = new Set([1, 2]);
 expect(newBelow(seen, [m(1, true), m(2)])).toBe(0);
 expect(newBelow(seen, [m(0), m(1, true), m(2), m(3, true), m(4), m(5)])).toBe(2);
 // More than a page landed while the tab was away: the newest page replaces what was drawn, all of it newer.
 expect(newBelow(seen, [m(7, true), m(8), m(9)]), 'the newest page drawn in place of what they had').toBe(2);
 // The next Run's reply is drawn above the prompts still queued behind it, which they had.
 expect(newBelow(new Set([1, 2, 3]), [m(1, true), m(2), m(4), m(3, true)]), 'a reply drawn above a queued prompt').toBe(1);
 // A live reply they had is drawn again as the stored reply when its Turn ends: the same reply, not a new one.
 const live = { key: 2, after: 1 };
 expect(newBelow(new Set([1, 2]), [m(1, true), m(3)], live), 'the live reply stored').toBe(0);
 expect(newBelow(new Set([1, 2]), [m(1, true), m(3), m(4)], live), 'and one more after it').toBe(1);
 expect(newBelow(new Set([1, 2]), [m(1, true), m(2), m(4)], live), 'still live').toBe(1);
 // A Run that fails stores no reply: its live turn goes, nothing takes its place, and the next reply is new.
 expect(newBelow(new Set([1, 2]), [m(1, true)], live), 'failed').toBe(0);
 expect(newBelow(new Set([1, 2]), [m(1, true), m(5, true), m(6)], live), 'failed, then a new prompt and its reply').toBe(1);
});

const seen = (scrollTop: number, scrollHeight: number, clientHeight: number) => ({ scrollTop, scrollHeight, clientHeight });
// #2325: the page put the reader at the end, the answer folded as it was measured, the browser clamped the scroll it
// asked for to the shorter content, and the composer grew before that scroll's event came.
test('a scroll the browser clamped from the page\'s own end keeps it, though a frame took 300px before its event came', () => {
 expect(keepsEnd({ top: 1863, client: 711 }, null, seen(295, 1006, 411), true), 'clamped under a folded answer, then the composer grew').toBe(true);
 expect(keepsEnd({ top: 595, client: 411 }, null, seen(595, 1006, 211), true), 'a frame that shrank after the page put it at the end').toBe(true);
 expect(keepsEnd({ top: 1863, client: 711 }, null, seen(400, 1006, 411), true), 'a person scrolled up from where the page put them').toBe(false);
 expect(keepsEnd(null, null, seen(400, 1006, 411), true), 'a person scrolled up with no page\'s ask pending and nothing seen').toBe(false);
});

// #2380: the same clamp, its event coming after the page's own ask was consumed: what the page last saw of the place
// and size says whether the size explains the place.
test('a scroll a size change made is not the person scrolling, with no ask of the page\'s pending', () => {
 const was = seen(3106, 3817, 711);
 expect(keepsEnd(null, was, seen(2000, 3817, 711), true), 'up from the end, the sizes held').toBe(false);
 expect(keepsEnd(null, was, seen(754, 1465, 411), true), 'a fold shortened the content and the composer took its height, before the clamp\'s event').toBe(true);
 expect(keepsEnd(null, was, seen(754, 1465, 711), true), 'the content alone, at the end the fold left').toBe(true);
 expect(keepsEnd(null, was, seen(2917, 3817, 900), true), 'the box alone, at the end it leaves when it grows').toBe(true);
 expect(keepsEnd(null, seen(1054, 1800, 411), seen(654, 1465, 411), true), 'the person scrolled up while the answer folded: below the end the fold left').toBe(false);
 expect(keepsEnd(null, was, seen(0, 600, 300), true), 'the content now shorter than the box it had: the place is clamped to 0, not to a negative end').toBe(true);
 expect(keepsEnd(null, was, was, true), 'nothing moved').toBe(true);
 expect(keepsEnd(null, was, seen(754, 1465, 411), false), 'a size change does not bring back a reader it left 300px from the end').toBe(false);
 expect(keepsEnd(null, was, seen(754, 1465, 711), false), 'but one the content carried to the end is at it, as before').toBe(true);
 expect(keepsEnd(null, was, seen(3100, 3817, 711), true), 'a few pixels up from the end is still the end').toBe(true);
});

for (const [rail, mark] of [['Your prompts in this Conversation', /^Prompt 2 of 4, \d\d:\d\d.*: Prompt 2: draft part 2 of the plan$/]] as const) test(`a Conversation of four prompts has a rail with one mark per prompt, named by its number, time and first line; three prompts have none`, async () => {
 const short = await open(talk(3));
 await expect.element(short.screen.getByRole('navigation', { name: rail })).not.toBeInTheDocument();
 short.screen.unmount();
 const { screen } = await open(talk(4));
 const nav = screen.getByRole('navigation', { name: rail });
 await expect.element(nav).toBeVisible();
 expect(nav.getByRole('button').all()).toHaveLength(4);
 expect(nav.getByRole('button').nth(1).element().getAttribute('aria-label')).toMatch(mark);
 // The transcript opens at its end, so the last prompt is the one in view.
 await expect.element(nav.getByRole('button').nth(3)).toHaveAttribute('aria-current', 'true');
});

test('pressing a mark scrolls its prompt to just under the head, rings it, makes it the current mark and says it', async () => {
 const { screen, transcript } = await open(talk(5));
 const view = transcript();
 const pad = parseFloat(getComputedStyle(view).paddingTop);
 const marks = screen.getByRole('navigation', { name: 'Your prompts in this Conversation' }).getByRole('button');
 await marks.nth(1).click();
 await expect.poll(() => Math.abs(below(view, 20) - pad), { timeout: landing }).toBeLessThan(1);
 await expect.element(marks.nth(1)).toHaveAttribute('aria-current', 'true');
 await expect.element(marks.nth(4)).not.toHaveAttribute('aria-current');
 await expect.poll(() => screen.container.querySelector('.transcript-pane > [aria-live]')?.textContent).toMatch(/^Your prompt at \d\d:\d\d.*: Prompt 2: draft part 2 of the plan$/);
});

test('a prompt pressed while the messages before the oldest are read is where the view stays once they land', async () => {
 pageSize = 8;
 let release = () => {};
 held = new Promise(resolve => { release = resolve; });
 const { screen, transcript } = await open(talk(6));
 const view = transcript();
 const pad = parseFloat(getComputedStyle(view).paddingTop);
 const marks = screen.getByRole('navigation', { name: 'Your prompts in this Conversation' }).getByRole('button');
 await marks.first().click();
 await expect.poll(() => reads).toEqual([0, 8]);
 await marks.nth(2).click();
 await expect.poll(() => Math.abs(below(view, 50) - pad), { timeout: landing }).toBeLessThan(1);
 // The scroll's last event comes a frame after it lands; the place it keeps is taken from that event.
 await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame);
 release();
 await expect.poll(() => marks.all().length).toBe(6);
 // Two frames: the one a landing left waiting would take, and one after it.
 await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame);
 expect(screen.container.querySelector('.transcript-pane > [aria-live]')?.textContent).toMatch(/Prompt 5: draft part 5/);
 expect(Math.abs(below(view, 50) - pad), 'kept where it landed, to the whole pixel the page is put back by').toBeLessThanOrEqual(1);
});

test('messages landing at the end while the messages before the oldest are read leave the prompt in view where it is, then and once the page lands', async () => {
 pageSize = 8;
 let release = () => {};
 held = new Promise(resolve => { release = resolve; });
 const { screen, transcript } = await open(talk(6));
 const view = transcript();
 const pad = parseFloat(getComputedStyle(view).paddingTop);
 const marks = screen.getByRole('navigation', { name: 'Your prompts in this Conversation' }).getByRole('button');
 await marks.first().click();
 await expect.poll(() => reads).toEqual([0, 8]);
 await marks.nth(2).click();
 await expect.poll(() => Math.abs(below(view, 50) - pad), { timeout: landing }).toBeLessThan(1);
 session = [...session, { id: 71, author: 'agent', author_name: 'Mira', body: long(7), created_at: at(59) }];
 await expect.poll(() => { window.dispatchEvent(new Event('focus')); return view.querySelectorAll('.turns > li').length; }, { timeout: 3000 }).toBe(9);
 expect(Math.abs(below(view, 50) - pad), 'a message drawn at the end moves nothing above it').toBeLessThanOrEqual(1);
 // The scroll's last event comes a frame after it lands; the place it keeps is taken from that event.
 await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame);
 release();
 await expect.poll(() => marks.all().length).toBe(6);
 await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame);
 expect(Math.abs(below(view, 50) - pad), 'the page drawn above keeps it where it is').toBeLessThanOrEqual(1);
});

test('Scroll to bottom pressed while the messages before the oldest are read keeps the reader at the end once they land', async () => {
 pageSize = 8;
 let release = () => {};
 held = new Promise(resolve => { release = resolve; });
 const { screen, transcript } = await open(talk(6));
 const view = transcript();
 const marks = screen.getByRole('navigation', { name: 'Your prompts in this Conversation' }).getByRole('button');
 scrollTo(view, view.scrollHeight / 2);
 await marks.first().click();
 await expect.poll(() => reads).toEqual([0, 8]);
 await screen.getByRole('button', { name: 'Scroll to bottom', exact: true }).click();
 const fromEnd = () => view.scrollHeight - view.scrollTop - view.clientHeight;
 await expect.poll(fromEnd, { timeout: landing }).toBeLessThan(2);
 // The scroll's last event comes a frame after it lands; the place it keeps is taken from that event.
 await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame);
 release();
 await expect.poll(() => marks.all().length).toBe(6);
 await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame);
 expect(screen.container.querySelector('.transcript-pane > [aria-live]')?.textContent).not.toMatch(/Prompt 3/);
 expect(fromEnd()).toBeLessThan(2);
});

test('up from the oldest mark reads the messages before it and moves to the mark just above, without moving the thread', async () => {
 pageSize = 8;
 const { screen, transcript } = await open(talk(6));
 const view = transcript();
 const marks = screen.getByRole('navigation', { name: 'Your prompts in this Conversation' }).getByRole('button');
 await expect.poll(() => marks.all().length).toBe(4);
 const was = below(view, 60);
 (marks.first().element() as HTMLElement).focus();
 await userEvent.keyboard('{ArrowUp}');
 await expect.poll(() => marks.all().length).toBe(6);
 await expect.element(marks.nth(1)).toHaveFocus();
 expect(Math.abs(below(view, 60) - was), 'the prompt in view stays where it was').toBeLessThan(1);
});

// A retry's own row stands for its message while the original is on a page not read yet (#980): once that page is read
// the original takes its place, under its own id. The jump lands on it.
test('pressing the oldest prompt lands on it when the page before it replaces a retry\'s row with the original', async () => {
 await page.viewport(1440, 800);
 const box = createRef<HTMLDivElement>();
 const person = (id: number, body: string) => ({ id, author: 'person', body, created_at: at(id % 60) });
 const agent = (id: number) => ({ id, author: 'agent', body: long(id), created_at: at(id % 60) });
 const first = [person(99, 'Prompt 3: again'), agent(31), person(40, 'Prompt 4'), agent(41), person(50, 'Prompt 5'), agent(51), person(60, 'Prompt 6'), agent(61)];
 const read = [person(20, 'Prompt 2'), agent(21), person(30, 'Prompt 3: again'), agent(31), ...first.slice(2)];
 let older = async () => false;
 const drawn = (messages: typeof first, hasOlder: boolean) => <><div className="gw" style={{ height: '800px', display: 'grid' }}>
  <TranscriptMoves box={box} messages={messages} hasOlder={hasOlder} older={() => older()}><div className="transcript" ref={box} style={{ overflowY: 'auto', paddingTop: '20px' }}><div className="transcript__col"><ol className="turns">
   {messages.map(message => message.author === 'person'
    ? <li key={message.id} className="turn" data-author="person" data-prompt={message.id} style={{ height: '60px' }}>{message.body}</li>
    : <li key={message.id} className="turn" data-author="agent" style={{ height: '900px' }}>reply</li>)}
  </ol></div></div></TranscriptMoves></div></>;
 const screen = await render(drawn(first, true));
 older = async () => { await screen.rerender(drawn(read, false)); return true; };
 const view = box.current!;
 scrollTo(view, view.scrollHeight);
 const marks = screen.getByRole('navigation', { name: 'Your prompts in this Conversation' }).getByRole('button');
 await marks.first().click();
 await expect.poll(() => marks.all().length).toBe(5);
 await expect.poll(() => Math.abs(below(view, 30) - 20), { timeout: landing }).toBeLessThan(1);
});

test('pressing the oldest prompt read so far reads the messages before it, and lands on it', async () => {
 pageSize = 8;
 const { screen, transcript } = await open(talk(6));
 const view = transcript();
 const marks = screen.getByRole('navigation', { name: 'Your prompts in this Conversation' }).getByRole('button');
 await expect.poll(() => marks.all().length).toBe(4);
 expect(reads).toEqual([0]);
 await marks.first().click();
 await expect.poll(() => marks.all().length, { message: 'the prompts before it join the rail' }).toBe(6);
 expect(reads).toEqual([0, 8]);
 const pad = parseFloat(getComputedStyle(view).paddingTop);
 await expect.poll(() => Math.abs(below(view, 30) - pad), { timeout: landing, message: 'the prompt pressed is the one it lands on' }).toBeLessThan(1);
 await expect.element(marks.nth(2)).toHaveAttribute('aria-current', 'true');
});

test('the marks move with the arrow keys, Home and End, and Enter jumps', async () => {
 const { screen, transcript } = await open(talk(4));
 const marks = screen.getByRole('navigation', { name: 'Your prompts in this Conversation' }).getByRole('button');
 (marks.nth(3).element() as HTMLElement).focus();
 await userEvent.keyboard('{ArrowUp}');
 await expect.element(marks.nth(2)).toHaveFocus();
 await userEvent.keyboard('{Home}');
 await expect.element(marks.first()).toHaveFocus();
 await userEvent.keyboard('{ArrowDown}');
 await expect.element(marks.nth(1)).toHaveFocus();
 await userEvent.keyboard('{Enter}');
 const view = transcript();
 const pad = parseFloat(getComputedStyle(view).paddingTop);
 await expect.poll(() => Math.abs(below(view, 20) - pad), { timeout: landing }).toBeLessThan(1);
 await userEvent.keyboard('{End}');
 await expect.element(marks.nth(3)).toHaveFocus();
});

test('while its long answer is read the prompt stays at the top, goes back up to it when pressed, and the next prompt takes its place', async () => {
 const { screen, transcript } = await open(talk(4));
 const view = transcript();
 const kept = screen.getByRole('button', { name: /^Your prompt at .*: Prompt 2: draft part 2 of the plan\. Go back up to it$/ });
 // Half way through the second answer: its prompt has scrolled away under the head.
 scrollTo(view, topFor(view, 20, -400));
 await expect.element(kept).toBeVisible();
 expect(kept.element().textContent).toMatch(/^You · \d\d:\d\d.*Prompt 2: draft part 2 of the plan$/);
 // The next prompt coming up past a third of the way down takes its place: nothing is kept while it is in view.
 scrollTo(view, topFor(view, 30, 100));
 await expect.element(kept).not.toBeInTheDocument();
 scrollTo(view, topFor(view, 30, -400));
 await expect.element(screen.getByRole('button', { name: /Prompt 3: draft part 3 of the plan\. Go back up to it$/ })).toBeVisible();
 // Pressing it goes back up to the full prompt, which then needs no kept line.
 scrollTo(view, topFor(view, 20, -400));
 await kept.click();
 const pad = parseFloat(getComputedStyle(view).paddingTop);
 await expect.poll(() => Math.abs(below(view, 20) - pad), { timeout: landing }).toBeLessThan(1);
 await expect.element(kept).not.toBeInTheDocument();
 await expect.element(screen.getByRole('button', { name: /^Prompt 2 of 4/ })).toHaveFocus();
});

for (const [bottom, two, named] of [['Scroll to bottom', '2 new messages', 'Scroll to bottom, 2 new messages']] as const) test(`scrolled up, Scroll to bottom shows; messages that land then are counted without moving the thread, and it returns to the end`, async () => {
 const { screen, transcript } = await open(talk(4));
 const view = transcript();
 const plain = screen.getByRole('button', { name: bottom, exact: true });
 await expect.element(plain).not.toBeInTheDocument();
 scrollTo(view, view.scrollHeight - view.clientHeight - 200);
 await expect.element(plain, { message: 'within 240px of the end there is none' }).not.toBeInTheDocument();
 scrollTo(view, 1000);
 await expect.element(plain).toBeVisible();
 // The Agent adds messages while the reader is up the thread: the page reads the session again when it is shown.
 session = [...session, { id: 51, author: 'agent', author_name: 'Mira', body: 'The reel did well.', created_at: at(50) }, { id: 52, author: 'agent', author_name: 'Mira', body: 'The plan is ready.', created_at: at(51) }];
 // A tab shown again reads it once a second at most, so it is shown until it reads.
 await expect.poll(() => { window.dispatchEvent(new Event('focus')); return reads.length; }, { timeout: 3000 }).toBeGreaterThan(1);
 const counted = screen.getByRole('button', { name: named });
 await expect.element(counted).toBeVisible();
 await expect.element(counted).toHaveTextContent(two);
 expect(view.scrollTop, 'the thread never jumps while it is read').toBe(1000);
 await counted.click();
 await expect.poll(() => view.scrollHeight - view.scrollTop - view.clientHeight, { timeout: landing }).toBeLessThan(2);
 await expect.element(counted).not.toBeInTheDocument();
 await expect.element(plain).not.toBeInTheDocument();
});

// #1574: a person who has not scrolled is at the end, though the transcript's own size changes after the page last drew
// it: the composer takes its height as a long message is typed, a long answer's picture or diagram comes in once it
// landed, a message folds as it is measured. And the scroll the page makes to follow is the page's, never the person's.
test('a Conversation at its end keeps it when the transcript changes size, and a reply landing after the page scrolled itself is followed', async () => {
 await page.viewport(1440, 800);
 session = talk(2);
 const id = `cv-end-${++opens}`;
 const frame: ConversationRecord = { conversation: { id, agent_id: null, agent_name: 'Mira', face: 'c-2' }, messages: [], usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false };
 const tree = (height: number) => <div className="gw" style={{ height: `${height}px` }}><>
  <ConversationView slug="pq-learning" agent={null} details={null} company="co-1" conversation={frame.conversation} title="Week 2" writer><EngineLoaded initial={frame} team={false}/></ConversationView></></div>;
 const screen = await render(tree(800));
 // The transcript, not the placeholder drawn in its place while the messages are read (both are `.transcript`).
 const view = () => screen.container.querySelector<HTMLElement>('.transcript:not(.sk-hold)')!;
 const fromEnd = () => { const each = view(); return each.scrollHeight - each.scrollTop - each.clientHeight; };
 const turns = () => view().querySelectorAll('.turns > li').length;
 // What a tab that comes back reads, at most once a second.
 const readAgain = async (count: number) => {
  await new Promise(resolve => setTimeout(resolve, 1100));
  window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange'));
  await expect.poll(turns, { timeout: 3000 }).toBe(count);
 };
 await expect.poll(turns).toBe(4);
 await expect.poll(fromEnd, { timeout: 3000 }).toBeLessThan(2);
 // The composer grows as a long message is typed: the transcript is shorter, and the person never scrolled.
 await screen.rerender(tree(500));
 await expect.poll(fromEnd, { timeout: 3000 }).toBeLessThan(2);
 // A long answer's picture comes in after it landed: the content grows with nothing told to the page, and the person
 // is still at the end.
 const grown = document.createElement('li');
 grown.className = 'turn';
 grown.dataset.author = 'agent';
 grown.style.height = '400px';
 view().querySelector('.turns')!.append(grown);
 await expect.poll(fromEnd, { timeout: 3000 }).toBeLessThan(2);
 grown.remove();
 // A reply landing after that growth is followed to the end too.
 session = talk(3);
 await readAgain(6);
 await expect.poll(fromEnd, { timeout: 3000 }).toBeLessThan(2);
 // The person scrolls up: the next reply lands with the thread still where they left it, and Scroll to bottom shows.
 scrollTo(view(), Math.max(0, view().scrollTop - 400));
 const away = view().scrollTop;
 await expect.element(screen.getByRole('button', { name: 'Scroll to bottom', exact: true })).toBeVisible();
 session = talk(4);
 await readAgain(8);
 expect(view().scrollTop, 'the thread never jumps while it is read').toBe(away);
 // The reply landed below: Scroll to bottom counts it, as #1480 has it.
 await expect.element(screen.getByRole('button', { name: /^Scroll to bottom, 1 new message$/ })).toBeVisible();
 expect(fromEnd(), 'still away from the end they left').toBeGreaterThan(240);
});

// #2380: a long answer folds as it is measured, which shortens the content and makes the browser clamp the scroll
// position; its scroll event comes with the next frame, after the composer has taken its height, and after the page's own
// ask was consumed. The event finds a transcript of another size than the page last saw, and no one scrolled: the end
// is still followed.
test('a scroll event a size change made is not the person scrolling, and the end is kept', async () => {
 await page.viewport(1440, 800);
 session = talk(2);
 const id = `cv-size-${++opens}`;
 const frame: ConversationRecord = { conversation: { id, agent_id: null, agent_name: 'Mira', face: 'c-2' }, messages: [], usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false };
 const screen = await render(<div className="gw" style={{ height: '800px' }}><>
  <ConversationView slug="pq-learning" agent={null} details={null} company="co-1" conversation={frame.conversation} title="Week 2" writer><EngineLoaded initial={frame} team={false}/></ConversationView></></div>);
 const transcript = () => screen.container.querySelector<HTMLElement>('.transcript:not(.sk-hold)')!;
 const fromEnd = () => { const each = transcript(); return each.scrollHeight - each.scrollTop - each.clientHeight; };
 await expect.poll(() => transcript().querySelectorAll('.turns > li').length).toBe(4);
 await expect.poll(fromEnd, { timeout: 3000 }).toBeLessThan(2);
 // Its own ask's scroll event has come and been consumed.
 await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
 // The composer grows, and the fold's scroll event is looked at before the page has seen the new size: nothing moved.
 screen.container.querySelector<HTMLElement>('.gw')!.style.height = '500px';
 transcript().dispatchEvent(new Event('scroll'));
 expect(fromEnd(), 'the size alone put it 300 from the end').toBeGreaterThan(240);
 await expect.poll(fromEnd, { timeout: 3000 }).toBeLessThan(2);
});

// #1574 (CodeRabbit round 1): a jump to the latest prompt while the view is at the end clamps to that same end, so it
// moves nothing — and a jump that moves nothing is not the person leaving the end: the reply that lands next is followed.
test('a jump to the latest prompt that lands on the end the view is already at keeps following it', async () => {
 await page.viewport(1440, 800);
 const said: Messages = [...talk(3), { id: 90, author: 'person', author_name: 'Nour', body: 'Thanks', created_at: at(59) }, { id: 91, author: 'agent', author_name: 'Mira', body: 'Any time.', created_at: at(59) }];
 session = said;
 const id = `cv-end-mark-${++opens}`;
 const frame: ConversationRecord = { conversation: { id, agent_id: null, agent_name: 'Mira', face: 'c-2' }, messages: [], usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false };
 const screen = await render(<div className="gw" style={{ height: '800px' }}><>
  <ConversationView slug="pq-learning" agent={null} details={null} company="co-1" conversation={frame.conversation} title="Week 2" writer><EngineLoaded initial={frame} team={false}/></ConversationView></></div>);
 const view = () => screen.container.querySelector<HTMLElement>('.transcript:not(.sk-hold)')!;
 const fromEnd = () => { const each = view(); return each.scrollHeight - each.scrollTop - each.clientHeight; };
 const turns = () => view().querySelectorAll('.turns > li').length;
 await expect.poll(turns).toBe(8);
 await expect.poll(fromEnd, { timeout: 3000 }).toBeLessThan(2);
 const marks = screen.getByRole('navigation', { name: 'Your prompts in this Conversation' }).getByRole('button');
 await marks.last().click();
 // The target is the end it is already at: nothing moved, and the end is still theirs.
 await new Promise(requestAnimationFrame);
 expect(fromEnd()).toBeLessThan(2);
 session = [...said, { id: 92, author: 'agent', author_name: 'Mira', body: long(9), created_at: at(58) }];
 await new Promise(resolve => setTimeout(resolve, 1100));
 window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange'));
 await expect.poll(turns, { timeout: 3000 }).toBe(9);
 await expect.poll(fromEnd, { timeout: 3000 }).toBeLessThan(2);
});

test('on a phone there is no rail: "Your prompts" in the head opens a sheet that holds the keyboard, jumps, and gives the keyboard back', async () => {
 const { screen, transcript } = await open(talk(4), { width: 390 });
 expect(screen.container.querySelector<HTMLElement>('.rail')?.offsetParent, 'the rail is drawn but not shown').toBeNull();
 const button = screen.getByRole('button', { name: 'Your prompts', exact: true });
 await expect.element(button).toBeVisible();
 const box = button.element().getBoundingClientRect();
 expect(box.width).toBeGreaterThanOrEqual(36);
 expect(document.documentElement.scrollWidth, 'nothing runs past the phone\'s width').toBeLessThanOrEqual(390);
 await button.click();
 const sheet = screen.getByRole('dialog', { name: 'Your prompts · 4' });
 await expect.element(sheet).toBeVisible();
 const rows = sheet.getByRole('button').filter({ hasText: /draft part/ });
 expect(rows.all()).toHaveLength(4);
 await expect.element(rows.nth(3)).toHaveAttribute('aria-current', 'true');
 expect(rows.nth(3).element().textContent).toMatch(/ · you are here$/);
 await expect.element(rows.nth(3)).toHaveFocus();
 expect(rows.nth(0).element().getBoundingClientRect().height).toBeGreaterThanOrEqual(56);
 await userEvent.keyboard('{ArrowUp}');
 await expect.element(rows.nth(2)).toHaveFocus();
 await userEvent.keyboard('{Escape}');
 await expect.element(sheet).not.toBeInTheDocument();
 await expect.element(button).toHaveFocus();
 await button.click();
 await screen.getByRole('dialog', { name: 'Your prompts · 4' }).getByRole('button', { name: /Prompt 1: draft part 1/ }).click();
 await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
 await expect.element(button).toHaveFocus();
 const view = transcript();
 const pad = parseFloat(getComputedStyle(view).paddingTop);
 await expect.poll(() => Math.abs(below(view, 10) - pad), { timeout: landing }).toBeLessThan(1);
});

test('under reduced motion a jump lands at once and nothing rings', async () => {
 await cdp().send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
 onTestFinished(async () => { await cdp().send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] }); });
 const { screen, transcript } = await open(talk(4));
 const view = transcript();
 const pad = parseFloat(getComputedStyle(view).paddingTop);
 await screen.getByRole('navigation', { name: 'Your prompts in this Conversation' }).getByRole('button').nth(1).click();
 expect(Math.abs(below(view, 20) - pad)).toBeLessThan(1);
 expect(view.querySelector('[data-flash]')).toBeNull();
});

// During a live Turn the Agent's reply is drawn as its own turn before the Engine stores it: it counts as it starts.
test('scrolled up during a live Turn, the reply being written counts as a new message, the count is spoken, and the stored reply is the same message', async () => {
 await page.viewport(1440, 800);
 const box = createRef<HTMLDivElement>();
 const turn = (key: string, author: 'person' | 'agent') => <li key={key} className="turn" data-author={author} style={{ height: '900px' }}>{key}</li>;
 const drawn = (live: 'none' | 'live' | 'stored') => <><div className="gw" style={{ height: '800px', display: 'grid' }}>
  <TranscriptMoves box={box} messages={[]} hasOlder={false} older={async () => false}><div className="transcript" ref={box} style={{ overflowY: 'auto' }}><div className="transcript__col"><ol className="turns">
   {turn('p1', 'person')}{turn('a1', 'agent')}{turn('p2', 'person')}{live === 'live' && <li key="live" className="turn" data-author="agent" data-live="" style={{ height: '900px' }}>live</li>}{live === 'stored' && <>{turn('a2', 'agent')}<li key="a2-routine" className="note" data-kind="routine">a routine it made</li>{turn('a3', 'agent')}</>}
  </ol></div></div></TranscriptMoves></div></>;
 const screen = await render(drawn('none'));
 const view = box.current!;
 scrollTo(view, 0);
 await expect.element(screen.getByRole('button', { name: 'Scroll to bottom', exact: true })).toBeVisible();
 await screen.rerender(drawn('live'));
 await expect.element(screen.getByRole('button', { name: 'Scroll to bottom, 1 new message' })).toBeVisible();
 await expect.poll(() => [...screen.container.querySelectorAll('[aria-live]')].map(region => region.textContent)).toContain('1 new message');
 // Back at the end, then up again while the reply is still being written: it is one they had. Its Turn ends, the stored
 // reply takes the live one's place (with the line of a routine it made, a step of it, not a message) and one more message
 // lands under it: only that one is new.
 scrollTo(view, view.scrollHeight);
 await expect.element(screen.getByRole('button', { name: /^Scroll to bottom/ })).not.toBeInTheDocument();
 scrollTo(view, 0);
 await expect.element(screen.getByRole('button', { name: 'Scroll to bottom', exact: true })).toBeVisible();
 await screen.rerender(drawn('stored'));
 await expect.element(screen.getByRole('button', { name: 'Scroll to bottom, 1 new message' })).toBeVisible();
});

test('a rail of forty prompts stays inside the pane, keeps the prompt in view in sight, and its card shows beside the mark under the pointer', async () => {
 const { screen } = await open(talk(40));
 const pane = screen.container.querySelector('.transcript-pane')!.getBoundingClientRect();
 const nav = screen.getByRole('navigation', { name: 'Your prompts in this Conversation' });
 const rail = nav.element().getBoundingClientRect();
 expect(rail.top).toBeGreaterThanOrEqual(pane.top);
 expect(rail.bottom).toBeLessThanOrEqual(pane.bottom);
 const current = nav.getByRole('button').nth(39);
 await expect.element(current).toHaveAttribute('aria-current', 'true');
 const mark = current.element().getBoundingClientRect();
 expect(mark.top).toBeGreaterThanOrEqual(rail.top);
 expect(mark.bottom).toBeLessThanOrEqual(rail.bottom + 1);
 await current.hover();
 await expect.poll(() => screen.container.querySelector('.rail__card')?.textContent).toMatch(/^\d\d:\d\d.* · 40 of 40Prompt 40: draft part 40 of the plan$/);
 const at = screen.container.querySelector('.rail__card')!.getBoundingClientRect();
 expect(Math.abs((at.top + at.bottom) / 2 - (mark.top + mark.bottom) / 2), 'beside its mark').toBeLessThan(2);
 expect(at.right, 'beside the rail, not over it').toBeLessThanOrEqual(rail.left);
});

test('as the chat scrolls, the mark that comes into view is its full size at once, and marks grow over time only under the pointer', async () => {
 const { screen, transcript } = await open(talk(6));
 const nav = screen.getByRole('navigation', { name: 'Your prompts in this Conversation' });
 const tick = (nth: number) => nav.getByRole('button').nth(nth).element().querySelector<HTMLElement>('.rail__tick')!;
 const full = tick(5).getBoundingClientRect().width;
 expect(tick(0).getBoundingClientRect().width).toBeLessThan(full);
 await page.getByRole('textbox').first().hover();
 // Its size as it becomes the one in view, before a frame of any growth could be drawn.
 const first = nav.getByRole('button').nth(0).element();
 const asCurrent = new Promise<number>(done => { const watch = new MutationObserver(() => { if (first.getAttribute('aria-current') !== 'true') return; watch.disconnect(); done(tick(0).getBoundingClientRect().width); }); watch.observe(first, { attributes: true }); });
 scrollTo(transcript(), 0);
 expect(await asCurrent).toBe(full);
 await nav.getByRole('button').nth(3).hover();
 expect(getComputedStyle(tick(3)).transitionProperty).toContain('width');
});
