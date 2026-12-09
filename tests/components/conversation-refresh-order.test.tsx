import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import type {} from '@vitest/browser-playwright';
import { useEnginePage } from '@/app/conversation/engine-page';
import type { ConversationRecord } from '@/lib/conversation-frame';

// #1699 review: the sidebar's Turn-start read can be answered after the read that follows the Turn's end. Its older
// page, which has the person's message but not the reply, must not take the reply back.
let asked: Promise<unknown>[] = [];
beforeEach(() => { asked = []; });
afterEach(() => vi.unstubAllGlobals());

function Harness() {
 const engine = useEnginePage('co-1', 'cv-refresh-order');
 return <div>
  <button type="button" onClick={() => { asked.push(engine.refresh()); }}>Refresh</button>
  <button type="button" onClick={() => { asked.push(engine.cut()); }}>Cut</button>
  <button type="button" onClick={() => { asked.push(engine.more()); }}>Older</button>
  <p data-page>{engine.page?.messages.map(message => message.body).join(' | ') ?? 'none'}</p>
  <p data-kinds>{engine.page?.messages.map(message => message.kind ?? 'msg').join(' | ') ?? 'none'}</p>
 </div>;
}

const at = '2026-06-10T09:41:00Z';
const person = { id: 1, author: 'person' as const, author_name: 'Omar', body: 'Hello', created_at: at };
const reply = { id: 2, author: 'agent' as const, author_name: 'Mona', body: 'Hi, Omar.', created_at: at };
const found = (messages: ConversationRecord['messages']) => Response.json({ state: 'found', messages, nextOffset: messages.length, hasMore: false });

test('a read asked before the reply landed does not take it back', async () => {
 const answers: ((response: Response) => void)[] = [];
 vi.stubGlobal('fetch', (url: string) => {
  if (String(url).includes('&intent=read')) return new Promise<Response>(resolve => answers.push(resolve));
  if (String(url).includes('&intent=usage')) return Promise.resolve(Response.json({}));
  return new Promise<Response>(() => {});
 });
 const screen = await render(<Harness/>);
 const page = () => document.querySelector('[data-page]')?.textContent ?? '';
 await expect.poll(() => answers.length, { timeout: 4000 }).toBeGreaterThan(0);
 // Every read asked before the click is older than the one the click asks for.
 const older = answers.splice(0);
 await screen.getByRole('button', { name: 'Refresh' }).click();
 await expect.poll(() => answers.length, { timeout: 4000 }).toBe(1);
 answers.shift()!(found([person, reply]));
 await expect.poll(page, { timeout: 4000 }).toBe('Hello | Hi, Omar.');
 for (const answer of older) answer(found([person]));
 // The older answer has been read and must be ignored; the newer page, with the reply, stays.
 await new Promise(resolve => setTimeout(resolve, 50));
 expect(page()).toBe('Hello | Hi, Omar.');
});

test('a discarded read that holds a newer message asks again and draws it', async () => {
 const answers: ((response: Response) => void)[] = [];
 vi.stubGlobal('fetch', (url: string) => {
  if (String(url).includes('&intent=read')) return new Promise<Response>(resolve => answers.push(resolve));
  if (String(url).includes('&intent=usage')) return Promise.resolve(Response.json({}));
  return new Promise<Response>(() => {});
 });
 const screen = await render(<Harness/>);
 const page = () => document.querySelector('[data-page]')?.textContent ?? '';
 await expect.poll(() => answers.length, { timeout: 4000 }).toBeGreaterThan(0);
 // The read asked first is answered last: the later-asked read drew a page without the reply, while the earlier-asked
 // one has it, as an Engine that answered the two in the other order would.
 const earlier = answers.splice(0);
 await screen.getByRole('button', { name: 'Refresh' }).click();
 await expect.poll(() => answers.length, { timeout: 4000 }).toBe(1);
 answers.shift()!(found([person]));
 await expect.poll(page, { timeout: 4000 }).toBe('Hello');
 for (const answer of earlier) answer(found([person, reply]));
 // Discarding the earlier answer must ask again; that read fails, and the reconciliation keeps asking until a read
 // lands, which draws the reply the earlier answer held.
 await expect.poll(() => answers.length, { timeout: 4000 }).toBeGreaterThan(0);
 answers.shift()!(Response.json({ state: 'unread' }));
 await expect.poll(() => answers.length, { timeout: 4000 }).toBeGreaterThan(0);
 for (const answer of answers.splice(0)) answer(found([person, reply]));
 await expect.poll(page, { timeout: 4000 }).toBe('Hello | Hi, Omar.');
});

test('a discarded read with changed content under the same id asks again and returns again', async () => {
 const answers: ((response: Response) => void)[] = [];
 vi.stubGlobal('fetch', (url: string) => {
  if (String(url).includes('&intent=read')) return new Promise<Response>(resolve => answers.push(resolve));
  if (String(url).includes('&intent=usage')) return Promise.resolve(Response.json({}));
  return new Promise<Response>(() => {});
 });
 const screen = await render(<Harness/>);
 const page = () => document.querySelector('[data-page]')?.textContent ?? '';
 await expect.poll(() => answers.length, { timeout: 4000 }).toBeGreaterThan(0);
 answers.splice(0).forEach(answer => answer(found([person])));
 await expect.poll(page, { timeout: 4000 }).toBe('Hello');
 // Two newer reads; the later one draws the page first, then the earlier one answers with the same id and new words.
 await screen.getByRole('button', { name: 'Refresh' }).click();
 await screen.getByRole('button', { name: 'Refresh' }).click();
 await expect.poll(() => asked.length, { timeout: 4000 }).toBe(2);
 await expect.poll(() => answers.length, { timeout: 4000 }).toBe(2);
 const [first, second] = answers.splice(0);
 second(found([person]));
 await expect(asked[1]).resolves.toBe('read');
 await expect.poll(page, { timeout: 4000 }).toBe('Hello');
 const changed = { ...person, body: 'Hello, answered' };
 first(found([changed]));
 // The discarded read must ask again and say so, so the live view keeps waiting for the page instead of clearing.
 await expect(asked[0]).resolves.toBe('again');
 await expect.poll(() => answers.length, { timeout: 4000 }).toBeGreaterThan(0);
 answers.splice(0).forEach(answer => answer(found([changed])));
 await expect.poll(page, { timeout: 4000 }).toBe('Hello, answered');
});

test('a discarded read that no longer holds a drawn message asks again and removes it', async () => {
 const answers: ((response: Response) => void)[] = [];
 vi.stubGlobal('fetch', (url: string) => {
  if (String(url).includes('&intent=read')) return new Promise<Response>(resolve => answers.push(resolve));
  if (String(url).includes('&intent=usage')) return Promise.resolve(Response.json({}));
  return new Promise<Response>(() => {});
 });
 const screen = await render(<Harness/>);
 const page = () => document.querySelector('[data-page]')?.textContent ?? '';
 await expect.poll(() => answers.length, { timeout: 4000 }).toBeGreaterThan(0);
 answers.splice(0).forEach(answer => answer(found([person, reply])));
 await expect.poll(page, { timeout: 4000 }).toBe('Hello | Hi, Omar.');
 // Two newer reads; the later one draws both messages, then the earlier one answers with the reply removed (an /undo).
 await screen.getByRole('button', { name: 'Refresh' }).click();
 await screen.getByRole('button', { name: 'Refresh' }).click();
 await expect.poll(() => asked.length, { timeout: 4000 }).toBe(2);
 await expect.poll(() => answers.length, { timeout: 4000 }).toBe(2);
 const [first, second] = answers.splice(0);
 second(found([person, reply]));
 await expect(asked[1]).resolves.toBe('read');
 await expect.poll(page, { timeout: 4000 }).toBe('Hello | Hi, Omar.');
 first(found([person]));
 // The discarded snapshot is newer: it asks again, and the reply it no longer holds goes.
 await expect(asked[0]).resolves.toBe('again');
 await expect.poll(() => answers.length, { timeout: 4000 }).toBeGreaterThan(0);
 answers.splice(0).forEach(answer => answer(found([person])));
 await expect.poll(page, { timeout: 4000 }).toBe('Hello');
});

for (const state of ['unread', 'unreachable'] as const) test(`a discarded read that failed with ${state} answers again`, async () => {
 const answers: ((response: Response) => void)[] = [];
 vi.stubGlobal('fetch', (url: string) => {
  if (String(url).includes('&intent=read')) return new Promise<Response>(resolve => answers.push(resolve));
  if (String(url).includes('&intent=usage')) return Promise.resolve(Response.json({}));
  return new Promise<Response>(() => {});
 });
 const screen = await render(<Harness/>);
 const page = () => document.querySelector('[data-page]')?.textContent ?? '';
 await expect.poll(() => answers.length, { timeout: 4000 }).toBeGreaterThan(0);
 answers.splice(0).forEach(answer => answer(found([person])));
 await expect.poll(page, { timeout: 4000 }).toBe('Hello');
 await screen.getByRole('button', { name: 'Refresh' }).click();
 await screen.getByRole('button', { name: 'Refresh' }).click();
 await expect.poll(() => asked.length, { timeout: 4000 }).toBe(2);
 await expect.poll(() => answers.length, { timeout: 4000 }).toBe(2);
 const [first, second] = answers.splice(0);
 second(found([person]));
 await expect(asked[1]).resolves.toBe('read');
 // The older read failed: it says nothing of the session, so the wait asks again rather than taking it as read.
 first(Response.json({ state }));
 await expect(asked[0]).resolves.toBe('again');
});

// #1914: a cut forgets what this browser kept at once, so a reload before its own read lands draws none of the rows it
// took; a read that lands is remembered as before.
test('a cut forgets the kept page at once, before its own read lands', async () => {
 const answers: ((response: Response) => void)[] = [];
 vi.stubGlobal('fetch', (url: string) => {
  if (String(url).includes('&intent=read')) return new Promise<Response>(resolve => answers.push(resolve));
  if (String(url).includes('&intent=usage')) return Promise.resolve(Response.json({}));
  return new Promise<Response>(() => {});
 });
 const screen = await render(<Harness/>);
 const page = () => document.querySelector('[data-page]')?.textContent ?? '';
 const kept = 'gw-conversation:co-1:cv-refresh-order';
 await expect.poll(() => answers.length, { timeout: 4000 }).toBeGreaterThan(0);
 answers.splice(0).forEach(answer => answer(found([person, reply])));
 await expect.poll(page, { timeout: 4000 }).toBe('Hello | Hi, Omar.');
 expect(sessionStorage.getItem(kept)).toContain('Hi, Omar.');
 await screen.getByRole('button', { name: 'Cut' }).click();
 expect(sessionStorage.getItem(kept)).toBeNull();
 await expect.poll(() => answers.length, { timeout: 4000 }).toBeGreaterThan(0);
 answers.splice(0).forEach(answer => answer(found([person])));
 await expect.poll(page, { timeout: 4000 }).toBe('Hello');
 expect(sessionStorage.getItem(kept)).toContain('Hello');
});

// #1914 (CodeRabbit): a read left pending by an earlier mount must not write the kept page back after a later mount's
// cut forgot it, or a reload would draw the rows the cut took.
test('a read left pending by an earlier mount cannot restore what a cut forgot', async () => {
 const answers: ((response: Response) => void)[] = [];
 vi.stubGlobal('fetch', (url: string) => {
  if (String(url).includes('&intent=read')) return new Promise<Response>(resolve => answers.push(resolve));
  if (String(url).includes('&intent=usage')) return Promise.resolve(Response.json({}));
  return new Promise<Response>(() => {});
 });
 const kept = 'gw-conversation:co-1:cv-refresh-order';
 const visit = await render(<Harness/>);
 await expect.poll(() => answers.length, { timeout: 4000 }).toBeGreaterThan(0);
 await visit.unmount();
 // A later visit keeps a page, then cuts it; its own read is still out.
 const later = await render(<Harness/>);
 await expect.poll(() => answers.length, { timeout: 4000 }).toBeGreaterThan(1);
 const [earlier, current] = answers.splice(0);
 current(found([person, reply]));
 const page = () => document.querySelector('[data-page]')?.textContent ?? '';
 await expect.poll(page, { timeout: 4000 }).toBe('Hello | Hi, Omar.');
 await later.getByRole('button', { name: 'Cut' }).click();
 expect(sessionStorage.getItem(kept)).toBeNull();
 // The earlier visit's answer lands after the cut: it must not write back the rows the cut took.
 earlier(found([person, reply]));
 await new Promise(resolve => setTimeout(resolve, 50));
 expect(sessionStorage.getItem(kept)).toBeNull();
});

// #2211: a question whose answer sits before the oldest page the Conversation opens on is read when the person scrolls
// back. A newest read that lands afterwards (the sidebar's catch-up, a tab's return) holds the same Run's reply but not
// the row that asked the question: the reply's turn alone must not take the question out of the window the person read.
test('a newest page does not take away a question read from an older page of its own turn', async () => {
 const answers: ((response: Response) => void)[] = [];
 vi.stubGlobal('fetch', (url: string) => {
  if (String(url).includes('&intent=read')) return new Promise<Response>(resolve => answers.push(resolve));
  if (String(url).includes('&intent=usage')) return Promise.resolve(Response.json({}));
  return new Promise<Response>(() => {});
 });
 const screen = await render(<Harness/>);
 const page = () => document.querySelector('[data-page]')?.textContent ?? '';
 const kinds = () => document.querySelector('[data-kinds]')?.textContent ?? '';
 const turn = 'turn-1';
 const turnPerson = { ...person, turn };
 const turnReply = { ...reply, turn };
 const askedCard = { id: 3, author: 'agent' as const, author_name: 'Mona', body: '', created_at: '2026-06-10T09:40:00Z', turn, kind: 'asked' as const };
 await expect.poll(() => answers.length, { timeout: 4000 }).toBe(1);
 answers.shift()!(Response.json({ state: 'found', messages: [turnPerson, turnReply], nextOffset: 2, hasMore: true }));
 await expect.poll(page, { timeout: 4000 }).toBe('Hello | Hi, Omar.');
 // The scroll back reads the page before it: the question, answered before the reply the newest page holds.
 await screen.getByRole('button', { name: 'Older' }).click();
 await expect.poll(() => answers.length, { timeout: 4000 }).toBe(1);
 answers.shift()!(Response.json({ state: 'found', messages: [askedCard], nextOffset: 3, hasMore: false }));
 await expect.poll(kinds, { timeout: 4000 }).toBe('asked | msg | msg');
 // A newest read of the same page lands: the question stays where the person read it.
 await screen.getByRole('button', { name: 'Refresh' }).click();
 await expect.poll(() => answers.length, { timeout: 4000 }).toBe(1);
 answers.shift()!(found([turnPerson, turnReply]));
 await new Promise(resolve => setTimeout(resolve, 50));
 expect(kinds()).toBe('asked | msg | msg');
});
