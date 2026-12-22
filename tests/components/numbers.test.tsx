import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import type { ComponentProps } from 'react';
import { AgentsFigures, AgentsWeek } from '@/app/c/[slug]/numbers/numbers-board';
import type { UsageRow } from '@/lib/company-app-items';
import { WaitingRow } from '@/app/c/[slug]/numbers/parts';
import { LogFilters } from '@/app/c/[slug]/log/log-client';
import { i18n, locale } from '@/lib/i18n.mjs';
import type { Period } from '@/lib/numbers.mjs';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/log.css';
import '@/app/numbers.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { document.documentElement.dir = ''; vi.restoreAllMocks(); vi.unstubAllGlobals(); });

// "What the agents did this week" (#3339) draws from the board's one read: the board's Cards and the Tasks the Engine
// finished this week that a person has since archived (`archivedDone`). The live socket is stood in for by one that
// never opens, as WaitingBoard's test does.
class Socket extends EventTarget { readyState = 0; close() { this.readyState = 3; } }
let weekCompany = 0;
// `routines` is the Routines route's week (#3402): what each Agent's Routines did in the last seven days.
const week = (answer: { cards?: unknown[], archivedDone?: unknown[] }, { routines = [], role = 'owner', partial = false, routinesFail = false }: { routines?: unknown[], role?: string, partial?: boolean, routinesFail?: boolean } = {}) => {
 const company = `20000000-0000-0000-0000-${String(++weekCompany).padStart(12, '0')}`;
 vi.stubGlobal('WebSocket', Socket);
 const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
 vi.stubGlobal('fetch', async (url: string) => url.startsWith('/api/board/every?')
  ? json({ cards: [], archivedDone: [], boards: [{ slug: 'default', name: 'Default' }], ...answer })
  : url === `/api/agent-routines?company=${company}&week=7` && !routinesFail ? json({ agents: routines, partial })
  : new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } }));
 return render(<><div className="gw"><main className="numbers-page"><div className="dash"><div className="dash__inner">
  <AgentsWeek company={company} slug="rs-learning" role={role} logged={[]}/>
 </div></div></main></div></>);
};

// #3402: a Routine's runs are its Agent's week too, read from the Engine: one line a Routine, naming the Agent, the
// Routine (opening its row in Settings › Routines) and how many times it ran, and saying when its last run failed.
test('a Routine that ran this week is a line naming its Agent, the Routine and its runs, and says when its last run failed', async () => {
 const now = Math.floor(Date.now() / 1000), day = 86400, meta = { id: '3a000000-0000-0000-0000-000000000011', name: 'Meta ads manager' };
 const screen = await week({}, { routines: [{ agent: meta, routines: [
  { id: 'abc123def', name: 'Meta ads daily numbers', runs: [{ at: now - 3600 }, { at: now - day }, { at: now - 2 * day }], failed: false },
  { id: 'fed321cba', name: 'Weekly recap', runs: [{ at: now - 3 * day }], failed: true },
 ] }] });
 const line = screen.getByText(/Meta ads manager ran/).first();
 await expect.element(line).toHaveTextContent('Meta ads manager ran “Meta ads daily numbers” 3 times');
 await expect.element(screen.getByRole('link', { name: '“Meta ads daily numbers”' })).toHaveAttribute('href', '/c/rs-learning/settings?section=routines&agent=3a000000-0000-0000-0000-000000000011&routine=abc123def');
 await expect.element(screen.getByText('Meta ads manager ran “Weekly recap” once')).toBeVisible();
 expect(screen.getByText('Its last run failed').elements()).toHaveLength(1);
 expect(document.querySelector('.feed li .feed__m--failed')!.closest('li')!.textContent).toContain('Weekly recap');
 expect(screen.getByText(/No agent finished/).elements()).toHaveLength(0);
});

// #3996: the week list no longer stops silently at six lines: it says how many more there are and opens the rest in
// place, and can fold back to the first six.
test('the week says how many more lines there are and opens the rest', async () => {
 const now = Math.floor(Date.now() / 1000), meta = { id: '3a000000-0000-0000-0000-000000000011', name: 'Meta ads manager' };
 const routines = Array.from({ length: 9 }, (_, n) => ({ id: `r00${n}`, name: `Routine ${n + 1}`, runs: [{ at: now - 60 * (n + 1) }], failed: false }));
 const screen = await week({}, { routines: [{ agent: meta, routines }] });
 await expect.poll(() => document.querySelectorAll('.feed li').length).toBe(6);
 expect(document.querySelector('.feed__more')?.textContent).toContain('3 more this week');
 await screen.getByRole('button', { name: 'Show the rest' }).click();
 await expect.poll(() => document.querySelectorAll('.feed li').length).toBe(9);
 await expect.element(screen.getByText('Show fewer')).toBeVisible();
 expect(document.querySelector('.feed__more')?.textContent).not.toContain('more this week');
 await screen.getByRole('button', { name: 'Show fewer' }).click();
 await expect.poll(() => document.querySelectorAll('.feed li').length).toBe(6);
 await expect.element(screen.getByText('3 more this week')).toBeVisible();
});

// #3449 review: a Routine read that failed or answered in part says the week may show less, and never says that no
// Agent ran a Routine; a Routine read to the Engine's limit says "at least".
for (const [name, options] of [['failed', { routinesFail: true }], ['answered in part', { partial: true }]] as const) test(`a Routine read that ${name} says the week may show less, never that nothing ran`, async () => {
 const screen = await week({}, options);
 await expect.element(screen.getByText('Some routines couldn’t be read, so this week may show less than the agents did.')).toBeVisible();
 expect(screen.getByText(/No agent finished/).elements()).toHaveLength(0);
});

test('a Routine read to the Engine\'s limit says it ran at least that many times', async () => {
 const now = Math.floor(Date.now() / 1000), meta = { id: '3a000000-0000-0000-0000-000000000011', name: 'Meta ads manager' };
 const runs = Array.from({ length: 100 }, (_, n) => ({ at: now - 60 * (n + 1) }));
 await week({}, { routines: [{ agent: meta, routines: [{ id: 'abc123def', name: 'Hourly', runs, failed: false, capped: true }] }] });
 await expect.poll(() => document.querySelector('.feed li .feed__t')?.textContent).toBe('Meta ads manager ran “Hourly” at least 100 times');
 expect(document.querySelector('[data-routines-unread]')).toBeNull();
});

// #3449 review: a Routine run from Settings over Numbers refreshes the page, which draws the week with a new `asked`:
// the week is read again, and the earlier answer stays on screen until the new one comes.
test('a refresh of the page reads the Routines\' week again', async () => {
 const company = `20000000-0000-0000-0000-${String(++weekCompany).padStart(12, '0')}`;
 const now = Math.floor(Date.now() / 1000), meta = { id: '3a000000-0000-0000-0000-000000000011', name: 'Meta ads manager' };
 let runs = [{ at: now - 120 }];
 const asked: string[] = [];
 // The first answer comes at once; the refresh's is held until the test lets it go, so the earlier line is seen to stay.
 let release = () => {};
 const held = new Promise<void>(resolve => { release = resolve; });
 vi.stubGlobal('WebSocket', Socket);
 vi.stubGlobal('fetch', async (url: string) => {
  if (url.startsWith('/api/agent-routines?')) {
   asked.push(url);
   const answer = { agents: [{ agent: meta, routines: [{ id: 'abc123def', name: 'Daily', runs, failed: false }] }], partial: false };
   if (asked.length > 1) await held;
   return new Response(JSON.stringify(answer), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  return url.startsWith('/api/board/every?')
   ? new Response(JSON.stringify({ cards: [], archivedDone: [], boards: [{ slug: 'default', name: 'Default' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
   : new Response('{}', { status: 404 });
 });
 const drawn = (at: number) => <><div className="gw"><main className="numbers-page"><div className="dash"><div className="dash__inner">
  <AgentsWeek company={company} slug="rs-learning" role="owner" asked={at} logged={[]}/>
 </div></div></main></div></>;
 const screen = await render(drawn(1));
 await expect.poll(() => document.querySelector('.feed li .feed__t')?.textContent).toBe('Meta ads manager ran “Daily” once');
 runs = [{ at: now - 10 }, { at: now - 120 }];
 await screen.rerender(drawn(2));
 await expect.poll(() => asked.length).toBe(2);
 expect(document.querySelector('.feed li .feed__t')?.textContent).toBe('Meta ads manager ran “Daily” once');
 release();
 await expect.poll(() => document.querySelector('.feed li .feed__t')?.textContent).toBe('Meta ads manager ran “Daily” twice');
 expect(asked).toHaveLength(2);
});

test('a Viewer reads the Routine line with no link', async () => {
 const now = Math.floor(Date.now() / 1000), meta = { id: '3a000000-0000-0000-0000-000000000011', name: 'Meta ads manager' };
 const routines = [{ agent: meta, routines: [{ id: 'abc123def', name: 'Daily', runs: [{ at: now - 60 }, { at: now - 120 }], failed: false }] }];
 const screen = await week({}, { routines, role: 'viewer' });
 await expect.element(screen.getByText(/Meta ads manager ran/).first()).toHaveTextContent('Meta ads manager ran “Daily” twice');
 expect(document.querySelector('.feed a[data-routine]')).toBeNull();
});

// What a finger can reach and what the eye sees: the control's box grown by an invisible ring, and its inner height.
const tapArea = (node: Element) => {
 const own = node.getBoundingClientRect(), ring = getComputedStyle(node, '::before');
 const grow = ring.content === 'none' ? 0 : -(parseFloat(ring.top) || 0) - (parseFloat(ring.bottom) || 0);
 return { reach: own.height + Math.max(0, grow), seen: node.clientHeight };
};

test('on a phone the Activity log\'s filters keep the reference\'s 34px fields, each with a 44px tap area', async () => {
 await page.viewport(390, 900);
 const screen = await render(<><div className="gw"><main className="log-page">
  <LogFilters slug="rs-learning" filters={{who:'all',kind:'all',period:'all'}} people={[]} agents={[]} count={0}/>
 </main></div></>);
 const fields = screen.getByRole('group', { name: 'Log filters' }).getByRole('combobox').elements();
 expect(fields).toHaveLength(3);
 for (const field of fields) expect(tapArea(field)).toEqual({ reach: 44, seen: 34 });
});

test(`an Agent waiting for the company's key gives the reason and opens "Waiting on you"`, async () => {
 const { t } = i18n();
 const item = { kind: 'agent_key', id: 3, title: 'Writer', body: '', asked_by: '', card_id: null, conversation_id: null, created_at: '2026-06-10T09:41:00Z' };
 const screen = await render(<><div className="gw"><div className="panel-card">
  <WaitingRow t={t} slug="rs-learning" writer item={item} face={null}/>
 </div></div></>);
 const row = screen.getByRole('link');
 await expect.element(row).toHaveAttribute('href', '/c/rs-learning/approvals');
 await expect.element(row.getByText('Writer', { exact: true })).toBeVisible();
 await expect.element(row.getByText(t('waitingAgentKeyReason'), { exact: true })).toBeVisible();
 await expect.element(row.getByText(t('numbersWaitingOnYou'), { exact: true })).toBeVisible();
});

// #3339: a stopped Task is drawn at the Engine's own stop (its latest blocked/gave_up event, handed over as `stoppedAt`),
// never at the moment of the read, which the Engine's warnings name.
test('a stop is drawn at the Engine\'s own stop time, never at the moment of the read (#3339)', async () => {
 const now = Math.floor(Date.now() / 1000), at = now - 3 * 86400;
 await week({ cards: [{ id: 't_stop', title: 'Weekly report', column: 'blocked', symbol: { kind: 'failed' }, agent: { id: 'a1', name: 'Ads' }, comments: 0,
  createdAt: now - 9 * 86400, completedAt: null, stoppedAt: at, warnings: { count: 2, severity: 'error', kinds: ['gave_up'], latestAt: now } }] });
 await expect.poll(() => document.querySelector('.feed time')?.getAttribute('datetime')).toBe(new Date(at * 1000).toISOString());
 expect(document.querySelector('.feed')?.textContent).toContain('gave up after repeated failures on');
 expect(document.querySelector('.feed')?.textContent).not.toContain('Today');
});

// #3339: a Task the Engine finished this week and a person has since archived stays the week's finished work: the board's
// answer carries it beside the live Cards (`archivedDone`), and its line still opens its Card.
test('a Task finished this week stays in the week after it is archived, and an archive landing between the read\'s lists draws it once (#3339)', async () => {
 const at = Math.floor(Date.now() / 1000) - 2 * 86400;
 const card = { id: 't_archived', title: 'Weekly report', column: 'done', symbol: null, agent: { id: 'a1', name: 'Ads' }, comments: 0,
  createdAt: at - 86400, completedAt: at, stoppedAt: null, board: { slug: 'default', name: 'Default' } };
 // The same Task in both lists, as a read taken while its archive landed can hold it; the week draws one line.
 const screen = await week({ cards: [card], archivedDone: [card] });
 await expect.element(screen.getByText(/Weekly report/)).toBeVisible();
 expect(document.querySelectorAll('.feed li')).toHaveLength(1);
 expect(document.querySelector('.feed')?.textContent).toContain('task is done');
 expect(document.querySelector('.feed a')?.getAttribute('href')).toBe('/c/rs-learning/work/kanban?card=t_archived&board=default');
 await expect.poll(() => document.querySelector('.feed time')?.getAttribute('datetime')).toBe(new Date(at * 1000).toISOString());
});

// #3369: Numbers' Agents' work is the Agents' own figures for the page's period: the Tasks finished and stopped on from
// the board's read, and the runs and chats, tokens and the Engine's estimated cost from Usage's read, with the link to Usage.
let figureCompany = 0;
const figureCards = () => {
  const now = Math.floor(Date.now() / 1000), ads = { id: 'a-lead', name: 'Lead' };
  return [
    { id: 't_done', title: 'Done', column: 'done', symbol: null, agent: ads, comments: 0, createdAt: now - 3 * 86400, completedAt: now - 2 * 86400, stoppedAt: null, board: { slug: 'default', name: 'Default' } },
    { id: 't_stop', title: 'Stopped', column: 'blocked', symbol: { kind: 'failed' }, agent: ads, comments: 0, createdAt: now - 5 * 86400, completedAt: null, stoppedAt: now - 86400, board: { slug: 'default', name: 'Default' } },
    { id: 't_old', title: 'Old', column: 'done', symbol: null, agent: ads, comments: 0, createdAt: now - 41 * 86400, completedAt: now - 40 * 86400, stoppedAt: null, board: { slug: 'default', name: 'Default' } },
  ];
};
const figureRows = (company: string): UsageRow[] => [{ company_id: company, company_name: 'RS Learning', company_slug: 'rs-learning', agents: [{ id: 'a-lead', name: 'Lead' }],
  input: 6200, output: 94, sessions: 3, cost: 3.91, actual: 0.6, apiCalls: 0, daily: [], models: [], skills: [], tools: [], byKind: null }];
const stubFigures = (cards = figureCards(), archivedDone: unknown[] = [], rows?: (company: string) => UsageRow[]) => {
  const company = `30000000-0000-0000-0000-${String(++figureCompany).padStart(12, '0')}`;
  vi.stubGlobal('WebSocket', Socket);
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (url.startsWith('/api/board/every?')) return json({ cards, archivedDone, boards: [] });
    if (url.includes('kept=1')) return json({ kept: false });
    if (url.startsWith('/api/settings-parts?')) return json({ data: rows ? rows(company) : figureRows(company), readAt: 1 });
    return new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } });
  });
  return company;
};
const agentsScreen = (company: string, period: Period, canUsage = true) => {
  return <><div className="gw"><main className="numbers-page"><div className="dash"><div className="dash__inner">
    <AgentsFigures company={company} slug="rs-learning" period={period} canUsage={canUsage}/>
  </div></div></main></div></>;
};
const figureValues = () => [...document.querySelectorAll('.agent-work__figure')].map(node => [node.querySelector('dt')!.textContent, node.querySelector('dd')!.textContent]);

for (const width of [390, 1440] as const) test(`the Agents' figures show for the period at ${width}`, async () => {
  await page.viewport(width, 900);
  document.documentElement.dir = 'ltr';
  const { t } = i18n();
  const screen = await render(agentsScreen(stubFigures(), '7'));
  await expect.element(screen.getByRole('heading', { name: t('numbersAgentsWork') })).toBeVisible();
  await expect.element(screen.getByText(t('numbersAgentsWorkSub'), { exact: true })).toBeVisible();
  await expect.element(screen.getByText(t('numbersCostNote'), { exact: true })).toBeVisible();
  await expect.element(screen.getByRole('link', { name: t('numbersUsageLink') })).toHaveAttribute('href', '/c/rs-learning/settings?section=usage');
  const num = (value: number) => new Intl.NumberFormat(locale).format(value);
  await expect.poll(figureValues).toEqual([
    [t('numbersTasksFinished'), num(1)],
    [t('numbersTasksStopped'), num(1)],
    [t('numbersRunsChats'), num(3)],
    [t('numbersTokens'), num(6294)],
    [t('numbersCost'), new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD' }).format(3.91)],
  ]);
  const grid = document.querySelector('.agent-work__figures')!;
  expect(getComputedStyle(grid).gridTemplateColumns.split(' ')).toHaveLength(width === 390 ? 2 : 5);
  expect(document.querySelector('.dash__inner')!.scrollWidth).toBeLessThanOrEqual(document.querySelector('.dash__inner')!.clientWidth + 1);
  for (const key of ['numbersTasksFinished', 'numbersTasksStopped', 'numbersRunsChats', 'numbersTokens', 'numbersCost']) await expect.element(screen.getByText(t(key), { exact: true })).toBeVisible();
});

// The 30-day period counts a finished Task archived nine days ago, which the seven-day period leaves out.
test('the figures follow the page’s period', async () => {
  await page.viewport(1440, 900);
  const archived = { id: 't_archived', title: 'Archived', column: 'done', symbol: null, agent: { id: 'a-lead', name: 'Lead' }, comments: 0,
    createdAt: Math.floor(Date.now() / 1000) - 10 * 86400, completedAt: Math.floor(Date.now() / 1000) - 9 * 86400, stoppedAt: null, board: { slug: 'default', name: 'Default' } };
  const company = stubFigures(figureCards(), [archived]);
  const screen = await render(agentsScreen(company, '7'));
  await expect.poll(() => figureValues()[0]).toEqual(['Tasks finished', '1']);
  await expect.element(screen.getByRole('link', { name: 'See usage' })).toHaveAttribute('href', '/c/rs-learning/settings?section=usage');
  await screen.rerender(agentsScreen(company, '30'));
  await expect.poll(() => figureValues()[0]).toEqual(['Tasks finished', '2']);
  // #3369: the link opens Usage on the same period the figures count.
  await expect.element(screen.getByRole('link', { name: 'See usage' })).toHaveAttribute('href', '/c/rs-learning/settings?section=usage&period=30');
});

// #3369: one profile the Engine did not answer makes the usage figures unknown, never a subtotal of the other profiles.
test('a partial usage read shows the usage figures as unavailable, never a subtotal', async () => {
  await page.viewport(1440, 900);
  const company = stubFigures(figureCards(), [], id => [
    ...figureRows(id),
    { company_id: id, company_name: 'RS Learning', company_slug: 'rs-learning', agents: [{ id: 'a-other', name: 'Other' }], input: null, output: null, sessions: null, cost: null, actual: null, apiCalls: null, daily: null, models: null, skills: null, tools: null, byKind: null },
  ]);
  const screen = await render(agentsScreen(company, '7'));
  await expect.poll(() => figureValues()).toEqual([
    ['Tasks finished', '1'],
    ['Tasks stopped', '1'],
    ['Runs and chats', '—'],
    ['Tokens', '—'],
    ['Estimated cost', '—'],
  ]);
  expect(screen.getByLabelText('Unavailable').elements().map(node => node.textContent)).toEqual(['—', '—', '—']);
});

test('a reader who may not open Usage sees no Agents’ figures, and no usage is asked of the server', async () => {
  let usageAsked = false;
  vi.stubGlobal('WebSocket', Socket);
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.startsWith('/api/settings-parts?')) usageAsked = true;
    return new Response(JSON.stringify({ cards: [], boards: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  await render(agentsScreen('30000000-0000-0000-0000-000000009999', '7', false));
  await expect.poll(() => document.querySelector('.agent-work')).toBeNull();
  expect(usageAsked).toBe(false);
});
