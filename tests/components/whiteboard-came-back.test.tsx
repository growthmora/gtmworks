import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import '@/app/tokens.css';
import '@/app/shell.css';
import Canvas from '@/app/c/[slug]/work/whiteboards/canvas/canvas';
import { ToastHost } from '@/app/toast';
import { opened, type Answer, type Thing } from '@/lib/whiteboards/doc.mjs';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push() {}, prefetch() {}, refresh() {} }), usePathname: () => '/c/acme/work/whiteboards/b', useSearchParams: () => new URLSearchParams() }));

// #5243: what came back, on the work's own node and on the Decision over it, and the look that Decision then needs, with the answers of the
// test's own. Which Decision and whether it needs a look are tests/whiteboard-came-back.test.mjs's, what the server says of the work
// tests/whiteboard-works.test.mjs's, and both for real at three widths tests/whiteboards-came-back.spec.ts's.
const id = (n: number) => `00000000-0000-4000-8000-0000000006${String(n).padStart(2, '0')}`; const root = id(0); const omar = 'p';
const day = (from: number) => new Date(Date.now() + from * 86400000).toISOString().slice(0, 10); const at = (time: string) => Date.parse(`2026-12-20T${time}Z`);
const agreed = (n: number) => ({ id: n, how: 'agreed', by: omar, at: '2026-12-20T10:00:00Z', owner: omar, look: day(90) }); const card = '30000000-0000-4000-8000-000000000001';
const put = (n: number, title: string, parent: number | null, data: Record<string, unknown> = {}, marks?: unknown[]): Thing => ({ id: id(n), seq: 1, kind: 'topic', parent: parent === null ? null : id(parent), rank: n, x: null, y: null, data: { title, ...data }, ...marks ? { marks: marks as Thing['marks'] } : {} });
const items = () => [put(0, 'Plan', null), put(1, 'Private schools first', 0, { level: 'decision' }, [agreed(1)]), put(2, 'Call ten', 1, { level: 'work', join: 'task:default:t1' }), put(3, 'Phone them', 1, { level: 'work', join: 'task:default:t2' }), put(4, 'Flyers', 1, { level: 'work', join: `card:${card}` })];
class Socket extends EventTarget { static OPEN = 1; readyState = 1; close() {} send() {} }
type Works = Record<string, Record<string, unknown>>; let works: Works | null; let asked: Record<string, any>[]; let fetched: string[]; // eslint-disable-line @typescript-eslint/no-explicit-any
beforeEach(async () => { sessionStorage.clear(); localStorage.clear(); vi.stubGlobal('WebSocket', Socket); asked = []; fetched = []; await page.viewport(1400, 900); }); afterEach(() => { vi.unstubAllGlobals(); });
const task = (more: Record<string, unknown> = {}) => ({ state: 'found', title: 'Call ten schools', status: 'Running', done: false, who: [{ id: 'a', name: 'Mona', agent: true }], ...more });
const done = (time: string, words: string, more: Record<string, unknown> = {}) => task({ status: 'Done', done: true, at: at(time), came: { words, ...words ? { print: `p${time}` } : {}, ...more } });
const going = (): Works => ({ 'task:default:t1': task(), 'task:default:t2': task({ title: 'Phone the schools', status: 'Ready' }), [`card:${card}`]: { state: 'found', title: 'Print flyers', status: 'Doing', done: false, who: [] } });
async function open(first: Works | null = going()) {
 works = first; const board = { id: 'b', company: 'c', title: null, shared: true, grows: 'right', root, seq: 1, archived: false, mine: true, maker: 'Omar', edits: true, restores: false, people: { [omar]: { name: 'Omar', here: true } } } as Answer['board']; let state = opened({ board, items: items() }); let seq = 1;
 vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const body = init?.body ? JSON.parse(String(init.body)) as Record<string, any> : {}; fetched.push(String(input)); // eslint-disable-line @typescript-eslint/no-explicit-any
  if (String(input).includes('/works')) { asked.push(body); return works ? Response.json({ works: Object.fromEntries(Object.entries(works).map(([join, work]) => { const came = work.came as { print?: string } | undefined; return [join, came?.print && body.held?.[join] === came.print ? { ...work, came: { same: true, print: came.print } } : work]; })) }) : Response.json({}, { status: 503 }); }
  if (String(input).includes('/marks')) { const thing = state.things.get(body.node)!; seq += 1; state = { ...state, things: new Map(state.things).set(body.node, { ...thing, marks: [{ ...agreed(seq + 10), how: 'kept', at: '2026-12-20T13:00:00Z', title: String(thing.data.title), note: '', level: 'decision' }, ...thing.marks!] as Thing['marks'] }) }; return Response.json({ changes: { board: { ...board, seq }, items: [...state.things.values()].map(one => ({ ...one, seq })) } }); }
  return Response.json({ board: { ...board, seq }, items: [...state.things.values()].map(one => ({ ...one, seq })) });
 }));
 await render(<div className="gw" style={{ height: 880, width: 1400 }}><Canvas company="c" slug="acme" person="p" first={{ board, items: items() }} back="/c/acme/work/whiteboards" /><ToastHost /></div>);
 await expect.poll(() => document.querySelector('.wb-flow[data-ready]')).not.toBeNull(); await expect.poll(() => document.querySelector('.wb-work[data-state="reading"]')).toBeNull();
}
/** The next round of the read that is there: what a page back in sight asks for at once. */
const round = async (next: Works | null) => { works = next; const before = asked.length; document.dispatchEvent(new Event('visibilitychange')); await expect.poll(() => asked.length).toBeGreaterThan(before); };
const node = (n: number) => document.querySelector<HTMLElement>(`.react-flow__node[data-id="${id(n)}"] .wb-node`)!; const state = () => node(1).querySelector('.wb-node__state')?.textContent; const read = (n: number) => document.querySelector(`#wb-item-${id(n)}`)?.getAttribute('aria-label');
// The click waits for the map to stand still, and never scrolls it: after a few waits Playwright scrolls what holds the node
// by script, the canvas takes the scroll back a frame later, and a press made in between is let go off the node: no click.
const show = async (n: number) => { await userEvent.click(node(n).querySelector('.wb-node__title')!, { scroll: 'none' }); await userEvent.keyboard('{Shift>}{Enter}{/Shift}'); await expect.poll(() => document.querySelector('.wb-side__title')?.textContent).toBe(node(n).querySelector('.wb-node__title')!.textContent); };
const list = () => document.querySelector('.wb-came')!; const said = () => [...document.querySelectorAll('.wb-told')].map(one => one.textContent).join('').replace(/[\u2068\u2069]/g, ''); const button = (name: string) => page.getByRole('button', { name, exact: true });

test('a Task finished while the board is open comes back to its Decision, which needs a look, said once; Keep it answers it, and a later Task brings it back', async () => {
 await open(); expect(state()).toBe('Agreed'); expect(said()).toBe(''); await show(1); expect(list().textContent).toMatch(/^What came backNothing has come back yet\.Still goingCall ten schoolsTask: Running, Mona/);
 await round({ ...going(), 'task:default:t1': done('11:00:00', 'Three of ten **said yes**.') }); await expect.poll(state).toBe('Needs a look');
 expect(document.querySelector('.wb-agree__now')?.textContent).toMatch(/1 Task came back$/); expect(read(1)).toBe('Decision: Private schools first. Needs a look: 1 Task came back'); expect(said()).toContain('Private schools first needs a look: 1 Task came back.');
 expect(list().querySelector('ul')?.textContent).toMatch(/^Call ten schoolsNewMonaDec 20, 2026, .*Three of ten said yes\.$/); expect(list().querySelector('.wb-came__words b')?.textContent).toBe('said yes');
 // Another one is told in the panel, and the look it needs already is not said again.
 const heard = said(); await round({ ...going(), 'task:default:t1': done('11:00:00', 'Three of ten **said yes**.'), 'task:default:t2': { ...done('12:00:00', 'Nobody at all'), title: 'Phone the schools' } }); await expect.poll(() => document.querySelector('.wb-agree__now')?.textContent).toMatch(/2 Tasks came back$/); expect(said()).toBe(heard);
 expect([...list().querySelectorAll('ul:first-of-type > li')].map(one => one.querySelector('span')?.textContent)).toEqual(['Phone the schools', 'Call ten schools']);
 await button('Keep it').click(); await expect.poll(state).toBe('Agreed'); expect(list().querySelector('.wb-came__new')).toBeNull();
 await round({ ...works, [`card:${card}`]: { state: 'found', title: 'Print flyers', status: 'Done', done: true, at: at('14:00:00'), by: { id: 'p', name: 'Omar' }, who: [] } }); await expect.poll(state).toBe('Needs a look'); expect(read(1)).toContain('1 piece of work came back'); await expect.poll(said).toContain('1 piece of work came back.');
 await show(4); expect(document.querySelector('.wb-came__of')?.textContent).toMatch(/^Completed by Omar, Dec 20, 2026/);
});

test('taken out of Done, a Task takes its words and its mark away; failed, archived and closed each say which', async () => {
 await open({ ...going(), 'task:default:t1': done('11:00:00', 'Three said yes.') }); expect(state()).toBe('Needs a look'); expect(said()).toBe(''); await show(1); expect(list().textContent).toContain('Three said yes.');
 await round(going()); await expect.poll(state).toBe('Agreed'); expect(list().textContent).not.toContain('Three said yes.');
 await round({ ...going(), 'task:default:t1': task({ status: 'Blocked', failed: true }), 'task:default:t2': { state: 'gone', archived: true } }); await expect.poll(() => list().textContent).toContain('Task: Failed, Mona'); expect(read(3)).toContain('The Task was archived'); expect(list().textContent, 'archived work is not going on').not.toContain('Phone'); expect(state()).toBe('Agreed'); expect(node(2).textContent).toContain('Failed');
 await round({ ...going(), 'task:default:t1': { state: 'closed', done: true, at: at('11:00:00') } }); await expect.poll(state).toBe('Needs a look'); expect(list().querySelector('ul')?.textContent).toMatch(/^Call tenNewDec 20, 2026.*Something came back that you cannot read\.$/); expect(read(2)).toContain('Something came back from it');
});

test('what the page holds is not sent again, and an Engine that cannot be reached takes and gives no mark: the board says so', async () => {
 await open({ ...going(), 'task:default:t1': done('11:00:00', 'Three said yes.') }); await round(works); expect(asked.at(-1)!.held).toEqual({ 'task:default:t1': 'p11:00:00' }); await show(2); expect(document.querySelector('.wb-came__of')?.textContent).toMatch(/What came backThree said yes\.$/);
 await round(null); await expect.element(page.getByRole('status').getByText('What came back could not be read now.')).toBeVisible(); expect(state()).toBe('Needs a look'); expect(node(2).textContent).toContain('could not be read'); expect(document.querySelector('.wb-side')?.textContent).not.toContain('Three said yes.');
 works = { ...going(), 'task:default:t1': done('11:00:00', 'Three said yes.') }; await button('Try again').first().click(); await expect.poll(() => document.querySelector('.wb-came__of')?.textContent).toContain('Three said yes.'); expect(asked.at(-1)!.held).toEqual({}); await expect.poll(() => document.querySelector('.wb-unread')?.textContent).toBe('');
});

test('work read only now, after the Engine could not be reached, marks its Decision and is not said to have just come back', async () => {
 await open(null); expect(state()).toBe('Agreed'); await round({ ...going(), 'task:default:t1': done('11:00:00', 'Yes.') }); await expect.poll(state).toBe('Needs a look'); expect(said()).toBe('');
});

test('a Decision is told each time it begins to need a look, also beside work that cannot be read', async () => {
 const shut = { 'task:default:t2': { state: 'unread' } }; const back = { ...going(), ...shut, 'task:default:t1': done('11:00:00', 'Yes.') }; await open({ ...going(), ...shut }); expect(said()).toBe('');
 await round(back); await expect.poll(said).toBe('Private schools first needs a look: 1 Task came back.');
 await round({ ...going(), ...shut }); await expect.poll(state).toBe('Agreed'); expect(said()).toBe(''); await round(back); await expect.poll(said).toBe('Private schools first needs a look: 1 Task came back.');
});

test('a result is drawn as a Task\'s description is: no HTML, no picture, a very long line inside the panel, each script in its own direction; none says so and the rest is in the Task', async () => {
 const words = `<img src="https://evil.example/a.png" onerror="alert(1)"><script>window.hit = 1</script>\n\n![A chart](https://evil.example/b.png)\n\n${'x'.repeat(400)}\n\nقالت المدارس Yes today`;
 await open({ ...going(), 'task:default:t1': done('11:00:00', words, { more: true }), 'task:default:t2': done('12:00:00', '') }); await show(2); const side = document.querySelector<HTMLElement>('.wb-side')!; const of = side.querySelector('.wb-came__of')!;
 expect(of.querySelector('img, script, iframe')).toBeNull(); expect(of.textContent).toContain('<img src='); expect(of.textContent).toContain('A chart'); expect(of.querySelector('[dir="rtl"]')?.textContent).toContain('قالت المدارس'); expect(side.scrollWidth).toBeLessThanOrEqual(side.clientWidth);
 await expect.element(page.getByRole('link', { name: 'Open the Task', exact: true })).toHaveAttribute('href', '/c/acme/work/kanban?card=t1'); await show(3); expect(document.querySelector('.wb-came__of')?.textContent).toContain('Nothing was written when it was done.');
 await show(1); expect(list().querySelector('img, script')).toBeNull(); expect(side.scrollWidth).toBeLessThanOrEqual(side.clientWidth); expect(fetched.some(one => one.includes('evil.example'))).toBe(false); expect(performance.getEntriesByType('resource').some(one => one.name.includes('evil.example'))).toBe(false);
});
