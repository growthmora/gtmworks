import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import ConversationView, { EngineLoaded } from '@/app/c/[slug]/conversations/[id]/conversation';
import { SidebarLive, SidebarRegion } from '@/app/sidebar-live';
import { AdvancedSettingsPart } from '@/app/settings-agent-advanced';
import { PartsReader } from '@/app/settings-part-read';
import { ReadRegion } from '@/app/settled';
import type { ConversationRecord } from '@/lib/conversation-frame';
import { settled } from '../settled';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

// #2752 (spec #2749): a region that reads holds aria-busy="true" while a read it owns is open and "false" once its answer is
// drawn, and a test waits for that with `settled`, never for a time or a count. Each region of the first slice is shown
// going busy and settling: the Conversation, its sidebar, Settings › Apps (tests/components/apps-sheet.test.tsx, the
// list's own) and an Agent's page; and the helper fails naming a region that does not.
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/chat', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/app/conversation-archive-actions', () => ({ archiveConversations: vi.fn(), markConversations: vi.fn(async () => ({ state: 'refused' })) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const busyOf = (region: Element | null) => region?.getAttribute('aria-busy');

test('the helper fails naming the region that never settles, and the one that never says it reads', async () => {
 const screen = await render(<div><section id="stuck" aria-busy="true"/><section id="silent"/></div>);
 await expect(settled(screen.container.querySelector('#stuck')!, 'the stuck list', { timeout: 100 })).rejects.toThrow('the stuck list never settled: its aria-busy is "true" after 100 ms');
 await expect(settled(screen.container.querySelector('#silent')!, 'the silent list', { timeout: 100 })).rejects.toThrow('the silent list never settled: its aria-busy is missing, so it never says it reads');
});

// #3232: a Playwright locator is followed to the element that replaced the one it first found. Here a stand-in for a
// locator runs the helper's own in-page wait on whatever its selector finds now, as Playwright does: the server's stand-in
// (always busy, `app/conversation/first-preview.tsx`) is swapped for the hydrated region, which settles later.
test('the helper follows a locator to the region that replaced the stand-in it first found', async () => {
 const screen = await render(<div id="host"><section className="swapped" aria-busy="true"/></div>);
 const host = screen.container.querySelector('#host')!;
 let reads = 0;
 const locator = { evaluate: <R, A>(run: (element: Element, arg: A) => R | Promise<R>, arg: A) => { reads += 1; return Promise.resolve(run(host.querySelector('.swapped')!, arg)); } };
 const region = locator as unknown as Parameters<typeof settled>[0];
 let done = false;
 const waiting = settled(region, 'the swapped region', { timeout: 3000 }).then(() => { done = true; });
 const hydrated = document.createElement('section'); hydrated.className = 'swapped'; hydrated.setAttribute('aria-busy', 'true');
 host.replaceChildren(hydrated);
 // The helper reads the locator again and waits on the replacement, still busy: the stand-in's leaving is not a settle.
 await expect.poll(() => reads).toBe(2);
 expect(done).toBe(false);
 hydrated.setAttribute('aria-busy', 'false');
 await waiting;
 // A region that stays and never settles still fails, naming it.
 hydrated.setAttribute('aria-busy', 'true');
 await expect(settled(region, 'the swapped region', { timeout: 100 })).rejects.toThrow('the swapped region never settled: its aria-busy is "true" after 100 ms');
});

// #4772: Playwright runs the page's wait a little after the helper's own limit began, so the helper's ends first. A failure
// then still says what the region said, "true" for one that read all along, not that it never says it reads.
test('a region that read until the time was up is named as still reading, though the page\'s own wait began later', async () => {
 const screen = await render(<div><section id="reading" aria-busy="true"/><section id="unsaid"/></div>);
 const later = (id: string) => ({ evaluate: async <R, A>(run: (element: Element, arg: A) => R | Promise<R>, arg: A) => { await new Promise<void>(next => { requestAnimationFrame(() => requestAnimationFrame(() => next())); }); return run(screen.container.querySelector(id)!, arg); } }) as unknown as Parameters<typeof settled>[0];
 await expect(settled(later('#reading'), 'the reading list', { timeout: 100 })).rejects.toThrow('the reading list never settled: its aria-busy is "true" after 100 ms');
 await expect(settled(later('#unsaid'), 'the unsaid list', { timeout: 100 })).rejects.toThrow('the unsaid list never settled: its aria-busy is missing, so it never says it reads');
});

test('the helper waits for the change itself, and a region already settled returns at once', async () => {
 const screen = await render(<div><section id="late" aria-busy="true"/><section id="done" aria-busy="false"/></div>);
 const late = screen.container.querySelector('#late')!;
 await settled(screen.container.querySelector('#done')!, 'the settled list');
 const waiting = settled(late, 'the late list');
 late.setAttribute('aria-busy', 'false');
 await waiting;
});

// The Conversation: its transcript is busy under the placeholder until the first read lands, and again while a read of the
// session is out.
test('the Conversation is busy while a read of its session is out, and settles when the page is drawn', async () => {
 const answers: ((messages: ConversationRecord['messages']) => void)[] = [];
 vi.stubGlobal('fetch', (url: string) => url.includes('&intent=read')
  ? new Promise<Response>(resolve => answers.push(messages => resolve(Response.json({ state: 'found', messages, nextOffset: messages.length, hasMore: false }))))
  : url.includes('&intent=usage') ? Promise.resolve(Response.json({})) : new Promise<Response>(() => {}));
 const frame: ConversationRecord = { conversation: { id: 'cv-settled', agent_id: null, agent_name: 'Lead', face: 'c-1' }, messages: [], usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false };
 vi.useFakeTimers({ toFake: ['Date'] });
 const screen = await render(<><div className="gw">
  <ConversationView slug="pq-learning" agent={null} details={null} company="co-1" conversation={frame.conversation} title="" writer><EngineLoaded initial={frame} team={false} owner={false} open={false}/></ConversationView>
 </div></>);
 // The first read is out: the transcript is the placeholder, and says it reads.
 await expect.poll(() => answers.length).toBe(1);
 expect(busyOf(screen.container.querySelector('.transcript'))).toBe('true');
 answers.shift()!([{ id: 1, author: 'person', author_name: 'Omar', body: 'Hello', created_at: '2026-06-10T09:41:00Z' }]);
 await expect.element(screen.getByText('Hello')).toBeVisible();
 const transcript = screen.container.querySelector('.transcript:not(.sk-hold)')!;
 await settled(transcript, 'the Conversation');
 // The person comes back to the tab a while after the last read: the session is read again, and the transcript says so.
 vi.setSystemTime(Date.now() + 5000);
 window.dispatchEvent(new Event('focus'));
 await expect.poll(() => busyOf(transcript)).toBe('true');
 expect(answers).toHaveLength(1);
 answers.shift()!([{ id: 1, author: 'person', author_name: 'Omar', body: 'Hello', created_at: '2026-06-10T09:41:00Z' }, { id: 2, author: 'agent', author_name: 'Lead', body: 'Hi, Omar.', created_at: '2026-06-10T09:41:00Z' }]);
 await settled(transcript, 'the Conversation');
 await expect.element(screen.getByText('Hi, Omar.')).toBeVisible();
});

// The sidebar's recent chats: busy while its poll is out, settled once the answer is drawn.
test('the sidebar is busy while its poll is out, and settles when the answer is drawn', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const answers: (() => void)[] = [];
 // Only its own read is the sidebar's: one the Conversation above asked as it left can come late on a busy machine.
 vi.stubGlobal('fetch', (url: string) => new Promise<Response>(resolve => { if (url.startsWith('/api/sidebar?')) answers.push(() => resolve(Response.json({ agents: { reach: 'working' }, chats: [{ id: 'c-1', title: 'Plan', at: '2026-06-10T09:41:00Z' }] }))); }));
 const screen = await render(<>
  <SidebarLive person="p-1" company="co-1" agents={['reach']} states={{ reach: 'idle' }}><SidebarRegion id="sb-recent" aria-label="Recent chats"/></SidebarLive>
 </>);
 const region = screen.container.querySelector('#sb-recent')!;
 expect(busyOf(region)).toBe('false');
 await vi.advanceTimersByTimeAsync(5000);
 await expect.poll(() => busyOf(region)).toBe('true');
 answers.shift()!();
 await settled(region, 'the sidebar', { advance: () => vi.advanceTimersByTimeAsync(0) });
});

// An Agent's page: a tabpanel drawn from parts that each read; it is busy while any of them reads.
test('the Agent page is busy while a part reads, and settles when its answer is drawn', async () => {
 const answers: (() => void)[] = [];
 vi.stubGlobal('fetch', (url: string) => new Promise<Response>(resolve => {
  if (url.endsWith('&kept=1')) { resolve(Response.json({ kept: false })); return; }
  answers.push(() => resolve(Response.json({ data: { state: 'found', categories: [] }, readAt: Date.now() })));
 }));
 const screen = await render(<><PartsReader person="p-1"/>
  <ReadRegion id="agp" role="tabpanel" aria-label="Lead"><AdvancedSettingsPart company="co-settled" agent="ag-settled" asked={1}/></ReadRegion>
 </>);
 const region = screen.container.querySelector('#agp')!;
 await expect.poll(() => answers.length).toBe(1);
 expect(busyOf(region)).toBe('true');
 answers.shift()!();
 await settled(region, 'the Agent page');
 await expect.element(screen.getByText('No setting matches your search.')).toBeVisible();
});

// A part whose read failed is asked again after a pause: the Agent page is busy through the request, not through the pause.
test('the Agent page is busy through the request of a read asked again, and settled in the pause before it', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const answers: ((good: boolean) => void)[] = [];
 vi.stubGlobal('fetch', (url: string) => new Promise<Response>(resolve => {
  if (url.endsWith('&kept=1')) { resolve(Response.json({ kept: false })); return; }
  answers.push(good => resolve(good ? Response.json({ data: { state: 'found', categories: [] }, readAt: Date.now() }) : Response.json({ data: null, readAt: 0 })));
 }));
 const screen = await render(<><PartsReader person="p-2"/>
  <ReadRegion id="agp" role="tabpanel" aria-label="Lead"><AdvancedSettingsPart company="co-retry" agent="ag-retry" asked={1}/></ReadRegion>
 </>);
 const region = screen.container.querySelector('#agp')!;
 await expect.poll(() => answers.length).toBe(1);
 answers.shift()!(false);
 await expect.poll(() => busyOf(region)).toBe('false');
 await vi.advanceTimersByTimeAsync(3000);
 await expect.poll(() => answers.length).toBe(1);
 await expect.poll(() => busyOf(region)).toBe('true');
 answers.shift()!(true);
 await settled(region, 'the Agent page');
});
