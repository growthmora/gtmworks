import { afterEach, expect, test, vi } from 'vitest';
import { act, type ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import ConversationView, { EngineLoaded } from '@/app/c/[slug]/conversations/[id]/conversation';
import TeamChat from '@/app/c/[slug]/team/[agent]/team-chat';
import { ComposerPlaceProvider } from '@/app/composer-place';
import type { ConversationMessage, MessageFile } from '@/lib/conversations';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/chat', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/app/conversation-archive-actions', () => ({ archiveConversations: vi.fn(), markConversations: vi.fn(async () => ({ state: 'refused' })) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); sessionStorage.clear(); });

// #4534: an image a person sends is the image in its message from the press of Send, drawn from the browser's own copy before any
// answer, in a Team chat and in a private Conversation, and the stored message takes its place without the image being drawn
// again. The server is a script: `stored` is what a read of the chat holds, and a send is answered when the test says so.
const at = new Date(Date.now() - 60_000).toISOString();
const picture = async (name: string, width = 64) => {
 const canvas = Object.assign(document.createElement('canvas'), { width, height: 40 });
 const paint = canvas.getContext('2d')!; paint.fillStyle = '#3a7'; paint.fillRect(0, 0, width, 40);
 return new File([await new Promise<Blob>(resolve => canvas.toBlob(blob => resolve(blob!), 'image/png'))], name, { type: 'image/png' });
};
let opens = 0;
type Kind = 'a Team chat' | 'a private Conversation';
const draw = async (kind: Kind, stored: ConversationMessage[] = []) => {
 const held = { messages: stored, answer: () => {}, posts: 0, refs: undefined as string[] | undefined };
 const id = `cv-4534-${++opens}`;
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  const path = String(url);
  if (path.startsWith('/api/team-chat-live')) return new Promise<Response>(() => {});
  if (path.startsWith('/api/conversation-live?')) return Promise.resolve(new Response(`${JSON.stringify({ end: 'ended' })}\n`));
  if (path.startsWith('/api/conversation-references?')) return Promise.resolve(Response.json({ entries: [], tools: [] }));
  if (init?.method === 'POST') { held.posts += 1; return new Promise<Response>(resolve => { held.answer = () => resolve(Response.json(kind === 'a Team chat' ? { state: 'started', run: `run-${held.posts}`, refs: held.refs } : { conversation: id })); }); }
  if (path.includes('&intent=usage')) return Promise.resolve(Response.json({}));
  if (path.startsWith('/api/team-chat')) return Promise.resolve(Response.json({ messages: held.messages, writing: false, failedMessage: null, runEnd: null, more: false, nextOffset: held.messages.length }));
  return Promise.resolve(Response.json({ state: 'found', messages: held.messages, nextOffset: held.messages.length, hasMore: false }));
 });
 const conversation = { id, agent_id: null, agent_name: 'Mona', face: 'ag-1' };
 const record = { conversation, messages: [], usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false };
 const screen = await render(<div className="gw">{kind === 'a Team chat'
  ? <ComposerPlaceProvider place={{ company: 'co-1', owner: false, person: 'p-1' }}><TeamChat slug="rs-learning" company="co-1" agent={{ id, name: 'Mona' }} personName="Laila" writer writing={false} more={false} nextOffset={0} record={{ ...record, messages: stored }}/></ComposerPlaceProvider>
  : <ConversationView slug="rs-learning" agent={null} details={null} company="co-1" conversation={conversation} title="" writer><EngineLoaded initial={record} team={false}/></ConversationView>}</div>);
 const box = screen.getByRole('textbox', { name: 'Message', exact: true });
 const send = async (words: string, files: File[]) => {
  await userEvent.fill(box, words);
  const input = document.querySelector<HTMLInputElement>('input[type=file]')!; const carried = new DataTransfer(); files.forEach(file => carried.items.add(file));
  await act(async () => { input.files = carried.files; input.dispatchEvent(new Event('change', { bubbles: true })); });
  await expect.poll(() => document.querySelectorAll('.att').length).toBe(files.length);
  await userEvent.click(screen.getByRole('button', { name: 'Send', exact: true }));
 };
 return { held, send };
};
const turn = (words: string) => [...document.querySelectorAll('.turns > li.turn--user')].filter(each => each.textContent?.includes(words)).at(-1);
const images = (words: string) => [...turn(words)?.querySelectorAll<HTMLImageElement>('.msg-files .file-thumb img') ?? []];
// The message as each chat's own read gives it: a Team chat's file under its `@file:` name, a private image with no name.
const asStored = (kind: Kind, id: number, body: string, names: string[]): ConversationMessage => ({ id, author: 'person', author_name: kind === 'a Team chat' ? 'Laila' : '', body, created_at: at,
 files: names.map((name, n): MessageFile => kind === 'a Team chat' ? { id: n, name, ref: `@file:profiles/co-1/attachments/${name}`, key: `f${id}-${n}`, image: true } : { id: n, name: '', key: `i${id}-${n}`, image: true }) });
const kinds: Kind[] = ['a Team chat', 'a private Conversation'];

test.each(kinds)('in %s, a sent image is drawn at once, before any answer, and is the same image once the stored message is read', async kind => {
 const { held, send } = await draw(kind);
 await send('Our new shop', [await picture('front.png', 64), await picture('back.png', 32)]);
 await expect.poll(() => images('Our new shop').map(image => image.naturalWidth)).toEqual([64, 32]);
 expect(held.posts, 'the send is not answered yet').toBe(1);
 expect(turn('Our new shop')!.querySelector('.file-chip'), 'the image itself, not its name').toBeNull();
 const drawn = images('Our new shop'); const from = drawn.map(image => image.src);
 expect(drawn.map(image => image.closest('a')!.href), 'a press opens it').toEqual(from);
 // In whole pixels of the layout: a rect's fractions change with where the message stands.
 const sizes = (all: HTMLImageElement[]) => all.map(image => [image.offsetWidth, image.offsetHeight]);
 const size = sizes(drawn);
 // Every moment the message is without one of its images, from here to the stored message.
 const gaps: number[] = [];
 const watch = new MutationObserver(() => { const now = images('Our new shop'); if (now.length !== 2 || now.some((image, n) => image !== drawn[n] || image.src !== from[n])) gaps.push(now.length); });
 watch.observe(document.querySelector('.transcript')!, { subtree: true, childList: true, attributes: true });
 held.messages = [asStored(kind, 7, 'Our new shop', ['front.png', 'back-2.png'])];
 held.answer();
 await expect.poll(() => turn('Our new shop')?.querySelectorAll('[data-file]').length, { timeout: 8000 }).toBe(2);
 watch.disconnect();
 expect(gaps, 'drawn all along, from the same copy').toEqual([]);
 expect(sizes(images('Our new shop'))).toEqual(size);
 const letter = kind === 'a Team chat' ? 'f' : 'i';
 expect(images('Our new shop').map(image => new URL(image.closest('a')!.href).pathname.split('/').at(-1))).toEqual([`${letter}7-0`, `${letter}7-1`]);
});

test.each(kinds)('in %s, a stored image that cannot be read is its name, which still opens it', async kind => {
 await draw(kind, [asStored(kind, 9, 'Seen before', ['shop.png'])]);
 await expect.poll(() => turn('Seen before')).toBeTruthy();
 // The route gives nothing here, so the image fails: its name takes its place and still opens the route.
 await expect.poll(() => turn('Seen before')!.querySelector('a.file-chip')?.textContent, { timeout: 8000 }).toBe(kind === 'a Team chat' ? 'shop.png' : 'Image 1');
 expect(images('Seen before')).toHaveLength(0);
 expect(turn('Seen before')!.querySelector('a.file-chip')!.getAttribute('href')).toMatch(/\/[fi]9-0$/);
});

test('a file that is no image keeps its name in a Team chat, and opens by its key once stored', async () => {
 const { held, send } = await draw('a Team chat');
 await send('The numbers', [new File(['a,b'], 'week.csv', { type: 'text/csv' })]);
 await expect.poll(() => turn('The numbers')?.querySelector('.file-chip')?.textContent).toBe('week.csv');
 expect(turn('The numbers')!.querySelector('a.file-chip'), 'nothing to open yet').toBeNull();
 held.messages = [{ id: 8, author: 'person', author_name: 'Laila', body: 'The numbers', created_at: at, files: [{ id: 0, name: 'week.csv', ref: '@file:profiles/co-1/attachments/week.csv', key: 'f8-0' }] }];
 held.answer();
 await expect.poll(() => turn('The numbers')?.querySelector('a.file-chip')?.getAttribute('href'), { timeout: 8000 }).toMatch(/\/files\/team\/[^/]+\/f8-0$/);
 expect(turn('The numbers')!.querySelector('a.file-chip')!.getAttribute('download')).toBe('week.csv');
});

test('two images of one name sent one after the other are each drawn in their own message, though only the second was stored', async () => {
 const { held, send } = await draw('a Team chat');
 const ref = (name: string) => `@file:profiles/co-1/attachments/${name}`;
 const widths = () => [...document.querySelectorAll<HTMLImageElement>('.turns > li.turn--user .file-thumb img')].map(image => image.naturalWidth);
 held.refs = [ref('image.png')]; await send('', [await picture('image.png', 64)]); held.answer();
 await expect.poll(widths).toEqual([64]);
 held.refs = [ref('image-2.png')]; await send('', [await picture('image.png', 32)]); held.answer();
 await expect.poll(widths).toEqual([64, 32]);
 held.messages = [asStored('a Team chat', 11, '', ['image-2.png'])];
 await expect.poll(() => document.querySelectorAll('.turns > li.turn--user [data-file]').length, { timeout: 8000 }).toBe(1);
 expect(document.querySelector<HTMLImageElement>('.turns > li.turn--user [data-file="f11-0"] img')?.naturalWidth).toBe(32);
 expect(widths().sort((one, other) => one - other), 'the first is still on its way').toEqual([32, 64]);
});
