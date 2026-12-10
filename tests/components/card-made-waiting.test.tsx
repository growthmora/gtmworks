import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { CardWindow } from '@/app/card-window';
import { LanguageProvider } from '@/lib/i18n-client';
import { LooksProvider } from '@/lib/agent-looks-client';
import type { CompanyCard } from '@/lib/company-card.mjs';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/work/kanban' }));
vi.mock('@/app/board-live', () => ({ useCardChanges: () => {} }));
afterEach(() => { vi.unstubAllGlobals(); });

// #1822: a Card its Agent made already waiting (kanban_create with initial_status="blocked") has no Run and no question.
// Its callout shows what its Agent wrote it waits on, or, with nothing written, no question line at all: only the answer
// box, under "Waiting on you". Its Activity says it was made waiting, never "Stopped on a question"; a Card stopped on a
// real question still says so, with its question.
const company = '10000000-0000-0000-0000-000000000001';
const lead = { id: 'a1', name: 'Lead' };
let made = 0;
const open = async (more: Partial<CompanyCard>, language: 'en' | 'ar' = 'en') => {
 const id = `t_${String(++made).padStart(8, '0')}`;
 const card: CompanyCard = { id, title: 'Instagram post: 20% off', column: 'blocked', archived: false, symbol: { kind: 'question' }, agent: lead, person: null, question: null, line: null,
  madeBy: { agent: lead }, publishOn: null, createdAt: null, completedAt: null, description: '', summary: null, result: null, fieldsRead: true, priority: 0, workspaceKind: null, workspacePath: null,
  skills: [], goalMode: false, goalMaxTurns: null, modelOverride: null, providerOverride: null, waitsFor: [], waitedBy: [], childResults: [], comments: [], review: null,
  activity: [{ id: 1, kind: 'created', at: null, agent: null }, { id: 2, kind: 'madeWaiting', at: null, agent: null }], runs: [], files: [], ...more };
 vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(url.startsWith('/api/board/card?') ? { card } : {}), { status: url.startsWith('/api/board/card?') ? 200 : 404, headers: { 'Content-Type': 'application/json' } }));
 const screen = await render(<LanguageProvider language={language}><LooksProvider looks={{ agents: {}, removed: {} }}><div className="gw">
  <CardWindow company={company} id={id} me="p1" seen={null} writer={true} cardHref={id => `/c/rs-learning/work/kanban/${id}`} fileHref={() => '#'} showCard={() => {}} onBoard={() => {}} onClose={() => {}}/>
 </div></LooksProvider></LanguageProvider>);
 await expect.poll(() => document.querySelector('.cw-call')).not.toBeNull();
 const activity = async () => {
  const tab = screen.container.querySelectorAll<HTMLElement>('[role="tab"]')[1];
  tab.click();
  await expect.poll(() => tab.getAttribute('aria-selected')).toBe('true');
  return screen.getByRole('tabpanel').element().textContent ?? '';
 };
 return { call: () => document.querySelector<HTMLElement>('.cw-call')!, activity };
};

test('a Card made waiting with its Agent\'s comment shows that comment as what it waits on, with the answer box', async () => {
 const { call } = await open({ question: 'Here is the draft. Approve it before anything is published.' });
 expect(call().getAttribute('aria-label')).toBe('Has a question');
 expect(call().querySelector('.cw-call__q')?.textContent).toBe('Here is the draft. Approve it before anything is published.');
 expect(call().querySelector('textarea#cw-ans')).not.toBeNull();
});

test('a Card made waiting with no word of what it waits on shows no empty question line, only the answer box under "Waiting on you"', async () => {
 const { call } = await open({});
 expect(call().getAttribute('aria-label')).toBe('Waiting on you');
 expect(call().querySelector('.cw-call__q'), 'no empty question paragraph').toBeNull();
 expect(call().querySelector('textarea#cw-ans')).not.toBeNull();
 expect(call().textContent).toContain('Send answer');
});

test.each([['en', 'Task made', 'Made waiting on you', 'Stopped on a question'], ['ar', 'المهمة اتعملت', 'اتعملت ومستنياك', 'وقف عند سؤال']] as const)(
 'in the %s interface its Activity reads made, then made waiting, never stopped on a question', async (language, created, waiting, asked) => {
  const { activity } = await open({}, language);
  const text = await activity();
  expect(text).toContain(created);
  expect(text).toContain(waiting);
  expect(text.indexOf(created)).toBeLessThan(text.indexOf(waiting));
  expect(text).not.toContain(asked);
 });

test('a Card stopped on a real question still shows its question and "Stopped on a question"', async () => {
 const { call, activity } = await open({ question: 'Which angle should the ads take?', activity: [{ id: 1, kind: 'created', at: null, agent: null }, { id: 2, kind: 'blocked', at: null, agent: lead }],
  runs: [{ id: 1, n: 1, agent: lead, state: 'question', summary: 'Which angle should the ads take?', startedAt: null, endedAt: null }] });
 expect(call().getAttribute('aria-label')).toBe('Has a question');
 expect(call().querySelector('.cw-call__q')?.textContent).toBe('Which angle should the ads take?');
 expect(await activity()).toContain('Stopped on a question');
});
