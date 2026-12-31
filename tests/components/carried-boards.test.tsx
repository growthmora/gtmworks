import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { tellBeside, thingBox } from '@/app/beside-board';
import { ComposerPlaceProvider } from '@/app/composer-place';
import TeamChat from '@/app/c/[slug]/team/[agent]/team-chat';
import { ToastHost } from '@/app/toast';
import type { BoardCarried } from '@/lib/carried-boards.mjs';
import type { BoardSeen } from '@/lib/carried-check.mjs';
import type { ConversationMessage } from '@/lib/conversations';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/team/ag-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
const drawn: { unmount: () => unknown }[] = [];
afterEach(async () => { for (const one of drawn.splice(0)) await one.unmount(); tellBeside(null); vi.unstubAllGlobals(); localStorage.clear(); sessionStorage.clear(); });

// #5173: what the message box says of the board beside its chat, and of what was put into the message, by what the server answers. Drawn in a
// Team chat, whose box a private Conversation shares; the real boards, both kinds of chat and the drag are carried-boards.spec.ts.
const map = 'b5173000-0000-4000-8000-000000000030', plan = 'b5173000-0000-4000-8000-000000000040', long = 'Launch plan for the autumn campaign in every branch '.repeat(6).trim();
const thing = (id: string, words = `Node ${id}`): BoardCarried => ({ board: { kind: 'whiteboard', id: map, name: '' }, thing: { id, words } });
type Sent = { message: string, sendKey: string, carry?: string };
async function open({ seen = { state: 'sees', name: 'Launch' } as BoardSeen, refuse = null as string | null, messages = [] as ConversationMessage[], there = 'here', width = 900 } = {}) {
 const now = { seen, refuse, there }; const sent: Sent[] = [], asked: string[] = [], added: string[] = [];
 vi.stubGlobal('fetch', vi.fn(async (url: string, options?: RequestInit) => {
  if (url.startsWith('/api/carried-board')) { asked.push(url); return Response.json(url.includes('agent=') ? now.seen : { there: now.there }); }
  if (url.includes('/members') && options?.method === 'POST') { added.push(`${url} ${options.body}`); now.seen = { state: 'sees', name: 'Autumn' }; return Response.json({}); }
  if (url.startsWith('/api/team-chat-live')) return new Response(new ReadableStream<Uint8Array>({ start: () => {} }));
  if (url.startsWith('/api/team-chat') && options?.method === 'POST') { sent.push(JSON.parse(String(options.body))); return now.refuse ? Response.json({ error: now.refuse }, { status: 409 }) : Response.json({ run: 'r-1' }); }
  if (url.startsWith('/api/team-chat')) return Response.json({ messages, writing: false, failedMessage: null, more: false, runEnd: null, nextOffset: messages.length });
  return Response.json({});
 }));
 const screen = await render(<div className="gw" style={{ height: 700, width, display: 'flex' }}><ComposerPlaceProvider place={{ company: 'co-1', owner: false, person: 'p-1' }}>
  <TeamChat slug="pq-learning" company="co-1" agent={{ id: 'ag-1', name: 'Mona' }} personName="Laila" writer writing={false} more={false} nextOffset={30}
   record={{ conversation: { id: 'ag-1', agent_id: 'ag-1', agent_name: 'Mona', face: 'ag-1' }, messages, usage: null, pending: false, failed: false, working: null, canStop: false }}/></ComposerPlaceProvider><ToastHost/></div>);
 drawn.push(screen); return { screen, sent, asked, added, now };
}
const chip = () => document.querySelector<HTMLElement>('.boxchips--carried [data-carried="board"]');
const things = () => [...document.querySelectorAll<HTMLElement>('.boxchips--carried [data-carried="node"]')].map(one => one.querySelector('.rchip__n')!.textContent);
const field = () => document.querySelector<HTMLTextAreaElement>('.composer__input')!;
const write = async (words: string) => { field().focus(); await userEvent.type(field(), words); };

test('the chip follows the board beside: seen by its name, nothing where nothing may be said, and what is sent names it by its id alone', async () => {
 const { sent, asked, now } = await open(); expect(chip()).toBeNull(); await write('Before{Enter}'); await expect.poll(() => sent.length).toBe(1); expect(sent[0]).not.toHaveProperty('carry');
 tellBeside(`work/whiteboards/${map}`); await expect.poll(() => chip()?.textContent).toBe('SeesLaunch'); await write('With it{Enter}'); await expect.poll(() => sent.length).toBe(2);
 expect(JSON.parse(sent[1].carry!)).toEqual([{ board: { kind: 'whiteboard', id: map } }]);
 for (const state of ['closed', 'gone'] as const) { now.seen = { state }; window.dispatchEvent(new Event('focus')); await expect.poll(chip).toBeNull(); expect(document.body.textContent).not.toContain('Secret'); now.seen = { state: 'sees', name: 'Launch' }; window.dispatchEvent(new Event('focus')); await expect.poll(() => chip()?.dataset.state).toBe('sees'); }
 // Read once, it stays as it was while a later read fails, and its message is checked by the server; one never read says so.
 const before = asked.length; now.seen = { state: 'unread' }; window.dispatchEvent(new Event('focus')); await expect.poll(() => asked.length).toBe(before + 1); await new Promise(done => setTimeout(done, 100)); expect(chip()?.dataset.state).toBe('sees'); await write('Still with it{Enter}'); await expect.poll(() => sent.length).toBe(3); expect(sent[2].carry).toBe(sent[1].carry);
 tellBeside('work/kanban?board=default'); await expect.poll(() => chip()?.dataset.state).toBe('unread'); expect(chip()!.textContent).not.toContain('Sees'); now.seen = { state: 'sees', name: 'Launch' }; chip()!.querySelector<HTMLElement>('.rchip__do')!.click(); await expect.poll(() => chip()?.textContent).toBe('SeesLaunch');
 tellBeside(null); await expect.poll(chip).toBeNull();
});

test('taken off by its x it stays off for that board, over a reload and beside another board; the + menu puts it back', async () => {
 const { screen, sent } = await open(); tellBeside(`work/whiteboards/${map}`); await expect.poll(chip).not.toBeNull(); const cross = screen.getByRole('button', { name: 'Don’t show Launch to the Agent' }); (cross.element() as HTMLElement).focus(); await userEvent.keyboard('{Enter}'); await expect.poll(chip).toBeNull(); expect(document.activeElement).toBe(field());
 await write('Without{Enter}'); await expect.poll(() => sent.length).toBe(1); expect(sent[0]).not.toHaveProperty('carry');
 tellBeside('work/kanban?board=default'); await expect.poll(chip).not.toBeNull(); tellBeside(`work/whiteboards/${map}`); await expect.poll(chip).toBeNull();
 document.querySelector<HTMLElement>('.composer__btn[aria-haspopup="menu"]')!.click(); await screen.getByRole('menuitem', { name: 'Let the Agent see Launch' }).click(); await expect.poll(() => chip()?.dataset.state).toBe('sees');
});

test('a Plan board its Agent is not on never says "Sees": who may add it does from there, who may not is told who can', async () => {
 const { sent, now, added } = await open({ seen: { state: 'agentOff', name: 'Autumn', mayAdd: false, admins: ['Sara', 'Omar'] } }); tellBeside(`plan/b/${plan}`); await expect.poll(() => chip()?.dataset.state).toBe('agentOff');
 expect(chip()!.textContent).toBe('Mona is not on AutumnAsk Sara or Omar to add it'); expect(chip()!.querySelector('.rchip__do')).toBeNull(); await write('Hello{Enter}'); await expect.poll(() => sent.length).toBe(1); expect(sent[0]).not.toHaveProperty('carry');
 now.seen = { state: 'agentOff', name: 'Autumn', mayAdd: true, admins: ['Laila'] }; window.dispatchEvent(new Event('focus')); await expect.poll(() => chip()?.querySelector('.rchip__do')?.textContent).toBe('Add Mona'); expect(added).toEqual([]);
 chip()!.querySelector<HTMLElement>('.rchip__do')!.focus(); await userEvent.keyboard('{Enter}'); await expect.poll(() => chip()?.textContent).toBe('SeesAutumn'); expect(added).toHaveLength(1); expect(added[0]).toContain(`/plan/addon/api/boards/${plan}/members {"agent":"ag-1","role":"member"}`);
});

test('Tasks and nodes put into the message: one twice is there once, five at the most, taken out one by one, and they alone are a message', async () => {
 const { screen, sent } = await open(); tellBeside(`work/whiteboards/${map}`); await expect.poll(chip).not.toBeNull();
 thingBox()!.over(thing('a', 'Flyers')); await expect.poll(() => document.querySelector('[data-drop="carried"]')?.textContent).toBe('Add to the messageFlyers'); thingBox()!.over(null); await expect.poll(() => document.querySelector('[data-drop="carried"]')).toBeNull();
 thingBox()!.add([thing('a', 'Same'), thing('b', 'Same')]); await expect.poll(things).toEqual(['Same', 'Same']); thingBox()!.add([thing('a', 'Same')]); await expect.poll(() => document.querySelector('[data-said="carried"]')?.textContent).toBe('Already in your message: Same'); expect(things()).toHaveLength(2);
 thingBox()!.add(['c', 'd', 'e', 'f'].map(id => thing(id))); await expect.poll(() => document.querySelector('[data-said="carried"]')?.textContent).toContain('up to 5'); expect(things()).toHaveLength(2); thingBox()!.add(['c', 'd', 'e'].map(id => thing(id))); await expect.poll(() => things().length).toBe(5);
 await screen.getByRole('button', { name: 'Take out Node c' }).click(); await expect.poll(() => things().length).toBe(4); field().focus(); await userEvent.keyboard('{Enter}'); await expect.poll(() => sent.length).toBe(1);
 expect(JSON.parse(sent[0].carry!)).toEqual([{ board: { kind: 'whiteboard', id: map } }, ...['a', 'b', 'd', 'e'].map(id => ({ board: { kind: 'whiteboard', id: map }, thing: id }))]); await expect.poll(things).toEqual([]);
 await expect.poll(() => [...document.querySelectorAll('.msg-carried .file-chip')].map(one => one.textContent)).toEqual(['Launch', 'Same', 'Same', 'Node d', 'Node e']);
});

test('a refused message keeps its words and its chips, says why, and is the same send when sent again; its board gone, it is another', async () => {
 const { screen, sent, now } = await open({ refuse: 'carriedGone' }); tellBeside(`work/whiteboards/${map}`); await expect.poll(chip).not.toBeNull(); thingBox()!.add([thing('a', 'Flyers')]); await write('What is late?{Enter}'); await expect.poll(() => sent.length).toBe(1);
 await expect.element(screen.getByText(/^Not sent: something your message carries is gone/)).toBeVisible(); expect(field().value).toBe('What is late?'); expect(things()).toEqual(['Flyers']);
 field().focus(); await userEvent.keyboard('{Enter}'); await expect.poll(() => sent.length).toBe(2); expect(sent[1].sendKey).toBe(sent[0].sendKey); await expect.poll(things).toEqual(['Flyers']);
 now.refuse = null; await screen.getByRole('button', { name: 'Take out Flyers' }).click(); field().focus(); await userEvent.keyboard('{Enter}'); await expect.poll(() => sent.length).toBe(3); expect(sent[2].sendKey).not.toBe(sent[0].sendKey);
});

test('a sent chip opens its board, and one deleted since says it is gone; a long name gives way in one line with the whole of it in the tooltip', async () => {
 const { asked, now } = await open({ width: 380, seen: { state: 'sees', name: long }, there: 'boardGone', messages: [{ id: 1, author: 'person', author_name: 'Laila', body: 'Look', created_at: new Date(1_790_000_000_000).toISOString(), carries: [{ board: { kind: 'whiteboard', id: map, name: long } }, thing('a', 'Flyers')] }] });
 const sentChip = () => document.querySelector<HTMLElement>('.msg-carried [data-carried="board"]')!; await expect.poll(sentChip).not.toBeNull(); expect(sentChip().title).toBe(long); expect(sentChip().getBoundingClientRect().height).toBeLessThan(48); expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(innerWidth);
 sentChip().focus(); await userEvent.keyboard('{Enter}'); await expect.poll(() => document.querySelector('.toast')?.textContent).toContain('is gone: it was deleted'); expect(asked.at(-1)).not.toContain('agent=');
 tellBeside(`work/whiteboards/${map}`); await expect.poll(chip).not.toBeNull(); const name = chip()!.querySelector<HTMLElement>('.rchip__n')!; expect(name.scrollWidth).toBeGreaterThan(name.clientWidth); expect(name.getAttribute('dir')).toBe('auto'); expect(chip()!.querySelector<HTMLElement>('.rchip')!.title).toBe(long); void now;
});
