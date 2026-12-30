import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { ComposerPlaceProvider } from '@/app/composer-place';
import TeamChat from '@/app/c/[slug]/team/[agent]/team-chat';
import TeamChatNotRead from '@/app/c/[slug]/team/[agent]/team-chat-not-read';
import type { ConversationMessage } from '@/lib/conversations';
import type { TeamShelf } from '@/lib/engine/turns.mjs';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/team/ag-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
// A computer shows the shelf open; a phone starts it folded, which its own test reads.
beforeEach(() => page.viewport(1280, 800));
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); sessionStorage.clear(); });

// #5069 (ADR 0097): the shelf above a Team chat's box, over a server that is a script of answers: what its live read says is what
// it shows, who sees which button, and what a refused act says. The server's side is tests/team-chat-shelf.test.mjs, the whole way
// tests/team-chat-shelf.spec.ts.
type Goal = NonNullable<TeamShelf['goal']>; type Loop = NonNullable<TeamShelf['loop']>;
const goal = (more: Partial<Goal> = {}): Goal => ({ title: 'Draft the launch plan', state: 'active', turns: 3, most: 250, criteria: [], subgoals: [], waiting: null, why: null, setAt: 1, ...more });
const loop = (more: Partial<Loop> = {}): Loop => ({ title: 'Check the inbox', state: 'active', every: 300, runs: 3, most: 100, next: Date.now() + 300_000, until: null, why: null, setAt: 2, ...more });

function server(act: (body: Record<string, unknown>) => Response = () => Response.json({ shelf: null })) {
 const acts: Record<string, unknown>[] = []; let say: ((line: object) => void) | null = null; const waiting: object[] = [];
 vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
  const path = String(url);
  if (path === '/api/team-chat-shelf') { const body = JSON.parse(String(init?.body)) as Record<string, unknown>; acts.push(body); return act(body); }
  if (path.startsWith('/api/team-chat-live')) return new Response(new ReadableStream({ start: stream => {
   say = line => stream.enqueue(new TextEncoder().encode(`${JSON.stringify(line)}\n`)); waiting.splice(0).forEach(say);
  } }), { headers: { 'Content-Type': 'application/x-ndjson' } });
  return Response.json(path.startsWith('/api/team-chat') ? { messages: [], writing: false, more: false, nextOffset: 0 } : {});
 }));
 return { acts, tell: (shelf: TeamShelf | null) => { if (say) say({ shelf }); else waiting.push({ shelf }); } };
}
const shown = ({ writer = true, resumes = { goal: true, loop: true }, messages = [] as ConversationMessage[] } = {}) => render(<div className="gw"><ComposerPlaceProvider place={{ company: 'co-1', owner: false, person: 'p-1' }}>
 <TeamChat slug="pq-learning" company="co-1" agent={{ id: 'ag-1', name: 'Mona' }} personName="Laila" writer={writer} resumes={resumes} writing={false} more={false} nextOffset={messages.length}
  record={{ conversation: { id: 'ag-1', agent_id: 'ag-1', agent_name: 'Mona', face: 'ag-1' }, messages, usage: null, pending: false, failed: false, working: null, canStop: false }}/></ComposerPlaceProvider></div>);
type Screen = Awaited<ReturnType<typeof shown>>;
const shelf = (screen: Screen) => screen.container.querySelector<HTMLElement>('[data-shelf]');
const row = (screen: Screen, kind: 'goal' | 'loop') => screen.container.querySelector<HTMLElement>(`[data-shelf-${kind}]`);
const buttons = (element: Element | null) => [...element?.querySelectorAll('.sacts button') ?? []].map(each => each.textContent);
const open = async (screen: Screen, kind: 'goal' | 'loop') => { await expect.poll(() => row(screen, kind)).not.toBeNull(); await userEvent.click(row(screen, kind)!.querySelector('button')!); };
const press = (screen: Screen, kind: 'goal' | 'loop', name: string) => userEvent.click([...row(screen, kind)!.querySelectorAll('.sacts button')].find(each => each.textContent === name)!);

test('there is no shelf with nothing to show, one comes with a goal and a loop as the live read says them, and it goes with them', async () => {
 const { tell } = server(); const screen = await shown();
 tell(null); await new Promise(resolve => setTimeout(resolve, 100)); expect(shelf(screen)).toBeNull();
 tell({ goal: goal(), loop: loop({ state: 'waiting', next: null }) });
 await expect.poll(() => row(screen, 'goal')?.textContent ?? '').toContain('Draft the launch plan');
 expect(row(screen, 'goal')!.textContent).toContain('3 of 250');
 expect(row(screen, 'loop')!.textContent).toMatch(/Check the inbox.*5 min.*3 of 100/);
 expect(row(screen, 'loop')!.querySelector('[data-loop-state]')?.getAttribute('data-loop-state')).toBe('waiting');
 await open(screen, 'loop'); expect(row(screen, 'loop')!.querySelector('.sline--wait')?.textContent).toMatch(/goal/i);
 // The goal ended: the loop's next run is due, and says when.
 tell({ goal: null, loop: loop({ next: new Date(2030, 0, 1, 9, 5).getTime() }) });
 await expect.poll(() => row(screen, 'loop')?.textContent ?? '').toContain('9:05');
 expect(row(screen, 'goal')).toBeNull();
 tell(null); await expect.poll(() => shelf(screen)).toBeNull();
});

test('whoever writes pauses, clears and stops, asked once before what ends one, and the answer is drawn at once', async () => {
 const { acts, tell } = server(({ act }) => Response.json({ shelf: act === 'goal.pause' ? { goal: goal({ state: 'paused' }), loop: loop() } : act === 'loop.stop' ? { goal: goal({ state: 'paused' }), loop: null } : null }));
 const screen = await shown(); tell({ goal: goal(), loop: loop() });
 await open(screen, 'goal'); expect(buttons(row(screen, 'goal'))).toEqual(['Pause', 'Clear']);
 await press(screen, 'goal', 'Pause'); await expect.poll(() => buttons(row(screen, 'goal'))).toEqual(['Resume', 'Clear']);
 await open(screen, 'loop'); expect(buttons(row(screen, 'loop'))).toEqual(['Pause', 'Stop']);
 await press(screen, 'loop', 'Stop'); expect(acts.map(each => each.act)).toEqual(['goal.pause']);
 await press(screen, 'loop', 'Stop loop'); await expect.poll(() => row(screen, 'loop')).toBeNull();
 expect(acts).toEqual([{ company: 'co-1', agent: 'ag-1', act: 'goal.pause', setAt: 1 }, { company: 'co-1', agent: 'ag-1', act: 'loop.stop', setAt: 2 }]);
});

test('an answer that comes after a newer word of the live read leaves the newer one drawn', async () => {
 let answer: (response: Response) => void = () => {}; const { tell } = server(() => new Promise<Response>(resolve => { answer = resolve; }) as unknown as Response);
 const screen = await shown(); tell({ goal: null, loop: loop({ state: 'paused' }) });
 await open(screen, 'loop'); await press(screen, 'loop', 'Resume');
 // The run it began ended the loop before the Resume's own answer landed.
 tell({ goal: null, loop: loop({ state: 'done', next: null }) }); await expect.poll(() => row(screen, 'loop')!.querySelector('[data-loop-state]')!.getAttribute('data-loop-state')).toBe('done');
 answer(Response.json({ shelf: { goal: null, loop: loop() } }));
 await expect.poll(() => buttons(row(screen, 'loop'))).toEqual(['Clear']); await expect.poll(() => row(screen, 'loop')!.querySelector<HTMLButtonElement>('.sacts button')!.disabled).toBe(false);
 expect(row(screen, 'loop')!.querySelector('[data-loop-state]')!.getAttribute('data-loop-state')).toBe('done');
});

test('what a Member confirms is for the goal they saw: another set in its place takes the question away, and one refused says so', async () => {
 const { acts, tell } = server(() => Response.json({ error: 'teamChatShelfReplaced' }, { status: 409 })); const screen = await shown(); tell({ goal: goal(), loop: null });
 await open(screen, 'goal'); await press(screen, 'goal', 'Clear'); expect(buttons(row(screen, 'goal'))).toContain('Clear goal');
 tell({ goal: goal({ title: 'Write the report', setAt: 9 }), loop: null });
 await expect.poll(() => buttons(row(screen, 'goal'))).toEqual(['Pause', 'Clear']); expect(acts).toEqual([]);
 await press(screen, 'goal', 'Pause'); await expect.poll(() => row(screen, 'goal')!.querySelector('[role=alert]')?.textContent ?? '').toMatch(/changed this first/);
 expect(acts).toEqual([{ company: 'co-1', agent: 'ag-1', act: 'goal.pause', setAt: 9 }]);
});

test('a Role that may not start a loop has no Resume on one, with the reason, and a Viewer reads both rows with no button', async () => {
 const both = { goal: goal({ state: 'paused' }), loop: loop({ state: 'paused', next: null }) } satisfies TeamShelf;
 const first = server(); const contributor = await shown({ resumes: { goal: true, loop: false } }); first.tell(both);
 await open(contributor, 'loop'); expect(buttons(row(contributor, 'loop'))).toEqual(['Stop']); expect(row(contributor, 'loop')!.textContent).toMatch(/Manager/);
 await open(contributor, 'goal'); expect(buttons(row(contributor, 'goal'))).toEqual(['Resume', 'Clear']);
 await contributor.unmount();
 const second = server(); const viewer = await shown({ writer: false, resumes: { goal: false, loop: false } }); second.tell(both);
 for (const kind of ['goal', 'loop'] as const) { await open(viewer, kind); expect(row(viewer, kind)!.querySelector('.sbody')).not.toBeNull(); expect(row(viewer, kind)!.querySelectorAll('.sbody button').length).toBe(0); }
 expect(row(viewer, 'loop')!.textContent).not.toMatch(/Manager/);
});

test('an act that failed says so on its row and leaves the shelf as it was, and an Engine that needs its update says that', async () => {
 let answer = () => Response.json({ error: 'teamChatShelfFailed' }, { status: 503 });
 const { tell } = server(() => answer()); const screen = await shown(); tell({ goal: goal(), loop: loop() });
 await open(screen, 'goal'); await press(screen, 'goal', 'Pause');
 await expect.poll(() => row(screen, 'goal')!.querySelector('[role=alert]')?.textContent ?? '').toMatch(/\w/);
 expect(buttons(row(screen, 'goal'))).toEqual(['Pause', 'Clear']);
 answer = () => { throw new TypeError('offline'); };
 await open(screen, 'loop'); await press(screen, 'loop', 'Pause'); await expect.poll(() => row(screen, 'loop')!.querySelector('[role=alert]')).not.toBeNull();
 answer = () => Response.json({ error: 'agentsOlder' }, { status: 409 });
 await press(screen, 'loop', 'Pause'); await expect.poll(() => row(screen, 'loop')!.querySelector('[role=alert]')?.textContent ?? '').toMatch(/update/i);
});

test('at 390 px a long Arabic goal and a long English loop stay in the shelf, folded at first, each in its own direction', async () => {
 await page.viewport(390, 800);
 const arabic = 'اكتب خطة إطلاق كاملة للمنتج الجديد مع جدول أسبوعي ومسؤول لكل خطوة وميزانية مفصلة لكل قناة تسويقية '.repeat(4).trim();
 const english = `Check every campaign for ${'averyverylongunbrokenname'.repeat(6)} and report what changed since the last run in one line`;
 const { tell } = server(); const screen = await shown(); tell({ goal: goal({ title: arabic }), loop: loop({ title: english, state: 'waiting', next: null }) });
 await expect.poll(() => screen.container.querySelector('.shelf-fold')?.textContent ?? '').toMatch(/goal.*loop/i);
 expect(shelf(screen)).toBeNull();
 await userEvent.click(screen.container.querySelector('.shelf-fold')!);
 await expect.poll(() => row(screen, 'goal')).not.toBeNull();
 for (const kind of ['goal', 'loop'] as const) {
  const title = row(screen, kind)!.querySelector<HTMLElement>('[dir=auto]')!;
  expect(getComputedStyle(title).direction).toBe(kind === 'goal' ? 'rtl' : 'ltr');
  await open(screen, kind);
 }
 await expect.poll(() => row(screen, 'loop')!.querySelector('.sbody__t')?.textContent).toBe(english);
 expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
 const box = shelf(screen)!.getBoundingClientRect();
 for (const each of shelf(screen)!.querySelectorAll('button, .sbody__t, .srow__m')) expect(each.getBoundingClientRect().right).toBeLessThanOrEqual(box.right + 1);
});

test('a Turn the Engine began for a goal or a loop is one short line under nobody\'s name', async () => {
 server(); const at = new Date().toISOString(); const engine = { author: 'engine' as const, author_name: '', body: '', created_at: at };
 const screen = await shown({ messages: [{ id: 1, ...engine, kind: 'goalTurn' }, { id: 2, author: 'agent', author_name: 'Mona', body: 'Week one is done.', created_at: at }, { id: 3, ...engine, kind: 'loopTurn', loopRun: 3 }] });
 await expect.element(screen.getByText('Week one is done.')).toBeVisible();
 expect([...screen.container.querySelectorAll('.note')].map(each => [each.getAttribute('data-kind'), each.textContent])).toEqual([['goalTurn', 'Went on with the goal'], ['loopTurn', 'Loop, run 3']]);
 expect(screen.container.querySelector('.msg[data-author=person]')).toBeNull();
});

test('a chat whose first read failed has its Resume once it is read again', async () => {
 const { tell } = server(); const drawn = vi.mocked(fetch).getMockImplementation()!;
 vi.mocked(fetch).mockImplementation(async (url, init) => String(url).startsWith('/api/team-chat?')
  ? Response.json({ agent: { id: 'ag-1', name: 'Mona' }, writer: true, messages: [], writing: false, more: false, nextOffset: 0 }) : drawn(url, init));
 const screen = await render(<div className="gw"><ComposerPlaceProvider place={{ company: 'co-1', owner: false, person: 'p-1' }}>
  <TeamChatNotRead slug="pq-learning" company="co-1" agent="ag-1" personName="Laila" resumes={{ goal: true, loop: true }}/></ComposerPlaceProvider></div>);
 await screen.getByRole('button', { name: 'Try again' }).click();
 tell({ goal: goal({ state: 'paused' }), loop: null });
 await open(screen, 'goal'); expect(buttons(row(screen, 'goal'))).toEqual(['Resume', 'Clear']);
});
