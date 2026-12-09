import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { BoardCardBody } from '@/app/board-card';
import { RunControl } from '@/app/card-talk';
import { LanguageProvider } from '@/lib/i18n-client';
import en from '@/lib/messages/card-window.en.json';
import type { BoardCard } from '@/app/board-read';
import type { CompanyCard } from '@/lib/company-card.mjs';
import type { CardSymbol } from '@/lib/board-columns.mjs';
import type { Language } from '@/lib/i18n.mjs';

// #906: a Card its Agent scheduled for later is not stopped. Its tile names it scheduled, in English and in Arabic, and
// its window offers no Continue, so nothing a person presses cancels the Agent's own schedule. A Card a person stopped
// keeps its Start.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/work/kanban' }));

const agent = { id: '3b000000-0000-0000-0000-000000000011', name: 'Ads' };
const tile = (symbol: CardSymbol): BoardCard => ({ id: 't_post', title: 'Post on Friday', column: 'planned', symbol, agent, comments: 0 });
const windowCard = (symbol: CardSymbol) => ({ id: 't_post', title: 'Post on Friday', column: 'planned', archived: false, symbol, agent }) as unknown as CompanyCard;
// The window's own words (app/card-window.tsx), which the control is handed.
const words: Record<string, string> = en;
const c = (key: string) => words[key] ?? key;
const Control = ({ symbol }: { symbol: CardSymbol }) =>
 <RunControl company="10000000-0000-0000-0000-000000000001" card={windowCard(symbol)} c={c} onDone={() => {}} onSaid={() => {}}/>;
const drawn = (language: Language, symbol: CardSymbol) => render(<LanguageProvider language={language}><div dir={language === 'ar' ? 'rtl' : 'ltr'}>
 <BoardCardBody card={tile(symbol)} href="#t_post"/><Control symbol={symbol}/></div></LanguageProvider>);

test('a Card its Agent scheduled reads scheduled, in English and Arabic, and offers no Continue', async () => {
 for (const [language, name] of [['en', 'Scheduled for later'], ['ar', 'متأجلة لبعدين']] as const) {
  const screen = await drawn(language, { kind: 'scheduled' });
  const symbol = screen.container.querySelector('[data-sym]');
  expect(symbol?.getAttribute('data-sym')).toBe('scheduled');
  expect(symbol?.getAttribute('aria-label')).toBe(name);
  expect(screen.container.querySelector('.cw-run-ctl')).toBeNull();
  await screen.unmount();
 }
});

test('a Card a person stopped still reads stopped and offers Start', async () => {
 const screen = await drawn('en', { kind: 'stopped' });
 expect(screen.container.querySelector('[data-sym]')?.getAttribute('aria-label')).toBe('Stopped');
 expect(screen.container.querySelector('.cw-run-ctl')).not.toBeNull();
});
