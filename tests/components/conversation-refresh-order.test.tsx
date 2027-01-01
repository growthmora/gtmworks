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
  <button type="button" onClick={() => { asked.push(engine.tryAgain()); }}>Try again</button>
  <button type="button" onClick={() => { asked.push(engine.cut()); }}>Cut</button>
  <button type="button" onClick={() => { asked.push(engine.more()); }}>Older</button>
  <p data-page>{engine.page?.messages.map(message => message.body).join(' | ') ?? 'none'}</p>
  <p data-failed>{String(engine.failed)}</p>
  <p data-answered>{String(engine.answered)}</p>
  <p data-kinds>{engine.page?.messages.map(message => message.kind ?? 'msg').join(' | ') ?? 'none'}</p>
  <p data-cards>{engine.page?.messages.flatMap(message => (message.cards ?? []).map(card => `${message.stopped ? 'stopped' : 'asked'}:${card.kind === 'reply' ? card.card.id : 'made'}`)).join(' | ') ?? 'none'}</p>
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

// land while that read is out (the sidebar's catch-up read, or a tab's refresh): it must not replace the window, or the
// older page lands before a window the person never saw and the page before theirs is still missing.
test('a newest page that shares nothing with the drawn one does not replace it while an older page is read', async () => {
 const answers: ((response: Response) => void)[] = [];
 vi.stubGlobal('fetch', (url: string) => {
  if (String(url).includes('&intent=read')) return new Promise<Response>(resolve => answers.push(resolve));
  if (String(url).includes('&intent=usage')) return Promise.resolve(Response.json({}));
  return new Promise<Response>(() => {});
 });
 const screen = await render(<Harness/>);
 const page = () => document.querySelector('[data-page]')?.textContent ?? '';
 await expect.poll(() => answers.length, { timeout: 4000 }).toBe(1);
 answers.shift()!(Response.json({ state: 'found', messages: [person, reply], nextOffset: 2, hasMore: true }));
 await expect.poll(page, { timeout: 4000 }).toBe('Hello | Hi, Omar.');
 // The scroll back asks for the page before what is drawn, and its answer is still out.
 await screen.getByRole('button', { name: 'Older' }).click();
 await expect.poll(() => answers.length, { timeout: 4000 }).toBe(1);
 // A read of the newest page finds more than a page of new messages: nothing of it is drawn here.
 await screen.getByRole('button', { name: 'Refresh' }).click();
 await expect.poll(() => answers.length, { timeout: 4000 }).toBe(2);
 const [older, newest] = answers.splice(0);
 newest(found([{ ...person, id: 3, body: 'Newer' }, { ...reply, id: 4, body: 'Newer, answered' }]));
 await new Promise(resolve => setTimeout(resolve, 50));
 expect(page()).toBe('Hello | Hi, Omar.');
 // The older page is drawn before the window the person was reading; the newest page waits for a later read.
 older(Response.json({ state: 'found', messages: [
  { ...person, id: 5, body: 'Before', created_at: '2026-06-10T09:40:00Z' },
  { ...reply, id: 6, body: 'Before, answered', created_at: '2026-06-10T09:40:00Z' }], nextOffset: 4, hasMore: true }));
 await expect.poll(page, { timeout: 4000 }).toBe('Before | Before, answered | Hello | Hi, Omar.');
});

// #2208 (CodeRabbit): a tab that comes back is a read nothing else asks for, so one held while an older page is read must
// be asked again once that read has landed, rather than dropped with the person left on a stale window.
test('a tab return whose read waits for an older page asks again and draws the newest page', async () => {
 const answers: ((response: Response) => void)[] = [];
 vi.stubGlobal('fetch', (url: string) => {
  if (String(url).includes('&intent=read')) return new Promise<Response>(resolve => answers.push(resolve));
  if (String(url).includes('&intent=usage')) return Promise.resolve(Response.json({}));
  return new Promise<Response>(() => {});
 });
 const screen = await render(<Harness/>);
 const page = () => document.querySelector('[data-page]')?.textContent ?? '';
 await expect.poll(() => answers.length, { timeout: 4000 }).toBe(1);
 answers.shift()!(Response.json({ state: 'found', messages: [person, reply], nextOffset: 2, hasMore: true }));
 await expect.poll(page, { timeout: 4000 }).toBe('Hello | Hi, Omar.');
 await screen.getByRole('button', { name: 'Older' }).click();
 // The person scrolls back, and the read of the page before theirs is still out.
 await new Promise(resolve => setTimeout(resolve, 1100));
 window.dispatchEvent(new Event('focus'));
 await expect.poll(() => answers.length, { timeout: 4000 }).toBe(2);
 const [older, newest] = answers.splice(0);
 newest(found([{ ...person, id: 3, body: 'Newer' }, { ...reply, id: 4, body: 'Newer, answered' }]));
 await new Promise(resolve => setTimeout(resolve, 50));
 // The newest page waits for the older one; the person's page is drawn before their window.
 older(Response.json({ state: 'found', messages: [
  { ...person, id: 5, body: 'Before', created_at: '2026-06-10T09:40:00Z' },
  { ...reply, id: 6, body: 'Before, answered', created_at: '2026-06-10T09:40:00Z' }], nextOffset: 4, hasMore: true }));
 await expect.poll(page, { timeout: 4000 }).toBe('Before | Before, answered | Hello | Hi, Omar.');
 // The return's read is asked again, and the newest page is drawn then.
 await expect.poll(() => answers.length, { timeout: 4000 }).toBe(1);
 answers.shift()!(found([{ ...person, id: 3, body: 'Newer' }, { ...reply, id: 4, body: 'Newer, answered' }]));
 await expect.poll(page, { timeout: 4000 }).toBe('Newer | Newer, answered');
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

// #2373: a Run that stopped while a question it asked sat older than the newest page draws that question in the stopped
// row, which reads its Turn from the page before as well. The older page the person scrolls back to carries the same
// question as an asked card of its own: the two are one question, drawn once.
const question = (id: number, state: 'open' | 'closed' = 'closed') => ({ kind: 'reply' as const, card: { id, kind: 'question' as const, title: 'Which one?', question: 'Which one?', choices: [], multiple: false, state } });
async function scrolledBack(stopRow: boolean, beside: { missed?: string[] } = {}) {
 const asking = question(7, stopRow ? 'closed' : 'open');
 const answers: ((response: Response) => void)[] = [];
 vi.stubGlobal('fetch', (url: string) => {
  if (String(url).includes('&intent=read')) return new Promise<Response>(resolve => answers.push(resolve));
  if (String(url).includes('&intent=usage')) return Promise.resolve(Response.json({}));
  return new Promise<Response>(() => {});
 });
 const screen = await render(<Harness/>);
 const cards = () => document.querySelector('[data-cards]')?.textContent ?? '';
 const turn = 'turn-1';
 const newest = stopRow
  ? [{ ...person, turn }, { ...reply, turn, body: '', stopped: true as const, cards: [question(7)] }]
  : [{ ...person, turn }, { ...reply, turn }];
 await expect.poll(() => answers.length, { timeout: 4000 }).toBe(1);
 answers.shift()!(Response.json({ state: 'found', messages: newest, nextOffset: 2, hasMore: true }));
 await expect.poll(() => document.querySelector('[data-page]')?.textContent, { timeout: 4000 }).toBe(stopRow ? 'Hello | ' : 'Hello | Hi, Omar.');
 await screen.getByRole('button', { name: 'Older' }).click();
 await expect.poll(() => answers.length, { timeout: 4000 }).toBe(1);
 answers.shift()!(Response.json({ state: 'found', messages: [{ id: 7, author: 'agent', author_name: 'Mona', body: '', created_at: '2026-06-10T09:40:00Z', turn, kind: 'asked', cards: [asking], ...beside }], nextOffset: 3, hasMore: !!stopRow && !beside.missed }));
 // The older page lands: a row left with nothing to draw is gone, so the wait is on the read, not on a kind.
 await new Promise(resolve => setTimeout(resolve, 100));
 return { cards, answers, screen, asking };
}
test('a stopped Turn draws its question once when the page before holds the row that asked it', async () => {
 const { cards } = await scrolledBack(true);
 expect(cards()).toBe('stopped:7');
});
test('a question of a Turn that was not stopped is drawn once where it was asked, open as before', async () => {
 const { cards, asking } = await scrolledBack(false);
 expect(cards()).toBe('asked:7');
 expect(asking.card.state).toBe('open');
});
test('a stopped row a newest read brings after the older page was read does not draw the question twice either', async () => {
 const { cards, answers, screen } = await scrolledBack(false);
 const turn = 'turn-1';
 await screen.getByRole('button', { name: 'Refresh' }).click();
 await expect.poll(() => answers.length, { timeout: 4000 }).toBe(1);
 answers.shift()!(found([{ ...person, turn }, { ...reply, turn, body: '', stopped: true as const, cards: [question(7)] }]));
 await expect.poll(() => document.querySelector('[data-page]')?.textContent, { timeout: 4000 }).toContain('Hello | ');
 await new Promise(resolve => setTimeout(resolve, 50));
 expect(cards()).toBe('stopped:7');
});
test('an asked row that still holds a missing-file note stays when its question is drawn in the stopped row', async () => {
 const { cards, answers } = await scrolledBack(true, { missed: ['brief.pdf'] });
 expect(cards()).toBe('stopped:7');
 expect(document.querySelector('[data-kinds]')?.textContent).toBe('asked | msg | msg');
 expect(answers.length).toBe(0);
});
test('an older page that holds only a copy of a stopped Turn\'s question is followed by the page before it', async () => {
 const { cards, answers } = await scrolledBack(true);
 // The copy draws nothing, so the read goes on by itself to the page before it.
 await expect.poll(() => answers.length, { timeout: 4000 }).toBe(1);
 answers.shift()!(Response.json({ state: 'found', messages: [{ ...person, id: 5, body: 'Before', created_at: '2026-06-10T09:30:00Z' }], nextOffset: 4, hasMore: false }));
 await expect.poll(() => document.querySelector('[data-page]')?.textContent, { timeout: 4000 }).toBe('Before | Hello | ');
 expect(cards()).toBe('stopped:7');
});

test('a newest read that failed is no answer of the chat, and the next that reads the session is', async () => {
 const answers: ((response: Response) => void)[] = [];
 vi.stubGlobal('fetch', (url: string) => {
  if (String(url).includes('&intent=read')) return new Promise<Response>(resolve => answers.push(resolve));
  if (String(url).includes('&intent=usage')) return Promise.resolve(Response.json({}));
  return new Promise<Response>(() => {});
 });
 const screen = await render(<Harness/>);
 const answered = () => document.querySelector('[data-answered]')?.textContent;
 await expect.poll(() => answers.length, { timeout: 4000 }).toBeGreaterThan(0);
 for (const answer of answers.splice(0)) answer(Response.json({ state: 'unreachable' }));
 await screen.getByRole('button', { name: 'Refresh' }).click();
 await expect.poll(() => answers.length, { timeout: 4000 }).toBe(1);
 expect(answered()).toBe('false');
 answers.shift()!(found([person, reply]));
 await Promise.all(asked);
 await expect.poll(answered, { timeout: 4000 }).toBe('true');
});

// #5826: a page's opening read that failed is asked again by one chain of reads, which a tab that comes back begins anew.
test('an opening read that failed is asked again until one lands, and a tab that comes back takes that chain\'s place', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
 try {
  let reads = 0; let silent = true;
  vi.stubGlobal('fetch', async (url: string) => {
   if (!String(url).includes('&intent=read')) return Response.json({});
   reads += 1; return silent ? Response.json({ state: 'unreachable' }) : found([person, reply]);
  });
  await render(<Harness/>);
  const after = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); await new Promise<void>(done => { const { port1, port2 } = new MessageChannel(); port1.onmessage = () => done(); port2.postMessage(null); }); return reads; };
  expect(await after(0)).toBe(1);
  expect(await after(1000)).toBe(2);
  // The next of this chain is 2 s on. The tab comes back 1 s on: its read, then 1 s, 2 s and 4 s after, and none of the first chain's.
  await after(1000); window.dispatchEvent(new Event('focus'));
  expect(await after(0)).toBe(3);
  expect([await after(1000), await after(1000), await after(1000), await after(3900)]).toEqual([4, 4, 5, 5]);
  silent = false;
  expect(await after(100)).toBe(6);
  await expect.poll(() => document.querySelector('[data-page]')?.textContent).toBe('Hello | Hi, Omar.');
  expect(await after(60_000)).toBe(6);
 } finally { vi.useRealTimers(); }
});

test('a press on Try again that fails is told at once, and a read the page asked for by itself is not (#5826)', async () => {
 let state = 'found';
 vi.stubGlobal('fetch', async (url: string) => String(url).includes('&intent=read') ? state === 'found' ? found([person, reply]) : Response.json({ state }) : Response.json({}));
 const screen = await render(<Harness/>);
 const failed = () => document.querySelector('[data-failed]')?.textContent;
 await expect.poll(() => document.querySelector('[data-answered]')?.textContent, { timeout: 4000 }).toBe('true');
 state = 'unread';
 await screen.getByRole('button', { name: 'Refresh' }).click();
 await Promise.all(asked);
 expect(failed()).toBe('false');
 await screen.getByRole('button', { name: 'Try again' }).click();
 await expect.poll(failed, { timeout: 4000 }).toBe('true');
});
