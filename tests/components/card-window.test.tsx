import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { CardWindow } from '@/app/card-window';
import { LanguageProvider } from '@/lib/i18n-client';
import { LooksProvider } from '@/lib/agent-looks-client';
import type { CompanyCard } from '@/lib/company-card.mjs';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/work/board' }));
afterEach(() => { vi.unstubAllGlobals(); });

// #1038: an Agent on Hermes writes its comments in Markdown, so a comment is drawn by the same reader as the Card's
// description: bold, code and lists read as such, a to-do line is a mark that is never ticked from a comment, and each
// block keeps its own direction. A short plain comment is still the one bubble it was.
const company = '10000000-0000-0000-0000-000000000001';
const ads = { id: 'a1', name: 'Ads' };
// The window keeps each Card's last read in memory, so each test opens a Card of its own.
let made = 0;
const cardOf = (id: string, comments: CompanyCard['comments'], activity: CompanyCard['activity'] = []): CompanyCard => ({
 id, title: 'Meta Ads', column: 'todo', archived: false, symbol: null, agent: ads, person: null, question: null, line: null, madeBy: null, publishOn: null,
 createdAt: null, completedAt: null, description: '', summary: null, waitsFor: [], waitedBy: [], comments, review: null, activity, runs: [], files: [],
});
const open = async (comments: CompanyCard['comments'], language: 'en' | 'ar' = 'en', activity: CompanyCard['activity'] = []) => {
 const id = `t_${String(++made).padStart(8, '0')}`;
 vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(url.startsWith('/api/board/card?') ? { card: cardOf(id, comments, activity) } : {}), { status: url.startsWith('/api/board/card?') ? 200 : 404, headers: { 'Content-Type': 'application/json' } }));
 const screen = await render(<LanguageProvider language={language}><LooksProvider looks={{ agents: {}, removed: {} }}><div className="gw">
  <CardWindow company={company} id={id} me="p1" seen={null} writer={true} cardHref={id => `/c/rs-learning/work/board/${id}`} fileHref={() => '#'} showCard={() => {}} onBoard={() => {}} onClose={() => {}}/>
 </div></LooksProvider></LanguageProvider>);
 const panel = () => screen.getByRole('tabpanel').element();
 await expect.poll(() => panel().querySelector('.lg-note')).not.toBeNull();
 return { screen, panel, note: () => panel().querySelector('.lg-note') as HTMLElement };
};

// #1357: an archive and its restore are two lines of the Card's Activity, in either language.
test.each([['en', ['Archived', 'Restored']], ['ar', ['اتأرشفت', 'رجعت من الأرشيف']]] as const)('in the %s interface an archive and its restore read as two lines', async (language, words) => {
 const { screen, panel } = await open([{ id: 1, author: { person: 'Omar Abdo' }, body: 'Hi.', at: null }], language,
  [{ id: 5, kind: 'archived', at: null, agent: null }, { id: 7, kind: 'restored', at: null, agent: null }]);
 const tab = screen.container.querySelectorAll<HTMLElement>('[role="tab"]')[1];
 tab.click();
 await expect.poll(() => tab.getAttribute('aria-selected')).toBe('true');
 const text = panel().textContent ?? '';
 for (const word of words) expect(text).toContain(word);
 expect(text.indexOf(words[0])).toBeLessThan(text.indexOf(words[1]));
});

test('an Agent\'s Markdown comment shows bold and code, with no stars or backticks left', async () => {
 const { note } = await open([{ id: 1, author: { agent: ads }, body: '**bold** and `code`', at: null }]);
 expect(note().querySelector('b, strong')?.textContent).toBe('bold');
 expect(note().querySelector('code')?.textContent).toBe('code');
 expect(note().textContent).toBe('bold and code');
});

test('a to-do line in a comment is drawn as a mark nobody can tick there', async () => {
 const { panel, note } = await open([{ id: 1, author: { agent: ads }, body: '**المطلوب من الأدمن**\n- [ ] x\n- [x] y', at: null }]);
 expect(note().querySelectorAll('.de-box')).toHaveLength(2);
 expect(note().querySelector('button'), 'no tick box and no fold on a short comment').toBeNull();
 for (const box of note().querySelectorAll('[role="checkbox"]')) expect(box.getAttribute('aria-disabled')).toBe('true');
 expect(panel().querySelector('button[role="checkbox"]')).toBeNull();
});

test.each(['en', 'ar'] as const)('in the %s interface each block of a comment keeps its own direction: an Arabic line with English names reads right to left beside an English one', async language => {
 const { note } = await open([{ id: 1, author: { agent: ads }, body: '**المطلوب من الأدمن**: ربط `Meta Pixel`\n\nThe `Pixel` is fine.', at: null }], language);
 const [arabic, english] = [...note().querySelectorAll('.de-b')] as HTMLElement[];
 expect(arabic.matches(':dir(rtl)')).toBe(true);
 expect(english.matches(':dir(ltr)')).toBe(true);
});

test('a short plain comment is still one bubble with its words', async () => {
 const { note } = await open([{ id: 1, author: { person: 'Omar Abdo' }, body: 'The last one, 29 Oct to 4 Nov.', at: null }]);
 expect(note().textContent).toBe('The last one, 29 Oct to 4 Nov.');
 expect(note().closest('.lg-row--note')).not.toBeNull();
 expect(note().querySelectorAll('.de-b')).toHaveLength(1);
});

test('a comment draws no HTML and loads no picture', async () => {
 const { note } = await open([{ id: 1, author: { agent: ads }, body: '<img src="https://example.com/x.png"> <b>hi</b>\n\n![the chart](https://example.com/chart.png)', at: null }]);
 expect(note().querySelector('img')).toBeNull();
 expect(note().querySelector('b')).toBeNull();
 expect(note().textContent).toContain('<b>hi</b>');
 expect(note().textContent).toContain('the chart');
});

// #1883: a Card whose Agent asked the same again is handed by the Engine to a person (`block_loop_detected`, in triage):
// the board read names it a question in Waiting on you, and its window asks the latest blocked Run's question with the
// answer box, which sends an answer, and its Activity says in words that it was asked again and waits for a person.
test.each([['en', 'Stopped on the same question again: it waits for a person'], ['ar', 'وقف عند نفس السؤال تاني: مستني حد يرد']] as const)('in the %s interface a Card asked again shows its question, the answer box, and the hand-over in its Activity', async (language, line) => {
 const id = `t_${String(++made).padStart(8, '0')}`;
 const posted: unknown[] = [];
 const card: CompanyCard = { ...cardOf(id, [], [{ id: 3, kind: 'blocked', at: null, agent: ads }, { id: 9, kind: 'block_loop_detected', at: null, agent: ads }]),
  column: 'waiting', symbol: { kind: 'question' }, question: 'Here is the draft with your two hooks. OK?' };
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  if (url.startsWith('/api/board/card?')) return new Response(JSON.stringify({ card }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (url === '/api/board/card/comments') { posted.push(JSON.parse(String(init?.body))); return new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  return new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } });
 });
 const screen = await render(<LanguageProvider language={language}><LooksProvider looks={{ agents: {}, removed: {} }}><div className="gw">
  <CardWindow company={company} id={id} me="p1" seen={null} writer={true} cardHref={id => `/c/rs-learning/work/board/${id}`} fileHref={() => '#'} showCard={() => {}} onBoard={() => {}} onClose={() => {}}/>
 </div></LooksProvider></LanguageProvider>);
 await expect.poll(() => screen.container.querySelector('.cw-call__q')?.textContent).toBe('Here is the draft with your two hooks. OK?');
 const box = screen.container.querySelector<HTMLTextAreaElement>('#cw-ans');
 expect(box).not.toBeNull();
 await screen.getByRole('textbox').first().fill('Approved.');
 expect(box?.value, 'the answer box is the one filled').toBe('Approved.');
 (screen.container.querySelector('.cw-call__acts button') as HTMLButtonElement).click();
 await expect.poll(() => posted).toEqual([{ company, card: id, body: 'Approved.', answer: true }]);
 const tab = screen.container.querySelectorAll<HTMLElement>('[role="tab"]')[1];
 tab.click();
 await expect.poll(() => screen.container.querySelector('[data-event="block_loop_detected"]')?.textContent ?? '').toContain(line);
});
