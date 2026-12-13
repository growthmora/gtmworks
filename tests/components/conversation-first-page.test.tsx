import { afterEach, expect, test, vi } from 'vitest';
import { Suspense, useState } from 'react';
import { render } from 'vitest-browser-react';
import type {} from '@vitest/browser-playwright';
import { useEnginePage } from '@/app/conversation/engine-page';
import type { EngineRead } from '@/app/conversation/conversation-store';
import type { ConversationRecord } from '@/lib/conversation-frame';

// #3028: a private Conversation's newest page is read by the server as it draws the page and handed to the transcript, so the
// first messages are drawn with the page, not after the browser's code has run and asked for them. The browser still reads the
// session once it is running, and that read lands over the page the server drew.
afterEach(() => vi.unstubAllGlobals());

function Harness({ first }: { first?: Promise<EngineRead> }) {
 const [conversation] = useState(() => `cv-first-${crypto.randomUUID()}`);
 const engine = useEnginePage('co-1', conversation, undefined, undefined, first);
 return <p data-page>{engine.page?.messages.map(message => message.body).join(' | ') ?? 'none'}</p>;
}
const drawn = (first?: Promise<EngineRead>) => render(<Suspense fallback={<p data-page>waiting</p>}><Harness first={first}/></Suspense>);

const at = '2026-06-10T09:41:00Z';
const person = { id: 1, author: 'person' as const, author_name: 'Omar', body: 'Hello', created_at: at };
const reply = { id: 2, author: 'agent' as const, author_name: 'Mona', body: 'Hi, Omar.', created_at: at };
const later = { id: 3, author: 'agent' as const, author_name: 'Mona', body: 'One more thing.', created_at: at };
const page = (messages: ConversationRecord['messages']) => ({ state: 'found' as const, messages, nextOffset: messages.length, hasMore: false });
const page$ = () => document.querySelector('[data-page]')?.textContent ?? '';
// The browser's own read: held until a test answers it.
function reads() {
 const answers: ((response: Response) => void)[] = [];
 vi.stubGlobal('fetch', (url: string) => {
  if (String(url).includes('&intent=read')) return new Promise<Response>(resolve => answers.push(resolve));
  if (String(url).includes('&intent=usage')) return Promise.resolve(Response.json({}));
  return new Promise<Response>(() => {});
 });
 return answers;
}

test('the page the server read is drawn before the browser\'s own read answers', async () => {
 const answers = reads();
 await drawn(Promise.resolve(page([person, reply])));
 await expect.poll(page$, { timeout: 4000 }).toBe('Hello | Hi, Omar.');
 // The browser asks all the same, and what it reads lands over the server's page.
 await expect.poll(() => answers.length, { timeout: 4000 }).toBeGreaterThan(0);
 for (const answer of answers.splice(0)) answer(Response.json(page([person, reply, later])));
 await expect.poll(page$, { timeout: 4000 }).toBe('Hello | Hi, Omar. | One more thing.');
});

test('a Conversation the server found empty is drawn empty at once, never as the placeholder', async () => {
 reads();
 await drawn(Promise.resolve({ state: 'none' }));
 await expect.poll(page$, { timeout: 4000 }).toBe('');
});

test('a server read that failed draws nothing of its own: the browser\'s read draws the page', async () => {
 const answers = reads();
 await drawn(Promise.resolve({ state: 'unread' }));
 await expect.poll(page$, { timeout: 4000 }).toBe('none');
 await expect.poll(() => answers.length, { timeout: 4000 }).toBeGreaterThan(0);
 for (const answer of answers.splice(0)) answer(Response.json(page([person])));
 await expect.poll(page$, { timeout: 4000 }).toBe('Hello');
});

test('without a server read the page waits for the browser\'s own, as before', async () => {
 const answers = reads();
 await drawn();
 await expect.poll(() => answers.length, { timeout: 4000 }).toBeGreaterThan(0);
 expect(page$()).toBe('none');
 for (const answer of answers.splice(0)) answer(Response.json(page([person, reply])));
 await expect.poll(page$, { timeout: 4000 }).toBe('Hello | Hi, Omar.');
});
