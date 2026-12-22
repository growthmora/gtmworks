import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import type { ComponentProps } from 'react';
import { TodayPage } from '@/app/today/today';
import { StoppedLine } from '@/app/c/[slug]/[[...section]]/home-board';
import type { BoardCard } from '@/app/board-read';
import type { Row } from '@/lib/today.mjs';
import { cleanKit } from '@/lib/studio/brand.mjs';
import { cleanContent, type Post } from '@/lib/studio/posts.mjs';
import { ToastHost } from '@/app/toast';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/studio/ui.css';
import '@/app/studio/studio.css';
import '@/app/studio/editor.css';
import '@/app/results/results.css';
import '@/app/today/today.css';

// Today (lab): what needs the reader, one whole decision at a time, and what they do about it. The deck's order and who is
// asked what are tests/today.test.mjs's.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/acme/home', useSearchParams: () => new URLSearchParams(location.search) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/app/board-live', () => ({ followBoard: () => () => {}, useCardChanges: () => {} }));

const now = Date.now(), at = (hours: number) => new Date(now + hours * 3600000).toISOString();
const post = (id: string, status: Post['status'], hours: number, title: string, caption = 'Fresh this morning.'): Post => ({ id, status, at: at(hours), revision: 1, person: 'p2', agent: null, decidedBy: null, decidedAt: null, note: null, publishedAt: null, url: null, numbers: {}, created: at(-50), updated: at(-1), archived: null, content: cleanContent({ title, caption, channels: ['instagram'], slides: [{ t: 'headline', title }] }) });
const question = { id: 't_1', title: 'Which month?', column: 'blocked', symbol: { kind: 'question' }, agent: { id: 'a1', name: 'Ads Analyst' }, waits: { mine: true, person: null }, comments: 0, createdAt: now / 1000 - 60, board: { slug: 'default', name: 'Default' } } as unknown as BoardCard;
const parked = { ...question, id: 't_2', title: 'Parked', symbol: { kind: 'failed' }, waits: undefined } as unknown as BoardCard;
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
let company = '', companies = 0, cards: BoardCard[] = [], boardDown = false, refuse: string | null = null, posts: Post[] = [];
const sent: { url: string, body: Record<string, unknown> }[] = [];
beforeEach(() => {
 company = `20000000-0000-0000-0000-${String(++companies).padStart(12, '0')}`; cards = []; boardDown = false; refuse = null; sent.length = 0;
 posts = [post('later', 'review', 90, 'Behind the roast'), post('soon', 'review', 20, 'Cold brew in winter')];
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  if (init?.method && init.method !== 'GET') { const body = JSON.parse(String(init.body)) as Record<string, unknown>; sent.push({ url, body });
   if (url.startsWith('/api/studio/posts')) { if (refuse) return answer({ error: refuse }, 409); posts = posts.map(one => one.id === body.post ? { ...one, status: ({ approve: 'approved', changes: 'changes', back: 'draft', send: 'review' } as Record<string, Post['status']>)[String(body.act)], revision: one.revision + 1 } : one); return answer({ post: posts.find(one => one.id === body.post) }); }
   if (url.startsWith('/api/board/card/comments')) cards = []; return answer({}); }
  if (url.startsWith('/api/studio/posts')) return answer({ stamp: String(now), posts });
  if (boardDown) return answer({ error: 'boardUnreachable' }, 503);
  if (url.startsWith('/api/board/every?')) return answer({ cards, boards: [{ slug: 'default', name: 'Default' }], columns: [], manual: {} });
  if (url.startsWith('/api/board/card?')) return answer({ card: { ...question, question: 'The launch or the month after?', description: '' } });
  if (url.startsWith('/api/board?')) return answer({ cards, main: null, columns: [], manual: {} });
  return answer({}, 404);
 });
});
afterEach(() => { vi.unstubAllGlobals(); history.replaceState(null, '', location.pathname); });
const show = ({ manage = true, canWrite = true, rows = [] as Row[] } = {}) => render(<div className="gw"><TodayPage person="Maya Chen" now={new Date(now).toISOString()} first={{ stamp: '0', posts }} rows={rows} results={null}
 studio={{ company, slug: 'acme', name: 'Acme', handle: 'acme', kit: cleanKit({}), branded: true, me: 'p1', role: manage ? 'owner' : 'viewer', manage, canWrite, people: [{ id: 'p1', name: 'Maya Chen' }, { id: 'p2', name: 'Jonah Reed' }], agents: [{ id: 'a1', name: 'Ads Analyst', main: false }] } as ComponentProps<typeof TodayPage>['studio']}>
 <StoppedLine company={company} slug="acme"/></TodayPage><ToastHost/></div>);
const front = () => document.querySelector('.td-swipe .td-card')?.getAttribute('aria-label') ?? null;
const waits = () => document.querySelector('.td-deck h2 b')?.textContent ?? '0';

test('the post that goes out soonest is drawn whole, and approving it brings the next', async () => {
 await page.viewport(1440, 900);
 const screen = await show();
 await expect.poll(front).toBe('Cold brew in winter'); expect(waits()).toBe('2');
 await expect.element(screen.getByText('Jonah Reed made it')).toBeVisible();
 await screen.getByRole('button', { name: 'Approve', exact: true }).click();
 await expect.poll(front).toBe('Behind the roast'); expect(waits()).toBe('1');
 expect(sent[0].body).toMatchObject({ post: 'soon', act: 'approve' });
 await screen.getByRole('button', { name: 'Undo' }).click();
 await expect.poll(front).toBe('Cold brew in winter');
 expect(sent.map(one => one.body.act)).toEqual(['approve', 'back', 'send']);
});

test('a decision the server refuses comes back, and says so', async () => {
 refuse = 'postMoved';
 await show(); await expect.poll(front).toBe('Cold brew in winter');
 await userEvent.keyboard('a');
 await expect.element(page.getByText('Someone else decided it first')).toBeVisible();
 expect(front()).toBe('Cold brew in winter'); expect(waits()).toBe('2');
});

test('asking for changes needs words, and Later puts a decision last without deciding it', async () => {
 const screen = await show(); await expect.poll(front).toBe('Cold brew in winter');
 await userEvent.keyboard('l'); await expect.poll(front).toBe('Behind the roast'); expect(sent).toHaveLength(0);
 await screen.getByRole('button', { name: 'Ask for changes' }).click();
 await expect.element(screen.getByRole('button', { name: 'Send back' })).toBeDisabled();
 await userEvent.keyboard('Say the price.'); expect(sent, 'the letters are words here, not keys').toHaveLength(0);
 await screen.getByRole('button', { name: 'Send back' }).click();
 await expect.poll(() => sent[0]?.body).toMatchObject({ post: 'later', act: 'changes', note: 'Say the price.' });
 await expect.poll(front).toBe('Cold brew in winter');
});

test('an Agent\'s question is answered in place, on its own board', async () => {
 cards = [question, parked]; posts = [];
 const screen = await show();
 await expect.element(screen.getByText('The launch or the month after?')).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Send answer' })).toBeDisabled();
 await screen.getByRole('textbox', { name: 'Your answer' }).fill('The launch.');
 await screen.getByRole('button', { name: 'Send answer' }).click();
 await expect.poll(() => sent[0]).toMatchObject({ url: '/api/board/card/comments?board=default', body: { card: 't_1', body: 'The launch.', answer: true } });
 await expect.poll(front).toBeNull();
 await expect.element(screen.getByRole('heading', { name: 'Nothing needs you' })).toBeVisible();
});

test('a board that cannot be read is said, and never counted as nothing stopped', async () => {
 boardDown = true; const screen = await show();
 await expect.element(screen.getByText('The Agents’ Tasks could not be read just now, so one of them may be missing here.')).toBeVisible();
 await expect.element(screen.getByText('The board could not be read')).toBeVisible();
 expect(front()).toBe('Cold brew in winter');
});

test('the stopped Tasks are counted from the board\'s own read, with the way to them', async () => {
 cards = [parked]; const screen = await show();
 await expect.element(screen.getByRole('link', { name: 'One Task is stopped' })).toHaveAttribute('href', '/c/acme/work/kanban');
});

test('a week with nothing in it offers to plan the month, and is no row of warnings', async () => {
 posts = []; const screen = await show();
 await expect.element(screen.getByRole('link', { name: 'Plan the month' }).first()).toHaveAttribute('href', '/c/acme/studio?plan=1');
 expect(document.querySelectorAll('.td-week li[data-gap]')).toHaveLength(0);
});

test('a Viewer is asked nothing and sees what goes out next, and at 390 px nothing is wider than the phone', async () => {
 await page.viewport(390, 844);
 const screen = await show({ manage: false, canWrite: false });
 await expect.element(screen.getByRole('heading', { name: 'What goes out next' })).toBeVisible();
 await expect.element(screen.getByText('Next out, in 20 hours')).toBeVisible();
 expect(screen.getByRole('button', { name: 'Approve' }).query()).toBeNull(); expect(screen.getByRole('button', { name: /^Add a post/ }).query()).toBeNull();
 expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
 await page.viewport(1440, 900);
});
