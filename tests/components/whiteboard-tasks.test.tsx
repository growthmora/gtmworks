import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import '@/app/tokens.css';
import '@/app/shell.css';
import Canvas from '@/app/c/[slug]/work/whiteboards/canvas/canvas';
import { opened, play, type Act, type Answer, type Thing } from '@/lib/whiteboards/doc.mjs';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push() {}, prefetch() {}, refresh() {} }), usePathname: () => '/c/acme/work/whiteboards/b', useSearchParams: () => new URLSearchParams() }));

// #5149 (ADR 0053): the window that turns a branch into Tasks, with a server stood in for. Which Tasks and in what order is
// tests/whiteboard-branch-tasks.test.mjs's; the real server, the test Engine and two people are tests/whiteboards-tasks.spec.ts's.
const id = (n: number) => `00000000-0000-4000-8000-0000000002${String(n).padStart(2, '0')}`; const root = id(0);
const put = (n: number, kind: string, data: Record<string, unknown>, parent: string | null = null): Thing => ({ id: id(n), seq: 1, kind, parent, rank: n, x: null, y: null, data });
const arabic = 'اكتب خطة إطلاق منتجات رمضان الكاملة مع كل القنوات والمواعيد والميزانيات المطلوبة لكل فريق في الشركة';
const long = 'Write the whole launch plan with every channel, its dates and the budget that each of the teams in the company needs for it';
const branch = [put(0, 'topic', { title: 'Plan' }), put(1, 'topic', { title: 'Launch' }, root), put(2, 'topic', { title: 'Words' }, id(1)), put(3, 'topic', { title: 'Draft', note: 'In two languages' }, id(2)), put(4, 'topic', { title: 'Check' }, id(2)), put(5, 'topic', { title: 'Film' }, id(1)), put(6, 'topic', { title: 'Alone' }, root)];
const lead = '3b000000-0000-0000-0000-000000000001'; const ads = '3b000000-0000-0000-0000-000000000002';
type Asked = { node: string, after: string[], title: string, description: string, assignee: string, line: string | null };
const patched: Act[][] = []; const asked: Asked[] = [];
/** What the server does with the next request for a Task: answers, keeps the answer back, refuses, or waits to be told. */
let how: (node: string, tries: number) => Response | 'make' | 'lose' | Promise<'make'> = () => 'make';
class Socket extends EventTarget { static OPEN = 1; readyState = 1; close() {} send() {} }
beforeEach(async () => { sessionStorage.clear(); patched.length = 0; asked.length = 0; how = () => 'make'; vi.stubGlobal('WebSocket', Socket); await page.viewport(1280, 900); });
afterEach(() => { vi.unstubAllGlobals(); });

async function open(items = branch, { may = true, edits = true } = {}) {
 const first: Answer = { board: { id: 'b', company: 'c', title: null, shared: true, grows: 'right', root, seq: 1, archived: false, mine: true, maker: 'A person', edits, restores: false }, items };
 let state = opened(first); let seq = 1; const tries = new Map<string, number>(); const answer = () => ({ board: { ...state.board, seq }, items: [...state.things.values()].map(one => ({ ...one, seq })) });
 vi.stubGlobal('fetch', vi.fn(async (at: RequestInfo | URL, init?: RequestInit) => {
  const address = String(at); const body = init?.body ? JSON.parse(String(init.body)) : {};
  if (address.startsWith('/api/whiteboards/works')) return Response.json({ works: Object.fromEntries((body.joins as string[]).map(join => [join, { state: 'found', title: 'T', status: 'To do', done: false, who: [] }])), may: { task: may, card: false } });
  if (address.startsWith('/api/board/cards')) return Response.json({ agents: [{ id: lead, name: 'Lead' }, { id: ads, name: 'إعلانات' }] });
  if (address.startsWith('/api/board/boards')) return Response.json({ boards: [{ slug: 'default', name: 'Main board', total: 0 }] });
  if (address.startsWith('/api/board?')) return Response.json({ cards: [], lines: [{ slug: 'clothes', name: 'Clothes' }] });
  if (/\/tasks\?board=default$/.test(address)) {
   asked.push(body); const count = tries.get(body.node) ?? 0; tries.set(body.node, count + 1); const does = await how(body.node, count); if (does instanceof Response) return does;
   if (!state.things.get(body.node)?.data.join) { seq += 1; state = play(state, [{ op: 'patch', id: body.node, set: { data: { join: `task:default:t_${body.node.slice(-2)}` } } }]); }
   if (does === 'lose') throw new TypeError('lost'); return Response.json({ made: true, changes: answer() });
  }
  if (init?.method === 'PATCH') { patched.push(body.acts); state = play(state, body.acts); seq += 1; }
  return Response.json(answer());
 }));
 await render(<div className="gw" style={{ height: 900 }}><Canvas company="c" slug="acme" person="p" first={first} back="/c/acme/work/whiteboards" /></div>);
 await expect.poll(() => document.querySelector('.wb-flow[data-ready]')).not.toBeNull();
}
const element = (n: number) => document.querySelector<HTMLElement>(`.react-flow__node[data-id="${id(n)}"]`)!; const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const press = async (n = 1) => { await userEvent.click(element(n)); await userEvent.click(button('Turn into Tasks')); await expect.poll(dialog, { timeout: 15000 }).not.toBeNull(); await expect.poll(() => document.querySelectorAll('.wb-tasks option').length).toBeGreaterThan(4); };
const dialog = () => document.querySelector<HTMLDialogElement>('dialog.wb-tasks[open]'); const count = () => document.querySelector('.wb-tasks__count')?.textContent;
const rows = () => [...document.querySelectorAll<HTMLElement>('.wb-tasks__list > li')].map(row => `${row.dataset.ticked ? '*' : ''}${row.querySelector<HTMLInputElement>('input[type="text"]')?.value ?? row.querySelector('.wb-tasks__name')?.textContent}: ${row.querySelector('small')?.textContent}`);
const make = (name: string) => userEvent.click(button(name));

test('the list says what would be made, by whom and after what; nothing is sent before the press, or when it is closed', async () => {
 await open(); await press(); expect(count()).toBe('3 Tasks will be made, none can start at once');
 expect(rows()).toEqual(['Launch: Heading, in the description of the Tasks under it', 'Words: Heading, in the description of the Tasks under it', '*Draft: No Agent, so it will not start', '*Check: Waits for Draft · No Agent, so it will not start', '*Film: Waits for Check · No Agent, so it will not start']);
 await userEvent.selectOptions(page.getByLabelText('Agent for all of them'), 'Lead'); expect(count()).toBe('3 Tasks will be made, 1 can start at once');
 await userEvent.selectOptions(page.getByLabelText('Agent for Film'), 'إعلانات'); expect(rows()[4]).toBe('*Film: Waits for Check'); expect(document.querySelector<HTMLSelectElement>('.wb-tasks__all select')!.selectedOptions[0].textContent).toBe('Different Agents');
 await userEvent.click(page.getByRole('switch', { name: 'Side by side' })); expect(count()).toBe('3 Tasks will be made, 3 can start at once');
 await userEvent.click(page.getByRole('switch', { name: 'Side by side' })); await userEvent.click(page.getByLabelText('Make a Task of Check')); expect(rows().slice(3)).toEqual(['Check: ', '*Film: Waits for Draft']);
 await userEvent.click(page.getByLabelText('Make a Task of Words')); expect(rows()[1]).toBe('*Words: Waits for Draft'); expect(rows()[4]).toBe('*Film: Waits for Words');
 await expect.element(page.getByText('Kanban board: Main board')).toBeVisible();
 await userEvent.click(button('Cancel')); await expect.poll(dialog).toBeNull(); expect([asked, patched]).toEqual([[], []]); expect(document.activeElement).toBe(document.querySelector('[role="tree"]'));
});

test('one press makes them in order, each with its words, and the window closes when all are made', async () => {
 await open(); await press(); await userEvent.selectOptions(page.getByLabelText('Agent for all of them'), 'Lead'); await userEvent.selectOptions(page.getByLabelText('Business line'), 'Clothes');
 await userEvent.fill(page.getByLabelText('Title of the Task from Draft'), 'First draft'); await make('Make 3 Tasks'); await expect.poll(dialog).toBeNull();
 expect(asked.map(({ node, after, title, assignee, line }) => [node, after, title, assignee, line])).toEqual([[id(3), [], 'First draft', `agent:${lead}`, 'clothes'], [id(4), [id(3)], 'Check', `agent:${lead}`, 'clothes'], [id(5), [id(4)], 'Film', `agent:${lead}`, 'clothes']]);
 expect(asked[0].description).toBe(`Under: Plan › Launch › Words\n\nFrom the node: Draft\n\nIn two languages\n\nFrom a whiteboard: ${location.origin}/c/acme/work/whiteboards/b`);
 await expect.poll(() => document.querySelectorAll('.react-flow__node .wb-work').length).toBe(3); expect(patched).toEqual([]);
});

test('an answer that does not come is asked for again; when none comes it stops, says so, and goes on from there', async () => {
 let online = false; how = (node, tries) => node === id(4) && !online ? 'lose' : node === id(3) && tries === 0 ? 'lose' : 'make';
 await open(); await press(); await make('Make 3 Tasks'); await expect.element(page.getByText(/^1 of 3 Tasks were made\. The last answer did not come/), { timeout: 12000 }).toBeVisible();
 expect(asked.filter(one => one.node === id(3))).toHaveLength(2); expect(asked.some(one => one.node === id(5))).toBe(false); expect(rows()[2]).toBe('Draft: Made · Task: To do'); expect(rows()[3]).toMatch(/^\*Check: Waits for Draft/);
 online = true; const before = asked.length; await make('Go on with 2 Tasks'); await expect.poll(dialog, { timeout: 5000 }).toBeNull(); expect(asked.slice(before).map(one => [one.node, one.after])).toEqual([[id(4), [id(3)]], [id(5), [id(4)]]]);
});

test('a node somebody else made in between is not said to be made here', async () => {
 how = node => node === id(4) ? Response.json({ joined: true, changes: { board: { id: 'b', company: 'c', root, seq: 1, edits: true }, items: [] } }) : node === id(5) ? Response.json({ error: 'cardInvalid' }, { status: 400 }) : 'make';
 await open(); await press(); await make('Make 3 Tasks'); await expect.element(page.getByText(/^1 of 2 Tasks were made\./)).toBeVisible(); expect(rows()[2]).toMatch(/^Draft: Made/); expect(rows()[3]).not.toContain('Made');
});
test('an Engine that does not answer is said, and is not called a lost answer', async () => {
 how = () => Response.json({ error: 'boardUnreachable' }, { status: 503 }); await open(); await press(); await make('Make 3 Tasks'); await expect.element(page.getByText(/^0 of 3 Tasks were made\. The Engine did not answer/), { timeout: 12000 }).toBeVisible(); expect(asked).toHaveLength(3);
});

test('Escape while it makes stops after the one it is at, and a Task refused leaves those after it unmade', async () => {
 let answer = () => {}; how = node => node === id(3) ? new Promise(done => { answer = () => done('make'); }) : 'make';
 await open(); await press(); (document.querySelector('.wb-tasks .btn--primary') as HTMLElement).focus(); await userEvent.keyboard('{Enter}'); await expect.poll(() => asked.length).toBe(1); await expect.element(button('Making 1 of 3…')).toBeVisible(); await userEvent.keyboard('{Enter}{Escape}'); await expect.element(button('Stopping…')).toBeVisible(); expect(dialog()).not.toBeNull(); answer();
 await expect.element(page.getByText('1 of 3 Tasks were made. Stopped. The others were not made.')).toBeVisible(); expect(asked).toHaveLength(1);
 how = () => Response.json({ error: 'cardAssigneeInvalid' }, { status: 400 }); await make('Go on with 2 Tasks'); await expect.element(page.getByText('0 of 2 Tasks were made. Those that were not made say why.')).toBeVisible();
 expect(rows().slice(3)).toEqual(['*Check: Not made: this Agent is not there any more', '*Film: Not made, because Check is not made']); expect(asked).toHaveLength(2);
});

test('arrows in a circle are named and hold the press until one is gone', async () => {
 await open([...branch, put(8, 'arrow', { from: id(3), to: id(5) }), put(9, 'arrow', { from: id(5), to: id(3) })]); await press();
 await expect.element(page.getByText('These arrows go round in a circle: Draft to Film, Film to Draft. Take one of them away on the whiteboard to go on.')).toBeVisible(); await expect.element(button('Make 3 Tasks')).toBeDisabled();
});

test('a node that has its Task is shown so and not made again, and those after it wait for it', async () => {
 await open(branch.map(one => one.id === id(3) ? { ...one, data: { ...one.data, join: 'task:default:t_1' } } : one)); await press();
 await expect.poll(() => rows()[2]).toBe('Draft: Task: To do'); expect(rows()[3]).toBe('*Check: Waits for Draft · No Agent, so it will not start'); await expect.element(page.getByLabelText('Make a Task of Draft')).not.toBeInTheDocument();
 await make('Make 2 Tasks'); await expect.poll(dialog).toBeNull(); expect(asked.map(one => [one.node, one.after])).toEqual([[id(4), [id(3)]], [id(5), [id(4)]]]);
});

test('fifty at most: the window says the branch is larger, holds a press of more, and offers the next ones after', async () => {
 const many = Array.from({ length: 52 }, (_, index) => put(index + 10, 'topic', { title: `N${index}` }, id(6))); await open([...branch, ...many]); await press(6);
 await expect.element(page.getByText(/^This branch would make 52 Tasks, and one press makes at most 50\./)).toBeVisible(); await userEvent.click(page.getByLabelText('Make a Task of N50')); await expect.element(page.getByText('At most 50 Tasks can be made in one press. Leave out 1 to go on.')).toBeVisible(); await expect.element(button('Make 51 Tasks')).toBeDisabled();
 await userEvent.click(page.getByLabelText('Make a Task of N50')); await make('Make 50 Tasks'); await expect.element(button('Make 2 Tasks'), { timeout: 10000 }).toBeEnabled(); await make('Make 2 Tasks'); await expect.poll(dialog).toBeNull(); expect(new Set(asked.map(one => one.node)).size).toBe(52);
}, 30000);

test('the whole of it by the keyboard: open, order, title, Agent and press', async () => {
 await open(); await userEvent.click(element(2)); (document.querySelector('.wb-btn[data-act="branchTasks"]') as HTMLElement).focus(); await userEvent.keyboard('{Enter}'); await expect.poll(dialog, { timeout: 15000 }).not.toBeNull();
 expect(document.activeElement).toBe(document.querySelector('.wb-tasks__all select')); const till = async (name: string) => { for (let at = 0; at < 30; at += 1) { if (document.activeElement?.getAttribute('aria-label') === name || document.activeElement?.textContent === name) return; await userEvent.keyboard('{Tab}'); } throw new Error(`${name} is not reached`); };
 await till('Move Check up'); await userEvent.keyboard('{Enter}'); expect(rows().map(row => row.split(':')[0])).toEqual(['Words', '*Check', '*Draft']); expect(document.activeElement?.getAttribute('aria-label')).toBe('Move Check down'); await expect.element(page.getByText('Check is now 1 of 2')).toBeInTheDocument();
 await till('Agent for Check'); await userEvent.keyboard('{ArrowDown}'); await till('Title of the Task from Draft'); await userEvent.keyboard('{Control>}a{/Control}Again'); await till('Make 2 Tasks'); await userEvent.keyboard('{Enter}'); await expect.poll(dialog).toBeNull(); expect(asked.map(one => [one.title, one.assignee])).toEqual([['Check', `agent:${lead}`], ['Again', '']]);
});

for (const width of [1440, 900, 390]) test(`long Arabic and English titles stay in the window at ${width}, and what is pressed is large enough`, async () => {
 await page.viewport(width, 844); await open(branch.map(one => one.id === id(3) ? { ...one, data: { title: arabic } } : one.id === id(4) ? { ...one, data: { title: long } } : one.id === id(2) ? { ...one, data: { title: `${arabic} ${long}` } } : one));
 if (width === 390) { element(1).dispatchEvent(new MouseEvent('click', { bubbles: true })); await userEvent.click(button('Turn into Tasks')); } else await press(); await expect.poll(dialog, { timeout: 15000 }).not.toBeNull();
 const box = dialog()!; const body = box.querySelector('.modal__body')!; expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth); expect(box.getBoundingClientRect().right).toBeLessThanOrEqual(width);
 for (const one of box.querySelectorAll('.wb-tasks__list :is(input, select, button, span, small)')) { const at = one.getBoundingClientRect(); expect(at.right, one.className).toBeLessThanOrEqual(body.getBoundingClientRect().right); }
 if (width === 390) for (const one of box.querySelectorAll<HTMLElement>('select, input[type="text"], .circle-btn[data-way], .modal__foot .btn')) expect(one.getBoundingClientRect().height).toBeGreaterThan(43.9);
 if (width === 390) { const { width: across, height } = box.querySelector('label.wb-tasks__tick')!.getBoundingClientRect(); expect(Math.min(across, height)).toBeGreaterThan(43.9); const near = box.querySelector('.switch')!.getBoundingClientRect(); expect(document.elementFromPoint(near.left + 10, near.top - 9)?.className).toBe('switch'); }
 for (const row of box.querySelectorAll('.wb-tasks__list > li[data-ticked]')) { const [title, agent] = ['input[type="text"]', '.wb-tasks__agent'].map(one => row.querySelector(one)!.getBoundingClientRect()); expect(title.right <= agent.left || title.bottom <= agent.top).toBe(true); }
 expect(box.querySelector<HTMLInputElement>('input[type="text"]')!.dir).toBe('auto');
});

test('the act is there for a branch and for several nodes, and not for an end, a reader or who may make no Task', async () => {
 const there = () => document.querySelector('.wb-btn[data-act="branchTasks"]') !== null;
 await open(); await userEvent.click(element(1)); await expect.poll(there).toBe(true); await userEvent.click(element(5)); await expect.poll(there).toBe(false);
 element(3).dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true })); await expect.poll(there).toBe(true); await userEvent.click(button('Turn into Tasks')); await expect.poll(rows).toHaveLength(2);
});
test('who may make no Task has no such act', async () => { await open(branch, { may: false }); await userEvent.click(element(1)); await expect.poll(() => document.querySelector('.wb-btn[data-act="work"]')).not.toBeNull(); expect(document.querySelector('.wb-btn[data-act="branchTasks"]')).toBeNull(); });
test('a reader has no such act', async () => { await open(branch, { edits: false }); await userEvent.click(element(1)); expect(document.querySelector('.wb-btn[data-act="branchTasks"]')).toBeNull(); });
test('a node unjoined keeps which Task it was, so a Task made of it again is a new one', async () => {
 await open(branch.map(one => one.id === id(3) ? { ...one, data: { ...one.data, join: 'task:default:t_1' } } : one)); await userEvent.click(element(3)); await userEvent.click(button('Task or Plan card')); await userEvent.click(button('Unjoin'));
 await expect.poll(() => patched.flat()).toEqual([{ op: 'patch', id: id(3), set: { data: { join: null, past: 'task:default:t_1' } } }]);
});

test('in a branch that holds Work the Work alone is ticked and the rest stays here, and a Task says why it is there', async () => {
 const levels = [put(0, 'topic', { title: 'Plan' }), put(1, 'topic', { title: 'المدارس', level: 'strategy', note: 'المدارس بتشتري **لسنة كاملة**.\n\n## ليه\nالميزانية' }, root), put(2, 'topic', { title: 'Private first', level: 'decision' }, id(1)), put(3, 'topic', { title: 'List fifty', level: 'work', note: 'Names' }, id(2)), put(4, 'topic', { title: 'A film', level: 'work' }, id(2)), put(5, 'topic', { title: 'Script' }, id(4)), put(6, 'topic', { title: 'Alone', level: 'work', join: 'task:default:t_9' }, id(1))];
 await open(levels); await press(); expect(count()).toBe('2 Tasks will be made, none can start at once'); await expect.poll(rows).toEqual(['المدارس: Stays here', 'Private first: Stays here', '*List fifty: No Agent, so it will not start', '*A film: Waits for List fifty · No Agent, so it will not start', 'Script: Stays here', 'Alone: Task: To do']);
 // A person may still tick one that stays, and leave out one that does not.
 await userEvent.click(page.getByLabelText('Make a Task of Script')); await userEvent.click(page.getByLabelText('Make a Task of A film')); expect(rows().slice(2, 5)).toEqual(['*List fifty: No Agent, so it will not start', 'A film: ', '*Script: Waits for List fifty · No Agent, so it will not start']); await make('Make 2 Tasks');
 await expect.poll(() => asked.length).toBe(2); expect(asked[0].description).toMatch(/^Under: Plan\n\nStrategy: المدارس\nالمدارس بتشتري لسنة كاملة\.\n\nDecision: Private first\n\nNames\n\nFrom a whiteboard: /); expect(asked[1].description).toMatch(/^Under: Plan › A film\n\nStrategy: /);
});
