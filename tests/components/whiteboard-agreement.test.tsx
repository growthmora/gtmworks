import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import '@/app/tokens.css';
import '@/app/shell.css';
import Canvas from '@/app/c/[slug]/work/whiteboards/canvas/canvas';
import { ToastHost } from '@/app/toast';
import { opened, play, type Act, type Answer, type Thing } from '@/lib/whiteboards/doc.mjs';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push() {}, prefetch() {}, refresh() {} }), usePathname: () => '/c/acme/work/whiteboards/b', useSearchParams: () => new URLSearchParams() }));

// #5241: whether a node is agreed to, on the map, in the panel and to a screen reader, and what a person answers, with a server of the
// test's own. What a state is worked out from is tests/whiteboard-agreement.test.mjs's, what the database keeps
// supabase/tests/whiteboard_marks.sql's, and the real server at three widths tests/whiteboards-agreement.spec.ts's.
const id = (n: number) => `00000000-0000-4000-8000-0000000004${String(n).padStart(2, '0')}`; const root = id(0); const omar = 'p'; const mona = 'q';
type Kept = { id: number, how: 'agreed' | 'kept' | 'stopped', by: string, at: string, owner?: string, look?: string, why?: string, title?: string, note?: string, level?: string };
const day = (from: number) => { const at = new Date(Date.now() + from * 86400000); return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`; };
const agreed = (n: number, more: Partial<Kept> = {}): Kept => ({ id: n, how: 'agreed', by: omar, at: '2026-12-20T10:00:00Z', owner: omar, look: day(90), ...more });
const put = (n: number, title: string, parent: number | null, data: Record<string, unknown> = {}, marks?: Kept[]): Thing => ({ id: id(n), seq: 1, kind: 'topic', parent: parent === null ? null : id(parent), rank: n, x: null, y: null, data: { title, ...data }, ...marks ? { marks: marks as Thing['marks'] } : {} });
const items = () => [put(0, 'Plan', null), put(1, 'Forty schools', 0, { level: 'goal', note: 'They **stay**.\n\n- [ ] Call' }), put(2, 'No discounts', 1, { level: 'decision', note: 'Never.' }, [agreed(1, { look: day(0) })]), put(3, 'An old decision', 1, { level: 'decision' }, [agreed(2, { look: day(-3) })]),
 put(4, 'Private ones first', 0, { level: 'strategy' }, [agreed(3, { look: day(1), owner: mona })]), put(5, 'Call them', 4, { level: 'work' }), put(6, 'Visit them', 4, { level: 'work', join: 'task:default:t1' }), put(7, 'A thought', 0)];
class Socket extends EventTarget { static OPEN = 1; readyState = 1; close() {} send() {} }
beforeEach(async () => { sessionStorage.clear(); localStorage.clear(); vi.stubGlobal('WebSocket', Socket); await page.viewport(1400, 900); });
afterEach(() => { vi.unstubAllGlobals(); });
let asked: Record<string, unknown>[]; let elsewhere: (n: number, data: Record<string, unknown>, marked?: 'marked' | { owner: string }) => void;  let things: () => Map<string, Thing>;

const visited: Record<string, unknown> = { state: 'found', title: 'Visit', status: 'Done', done: true, who: [] };
async function open({ edits = true, work = visited } = {}) {
 const people: Record<string, { name: string, here: boolean }> = { [omar]: { name: 'Omar', here: true }, [mona]: { name: 'Žofie', here: false } }; const board = { id: 'b', company: 'c', title: null, shared: true, grows: 'right', root, seq: 1, archived: false, mine: true, maker: 'Omar', edits, restores: false, people } as Answer['board'];
 let state = opened({ board, items: items() }); const first = { board, items: items() }; let seq = 1; let next = 10; asked = []; things = () => state.things;
 const whole = () => ({ board: { ...board, seq }, items: [...state.things.values()].map(one => ({ ...one, seq })) }); const set = (n: string, marks: unknown[]) => { state.things.set(n, { ...state.things.get(n)!, marks: marks as Thing['marks'] }); seq += 1; };
 elsewhere = (n, data, marked) => { const marks = state.things.get(id(n))!.marks ?? []; if (marked) { set(id(n), marked === 'marked' ? [{ ...marks[0], id: next += 1, by: mona }, ...marks] : [{ ...marks[0], ...marked }, ...marks.slice(1)]); return; } state = play(state, [{ op: 'patch', id: id(n), set: { data } }]); seq += 1; };
 vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const body = init?.body ? JSON.parse(String(init.body)) as Record<string, any> : {}; // eslint-disable-line @typescript-eslint/no-explicit-any
  if (init?.method === 'PATCH') { state = play(state, body.acts as Act[]); seq += 1; return Response.json(whole()); }
  if (String(input).includes('/marks') && init?.method !== 'POST') return Response.json({ people: [{ id: 'r', name: 'Nour' }, { id: omar, name: 'Omar' }] });
  if (!String(input).includes('/marks')) return String(input).includes('/works') ? Response.json({ works: { 'task:default:t1': work } }) : Response.json(whole());
  asked.push(body); const thing = state.things.get(body.node)!; const marks = thing.marks ?? []; const { title = '', note = '', level = '' } = thing.data;
  if (body.do === 'back' && marks[0]?.id !== body.mark) return Response.json({ error: 'whiteboardNodeChanged' }, { status: 409 }); if (body.do === 'back') set(body.node, marks.slice(1)); else if (body.do === 'own') { if (body.owner === 'r') people.r = { name: 'Nour', here: true }; set(body.node, [{ ...marks[0], ...body.owner ? { owner: body.owner } : {}, ...body.look ? { look: body.look } : {} }, ...marks.slice(1)]); } else {
   if (title !== body.saw.title || note !== body.saw.note || (marks[0]?.id ?? null) !== body.saw.mark) return Response.json({ error: 'whiteboardNodeChanged' }, { status: 409 });
   set(body.node, [{ id: next += 1, how: { agree: 'agreed', keep: 'kept', stop: 'stopped' }[body.do as string], by: omar, at: new Date().toISOString(), title, note, level, ...body.do === 'stop' ? { why: body.why || undefined, owner: marks[0]?.owner } : { owner: omar, look: day(90) } }, ...marks]);
  }
  return Response.json({ changes: whole() });
 }));
 await render(<div className="gw" style={{ height: 880, width: 1400 }}><Canvas company="c" slug="acme" person="p" first={first} back="/c/acme/work/whiteboards" /><ToastHost /></div>);
 await expect.poll(() => document.querySelector('.wb-flow[data-ready]')).not.toBeNull();
}
const card = (n: number) => document.querySelector<HTMLElement>(`.react-flow__node[data-id="${id(n)}"] .wb-node`)!; const state = (n: number) => card(n).querySelector('.wb-node__state')?.textContent ?? null;
const read = (n: number) => document.querySelector(`#wb-item-${id(n)}`)?.getAttribute('aria-label'); const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
// `scroll: 'none'` as in ./whiteboard-came-back.test.tsx, whose words say why.
const now = () => document.querySelector('.wb-agree__now')?.textContent; const show = async (n: number) => { await userEvent.click(card(n).querySelector('.wb-node__title')!, { scroll: 'none' }); await userEvent.keyboard('{Shift>}{Enter}{/Shift}'); await expect.poll(() => document.querySelector('.wb-side__title')?.textContent).toBe(things().get(id(n))!.data.title); };
const toasted = () => document.querySelector('.toast-host')?.textContent;

test('each Goal, Strategy and Decision says its state in words on the map and to a screen reader; Work and a node with no level say none', async () => {
 await open(); expect([1, 2, 3, 4, 5, 7].map(state)).toEqual(['Proposed', 'Needs a look', 'Needs a look', 'Agreed', null, null]);
 expect([read(1), read(4), read(5)]).toEqual([expect.stringMatching(/^Goal: Forty schools\. Proposed/), expect.stringMatching(/^Strategy: Private ones first\. Agreed/), 'Work: Call them']);
});

test('one press agrees to the words on the page; changed, they are proposed again with the agreed ones a press away; back, they are agreed under the same name', async () => {
 await open(); await show(1); expect(now()).toBe('ProposedNobody has agreed to it yet.'); await button('Agree').click(); await expect.poll(() => state(1)).toBe('Agreed');
 expect(asked).toEqual([expect.objectContaining({ do: 'agree', node: id(1), saw: { title: 'Forty schools', note: 'They **stay**.\n\n- [ ] Call', level: 'goal', mark: null }, today: day(0) })]); expect(JSON.stringify(asked)).not.toContain('person');
 expect(now()).toMatch(/^Agreed Agreed by Omar, /); await expect.poll(toasted).toMatch(/^Agreed.*Undo/);
 await page.getByRole('checkbox').first().click(); expect(state(1)).toBe('Agreed');
 await button('Edit details').click(); await userEvent.fill(page.getByRole('textbox', { name: 'Details' }), 'They leave.'); await button('Done').click(); await expect.poll(() => state(1)).toBe('Proposed'); expect(now()).toMatch(/^ProposedChanged since it was agreed\. Agreed by Omar/);
 await button('Read what was agreed').click(); const words = document.querySelector('.wb-agree__words')!; expect(words.textContent).toContain('Forty schools'); expect([...words.querySelectorAll('b')].map(one => one.textContent)).toContain('stay');
 document.querySelector<HTMLElement>('[role="tree"]')!.focus(); await userEvent.keyboard('{Control>}z{/Control}'); await expect.poll(() => state(1)).toBe('Agreed');
});

test('Undo on the toast takes back each of the three, and says so when somebody answered after it', async () => {
 const undo = () => page.getByRole('status').getByRole('button', { name: 'Undo' }).last(); await open(); await show(2);
 await button('Keep it').click(); await expect.poll(() => state(2)).toBe('Agreed'); await undo().click(); await expect.poll(() => state(2)).toBe('Needs a look'); expect(now()).toContain('Agreed by Omar');
 await button('Stop it').click(); await button('Stop it').click(); await expect.poll(() => state(2)).toBe('Stopped'); await undo().click(); await expect.poll(() => state(2)).toBe('Needs a look');
 await button('Keep it').click(); await expect.poll(() => state(2)).toBe('Agreed'); elsewhere(2, {}, 'marked'); await undo().click(); await expect.poll(toasted).toContain('Somebody answered after you'); expect(things().get(id(2))!.marks).toHaveLength(3);
});

test('nobody agrees while the details are being written: they are saved or let go first', async () => {
 await open(); await show(2); await button('Change it').click(); await expect.element(button('Keep it')).not.toBeInTheDocument(); await expect.element(page.getByText('The details are being written. Save or cancel them, then answer.')).toBeVisible();
 await button('Cancel').click(); await expect.element(button('Keep it')).toBeVisible();
});

test('Undo on the toast takes that one back', async () => {
 await open(); await show(1); await button('Agree').click(); await expect.poll(() => state(1)).toBe('Agreed'); await page.getByRole('status').getByRole('button', { name: 'Undo' }).click(); await expect.poll(() => state(1)).toBe('Proposed');
 expect(asked.at(-1)).toMatchObject({ do: 'back', node: id(1), mark: 11 });
});

test('words another person changed meanwhile are not agreed to: nothing is kept, and the new ones are shown', async () => {
 await open(); await show(1); elsewhere(1, { title: 'Fifty schools' }); await button('Agree').click(); await expect.poll(() => document.querySelector('.wb-side__title')?.textContent).toBe('Fifty schools');
 expect(state(1)).toBe('Proposed'); expect(toasted()).toContain('It changed since you read it'); expect(now()).toBe('ProposedNobody has agreed to it yet.');
});

test('the words of three agreements in a row can all be read in Earlier, with their Markdown drawn', async () => {
 await open(); await show(1);
 for (const note of ['They **stay**.', '## Why\nThey *decide* fast.', '- [ ] Ask **Nour**']) {
  await button('Edit details').click(); await page.getByRole('textbox', { name: 'Details' }).fill(note); await button('Done').click();
  await expect.poll(() => state(1)).toBe('Proposed'); await button('Agree').click(); await expect.poll(() => state(1)).toBe('Agreed');
 }
 await button('Earlier (3)').click(); const all = [...document.querySelectorAll('.wb-agree__all li .wb-agree__words')]; expect(all.map(one => ['stay', 'decide', 'Nour'].filter(word => one.textContent!.includes(word)))).toEqual([['Nour'], ['decide'], ['stay']]);
 expect([...all[2].querySelectorAll('strong, b')].map(one => one.textContent)).toContain('stay'); expect(all[1].querySelector('em, i')?.textContent).toBe('decide'); expect(all[0].querySelector('[role=checkbox], input[type=checkbox]')).not.toBeNull(); expect(all.map(one => one.textContent).join('')).not.toMatch(/\*|## |\[ \]/);
});

test('what needs a look is counted over the map and gone to one after another, and is kept, changed or stopped there', async () => {
 await open(); const due = button(/^Needs a look: /); await expect.element(due).toHaveAccessibleName('Needs a look: 2'); const at = () => document.querySelector('.wb-side__title')?.textContent;
 await due.click(); await expect.poll(at).toBe('No discounts'); await due.click(); await expect.poll(at).toBe('An old decision'); await due.click(); await expect.poll(at).toBe('No discounts');
 expect(now()).toMatch(/The day to look at it again was /); await button('Change it').click(); await expect.poll(() => document.activeElement?.tagName).toBe('TEXTAREA'); await button('Cancel').click();
 await button('Keep it').click(); await expect.poll(() => state(2)).toBe('Agreed'); expect(now()).toMatch(/^Agreed Kept by Omar/); await expect.element(due).toHaveAccessibleName('Needs a look: 1');
 await due.click(); await button('Stop it').click(); await userEvent.keyboard('We stopped selling that way{Enter}'); await expect.poll(() => state(3)).toBe('Stopped'); expect(now()).toContain('We stopped selling that way'); await expect.element(due).not.toBeInTheDocument();
 await button('Agree').click(); await expect.poll(() => state(3)).toBe('Agreed'); await button('Earlier (3)').click(); expect([...document.querySelectorAll('.wb-agree__all li > p:first-child')].map(one => one.textContent!.split(' by ')[0])).toEqual(['Agreed', 'Stopped', 'Agreed']);
});

test('Not this asks for one line that may be empty, and says how much work under it is still open', async () => {
 await open(); await show(1); await button('Not this').click(); await button('Stop it').click(); await expect.poll(() => state(1)).toBe('Stopped'); expect(asked.at(-1)).toMatchObject({ do: 'stop', why: '' }); expect(card(1).dataset.state).toBe('stopped');
 await show(4); await button('Stop it').click(); await button('Stop it').click(); await expect.poll(() => state(4)).toBe('Stopped'); expect(document.querySelector('.wb-agree__work')?.textContent).toBe('1 piece of work under it is still open.');
});

test('work that could not be read is not counted as open', async () => {
 await open({ work: { state: 'unread' } }); await show(4); await button('Stop it').click(); await button('Stop it').click(); await expect.poll(() => state(4)).toBe('Stopped'); await expect.poll(() => document.querySelector('.wb-agree__work')?.textContent).toBe('2 pieces of work are under it. How many are still open could not be read.');
});

test('the owner and the day are changed together, and one who left the Company owns nothing', async () => {
 await open(); await show(4); const owned = () => document.querySelector('.wb-agree__owned dl')?.textContent; expect(owned()).toMatch(/^Looked after byNobody/); await button('Change person or day').click();
 await userEvent.selectOptions(page.getByRole('combobox', { name: 'Looked after by' }), 'Nour'); await userEvent.fill(page.getByLabelText('Look again on'), day(0)); await page.getByRole('region', { name: 'Agreement' }).getByRole('button', { name: 'Done' }).click();
 await expect.poll(owned).toMatch(/^Looked after byNour/); expect(asked).toEqual([expect.objectContaining({ do: 'own', mark: 3, owner: 'r', look: day(0) })]); expect(state(4)).toBe('Needs a look');
 // What another changed while the form was open is not changed back.
 await expect.element(button('Change person or day')).toHaveFocus(); await button('Change person or day').click(); elsewhere(4, {}, { owner: omar }); await userEvent.fill(page.getByLabelText('Look again on'), day(5)); await page.getByRole('region', { name: 'Agreement' }).getByRole('button', { name: 'Done' }).click(); await expect.poll(owned).toMatch(/^Looked after byOmar/); expect(asked.at(-1)).not.toHaveProperty('owner');
 await expect.element(button('Change person or day')).toHaveFocus();
});

test('who may only read sees the state, the owner, the day and Earlier, and nothing to press but what opens words', async () => {
 await open({ edits: false }); await show(4); expect(now()).toMatch(/^Agreed Agreed by Omar/); expect(document.querySelector('.wb-agree__owned')?.textContent).toContain('Look again on');
 expect([...document.querySelectorAll('.wb-agree button')].map(one => one.textContent)).toEqual(['Earlier (1)']);
});
