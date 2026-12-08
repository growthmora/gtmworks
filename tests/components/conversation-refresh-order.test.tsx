import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import type {} from '@vitest/browser-playwright';
import { useEnginePage } from '@/app/conversation/engine-page';
import type { ConversationRecord } from '@/lib/conversation-frame';

// #1699 review: the sidebar's Turn-start read can be answered after the read that follows the Turn's end. Its older
// page, which has the person's message but not the reply, must not take the reply back.
afterEach(() => vi.unstubAllGlobals());

function Harness() {
 const engine = useEnginePage('co-1', 'cv-refresh-order');
 return <div>
  <button type="button" onClick={() => void engine.refresh()}>Refresh</button>
  <p data-page>{engine.page?.messages.map(message => message.body).join(' | ') ?? 'none'}</p>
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
 // Discarding the earlier answer must ask again, and that read draws the reply it held.
 await expect.poll(() => answers.length, { timeout: 4000 }).toBeGreaterThan(0);
 for (const answer of answers.splice(0)) answer(found([person, reply]));
 await expect.poll(page, { timeout: 4000 }).toBe('Hello | Hi, Omar.');
});
