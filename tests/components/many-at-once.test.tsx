import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { useArchive } from '@/app/board-archive';
import { useBulk } from '@/app/board-bulk';
import { useDelete } from '@/app/board-delete';
import { useConversationArchive } from '@/app/conversation-archive';
import { archiveConversations } from '@/app/conversation-archive-actions';
import { ToastHost } from '@/app/toast';
import type { BoardCardSeen } from '@/app/card-window';

// An act on more Tasks or Conversations than one call takes reaches every one of them, a part at a time, and says how many it
// did and which it did not. A call takes two Tasks here, and a hundred Conversations.
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => '/c/pq' }));
vi.mock('@/lib/task-id.mjs', async whole => ({ ...await whole<object>(), bulkLimit: 2 }));
vi.mock('@/app/conversation-archive-actions', () => ({ archiveConversations: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); vi.mocked(archiveConversations).mockReset(); });

const tasks = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id, title: `Task ${id}`, column: 'done', symbol: null, agent: null })) as unknown as BoardCardSeen[];
const ids = tasks.map(task => task.id);
/** The board's route: `answer` says what each part, by its number, is given back. */
const route = (answer: (part: string[], n: number) => [number, object], until: Promise<void> = Promise.resolve()) => { const asked: string[][] = [];
 vi.stubGlobal('fetch', vi.fn(async (_url: string, init: { body: string }) => { const part = JSON.parse(init.body).cards as string[]; asked.push(part); await until; const [status, body] = answer(part, asked.length); return new Response(JSON.stringify(body), { status }); }));
 return asked; };
const board = { company: 'co', cards: tasks, onBoard: () => {} };
function Archive() { const { archive, confirm, left, busy } = useArchive({ ...board, onChange: () => {} }); return <div className="gw"><ToastHost/><button aria-busy={busy} onClick={() => void archive(ids)}>Go</button>{confirm}{left}</div>; }
function Move() { const bulk = useBulk({ ...board, columns: [], manual: {}, columnName: name => name, refresh: () => {} }); return <div className="gw"><ToastHost/><button onClick={() => void bulk.move(ids, 'todo')}>Go</button>{bulk.left}</div>; }
function Remove() { const { ask, confirm, left } = useDelete({ ...board, refresh: () => {} }); return <div className="gw"><ToastHost/><button onClick={() => ask(ids)}>Go</button>{confirm}{left}</div>; }
const go = () => page.getByRole('button', { name: 'Go' }).click();
const said = (words: string) => expect.element(page.getByText(words, { exact: false })).toBeVisible();

test('archiving more Tasks than one call takes archives them all, once however often it is pressed, and Undo restores them all', async () => {
 let answer = () => {}; const asked = route(part => [200, { archived: part, restored: part, left: [] }], new Promise(done => { answer = done; }));
 await render(<Archive/>);
 await go(); await expect.element(page.getByRole('button', { name: 'Go' })).toHaveAttribute('aria-busy', 'true');
 await go(); answer();
 await said('5 archived');
 expect(asked).toEqual([['a', 'b'], ['c', 'd'], ['e']]);
 asked.length = 0; await page.getByRole('button', { name: 'Undo' }).click();
 await said('5 restored');
 expect(asked).toEqual([['a', 'b'], ['c', 'd'], ['e']]);
});

test('a part no answer came for ends it: what was archived is said, and the rest are named', async () => {
 const asked = route((part, n) => n === 2 ? [502, {}] : [200, { archived: part, left: [] }]);
 await render(<Archive/>); await go();
 await said('2 archived');
 await expect.element(page.getByRole('alert')).toHaveTextContent('No answer came for “Task c”, “Task d”, “Task e”. Check the board, then try again.');
 expect(asked.length).toBe(2);
});

test('a Task that began work meanwhile is asked about, with the ones after it alone', async () => {
 const asked = route((part, n) => n === 2 ? [409, { stops: [{ about: 'c', kind: 'run', title: 'Task c', agent: 'Mona', agent_id: null }] }] : [200, { archived: part, left: [] }]);
 await render(<Archive/>); await go();
 await page.getByRole('button', { name: 'Archive and stop' }).click();
 await expect.poll(() => asked).toEqual([['a', 'b'], ['c', 'd'], ['c', 'd'], ['e']]);
});

test('a move and a delete of more Tasks than one call takes reach them all', async () => {
 const asked = route(part => [200, { changed: part, deleted: part, left: [] }]);
 const moved = await render(<Move/>); await go();
 await said('5 tasks moved');
 expect(asked).toEqual([['a', 'b'], ['c', 'd'], ['e']]);
 await moved.unmount(); asked.length = 0;
 await render(<Remove/>); await go();
 await page.getByRole('dialog').getByRole('button', { name: /^Delete/ }).click();
 await expect.poll(() => asked).toEqual([['a', 'b'], ['c', 'd'], ['e']]);
});

const going = [{ id: 'run', title: 'Task run', column: 'running', symbol: null, agent: null }, { id: 'idle', title: 'Task idle', column: 'ready', symbol: null, agent: null }] as unknown as BoardCardSeen[];
function RemoveFrom({ column }: { column: string }) { const { ask, confirm } = useDelete({ company: 'co', cards: going, onBoard: () => {}, refresh: () => {} }); return <div className="gw"><button onClick={() => ask(['idle'], undefined, { id: 'idle', title: 'Task idle', column })}>Go</button>{confirm}</div>; }
function RemoveGoing({ of }: { of: string[] }) { const { ask, confirm } = useDelete({ company: 'co', cards: going, onBoard: () => {}, refresh: () => {} }); return <div className="gw"><button onClick={() => ask(of)}>Go</button>{confirm}</div>; }

test('deleting a Task an Agent is working on says the Agent is not stopped by it, and what stops it', async () => {
  const one = await render(<RemoveGoing of={['run']}/>); await go();
  await said('deleting does not stop the Agent. Move it to Triage first to stop it.');
  await one.unmount();
  const two = await render(<RemoveGoing of={['run', 'idle']}/>); await go();
  await said('An Agent is working on one of them now');
  await two.unmount();
  // The Task window's own read wins over the board's, which may be older or not there yet.
  const window = await render(<RemoveFrom column="running"/>); await go();
  await said('deleting does not stop the Agent.');
  await window.unmount();
  await render(<RemoveGoing of={['idle']}/>); await go();
  await said('Its comments, files and runs go too.');
  expect(page.getByText('does not stop', { exact: false }).elements()).toHaveLength(0);
});

const chats = Array.from({ length: 230 }, (_, n) => ({ id: `c${n}`, title: `Chat ${n}` }));
function Chats() { const { archive } = useConversationArchive('co'); return <div className="gw"><ToastHost/><button onClick={() => void archive(chats)}>Go</button></div>; }

test('Conversations go a hundred at a time, one Undo restores them all, and the pinned ones are named with their own part', async () => {
 const action = vi.mocked(archiveConversations).mockImplementation(async (_company, intent, part) => intent === 'stops' ? { state: 'stops', stops: [] } : { state: 'done', done: part, ...(intent === 'archive' ? { pinned: part.filter(id => id === 'c150') } : {}) });
 await render(<Chats/>); await go();
 await said('230 archived');
 expect(action.mock.calls.map(call => [call[1], call[2].length])).toEqual([['stops', 100], ['stops', 100], ['stops', 30], ['archive', 100], ['archive', 100], ['archive', 30]]);
 action.mockClear(); await page.getByRole('button', { name: 'Undo' }).click();
 await said('230 restored');
 expect(action.mock.calls.map(call => call[3])).toEqual([[], ['c150'], []]);
});

test('Conversations an Engine did not take are counted, the first few by name', async () => {
 let part = 0;
 vi.mocked(archiveConversations).mockImplementation(async (_company, intent, asked) => intent === 'stops' ? { state: 'stops', stops: [] } : ++part === 1 ? { state: 'done', done: asked } : { state: 'refused', engine: 'down' });
 await render(<Chats/>); await go();
 await said('100 archived. Not archived: Chat 100, Chat 101, Chat 102, Chat 103, Chat 104, and 125 more.');
});
