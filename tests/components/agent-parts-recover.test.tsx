import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import type { ComponentProps } from 'react';
import { AgentWebhooks } from '@/app/agent-webhooks';
import { AgentPlugins } from '@/app/agent-plugins';
import { AgentQuickCommands } from '@/app/agent-quick-commands';
import { AgentRoutines } from '@/app/agent-routines';
import { AgentMemoryPart } from '@/app/agent-details-parts';
import { AgentNeeds } from '@/app/agent-usage';
import { AgentWorking } from '@/app/agent-working';
import { AgentSafety } from '@/app/agent-safety';
import { AgentMemoryWorks } from '@/app/agent-memory-works';
import { AgentLearning } from '@/app/agent-learning';
import { ToastHost } from '@/app/toast';
import type { Routine } from '@/lib/engine.mjs';
import { fakeClock, nextTask, untilDrawn } from './fake-clock';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs/agents/ag-1', useSearchParams: () => new URLSearchParams(), useParams: () => ({ slug: 'rs' }) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

// #4222: the parts of an Agent's page when their reads and acts go wrong: a part that could not be read is read again by its
// button, one press makes one thing, and a lost answer says it may be done and shows the list as it is now.
const lost = async (): Promise<Response> => { throw new TypeError('Failed to fetch'); };
const answers = (get: () => Response | Promise<Response>, post: (body: Record<string, unknown>) => Response | Promise<Response> = lost) => {
 const posts: Record<string, unknown>[] = []; const reads = { count: 0 };
 vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => { if (init?.method === 'POST') { const body = JSON.parse(String(init.body)) as Record<string, unknown>; posts.push(body); return post(body); } reads.count += 1; return get(); }));
 return { posts, reads };
};
const hook = { name: 'new-lead', description: '', events: [], deliver: 'log', prompt: 'Add it to Triage', url: 'https://engine.test/webhooks/new-lead', enabled: true, secretSet: true };
const alerts = () => [...document.querySelectorAll('[role="alert"]')].map(line => line.textContent).join(' ');

test('one press on Make the webhook makes one, and a lost answer says it may be done over the list read again', async () => {
 let items: typeof hook[] = []; let settle = (_: Response) => { void _; };
 const { posts } = answers(() => Response.json({ enabled: true, items }), () => new Promise<Response>(resolve => { settle = resolve; }));
 const screen = await render(<AgentWebhooks company="co-1" agent="ag-1" owner/>);
 await screen.getByRole('button', { name: 'Add a webhook' }).click();
 await userEvent.fill(screen.getByRole('textbox', { name: 'Name' }), 'new-lead');
 await userEvent.fill(screen.getByRole('textbox', { name: 'What to do with the event' }), 'Add it to Triage');
 const make = screen.getByRole('button', { name: 'Make the webhook' }).element() as HTMLButtonElement;
 make.click(); make.click();
 await expect.poll(() => posts.length).toBe(1);
 items = [hook]; settle(Response.json({ ok: true, item: hook, secret: 'whsec_1' }));
 await expect.element(screen.getByText('whsec_1')).toBeVisible();
 expect(posts).toHaveLength(1);
 // The network goes: a press says so, where it said nothing.
 answers(() => Response.json({ enabled: true, items: [{ ...hook, enabled: false }] }));
 await screen.getByRole('button', { name: 'Turn off' }).click();
 await expect.poll(alerts).toContain('this may be done');
 await expect.element(screen.getByRole('button', { name: 'Turn on' })).toBeEnabled();
});

test('quick commands that could not be read have Try again, which reads them', async () => {
 answers(() => Response.json({ error: 'quickCommandsFailed' }, { status: 502 }));
 const screen = await render(<AgentQuickCommands company="co-1" agent="ag-1" owner={false}/>);
 await expect.poll(alerts).toContain('can’t be read now');
 answers(() => Response.json({ commands: [{ name: 'recap', target: '/plan recap' }] }));
 await screen.getByRole('button', { name: 'Try again' }).click();
 await expect.element(screen.getByText('/recap')).toBeVisible();
});

test('Routines that could not be read have Try again; one whose answer was lost says it may be made and reads the list again', async () => {
 let down = true;
 const { posts, reads } = answers(() => down ? Response.json({ error: 'routineFailed' }, { status: 502 }) : Response.json({ routines: [] }));
 const screen = await render(<><ToastHost/><AgentRoutines company="co-1" agent="ag-1" name="Lead" canManage canWrite/></>);
 await expect.poll(alerts).toContain('This agent’s routines can’t be read right now.');
 down = false;
 await screen.getByRole('button', { name: 'Try again' }).click();
 await screen.getByRole('button', { name: 'Add', exact: true }).click();
 await userEvent.fill(screen.getByRole('textbox'), 'Every day at 9am write the summary');
 const before = reads.count;
 await userEvent.keyboard('{Enter}');
 await expect.poll(alerts).toContain('No answer came, so this may be done.');
 expect(posts).toHaveLength(1);
 await expect.poll(() => reads.count).toBe(before + 1);
});

test('Routines that can never be read there, answered 404, say so with no Try again, where a failed read keeps it', async () => {
 answers(() => Response.json({ error: 'routineNotFound' }, { status: 404 }));
 const shared = await render(<AgentRoutines company="co-1" agent="ag-1" name="Lead" canManage canWrite/>);
 await expect.poll(alerts).toContain('This agent’s routines can’t be read right now.');
 expect(shared.getByRole('button', { name: 'Try again' }).elements()).toHaveLength(0);
 await shared.unmount();
 answers(() => Response.json({ error: 'routineFailed' }, { status: 502 }));
 const failed = await render(<AgentRoutines company="co-1" agent="ag-1" name="Lead" canManage canWrite/>);
 await expect.element(failed.getByRole('button', { name: 'Try again' })).toBeVisible();
});

// #5031: a read that is never answered (a phone changed network, a computer slept) held its part on its loading lines for
// good, and its place among the four reads Settings and the details open at once.
const says = (words: string) => document.body.textContent?.includes(words) ?? false;
const memoryOf = (agent: string) => <AgentMemoryPart key={agent} company="co-1" agent={{ id: agent, name: agent }} canReset={false} canEdit={false} canForget={false}/>;
const remembers = (text: string) => Response.json({ notes: [{ id: 'memory:memory:0:4d2c1b0a9f8e', text }], main: false });
const unreadMemory = 'can’t be read right now';
/** Each read's answer, given when the test says, whatever became of the read. */
const held = () => {
 const reads: { url: string, signal?: AbortSignal | null, answer: (response: Response) => void }[] = [];
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => new Promise<Response>(answer => { reads.push({ url, signal: init?.signal, answer }); }));
 return reads;
};

test('a part of the details whose read is never answered says so and asks again, and the first one\'s late answer changes nothing', async () => {
 const reads = held(); fakeClock();
 const screen = await render(memoryOf('ag-1'));
 await untilDrawn(() => reads.length === 1, 'the read');
 // A slow Engine's answer is still waited for.
 await vi.advanceTimersByTimeAsync(55_000);
 expect(says(unreadMemory)).toBe(false);
 expect(reads[0].signal?.aborted).toBe(false);
 await vi.advanceTimersByTimeAsync(5000);
 await untilDrawn(() => says(unreadMemory), 'the part that could not be read');
 expect(reads[0].signal?.aborted).toBe(true);
 await vi.advanceTimersByTimeAsync(3000);
 expect(reads).toHaveLength(2);
 reads[1].answer(remembers('Prefers short subject lines.'));
 await untilDrawn(() => says('Prefers short subject lines.'), 'the notes');
 reads[0].answer(remembers('Prefers long subject lines.'));
 for (let task = 0; task < 5; task++) await nextTask();
 expect(says('Prefers long subject lines.')).toBe(false);
 await screen.unmount();
});

test('an answer that stops before its body ends is given up on as one never answered', async () => {
 const reads = held(); fakeClock();
 const screen = await render(memoryOf('ag-1'));
 await untilDrawn(() => reads.length === 1, 'the read');
 reads[0].answer(new Response(new ReadableStream({ start: body => body.enqueue(new TextEncoder().encode('{"notes":[')) })));
 await vi.advanceTimersByTimeAsync(60_000);
 await untilDrawn(() => says(unreadMemory), 'the part that could not be read');
 await screen.unmount();
});

test('four reads that are never answered do not hold the parts behind them, whose own time starts once they are sent', async () => {
 const reads = held(); fakeClock();
 const screen = await render(<>{['ag-1', 'ag-2', 'ag-3', 'ag-4', 'ag-5'].map(memoryOf)}</>);
 await untilDrawn(() => reads.length === 4, 'the first four reads');
 await vi.advanceTimersByTimeAsync(60_000);
 expect(reads.map(read => new URL(read.url, 'http://gtmworks').searchParams.get('agent'))).toEqual(['ag-1', 'ag-2', 'ag-3', 'ag-4', 'ag-5']);
 await vi.advanceTimersByTimeAsync(2000);
 expect(reads[4].signal?.aborted).toBe(false);
 reads[4].answer(remembers('Prefers short subject lines.'));
 await untilDrawn(() => says('Prefers short subject lines.'), 'the fifth part');
 await screen.unmount();
});

test('an Agent\'s Routines whose read is never answered say so, and what the page says of a failed one is asked again', async () => {
 const reads = held(); fakeClock();
 const failed = { id: 'r-1', name: 'Weekly report', prompt: 'Write it', lastStatus: 'failed' } as Routine;
 const list = await render(<AgentRoutines company="co-1" agent="ag-1" name="Lead" canManage={false} canWrite={false}/>);
 await vi.advanceTimersByTimeAsync(10);
 expect(reads).toHaveLength(1);
 await vi.advanceTimersByTimeAsync(60_000);
 await untilDrawn(() => says('This agent’s routines can’t be read right now.'), 'the list that could not be read');
 await list.unmount();
 const needs = await render(<AgentNeeds company="co-1" agent="ag-1" slug="rs"/>);
 await vi.advanceTimersByTimeAsync(10);
 // The read given up on is not the one a part drawn after it shares.
 expect(reads).toHaveLength(2);
 await vi.advanceTimersByTimeAsync(63_010);
 expect(reads).toHaveLength(3);
 reads[2].answer(Response.json({ routines: [failed] }));
 await untilDrawn(() => says('Weekly report'), 'the Routine that failed');
 await needs.unmount();
});

// #5054: the same for the parts that read the Agent's webhooks, plugins and quick commands. A plugins' read waits for the
// Engine's gateway for up to a minute on the server, so it has longer.
for (const [part, drawnPart, unread, limit, found, shown] of [
 ['webhooks', <AgentWebhooks key="part" company="co-1" agent="ag-1" owner/>, 'The webhooks can’t be read now.', 60_000, { items: [hook] }, 'new-lead'],
 ['plugins', <AgentPlugins key="part" company="co-1" agent="ag-1" name="Lead" owner/>, 'The plugins can’t be read now.', 75_000,
  { own: true, plugins: [{ name: 'notes', key: 'notes', title: 'Field notes', description: '', version: '1', tier: 'official', maintainer: '', on: true, why: '', trying: false, missing: [] }] }, 'Field notes'],
 ['quick commands', <AgentQuickCommands key="part" company="co-1" agent="ag-1" owner/>, 'The quick commands can’t be read now.', 60_000, { commands: [{ name: 'recap', target: '/plan recap' }] }, '/recap'],
] as const) test(`${part} whose read is never answered say so, are read again by Try again, and a read is cancelled once its part is left`, async () => {
 const reads = held(); fakeClock();
 const screen = await render(drawnPart);
 await untilDrawn(() => reads.length === 1, 'the read');
 await vi.advanceTimersByTimeAsync(limit - 1000);
 expect(says(unread), 'a slow answer is still waited for').toBe(false);
 expect(reads[0].signal?.aborted).toBe(false);
 await vi.advanceTimersByTimeAsync(1000);
 await untilDrawn(() => says(unread), 'the part that could not be read');
 expect(reads[0].signal?.aborted).toBe(true);
 const again = () => [...document.querySelectorAll<HTMLButtonElement>('[role="alert"] button')].find(button => button.textContent === 'Try again')!;
 again().click();
 await untilDrawn(() => reads.length === 2, 'the read asked again');
 // Its answer stops before its body ends.
 reads[1].answer(new Response(new ReadableStream({ start: body => body.enqueue(new TextEncoder().encode('{"')) })));
 await vi.advanceTimersByTimeAsync(limit);
 await untilDrawn(() => says(unread), 'the part that could not be read again');
 again().click();
 await untilDrawn(() => reads.length === 3, 'the third read');
 reads[2].answer(Response.json(found));
 await untilDrawn(() => says(shown), 'the part');
 expect(says(unread)).toBe(false);
 await screen.unmount();
 const left = await render(drawnPart);
 await untilDrawn(() => reads.length === 4, 'the read of a part drawn again');
 await left.unmount();
 expect(reads[3].signal?.aborted, 'the first read of a part that was left').toBe(true);
 const failed = await render(drawnPart);
 await untilDrawn(() => reads.length === 5, 'the read');
 reads[4].answer(new Response('{}', { status: 502 }));
 await untilDrawn(() => says(unread), 'the part that could not be read');
 again().click();
 await untilDrawn(() => reads.length === 6, 'the read asked again');
 await failed.unmount();
 expect(reads[5].signal?.aborted, 'the read asked again of a part that was left').toBe(true);
});

const plugin = { name: 'notes', key: 'notes', title: 'Field notes', description: '', version: '1', tier: 'official', maintainer: '', on: true, why: '', trying: false, missing: [] };
test('the plugins read again after a switch are cancelled once their part is left', async () => {
 const signals: (AbortSignal | null | undefined)[] = [];
 vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
  if (init?.method === 'POST') return Response.json({ state: 'off' });
  signals.push(init?.signal);
  return signals.length === 1 ? Response.json({ own: true, plugins: [plugin] }) : new Promise<Response>(() => {});
 });
 const screen = await render(<AgentPlugins company="co-1" agent="ag-1" name="Lead" owner/>);
 await screen.getByRole('switch', { name: 'Field notes' }).click();
 await vi.waitFor(() => expect(signals).toHaveLength(2));
 expect(signals[1]?.aborted).toBe(false);
 await screen.unmount();
 expect(signals[1]?.aborted).toBe(true);
});

// #5072: an act that is never answered kept its part busy for good. Past the time the server gives it, it may have been done.
const cut = () => new Response(new ReadableStream({ start: body => body.enqueue(new TextEncoder().encode('{"')) }));
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find(one => one.textContent === name || one.getAttribute('aria-label') === name)!;
for (const [part, drawnPart, limit, before, after, press, shown] of [
 ['webhooks', <AgentWebhooks key="part" company="co-1" agent="ag-1" owner/>, 75_000, { items: [hook] }, { items: [{ ...hook, enabled: false }] }, () => button('Turn off') ?? button('Turn on'), () => !!button('Turn on')],
 ['plugins', <AgentPlugins key="part" company="co-1" agent="ag-1" name="Lead" owner/>, 500_000, { own: true, plugins: [plugin] }, { own: true, plugins: [{ ...plugin, on: false }] },
  () => document.querySelector<HTMLButtonElement>('[role="switch"]')!, () => document.querySelector('[role="switch"]')?.getAttribute('aria-checked') === 'false'],
 ['quick commands', <AgentQuickCommands key="part" company="co-1" agent="ag-1" owner/>, 60_000, { commands: [{ name: 'recap', target: '/plan recap' }, { name: 'weekly', target: '/plan week' }] }, { commands: [{ name: 'weekly', target: '/plan week' }] },
  () => button('Remove /weekly'), () => !says('/recap')],
] as const) test(`${part} whose act is never answered, or whose answer stops before its end, say it may be done, are read again and can be pressed again`, async () => {
 const acts: { signal?: AbortSignal | null, answer: (response: Response) => void }[] = []; let reads = 0; let list: unknown = before;
 vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
  if (init?.method !== 'POST') { reads += 1; return Promise.resolve(Response.json(list)); }
  return new Promise<Response>(answer => { acts.push({ signal: init.signal, answer }); });
 });
 fakeClock();
 const screen = await render(drawnPart);
 await untilDrawn(() => !!press(), 'the part');
 press().click();
 await untilDrawn(() => acts.length === 1, 'the act');
 await vi.advanceTimersByTimeAsync(limit - 1000);
 expect(says('this may be done'), 'a slow answer is still waited for').toBe(false);
 expect(acts[0].signal?.aborted).toBe(false);
 list = after;
 await vi.advanceTimersByTimeAsync(1000);
 await untilDrawn(() => alerts().includes('this may be done') && shown(), 'what became of the act, over the list read again');
 expect(acts[0].signal?.aborted).toBe(true);
 expect(reads).toBe(2);
 await untilDrawn(() => !press().disabled && press().getAttribute('aria-disabled') !== 'true', 'the part free again');
 press().click();
 await untilDrawn(() => acts.length === 2, 'the act pressed again');
 expect(says('this may be done')).toBe(false);
 acts[1].answer(cut());
 await vi.advanceTimersByTimeAsync(limit);
 await untilDrawn(() => alerts().includes('this may be done') && reads === 3, 'what became of the act whose answer stopped');
 await screen.unmount();
});

test('a plugin whose Remove is never answered and that is gone from the list read again gives the focus to the part\'s title', async () => {
 let plugins = [plugin];
 vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => init?.method === 'POST' ? new Promise<Response>(() => {}) : Promise.resolve(Response.json({ own: true, plugins })));
 fakeClock();
 const screen = await render(<AgentPlugins company="co-1" agent="ag-1" name="Lead" owner/>);
 await untilDrawn(() => says('Field notes'), 'the part');
 button('Remove Field notes').click();
 await untilDrawn(() => !!button('Remove it'), 'the question');
 button('Remove it').click();
 plugins = [];
 await vi.advanceTimersByTimeAsync(500_000);
 await untilDrawn(() => !says('Field notes'), 'the list read again');
 await untilDrawn(() => document.activeElement?.textContent === 'Plugins', 'the focus');
 await screen.unmount();
});

// The install's proxy ends a request after a minute with a page of its own, while the server is still at the act.
const proxyEnded = () => new Response('<html><h1>504 Gateway Time-out</h1></html>', { status: 504, headers: { 'Content-Type': 'text/html' } });
test('an act the proxy ended while the server was still at it says it may be done, where a refusal of the app\'s own does not', async () => {
 const { reads } = answers(() => Response.json({ commands: [{ name: 'recap', target: '/plan recap' }] }), proxyEnded);
 const screen = await render(<AgentQuickCommands company="co-1" agent="ag-1" owner/>);
 await screen.getByRole('button', { name: 'Remove /recap' }).click();
 await expect.poll(alerts).toContain('this may be done');
 await expect.poll(() => reads.count).toBe(2);
 answers(() => Response.json({ commands: [] }), () => Response.json({ error: 'quickCommandsFailed' }, { status: 502 }));
 await screen.getByRole('button', { name: 'Remove /recap' }).click();
 await expect.poll(alerts).toContain('The Engine did not answer. Try again.');
});

// #5356: while the Engine restarts, a part's route still answers 200, with the Engine's part of it null. That is a read that
// failed: it is asked again by the hook's own pauses, what came is drawn, and an unread answer never takes it away.
const engineSettings = (personality: string, readAt: number) => ({ agents: [{ id: 'ag-1', name: 'Lead', own: true, settings: [
 { key: 'display.personality', value: personality }, { key: 'compression.enabled', value: true }, { key: 'approvals.mode', value: 'manual' }] }], readAt });
const unreadSettings = { agents: [{ id: 'ag-1', name: 'Lead', own: true, settings: null }], readAt: 1 };
const works = { on: true, peopleOn: true, limit: 2200, peopleLimit: 1375, nudge: 10 };
const provider = { active: '', providers: [{ name: 'mem0', description: 'Facts it keeps', status: 'ready' }] };
const journey = [{ id: 's-1', kind: 'note', label: 'Prefers short subject lines', at: null, by: null, pinned: false }];
const curator = { enabled: true, paused: false, intervalHours: 24, lastRunAt: null, staleAfterDays: 30, archiveAfterDays: 90 };
const working = <AgentWorking key="part" company="co-1" agent="ag-1" name="Lead" owner/>;
const safety = <AgentSafety key="part" company="co-1" agent="ag-1" name="Lead" owner/>;
const memory = (agent = 'ag-1') => <AgentMemoryWorks company="co-1" agent={agent} name="Lead" owner/>;
const learning = (agent = 'ag-1') => <AgentLearning company="co-1" agent={agent} name="Lead" chatHref="/c/rs/chat/ag-1" lastChatHref={null} writer={false} manager>{null}</AgentLearning>;
const trying = 'Trying again…';
const settle = async () => { for (let task = 0; task < 5; task++) await nextTask(); };
const tryAgains = () => [...document.querySelectorAll<HTMLButtonElement>('[role="alert"] button')].filter(one => one.textContent === 'Try again');

for (const [part, drawnPart, unread, found, shown, kept] of [
 ['Personality and context', working, unreadSettings, engineSettings('concise', 2), () => document.querySelector('#aw-pers-concise')?.getAttribute('aria-checked') === 'true', null],
 ['the safety part', safety, unreadSettings, engineSettings('', 2), () => document.querySelector('#sa-mode-manual')?.getAttribute('aria-checked') === 'true', null],
 ['how its memory works', memory(), { state: 'found', own: true, settings: null, provider, readAt: 1 }, { state: 'found', own: true, settings: works, provider, readAt: 2 }, () => !!document.querySelector('#mw-on'), () => !!document.querySelector('#lm-mem0')],
 ['the long-term memory', memory(), { state: 'found', own: true, settings: works, provider: null, readAt: 1 }, { state: 'found', own: true, settings: works, provider, readAt: 2 }, () => !!document.querySelector('#lm-mem0'), () => !!document.querySelector('#mw-on')],
 ['the learning journey', learning(), { state: 'found', own: true, journey: null, curator }, { state: 'found', own: true, journey, curator }, () => says('Prefers short subject lines'), () => !!button('Run now')],
 ['the curator', learning(), { state: 'found', own: true, journey, curator: null }, { state: 'found', own: true, journey, curator }, () => !!button('Run now'), () => says('Prefers short subject lines')],
] as const) test(`${part} the Engine did not answer for recovers by itself, and by Try again at once with one request`, async () => {
 const reads = held(); fakeClock();
 const screen = await render(drawnPart);
 await untilDrawn(() => reads.length === 1, 'the read');
 reads[0].answer(Response.json(unread));
 await untilDrawn(() => says(trying), 'the line that says it is tried again');
 expect(shown()).toBe(false);
 if (kept) expect(kept(), 'the half that came').toBe(true);
 expect(tryAgains()).toHaveLength(1);
 // The hook's own pauses: 3 seconds, then 10.
 await vi.advanceTimersByTimeAsync(2999); expect(reads).toHaveLength(1);
 await vi.advanceTimersByTimeAsync(1); expect(reads).toHaveLength(2);
 reads[1].answer(Response.json(unread));
 await untilDrawn(() => tryAgains()[0]?.getAttribute('aria-disabled') !== 'true', 'the pause');
 await vi.advanceTimersByTimeAsync(9999); expect(reads).toHaveLength(2);
 // By the keyboard, before the pause ends; a second press while that read is out asks nothing more.
 tryAgains()[0].focus();
 await userEvent.keyboard('{Enter}');
 await untilDrawn(() => reads.length === 3, 'the read asked at once');
 await untilDrawn(() => tryAgains()[0]?.getAttribute('aria-disabled') === 'true', 'the button that waits');
 tryAgains()[0].click();
 await vi.advanceTimersByTimeAsync(20_000);
 expect(reads).toHaveLength(3);
 reads[2].answer(Response.json(found));
 await untilDrawn(shown, 'the part');
 if (kept) expect(kept()).toBe(true);
 expect(says(trying)).toBe(false);
 await vi.advanceTimersByTimeAsync(60_000);
 expect(reads, 'a part that was read is not asked again').toHaveLength(3);
 await screen.unmount();
 // Left while its next read waits, it asks no more.
 const left = await render(drawnPart);
 await untilDrawn(() => reads.length === 4, 'the read of a part drawn again');
 reads[3].answer(Response.json(unread));
 await untilDrawn(() => says(trying), 'the line');
 await left.unmount();
 await vi.advanceTimersByTimeAsync(60_000);
 expect(reads).toHaveLength(4);
});

test('a part already drawn keeps its values when a later read comes back unread, and is asked again', async () => {
 const reads: string[] = []; let answer: unknown = { state: 'found', own: true, journey, curator };
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => { if (init?.method === 'POST') return Response.json({ state: 'paused' }); reads.push(url); return Response.json(answer); });
 fakeClock();
 const screen = await render(<><ToastHost/>{learning()}</>);
 await untilDrawn(() => !!button('Pause'), 'the curator');
 answer = { state: 'found', own: true, journey: null, curator: null };
 button('Pause').click();
 await untilDrawn(() => reads.length === 2, 'the read after the act');
 await settle();
 expect(says('Prefers short subject lines')).toBe(true);
 expect(!!button('Pause')).toBe(true);
 expect(says(trying)).toBe(false);
 answer = { state: 'found', own: true, journey, curator: { ...curator, paused: true } };
 await vi.advanceTimersByTimeAsync(3000);
 await untilDrawn(() => !!button('Resume'), 'the curator as it is now');
 await screen.unmount();
});

test('a value saved while the other half is asked again stands over an unread answer', async () => {
 const reads: number[] = []; let settings: unknown = works;
 vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
  if (init?.method === 'POST') return Response.json({ value: false, savedAt: 50 });
  reads.push(1); return Response.json({ state: 'found', own: true, settings, provider: null, readAt: reads.length === 1 ? 10 : 100 }); });
 fakeClock();
 const keeps = () => document.querySelector('#mw-on')?.getAttribute('aria-checked');
 const screen = await render(<><ToastHost/>{memory('ag-saved')}</>);
 await untilDrawn(() => keeps() === 'true', 'the switch');
 document.querySelector<HTMLButtonElement>('#mw-on')!.click();
 await untilDrawn(() => keeps() === 'false' && !document.querySelector('#mw-on')!.hasAttribute('aria-busy'), 'the saved value');
 settings = null;
 await vi.advanceTimersByTimeAsync(3000);
 await untilDrawn(() => reads.length === 2, 'the read asked again');
 await settle();
 expect(keeps()).toBe('false');
 await screen.unmount();
});

test('a save still under way stays drawn as saving when the read asked again comes back unread', async () => {
 let reads = 0; let finish = (_: Response) => { void _; };
 vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
  if (init?.method === 'POST') return new Promise<Response>(resolve => { finish = resolve; });
  reads += 1; return Promise.resolve(Response.json({ state: 'found', own: true, settings: reads === 1 ? works : null, provider: null, readAt: reads })); });
 fakeClock();
 const box = () => document.querySelector('#mw-on')!;
 const screen = await render(<><ToastHost/>{memory('ag-saving')}</>);
 await untilDrawn(() => !!box(), 'the switch');
 (box() as HTMLButtonElement).click();
 await untilDrawn(() => box().getAttribute('aria-busy') === 'true', 'the save under way');
 await vi.advanceTimersByTimeAsync(3000);
 await untilDrawn(() => reads === 2, 'the read asked again');
 await settle();
 expect([box().getAttribute('aria-busy'), box().getAttribute('aria-checked')]).toEqual(['true', 'false']);
 finish(Response.json({ value: false, savedAt: 50 }));
 await untilDrawn(() => !box().hasAttribute('aria-busy'), 'the save done');
 expect(box().getAttribute('aria-checked')).toBe('false');
 await screen.unmount();
});

test('an Agent on a shared profile is an answer, not asked again, and one Agent\'s kept values are never drawn as another\'s', async () => {
 const reads = held(); fakeClock();
 const screen = await render(learning('ag-shared'));
 await untilDrawn(() => reads.length === 1, 'the read');
 reads[0].answer(Response.json({ state: 'found', own: false, journey: null, curator: null }));
 await untilDrawn(() => says('Shares the Company’s Engine space'), 'the shared line');
 expect(says(trying)).toBe(false);
 await vi.advanceTimersByTimeAsync(60_000);
 expect(reads).toHaveLength(1);
 await screen.rerender(learning('ag-1'));
 await untilDrawn(() => reads.length === 2, 'the next Agent\'s read');
 reads[1].answer(Response.json({ state: 'found', own: true, journey, curator }));
 await untilDrawn(() => says('Prefers short subject lines'), 'its journey');
 await screen.rerender(learning('ag-2'));
 await untilDrawn(() => reads.length === 3, 'the third Agent\'s read');
 reads[2].answer(Response.json({ state: 'found', own: true, journey: null, curator: null }));
 await untilDrawn(() => says(trying), 'its unread line');
 expect(says('Prefers short subject lines')).toBe(false);
 await screen.unmount();
});
