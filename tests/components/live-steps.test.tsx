import { afterEach, expect, test, vi } from 'vitest';
import { act, type ComponentProps, type ReactNode } from 'react';
import { render } from 'vitest-browser-react';
import { cdp, page as browser } from 'vitest/browser';
import type {} from '@vitest/browser-playwright';
import { ConversationTurns } from '@/app/conversation-thread';
import ConversationView, { EngineLoaded } from '@/app/c/[slug]/conversations/[id]/conversation';
import type { ConversationRecord } from '@/lib/conversation-frame';
import type { LiveRun } from '@/app/run-activity';
import type { StepDetail } from '@/lib/step-detail.mjs';
import '@/app/tokens.css';
import '@/app/shell.css';
// The line under the transcript (#646); the box's own status line, which says a linked chat (#1505), is another.
const liveLine=()=>document.querySelector('.convo-status[role="status"]');

// #646: while an Agent works, the line under the transcript names the step it is on now and the turn's steps list fills
// in. A Conversation draws them from the view of its open Run the page reads live (#876, `live`). Before any view, the line reads "Thinking" (#763), and the
// reply still lands.
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/conversations/cv-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/app/conversation-archive-actions', () => ({ archiveConversations: vi.fn(), markConversations: vi.fn(async () => ({ state: 'refused' })) }));
const reducedMotion = (on: boolean) => cdp().send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: on ? 'reduce' : 'no-preference' }] });
afterEach(async () => { vi.unstubAllGlobals(); await reducedMotion(false); });

const at = '2026-06-10T10:14:00Z';
const asked = { id: 1, author: 'person' as const, author_name: 'Omar', body: 'Plan the December campaign', created_at: at };
const working: ConversationRecord = { conversation: { id: 'cv-1', agent_id: 'a-1', agent_name: 'Ads', face: 'c-1' }, messages: [asked], usage: null, pending: true, failed: false, working: null, canStop: true };
const found = { tool: 'meta_ads', preview: 'campaign results August to October', state: 'done' as const };
const landed: ConversationRecord = { ...working, pending: false, working: null, canStop: false, messages: [asked,
 { id: 2, author: 'agent', author_name: 'Ads', body: 'I read the last three campaigns.', created_at: at, steps: { list: [found, { tool: 'sheets', preview: 'budget split', state: 'done' }], seconds: 41 } }] };
const page = (children: ReactNode) => <><div><div className="gw"><div className="chat">{children}</div></div></div></>;
// The Conversation's transcript with the view of its open Run the page reads live: none yet (null) while it works, and
// nothing works once the reply landed.
const chat = (record: ConversationRecord, view: LiveRun | null = null, working = record.pending) => page(
 <ConversationTurns slug="pq-learning" company="co-1" record={record} writer asked={() => {}} live={{ view, reply: '', working }}/>);
const line = () => document.querySelector('.activity');
const step = () => document.querySelector('.activity__t');
const live = () => document.querySelector('li[data-live]');
const run = (steps: LiveRun['steps'], now: LiveRun['now'], id = 'run_1', ended?: true): LiveRun => ({ run: id, steps, now, ...(ended ? { ended } : {}) });

test.each([
 ['en', 'Thinking…', 'meta_ads · campaign results August to October…', 'Writing the reply…', 'Used 1 tool', 'Used 2 tools · 41 sec'],
] as const)('in the %s interface, the line names the Agent and its step now, the steps list fills in, and the reply takes its place', async (language, thinking, now, writing, one, two) => {
 const screen = await render(chat(working));
 // Before the Run's first view, the line already reads "Thinking" (#756).
 await expect.poll(()=>liveLine()?.textContent).toContain(`Ads${thinking}`);
 await screen.rerender(chat(working, run([], null)));
 await expect.poll(() => step()?.textContent).toBe(thinking);
 expect(line()?.querySelector('.dot--working')).not.toBeNull();
 expect(line()?.querySelector('.activity__who')?.textContent).toBe('Ads');
 expect(line()?.getAttribute('role')).toBe('status');
 expect(step()?.classList.contains('is-swap'), 'the first step does not rise in').toBe(false);
 await screen.rerender(chat(working, run([], { tool: 'meta_ads', preview: 'campaign results August to October' })));
 await expect.poll(() => step()?.textContent).toBe(now);
 expect(step()?.classList.contains('is-swap'), 'each new step rises in').toBe(true);
 expect(live()?.querySelector('.sender')?.textContent, 'the reply being worked on shows before any step').toBe('Ads');
 expect(live()?.querySelector('.steps'), 'no list before a step ended').toBeNull();
 await screen.rerender(chat(working, run([found], null)));
 await expect.poll(() => step()?.textContent).toBe(writing);
 await expect.element(screen.getByRole('button', { name: one, exact: true })).toBeVisible();
 expect(live()?.querySelector('.sender')?.textContent).toBe('Ads');
 // The newest group of a Turn at work stands open by itself (#5523); closed and opened again by the person, it is theirs.
 await expect.element(screen.getByRole('button', { name: one, exact: true })).toHaveAttribute('aria-expanded', 'true');
 expect(live()?.querySelector('.step__label')?.textContent).toBe('meta_ads · campaign results August to October');
 await screen.getByRole('button', { name: one, exact: true }).click();
 await expect.element(screen.getByRole('button', { name: one, exact: true })).toHaveAttribute('aria-expanded', 'false');
 await screen.getByRole('button', { name: one, exact: true }).click();
 await screen.rerender(chat(working, run([found], { tool: 'sheets', preview: null })));
 await expect.poll(() => step()?.textContent).toBe('sheets…');
 // The reply lands: the live turn and its line go, and the reply's list is the session's, drawn once, still open, and
 // the turn does not rise in again.
 await screen.rerender(chat(landed));
 await expect.element(screen.getByRole('button', { name: two, exact: true })).toBeVisible();
 expect(live()).toBeNull();
 expect(line()).toBeNull();
 expect(document.querySelectorAll('.steps').length).toBe(1);
 await expect.element(screen.getByRole('button', { name: two, exact: true })).toHaveAttribute('aria-expanded', 'true');
 expect(document.querySelector('[data-author="agent"]')?.classList.contains('msg-in')).toBe(false);
});

// #4442: the live Turn's sender line names the Agent just above, so the live line keeps the name for a screen reader alone, with
// no room or gap of its own.
for (const [width, height] of [[390, 844], [1440, 900]] as const) for (const name of ['Ads', 'Café ads']) test(`while a Turn runs the Agent's name is in sight once, and the live line still says it to a screen reader (${name}, ${width} × ${height})`, async () => {
 await browser.viewport(width, height);
 const record = { ...working, conversation: { ...working.conversation, agent_name: name } };
 const screen = await render(chat(record, run([found], null)));
 await expect.poll(() => step()?.textContent).toBe('Writing the reply…');
 const names = [...document.querySelectorAll('.chat bdi')].filter(item => item.textContent === name);
 const inSight = names.filter(item => { const box = item.getBoundingClientRect(); return box.width > 1 && box.height > 1; });
 expect(inSight.map(item => item.parentElement?.className), 'only the sender line of the live Turn shows it').toEqual(['sender']);
 // A screen reader reads the line whole: the name is in its accessible text, not hidden from it.
 expect(screen.getByRole('status').filter({ hasText: 'Writing the reply…' }).element().textContent).toBe(`${name}Writing the reply…`);
 expect(names.filter(item => line()!.contains(item)).map(item => [item.closest('[aria-hidden="true"]'), getComputedStyle(item).display, getComputedStyle(item).visibility])).toEqual([[null, 'block', 'visible']]);
 // The step stands right after the small face, by the line's one gap.
 const face = line()!.querySelector('[aria-hidden="true"]:not(.dot)')!.getBoundingClientRect();
 expect(step()!.getBoundingClientRect().left - face.right).toBeCloseTo(parseFloat(getComputedStyle(line()!).columnGap), 0);
 await browser.viewport(1440, 900);
});

// #1329: the step now reads Hermes's own label of its call when it gave one; a call with none reads its raw line.
test('the live line reads Hermes\'s label of the call made now, and the raw line of a call it gave none', async () => {
 const labelled = { tool: 'connectors__gmail__send_email', preview: 'Hello Mona', label: 'Gmail · send email' };
 const screen = await render(chat(working, run([], labelled)));
 await expect.poll(() => step()?.textContent).toBe('Gmail · send email…');
 await screen.rerender(chat(working, run([{ ...labelled, state: 'done' }], { tool: 'terminal', preview: 'whoami' })));
 await expect.poll(() => step()?.textContent).toBe('terminal · whoami…');
 await expect.element(screen.getByRole('button', { name: 'Used 1 tool', exact: true })).toHaveAttribute('aria-expanded', 'true');
 expect(live()?.querySelector('.step__open')?.textContent).toBe('Gmail · send email');
});

test('a reader who opens the chat mid-Run sees the step now and the steps so far at once, not an empty line', async () => {
 const screen = await render(chat(working, run([found, { tool: 'ga4', preview: null, state: 'failed' }], { tool: 'sheets', preview: 'budget split over 30 days' })));
 await expect.poll(() => step()?.textContent).toBe('sheets · budget split over 30 days…');
 await expect.element(screen.getByRole('button', { name: 'Used 2 tools', exact: true })).toHaveAttribute('aria-expanded', 'true');
 expect([...live()!.querySelectorAll('.step')].map(item => item.className)).toEqual(['step step--done', 'step step--failed']);
});

test('while no view of the Run has been read, the line reads "Thinking", never "is working on a reply" (#763), and the reply still lands', async () => {
 const screen = await render(chat({ ...working, pending: false }, null, true));
 await expect.poll(()=>liveLine()?.textContent).toContain('AdsThinking…');
 expect(document.body.textContent).not.toContain('working on a reply');
 await screen.rerender(chat(landed));
 await expect.element(screen.getByText('I read the last three campaigns.')).toBeVisible();
 await expect.poll(()=>liveLine()).toBeNull();
});

test('a Run whose events ended keeps the step it showed until the reply is drawn (#763)', async () => {
 const screen = await render(chat(working, run([found], null)));
 await expect.poll(() => step()?.textContent).toBe('Writing the reply…');
 await screen.rerender(chat(working, run([found], null, 'run_1', true)));
 expect(step()?.textContent).toBe('Writing the reply…');
 expect(document.body.textContent).not.toContain('working on a reply');
});

// The Conversation's page follows its open Run on its own live read (app/api/conversation-live, #876): `live` answers each
// read of it, and each read of the session's messages answers the next of `reads` (the last one again). Each page is a
// Conversation of its own, since the page keeps the last read of a Conversation in this browser.
let opens = 0;
// `redrawn(open)` is the same page drawn again by the server, with the row's open Runs as they are then.
function onPage(live: () => Promise<Response>, reads: (() => Promise<Response>)[]) {
 const lives = vi.fn(live); const sessions = vi.fn(async () => (reads.length > 1 ? reads.shift()! : reads[0])());
 vi.stubGlobal('fetch', (url: string) => url.startsWith('/api/conversation-live?') ? lives() : url.includes('&intent=read') ? sessions() : url.includes('&intent=usage') ? Promise.resolve(Response.json({})) : new Promise<Response>(() => {}));
 const frame: ConversationRecord = { ...working, conversation: { ...working.conversation, id: `cv-live-${++opens}` }, messages: [], pending: false };
 const redrawn = (open: boolean) => <><div><div className="gw"><ConversationView slug="pq-learning" agent={null} details={null} company="co-1" conversation={frame.conversation} title="" writer><EngineLoaded initial={frame} team={false} open={open}/></ConversationView></div></div></>;
 return { lives, sessions, page: redrawn(true), redrawn };
}
const messages = (list: ConversationRecord['messages']) => async () => Response.json({ state: 'found', messages: list, nextOffset: list.length, hasMore: false });
const lines = (...sent: unknown[]) => new Response(sent.map(line => `${JSON.stringify(line)}\n`).join(''), { headers: { 'Content-Type': 'application/x-ndjson' } });

test.each<[string, () => Promise<Response>]>([
 ['cannot be read', () => Promise.resolve(Response.json({ error: 'conversationFailed' }, { status: 500 }))],
 ['meets a network that is down', () => Promise.reject(new TypeError('Failed to fetch'))],
 ['is cut before the Run ended', () => Promise.resolve(lines())],
])('when the Conversation\'s live read %s, the working line says the connection is lost, never "is working on a reply" (#763, #1588), and it is read again', async (_, answer) => {
 const fake = onPage(answer, [messages([asked])]);
 const screen = await render(fake.page);
 await expect.element(screen.getByText('Plan the December campaign')).toBeVisible();
 await expect.element(screen.getByText('Plan the December campaign')).toBeVisible();
 await expect.poll(()=>liveLine()?.textContent).toContain('No connection. Reconnecting…');
 expect(document.querySelector('.activity'), 'not the working line').toBeNull();
 expect(document.querySelector('[data-outcome="no-connection"] .note__icon'), 'with the alert icon').not.toBeNull();
 expect(document.body.textContent).not.toContain('working on a reply');
 await expect.poll(() => fake.lives.mock.calls.length, { timeout: 4000 }).toBeGreaterThan(1);
 await expect.poll(()=>liveLine()?.textContent).toContain('No connection. Reconnecting…');
});

// #2512: the live read writes a beat while the Turn is silent, so the gateway does not cut it; the page draws nothing for it
// and never says the connection is lost, while a read that is cut still does (the cases above).
test('a beat on the live read draws nothing: the working line stays, and no "No connection" comes', async () => {
 const open = (...sent: unknown[]) => new Response(new ReadableStream({ start(controller) { for (const each of sent) controller.enqueue(new TextEncoder().encode(`${JSON.stringify(each)}\n`)); } }), { headers: { 'Content-Type': 'application/x-ndjson' } });
 const fake = onPage(async () => open({ beat: true }, { run: 'run_1', steps: [found], now: null }, { beat: true }), [messages([asked])]);
 await render(fake.page);
 await expect.poll(() => step()?.textContent, { message: 'the line after the beat is read' }).not.toBeUndefined();
 await new Promise(resolve => setTimeout(resolve, 300));
 expect(document.querySelector('[data-outcome="no-connection"]'), 'a beat is not a lost connection').toBeNull();
 expect(document.querySelector('.activity'), 'the working line stays').not.toBeNull();
 expect(fake.lives.mock.calls.length, 'the read stays open: it is not read again').toBe(1);
});

// #1588: the browser's own offline event shows the line at once, with the alert icon and a
// warning's colour rather than the working line.
test('an offline event says the connection is lost at once, with the alert icon', async () => {
 const fake = onPage(() => new Promise<Response>(() => {}), [messages([asked])]);
 await render(fake.page);
 await expect.poll(()=>liveLine()?.textContent).toContain('Thinking…');
 await act(async () => { window.dispatchEvent(new Event('offline')); });
 const lost = document.querySelector('[data-outcome="no-connection"]')!;
 expect(lost.textContent, 'the line at once, not after a read fails').toBe('No connection. Reconnecting…');
 expect(lost.querySelector('.note__icon'), 'with the alert icon').not.toBeNull();
 const probe = document.createElement('span'); probe.style.color = 'var(--gw-wait-text)'; document.querySelector('.gw')!.append(probe);
 expect(getComputedStyle(lost).color, 'in the warning colour').toBe(getComputedStyle(probe).color);
 probe.remove();
 await expect.poll(()=>liveLine()?.textContent).toContain('No connection. Reconnecting…');
});

// #1588: once the connection is back, the first live read that succeeds ends the line and the reply the Engine
// finished meanwhile is drawn; its online event asks the read again at once instead of waiting out the backoff.
test('the first live read that comes back ends the line and draws the reply, and an online event reads again at once', async () => {
 let calls = 0;
 const fake = onPage(async () => {
  if(calls++===0) throw new TypeError('Failed to fetch');
  return calls===2 ? lines({ run: 'run_1', steps: [found], now: null }, { end: 'ended', run: 'run_1' }) : lines({ end: 'none' });
 }, [messages([asked]), messages(landed.messages)]);
 const screen = await render(fake.page);
 await expect.poll(()=>liveLine()?.textContent).toContain('No connection. Reconnecting…');
 // Read again at once: the retry's own wait is a second or more.
 window.dispatchEvent(new Event('online'));
 await expect.poll(() => fake.lives.mock.calls.length, { timeout: 900 }).toBeGreaterThanOrEqual(2);
 await expect.element(screen.getByText('I read the last three campaigns.')).toBeVisible();
 await expect.poll(()=>liveLine()).toBeNull();
 expect(document.querySelector('[data-outcome="no-connection"]')).toBeNull();
});

// #1588: a read still waiting on the old connection is let go when the browser comes back, and the same read is asked
// again at once. The warning is not cleared by the browser's word: it stays until that read answers.
test('coming online asks a read still waiting on the old connection again, and the warning stays until it answers', async () => {
 const answers: ((response: Response) => void)[] = [];
 const held = () => new Promise<Response>(resolve => { answers.push(resolve); });
 const fake = onPage(held, [messages([asked]), messages(landed.messages)]);
 const screen = await render(fake.page);
 await expect.element(screen.getByText('Plan the December campaign')).toBeVisible();
 await act(async () => { window.dispatchEvent(new Event('offline')); });
 await expect.poll(()=>liveLine()?.textContent).toContain('No connection. Reconnecting…');
 window.dispatchEvent(new Event('online'));
 await expect.poll(() => fake.lives.mock.calls.length, { message: 'the read waiting on the old connection is asked again' }).toBe(2);
 expect(liveLine()?.textContent, 'not cleared by the browser coming online').toContain('No connection. Reconnecting…');
 answers[1](lines({ run: 'run_1', steps: [found], now: null }, { end: 'ended', run: 'run_1' }));
 await expect.element(screen.getByText('I read the last three campaigns.')).toBeVisible();
 await expect.poll(()=>liveLine()).toBeNull();
});

test('when the Run\'s events end, the session is read at once, and the line holds until the reply is drawn (#763)', async () => {
 let land: () => void = () => {};
 const landing = new Promise<void>(resolve => { land = resolve; });
 // The Run's view, then its end; a read after it finds no Run working.
 const runs = [lines({ run: 'run_1', steps: [found], now: null }, { end: 'ended' })];
 const fake = onPage(async () => runs.shift() ?? lines({ end: 'none' }),
  [messages([asked]), async () => { await landing; return messages(landed.messages)(); }]);
 const screen = await render(fake.page);
 await expect.poll(() => fake.sessions.mock.calls.length, { message: 'read at once, at the Run\'s end' }).toBe(2);
 expect(step()?.textContent).toBe('Writing the reply…');
 land();
 await expect.element(screen.getByText('I read the last three campaigns.')).toBeVisible();
 await expect.poll(()=>liveLine()).toBeNull();
});

// #4775: an answer of words alone, with no Step, blinked as it ended: its stored copy rose in from nothing where the live
// words stood. A reply no live words stood for keeps its rise.
test.each([['read word by word', [{ delta: 'I read the last ' }, { delta: 'three campaigns.' }], false], ['no live words stood for', [], true]] as const)('a reply %s, with no Step, lands as it should', async (_, words, rises) => {
 let land: () => void = () => {};
 const landing = new Promise<void>(resolve => { land = resolve; });
 const runs = [lines({ run: 'run_1', steps: [], now: null }, ...words, { end: 'ended', run: 'run_1' })];
 const reply = { ...landed.messages[1], steps: undefined };
 const fake = onPage(async () => runs.shift() ?? lines({ end: 'none' }),
  [messages([asked]), async () => { await landing; return messages([asked, reply])(); }]);
 const screen = await render(fake.page);
 await expect.poll(() => fake.sessions.mock.calls.length).toBe(2);
 if (words.length) await expect.poll(() => live()?.textContent).toContain('I read the last three campaigns.');
 land();
 await expect.poll(live).toBeNull();
 await expect.element(screen.getByText('I read the last three campaigns.')).toBeVisible();
 expect(document.querySelector('.turn--agent')?.classList.contains('msg-in')).toBe(rises);
});

// #5124: a press on a button of the live turn outlives its reply being stored, because the elements are the same ones.
test('in a private Conversation the stored reply keeps the elements of the live turn it takes the place of', async () => {
 let land: () => void = () => {};
 const landing = new Promise<void>(resolve => { land = resolve; });
 const body = 'Counted.\n```js title="count.js"\nlet a=1\n```';
 const runs = [lines({ run: 'run_1', steps: [], now: null }, { delta: body }, { end: 'ended', run: 'run_1' })];
 const fake = onPage(async () => runs.shift() ?? lines({ end: 'none' }),
  [messages([asked]), async () => { await landing; return messages([asked, { ...landed.messages[1], body, steps: undefined }])(); }]);
 await render(fake.page);
 await expect.poll(() => live()?.querySelector('.tcard__btn')).toBeTruthy();
 const turn = live(); const button = turn!.querySelector('.tcard__btn');
 land();
 await expect.poll(live).toBeNull();
 expect(document.querySelector('.turn--agent')).toBe(turn);
 expect(document.querySelector('.turn--agent .tcard__btn')).toBe(button);
});

// #4789: a read that ends early never tells its Turn's end, so what it drew is let go once another Turn is named: by the read
// asked again after a cut, and by the one the browser's `online` asks in place of a read still open. The same Turn read
// again keeps its words until it has caught up.
test.each([['cut', false], ['replaced as the connection comes back', true]] as const)('after a read %s, a new Turn shows nothing of the one before it, and the same Turn keeps its words', async (_, back) => {
 const encoder = new TextEncoder();
 const reads: ReadableStreamDefaultController<Uint8Array>[] = [];
 const fake = onPage(async () => new Response(new ReadableStream<Uint8Array>({ start(controller) { reads.push(controller); } }), { headers: { 'Content-Type': 'application/x-ndjson' } }),
  [messages([asked]), () => Promise.resolve(Response.json({ error: 'conversationFailed' }, { status: 500 })), messages(landed.messages)]);
 const tell = (read: number, ...sent: unknown[]) => { for (const each of sent) reads[read].enqueue(encoder.encode(`${JSON.stringify(each)}\n`)); };
 const next = async (read: number) => {
  if (back) window.dispatchEvent(new Event('online')); else reads[read - 1].close();
  await expect.poll(() => reads.length, { timeout: 4000 }).toBe(read + 1);
 };
 const view = (run: string) => ({ run, steps: [], now: null });
 await render(fake.page);
 await expect.poll(() => reads.length).toBe(1);
 tell(0, view('run_1'), { thought: 'Thought of the first Turn' }, { delta: 'Words of the first Turn' });
 await expect.poll(() => live()?.textContent).toContain('Words of the first Turn');
 await next(1);
 tell(1, view('run_1'), { thought: 'Thought' }, { delta: 'Words' }, { wait: 'Read again' });
 await expect.poll(() => document.body.textContent, { message: 'the read again is drawn' }).toContain('Read again');
 expect(live()?.textContent, 'the same Turn keeps its words until it has caught up').toContain('Words of the first Turn');
 tell(1, { steer: { id: 's-1', text: 'Steer of the first Turn', state: 'waiting' } }, { asking: { kind: 'question', run: 'run_1', id: 'q-1', text: 'Which month?', choices: [], multiple: false } });
 await expect.poll(() => document.body.textContent).toContain('Which month?');
 await expect.poll(() => document.body.textContent).toContain('Steer of the first Turn');
 expect(fake.sessions.mock.calls.length).toBe(1);
 await next(2);
 tell(2, view('run_2'), { wait: 'The next Turn' });
 await expect.poll(() => document.body.textContent, { message: 'the next Turn is drawn' }).toContain('The next Turn');
 expect(document.body.textContent).not.toContain('of the first Turn');
 expect(document.body.textContent, 'nor the card it asked').not.toContain('Which month?');
 tell(2, { delta: 'New' });
 await expect.poll(() => live()?.textContent).toContain('New');
 await expect.poll(() => document.querySelector('[data-author="agent"]:not([data-live])')?.textContent, { message: 'the first Turn\'s reply comes from the session, read again when it could not answer', timeout: 4000 }).toContain('I read the last three campaigns.');
 expect(live()?.textContent).toContain('New');
});

// #5481: a slow summary of the earlier Conversation is not told as thinking, and the line goes with the Turn's first word.
test.each([['the Engine says it goes on', { summing: false }], ['the reply begins', { delta: 'Here' }], ['the Turn is read again', { run: 'run_1', steps: [], now: null }]] as const)('while the Engine sums up the earlier Conversation the line says so, until %s', async (_, next) => {
 let tell: (line: unknown) => void = () => {};
 const fake = onPage(async () => new Response(new ReadableStream<Uint8Array>({ start(controller) { tell = line => controller.enqueue(new TextEncoder().encode(`${JSON.stringify(line)}\n`)); } }), { headers: { 'Content-Type': 'application/x-ndjson' } }), [messages([asked])]);
 await render(fake.page);
 await expect.poll(() => fake.sessions.mock.calls.length).toBe(1);
 tell({ run: 'run_1', steps: [], now: null }); tell({ summing: true });
 await expect.poll(() => step()?.textContent).toBe('Summing up the earlier conversation first…');
 tell(next);
 await expect.poll(() => step()?.textContent).toBe('Thinking…');
});

// #1077: the main Agent's tool made an Agent, so the live read says `made` and the page is drawn again (router.refresh);
// the Run had already ended, so the page drawn again holds no open Run. The read that follows the end is the page's own
// and still lets the live turn go once the session holds the reply, rather than leave an empty one working for ever.
test('a Run that made an Agent and ended while the page is drawn again with no open Run still draws its reply', async () => {
 let land: () => void = () => {};
 const landing = new Promise<void>(resolve => { land = resolve; });
 const runs = [lines({ made: ['ag-1'] }, { end: 'ended', run: 'run_1' })];
 const fake = onPage(async () => runs.shift() ?? lines({ end: 'none' }),
  [messages([asked]), async () => { await landing; return messages(landed.messages)(); }]);
 const screen = await render(fake.page);
 await expect.poll(() => fake.sessions.mock.calls.length, { message: 'read at once, at the Run\'s end' }).toBe(2);
 await screen.rerender(fake.redrawn(false));
 land();
 await expect.element(screen.getByText('I read the last three campaigns.')).toBeVisible();
 await expect.poll(()=>liveLine()).toBeNull();
 expect(live(), 'no empty live turn is left working').toBeNull();
});

test('a turn waiting behind another person\'s Run says whom the Agent works for', async () => {
 const screen = await render(chat({ ...working, working: 'Mona Adel', workingFor: 'Mona Adel' }));
 await expect.poll(()=>liveLine()?.textContent).toContain('AdsThinking…Working for Mona Adel');
});

test('with reduced motion the step does not breathe or rise in: text only', async () => {
 await reducedMotion(true);
 const screen = await render(chat(working, run([], { tool: 'meta_ads', preview: null })));
 await expect.poll(() => step()?.textContent).toBe('meta_ads…');
 await screen.rerender(chat(working, run([], { tool: 'sheets', preview: null })));
 await expect.poll(() => step()?.textContent).toBe('sheets…');
 expect(step()?.classList.contains('is-swap')).toBe(true);
 expect(getComputedStyle(step()!).animationName).toBe('none');
});

test('a queued turn: once the first Run\'s reply lands its live steps go at once, and the next Run\'s are drawn when read', async () => {
 const screen = await render(chat(working, run([found], null)));
 await expect.poll(() => live()?.querySelector('.steps')).toBeTruthy();
 await screen.rerender(chat(working, run([found], null, 'run_1', true)));
 // The reply to the first message lands while the queued one keeps the Conversation waiting; the ended Run's view is
 // still the one the page holds.
 const next = { id: 3, author: 'person' as const, author_name: 'Omar', body: 'And the budget?', created_at: at };
 const waiting = { ...landed, pending: true, messages: [...landed.messages, next] };
 await screen.rerender(chat(waiting, run([found], null, 'run_1', true)));
 await expect.element(screen.getByText('I read the last three campaigns.')).toBeVisible();
 expect(live()?.querySelector('.steps'), 'no second list beside the reply: the next reply being worked on has none yet').toBeFalsy();
 expect(document.querySelectorAll('.steps').length).toBe(1);
 expect(document.querySelector('[data-author="agent"]')?.classList.contains('msg-in')).toBe(false);
 // The next Run is not read yet: "Thinking", not the plain line (#756).
 await expect.poll(()=>liveLine()?.textContent).toContain('AdsThinking…');
 await screen.rerender(chat(waiting, run([], { tool: 'sheets', preview: 'budget' }, 'run_2')));
 await expect.poll(() => step()?.textContent).toBe('sheets · budget…');
});

test('a Run still streaming stays drawn when a reply lands meanwhile, and its list stays as the person left it across a read again', async () => {
 const screen = await render(chat(working, run([found], { tool: 'sheets', preview: null }, 'run_2')));
 await screen.getByRole('button', { name: 'Used 1 tool', exact: true }).click();
 // The first Run's reply reaches the page only now, after the next Run's view began.
 const later = { ...landed, pending: true, messages: [...landed.messages, { id: 3, author: 'person' as const, author_name: 'Omar', body: 'And the budget?', created_at: at }] };
 await screen.rerender(chat(later, run([found], { tool: 'sheets', preview: null }, 'run_2')));
 await expect.element(screen.getByText('I read the last three campaigns.')).toBeVisible();
 expect(step()?.textContent).toBe('sheets…');
 expect(live()).not.toBeNull();
 // The live read is cut and read again: the same Run comes back with nothing, then its steps, and its list is still closed, as they left it.
 await screen.rerender(chat(later, run([], null, 'run_2')));
 await screen.rerender(chat(later, run([found], { tool: 'sheets', preview: null }, 'run_2')));
 await expect.poll(() => live()?.querySelector('.steps__toggle')?.getAttribute('aria-expanded')).toBe('false');
});

test.each(['sending', 'queued'] as const)('a %s message queued behind the working Run is drawn under that Run\'s live reply, never above it (#1101, #1118)', async kind => {
 const queued = { id: 2, author: 'person' as const, author_name: '', body: 'And the budget?', created_at: at, kind, run: 'run_2', behind: true as const };
 const record = { ...working, messages: [asked, queued] };
 await render(page(<ConversationTurns slug="pq-learning" company="co-1" record={record} writer asked={() => {}} live={{ view: run([], null), reply: 'I read the last three campaigns.', working: true }}/>));
 await expect.poll(() => live()?.textContent).toContain('I read the last three campaigns.');
 const order = [...document.querySelectorAll('.turns .msg')].map(node => node.hasAttribute('data-live') ? 'live' : node.textContent?.includes('And the budget?') ? 'queued' : 'asked');
 expect(order).toEqual(['asked', 'live', 'queued']);
});

// #1589: a message sent from another page of the Conversation is drawn on this one at once, above the live Turn it starts;
// once the session is read and holds the Engine's row of it, that row takes its place and it is drawn once.
test('a message sent from another page is drawn at once, and the session\'s own row takes its place with no copy (#1589)', async () => {
 let push: (line: unknown) => void = () => {}; let close: () => void = () => {};
 const held = new ReadableStream<Uint8Array>({ start(controller) { push = line => controller.enqueue(new TextEncoder().encode(`${JSON.stringify(line)}\n`)); close = () => controller.close(); } });
 const opened = new Response(held, { headers: { 'Content-Type': 'application/x-ndjson' } });
 const stored = { id: 5, author: 'person' as const, author_name: '', body: 'From my phone', created_at: at, row: 12 };
 // The read at the Turn's end holds the row. A later read may no longer hold it (an edit or /undo cut it), and a read
 // again plays the sent line back: neither may draw the old message again. That read waits, so the copied message is seen.
 let land: () => void = () => {};
 const landed = new Promise<void>(resolve => { land = resolve; });
 let reads = 0;
 const fake = onPage(async () => {
  reads += 1;
  return reads === 1 ? opened : reads === 2 ? lines({ sent: { turn: 't-1', text: 'From my phone', row: 12 } }, { end: 'none' }) : lines({ end: 'none' });
 }, [messages([asked]), messages([asked, stored]), async () => { await landed; return messages([asked])(); }, messages([asked])]);
 const screen = await render(fake.page);
 await expect.element(screen.getByText('Plan the December campaign')).toBeVisible();
 push({ run: 't-1', steps: [], now: null });
 push({ sent: { turn: 't-1', text: 'From my phone', row: null } });
 const drawn = () => [...document.querySelectorAll('.turns > li[data-author="person"]')].filter(node => node.textContent?.includes('From my phone'));
 await expect.poll(() => drawn().length).toBe(1);
 expect(drawn()[0].getAttribute('data-kind'), 'drawn as sent, before the session holds it').toBe('sending');
 const order = [...document.querySelectorAll('.turns > li')];
 expect(order.indexOf(drawn()[0]), 'above the live Turn it starts').toBeLessThan(order.indexOf(document.querySelector('li[data-live]')!));
 push({ end: 'ended', run: 't-1', row: 12 }); close();
 await expect.poll(() => drawn()[0]?.getAttribute('data-kind'), { message: 'the session\'s own row takes its place' }).toBeNull();
 expect(drawn().length).toBe(1);
 // The session no longer holds the row, and the line is played back: the message was retired with its row, so nothing is
 // drawn and nothing is left looking unsent.
 land();
 await expect.poll(() => fake.sessions.mock.calls.length, { message: 'the read after the cut' }).toBe(3);
 await expect.poll(() => drawn().length).toBe(0);
 await screen.unmount();
});

test('a message sent while a Turn runs is drawn on the other page as waiting after the current reply, as on the sender\'s (#1589)', async () => {
 let push: (line: unknown) => void = () => {};
 const held = new ReadableStream<Uint8Array>({ start(controller) { push = line => controller.enqueue(new TextEncoder().encode(`${JSON.stringify(line)}\n`)); } });
 const opened = new Response(held, { headers: { 'Content-Type': 'application/x-ndjson' } });
 let reads = 0;
 const fake = onPage(async () => ++reads === 1 ? opened : lines({ end: 'none' }), [messages([asked])]);
 const screen = await render(fake.page);
 await expect.element(screen.getByText('Plan the December campaign')).toBeVisible();
 push({ run: 't-1', steps: [], now: null });
 push({ sent: { turn: 't-2', text: 'And the budget?', row: null } });
 await expect.element(screen.getByText('And the budget?')).toBeVisible();
 await expect.element(screen.getByText('It’ll read this after the current reply')).toBeVisible();
 const order = [...document.querySelectorAll('.turns .msg')].map(node => node.hasAttribute('data-live') ? 'live' : node.textContent?.includes('And the budget?') ? 'queued' : 'asked');
 expect(order).toEqual(['asked', 'live', 'queued']);
 await screen.unmount();
});

// #1475: on a Turn on the Engine's socket, whose view names each call, the call made now is drawn running at the end of
// the list. Opened, it shows its arguments as its live read sent them and says its answer comes when it is back; once it
// ends, the same opened Step fills in its output, with no press again.
test.each([
 ['en', 'Running', 'No answer yet', ['Command'], ['Command', 'Output'], 'Done'],
] as const)('in the %s interface, a running Step opens to its arguments and fills in its output when it ends', async (language, running, note, before, after, done) => {
 const fetched = vi.fn(async (url: string) => String(url).includes('/api/settings-parts') ? Response.json({ data: { state: 'none', pages: [] } }) : undefined);
 vi.stubGlobal('fetch', fetched);
 const asking: StepDetail = { fields: [{ name: 'command', text: 'ls /work' }], links: [], args: '{\n  "command": "ls /work"\n}', answer: null, error: null, seconds: null };
 const answered: StepDetail = { ...asking, fields: [...asking.fields, { name: 'output', text: 'report.md' }], answer: '{\n  "output": "report.md"\n}', seconds: 1.2 };
 const now = { call: 'call_1', tool: 'terminal', preview: 'ls /work' };
 const drawn = (view: LiveRun, details: Map<string, StepDetail>) => page(
  <ConversationTurns slug="pq-learning" company="co-1" record={working} writer asked={() => {}} live={{ view, reply: '', working: true, details }}/>);
 const screen = await render(drawn(run([], now), new Map([['call_1', asking]])));
 const toggle = live()!.querySelector<HTMLButtonElement>('.steps__toggle')!;
 expect(toggle.textContent, 'a call still running is not yet a tool used').toBe(running);
 await expect.poll(() => toggle.getAttribute('aria-expanded')).toBe('true');
 const button = screen.getByRole('button', { name: 'terminal · ls /work', exact: true });
 await expect.element(button).toBeVisible();
 const line = button.element().closest('.step')!;
 expect(line.classList.contains('step--run')).toBe(true);
 expect(line.querySelector('.step__state')?.textContent).toBe(running);
 await button.click();
 const panel = () => document.getElementById(button.element().getAttribute('aria-controls') ?? '');
 await expect.poll(() => panel()?.querySelector('.sdet__sum')?.textContent).toBe(note);
 expect([...panel()!.querySelectorAll(':scope > .fld .fld__n')].map(name => name.textContent)).toEqual(before);
 await screen.rerender(drawn(run([{ ...now, state: 'done' }], null), new Map([['call_1', answered]])));
 await expect.poll(() => [...(panel()?.querySelectorAll(':scope > .fld .fld__n') ?? [])].map(name => name.textContent)).toEqual(after);
 expect(panel()?.querySelector('.sdet__sum'), 'no longer running').toBeNull();
 expect(line.querySelector('.step__state')?.textContent).toBe(done);
 expect(fetched.mock.calls.filter(([url]) => String(url).includes('/api/conversation-step')), 'the open Turn\'s Steps are its live read\'s').toEqual([]);
});
