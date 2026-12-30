import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { CardWindow } from '@/app/card-window';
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
// A comment is Markdown (#1038): each of its paragraphs is a line of its own, laid out in its own main language.
const twoLines = `${question}\n\nPlease read https://rs.academy/blog/post-1 first`;
const withLink = 'راجع https://rs.academy/blog/post-1 النهاردة';
const withDigits = 'راجع الطلب 123abc النهاردة';
const withHyphen = 'كلّم Jean‑Luc و Anne-Marie عن خطة الإعلانات بتاعة الشهر الجاي النهاردة';
const withApostrophe = 'اقرا كتاب O’Reilly عن التسويق، والفصل اللي اسمه Don\'t Panic، وابعتلي رأيك فيه النهاردة';
const agent = { id: 'ag-1', name: 'Content' };
const card = (more: Partial<CompanyCard>): CompanyCard => ({
 id: 't_1', title: 'طلب وصول (قراءة فقط) لأداء المحتوى العادي', column: 'waiting', archived: false, symbol: { kind: 'question' }, agent,
 question, limit: null, line: null, madeBy: null, createdAt: null, completedAt: null, description: '', summary: null, result: null, fieldsRead: true, priority: 0, workspaceKind: null, workspacePath: null,
 skills: [], goalMode: false, goalMaxTurns: null, modelOverride: null, providerOverride: null, effort: null, blocks: 0, failures: 0, cause: null, latest: null, steps: [], waitsFor: [], waitedBy: [], childResults: [], diagnostics: [],
 comments: [{ id: 1, author: { person: 'Omar' }, body: question, at: 1764400000000 }, { id: 2, author: { agent }, body: english, at: 1764400000000 },
  { id: 3, author: { agent }, body: twoLines, at: 1764400000000 }, { id: 4, author: { person: 'Omar' }, body: withLink, at: 1764400000000 },
  { id: 5, author: { person: 'Omar' }, body: withApostrophe, at: 1764400000000 }, { id: 6, author: { person: 'Omar' }, body: withDigits, at: 1764400000000 },
  { id: 7, author: { person: 'Omar' }, body: withHyphen, at: 1764400000000 }],
 review: null, activity: [], runs: [{ id: 1, n: 1, agent, state: 'done', cause: null, summary: withId, startedAt: 1764400000000, endedAt: 1764400060000 }], files: [], ...more,
});
// The window's own stylesheets, so a test reads the direction the text is drawn in, not only its attribute.
const styled = async () => {
 const sheets = await Promise.all(['app/tokens.css', 'app/shell.css', 'app/log.css', 'app/card-window.css', 'app/card-description.css', 'app/card-talk.css'].map(async file => (await import(/* @vite-ignore */ `/${file}?inline`)).default as string));
 const styles = sheets.map(css => Object.assign(document.createElement('style'), { textContent: css }));
 document.head.append(...styles);
 onTestFinished(() => styles.forEach(style => style.remove()));
};
const opened = async (read: CompanyCard) => {
 await styled();
 vi.stubGlobal('fetch', async (url: string) => url.startsWith('/api/board/card?') ? Response.json({ card: read }) : new Promise<Response>(() => {}));
 const screen = await render(<><div dir="ltr"><div className="gw"><CardWindow company="rs-learning" id={read.id} me="p1" seen={null} writer={false} cardHref={id => `#${id}`}
  fileHref={() => '#'} showCard={() => {}} onBoard={() => {}} onClose={() => {}}/></div></div></>);
 return screen;
};
const runs = (element: Element) => [...element.querySelectorAll('bdi')].map(run => [run.textContent, run.getAttribute('dir')]);

test('the waiting question and a comment that start with an English word but are mostly Arabic are laid out right to left', async () => {
 const screen = await opened(card({}));
 await expect.element(screen.getByText(english, { exact: true })).toBeVisible();
 const asked = document.querySelector('.cw-call__q')!;
 expect(asked.getAttribute('dir')).toBe('rtl');
 expect(runs(asked)).toEqual([['Feature request', 'ltr'], ['Owner', 'ltr'], ['gtmworks', 'ltr'], ['insights', 'ltr']]);
 expect(getComputedStyle(asked).direction, 'drawn right to left, not by its first letter').toBe('rtl');
 const first = asked.querySelector('bdi')!.getBoundingClientRect(), box = asked.getBoundingClientRect();
 expect(box.right - first.right, 'its first words, Feature request, stand at its right edge').toBeLessThan(2);
 const notes = [...document.querySelectorAll<HTMLElement>('.lg-note')];
 expect(notes.map(note => note.getAttribute('dir'))).toEqual(['rtl', 'ltr', 'rtl', 'rtl', 'rtl', 'rtl', 'rtl']);
 expect(notes.map(note => [...note.querySelectorAll<HTMLElement>('.de-b')].map(line => [line.textContent, line.getAttribute('dir'), getComputedStyle(line).direction])), 'each line in its own main language')
  .toEqual([[[question, 'rtl', 'rtl']], [[english, 'ltr', 'ltr']], [[question, 'rtl', 'rtl'], ['Please read https://rs.academy/blog/post-1 first', 'ltr', 'ltr']], [[withLink, 'rtl', 'rtl']], [[withApostrophe, 'rtl', 'rtl']], [[withDigits, 'rtl', 'rtl']], [[withHyphen, 'rtl', 'rtl']]]);
 expect(runs(notes[0]), 'the English runs in an Arabic comment are isolated').toEqual([['Feature request', 'ltr'], ['Owner', 'ltr'], ['gtmworks', 'ltr'], ['insights', 'ltr']]);
 expect(runs(notes[1]), 'the Arabic name in an English comment is isolated').toEqual([['عمر', 'rtl']]);
 expect(runs(notes[3]), 'a link inside Arabic is one run').toEqual([['https://rs.academy/blog/post-1', 'ltr']]);
 expect(runs(notes[4]), 'a Latin word with an apostrophe is one run').toEqual([['O’Reilly', 'ltr'], ['Don\'t Panic', 'ltr']]);
 expect(runs(notes[5]), 'an id that starts with digits is one run').toEqual([['123abc', 'ltr']]);
 expect(runs(notes[6]), 'a name with any hyphen is one run').toEqual([['Jean‑Luc', 'ltr'], ['Anne-Marie', 'ltr']]);
});

test('a Card\'s summary and a run\'s note that hold an Agent\'s profile id are laid out right to left', async () => {
 const screen = await opened(card({ column: 'done', symbol: null, question: null, summary: withId, completedAt: 1764400060000 }));
 await expect.element(screen.getByText(withId, { exact: true })).toBeVisible();
 const summary = document.querySelector('.cw-sum')!;
 expect(summary.getAttribute('dir')).toBe('rtl');
 expect(runs(summary)).toEqual([['SEO', 'ltr'], ['ag-8823e92ef312f4867aa523e5d9fd5108', 'ltr']]);
 await screen.getByRole('tab', { name: /^Runs/ }).click();
 await expect.poll(() => document.querySelector('.cw-run__n')?.textContent).toBe(withId);
 expect(document.querySelector('.cw-run__n')?.getAttribute('dir')).toBe('rtl');
});

test('a description line that holds an Agent\'s profile id is laid out right to left, its English runs isolated across bold', async () => {
 await opened(card({ description: `Context:\n\n${withId}\n\n**راجع** الـ SEO **Draft**\n\nراجع **Google** Ads النهاردة` }));
 await expect.poll(() => document.querySelectorAll('.cw-desc-sec .de-b').length).toBe(4);
 const lines = [...document.querySelectorAll<HTMLElement>('.cw-desc-sec .de-b')];
 expect(lines.map(line => [line.getAttribute('dir'), getComputedStyle(line).direction])).toEqual([['ltr', 'ltr'], ['rtl', 'rtl'], ['rtl', 'rtl'], ['rtl', 'rtl']]);
 expect(runs(lines[1])).toEqual([['SEO', 'ltr'], ['ag-8823e92ef312f4867aa523e5d9fd5108', 'ltr']]);
 expect(runs(lines[2]), 'a run that goes on into bold is one run').toEqual([['SEO Draft', 'ltr']]);
 expect(lines[2].querySelector('bdi > b')?.textContent).toBe('Draft');
 expect(runs(lines[3]), 'an English phrase split by bold is one run, never read reversed').toEqual([['Google Ads', 'ltr']]);
 const google = lines[3].querySelector('b')!.getBoundingClientRect(), ads = [...lines[3].querySelectorAll('bdi')][0].getBoundingClientRect();
 expect(google.left - ads.left, 'Google stands left of Ads').toBeLessThan(2);
});

test('an Arabic name with its vowel marks is one run in an English comment, its last mark kept on its letter', async () => {
 await opened(card({ comments: [{ id: 1, author: { agent }, body: 'Read عُمَرُ now', at: 1764400000000 }] }));
 await expect.poll(() => document.querySelectorAll('.lg-note').length).toBe(1);
 expect(runs(document.querySelector('.lg-note')!)).toEqual([['عُمَرُ', 'rtl']]);
});
