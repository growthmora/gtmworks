import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import type { ComponentProps } from 'react';
import { UsageSection } from '@/app/settings-section-parts';
import { Head } from '@/app/settings-page-parts';
import { i18n, locale } from '@/lib/i18n.mjs';
import { usageMoney } from '@/lib/settings-sections.mjs';
import type { UsageRow } from '@/lib/company-app-items';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/settings', useParams: () => ({ slug: 'pq-learning' }), useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(async () => { document.documentElement.dir = ''; await page.viewport(1440, 900); });

// #3369: the Usage section's total, its per-day and its per-model cost, each Agent's way to its chat, and the line that
// says why the Per model table adds up to more than the totals. Two profiles of one company: the Lead's and the Writer's.
const rows: UsageRow[] = [
  { company_id: 'pq', company_name: 'PQ Learning', company_slug: 'pq-learning', agents: [{ id: 'a-lead', name: 'Lead' }], input: 1200, output: 34, sessions: 2, cost: 0.77, actual: 0.6, apiCalls: 5,
    daily: [{ day: '2026-12-14', sessions: 2, cost: 0.77, input: 1200, output: 34, apiCalls: 5 }], models: [{ model: 'anthropic/claude-opus-4.6', input: 1200, output: 34, sessions: 2, cost: 0.77 }],
    skills: [{ skill: 'Brand voice', views: 3, edits: 1, total: 4, lastUsed: '2026-12-14T10:00:00.000Z' }],
    tools: [{ tool: 'web_search', count: 8, percentage: 80 }, { tool: 'read_file', count: 2, percentage: 20 }],
    byKind: { conversations: 800, teamChat: 0, tasks: 434, routines: 0, other: 0 }, hours: [0, 1, ...Array(22).fill(0)], streak: 4, failedRun: true },
  { company_id: 'pq', company_name: 'PQ Learning', company_slug: 'pq-learning', agents: [{ id: 'a-writer', name: 'Writer' }], input: 5000, output: 60, sessions: 1, cost: 3.14, actual: 0, apiCalls: 2,
    daily: [{ day: '2026-12-13', sessions: 1, cost: 3.14, input: 5000, output: 60, apiCalls: 2 }], models: [{ model: 'openai/gpt-5.5', input: 5000, output: 60, sessions: 1, cost: 3.14 }],
    skills: [{ skill: 'Brand voice', views: 1, edits: 0, total: 1, lastUsed: '2026-12-13T10:00:00.000Z' }], tools: [],
    byKind: { conversations: 1000, teamChat: 2000, tasks: 2000, routines: 60, other: 0 }, hours: [...Array(24).fill(0)], streak: null, failedRun: false },
  // A second Company the reader manages: its Agent's link carries its own Company, not the one Settings was opened in.
  { company_id: 'alder', company_name: 'Alder', company_slug: 'alder', agents: [{ id: 'a-alder', name: 'Alder Lead' }], input: 0, output: 0, sessions: 0, cost: 0, actual: 0, apiCalls: 0,
    daily: [{ day: '2026-12-13', sessions: 0, cost: 0, input: 0, output: 0, apiCalls: 0 }], models: [{ model: 'openai/gpt-5.5', input: 0, output: 0, sessions: 0, cost: 0 }],
    skills: [], tools: [], byKind: { conversations: 0, teamChat: 0, tasks: 0, routines: 0, other: 0 }, hours: [...Array(24).fill(0)], streak: null, failedRun: false },
];
const draw = () => {
  const { t } = i18n();
  return <><div className="gw sov-root"><div className="sov"><div className="sov-page sov-page--usage">
    <UsageSection t={t} locale={locale} company="pq" rows={rows}/>
  </div></div></div></>;
};
const values = () => [...document.querySelectorAll('.use-kpis .kpi__val')].map(node => node.textContent);

test('the Total, the day and the model each name the Engine\'s estimated cost, the actual one beside it, and each Agent opens its own chat', async () => {
  await page.viewport(1440, 900);
  const screen = await render(draw());
  expect([...document.querySelectorAll('.use-kpis .kpi__label')].map(node => node.textContent)).toEqual(['Tokens', 'API calls', 'Estimated cost', 'Runs and chats', 'Heaviest agent']);
  expect(values()).toEqual(['6,294', '7', '$3.91', '3', 'Writer']);
  await expect.element(screen.getByText('Actual cost: $0.60', { exact: true })).toBeVisible();
  await expect.element(screen.getByText('The Engine’s estimate, from known model prices', { exact: true })).toBeVisible();
  // Each Per agent row opens that Agent's conversations: each name is its own way there, a shared profile included.
  await expect.element(screen.getByRole('link', { name: 'Lead' })).toHaveAttribute('href', '/c/pq-learning/chat/a-lead');
  await expect.element(screen.getByRole('link', { name: 'Writer' })).toHaveAttribute('href', '/c/pq-learning/chat/a-writer');
  await expect.element(screen.getByRole('link', { name: 'Alder Lead' })).toHaveAttribute('href', '/c/alder/chat/a-alder');
  // Per day: the Engine's own calendar days, newest first, each with its sessions and estimate.
  const days = [...document.querySelectorAll('.usage-days tbody tr')].map(row => row.textContent);
  expect(days).toHaveLength(2);
  expect(days[0]).toContain('Dec 14');
  expect(days[0]).toContain('1,234');
  expect(days[0]).toContain('2');
  expect(days[0]).toContain('5');
  expect(days[0]).toContain('$0.77');
  expect(days[1]).toContain('Dec 13');
  expect(days[1]).toContain('5,060');
  expect(days[1]).toContain('$3.14');
  // Tokens by kind of work (#3996): each Agent's split from the Engine's session sources, one row each.
  const kinds = [...document.querySelectorAll('.use-kinds__row')].map(row => row.textContent);
  expect(kinds).toHaveLength(2);
  expect(kinds[0]).toContain('Lead');
  expect(kinds[0]).toContain('Private conversations800');
  expect(kinds[0]).toContain('Team chat0');
  expect(kinds[0]).toContain('Tasks434');
  expect(kinds[0]).toContain('Routines0');
  expect(kinds[1]).toContain('Writer');
  expect(kinds[1]).toContain('Team chat2,000');
  expect(kinds[1]).toContain('Routines60');
  // Top Skills and tools (#3996): each once across the Company's profiles.
  const skills = [...document.querySelectorAll('.usage-skills tbody tr')].map(row => [...row.children].map(cell => cell.textContent));
  expect(skills).toEqual([['Brand voice', '4', '1', 'Dec 14']]);
  const tools = [...document.querySelectorAll('.usage-tools tbody tr')].map(row => [...row.children].map(cell => cell.textContent));
  expect(tools).toEqual([['web_search', '8', '80%'], ['read_file', '2', '20%']]);
  await expect.element(screen.getByText('Per day', { exact: true })).toBeVisible();
  await expect.element(screen.getByRole('columnheader', { name: 'Day', exact: true })).toBeVisible();
  // Per model: each model once, with its own estimate, and the line that says why the table's sum passes the totals.
  const models = [...document.querySelectorAll('.usage-models tbody tr')].map(row => [...row.children].map(cell => cell.textContent));
  expect(models).toEqual([
    ['openai/gpt-5.5', '5,000', '60', '$3.14'],
    ['anthropic/claude-opus-4.6', '1,200', '34', '$0.77'],
  ]);
  await expect.element(screen.getByText('Includes auxiliary work the total leaves out.', { exact: true })).toBeVisible();
});

// A profile the Engine did not answer for: the Company's figures are unknown, as Numbers shows them, never a zero or the
// other Agents' alone.
for (const [which, known] of [['one', rows.slice(0, 1)], ['every', []]] as const) test(`with the use of ${which} Agent unknown, no figure of the Company is a number`, async () => {
  const { t } = i18n();
  const lost = rows.slice(known.length, 2).map(row => ({ ...row, input: null, output: null, sessions: null, cost: null, actual: null, apiCalls: null, daily: null, models: null, skills: null, tools: null, byKind: null, hours: null, streak: null, failedRun: null })) as unknown as UsageRow[];
  await render(<div className="gw"><UsageSection t={t} locale={locale} company="pq" rows={[...known, ...lost]}/></div>);
  expect(values()).toEqual(['Unavailable', 'Unavailable', 'Unavailable', 'Unavailable', '—']);
});

// The Engine's hours are UTC: a team reads them on its own clock, halves of an hour included, from its own midnight.
for (const [ahead, busiest, first] of [[120, '03:00–04:00', '00:00 · 0 runs'], [330, '06:30–07:30', '00:30 · 0 runs'], [-210, '21:30–22:30', '00:30 · 0 runs']] as const) test(`the busiest hours are the reader's own, ${ahead} minutes from UTC`, async () => {
  const offset = vi.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(-ahead);
  try {
    const screen = await render(draw());
    await expect.element(screen.getByText(busiest, { exact: true })).toBeVisible();
    const bars = [...document.querySelectorAll('.st-hour')];
    expect(bars).toHaveLength(24);
    expect(bars[0].getAttribute('title')).toBe(first);
    await expect.element(screen.getByText('Days start at midnight UTC.')).toBeVisible();
  } finally { offset.mockRestore(); }
});

for (const width of [390, 1440] as const) test(`the cost is drawn at ${width} with nothing scrolling sideways`, async () => {
  await page.viewport(width, 900);
  document.documentElement.dir = 'ltr';
  const { t } = i18n();
  const screen = await render(draw());
  for (const key of ['usageCost', 'usageApiCalls', 'usageByKind', 'usageTopSkills', 'usageTopTools', 'usageEngineEstimate', 'usagePerDay', 'usageModelSum']) await expect.element(screen.getByText(t(key), { exact: true }).first()).toBeVisible();
  await expect.element(screen.getByText(t('usageActualNote', usageMoney(0.6, locale)), { exact: true })).toBeVisible();
  await expect.element(screen.getByRole('link', { name: 'Lead' })).toBeVisible();
  // The compact table wraps its words rather than scrolling the panel sideways (#3284's rule, kept for the cost column).
  for (const wrap of document.querySelectorAll('.sov-ta .table-wrap')) expect(wrap.scrollWidth).toBeLessThanOrEqual(wrap.clientWidth + 1);
});

// #3404: the count is every Engine session of the profile (Task and Routine runs, the team chat, private Conversations),
// so it is never called "Conversations": 47 Task runs and 16 Conversations read as 63 Runs and chats.
test('a period of 47 Task runs and 16 Conversations is never labelled 63 Conversations', async () => {
  await page.viewport(1440, 900);
  const lead: UsageRow = { company_id: 'pq', company_name: 'PQ Learning', company_slug: 'pq-learning', agents: [{ id: 'a-lead', name: 'Lead' }], input: 900, output: 90, sessions: 63, cost: 1, actual: 0, apiCalls: 40,
    daily: [{ day: '2026-12-14', sessions: 63, cost: 1, input: 900, output: 90, apiCalls: 40 }], models: [], skills: [], tools: [], byKind: null, hours: [...Array(24).fill(0)], streak: null, failedRun: false };
  {
    const { t } = i18n();
    const screen = await render(<><div className="gw sov-root"><div className="sov"><div className="sov-page sov-page--usage"><UsageSection t={t} locale={locale} company="pq" rows={[lead]}/></div></div></div></>);
    const label = [...document.querySelectorAll('.use-kpis .kpi')].find(node => node.querySelector('.kpi__val')?.textContent === '63')?.querySelector('.kpi__label')?.textContent;
    expect(label).toBe(t('usageSessions'));
    expect(label).not.toMatch(/conversation/i);
    for (const header of document.querySelectorAll('.usage-table th[scope=col]')) expect(header.textContent).not.toMatch(/^Conversations$/);
    await screen.unmount();
  }
});


// #3996: a profile whose tokens the Engine did not separate says so, never guessing a kind; when it separated none, that is
// said once for all of them (#4463).
const section = (shown: UsageRow[]) => <div className="gw sov-root"><div className="sov"><div className="sov-page sov-page--usage"><UsageSection t={i18n().t} locale={locale} company="pq" rows={shown}/></div></div></div>;
test('a profile whose tokens the Engine did not separate says so, and said of every one it is said once', async () => {
  await page.viewport(1440, 900);
  const { t } = i18n();
  const one = await render(section([rows[0], { ...rows[1], byKind: null }]));
  await expect.element(one.getByText(t('usageKindUnsupported'), { exact: true })).toBeVisible();
  await one.unmount();
  const none = await render(section(rows.map(row => ({ ...row, byKind: null }))));
  await expect.element(none.getByText(t('usageKindsUnsupported'), { exact: true })).toBeVisible();
  expect(none.getByText(t('usageKindUnsupported'), { exact: true }).elements()).toHaveLength(0);
});

// #4463: a figure the Engine left out on every row of a table is said once over all of them, on the row alone when only
// that row lacks it, and the tile that has none to show holds the whole word.
for (const width of [390, 1440] as const) test(`what the Engine left out of every row is said once, and "Unavailable" is not cut off (${width})`, async () => {
  await page.viewport(width, 900);
  const days = Array.from({ length: 16 }, (_, n) => ({ day: `2026-12-${String(n + 1).padStart(2, '0')}`, sessions: 1, cost: null, input: 10, output: 1, apiCalls: 1 }));
  const models = days.map((_, n) => ({ model: `vendor/model-${n}`, input: 10 + n, output: 1, sessions: 1, cost: null as number | null }));
  const bare: UsageRow = { ...rows[0], cost: null, daily: days, models };
  const screen = await render(section([bare]));
  const said = (table: string) => [...document.querySelectorAll(`.${table} tbody td`)].filter(cell => cell.textContent === 'Unavailable');
  await expect.poll(() => document.querySelectorAll('.usage-days tbody tr').length).toBe(16);
  for (const table of ['usage-days', 'usage-models']) { expect(said(table)).toHaveLength(1); expect((said(table)[0] as HTMLTableCellElement).rowSpan).toBe(16); }
  const tile = [...document.querySelectorAll<HTMLElement>('.use-kpis .kpi')].find(node => node.querySelector('.kpi__label')?.textContent === 'Estimated cost')!;
  const value = tile.querySelector<HTMLElement>('.kpi__val')!;
  expect(value.textContent).toBe('Unavailable');
  expect(value.scrollWidth).toBeLessThanOrEqual(value.clientWidth);
  expect(value.getBoundingClientRect().right).toBeLessThanOrEqual(tile.getBoundingClientRect().right);
  await screen.rerender(section([{ ...bare, models: models.map((model, n) => n === 3 ? { ...model, cost: 0.5 } : model) }]));
  await expect.poll(() => said('usage-models').length).toBe(15);
});

// Up to 999,999,999,999 tokens and $1,234,567.89: a figure is read whole, on one line and inside its tile.
for (const width of [1280, 390, 360] as const) test(`no figure breaks inside its number or leaves its tile or its kind (${width})`, async () => {
  await page.viewport(width, 900);
  const most = 999_999_999_999, cost = 1_234_567.89;
  const big: UsageRow = { ...rows[0], input: most - 34, sessions: 1234567, cost, actual: cost, apiCalls: most,
    daily: [{ ...rows[0].daily![0], sessions: 1234567, cost, input: most, apiCalls: most }], models: [{ ...rows[0].models![0], input: most, output: most, cost }],
    byKind: { conversations: most, teamChat: 0, tasks: most, routines: 0, other: 0 } };
  await render(section([big]));
  const walk = document.createTreeWalker(document.querySelector('.sov-page')!, NodeFilter.SHOW_TEXT);
  const broken: string[] = [];
  for (let node = walk.nextNode(); node; node = walk.nextNode()) for (const found of node.textContent!.matchAll(/\$?\d[\d,.]*\d/g)) {
    const range = document.createRange(); range.setStart(node, found.index); range.setEnd(node, found.index + found[0].length);
    const box = node.parentElement!.closest('.kpi, .use-kinds__list li');
    if (range.getClientRects().length > 1 || (box && range.getBoundingClientRect().right > box.getBoundingClientRect().right + 0.5)) broken.push(found[0]);
  }
  expect(broken).toEqual([]);
  for (const tile of document.querySelectorAll('.use-kpis .kpi')) expect(tile.getBoundingClientRect().right).toBeLessThanOrEqual(width);
});

const long = 'Digital marketing, paid advertising and content assistant for every social platform we run';

test('a long Agent name pushes neither the Per agent figures nor a head button off the screen', async () => {
  const { t } = i18n();
  const named = rows.map((row, at) => at ? row : { ...row, agents: [{ id: 'a-lead', name: long }] });
  for (const width of [1280, 390]) {
    await page.viewport(width, 800);
    const screen = await render(<div className="gw sov-root"><div className="sov"><div className="sov-page sov-page--usage">
      <Head title="Agents" extra={<a className="btn btn--secondary btn--sm" href="#ask"><svg width="16" height="16"/><span>{t('settingsAskLead', long)}</span></a>}/>
      <UsageSection t={t} locale={locale} company="co" rows={named}/>
    </div></div></div>);
    const wrap = document.querySelector('.table-wrap:has(> .usage-table)')!;
    expect(wrap.scrollWidth, `${width}: the figures`).toBeLessThanOrEqual(wrap.clientWidth);
    // The short column beside the long name keeps its words whole (it is under the name on a phone, so not drawn there).
    const head = document.querySelector('.usage-table th.usage-co')!, word = document.createRange();
    word.selectNodeContents(head);
    expect(word.getClientRects().length, `${width}: the Company header`).toBeLessThanOrEqual(1);
    expect(document.querySelector('.sov-head > .btn')!.getBoundingClientRect().right, `${width}: the button`).toBeLessThanOrEqual(width);
    await screen.unmount();
  }
});
