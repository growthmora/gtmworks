import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { useBoard, useEveryBoardCards } from '@/app/board-read';
import { CardWindow } from '@/app/card-window';
import { LooksProvider } from '@/lib/agent-looks-client';
import type { CompanyCard } from '@/lib/company-card.mjs';
import { fakeClock, untilDrawn } from './fake-clock';

// #5015: a read that is never answered (a phone changes network, a computer sleeps in the middle of it) is over at its limit
// and counts as one that failed: the Kanban board, what reads every board, and an open Task ask again after their pause
// instead of never again, and a Task's log offers Refresh again. The first read's answer, landing late, changes nothing.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/nile/work/kanban' }));

const company = '10000000-0000-0000-0000-000000501501';
const id = 't_5015aaaa';
// Every read is held until the test answers it, even once it is given up, so a late answer can still be sent. A limit is
// `AbortSignal.timeout`, a deadline the browser keeps and no fake clock moves, so the test ends it; the pauses are the page's
// own timers, on the fake clock.
let asked: { url: string, signal?: AbortSignal, answer: (body: object) => void }[] = [];
let limits: { ms: number, end: () => void }[] = [];
const of = (route: string) => asked.filter(read => read.url.startsWith(`${route}?`));
/** Lets everything the page has promised run, without moving the clock. */
const settled = () => new Promise(resolve => { const channel = new MessageChannel(); channel.port1.onmessage = resolve; channel.port2.postMessage(0); });
beforeEach(() => {
 asked = []; limits = []; fakeClock();
 vi.spyOn(AbortSignal, 'timeout').mockImplementation(ms => { const over = new AbortController(); limits.push({ ms, end: () => over.abort() }); return over.signal; });
 vi.stubGlobal('WebSocket', class extends EventTarget { readyState = 0; close() { this.readyState = 3; } });
 vi.stubGlobal('fetch', (url: string, options?: { signal?: AbortSignal }) => new Promise<Response>(done => { asked.push({ url, signal: options?.signal, answer: body => done(Response.json(body)) }); }));
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** The one read of `route` on its way is held past its limit. */
async function neverAnswered(route: string) {
 // Reads that go together wait a moment for each other (lib/together.mjs).
 await settled(); vi.advanceTimersByTime(10);
 await untilDrawn(() => of(route).length === 1, `the first read of ${route}`);
 expect(limits.map(limit => limit.ms), 'as long as the install\'s proxy waits for the server').toEqual([60000]);
 vi.advanceTimersByTime(59000); await settled();
 expect(of(route), 'one read at a time while an answer may still come').toHaveLength(1);
 limits[0].end(); await settled();
 expect(of(route)[0].signal?.aborted, 'its request is let go').toBe(true);
}
/** After the pause a second read is asked and drawn; the first, answered late, changes nothing. */
async function asksAgain(route: string, text: () => string | null, answerWith: (title: string) => object) {
 await neverAnswered(route);
 vi.advanceTimersByTime(3000); await settled(); vi.advanceTimersByTime(10);
 await untilDrawn(() => of(route).length === 2, `the second read of ${route}`);
 of(route)[1].answer(answerWith('Second read'));
 await untilDrawn(() => !!text()?.includes('Second read'), 'what the second read answered');
 of(route)[0].answer(answerWith('First read'));
 await settled(); await settled();
 expect(text()).toContain('Second read');
 expect(text(), 'the first read, answered late').not.toContain('First read');
}

const boardWith = (title: string) => ({ cards: [{ id, title, column: 'todo', symbol: null, agent: null, comments: 0 }], main: null, boards: [], lines: [], columns: [], manual: {} });
function One() { return <p>{useBoard(company).board?.cards.map(card => card.title)}</p>; }
function Every() { return <p>{useEveryBoardCards(company).cards?.map(card => card.title)}</p>; }

test('the Kanban board asks again after a read that is never answered', async () => {
 const screen = await render(<One/>);
 await asksAgain('/api/board', () => screen.container.textContent, boardWith);
});

test('what reads every board asks again after a read that is never answered', async () => {
 const screen = await render(<Every/>);
 await asksAgain('/api/board/every', () => screen.container.textContent, boardWith);
});

const cardWith = (title: string): { card: CompanyCard } => ({ card: {
 id, title, column: 'todo', archived: false, symbol: null, agent: null, question: null, limit: null, line: null, madeBy: null,
 createdAt: null, completedAt: null, description: '', summary: null, result: null, fieldsRead: true, priority: 0, workspaceKind: null, workspacePath: null, skills: [], goalMode: false, goalMaxTurns: null,
 modelOverride: null, providerOverride: null, effort: null, blocks: 0, failures: 0, cause: null, latest: null, steps: [], waitsFor: [], waitedBy: [], childResults: [], diagnostics: [], comments: [], review: null, activity: [], runs: [], files: [],
} });
const openCard = () => render(<LooksProvider looks={{ agents: {}, removed: {} }}><div className="gw">
 <CardWindow company={company} id={id} me="p1" seen={null} writer={false} cardHref={card => `/c/nile/work/kanban/${card}`} fileHref={() => '#'} showCard={() => {}} onBoard={() => {}} onClose={() => {}}/>
</div></LooksProvider>);

test('an open Task asks again after a read that is never answered', async () => {
 await openCard();
 await asksAgain('/api/board/card', () => document.body.textContent, cardWith);
});

test('a Task\'s log that is never answered says so and can be refreshed', async () => {
 await openCard();
 await untilDrawn(() => of('/api/board/card').length === 1, 'the Task\'s read');
 of('/api/board/card')[0].answer(cardWith('Launch'));
 await untilDrawn(() => !!document.body.textContent?.includes('Launch'), 'the Task');
 limits = [];
 document.querySelector<HTMLElement>('#cw-tab-log')?.click();
 await neverAnswered('/api/board/card/log');
 const refresh = () => [...document.querySelectorAll('button')].find(button => button.textContent === 'Refresh');
 await untilDrawn(() => refresh()?.disabled === false, 'Refresh');
 expect(document.querySelector('[role="alert"]')?.textContent, 'the log says it was not read').toBeTruthy();
 refresh()?.click();
 await untilDrawn(() => of('/api/board/card/log').length === 2, 'the second read of the log');
});
