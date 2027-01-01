import { afterEach, expect, test, vi, onTestFinished } from 'vitest';
import { act, Suspense, use, type ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { cdp, commands } from 'vitest/browser';
import { ToastHost } from '@/app/toast';
import type {} from '@vitest/browser-playwright';
import ConversationView, { EngineLoaded } from '@/app/c/[slug]/conversations/[id]/conversation';
import { handSent } from '@/lib/sending';
import { SidebarLive } from '@/app/sidebar-live';
import type { ConversationRecord } from '@/lib/conversation-frame';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';
import { readsApart } from './reads-apart';
// The line under the transcript (#646); the box's own status line, which says a linked chat (#1505), is another.
const liveLine=()=>document.querySelector('li[data-live] .steps [role="status"]');

// #756: a sent message is drawn in the transcript the moment its person presses Send, with its text and its files, before
// the send is answered, and the line under the transcript reads "Thinking" from then; a refused send takes the message
// back to the box with its error; the message the Engine's session holds, once read after its Run, takes the drawn
// one's place, once and without rising in again.
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/chat', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/app/conversation-archive-actions', () => ({ archiveConversations: vi.fn(), markConversations: vi.fn(async () => ({ state: 'refused' })) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
const reducedMotion = (on: boolean) => cdp().send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: on ? 'reduce' : 'no-preference' }] });
afterEach(async () => { vi.unstubAllGlobals(); await reducedMotion(false); });

const never = () => new Promise<Response>(() => {});
const found = (messages: ConversationRecord['messages']) => Response.json({ state: 'found', messages, nextOffset: messages.length, hasMore: false });
// The send (a POST) is answered by `post`, each read of the session's messages by `read`, and the open Run's live read
// (#876) ends at once when `ends`, else it waits for ever.
const routes = ({ post, read = never, ends = false }: { post: (init: RequestInit) => Promise<Response>, read?: () => Promise<Response>, ends?: boolean }) => {
 const posts: RequestInit[] = [];
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  // A word that starts with "@" asks the reference picker for the Agent's folder (#1501): it holds nothing here.
  if (String(url).startsWith('/api/conversation-references?')) return Promise.resolve(Response.json({ entries: [], tools: [] }));
  if (String(url).startsWith('/api/conversation-live?')) return ends ? Promise.resolve(new Response(`${JSON.stringify({ end: 'ended' })}\n`)) : never();
  if (init?.method === 'POST') { posts.push(init); return post(init); }
  if (String(url).includes('&intent=usage')) return Promise.resolve(Response.json({}));
  return read();
 });
 return posts;
};

const at = '2026-06-10T09:41:00Z';
const before = { id: 1, author: 'person' as const, author_name: 'Omar', body: 'Hello', created_at: at };
const hello = { id: 2, author: 'agent' as const, author_name: 'Mona', body: 'Hi, Omar.', created_at: at };
// Each test opens a Conversation of its own: the page keeps the last read of a Conversation in this browser.
let opens = 0;
const talk = (messages: ConversationRecord['messages'], more: Partial<ConversationRecord> = {}): ConversationRecord => ({
 conversation: { id: `cv-2-${++opens}`, agent_id: null, agent_name: 'Mona', face: 'c-2' }, messages, usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false, ...more,
});
// The page draws the Conversation's frame at once and reads its messages from the Engine's session (#875): unless the
// test answers the read itself, the session holds the record's messages.
const conversation = (initial: ConversationRecord) => render(<div className="gw"><>
 <ConversationView slug="pq-learning" agent={null} details={null} company="co-1" conversation={initial.conversation} title="" writer><EngineLoaded initial={{ ...initial, messages: [] }} team={false}/></ConversationView></></div>);
const session = (messages: ConversationRecord['messages']) => async () => found(messages);
const userTurns = () => [...document.querySelectorAll('.turns > li.turn--user')];
const turnOf = (text: string) => userTurns().filter(turn => turn.textContent?.includes(text));
const image = (name: string) => new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], name, { type: 'image/png' });
const pick = async (files: File[]) => {
 const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
 const carried = new DataTransfer(); files.forEach(file => carried.items.add(file));
 await act(async () => { input.files = carried.files; input.dispatchEvent(new Event('change', { bubbles: true })); });
};

test.each([
 ['en', 'Message', 'Send', 'Thinking'],
] as const)('in the %s interface, with a send that is never answered, the message and its file are in the transcript and the line reads "Thinking"', async (language, label, send, thinking) => {
 const posts = routes({ post: never, read: session([before, hello]) });
 const screen = await conversation(talk([before, hello]));
 const box = screen.getByRole('textbox', { name: label, exact: true });
 await box.fill('Plan the December campaign');
 await pick([image('brief.png')]);
 await screen.getByRole('button', { name: send, exact: true }).click();
 await expect.poll(() => turnOf('Plan the December campaign').length).toBe(1);
 expect(posts).toHaveLength(1);
 const [sent] = turnOf('Plan the December campaign');
 expect(sent.getAttribute('data-kind')).toBe('sending');
 expect(sent.getAttribute('aria-busy'), 'marked as sending until the send is answered').toBe('true');
 expect(sent.classList.contains('is-sending')).toBe(true);
 // The image itself (#4534); these bytes are no image a browser can draw, so its name takes its place.
 await expect.poll(() => sent.querySelector('.msg-files')?.textContent).toBe('brief.png');
 expect(userTurns().at(-1), 'after everything already said').toBe(sent);
 await expect.poll(()=>liveLine()?.textContent).toContain(thinking);
 expect(document.querySelector('.thinking'), 'not the "is working on a reply" line').toBeNull();
 // The box let the message go; the composer has no chip left.
 await expect.element(box).toHaveValue('');
 expect(document.querySelector('.composer__files')).toBeNull();
});

test('a refused send takes the drawn message out, puts its words and file back in the box, and says why', async () => {
 routes({ post: async () => Response.json({ error: 'conversationFailed' }, { status: 502 }), read: session([before, hello]) });
 const screen = await conversation(talk([before, hello]));
 const box = screen.getByRole('textbox', { name: 'Message', exact: true });
 await box.fill('Plan the December campaign');
 await pick([image('brief.png')]);
 await screen.getByRole('button', { name: 'Send', exact: true }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Could not send the message. Try again.');
 expect(turnOf('Plan the December campaign')).toHaveLength(0);
 await expect.element(box).toHaveValue('Plan the December campaign');
 expect(document.querySelector('.att-row [data-tile^="f:"]')?.textContent).toContain('brief.png');
 expect(liveLine(), 'nothing works').toBeNull();
});

// #1632: words whose last line would read back as an image attached to the message are refused by the send; the box
// says why in the person's language and keeps the words as they were, and no message is drawn.
test.each([
 ['en', 'Message', 'Send', 'Not sent: the last line reads like an attached image. Change it and send again.'],
] as const)('in the %s interface, words ending in an image marker are refused with their own line and stay in the box', async (language, label, send, line) => {
 const posts = routes({ post: async () => Response.json({ error: 'conversationImageMarkerRefused' }, { status: 400 }), read: session([before, hello]) });
 const screen = await conversation(talk([before, hello]));
 const box = screen.getByRole('textbox', { name: label, exact: true });
 const words = 'Whose is this?\n@image:/opt/data/profiles/co-1/images/upload_ab12cd.png';
 await box.fill(words);
 await screen.getByRole('button', { name: send, exact: true }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent(line);
 expect(posts).toHaveLength(1);
 await expect.element(box).toHaveValue(words);
 expect(turnOf('Whose is this?')).toHaveLength(0);
});

test('the message the session holds takes the drawn one\'s place once read: one bubble, in the same place, no second rise', async () => {
 const stored = { id: 3, author: 'person' as const, author_name: 'Omar', body: 'Plan the December campaign', created_at: at };
 let answer: (response: Response) => void = () => {};
 // The session holds the message and its reply once the send is answered; a read before that (the page's first, or one
 // a tab that comes back asks for) holds neither.
 let held = false;
 const after = [before, hello, stored, { id: 4, author: 'agent' as const, author_name: 'Mona', body: 'Here is the plan.', created_at: at }];
 routes({ post: () => new Promise<Response>(resolve => { answer = response => { held = true; resolve(response); }; }), read: async () => found(held ? after : [before, hello]), ends: true });
 const screen = await conversation(talk([before, hello]));
 await expect.element(screen.getByText('Hi, Omar.')).toBeVisible();
 await screen.getByRole('textbox', { name: 'Message', exact: true }).fill('Plan the December campaign');
 await screen.getByRole('button', { name: 'Send', exact: true }).click();
 await expect.poll(() => turnOf('Plan the December campaign').length).toBe(1);
 const [drawn] = turnOf('Plan the December campaign');
 expect(drawn.classList.contains('msg-in'), 'the message rises in as it is sent').toBe(true);
 const risen = drawn.getAnimations()[0];
 answer(Response.json({ conversation: 'cv-2' }));
 // Answered: no longer marked as sending.
 await expect.poll(() => turnOf('Plan the December campaign')[0]?.getAttribute('aria-busy')).toBeNull();
 expect(turnOf('Plan the December campaign')[0]?.classList.contains('is-sending')).toBe(false);
 await expect.poll(() => turnOf('Plan the December campaign')[0]?.getAttribute('data-kind'), { timeout: 4000 }).toBeNull();
 const [kept] = turnOf('Plan the December campaign');
 expect(turnOf('Plan the December campaign'), 'drawn once').toHaveLength(1);
 expect(kept, 'the stored message is the drawn one, kept in its place (#1072)').toBe(drawn);
 expect(kept.getAnimations().filter(animation => animation !== risen && (animation as CSSAnimation).animationName === 'gw-rise'), 'and does not rise in again').toEqual([]);
 expect(userTurns().indexOf(kept), 'in the same place').toBe(1);
 await expect.element(screen.getByText('Here is the plan.'), { timeout: 4000 }).toBeVisible();
 expect(turnOf('Plan the December campaign')).toHaveLength(1);
});

test('with reduced motion the drawn message keeps the rule every message has: no time to its rise', async () => {
 await reducedMotion(true);
 routes({ post: never, read: session([before, hello]) });
 const screen = await conversation(talk([before, hello]));
 await screen.getByRole('textbox', { name: 'Message', exact: true }).fill('Plan the December campaign');
 await screen.getByRole('button', { name: 'Send', exact: true }).click();
 await expect.poll(() => turnOf('Plan the December campaign').length).toBe(1);
 // globals.css: under reduced motion every animation lasts no time.
 expect(getComputedStyle(turnOf('Plan the December campaign')[0]).animationDuration).toBe('0s');
});

// #1101, a race the merge queue met: the page still follows the Conversation after a reply, so the Run a send starts can
// fail and its end reach the page before the send is answered with that Run's id. The end is that send's all the same:
// once the answer names the Run, the message is kept as the person's and the line says why the Agent could not reply.
test('a Run that fails before its send is answered still ends its message, and the line says why', async () => {
 let write!: (line: object) => void; let close!: () => void;
 const held = new ReadableStream<Uint8Array>({ start(controller) {
  write = line => controller.enqueue(new TextEncoder().encode(`${JSON.stringify(line)}\n`));
  close = () => controller.close();
 } });
 // The page opens on a Run that ended well, then follows the next one the Conversation holds (`held`), then finds none.
 const reads: (string | ReadableStream<Uint8Array>)[] = [`${JSON.stringify({ end: 'ended', run: 'run_1' })}\n`, held];
 let answer: (response: Response) => void = () => {};
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  if (String(url).startsWith('/api/conversation-live?')) return Promise.resolve(new Response(reads.shift() ?? `${JSON.stringify({ end: 'none' })}\n`));
  if (init?.method === 'POST') return new Promise<Response>(resolve => { answer = resolve; });
  if (String(url).includes('&intent=usage')) return Promise.resolve(Response.json({}));
  return Promise.resolve(found([before, hello]));
 });
 const initial = talk([before, hello]);
 const screen = await render(<div className="gw"><>
  <ConversationView slug="pq-learning" agent={null} details={null} company="co-1" conversation={initial.conversation} title="" writer><EngineLoaded initial={{ ...initial, messages: [] }} team={false} open/></ConversationView></></div>);
 await expect.element(screen.getByText('Hi, Omar.')).toBeVisible();
 // The page follows the next Run.
 await expect.poll(() => reads.length).toBe(0);
 await screen.getByRole('textbox', { name: 'Message', exact: true }).fill('Hello');
 await screen.getByRole('button', { name: 'Send', exact: true }).click();
 await expect.poll(() => turnOf('Hello').length).toBe(2);
 // The Run fails for want of a model, and its end comes first.
 write({ end: 'ended', run: 'run_2', outcome: 'failed', cause: 'noModel' }); close();
 await new Promise(resolve => setTimeout(resolve, 300));
 answer(Response.json({ run: 'run_2' }));
 await expect.poll(() => document.querySelector('[data-outcome="no-model"]')?.textContent).toContain('This company has no AI subscription or model key connected yet');
 expect(turnOf('Hello'), 'the message sent is kept beside the older one of the same words').toHaveLength(2);
 expect(document.querySelector('[role="status"] .thinking, .thinking'), 'the Agent is not drawn working').toBeNull();
});

// #1511: the Turn a send started is asked for by its name until a read tells its end: a read whose body drops before any
// line asks for it again, so a Turn that ends meanwhile is still told by its own end and cause.
test('a live read cut before its end line asks for the sent Turn by its name again', async () => {
 const reads: string[] = [];
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  if (String(url).startsWith('/api/conversation-live?')) {
   reads.push(String(url));
   // The first read answers, then its body drops; the ones after wait.
   return reads.length === 1 ? Promise.resolve(new Response(new ReadableStream({ start(controller) { controller.error(new Error('dropped')); } }))) : never();
  }
  if (init?.method === 'POST') return Promise.resolve(Response.json({ run: 't-sent' }));
  if (String(url).includes('&intent=usage')) return Promise.resolve(Response.json({}));
  return session([before, hello])();
 });
 const screen = await conversation(talk([before, hello]));
 await screen.getByRole('textbox', { name: 'Message', exact: true }).fill('Plan the week');
 await screen.getByRole('button', { name: 'Send', exact: true }).click();
 await expect.poll(() => reads.length, { timeout: 10000 }).toBeGreaterThan(1);
 expect(reads.filter(url => url.includes('&turn=t-sent')).length, JSON.stringify(reads)).toBeGreaterThan(1);
});

// #1511: a Turn queued behind another is still asked for by its name once the other Turn's end is read, so its own end
// (a failure before any model call included) reaches the page.
test('the end of a Turn the sent one waited behind leaves the next read asking for the sent Turn by its name', async () => {
 const reads: string[] = [];
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  if (String(url).startsWith('/api/conversation-live?')) {
   reads.push(String(url));
   // The first read tells the end of the Turn the sent one waited behind; the ones after wait.
   return reads.length === 1 ? Promise.resolve(new Response(`${JSON.stringify({ end: 'ended', run: 't-before' })}\n`)) : never();
  }
  if (init?.method === 'POST') return Promise.resolve(Response.json({ run: 't-sent' }));
  if (String(url).includes('&intent=usage')) return Promise.resolve(Response.json({}));
  return session([before, hello])();
 });
 const screen = await conversation(talk([before, hello]));
 await screen.getByRole('textbox', { name: 'Message', exact: true }).fill('Plan the week');
 await screen.getByRole('button', { name: 'Send', exact: true }).click();
 await expect.poll(() => reads.length, { timeout: 10000 }).toBeGreaterThan(1);
 expect(reads.at(-1), JSON.stringify(reads)).toContain('&turn=t-sent');
});

// #1944: the other order. The send is answered while the read that looks for the next Turn is still open, so the page
// asks to follow again; that open read then finds the send's own Turn already failed and tells its end. The read asked
// meanwhile lets that line go, as any new follow does, but it asks for the sent Turn by its name (#1511), and the server
// tells that Turn's end again (lib/conversation-live.mjs, `mine`): the line that says why comes back and stays.
test('a Turn whose failed end comes on the read open when its send was answered keeps the line that says why', async () => {
 let write!: (line: object) => void; let close!: () => void;
 const held = new ReadableStream<Uint8Array>({ start(controller) {
  write = line => controller.enqueue(new TextEncoder().encode(`${JSON.stringify(line)}\n`));
  close = () => controller.close();
 } });
 const failed = { end: 'ended', run: 'run_2', outcome: 'failed', cause: 'noModel' };
 const reads: (string | ReadableStream<Uint8Array>)[] = [`${JSON.stringify({ end: 'ended', run: 'run_1' })}\n`, held];
 const asked: string[] = []; let sends = 0;
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  if (String(url).startsWith('/api/conversation-live?')) {
   asked.push(String(url));
   // As the server answers: a read that names an ended Turn is told that Turn's end; one that names none finds none open.
   const next = reads.shift() ?? `${JSON.stringify(String(url).includes('&turn=run_2') ? failed : { end: 'none' })}\n`;
   return Promise.resolve(new Response(next));
  }
  if (init?.method === 'POST') { sends++; return Promise.resolve(Response.json({ run: 'run_2' })); }
  if (String(url).includes('&intent=usage')) return Promise.resolve(Response.json({}));
  return Promise.resolve(found([before, hello]));
 });
 const initial = talk([before, hello]);
 const screen = await render(<div className="gw"><>
  <ConversationView slug="pq-learning" agent={null} details={null} company="co-1" conversation={initial.conversation} title="" writer><EngineLoaded initial={{ ...initial, messages: [] }} team={false} open/></ConversationView></></div>);
 await expect.element(screen.getByText('Hi, Omar.')).toBeVisible();
 await expect.poll(() => reads.length).toBe(0);
 await screen.getByRole('textbox', { name: 'Message', exact: true }).fill('Hello');
 await screen.getByRole('button', { name: 'Send', exact: true }).click();
 await expect.poll(() => turnOf('Hello').length).toBe(2);
 // The send was answered while the next Turn's read is open: the page asked to follow again.
 await expect.poll(() => sends).toBe(1);
 await new Promise(resolve => setTimeout(resolve, 300));
 write(failed); close();
 // The read asked meanwhile names the sent Turn, and the one after it finds none open.
 await expect.poll(() => asked.length).toBe(4);
 expect(asked[2], JSON.stringify(asked)).toContain('&turn=run_2');
 await new Promise(resolve => setTimeout(resolve, 300));
 await expect.poll(() => document.querySelector('[data-outcome="no-model"]')?.textContent).toContain('This company has no AI subscription or model key connected yet');
 expect(turnOf('Hello'), 'the message sent is kept beside the older one of the same words').toHaveLength(2);
 expect(document.querySelector('.thinking'), 'the Agent is not drawn working').toBeNull();
});

// #1944, the other way round: the end told on that open read is an earlier Turn's, not the send's. The send's own Turn
// ended well; the read asked meanwhile names it and is told so, and the session then holds its reply: the earlier
// Turn's line is not drawn under it.
test('an earlier Turn\'s failed end told while a send is answered leaves no line under the send\'s own reply', async () => {
 let write!: (line: object) => void; let close!: () => void;
 const held = new ReadableStream<Uint8Array>({ start(controller) {
  write = line => controller.enqueue(new TextEncoder().encode(`${JSON.stringify(line)}\n`));
  close = () => controller.close();
 } });
 const reads: (string | ReadableStream<Uint8Array>)[] = [`${JSON.stringify({ end: 'ended', run: 'run_1' })}\n`, held];
 const asked: string[] = []; let sends = 0;
 const replied = [before, hello, { id: 3, author: 'person' as const, author_name: 'Omar', body: 'Plan the week', created_at: at, run: 'run_3' }, { id: 4, author: 'agent' as const, author_name: 'Mona', body: 'Here is the week.', created_at: at }];
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  if (String(url).startsWith('/api/conversation-live?')) {
   asked.push(String(url));
   const next = reads.shift() ?? `${JSON.stringify(String(url).includes('&turn=run_3') ? { end: 'ended', run: 'run_3' } : { end: 'none' })}\n`;
   return Promise.resolve(new Response(next));
  }
  if (init?.method === 'POST') { sends++; return Promise.resolve(Response.json({ run: 'run_3' })); }
  if (String(url).includes('&intent=usage')) return Promise.resolve(Response.json({}));
  return Promise.resolve(found(asked.length >= 3 ? replied : [before, hello]));
 });
 const initial = talk([before, hello]);
 const screen = await render(<div className="gw"><>
  <ConversationView slug="pq-learning" agent={null} details={null} company="co-1" conversation={initial.conversation} title="" writer><EngineLoaded initial={{ ...initial, messages: [] }} team={false} open/></ConversationView></></div>);
 await expect.element(screen.getByText('Hi, Omar.')).toBeVisible();
 await expect.poll(() => reads.length).toBe(0);
 await screen.getByRole('textbox', { name: 'Message', exact: true }).fill('Plan the week');
 await screen.getByRole('button', { name: 'Send', exact: true }).click();
 await expect.poll(() => sends).toBe(1);
 await new Promise(resolve => setTimeout(resolve, 300));
 write({ end: 'ended', run: 'run_2', outcome: 'failed', cause: 'noModel' }); close();
 await expect.element(screen.getByText('Here is the week.')).toBeVisible();
 await expect.poll(() => asked.length).toBeGreaterThanOrEqual(3);
 expect(asked[2], JSON.stringify(asked)).toContain('&turn=run_3');
 await new Promise(resolve => setTimeout(resolve, 300));
 expect(document.querySelector('[data-outcome]'), 'no line of the earlier Turn under the reply').toBeNull();
});

// #1944, a first message handed from the Agent's empty chat: the page follows its Turn by its name, and a second follow
// is asked while that read is open (the sidebar's poll names the Turn as the page opens, or the page learns it is open).
// The read tells the Turn's failed end and lets its name go; the follow asked meanwhile lets the line go, as any new
// follow does, so it asks for that Turn by its name again and is told its end again: the line that says why stays, and
// the message is not left as one with no reply.
test('a first message whose Turn failed keeps the line that says why when a follow was asked while its end was read', async () => {
 let write!: (line: object) => void; let close!: () => void;
 const held = new ReadableStream<Uint8Array>({ start(controller) {
  write = line => controller.enqueue(new TextEncoder().encode(`${JSON.stringify(line)}\n`));
  close = () => controller.close();
 } });
 const failed = { end: 'ended', run: 't-first', outcome: 'failed', cause: 'noModel' };
 const asked: string[] = [];
 const first = { id: 1, author: 'person' as const, author_name: 'Omar', body: 'Plan the launch week', created_at: at, row: 1 };
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  if (String(url).startsWith('/api/conversation-live?')) {
   asked.push(String(url));
   // The first read is held open; as the server answers after: a read that names the ended Turn is told its end.
   if (asked.length === 1) return Promise.resolve(new Response(held));
   return Promise.resolve(new Response(`${JSON.stringify(String(url).includes('&turn=t-first') ? failed : { end: 'none' })}\n`));
  }
  if (init?.method === 'POST') return never();
  if (String(url).includes('&intent=usage')) return Promise.resolve(Response.json({}));
  return Promise.resolve(found([first]));
 });
 const initial = talk([]);
 handSent(initial.conversation.id, { key: 'k-first', body: 'Plan the launch week', run: 't-first' });
 const page = (open: boolean) => <div className="gw"><>
  <ConversationView slug="pq-learning" agent={null} details={null} company="co-1" conversation={initial.conversation} title="" writer><EngineLoaded initial={{ ...initial, messages: [] }} team={false} open={open}/></ConversationView></></div>;
 const screen = await render(page(false));
 await expect.poll(() => asked.length).toBe(1);
 expect(asked[0], 'the first read names the handed Turn').toContain('&turn=t-first');
 // A second follow is asked while that read is open.
 await screen.rerender(page(true));
 await new Promise(resolve => setTimeout(resolve, 300));
 write(failed); close();
 await expect.poll(() => asked.length).toBeGreaterThanOrEqual(2);
 expect(asked[1], JSON.stringify(asked)).toContain('&turn=t-first');
 await new Promise(resolve => setTimeout(resolve, 500));
 await expect.poll(() => document.querySelector('[data-outcome="no-model"]')?.textContent).toContain('This company has no AI subscription or model key connected yet');
 expect(document.querySelector('[data-outcome="no-reply"]'), 'not a message left with no reply').toBeNull();
});

// #3301: a new chat's first message, handed to its Conversation, may first be drawn over a read that already holds the
// Engine's row of it: the transcript drawn again opens with the server's page, which the send's answer preceded. The
// handed message carries that row, as a send made in the Conversation does (#1511), so the session's copy stands for it
// and the words are drawn once, never once as stored and again as still sending.
test('a new chat\'s first message drawn over a read that already holds its row is drawn once', async () => {
 const first = { id: 1, author: 'person' as const, author_name: 'Omar', body: 'The first words of a new chat', created_at: at, row: 1 };
 const reply = { id: 2, author: 'agent' as const, author_name: 'Mona', body: 'Reply to: The first words of a new chat', created_at: at, row: 2 };
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  if (String(url).startsWith('/api/conversation-live?')) return never();
  if (init?.method === 'POST') return never();
  if (String(url).includes('&intent=usage')) return Promise.resolve(Response.json({}));
  return Promise.resolve(found([first, reply]));
 });
 const initial = talk([]);
 handSent(initial.conversation.id, { key: 'k-first', body: first.body, run: 't-first', row: 1 });
 const served = Promise.resolve({ state: 'found' as const, messages: [first, reply], nextOffset: 2, hasMore: false });
 render(<div className="gw"><><Suspense fallback={null}>
  <ConversationView slug="pq-learning" agent={null} details={null} company="co-1" conversation={initial.conversation} title="" writer><EngineLoaded initial={{ ...initial, messages: [] }} team={false} first={served}/></ConversationView></Suspense></></div>);
 await expect.poll(() => document.querySelectorAll('.turns > li.turn--agent').length).toBe(1);
 await expect.poll(() => turnOf(first.body).length).toBe(1);
 await new Promise(resolve => setTimeout(resolve, 300));
 expect(turnOf(first.body), 'the session\'s copy stands for the handed message').toHaveLength(1);
 expect(turnOf(first.body)[0].getAttribute('data-kind')).toBeNull();
});

// #1896: the box takes a message while the transcript is still on its way (#172), and the transcript's first read of the
// session can begin before the Engine made it, so it holds nothing of that message. The message is drawn as sent all the
// same once the transcript arrives, while its Turn runs; a refused one is never drawn, and its words are in the box.
const arriving = (initial: ConversationRecord) => {
 let arrive: () => void = () => {};
 const arrived = new Promise<void>(resolve => { arrive = resolve; });
 const Later = () => { use(arrived); return <EngineLoaded initial={{ ...initial, messages: [] }} team={false}/>; };
 const opened = render(<div className="gw"><>
  <ConversationView slug="pq-learning" agent={null} details={null} company="co-1" conversation={initial.conversation} title="" writer><Later/></ConversationView></></div>);
 return { opened, arrive: () => act(async () => { arrive(); await arrived; }) };
};
test.each([
 ['answered before the transcript arrives', true],
 ['answered after it arrived', false],
] as const)('a message sent before the transcript arrives, %s, is drawn in it while its Turn runs and the session holds nothing yet', async (_, early) => {
 let answer: () => void = () => {};
 const posts = routes({ post: () => new Promise<Response>(resolve => { answer = () => resolve(Response.json({ conversation: 'cv-2', run: 't-1', engine: true })); }), read: async () => Response.json({ state: 'none' }) });
 const { opened, arrive } = arriving(talk([]));
 const screen = await opened;
 const box = screen.getByRole('textbox', { name: 'Message', exact: true });
 await box.fill('Plan the December campaign');
 await screen.getByRole('button', { name: 'Send', exact: true }).click();
 await expect.poll(() => posts.length).toBe(1);
 if(early) { answer(); await expect.element(box).toHaveValue(''); }
 await arrive();
 if(!early) answer();
 await expect.poll(() => turnOf('Plan the December campaign').length).toBe(1);
 await expect.element(box).toHaveValue('');
 await expect.poll(() => turnOf('Plan the December campaign')[0]?.getAttribute('aria-busy')).toBeNull();
 expect(turnOf('Plan the December campaign')[0].getAttribute('data-kind')).toBe('sending');
 await expect.element(screen.getByRole('status').filter({ hasText: 'Thinking' })).toHaveTextContent('Thinking');
});

test('a message sent before the transcript arrives and refused is not drawn once it does, and its words are in the box', async () => {
 routes({ post: async () => Response.json({ error: 'conversationFailed' }, { status: 502 }), read: async () => Response.json({ state: 'none' }) });
 const { opened, arrive } = arriving(talk([]));
 const screen = await opened;
 const box = screen.getByRole('textbox', { name: 'Message', exact: true });
 await box.fill('Plan the December campaign');
 await screen.getByRole('button', { name: 'Send', exact: true }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Could not send the message. Try again.');
 await arrive();
 await expect.element(box).toHaveValue('Plan the December campaign');
 expect(turnOf('Plan the December campaign')).toHaveLength(0);
});

// #1947: a Turn another tab of the person started (a message this tab queued while the last Turn's end was still read, which
// the other tab handed to the Engine from the queue they share, #1500) is named by the sidebar's poll. This page follows it
// even when the poll names it while a read is still open, one that then finds no Turn: that read began before the Turn
// did. Without that, the page drew the message as one with no reply while its Turn worked.
test('a Turn the sidebar names while a read that finds none is still open is followed once that read ends', async () => {
 const initial = talk([]);
 const asked = { id: 1, author: 'person' as const, author_name: 'Omar', body: 'Pick a city', created_at: at };
 const lives: string[] = []; let first: ReadableStreamDefaultController<Uint8Array> | null = null; let polls = 0; let named = false;
 const lines = (...each: object[]) => new TextEncoder().encode(each.map(line => `${JSON.stringify(line)}\n`).join(''));
 vi.stubGlobal('fetch', async (url: string) => {
  if (url.startsWith('/api/sidebar')) {
   const body = { agents: {}, chats: [{ id: initial.conversation.id, at, title: 'Pick a city', ...(named ? { turn: 't-2' } : {}) }] };
   return { ok: true, json: async () => { polls++; return body; } } as unknown as Response;
  }
  if (url.startsWith('/api/conversation-live?')) {
   lives.push(url);
   // The first read is the one open when the poll names the Turn: it answers that no Turn was open when it asked.
   if (lives.length === 1) return new Response(new ReadableStream<Uint8Array>({ start: controller => { first = controller; } }));
   return new Response(new ReadableStream<Uint8Array>({ start: controller => controller.enqueue(lines({ run: 't-2', steps: [] })) }));
  }
  if (url.includes('&intent=usage')) return Response.json({});
  return found([asked]);
 });
 render(<div className="gw"><><SidebarLive person="p-1" company="co-1" agents={[]} states={{}}>
  <ConversationView slug="pq-learning" agent={null} details={null} company="co-1" conversation={initial.conversation} title="" writer><EngineLoaded initial={initial} team={false} open/></ConversationView>
 </SidebarLive></></div>);
 await expect.poll(() => lives.length).toBe(1);
 named = true;
 await expect.poll(() => polls, { timeout: 8000 }).toBeGreaterThan(0);
 await new Promise(drawn => requestAnimationFrame(drawn));
 await act(async () => { first!.enqueue(lines({ end: 'none' })); first!.close(); });
 await expect.poll(() => lives.length, { timeout: 5000 }).toBe(2);
 await expect.poll(() => liveLine()?.textContent).toContain('Thinking');
 expect(document.querySelector('[data-outcome="no-reply"]'), 'the message is not drawn as one with no reply').toBeNull();
});

// #2338: while a Turn works, the Engine tells the live read of a message it queued the moment it takes it, which can be
// before the page's own request for that message is answered. The page drew the message twice for that while: its own
// send on its way, and the line as one another page sent (#1589). It is one message, drawn once.
test('a message this page is still sending is drawn once when the live read already names it as queued', async () => {
 let live: ReadableStreamDefaultController<Uint8Array> | null = null;
 let answer: (response: Response) => void = () => {};
 const answered = new Promise<Response>(resolve => { answer = resolve; });
 const lines = (...each: object[]) => new TextEncoder().encode(each.map(line => `${JSON.stringify(line)}\n`).join(''));
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  if (String(url).startsWith('/api/conversation-references?')) return Promise.resolve(Response.json({ entries: [], tools: [] }));
  if (String(url).startsWith('/api/conversation-live?')) return Promise.resolve(new Response(new ReadableStream<Uint8Array>({ start: controller => { live = controller; } })));
  if (init?.method === 'POST') return answered;
  if (String(url).includes('&intent=usage')) return Promise.resolve(Response.json({}));
  return Promise.resolve(found([before, hello]));
 });
 const initial = talk([before, hello]);
 const screen = await render(<div className="gw"><>
  <ConversationView slug="pq-learning" agent={null} details={null} company="co-1" conversation={initial.conversation} title="" writer><EngineLoaded initial={{ ...initial, messages: [] }} team={false} open/></ConversationView>
 </></div>);
 await expect.poll(() => live).not.toBeNull();
 await act(async () => { live!.enqueue(lines({ run: 't-1', steps: [], now: null })); });
 const box = screen.getByRole('textbox', { name: 'Message', exact: true });
 await box.fill('Plan the December campaign');
 await pick([image('brief.png')]);
 await screen.getByRole('button', { name: 'Send', exact: true }).click();
 await expect.poll(() => turnOf('Plan the December campaign').length).toBe(1);
 await act(async () => { live!.enqueue(lines({ sent: { turn: 't-2', text: 'Plan the December campaign', files: ['brief.png'], row: null } })); });
 // The line is read and what it asks is done, were it going to draw a second message.
 await act(async () => {});
 expect(turnOf('Plan the December campaign')).toHaveLength(1);
 // Answered, the send names its Turn, which the line names too: still one message, no longer on its way.
 answer(Response.json({ conversation: initial.conversation.id, run: 't-2', queued: true, engine: true }));
 await expect.poll(() => turnOf('Plan the December campaign')[0]?.getAttribute('aria-busy')).toBeNull();
 await act(async () => {});
 expect(turnOf('Plan the December campaign')).toHaveLength(1);
});

// #1921: the transcript's first read fails (the Engine slow) while this page follows the Turn its person just started:
// the message sent and the live Turn are drawn all the same, and the session is read again until a read lands.
test('a first read that fails while the page follows a Turn draws the message sent and the live Turn, and reads the session again', async () => {
 let failing = true; let reads = 0;
 const sent = { id: 3, author: 'person' as const, author_name: 'Omar', body: 'Plan the December campaign', created_at: at, run: 't-1' };
 routes({ post: async () => Response.json({ conversation: 'cv-2', run: 't-1', engine: true }),
  read: async () => { reads++; return failing ? Response.json({ error: 'conversationUnread' }, { status: 503 }) : found([sent]); } });
 const { opened, arrive } = arriving(talk([]));
 const screen = await opened;
 const box = screen.getByRole('textbox', { name: 'Message', exact: true });
 await box.fill('Plan the December campaign');
 await screen.getByRole('button', { name: 'Send', exact: true }).click();
 await expect.element(box).toHaveValue('');
 await arrive();
 await expect.poll(() => reads).toBeGreaterThanOrEqual(1);
 await expect.poll(() => turnOf('Plan the December campaign').length).toBe(1);
 await expect.element(screen.getByRole('status').filter({ hasText: 'Thinking' })).toHaveTextContent('Thinking');
 expect(document.querySelector('[data-outcome="unread"]'), 'no line that the Conversation could not be read').toBeNull();
 // Read again while the Turn is followed, with no Try again pressed.
 await expect.poll(() => reads, { timeout: 5000 }).toBeGreaterThanOrEqual(2);
 failing = false;
 await expect.poll(() => turnOf('Plan the December campaign')[0]?.getAttribute('data-kind'), { timeout: 10000 }).not.toBe('sending');
 expect(turnOf('Plan the December campaign')).toHaveLength(1);
 await expect.element(screen.getByRole('status').filter({ hasText: 'Thinking' })).toHaveTextContent('Thinking');
 expect(document.querySelector('[data-outcome="unread"]')).toBeNull();
});

// #1921: a first read that never will answer (the session gone, or the reader no longer allowed) asks no second read: the
// retry is for one that may answer later.
test('a first read that never will answer while a Turn is followed is not read again', async () => {
 let reads = 0;
 vi.stubGlobal('fetch', readsApart((url: string, init?: RequestInit) => {
  if (String(url).includes('&intent=usage') || String(url).includes('&intent=branches')) return Promise.resolve(Response.json({}));
  if (String(url).startsWith('/api/conversation-options?')) return Promise.resolve(Response.json({ state: 'notOpen' }));
  if (init?.method === 'POST') return Promise.resolve(Response.json({ conversation: 'cv-2', run: 't-1', engine: true }));
  if (String(url).startsWith('/api/conversation-live?')) return never();
  reads++; return Promise.resolve(Response.json({ state: 'missing' }));
 }));
 const { opened, arrive } = arriving(talk([]));
 const screen = await opened;
 const box = screen.getByRole('textbox', { name: 'Message', exact: true });
 await box.fill('Plan the December campaign');
 await screen.getByRole('button', { name: 'Send', exact: true }).click();
 await arrive();
 await expect.poll(() => reads).toBeGreaterThanOrEqual(1);
 // The retry would ask a second after the first read; one that never will answer asks no more.
 await new Promise(resolve => setTimeout(resolve, 1500));
 expect(reads).toBe(1);
});

// #1940: a send whose answer was lost and whose Turn never began, but whose message the session does hold, is drawn as
// the session's message once, as sent, with no "Send again".
test('a lost send whose message the session holds draws no Send again', async () => {
 let write!: (line: object) => void; let close!: () => void;
 const live = new ReadableStream<Uint8Array>({ start(controller) {
  write = line => controller.enqueue(new TextEncoder().encode(`${JSON.stringify(line)}\n`));
  close = () => controller.close();
 } });
 let stored = false; let liveReads = 0; let posts = 0; let reads = 0;
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  if (String(url).startsWith('/api/conversation-live?')) { liveReads++; return Promise.resolve(new Response(live)); }
  if (init?.method === 'POST') { posts++; return Promise.resolve(Response.json({ conversation: 'cv-2', run: 't-lost' })); }
  if (String(url).includes('&intent=usage')) return Promise.resolve(Response.json({}));
  reads++;
  return Promise.resolve(found(stored
   ? [before, hello, { id: 3, author: 'person' as const, author_name: 'Omar', body: 'Plan the December campaign', created_at: at }]
   : [before, hello]));
 });
 const screen = await conversation(talk([before, hello]));
 await screen.getByRole('textbox', { name: 'Message', exact: true }).fill('Plan the December campaign');
 await screen.getByRole('button', { name: 'Send', exact: true }).click();
 await expect.poll(() => turnOf('Plan the December campaign').length).toBe(1);
 await expect.poll(() => liveReads).toBe(1);
 const readBefore = reads;
 // The answer was lost and no Turn began; the session's next read holds the message all the same.
 stored = true;
 write({ end: 'ended', run: 't-lost', outcome: 'failed', lost: true }); close();
 await expect.poll(() => reads, { timeout: 4000 }).toBeGreaterThan(readBefore);
 await expect.poll(() => turnOf('Plan the December campaign')[0]?.getAttribute('data-kind'), { timeout: 4000 }).toBeNull();
 expect(turnOf('Plan the December campaign'), 'drawn once, from the session').toHaveLength(1);
 expect(document.querySelector('[data-outcome="unsent"]')).toBeNull();
 expect([...document.querySelectorAll('button')].some(button => button.textContent === 'Send again'), 'no Send again').toBe(false);
 expect(posts).toBe(1);
});

// #1940 (CodeRabbit on #2033): a lost end offers Send again only once a read of the session landed and holds no row of
// the message. A read that failed offers nothing, so a message the Engine stored is never offered again on a guess.
test('a lost send is offered again only after a read that landed with no row of it', async () => {
 let write!: (line: object) => void; let close!: () => void;
 const live = new ReadableStream<Uint8Array>({ start(controller) {
  write = line => controller.enqueue(new TextEncoder().encode(`${JSON.stringify(line)}\n`));
  close = () => controller.close();
 } });
 let lostEnded = false; let failing = true; let liveReads = 0; let posts = 0; let afterEnd = 0;
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  if (String(url).startsWith('/api/conversation-live?')) { liveReads++; return Promise.resolve(new Response(live)); }
  if (init?.method === 'POST') { posts++; return Promise.resolve(Response.json({ conversation: 'cv-2', run: 't-lost' })); }
  if (String(url).includes('&intent=usage')) return Promise.resolve(Response.json({}));
  if (lostEnded) { afterEnd++; if (failing) return Promise.resolve(Response.json({ state: 'unreachable' })); }
  return Promise.resolve(found([before, hello]));
 });
 const screen = await conversation(talk([before, hello]));
 await screen.getByRole('textbox', { name: 'Message', exact: true }).fill('Plan the December campaign');
 await screen.getByRole('button', { name: 'Send', exact: true }).click();
 await expect.poll(() => turnOf('Plan the December campaign').length).toBe(1);
 await expect.poll(() => liveReads).toBe(1);
 lostEnded = true;
 write({ end: 'ended', run: 't-lost', outcome: 'failed', lost: true }); close();
 // Two reads failed: the message is the person's, and nothing offers to send it again.
 await expect.poll(() => afterEnd, { timeout: 5000 }).toBeGreaterThanOrEqual(2);
 expect(document.querySelector('[data-outcome="unsent"]')).toBeNull();
 expect([...document.querySelectorAll('button')].some(button => button.textContent === 'Send again'), 'no Send again on a failed read').toBe(false);
 // The next read lands and holds no row of its words: only now is it not sent, with its offer.
 failing = false;
 await expect.poll(() => document.querySelector('[data-outcome="unsent"]')?.textContent, { timeout: 10000 }).toContain('Not sent');
 expect(turnOf('Plan the December campaign')).toHaveLength(1);
 expect(posts).toBe(1);
});

// The Engine holds its queue in memory alone: a message that waited there when the Engine restarted is gone from it and,
// with its row retired, from the session. The page that sent it keeps the words, says so and offers Send again.
test.each([
 ['when the Engine restarted', { outcome: 'failed', restarted: true }],
 // #5897: the same words as the running Turn's own message, which the Engine drops, and the Turn ends well.
 ['and the Engine dropped, its Turn done,', {}],
])('a message that waited in the Engine\'s queue %s stays, not sent, with Send again', async (_when, how) => {
 let write!: (line: object) => void; let close!: () => void;
 const live = new ReadableStream<Uint8Array>({ start(controller) {
  write = line => controller.enqueue(new TextEncoder().encode(`${JSON.stringify(line)}\n`));
  close = () => controller.close();
 } });
 let liveReads = 0;
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  if (String(url).startsWith('/api/conversation-live?')) return ++liveReads === 1 ? Promise.resolve(new Response(live)) : Promise.resolve(new Response(`${JSON.stringify({ end: 'none' })}\n`));
  if (init?.method === 'POST') return Promise.resolve(Response.json({ conversation: 'cv-2', run: 't-queued', queued: true, engine: true }));
  if (String(url).includes('&intent=usage')) return Promise.resolve(Response.json({}));
  return Promise.resolve(found([before, hello]));
 });
 const screen = await conversation(talk([before, hello]));
 await screen.getByRole('textbox', { name: 'Message', exact: true }).fill('Add the budget table');
 await screen.getByRole('button', { name: 'Send', exact: true }).click();
 await expect.poll(() => liveReads).toBe(1);
 write({ run: 't-running', steps: [], now: null });
 write({ end: 'ended', run: 't-running', ...how, dropped: ['t-queued'], unsent: ['t-queued'] }); close();
 await expect.poll(() => document.querySelector('[data-outcome="unsent"]')?.textContent, { timeout: 10000 }).toContain('Send again');
 expect(turnOf('Add the budget table')).toHaveLength(1);
});

// A message with a file waits in the Engine's queue, which a restart loses; with the page closed by then, the browser that
// sent it is all that holds its words. Opened again in a new tab (no sessionStorage), the chat says so, and sends nothing.
const reopened = async (session: ConversationRecord['messages']) => {
 let posts = 0; let open = true;
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  if (String(url).startsWith('/api/conversation-live?')) return never();
  if (init?.method === 'POST') { posts++; return Promise.resolve(Response.json({ conversation: 'cv-2', run: 't-queued', queued: true, engine: true })); }
  if (String(url).includes('&intent=usage')) return Promise.resolve(Response.json({}));
  return Promise.resolve(found(open ? [before, hello] : session));
 });
 const chat = talk([before, hello]);
 const page = () => <div className="gw"><ConversationView slug="pq-learning" agent={null} details={null} company="co-1" conversation={chat.conversation} title="" writer person="p-1" personName="Omar">
  <EngineLoaded initial={{ ...chat, messages: [] }} team={false}/></ConversationView><ToastHost/></div>;
 const screen = await render(page());
 await screen.getByRole('textbox', { name: 'Message', exact: true }).fill('Add the budget table');
 await pick([new File(['total'], 'brief.txt', { type: 'text/plain' })]);
 await screen.getByRole('button', { name: 'Send', exact: true }).click();
 await expect.poll(() => posts).toBe(1);
 await expect.poll(() => localStorage.getItem('gtmworks:queued') ?? '').toContain('brief.txt');
 await screen.unmount(); sessionStorage.clear(); open = false;
 return { screen: await render(page()), posts: () => posts };
};
const store = () => localStorage.getItem('gtmworks:queued') ?? '';
const unsent = () => document.querySelector('[data-outcome="unsent"]')?.textContent ?? null;

test('a message with a file that the Engine lost while its page was closed is not sent when the chat opens again, until its person deletes it', async () => {
 onTestFinished(() => localStorage.clear());
 const { screen, posts } = await reopened([before, hello]);
 await expect.poll(unsent, { timeout: 10000 }).toContain('Not sent');
 expect(unsent()).toContain('brief.txt');
 expect(turnOf('Add the budget table')).toHaveLength(1);
 await screen.getByRole('button', { name: 'Put it in the box', exact: true }).click();
 await expect.element(screen.getByRole('textbox', { name: 'Message', exact: true })).toHaveValue('Add the budget table');
 await expect.poll(unsent).toBeNull();
 expect(posts(), 'nothing is sent on its own').toBe(1);
});

// The row shapes are the real Engine's (v1.1.0): a file it has a name for is renamed, a queued row has no row number, and
// a message summed up since keeps its id and is read as archived.
const file = (...names: string[]) => names.map((name, id) => ({ id, name }));
const budget = { ...before, id: 9, row: 9, body: 'Add the budget table', files: file('brief-2.txt') };
test.each([
 ['ran, merged with another message', { ...budget, body: 'And the dates\n\nAdd the budget table' }, 0],
 ['ran and was summed up since', { ...budget, archived: true as const }, 0],
 ['still waits in the queue', { ...budget, row: undefined, queued: true as const }, 0],
 ['has only the same words said later with no file', { ...budget, files: undefined }, 1],
] as const)('a message with a file that %s', async (_, row, lost) => {
 onTestFinished(() => localStorage.clear());
 await reopened([{ ...before, row: 1 }, hello, row]);
 await expect.poll(() => turnOf('Add the budget table').length).toBeGreaterThan(0);
 await new Promise(done => setTimeout(done, 500));
 expect(document.querySelectorAll('[data-outcome="unsent"]')).toHaveLength(lost);
 expect(store().includes('brief.txt'), 'let go once it is known to have run').toBe(!('files' in row && row.files && !('queued' in row)));
});

test('a message that ran while its page was open is let go at once, so an /undo later does not make it look lost', async () => {
 onTestFinished(() => localStorage.clear());
 let write!: (line: object) => void; let close!: () => void;
 const live = new ReadableStream<Uint8Array>({ start(controller) {
  write = line => controller.enqueue(new TextEncoder().encode(`${JSON.stringify(line)}\n`));
  close = () => controller.close();
 } });
 let liveReads = 0; let held: ConversationRecord['messages'] = [{ ...before, row: 1 }, hello];
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  if (String(url).startsWith('/api/conversation-live?')) return ++liveReads === 1 ? Promise.resolve(new Response(live)) : Promise.resolve(new Response(`${JSON.stringify({ end: 'none' })}\n`));
  if (init?.method === 'POST') return Promise.resolve(Response.json({ conversation: 'cv-2', run: 't-queued', queued: true, engine: true }));
  if (String(url).includes('&intent=usage')) return Promise.resolve(Response.json({}));
  return Promise.resolve(found(held));
 });
 const chat = talk([before, hello]);
 const page = () => <div className="gw"><ConversationView slug="pq-learning" agent={null} details={null} company="co-1" conversation={chat.conversation} title="" writer person="p-1" personName="Omar">
  <EngineLoaded initial={{ ...chat, messages: [] }} team={false}/></ConversationView></div>;
 const screen = await render(page());
 await screen.getByRole('textbox', { name: 'Message', exact: true }).fill('Add the budget table');
 await pick([new File(['total'], 'brief.txt', { type: 'text/plain' })]);
 await screen.getByRole('button', { name: 'Send', exact: true }).click();
 await expect.poll(store).toContain('brief.txt');
 held = [...held, budget];
 write({ run: 't-running', steps: [], now: null });
 write({ end: 'ended', run: 't-running' }); close();
 await expect.poll(store).not.toContain('brief.txt');
 // /undo takes its row, the page is closed, and the chat is opened again.
 held = [{ ...before, row: 1 }, hello];
 await screen.unmount(); sessionStorage.clear();
 await render(page());
 await expect.poll(() => turnOf('Hello').length).toBe(1);
 await new Promise(done => setTimeout(done, 500));
 expect(unsent()).toBeNull();
});

const seeded = async (waiting: object[], session: ConversationRecord['messages']) => {
 const chat = talk([before, hello]);
 localStorage.setItem('gtmworks:queued', JSON.stringify({ person: 'p-1', queues: { [chat.conversation.id]: { entries: [], paused: false,
  waiting: waiting.map((each, at_) => ({ key: `k${at_}`, run: `t-${at_}`, at, before: [1], files: [], links: [], chats: [], ...each })) } } }));
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  if (String(url).startsWith('/api/conversation-live?')) return never();
  if (init?.method === 'POST') return never();
  if (String(url).includes('&intent=usage')) return Promise.resolve(Response.json({}));
  return Promise.resolve(found(session));
 });
 return render(<div className="gw"><ConversationView slug="pq-learning" agent={null} details={null} company="co-1" conversation={chat.conversation} title="" writer person="p-1" personName="Omar">
  <EngineLoaded initial={{ ...chat, messages: [] }} team={false}/></ConversationView></div>);
};
const ran = { ...before, id: 9, row: 9, body: 'Add it', files: file('a.txt') };
test.each([
 ['two alike of which one ran leave one', [{ text: 'Add it', files: ['a.txt'] }, { text: 'Add it', files: ['a.txt'] }], [ran], 1],
 ['two alike that ran as one message leave none', [{ text: 'Add it', files: ['a.txt'] }, { text: 'Add it', files: ['a.txt'] }], [{ ...ran, body: 'Add it\n\nAdd it', files: file('a.txt', 'a-2.txt') }], 0],
 ['files alone that ran leave none', [{ text: '', files: ['Q3 numbers.txt'] }], [{ ...ran, body: '', files: file('Q3 numbers.txt') }], 0],
 ['files alone beside words with a file leave one', [{ text: '', files: ['Q3 numbers.txt'] }], [ran], 1],
 ['a link alone that ran leaves none', [{ text: '', links: ['https://example.com/plan'] }], [{ ...ran, body: '', files: file('https://example.com/plan') }], 0],
] as const)('of kept messages, %s', async (_, waiting, rows, lost) => {
 onTestFinished(() => localStorage.clear());
 await seeded([...waiting], [{ ...before, row: 1 }, hello, ...rows]);
 await expect.poll(() => turnOf('Hello').length).toBe(1);
 await new Promise(done => setTimeout(done, 500));
 expect(document.querySelectorAll('[data-outcome="unsent"]')).toHaveLength(lost);
});

test('Put it in the box adds the words after what is typed there', async () => {
 onTestFinished(() => localStorage.clear());
 const screen = await seeded([{ text: 'Add it', files: ['a.txt'] }], [{ ...before, row: 1 }, hello]);
 await expect.poll(unsent, { timeout: 10000 }).toContain('Add these again before you send: a.txt.');
 expect(unsent(), 'no word of a Send again it does not offer').not.toContain('Send again');
 const box = screen.getByRole('textbox', { name: 'Message', exact: true });
 await box.fill('Half a thought');
 await screen.getByRole('button', { name: 'Put it in the box', exact: true }).click();
 await expect.element(box).toHaveValue('Half a thought\nAdd it');
});

test('its Delete takes a lost message away for good', async () => {
 onTestFinished(() => localStorage.clear());
 const { screen } = await reopened([before, hello]);
 await screen.getByRole('button', { name: 'Delete', exact: true }).click();
 await expect.poll(unsent).toBeNull();
 expect(turnOf('Add the budget table')).toHaveLength(0);
 expect(store()).not.toContain('brief.txt');
});

test('a Stop told by the live read lets the kept message go', async () => {
 onTestFinished(() => localStorage.clear());
 let write!: (line: object) => void; let close!: () => void;
 const live = new ReadableStream<Uint8Array>({ start(controller) {
  write = line => controller.enqueue(new TextEncoder().encode(`${JSON.stringify(line)}\n`));
  close = () => controller.close();
 } });
 let liveReads = 0;
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  if (String(url).startsWith('/api/conversation-live?')) return ++liveReads === 1 ? Promise.resolve(new Response(live)) : Promise.resolve(new Response(`${JSON.stringify({ end: 'none' })}\n`));
  if (init?.method === 'POST') return Promise.resolve(Response.json({ conversation: 'cv-2', run: 't-queued', queued: true, engine: true }));
  if (String(url).includes('&intent=usage')) return Promise.resolve(Response.json({}));
  return Promise.resolve(found([before, hello]));
 });
 const chat = talk([before, hello]);
 const screen = await render(<div className="gw"><ConversationView slug="pq-learning" agent={null} details={null} company="co-1" conversation={chat.conversation} title="" writer person="p-1" personName="Omar">
  <EngineLoaded initial={{ ...chat, messages: [] }} team={false}/></ConversationView></div>);
 await screen.getByRole('textbox', { name: 'Message', exact: true }).fill('Add the budget table');
 await pick([new File(['total'], 'brief.txt', { type: 'text/plain' })]);
 await screen.getByRole('button', { name: 'Send', exact: true }).click();
 await expect.poll(store).toContain('brief.txt');
 write({ run: 't-running', steps: [], now: null });
 write({ end: 'ended', run: 't-running', outcome: 'stopped', dropped: ['t-queued'] }); close();
 await expect.poll(store).not.toContain('brief.txt');
});

// A link is kept whole, so Send again sends the message as it was. What another tab keeps after this page opened is that
// tab's, and this page's older read of the session says nothing of it.
test('a lost message with a link alone is sent again as it was, and one kept after the page opened is not judged', async () => {
 onTestFinished(() => localStorage.clear());
 const chat = talk([before, hello]);
 const waiting = (key: string, text: string) => ({ key, run: `t-${key}`, text, at, before: [1], files: [], links: ['https://example.com/plan'], chats: [] });
 localStorage.setItem('gtmworks:queued', JSON.stringify({ person: 'p-1', queues: { [chat.conversation.id]: { entries: [], paused: false, waiting: [waiting('k1', 'Read the plan')] } } }));
 const posts: string[] = [];
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  if (String(url).startsWith('/api/conversation-live?')) return never();
  if (init?.method === 'POST') { posts.push(String(init.body)); return never(); }
  if (String(url).includes('&intent=usage')) return Promise.resolve(Response.json({}));
  return Promise.resolve(found([before, hello]));
 });
 const screen = await render(<div className="gw"><ConversationView slug="pq-learning" agent={null} details={null} company="co-1" conversation={chat.conversation} title="" writer person="p-1" personName="Omar">
  <EngineLoaded initial={{ ...chat, messages: [] }} team={false}/></ConversationView></div>);
 await expect.poll(unsent, { timeout: 10000 }).toContain('Not sent');
 expect(unsent(), 'nothing to add again').not.toContain('Add these again');
 const entry = JSON.parse(store()); entry.queues[chat.conversation.id].waiting.push(waiting('k2', 'Sent from another tab'));
 localStorage.setItem('gtmworks:queued', JSON.stringify(entry)); window.dispatchEvent(new StorageEvent('storage', { key: 'gtmworks:queued' }));
 await new Promise(done => setTimeout(done, 500));
 expect(turnOf('Sent from another tab')).toHaveLength(0);
 expect(posts, 'nothing is sent on its own').toHaveLength(0);
 await screen.getByRole('button', { name: 'Send again', exact: true }).click();
 await expect.poll(() => posts.length).toBe(1);
 expect(JSON.parse(posts[0])).toMatchObject({ message: 'Read the plan', links: ['https://example.com/plan'] });
});

// #4565: a press on a button of a page in a reply goes from the tab it was made in, and sent again after its answer was lost
// it is a press still, so its words never go as the person's own.
const plans = '```html title="plans.html"\n<button data-hermes-send="Pick B">B</button>\n```';
const pressing = (initial: ConversationRecord) => render(<div className="gw"><ConversationView slug="pq-learning" agent={null} details={null} company="co-1" conversation={{ ...initial.conversation, agent_id: 'ag-1' }} title="" writer person="p-1" personName="Omar">
 <EngineLoaded initial={{ ...initial, conversation: { ...initial.conversation, agent_id: 'ag-1' }, messages: [] }} team={false}/></ConversationView><ToastHost/></div>);
test('a press whose answer was lost is sent again as a press, and one the server refuses leaves nothing in the person\'s name', async () => {
 const bodies: Record<string, unknown>[] = []; let follows = 0; let answer = () => Response.json({ error: 'pagePressArchived' }, { status: 409 });
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  // The first Turn never began, as its live read says; nothing is told of the second.
  if (String(url).startsWith('/api/conversation-live?')) return ++follows > 1 ? never() : Promise.resolve(new Response(`${JSON.stringify({ end: 'ended', run: 't-lost', outcome: 'failed', lost: true })}\n`));
  if (init?.method === 'POST' && String(url) === '/api/conversations') { bodies.push(JSON.parse(String(init.body))); return Promise.resolve(answer()); }
  if (String(url).startsWith('/api/conversations') && !String(url).includes('&intent=usage')) return Promise.resolve(found([before, { ...hello, body: plans }]));
  return Promise.resolve(Response.json({}));
 });
 const screen = await pressing(talk([before, hello]));
 await expect.poll(() => commands.inAgentPage('[data-hermes-send]'), { timeout: 10000 }).toBe(true);
 await expect.element(screen.getByText('This conversation is archived, so nothing was sent. Restore it, then press again.')).toBeVisible();
 expect(turnOf('Pick B')).toHaveLength(0);
 expect(bodies.splice(0)).toHaveLength(1);

 answer = () => Response.json({ conversation: 'cv-2', run: 't-lost' });
 await new Promise(resolve => setTimeout(resolve, 1100));
 await commands.inAgentPage('[data-hermes-send]');
 await expect.poll(() => bodies.length).toBe(1);
 expect(bodies[0]).toMatchObject({ message: 'Pick B', pressed: 'plans.html' });
 // Drawn as pressed from the start, then as not sent.
 await expect.poll(() => turnOf('Pick B')[0]?.textContent).toContain('Pressed on plans.html');
 await screen.getByRole('button', { name: 'Send again' }).click();
 await expect.poll(() => bodies.length).toBe(2);
 expect(bodies[1]).toMatchObject({ message: 'Pick B', pressed: 'plans.html' });
 expect(bodies[1].sendKey).not.toBe(bodies[0].sendKey);
});

// #4240: no answer at all says nothing of whether the message went, and a browser off its network sent nothing.
test('a message no answer comes to is asked three times under its key, then says it may be in the chat already', async () => {
 const posts = routes({ post: async () => { throw new TypeError('Failed to fetch'); }, read: session([before, hello]) });
 const screen = await conversation(talk([before, hello]));
 const box = screen.getByRole('textbox', { name: 'Message', exact: true });
 await box.fill('Plan the December campaign');
 await screen.getByRole('button', { name: 'Send', exact: true }).click();
 await expect.element(screen.getByRole('alert'), { timeout: 8000 }).toHaveTextContent('Maybe sent: the answer was lost. Send it again as it is; it never goes twice.');
 expect(posts).toHaveLength(3);
 await expect.element(box).toHaveValue('Plan the December campaign');
});

test('a message sent off the network was not sent, and says so at once', async () => {
 const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false); onTestFinished(() => online.mockRestore());
 const posts = routes({ post: async () => { throw new TypeError('Failed to fetch'); }, read: session([before, hello]) });
 const screen = await conversation(talk([before, hello]));
 await screen.getByRole('textbox', { name: 'Message', exact: true }).fill('Plan the December campaign');
 await screen.getByRole('button', { name: 'Send', exact: true }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Could not send the message. Try again.');
 expect(posts).toHaveLength(1);
});
