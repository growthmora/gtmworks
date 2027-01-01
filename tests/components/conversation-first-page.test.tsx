import { afterEach, expect, test, vi } from 'vitest';
import { Suspense, useState } from 'react';
import { render } from 'vitest-browser-react';
import type {} from '@vitest/browser-playwright';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';
import { engineKey, useEnginePage } from '@/app/conversation/engine-page';
import { FirstPreview } from '@/app/conversation/first-preview';
import { sentIntoNewChat } from '@/lib/arrivals';
import { handSent, takeSent } from '@/lib/sending';
import type { EngineRead } from '@/app/conversation/conversation-store';
import type { ConversationRecord } from '@/lib/conversation-frame';

// #3028: a private Conversation's newest page is read by the server as it draws the page and handed to the transcript, so the
// first messages are drawn with the page, not after the browser's code has run and asked for them. The browser still reads the
// session once it is running, and that read lands over the page the server drew.
afterEach(() => { vi.unstubAllGlobals(); sessionStorage.clear(); });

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

test('a server read that found the session holding no message is drawn empty at once, never as the placeholder', async () => {
 reads();
 await drawn(Promise.resolve(page([])));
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

// The page's HTML holds the server's messages, and the transcript takes their place once the page has hydrated. A reload
// keeps what this tab read before in its session storage: the transcript opened with the page draws the server's page,
// which is newer, while a chat reached inside the page (no HTML of its own) draws the kept read at once, as before.
const fulfilled = (read: EngineRead) => Object.assign(Promise.resolve(read), { status: 'fulfilled', value: read });
function Opened({ conversation, first }: { conversation: string, first: Promise<EngineRead> }) {
 const engine = useEnginePage('co-1', conversation, undefined, undefined, first);
 return <p data-page>{engine.page?.messages.map(message => message.body).join(' | ') ?? 'none'}</p>;
}
const opened = (conversation: string, first: Promise<EngineRead>) => <><Suspense fallback={<p data-page>waiting</p>}>
 <FirstPreview first={first}><Opened conversation={conversation} first={first}/></FirstPreview>
</Suspense></>;
const kept = (conversation: string) => sessionStorage.setItem(engineKey('co-1', conversation), JSON.stringify(page([person])));

// The Device app reads a Conversation again without its first messages, which its transcript has (#5791).
test('a page drawn again without its first messages keeps its transcript, and what is open in it', async () => {
 const first = fulfilled(page([person]));
 const at = (read?: Promise<EngineRead>) => <FirstPreview first={read}><details><summary>Steps</summary></details></FirstPreview>;
 const screen = await render(at(first));
 const steps = document.querySelector('details')!;
 steps.open = true;
 await screen.rerender(at());
 expect(document.querySelector('details')).toBe(steps);
 expect(steps.open).toBe(true);
});

test('the page the server read is kept for the next open of the Conversation', async () => {
 reads();
 const conversation = `cv-first-${crypto.randomUUID()}`;
 const first = fulfilled(page([person, reply]));
 await render(opened(conversation, first));
 await expect.poll(page$, { timeout: 4000 }).toBe('Hello | Hi, Omar.');
 const kept = JSON.parse(sessionStorage.getItem(engineKey('co-1', conversation)) ?? 'null');
 expect(kept).toEqual({ messages: [person, reply], nextOffset: 2, hasMore: false });
});

test('a reload draws the server\'s page in place of its HTML, not the older read this tab kept', async () => {
 reads();
 const conversation = `cv-first-${crypto.randomUUID()}`;
 kept(conversation);
 const first = fulfilled(page([person, reply]));
 const root = document.createElement('div');
 root.innerHTML = renderToString(opened(conversation, first));
 document.body.append(root);
 expect(root.textContent).toContain('Hi, Omar.');
 const errors: unknown[] = [];
 const hydrated = hydrateRoot(root, opened(conversation, first), { onRecoverableError: error => errors.push(error) });
 await expect.poll(() => root.querySelector('[data-page]')?.textContent, { timeout: 4000 }).toBe('Hello | Hi, Omar.');
 expect(errors, 'the browser\'s first draw is the server\'s HTML').toEqual([]);
 hydrated.unmount(); root.remove();
});

test('what a reply\'s Agent did is said in the server\'s first HTML, before the page\'s code runs', () => {
 const steps = { list: [
  { tool: 'web_search', preview: 'accounting courses Cairo', state: 'done' as const },
  { tool: 'read_file', preview: 'campaigns.csv', state: 'failed' as const, error: 'not found' },
 ], seconds: 41 };
 const replyWithSteps = { ...reply, body: 'Here is the plan.', steps };
 const root = document.createElement('div');
 root.innerHTML = renderToString(opened(`cv-first-${crypto.randomUUID()}`, fulfilled(page([person, replyWithSteps]))));
 expect(root.querySelector('.steps__toggle')?.textContent).toBe('Searched the web, read a file, 1 failed');
 expect(root.querySelector<HTMLElement>('.steps__list')?.hidden).toBe(true);
});

test('a chat reached inside the page draws the read this tab kept at once', async () => {
 reads();
 const conversation = `cv-first-${crypto.randomUUID()}`;
 kept(conversation);
 await render(opened(conversation, fulfilled(page([person, reply]))));
 expect(page$()).toBe('Hello');
});

// #3793: whether the transcript waits for the server's page is decided once, as it mounts. The page renders again later (its
// own read asked, a send taken from the new chat, a kept read forgotten by a cut), and a server read still out then must not
// put the placeholder over what is drawn: under a slow Engine that is what the disorderly run saw.
const pending = () => new Promise<EngineRead>(() => {});
function Waits({ conversation, first, tick }: { conversation: string, first: Promise<EngineRead>, tick: number }) {
 const engine = useEnginePage('co-1', conversation, undefined, undefined, first);
 return <p data-page data-tick={tick}>{engine.page?.messages.map(message => message.body).join(' | ') ?? 'none'}</p>;
}
const waits = (conversation: string, first: Promise<EngineRead>, tick = 0) => <Suspense fallback={<p data-page>waiting</p>}><Waits conversation={conversation} first={first} tick={tick}/></Suspense>;

test('a chat just started here stays drawn when its send is taken while the server\'s read is still out', async () => {
 const answers = reads();
 const conversation = `cv-first-${crypto.randomUUID()}`;
 sentIntoNewChat(conversation);
 handSent(conversation, { key: 'send-1', body: 'Hello' });
 const first = pending();
 const screen = await render(waits(conversation, first));
 expect(page$()).toBe('');
 // The transcript takes the send as it mounts (app/conversation/transcript.tsx), and the page renders again.
 takeSent(conversation);
 await screen.rerender(waits(conversation, first, 1));
 await expect.poll(() => document.querySelector('[data-page]')?.getAttribute('data-tick') ?? 'waiting', { timeout: 4000 }).toBe('1');
 expect(page$()).toBe('');
 await expect.poll(() => answers.length, { timeout: 4000 }).toBeGreaterThan(0);
 for (const answer of answers.splice(0)) answer(Response.json(page([person])));
 await expect.poll(page$, { timeout: 4000 }).toBe('Hello');
});

test('a chat reached inside the page stays drawn when its kept read goes while the server\'s read is still out', async () => {
 reads();
 const conversation = `cv-first-${crypto.randomUUID()}`;
 kept(conversation);
 const first = pending();
 const screen = await render(waits(conversation, first));
 expect(page$()).toBe('Hello');
 // A cut forgets the kept read (engine-page.ts `forgetPage`), and the page renders again.
 sessionStorage.removeItem(engineKey('co-1', conversation));
 await screen.rerender(waits(conversation, first, 1));
 await expect.poll(() => document.querySelector('[data-page]')?.getAttribute('data-tick') ?? 'waiting', { timeout: 4000 }).toBe('1');
 expect(page$()).toBe('Hello');
});

// #4165: the page's first HTML lays out each paragraph in its main language and isolates the other script's runs, as the
// transcript does once hydrated.
test('a reply in the server\'s first HTML reads right to left in its own words and isolates a Latin name and inline code', () => {
 const arabic = '«Docs Desk» بيرد على أسئلة العملاء من المعرفة الموجودة في الشركة، ويراجع كل إجابة قبل أن يرسلها.';
 const english = 'Plan the launch week and write the emails.';
 const root = document.createElement('div');
 root.innerHTML = renderToString(opened(`cv-first-${crypto.randomUUID()}`, fulfilled(page([
  { ...person, body: '«Docs Desk» راجع الطلب ده' },
  { ...reply, body: [arabic, english].join('\n\n') },
 ]))));
 const user = root.querySelector<HTMLElement>('.bubble--user')!;
 expect([user.getAttribute('dir'), user.querySelector('bdi')?.textContent]).toEqual(['rtl', 'Docs Desk']);
 const bubble = root.querySelector<HTMLElement>('.bubble--agent')!;
 expect(bubble.getAttribute('dir')).toBe('rtl');
 const paragraphs = [...bubble.querySelectorAll<HTMLElement>('p')];
 expect(paragraphs.map(paragraph => paragraph.getAttribute('dir'))).toEqual(['rtl', 'ltr']);
 expect([...paragraphs[0].querySelectorAll('bdi')].map(one => [one.textContent, one.getAttribute('dir')])).toEqual([['Docs Desk', 'ltr']]);
});
