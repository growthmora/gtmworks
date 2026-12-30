import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { ConversationTurns } from '@/app/conversation-thread';
import type { ConversationRecord } from '@/lib/conversation-frame';
import type { LiveRun } from '@/app/run-activity';
import type { ShownSteer } from '@/app/conversation/engine-run';
import type { Thought } from '@/lib/conversations';
import '@/app/tokens.css';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/conversations/cv-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { vi.unstubAllGlobals(); });

// #5523: what an Agent did in a Turn is drawn in the order it happened (app/turn-work.tsx): its thinking, the calls that led to, its next
// thinking, the next calls, then its words; the same live and once the reply is in, and short however long the Turn.
const at = '2026-06-10T10:14:00Z';
const asked = { id: 1, author: 'person' as const, author_name: 'Omar', body: 'Plan the campaign', created_at: at };
const working: ConversationRecord = { conversation: { id: 'cv-1', agent_id: 'a-1', agent_name: 'Ads', face: 'c-1' }, messages: [asked], usage: null, pending: true, failed: false, working: null, canStop: true };
type Made = LiveRun['steps'][number];
const made = (n: number, live = true): Made => ({ ...(live ? { call: `call_${n}` } : {}), tool: `tool_${n}`, preview: null, state: 'done' });
const many = (count: number, live = true) => Array.from({ length: count }, (_, n) => made(n, live));
const landed = (steps: Made[], thoughts: Thought[], took?: number[]): ConversationRecord => ({ ...working, pending: false, canStop: false, messages: [asked,
 { id: 2, author: 'agent', author_name: 'Ads', body: 'Here is the plan.', created_at: at, thoughts, steps: { list: steps, seconds: 41, ...(took ? { took } : {}) } }] });
const page = (record: ConversationRecord, live: { view: LiveRun | null, thoughts?: Thought[], thinking?: boolean, reply?: string, steers?: ShownSteer[], working: boolean }) => <div><div className="gw"><div className="chat">
 <ConversationTurns slug="rs-learning" company="co-1" record={record} writer asked={() => {}} live={{ reply: '', ...live }}/></div></div></div>;
const view = (steps: Made[], now: LiveRun['now'] = null): LiveRun => ({ run: 'run_1', steps, now });
const stored = (steps: Made[], thoughts: Thought[], took?: number[]) => page(landed(steps, thoughts, took), { view: null, working: false });

const turn = () => document.querySelector('li[data-live], li[data-author="agent"]')!;
const inSight = (element: Element) => element.getClientRects().length > 0;
/** What the Turn shows from top to bottom: a piece of thinking, a group's line, the reply. */
const shown = () => [...turn().querySelectorAll('.think, .steps > .steps__toggle, .bubble--agent')].filter(inSight).filter(each => !each.closest('.think') || each.matches('.think'))
 .map(each => each.matches('.think') ? 'thinking' : each.matches('.bubble--agent') ? 'words' : each.textContent);
const group = (name: string) => [...turn().querySelectorAll<HTMLButtonElement>('.work .steps__toggle')].find(each => each.textContent === name)!;
const twoThoughts: Thought[] = [{ text: 'Look first.', after: 0, ms: 4000 }, { text: 'Now the totals.', after: 2, ms: 6000 }];

test('the thinking and the Steps are in the order they happened while the Agent works and once the reply is in, each group with its own time', async () => {
 const screen = await render(page(working, { view: view([made(0), made(1)]), thoughts: twoThoughts, thinking: true, working: true }));
 await expect.poll(shown).toEqual(['thinking', 'Used 2 tools', 'thinking']);
 expect(turn().querySelectorAll('[data-thinking=live]').length, 'only the thinking of now is drawn as it is written').toBe(1);
 expect([...turn().querySelectorAll('.think')].at(-1)!.matches('[data-thinking=live]')).toBe(true);
 await screen.rerender(page(working, { view: view(many(4)), thoughts: twoThoughts, working: true }));
 await expect.poll(shown).toEqual(['thinking', 'Used 2 tools', 'thinking', 'Used 2 tools']);
 await screen.rerender(stored(many(4, false), twoThoughts, [5, 12]));
 await expect.poll(shown).toEqual(['thinking', 'Used 2 tools · 5 sec', 'thinking', 'Used 2 tools · 12 sec', 'words']);
 expect([...turn().querySelectorAll('.think .steps__toggle')].map(each => each.textContent)).toEqual(['Thought for 4s', 'Thought for 6s']);
});

test('a group whose calls answered at once says no time, never "0 sec"', async () => {
 await render(stored(many(4, false), twoThoughts, [0, 12]));
 await expect.poll(shown).toEqual(['thinking', 'Used 2 tools', 'thinking', 'Used 2 tools · 12 sec', 'words']);
});

test('while the Agent works the newest group stands open and the ones before it fold; once the reply is in every group is folded', async () => {
 const screen = await render(page(working, { view: view(many(2)), thoughts: twoThoughts.slice(0, 1), working: true }));
 await expect.poll(() => [...turn().querySelectorAll('.work .steps > .steps__toggle')].map(each => each.getAttribute('aria-expanded'))).toEqual(['true']);
 await screen.rerender(page(working, { view: view(many(3)), thoughts: twoThoughts, working: true }));
 const open = () => [...turn().querySelectorAll('.work .steps')].filter(each => !each.closest('.think')).map(each => each.querySelector('.steps__toggle')!.getAttribute('aria-expanded'));
 await expect.poll(open).toEqual(['false', 'true']);
 await screen.rerender(stored(many(3, false), twoThoughts, [5, 12]));
 await expect.poll(open).toEqual(['false', 'false']);
});

test('a group the person opened or closed stays as they left it when newer calls come and when the reply takes its place', async () => {
 const screen = await render(page(working, { view: view(many(3)), thoughts: twoThoughts, working: true }));
 await expect.poll(() => !!group('Used 1 tool')).toBe(true);
 group('Used 2 tools').click(); group('Used 1 tool').click();
 const open = () => [...turn().querySelectorAll('.work .steps')].filter(each => !each.closest('.think')).map(each => each.querySelector('.steps__toggle')!.getAttribute('aria-expanded'));
 await expect.poll(open).toEqual(['true', 'false']);
 await screen.rerender(page(working, { view: view(many(4)), thoughts: twoThoughts, working: true }));
 await expect.poll(open).toEqual(['true', 'false']);
 await screen.rerender(stored(many(4, false), twoThoughts, [5, 12]));
 await expect.poll(shown).toContain('words');
 expect(open()).toEqual(['true', 'false']);
});

test('a Step opened in the newest group keeps its panel and its group open when the next thinking comes and once the reply is in', async () => {
 const detail = { fields: [{ name: 'command' as const, text: 'ls /work' }], links: [], args: null, answer: null, error: null, seconds: null };
 const live = { details: new Map([['call_1', detail]]), working: true };
 const screen = await render(page(working, { view: view(many(2)), thoughts: twoThoughts.slice(0, 1), ...live }));
 await screen.getByRole('button', { name: 'tool_1', exact: true }).click();
 const panel = turn().querySelector('.sdet')!;
 expect(panel.textContent).toContain('ls /work');
 await screen.rerender(page(working, { view: view(many(3)), thoughts: twoThoughts, ...live }));
 await expect.poll(shown).toContain('Used 1 tool');
 expect([panel.isConnected, inSight(panel)]).toEqual([true, true]);
 await screen.rerender(stored(many(3, false), twoThoughts, [5, 12]));
 await expect.poll(shown).toContain('words');
 expect([panel.isConnected, inSight(panel)], 'the same panel, not one drawn again').toEqual([true, true]);
});

test('a press on the live Turn still lands when the stored reply takes its place (#5124)', async () => {
 const screen = await render(page(working, { view: view(many(4)), thoughts: twoThoughts, working: true }));
 await expect.poll(shown).toEqual(['thinking', 'Used 2 tools', 'thinking', 'Used 2 tools']);
 const buttons = [...turn().querySelectorAll('.work button')];
 await screen.rerender(stored(many(4, false), twoThoughts, [5, 12]));
 await expect.poll(shown).toContain('words');
 expect(buttons.map(each => each.isConnected), 'every button pressed before is the one there now').toEqual(buttons.map(() => true));
});

test('a Turn of 120 model calls shows its newest stretches, the rest behind one line that opens to them, live and once the reply is in', async () => {
 const steps = many(120); const thoughts = steps.map((_, n): Thought => ({ text: `Thought ${n}`, after: n }));
 const height = () => turn().getBoundingClientRect().height;
 const screen = await render(page(working, { view: view(steps.slice(0, 10)), thoughts: thoughts.slice(0, 10), working: true }));
 await expect.poll(shown).toEqual(['Used 7 tools earlier', ...Array.from({ length: 3 }, () => ['thinking', 'Used 1 tool']).flat()]);
 const short = height();
 await screen.rerender(page(working, { view: view(steps), thoughts, working: true }));
 await expect.poll(() => shown()[0]).toBe('Used 117 tools earlier');
 expect(shown().length).toBe(7);
 expect(height(), 'as tall as with ten calls').toBeCloseTo(short, 0);
 await screen.rerender(stored(many(120, false), thoughts, steps.map(() => 1)));
 await expect.poll(() => shown().at(-1)).toBe('words');
 expect(shown().length).toBe(8);
 const earlier = screen.getByRole('button', { name: 'Used 117 tools earlier', exact: true });
 await expect.element(earlier).toHaveAttribute('aria-expanded', 'false');
 await earlier.click();
 await expect.element(earlier).toHaveAttribute('aria-expanded', 'true');
 expect(shown().length, 'every stretch is there').toBe(1 + 240 + 1);
 await earlier.click();
 expect(shown().length).toBe(8);
});

test('a stretch the person opened something in is not put behind the line as newer ones come', async () => {
 const thoughts = many(8).map((_, n): Thought => ({ text: `Thought ${n}`, after: n * 2 }));
 const screen = await render(page(working, { view: view(many(4)), thoughts: thoughts.slice(0, 2), working: true }));
 await expect.poll(shown).toEqual(['thinking', 'Used 2 tools', 'thinking', 'Used 2 tools']);
 const first = turn().querySelector<HTMLButtonElement>('.work__stretch .steps > .steps__toggle[aria-expanded=false]:not(.think *)')!;
 first.click();
 await expect.poll(() => first.getAttribute('aria-expanded')).toBe('true');
 await screen.rerender(page(working, { view: view(many(16)), thoughts, working: true }));
 await expect.poll(() => shown()[0]).toBe('Used 8 tools earlier');
 expect([first.isConnected, inSight(first), first.getAttribute('aria-expanded')]).toEqual([true, true, 'true']);
});

test('one group of a hundred calls with no thinking between them stands open on its newest five while the Agent works', async () => {
 const screen = await render(page(working, { view: view(many(100)), working: true }));
 await expect.poll(shown).toEqual(['Used 100 tools']);
 const names = () => [...turn().querySelectorAll('.step__label')].map(each => each.textContent);
 expect(names()).toEqual(['tool_95', 'tool_96', 'tool_97', 'tool_98', 'tool_99']);
 await screen.getByRole('button', { name: 'Show 95 earlier', exact: true }).click();
 await expect.poll(() => names().length).toBe(100);
 await expect.element(screen.getByRole('button', { name: 'Show 95 earlier', exact: true })).not.toBeInTheDocument();
});

test('a question the Agent asked in the Turn is no Step of it live either, so the groups the person opened stay when the reply lands', async () => {
 const question: Made = { call: 'call_q', tool: 'clarify', preview: null, state: 'done' };
 const thoughts: Thought[] = [{ text: 'Look first.', after: 0 }, { text: 'Now the totals.', after: 3 }];
 const screen = await render(page(working, { view: view([made(0), question, made(1), made(2)]), thoughts, working: true }));
 await expect.poll(shown).toEqual(['thinking', 'Used 2 tools', 'thinking', 'Used 1 tool']);
 const first = group('Used 2 tools'); first.click();
 await expect.poll(() => first.getAttribute('aria-expanded')).toBe('true');
 await screen.rerender(stored(many(3, false), [thoughts[0], { ...thoughts[1], after: 2 }], [5, 12]));
 await expect.poll(shown).toEqual(['thinking', 'Used 2 tools · 5 sec', 'thinking', 'Used 1 tool · 12 sec', 'words']);
 expect([first.isConnected, first.getAttribute('aria-expanded')]).toEqual([true, 'true']);
});

test('a Turn of more calls than its live read tells keeps the groups the person opened when the reply lands', async () => {
 const thoughts: Thought[] = [{ text: 'Look first.', after: 0 }, { text: 'Now the totals.', after: 2 }];
 const screen = await render(page(working, { view: view(many(200)), thoughts, working: true }));
 await expect.poll(shown).toEqual(['thinking', 'Used 2 tools', 'thinking', 'Used 198 tools']);
 const first = group('Used 2 tools'); first.click();
 await expect.poll(() => first.getAttribute('aria-expanded')).toBe('true');
 await screen.rerender(stored(many(230, false), thoughts, [5, 12]));
 await expect.poll(shown).toEqual(['thinking', 'Used 2 tools · 5 sec', 'thinking', 'Used 228 tools · 12 sec', 'words']);
 expect([first.isConnected, first.getAttribute('aria-expanded')]).toEqual([true, 'true']);
});

test('a stretch the person pressed something in stays in sight when a steer cuts the Turn after it', async () => {
 const steps = many(5); const thoughts = steps.map((_, n): Thought => ({ text: `Thought ${n}`, after: n }));
 const screen = await render(page(working, { view: view(steps.slice(0, 2)), thoughts: thoughts.slice(0, 2), working: true }));
 await expect.poll(shown).toEqual(['thinking', 'Used 1 tool', 'thinking', 'Used 1 tool']);
 turn().querySelector<HTMLButtonElement>('.think .steps__toggle')!.click();
 const inOrder = ['thinking', 'Used 1 tool', 'Used 1 tool earlier', ...Array.from({ length: 3 }, () => ['thinking', 'Used 1 tool']).flat()];
 await screen.rerender(page(working, { view: view(steps), thoughts, working: true }));
 await expect.poll(() => [...shown()].sort()).toEqual([...inOrder].sort());
 await screen.rerender(page(working, { view: view(steps), thoughts, steers: [{ id: 's1', text: 'Totals only', state: 'landed', after: 5 }], working: true }));
 await expect.poll(() => document.body.textContent).toContain('Totals only');
 expect([...shown()].sort()).toEqual([...inOrder].sort());
});

test('showing the earlier Steps of the newest group leaves the focus on its line', async () => {
 const screen = await render(page(working, { view: view(many(12)), thoughts: twoThoughts.slice(0, 1), working: true }));
 const more = screen.getByRole('button', { name: 'Show 7 earlier' });
 (more.element() as HTMLButtonElement).focus(); await userEvent.keyboard('{Enter}');
 await expect.poll(() => turn().querySelectorAll('.step').length).toBe(12);
 expect(document.activeElement?.textContent).toBe('Used 12 tools');
});
