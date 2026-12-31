import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { userEvent, page as browser } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { ConversationTurns } from '@/app/conversation-thread';
import type { ConversationRecord } from '@/lib/conversation-frame';
import type { LiveRun } from '@/app/run-activity';
import type { ShownSteer } from '@/app/conversation/engine-run';
import type { RunStep, Thought } from '@/lib/conversations';
import '@/app/tokens.css';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/conversations/cv-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(async () => { vi.unstubAllGlobals(); localStorage.clear(); await browser.viewport(1440, 900); });

// #5523, #5660, #5811: what an Agent did in a Turn is one line over its reply (app/turn-work.tsx), which says what it does now while it
// works and what it did once the work ended, over one card: a row for each thought and call in the order they happened, seen as they
// happen and folded away once the work ends.
const at = '2026-06-10T10:14:00Z';
const asked = { id: 1, author: 'person' as const, author_name: 'Omar', body: 'Plan the campaign', created_at: at };
const working: ConversationRecord = { conversation: { id: 'cv-1', agent_id: 'a-1', agent_name: 'Ads', face: 'c-1' }, messages: [asked], usage: null, pending: true, failed: false, working: null, canStop: true };
type Made = LiveRun['steps'][number];
const made = (n: number, live = true): Made => ({ ...(live ? { call: `call_${n}` } : {}), tool: `tool_${n}`, preview: null, state: 'done' });
const many = (count: number, live = true) => Array.from({ length: count }, (_, n) => made(n, live));
const landed = (steps: RunStep[], thoughts: Thought[]): ConversationRecord => ({ ...working, pending: false, canStop: false, messages: [asked,
 { id: 2, author: 'agent', author_name: 'Ads', body: 'Here is the plan.', created_at: at, thoughts, steps: { list: steps, seconds: 41 } }] });
type Live = { view: LiveRun | null, thoughts?: Thought[], writing?: boolean, reply?: string, wait?: string, summing?: boolean, asks?: boolean, steers?: ShownSteer[], details?: Map<string, never>, working: boolean };
const page = (record: ConversationRecord, live: Live, dir: 'ltr' | 'rtl' = 'ltr') => <div dir={dir}><div className="gw"><div className="chat">
 <ConversationTurns slug="pq-learning" company="co-1" record={record} writer asked={() => {}} live={{ reply: '', ...live }}/></div></div></div>;
const view = (steps: Made[], now: LiveRun['now'] = null, more: Partial<LiveRun> = {}): LiveRun => ({ run: 'run_1', steps, now, ...more });
const stored = (steps: RunStep[], thoughts: Thought[] = [], dir: 'ltr' | 'rtl' = 'ltr') => page(landed(steps, thoughts), { view: null, working: false }, dir);

const turn = () => document.querySelector('li[data-live], li[data-author="agent"]')!;
const line = () => turn().querySelector<HTMLButtonElement>('.steps__toggle')!;
const saying = () => turn().querySelector('.steps__said')?.textContent;
const card = () => document.getElementById(line().getAttribute('aria-controls')!)!;
const rows = () => [...card().querySelectorAll(':scope > li')].map(row => row.textContent);
const twoThoughts: Thought[] = [{ text: 'Look first.', after: 0, ms: 4000 }, { text: 'Now the totals.', after: 2, ms: 6000 }];
const search: RunStep = { tool: 'web_search', preview: 'summer courses', state: 'done' };
const command: RunStep = { tool: 'terminal', preview: 'ls -la /work', state: 'done' };

test('at rest one closed line says what was done by kind and what failed, and opens to one card of rows in the order they happened', async () => {
 const steps: RunStep[] = [command, { tool: 'web_extract', preview: 'https://example.com/gone', state: 'failed', error: '404 Not Found' }, search, { ...command, preview: 'date' }];
 await render(stored(steps, twoThoughts));
 await expect.poll(saying).toBe('Ran 2 commands, read a page, searched the web, 1 failed');
 expect(turn().querySelectorAll('.steps').length, 'one line for the whole Turn').toBe(1);
 expect([line().getAttribute('aria-expanded'), card().hidden]).toEqual(['false', true]);
 expect(turn().querySelector('.steps')!.nextElementSibling?.className, 'over the reply').toContain('bubble--agent');
 line().click();
 await expect.poll(rows).toEqual(['Look first.', 'Ran a command ls -la /work', 'Read a page https://example.com/gone Failed', 'Now the totals.', 'Searched the web summer courses', 'Ran a command date']);
 expect(card().textContent).not.toMatch(/Done|Thought for/);
 const subject = card().querySelector<HTMLElement>('.step__subject--code')!;
 expect([subject.dir, getComputedStyle(subject).fontFamily]).toEqual(['ltr', expect.stringContaining('monospace')]);
 line().click();
 await expect.poll(() => card().hidden).toBe(true);
});

test('a Turn that only thought says for how long, and nothing when no holder timed it', async () => {
 const screen = await render(stored([], [{ text: 'Easy.', after: 0, ms: 12_000 }]));
 await expect.poll(saying).toBe('Thought for 12s');
 await screen.rerender(stored([], [{ text: 'Easy.', after: 0 }]));
 await expect.poll(saying).toBe('Thought');
});

test('while the Agent works the line is live over its rows, says what it does now, and becomes the summary in the same place as the words come', async () => {
 const screen = await render(page(working, { view: null, working: true }));
 await expect.poll(saying).toBe('Thinking');
 await screen.rerender(page(working, { view: view([]), working: true }));
 await expect.poll(saying).toBe('Thinking');
 const button = line(); const left = () => button.getBoundingClientRect().top;
 const top = left();
 expect(button.querySelector('.dot--working')).not.toBeNull();
 expect([button.disabled, button.querySelector('.chev')], 'nothing to open yet').toEqual([true, null]);
 for (const [now, words] of [[{ tool: 'web_search', preview: 'courses' }, 'Searching the web'], [{ tool: 'web_extract', preview: null }, 'Reading a page'], [{ tool: 'connectors__gmail__send_email', preview: null, label: 'Gmail · send email' }, 'Gmail · send email']] as const) {
  await screen.rerender(page(working, { view: view([], now), working: true }));
  await expect.poll(saying).toBe(words);
  expect(turn().querySelector('[role=status]')?.textContent, 'told to a screen reader').toBe(words);
 }
 expect(document.querySelector('.activity'), 'nothing else says it').toBeNull();
 const steps: Made[] = [{ call: 'c1', tool: 'web_search', preview: 'courses', state: 'done' }];
 await screen.rerender(page(working, { view: view(steps), working: true }));
 await expect.poll(saying).toBe('Thinking');
 expect([button.getAttribute('aria-expanded'), rows()], 'seen with no press').toEqual(['true', ['Searched the web courses']]);
 await screen.rerender(page(working, { view: view(steps), reply: 'Here is', writing: true, working: true }));
 await expect.poll(saying).toBe('Searched the web');
 expect([line() === button, left(), button.querySelector('.dot'), turn().querySelector('.steps [role=status]')]).toEqual([true, top, null, null]);
 const words = () => turn().querySelector('.bubble--agent')!.getBoundingClientRect().top;
 const place = words();
 // A call after the words it wrote: the line is live again, and the words stay where they are.
 await screen.rerender(page(working, { view: view(steps, { tool: 'terminal', preview: null }), reply: 'Here is', working: true }));
 await expect.poll(saying).toBe('Running a command');
 expect([button.getAttribute('aria-expanded'), words()], 'neither folded nor opened by the words').toEqual(['true', expect.closeTo(place, 0)]);
 await screen.rerender(stored([search]));
 await expect.poll(saying).toBe('Searched the web');
 expect([line() === button, left(), button.getAttribute('aria-expanded'), card().hidden], 'folded into the line, in the same place').toEqual([true, top, 'false', true]);
});

test.each([
 ['a provider makes it wait', { wait: 'Rate limited. Waiting 2.8s…' }, 'Rate limited. Waiting 2.8s…'],
 ['the earlier conversation is summed up', { summing: true }, 'Summing up the earlier conversation first…'],
 ['it waits on the person', { asks: true }, 'Waiting for your answer'],
])('while %s, the line under the transcript says so and the one in the reply rests', async (_, more, words) => {
 await render(page(working, { view: view([{ call: 'c1', tool: 'web_search', preview: null, state: 'done' }]), working: true, ...more }));
 await expect.poll(() => document.querySelector('.activity__t')?.textContent).toBe(words);
 expect(saying()).toBe('Searched the web');
 expect([line().getAttribute('aria-expanded'), card().hidden], 'its rows stay as they are').toEqual(['true', false]);
 expect(turn().querySelector('.steps .dot, .steps [role=status]')).toBeNull();
});

test('while the Agent works the card shows its newest rows, the ones before behind one line, and one the person opened stays open as calls come and the reply lands', async () => {
 const screen = await render(page(working, { view: view(many(20)), thoughts: twoThoughts.slice(0, 1), working: true }));
 await expect.poll(saying).toBe('Thinking');
 const newest = (from: number, to: number) => Array.from({ length: to - from }, (_, n) => `tool_${from + n}`);
 await expect.poll(rows).toEqual(['Show 13 earlier', ...newest(12, 20)]);
 const height = card().getBoundingClientRect().height;
 await screen.rerender(page(working, { view: view(many(100)), thoughts: twoThoughts.slice(0, 1), working: true }));
 await expect.poll(rows).toEqual(['Show 93 earlier', ...newest(92, 100)]);
 expect(card().getBoundingClientRect().height, 'no taller for eighty calls more').toBeCloseTo(height, 0);
 // Closed and opened again while the reply is written, it still shows the newest alone.
 await screen.rerender(page(working, { view: view(many(100)), thoughts: twoThoughts.slice(0, 1), writing: true, reply: 'Here', working: true }));
 await expect.poll(saying).toBe('Used 100 tools');
 line().click(); await expect.poll(() => card().hidden).toBe(true); line().click();
 await expect.poll(() => rows().length).toBe(9);
 await screen.rerender(stored(many(100, false), twoThoughts.slice(0, 1)));
 await expect.poll(saying).toBe('Used 100 tools');
 expect([line().getAttribute('aria-expanded'), rows().length]).toEqual(['true', 9]);
 const more = screen.getByRole('button', { name: 'Show 93 earlier' });
 (more.element() as HTMLButtonElement).focus(); await userEvent.keyboard('{Enter}');
 await expect.poll(() => rows().length).toBe(101);
 expect(document.activeElement, 'the focus goes to the card\'s own line').toBe(line());
});

test('a Step opened in a live card keeps its panel, its row and the rows before it as calls come and once the reply is in', async () => {
 const detail = { fields: [{ name: 'command' as const, text: 'ls /work' }], links: [], args: null, answer: null, error: null, seconds: null };
 const live = { details: new Map([['call_9', detail]]) as never, working: true };
 const screen = await render(page(working, { view: view(many(10)), ...live }));
 await expect.poll(saying).toBe('Thinking');
 await screen.getByRole('button', { name: 'tool_9', exact: true }).click();
 const panel = turn().querySelector('.sdet')!; const first = rows()[1];
 expect(panel.textContent).toContain('ls /work');
 await screen.rerender(page(working, { view: view(many(30)), ...live }));
 await expect.poll(() => rows().length).toBe(29);
 expect([panel.isConnected, rows()[1]]).toEqual([true, first]);
 await screen.rerender(stored(many(30, false)));
 await expect.poll(saying).toBe('Used 30 tools');
 expect([panel.isConnected, panel.getClientRects().length > 0], 'the same panel, not one drawn again').toEqual([true, true]);
});

test('a press on the live line still lands when the stored reply takes its place (#5124)', async () => {
 const screen = await render(page(working, { view: view(many(4)), thoughts: twoThoughts, working: true }));
 await expect.poll(saying).toBe('Thinking');
 const button = line();
 await screen.rerender(stored(many(4, false), twoThoughts));
 await expect.poll(saying).toBe('Used 4 tools');
 button.click();
 await expect.poll(rows).toEqual(['Look first.', 'tool_0', 'tool_1', 'Now the totals.', 'tool_2', 'tool_3']);
});

test('a question the Agent asked is no row and no tool of it, live and once the reply is in', async () => {
 const question: Made = { call: 'call_q', tool: 'clarify', preview: null, state: 'done' };
 const screen = await render(page(working, { view: view([made(0), question, made(1)]), thoughts: [{ text: 'Now the totals.', after: 2 }], writing: true, reply: 'Here', working: true }));
 await expect.poll(saying).toBe('Used 2 tools');
 await expect.poll(rows).toEqual(['tool_0', 'Now the totals.', 'tool_1']);
 await screen.rerender(stored(many(2, false), [{ text: 'Now the totals.', after: 1 }]));
 await expect.poll(() => turn().textContent).toContain('Here is the plan.');
 line().click();
 await expect.poll(rows).toEqual(['tool_0', 'Now the totals.', 'tool_1']);
});

const lines = () => [...document.querySelectorAll('.steps__toggle')].map(each => [each.querySelector('.steps__said')?.textContent, each.getAttribute('aria-expanded')]);
const steered = (steps: Made[]) => page(working, { view: view(steps), steers: [{ id: 's1', text: 'Totals only', state: 'landed', after: 2 }], working: true });
test('a Turn a steer cut keeps a line for each part: the one before folds as the Agent goes on, and the new one is open', async () => {
 const screen = await render(page(working, { view: view(many(2)), working: true }));
 await expect.poll(rows).toEqual(['tool_0', 'tool_1']);
 await screen.rerender(steered(many(3)));
 await expect.poll(() => document.body.textContent).toContain('Totals only');
 await expect.poll(lines).toEqual([['Used 2 tools', 'false'], ['Thinking', 'true']]);
});

test('a part of a steered Turn the person opened stays open, and one they closed says nothing of the next', async () => {
 const screen = await render(page(working, { view: view(many(2)), working: true }));
 await expect.poll(saying).toBe('Thinking');
 line().click(); await expect.poll(() => card().hidden).toBe(true); line().click(); await expect.poll(() => card().hidden).toBe(false);
 await screen.rerender(steered(many(3)));
 await expect.poll(lines).toEqual([['Used 2 tools', 'true'], ['Thinking', 'true']]);
 document.querySelectorAll<HTMLElement>('.steps__toggle')[0].click();
 await expect.poll(lines).toEqual([['Used 2 tools', 'false'], ['Thinking', 'true']]);
});

test('the calls and thoughts are seen as they happen, in order, each new one at the end, with no press', async () => {
 const screen = await render(page(working, { view: view([]), thoughts: twoThoughts.slice(0, 1), working: true }));
 await expect.poll(rows).toEqual(['Look first.']);
 await screen.rerender(page(working, { view: view(many(2)), thoughts: twoThoughts.slice(0, 1), working: true }));
 await expect.poll(rows).toEqual(['Look first.', 'tool_0', 'tool_1']);
 await screen.rerender(page(working, { view: view(many(3)), thoughts: twoThoughts, writing: true, reply: 'So far', working: true }));
 await expect.poll(rows).toEqual(['Look first.', 'tool_0', 'tool_1', 'Now the totals.', 'tool_2']);
 expect(turn().querySelectorAll('.steps').length, 'one sequence under one line').toBe(1);
 expect(card().closest('[aria-live]') ?? card().querySelector('[aria-live], [role=status]'), 'no row is told to a screen reader').toBeNull();
 await screen.rerender(stored(many(3, false), twoThoughts));
 await expect.poll(() => card().hidden).toBe(true);
 line().click();
 await expect.poll(rows).toEqual(['Look first.', 'tool_0', 'tool_1', 'Now the totals.', 'tool_2']);
 line().click();
 await expect.poll(() => card().hidden, { message: 'closed whole' }).toBe(true);
});

test('one the person closed while the Agent works stays closed as calls and words come and once the reply lands', async () => {
 const screen = await render(page(working, { view: view(many(2)), working: true }));
 await expect.poll(() => card().hidden).toBe(false);
 line().click();
 await expect.poll(() => card().hidden).toBe(true);
 await screen.rerender(page(working, { view: view(many(5)), working: true }));
 await expect.poll(() => line().getAttribute('aria-expanded')).toBe('false');
 await screen.rerender(page(working, { view: view(many(6)), writing: true, reply: 'Here', working: true }));
 await expect.poll(saying).toBe('Used 6 tools');
 expect(card().hidden).toBe(true);
 await screen.rerender(stored(many(6, false)));
 await expect.poll(() => turn().textContent).toContain('Here is the plan.');
 expect(card().hidden).toBe(true);
});

test('the rows fold as the Turn ends, before its reply is read', async () => {
 const screen = await render(page(working, { view: view(many(2)), reply: 'Here', working: true }));
 await expect.poll(() => card().hidden).toBe(false);
 await screen.rerender(page(working, { view: view(many(2), null, { until: Date.now(), ended: true }), reply: 'Here', working: true }));
 await expect.poll(() => card().hidden).toBe(true);
 expect(saying()).toBe('Used 2 tools');
});

test('a new row comes in with no animation for who asked for less motion', () => {
 const rules = [...document.styleSheets].flatMap(sheet => [...sheet.cssRules]).filter(rule => rule instanceof CSSMediaRule && rule.conditionText.includes('prefers-reduced-motion'));
 expect(rules.some(rule => /is-going .steps__list > li[^{]*\{\s*animation: (auto ease 0s 1 normal none running )?none/.test(rule.cssText))).toBe(true);
});

test('a keyboard on a row as the work folds is left on the line, never nowhere', async () => {
 const live = { details: new Map([['call_1', { fields: [], links: [], args: '{}', answer: null, error: null, seconds: null }]]) as never, working: true };
 const screen = await render(page(working, { view: view(many(2)), ...live }));
 await expect.poll(() => rows().length).toBe(2);
 card().querySelector<HTMLElement>('.step__open')!.focus();
 await screen.rerender(stored(many(2, false)));
 await expect.poll(() => card().hidden).toBe(true);
 expect(document.activeElement).toBe(line());
});

test('a long thought is one line until it is pressed, then whole, and the person\'s choice is the next one\'s', async () => {
 const long = `**Checking the budget**\n\n${'The week-2 plan is short of two posts. '.repeat(80).trim()}`;
 const screen = await render(stored([search], [{ text: long, after: 0 }, { text: 'The second week is two posts short, so two more go in before Thursday.', after: 1 }, { text: 'Fine.', after: 1 }]));
 await expect.poll(saying).toBe('Searched the web'); line().click();
 const thoughts = () => [...card().querySelectorAll<HTMLElement>('.think')];
 await expect.poll(() => thoughts().length).toBe(2);
 expect(thoughts().map(each => each.querySelector('button')!.getBoundingClientRect().height), 'one line each').toEqual([36, 36]);
 const [first, second] = thoughts(); const button = first.querySelector('button')!;
 expect([button.textContent, first.querySelector('svg')?.dataset.icon]).toEqual(['Checking the budget', 'chevronDown']);
 button.click();
 await expect.poll(() => button.getAttribute('aria-expanded')).toBe('true');
 const body = first.querySelector<HTMLElement>('.think__body')!;
 expect([body.querySelector('strong')?.textContent, body.querySelectorAll('p').length, body.textContent!.length > 3000]).toEqual(['Checking the budget', 2, true]);
 expect(second.querySelector('button')!.getAttribute('aria-expanded'), 'the others stay folded').toBe('false');
 // Kept open, the thoughts of the next card are open in it.
 await screen.unmount();
 await render(stored([search], [{ text: long, after: 0 }]));
 await expect.poll(saying).toBe('Searched the web'); expect(card().hidden, 'the card itself stays closed').toBe(true); line().click();
 await expect.poll(() => card().querySelector('.think button')?.getAttribute('aria-expanded')).toBe('true');
});

test('a failed call opens to its error and what was asked, though nothing else of it can be read', async () => {
 const screen = await render(stored([{ tool: 'web_extract', preview: 'https://example.com/gone', state: 'failed', error: '404 Not Found' }]));
 vi.stubGlobal('fetch', vi.fn(async () => new Response('{"state":"notNow"}', { status: 503 })));
 await expect.poll(saying).toBe('Read a page, 1 failed'); line().click();
 const row = screen.getByRole('button', { name: 'Read a page https://example.com/gone Failed' });
 await expect.element(row).toBeVisible();
 const probe = document.createElement('span'); probe.style.color = 'var(--gw-danger-text)'; document.querySelector('.gw')!.append(probe);
 expect(getComputedStyle(row.element().querySelector('.step__state')!).color).toBe(getComputedStyle(probe).color);
 await row.click();
 await expect.poll(() => card().querySelector('.sdet')?.textContent).toBe('404 Not FoundRead a page · https://example.com/gone');
});

for (const dir of ['ltr', 'rtl'] as const) test(`on a phone the line and its rows are 44px to press, one line each, and nothing is wider than the chat (${dir})`, async () => {
 await browser.viewport(390, 844);
 const long: RunStep[] = [{ ...command, preview: `ls ${'very-long-name-'.repeat(20)}` }, { ...search, preview: 'أفضل كورسات محاسبة في القاهرة للمبتدئين السنة دي بأسعار كويسة ومواعيد مسائية' }, { tool: 'web_extract', preview: `https://example.com/${'a'.repeat(200)}`, state: 'failed' }];
 await render(stored(long, [{ text: 'A thought long enough to be cut on a phone, and then some more of it to read.', after: 0 }], dir));
 await expect.poll(saying).toBe('Ran a command, searched the web, read a page, 1 failed'); line().click();
 await expect.poll(() => rows().length).toBe(4);
 const box = card().getBoundingClientRect();
 for (const each of [line(), ...card().querySelectorAll<HTMLElement>('li > button')]) {
  const at = each.getBoundingClientRect();
  expect(at.height).toBeGreaterThanOrEqual(44);
  if (each !== line()) expect(at.height, each.textContent!).toBe(44);
  expect([at.left >= box.left - 0.5, at.right <= box.right + 0.5]).toEqual([true, true]);
 }
 // The chevron stands at the row's end, and the query keeps its own direction.
 const chevron = card().querySelector('.step__open .chev')!.getBoundingClientRect();
 expect(dir === 'ltr' ? box.right - chevron.right : chevron.left - box.left).toBeCloseTo(12, 0);
 const query = card().querySelectorAll<HTMLElement>('.step__subject')[1];
 expect([query.matches(':dir(rtl)'), card().querySelector<HTMLElement>('.step__subject')!.matches(':dir(ltr)')]).toEqual([true, true]);
 const failed = card().querySelector('.step__state--fail')!.getBoundingClientRect();
 expect(failed.width, 'Failed is never cut').toBeGreaterThan(30);
 expect(card().scrollWidth, 'nothing reaches past the card').toBeLessThanOrEqual(card().clientWidth);
});

test('the chevron points to the side while the card is closed, and down once it is open', async () => {
 const screen = await render(stored([search]));
 await expect.poll(saying).toBe('Searched the web');
 const turned = () => getComputedStyle(line().querySelector('.chev')!).transform;
 const side = (degrees: number) => new DOMMatrix(`rotate(${degrees}deg)`).toString();
 const near = (degrees: number) => { const [a, b] = [new DOMMatrix(turned()), new DOMMatrix(side(degrees))]; return Math.abs(a.a - b.a) + Math.abs(a.b - b.b) < 0.01; };
 await expect.poll(() => near(-90)).toBe(true);
 await screen.rerender(stored([search], [], 'rtl'));
 await expect.poll(() => near(90)).toBe(true);
 line().click();
 await expect.poll(turned).toBe('none');
});
