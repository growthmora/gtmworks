import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { HomeFigures } from '@/app/c/[slug]/[[...section]]/home-board';
import type { BoardCard } from '@/app/board-read';
import { LanguageProvider } from '@/lib/i18n-client';
import { i18n, type Language } from '@/lib/i18n.mjs';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/home' }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));

// Home's four figures (spec #1554): "Waiting on you", "Published this week" and "Bookings this week" say why they have no
// number, and "Stopped tasks" counts the stopped and failed Cards of the same board read and opens the board. At 390 and
// in Arabic every label, number and reason is drawn.
class Socket extends EventTarget { readyState = 0; close() { this.readyState = 3; } }
let company = '';
let companies = 0;
const card = (more: Partial<BoardCard> & { id: string, title: string }): BoardCard =>
 ({ column: 'ready', symbol: null, agent: null, comments: 0, line: null, ...more });
const cards = [
 card({ id: 't_stopped', title: 'Parked', symbol: { kind: 'stopped' } }),
 card({ id: 't_failed', title: 'Gave up', symbol: { kind: 'failed' } }),
 card({ id: 't_question', title: 'Which month?', column: 'blocked', symbol: { kind: 'question' }, waits: { mine: true, person: null } }),
 card({ id: 't_working', title: 'Writing', column: 'running', symbol: { kind: 'working' } }),
 card({ id: 't_planned', title: 'Later' }),
];
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
beforeEach(() => {
 company = `10000000-0000-0000-0000-${String(++companies).padStart(12, '0')}`;
 vi.stubGlobal('WebSocket', Socket);
 vi.stubGlobal('fetch', async (url: string) => url.startsWith('/api/board/every?') ? answer({ cards, boards: [{ slug: 'default', name: 'Default' }] })
  : url.startsWith('/api/board?') ? answer({ cards, main: null }) : answer({}, 404));
});
afterEach(async () => { vi.unstubAllGlobals(); Object.assign(document.documentElement, { lang: 'en', dir: 'ltr' }); await page.viewport(1440, 900); });
const show = (language: Language, rows: number | null = 0) => render(<LanguageProvider language={language}><div className="gw"><main className="content"><div className="home-dashboard">
 <section className="stats" aria-label={i18n(language).t('workFigures')}><HomeFigures company={company} slug="rs-learning" rows={rows}/></section>
</div></main></div></LanguageProvider>);
const statOf = (label: string) => [...document.querySelectorAll<HTMLElement>('.stats .stat')].find(article => article.textContent?.includes(label))!;

test('Stopped tasks counts the stopped and failed Cards from the board read and opens the board', async () => {
 await show('en');
 await expect.poll(() => statOf('Stopped tasks').querySelector('strong')?.textContent).toBe('2');
 expect(statOf('Stopped tasks').querySelector('a')?.getAttribute('href')).toBe('/c/rs-learning/work/kanban');
 await expect.poll(() => statOf('Waiting on you').querySelector('strong')?.textContent).toBe('1');
});

test('with the board unreadable Stopped tasks says it could not be read, as Waiting on you does, and still opens the board', async () => {
 vi.stubGlobal('fetch', async (url: string) => url.startsWith('/api/board?') ? answer({ error: 'boardUnavailable' }, 503) : answer({}, 404));
 await show('en', null);
 await expect.poll(() => statOf('Stopped tasks').textContent).toContain(i18n('en').t('unavailable'));
 expect(statOf('Waiting on you').textContent).toContain(i18n('en').t('unavailable'));
 expect(statOf('Stopped tasks').querySelector('a')?.getAttribute('href')).toBe('/c/rs-learning/work/kanban');
});

// #3338: while the board's read is on its way the figure says nothing; when it failed with nothing kept it says the figure
// is unavailable, never a zero it does not know.
test('a board read that never answered makes the waiting figure unavailable, not a zero', async () => {
 vi.stubGlobal('fetch', async (url: string) => url.startsWith('/api/board/every?') ? answer({}, 503)
  : url.startsWith('/api/board?') ? answer({ cards: [], main: null }) : answer({}, 404));
 await show('en', 0);
 await expect.poll(() => statOf('Waiting on you').querySelector('strong')?.textContent).toBe(i18n('en').t('unavailable'));
 expect(statOf('Waiting on you').querySelector('strong')?.textContent).not.toBe('0');
});

test('Published this week and Bookings this week say why they have no number, never a bare Unavailable', async () => {
 const screen = await show('en');
 for (const key of ['publishedNotCounted', 'bookingsNotCounted']) await expect.element(screen.getByText(i18n('en').t(key), { exact: true })).toBeVisible();
 expect(document.querySelector('.stats')!.textContent).not.toContain(i18n('en').t('unavailable'));
});

for (const language of ['en', 'ar'] as const) test(`at 390 in ${language} every figure draws its label, number or reason and nothing spills sideways`, async () => {
 await page.viewport(390, 900);
 Object.assign(document.documentElement, { lang: language, dir: language === 'ar' ? 'rtl' : 'ltr' });
 const screen = await show(language);
 const { t, locale } = i18n(language);
 await expect.poll(() => statOf(t('stoppedCards')).querySelector('strong')?.textContent).toBe(new Intl.NumberFormat(locale).format(2));
 for (const key of ['boardColWaiting', 'publishedThisWeek', 'bookingsThisWeek', 'stoppedCards']) await expect.element(screen.getByText(t(key), { exact: true })).toBeVisible();
 for (const key of ['publishedNotCounted', 'bookingsNotCounted']) {
  const reason = screen.getByText(t(key), { exact: true }).element();
  expect(reason.checkVisibility()).toBe(true);
  expect(reason.getBoundingClientRect().width).toBeGreaterThan(0);
 }
 // A figure with no number keeps the reference's 18px on a phone, in muted ink (DESIGN.md stat-figure-unavailable-mobile).
 expect(getComputedStyle(statOf(t('publishedThisWeek')).querySelector('strong')!).fontSize).toBe('18px');
 expect(getComputedStyle(statOf(t('publishedThisWeek'))).direction).toBe(language === 'ar' ? 'rtl' : 'ltr');
 expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
});
