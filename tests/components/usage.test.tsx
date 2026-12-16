import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import type { ComponentProps } from 'react';
import { UsageSection } from '@/app/settings-section-parts';
import { LanguageProvider } from '@/lib/i18n-client';
import { i18n, localeFor, type Language } from '@/lib/i18n.mjs';
import { usageMoney } from '@/lib/settings-overlay.mjs';
import type { UsageRow } from '@/lib/company-app-items';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/settings', useParams: () => ({ slug: 'rs-learning' }), useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(async () => { document.documentElement.dir = ''; await page.viewport(1440, 900); });

// #3369: the Usage section's total, its per-day and its per-model cost, each Agent's way to its chat, and the line that
// says why the Per model table adds up to more than the totals. Two profiles of one company: the Lead's and the Writer's.
const rows: UsageRow[] = [
  { company_id: 'rs', company_name: 'RS Learning', company_slug: 'rs-learning', agents: [{ id: 'a-lead', name: 'Lead' }], input: 1200, output: 34, sessions: 2, cost: 0.77, actual: 0.6,
    daily: [{ day: '2026-12-14', sessions: 2, cost: 0.77 }], models: [{ model: 'anthropic/claude-opus-4.6', input: 1200, output: 34, sessions: 2, cost: 0.77 }] },
  { company_id: 'rs', company_name: 'RS Learning', company_slug: 'rs-learning', agents: [{ id: 'a-writer', name: 'Writer' }], input: 5000, output: 60, sessions: 1, cost: 3.14, actual: 0,
    daily: [{ day: '2026-12-13', sessions: 1, cost: 3.14 }], models: [{ model: 'openai/gpt-5.5', input: 5000, output: 60, sessions: 1, cost: 3.14 }] },
  // A second Company the reader manages: its Agent's link carries its own Company, not the one Settings was opened in.
  { company_id: 'aleem', company_name: 'Aleem', company_slug: 'aleem', agents: [{ id: 'a-aleem', name: 'Aleem Lead' }], input: 0, output: 0, sessions: 0, cost: 0, actual: 0,
    daily: [{ day: '2026-12-13', sessions: 0, cost: 0 }], models: [{ model: 'openai/gpt-5.5', input: 0, output: 0, sessions: 0, cost: 0 }] },
];
const draw = (language: Language) => {
  const { t } = i18n(language);
  return <LanguageProvider language={language}><div className="gw sov-root" dir={language === 'ar' ? 'rtl' : 'ltr'}><div className="sov"><div className="sov-page sov-page--usage">
    <UsageSection t={t} locale={localeFor(language)} company="rs" rows={rows}/>
  </div></div></div></LanguageProvider>;
};
const values = () => [...document.querySelectorAll('.use-kpis .kpi__val')].map(node => node.textContent);

test('the Total, the day and the model each name the Engine\'s estimated cost, the actual one beside it, and each Agent opens its own chat', async () => {
  await page.viewport(1440, 900);
  const screen = await render(draw('en'));
  expect([...document.querySelectorAll('.use-kpis .kpi__label')].map(node => node.textContent)).toEqual(['Tokens', 'Estimated cost', 'Runs and chats', 'Heaviest agent']);
  expect(values()).toEqual(['6,294', '$3.91', '3', 'Writer']);
  await expect.element(screen.getByText('The Engine also reports an actual cost of $0.60.', { exact: true })).toBeVisible();
  await expect.element(screen.getByText('The Engine’s estimate, from the model prices it knows.', { exact: true })).toBeVisible();
  // Each Per agent row opens that Agent's conversations: each name is its own way there, a shared profile included.
  await expect.element(screen.getByRole('link', { name: 'Lead' })).toHaveAttribute('href', '/c/rs-learning/chat/a-lead');
  await expect.element(screen.getByRole('link', { name: 'Writer' })).toHaveAttribute('href', '/c/rs-learning/chat/a-writer');
  await expect.element(screen.getByRole('link', { name: 'Aleem Lead' })).toHaveAttribute('href', '/c/aleem/chat/a-aleem');
  // Per day: the Engine's own calendar days, newest first, each with its sessions and estimate.
  const days = [...document.querySelectorAll('.usage-days tbody tr')].map(row => row.textContent);
  expect(days).toHaveLength(2);
  expect(days[0]).toContain('Dec 14');
  expect(days[0]).toContain('2');
  expect(days[0]).toContain('$0.77');
  expect(days[1]).toContain('Dec 13');
  expect(days[1]).toContain('$3.14');
  await expect.element(screen.getByText('Per day', { exact: true })).toBeVisible();
  await expect.element(screen.getByRole('columnheader', { name: 'Day', exact: true })).toBeVisible();
  // Per model: each model once, with its own estimate, and the line that says why the table's sum passes the totals.
  const models = [...document.querySelectorAll('.usage-models tbody tr')].map(row => [...row.children].map(cell => cell.textContent));
  expect(models).toEqual([
    ['openai/gpt-5.5', '5,000', '60', '$3.14'],
    ['anthropic/claude-opus-4.6', '1,200', '34', '$0.77'],
  ]);
  await expect.element(screen.getByText('This table’s estimate is above the total: the Engine counts its auxiliary work here too, like reading an image or compressing a conversation.', { exact: true })).toBeVisible();
});

for (const [width, language] of [[390, 'en'], [390, 'ar'], [1440, 'ar']] as const) test(`the cost is drawn in ${language} at ${width} with nothing scrolling sideways`, async () => {
  await page.viewport(width, 900);
  document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
  const { t } = i18n(language);
  const screen = await render(draw(language));
  for (const key of ['usageCost', 'usageEngineEstimate', 'usagePerDay', 'usageDay', 'usageModelSum']) await expect.element(screen.getByText(t(key), { exact: true }).first()).toBeVisible();
  await expect.element(screen.getByText(t('usageActualNote', usageMoney(0.6, localeFor(language))), { exact: true })).toBeVisible();
  await expect.element(screen.getByRole('link', { name: 'Lead' })).toBeVisible();
  // The compact table wraps its words rather than scrolling the panel sideways (#3284's rule, kept for the cost column).
  for (const wrap of document.querySelectorAll('.sov-ta .table-wrap')) expect(wrap.scrollWidth).toBeLessThanOrEqual(wrap.clientWidth + 1);
});

// #3404: the count is every Engine session of the profile (Task and Routine runs, the team chat, private Conversations),
// so it is never called "Conversations": 47 Task runs and 16 Conversations read as 63 Runs and chats, and the line under
// the figures says what it counts.
test('a period of 47 Task runs and 16 Conversations is never labelled 63 Conversations', async () => {
  await page.viewport(1440, 900);
  const lead: UsageRow = { company_id: 'rs', company_name: 'RS Learning', company_slug: 'rs-learning', agents: [{ id: 'a-lead', name: 'Lead' }], input: 900, output: 90, sessions: 63, cost: 1, actual: 0,
    daily: [{ day: '2026-12-14', sessions: 63, cost: 1 }], models: [] };
  for (const language of ['en', 'ar'] as const) {
    const { t } = i18n(language);
    const screen = await render(<LanguageProvider language={language}><div className="gw sov-root"><div className="sov"><div className="sov-page sov-page--usage"><UsageSection t={t} locale={localeFor(language)} company="rs" rows={[lead]}/></div></div></div></LanguageProvider>);
    const label = [...document.querySelectorAll('.use-kpis .kpi')].find(node => node.querySelector('.kpi__val')?.textContent === '63')?.querySelector('.kpi__label')?.textContent;
    expect(label).toBe(t('usageSessions'));
    expect(label).not.toMatch(language === 'en' ? /conversation/i : /^المحادثات$/);
    for (const header of document.querySelectorAll('.usage-table th[scope=col]')) expect(header.textContent).not.toMatch(language === 'en' ? /^Conversations$/ : /^المحادثات$/);
    await expect.element(screen.getByText(t('usageSessionsNote'), { exact: true })).toBeVisible();
    await screen.unmount();
  }
});
