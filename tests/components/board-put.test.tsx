import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { ConversationTurns, type TeamActs } from '@/app/conversation/turns';
import { ChatView } from '@/app/conversation/chat-view';
import { drawnBeside } from '@/app/beside-board';
import { whiteboardOpened } from '@/lib/whiteboards/opened';
import type { ConversationMessage } from '@/lib/conversations';
import '@/app/globals.css';

// #5242: "Put on a whiteboard" in a reply's menu: whom it is offered to, the board its window opens on, and what a press sends,
// against stubbed routes. What the message says is tests/board-put.test.mjs's, the whole way tests/board-put.spec.ts's.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq/chat', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));

const id = (n: number) => `1000000${n}-0000-4000-8000-000000000000`; const [launch, prices, offers, shut] = [1, 2, 3, 4].map(id);
const at = '2026-12-26T09:00:00.000Z';
const said = (n: number, body: string, more: Partial<ConversationMessage> = {}): ConversationMessage => ({ id: n, author: 'agent', author_name: 'Mona', body, created_at: at, ...more });
const asked: ConversationMessage = { id: 1, author: 'person', author_name: 'Omar', body: 'What price?', created_at: at };
const drew = (board: string) => ({ steps: { seconds: 1, list: [{ tool: 'whiteboard_change', preview: null, state: 'done' as const, whiteboard: board }] } });
const reply = said(2, 'Sell at 900 EGP.');

type Listed = { id: string, title: string | null, topic: string | null, archived: boolean };
/** The routes: the boards listed, which of them is archived by now, the chat's older pages, and how a new chat's send is answered. */
function routes({ boards = [launch, prices, offers], pages = [] as object[], sends = [] as (object | 'lost')[] } = {}) {
 const now = { archived: new Set([shut]), gone: new Set<string>(), sent: [] as Record<string, unknown>[], older: [] as string[] };
 const names: Record<string, string> = { [launch]: 'Launch map', [prices]: 'Prices', [offers]: 'Offers', [shut]: 'Old plan' };
 vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
  if (url.startsWith('/api/whiteboards?')) return Response.json({ person: 'p-1', boards: [...boards, shut].map((one): Listed => ({ id: one, title: names[one], topic: null, archived: now.archived.has(one) })) });
  const one = /^\/api\/whiteboards\/([^?]+)/.exec(url)?.[1];
  if (one) return now.gone.has(one) ? Response.json({}, { status: 404 }) : Response.json({ board: { title: names[one], shared: false, archived: now.archived.has(one), edits: !now.archived.has(one) }, items: [], proposed: [] });
  if (init?.method === 'POST' && url === '/api/conversations') { now.sent.push(JSON.parse(String(init.body))); const answer = sends.shift() ?? { run: 'r-1' }; if (answer === 'lost') throw new TypeError('Failed to fetch'); return Response.json(answer); }
  if (/offset=/.test(url)) { now.older.push(url); return Response.json(pages.shift() ?? { state: 'found', messages: [], hasMore: false, nextOffset: 0 }); }
  return Response.json({});
 }));
 return now;
}
type Shown = { messages?: ConversationMessage[], writer?: boolean, working?: boolean, team?: TeamActs, send?: (words: string) => Promise<string | null>, older?: number | null };
function chat({ messages = [asked, reply], writer = true, working = false, team, send = async () => null, older = null }: Shown) {
 const conversation = { id: team ? 'agent-1' : 'c-1', agent_id: team ? null : 'agent-1', agent_name: 'Mona', face: 'c-2' };
 const turns = <ConversationTurns slug="pq" company="co-1" record={{ conversation, messages, usage: null, pending: false, failed: false, working: null, canStop: false }} writer={writer} asked={() => {}} live={{ view: null, reply: '', working }} names={!!team} team={team}/>;
 // Of the chat around the transcript the window asks the send and where its older messages are.
 return <div className="chat">{team ? turns : <ChatView value={{ send: writer ? send : undefined, store: { cursor: () => older } } as unknown as ComponentProps<typeof ChatView>['value']}>{turns}</ChatView>}</div>;
}
const dialog = () => document.querySelector<HTMLDialogElement>('dialog.board-put'); const which = () => dialog()!.querySelector('select')!;
const alert = () => dialog()!.querySelector('[role=alert]')?.textContent;
const chosen = () => which().selectedOptions[0]?.textContent;
async function open(shown: Shown) {
 const screen = await render(chat(shown)); await screen.getByRole('button', { name: /^More for / }).last().click();
 await screen.getByRole('menuitem', { name: 'Put on a whiteboard' }).click(); await expect.element(screen.getByRole('dialog', { name: 'Put on a whiteboard' })).toBeVisible(); return screen;
}
beforeEach(() => localStorage.clear()); afterEach(() => vi.unstubAllGlobals());
const offeredFor = async (shown: Shown) => { routes(); const screen = await render(chat(shown)); const menus = screen.getByRole('button', { name: /^More for / }).elements(); if (!menus.length) return false; await userEvent.click(menus.at(-1)!); await expect.poll(() => document.querySelector('[role=menu]')).not.toBeNull(); return screen.getByRole('menuitem', { name: 'Put on a whiteboard' }).elements().length > 0; };

test('a finished reply with words offers it', async () => { expect(await offeredFor({})).toBe(true); });
test('a person’s own message does not', async () => { expect(await offeredFor({ messages: [asked] })).toBe(false); });
test('a reply still being written does not', async () => { expect(await offeredFor({ working: true })).toBe(false); });
test('the reply before does, while the Agent works on another message', async () => { expect(await offeredFor({ working: true, messages: [asked, reply, { ...asked, id: 3, body: 'And the offers?' }] })).toBe(true); });
test('a reply of files alone does not', async () => { expect(await offeredFor({ messages: [asked, said(2, '')] })).toBe(false); });
test('a person who may not change a whiteboard is not offered it', async () => { expect(await offeredFor({ writer: false })).toBe(false); });

test('it opens on the board beside the chat', async () => {
 routes(); whiteboardOpened('p-1', 'co-1', offers); const away = drawnBeside(`work/whiteboards/${prices}`);
 await open({ messages: [asked, { ...reply, ...drew(launch) }] }); await expect.poll(chosen).toBe('Prices'); away();
 expect([...which().options].map(one => one.textContent), 'the others in a list, and none archived').toEqual(['Launch map', 'Prices', 'Offers', 'A new whiteboard']);
});
test('with none beside, on the board the chat last changed that is still offered', async () => {
 routes(); whiteboardOpened('p-1', 'co-1', offers);
 await open({ messages: [asked, said(2, 'First', drew(prices)), said(3, 'Then', drew(launch)), said(4, 'Last', drew(shut))] }); await expect.poll(chosen).toBe('Launch map');
});
test('one changed further up than is drawn is found there, and a board picked meanwhile stays', async () => {
 const now = routes({ pages: [{ state: 'found', messages: [asked], hasMore: true, nextOffset: 100 }, { state: 'found', messages: [said(9, 'Drawn', drew(launch))], hasMore: true, nextOffset: 150 }] }); whiteboardOpened('p-1', 'co-1', offers);
 await open({ older: 50 }); await expect.poll(chosen).toBe('Launch map'); expect(now.older.map(url => /offset=(\d+)/.exec(url)![1])).toEqual(['50', '100']);
});
test('with none changed there, on the one the person opened last', async () => {
 routes(); whiteboardOpened('p-1', 'co-1', prices); whiteboardOpened('p-1', 'co-1', offers); await open({}); await expect.poll(chosen).toBe('Offers');
});
test('with no board at all, on a new one', async () => {
 routes({ boards: [] }); const sent = vi.fn(async () => null); const screen = await open({ send: sent }); await expect.poll(chosen).toBe('A new whiteboard'); expect(which().options).toHaveLength(1);
 await screen.getByRole('button', { name: 'Put it there' }).click(); await expect.poll(dialog).toBeNull(); expect(String(sent.mock.calls[0])).toMatch(/new whiteboard/);
});

test('one press sends the reply quoted and the added line to this chat, and a second before the answer sends nothing more', async () => {
 routes(); whiteboardOpened('p-1', 'co-1', launch); let answer = (_: string | null) => {}; const sent = vi.fn((words: string) => { void words; return new Promise<string | null>(done => { answer = done; }); });
 const screen = await open({ send: sent }); await expect.poll(chosen).toBe('Launch map'); await screen.getByRole('textbox', { name: 'Anything to add? (optional)' }).fill('Under pricing');
 await userEvent.keyboard('{Enter}'); await expect.poll(() => sent.mock.calls.length).toBe(1);
 const text = sent.mock.calls[0][0]; for (const part of [`/c/pq/work/whiteboards/${launch}`, 'Launch map', '\n\nUnder pricing\n\n', '> Sell at 900 EGP.', '/c/pq/conversations/c-1']) expect(text).toContain(part);
 // The window closed on its way and the same asked again is the send already on its way.
 await userEvent.keyboard('{Enter}'); await userEvent.keyboard('{Escape}'); await expect.poll(dialog).toBeNull();
 await screen.getByRole('button', { name: /^More for / }).last().click(); await screen.getByRole('menuitem', { name: 'Put on a whiteboard' }).click(); await expect.poll(chosen).toBe('Launch map');
 await screen.getByRole('textbox', { name: 'Anything to add? (optional)' }).fill('Under pricing'); await screen.getByRole('button', { name: 'Put it there' }).click(); await expect.element(screen.getByRole('button', { name: 'Sending…' })).toHaveAttribute('aria-disabled', 'true'); await expect.element(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
 await new Promise(done => setTimeout(done, 200)); expect(sent).toHaveBeenCalledTimes(1); answer(null); await expect.poll(dialog).toBeNull();
});

test('the press keeps the keyboard while the reply is sent, and after a refusal', async () => {
 routes(); whiteboardOpened('p-1', 'co-1', launch); let answer = (_: string | null) => {};
 const screen = await open({ send: () => new Promise<string | null>(done => { answer = done; }) }); await expect.poll(chosen).toBe('Launch map');
 const go = screen.getByRole('button', { name: 'Put it there' }).element() as HTMLElement; go.focus(); await userEvent.keyboard('{Enter}');
 await expect.poll(() => which().getAttribute('aria-disabled')).toBe('true'); expect(document.activeElement).toBe(go);
 await expect.poll(() => go.textContent).toBe('Sending…'); answer('conversationFailed'); await expect.element(screen.getByRole('alert')).toBeVisible(); expect(document.activeElement).toBe(go);
});

test('a board archived while the window is open says so, is offered no more, and what was added stays', async () => {
 const now = routes(); whiteboardOpened('p-1', 'co-1', offers); whiteboardOpened('p-1', 'co-1', launch); const sent = vi.fn(async () => null);
 const screen = await open({ send: sent }); await expect.poll(chosen).toBe('Launch map'); await screen.getByRole('textbox').fill('Not the offers'); now.archived.add(launch);
 await screen.getByRole('button', { name: 'Put it there' }).click(); await expect.poll(alert).toContain('That whiteboard was archived'); expect(sent).not.toHaveBeenCalled();
 await expect.poll(chosen).toBe('Offers'); expect([...which().options].map(one => one.textContent)).not.toContain('Launch map'); await expect.element(screen.getByRole('textbox')).toHaveValue('Not the offers');
 now.gone.add(offers); await screen.getByRole('button', { name: 'Put it there' }).click(); await expect.poll(alert).toContain('isn’t open to you any more'); expect(sent).not.toHaveBeenCalled();
});

test('a send that is refused says why and keeps what was added', async () => {
 routes(); const screen = await open({ send: async () => 'conversationFailed' }); await expect.poll(chosen).toBe('A new whiteboard'); await screen.getByRole('textbox').fill('Not the offers');
 await screen.getByRole('button', { name: 'Put it there' }).click(); await expect.element(screen.getByRole('alert')).toBeVisible(); await expect.element(screen.getByRole('textbox')).toHaveValue('Not the offers'); await expect.element(screen.getByRole('button', { name: 'Put it there' })).toBeEnabled();
});

test('from a Team chat it starts one new private chat with the Agent that wrote it, and a lost answer is the same send again', async () => {
 const now = routes({ sends: ['lost', 'lost', 'lost', 'lost', 'lost', 'lost'] }); whiteboardOpened('p-1', 'co-1', launch);
 const screen = await open({ team: { answer: () => {}, keep: async () => null, older: () => null } as unknown as TeamActs }); await expect.poll(chosen).toBe('Launch map'); await expect.element(screen.getByText('Nothing is written in the Team chat.', { exact: false })).toBeVisible();
 const go = screen.getByRole('button', { name: 'Put it there' }); await go.click(); await expect.element(screen.getByRole('alert'), { timeout: 15000 }).toBeVisible(); const lost = now.sent.length; await go.click(); await expect.poll(() => now.sent.length).toBeGreaterThan(lost);
 expect(new Set(now.sent.map(one => JSON.stringify(one))).size, 'one send, however often it is asked').toBe(1);
 expect(now.sent[0]).toMatchObject({ agent: 'agent-1', pinned: true }); expect(now.sent[0].conversation).not.toBe('agent-1'); expect(now.sent[0].message).toContain('/c/pq/team/agent-1');
});

test('closed while the board is asked about, nothing is sent', async () => {
 routes(); whiteboardOpened('p-1', 'co-1', launch); const sent = vi.fn(async () => null); const screen = await open({ send: sent }); await expect.poll(chosen).toBe('Launch map');
 const answers = fetch; let land = () => {}; const asked = vi.fn(); vi.stubGlobal('fetch', (url: string, init?: RequestInit) => /whiteboards\/[^?]+/.test(url) ? (asked(), new Promise<Response>(done => { land = () => done(answers(url, init)); })) : answers(url, init));
 await screen.getByRole('button', { name: 'Put it there' }).click(); await expect.poll(() => asked.mock.calls.length).toBe(1); await screen.getByRole('button', { name: 'Close' }).click(); await expect.poll(dialog).toBeNull(); land();
 await open({ send: sent }); expect(sent).not.toHaveBeenCalled();
});
