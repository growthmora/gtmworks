import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import ConversationView, { EngineLoaded } from '@/app/c/[slug]/conversations/[id]/conversation';
import { LanguageProvider } from '@/lib/i18n-client';
import type { ConversationRecord } from '@/lib/conversation-frame';

// #1066: the reply's wait (`reply_drawn`) is reported once for a reply whose Run the page followed live to its end, on the
// browser's own clock from the live read's end until the reply is drawn; never for a reply already there when the
// Conversation opens, one that lands while the tab is hidden, or one no Run seen working came before.
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/conversations/cv-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/app/conversation-archive-actions', () => ({ archiveConversations: vi.fn() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));

let visibility: DocumentVisibilityState = 'visible';
const setVisibility = (state: DocumentVisibilityState) => { visibility = state; document.dispatchEvent(new Event('visibilitychange')); };
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); setVisibility('visible'); delete (document as { visibilityState?: unknown }).visibilityState; });

const at = '2026-11-29T09:41:00Z';
const asked = { id: 1, author: 'person' as const, author_name: 'Omar', body: 'Plan the December campaign', created_at: at };
const reply = { id: 2, author: 'agent' as const, author_name: 'Ads', body: 'Here is the December plan.', created_at: at };
const found = (messages: ConversationRecord['messages']) => Response.json({ state: 'found', messages, nextOffset: messages.length, hasMore: false });
let opens = 0;
const talk = (): ConversationRecord => ({ conversation: { id: `cv-wait-${++opens}`, agent_id: 'a-1', agent_name: 'Ads', face: 'c-1' }, messages: [], usage: null, pending: false, failed: false, working: null, canStop: false });

// The page's routes: the session holds `session()`'s messages at each read; the open Run's live read is a stream the
// test writes lines into and ends (`live`), or none when `live` is null. Every wait the page reports is kept.
const routes = (session: () => ConversationRecord['messages'] | Promise<ConversationRecord['messages']>, live: ReadableStream<Uint8Array> | null) => {
 const waits: Record<string, unknown>[] = [];
 Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
 vi.spyOn(navigator, 'sendBeacon').mockImplementation((url, body) => { if (String(url) === '/api/waits') void (body as Blob).text().then(text => waits.push(JSON.parse(text))); return true; });
 vi.stubGlobal('fetch', async (url: string) => {
  if (String(url).startsWith('/api/conversation-live?')) return live ? new Response(live) : new Response(`${JSON.stringify({ end: 'none' })}\n`);
  if (String(url).includes('&intent=usage')) return Response.json({});
  return found(await session());
 });
 return waits;
};
const stream = () => {
 let write!: (line: object) => void; let close!: () => void;
 const body = new ReadableStream<Uint8Array>({ start(controller) {
  write = line => controller.enqueue(new TextEncoder().encode(`${JSON.stringify(line)}\n`));
  close = () => controller.close();
 } });
 return { body, write: (line: object) => write(line), end: () => { write({ end: 'ended' }); close(); } };
};
const open = (initial: ConversationRecord, live: boolean) => render(<div className="gw"><LanguageProvider language="en">
 <ConversationView slug="rs-learning" agent={null} details={null} company="co-1" conversation={initial.conversation} title="" writer><EngineLoaded initial={initial} team={false} open={live}/></ConversationView></LanguageProvider></div>);
const drawnReply = () => [...document.querySelectorAll('.turns > li[data-author="agent"]')].some(turn => turn.textContent?.includes(reply.body) && !turn.hasAttribute('data-live'));
const settle = () => new Promise(resolve => setTimeout(resolve, 300));
// A session read held until the test lets it answer.
const held = () => { let answer!: () => void; const ready = new Promise<void>(resolve => { answer = resolve; }); return { ready, answer: () => answer() }; };

test('a reply whose Run the page followed live to its end is reported once, from the live end until it is drawn', async () => {
 const live = stream(); let ended = false; const after = held();
 const waits = routes(async () => { if (!ended) return [asked]; await after.ready; return [asked, reply]; }, live.body);
 await open(talk(), true);
 live.write({ run: 'run_1', steps: [], now: { tool: 'meta_ads', preview: null } });
 live.write({ delta: 'Here is the December plan.' });
 await expect.poll(() => document.querySelector('li[data-live]')).not.toBeNull();
 ended = true; const end = performance.now(); live.end();
 // The session read after the Run's end answers 400 ms later: the wait is at least that, and no more than the time to the
 // drawn reply.
 await new Promise(resolve => setTimeout(resolve, 400)); after.answer();
 await expect.poll(drawnReply).toBe(true);
 await expect.poll(() => waits.length).toBe(1);
 const drawn = performance.now() - end;
 expect(waits[0]).toEqual({ event: 'reply_drawn', company: 'co-1', conversation: expect.stringMatching(/^cv-wait-/), ms: expect.any(Number) });
 expect(waits[0].ms as number).toBeGreaterThanOrEqual(400);
 expect(waits[0].ms as number).toBeLessThanOrEqual(Math.ceil(drawn));
 expect(waits[0]).not.toHaveProperty('from');
 await settle();
 expect(waits, 'once').toHaveLength(1);
});

test('a reply already there when the Conversation opens is not reported', async () => {
 const waits = routes(() => [asked, reply], null);
 await open(talk(), false);
 await expect.poll(drawnReply).toBe(true);
 await settle();
 expect(waits).toEqual([]);
});

test('a reply that lands while the tab is hidden is not reported', async () => {
 const live = stream(); let ended = false; const after = held();
 const waits = routes(async () => { if (!ended) return [asked]; await after.ready; return [asked, reply]; }, live.body);
 await open(talk(), true);
 live.write({ run: 'run_1', steps: [], now: null });
 await expect.poll(() => document.querySelector('li[data-live]')).not.toBeNull();
 ended = true; live.end();
 setVisibility('hidden');
 after.answer();
 await expect.poll(drawnReply).toBe(true);
 setVisibility('visible');
 await settle();
 expect(waits).toEqual([]);
});

test('a reply with no Run seen working before it is not reported', async () => {
 // The live read finds the Run already ended, with no step and no word seen, and the session then holds a reply.
 const live = stream(); let ended = false;
 const waits = routes(() => ended ? [asked, reply] : [asked], live.body);
 await open(talk(), true);
 await expect.poll(() => document.querySelector('.turns > li.turn--user')).not.toBeNull();
 ended = true; live.end();
 await expect.poll(drawnReply).toBe(true);
 await settle();
 expect(waits).toEqual([]);
});
