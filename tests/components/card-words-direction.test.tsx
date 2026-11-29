import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { CardWindow } from '@/app/card-window';
import { LanguageProvider } from '@/lib/i18n-client';
import type { CompanyCard } from '@/lib/company-card.mjs';

// #1042, RS Academy's Marketing board: an Agent's or a person's own words on a Card (its waiting question, a comment, its
// summary and a run's note) are laid out in their main language by word count, never their first letter. An Arabic line
// that starts with an English word, or holds an Agent's profile id, still reads right to left, in the English interface
// too, and the English runs inside it are isolated so each reads in place.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/board', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/app/board-live', () => ({ useCardChanges: () => {} }));
afterEach(() => { vi.unstubAllGlobals(); });

const question = 'Feature request لـ Owner (عمر): gtmworks مفيهوش اتصال قراءة فقط لـ insights المحتوى العادي';
const withId = 'طلب من الشات (وكيل المحتوى/SEO، بروفايل ag-8823e92ef312f4867aa523e5d9fd5108).';
const english = 'Draft the December posts for عمر';
const agent = { id: 'ag-1', name: 'Content' };
const card = (more: Partial<CompanyCard>): CompanyCard => ({
 id: 't_1', title: 'طلب وصول (قراءة فقط) لأداء المحتوى العادي', column: 'waiting', archived: false, symbol: { kind: 'question' }, agent, person: null,
 question, project: null, madeBy: null, publishOn: null, createdAt: null, completedAt: null, description: '', summary: null, waitsFor: [], waitedBy: [],
 comments: [{ id: 1, author: { person: 'Omar' }, body: question, at: 1764400000000 }, { id: 2, author: { agent }, body: english, at: 1764400000000 }],
 review: null, activity: [], runs: [{ id: 1, n: 1, agent, state: 'done', summary: withId, startedAt: 1764400000000, endedAt: 1764400060000 }], files: [], ...more,
});
const opened = async (read: CompanyCard) => {
 vi.stubGlobal('fetch', async (url: string) => url.startsWith('/api/board/card?') ? Response.json({ card: read }) : new Promise<Response>(() => {}));
 const screen = await render(<LanguageProvider language="en"><div dir="ltr"><CardWindow company="rs-learning" id={read.id} seen={null} writer={false} cardHref={id => `#${id}`}
  fileHref={() => '#'} showCard={() => {}} onBoard={() => {}} onClose={() => {}}/></div></LanguageProvider>);
 return screen;
};
const runs = (element: Element) => [...element.querySelectorAll('bdi')].map(run => [run.textContent, run.getAttribute('dir')]);

test('the waiting question and a comment that start with an English word but are mostly Arabic are laid out right to left', async () => {
 const screen = await opened(card({}));
 await expect.element(screen.getByText(english, { exact: true })).toBeVisible();
 const asked = document.querySelector('.cw-call__q')!;
 expect(asked.getAttribute('dir')).toBe('rtl');
 expect(runs(asked)).toEqual([['Feature request', 'ltr'], ['Owner', 'ltr'], ['gtmworks', 'ltr'], ['insights', 'ltr']]);
 const notes = [...document.querySelectorAll('.lg-note')];
 expect(notes.map(note => [note.textContent, note.getAttribute('dir')])).toEqual([[question, 'rtl'], [english, 'ltr']]);
 expect(runs(notes[1]), 'the Arabic name in an English comment is isolated').toEqual([['عمر', 'rtl']]);
});

test('a Card\'s summary and a run\'s note that hold an Agent\'s profile id are laid out right to left', async () => {
 const screen = await opened(card({ column: 'done', symbol: null, question: null, summary: withId, completedAt: 1764400060000 }));
 await expect.element(screen.getByText(withId, { exact: true })).toBeVisible();
 const summary = document.querySelector('.cw-sum')!;
 expect(summary.getAttribute('dir')).toBe('rtl');
 expect(runs(summary)).toEqual([['SEO', 'ltr'], ['ag-8823e92ef312f4867aa523e5d9fd5108', 'ltr']]);
 await screen.getByRole('tab', { name: /^Runs/ }).click();
 const note = screen.getByText(withId, { exact: true }).elements().find(element => element.classList.contains('cw-run__n'));
 expect(note?.getAttribute('dir')).toBe('rtl');
});
