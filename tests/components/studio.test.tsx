import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import type { ComponentProps } from 'react';
import { StudioPage, type View } from '@/app/studio/studio';
import { BrandPage } from '@/app/studio/brand-page';
import { ToastHost } from '@/app/toast';
import { cleanKit } from '@/lib/studio/brand.mjs';
import { cleanContent, type Post } from '@/lib/studio/posts.mjs';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/studio/ui.css';
import '@/app/studio/studio.css';
import '@/app/studio/editor.css';
import '@/app/studio/brand.css';

// The Studio's pages (lab): a post written, checked and decided, a month planned, and the Brand they work from. What the
// check finds, how a month is filled and how slides are drawn are tests/studio-*.test.mjs's.
vi.mock('next/navigation', async () => { const { useSyncExternalStore } = await import('react');
 // The address as the pages change it, through history alone.
 const watch = (tell: () => void) => { const every = setInterval(tell, 30); return () => clearInterval(every); };
 return { useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/acme/studio', useSearchParams: () => new URLSearchParams(useSyncExternalStore(watch, () => location.search)) }; });
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));

// The first of a month a year on, so the whole of it is still to come whatever day this runs.
const year = new Date().getUTCFullYear() + 1, now = `${year}-03-01T06:00:00.000Z`, at = (day: number) => `${year}-03-${String(day).padStart(2, '0')}T09:00:00.000Z`;
const kit = cleanKit({ words: [{ avoid: 'cheap', use: 'fair' }], rules: { prices: false, promises: true, call: false, hashtags: 5, emoji: 3, shouting: true }, rhythm: { perWeek: 3, days: [1, 3, 5], times: ['09:00'], channels: ['instagram'], weekStart: 1, zone: 'UTC' } });
const post = (id: string, status: Post['status'], day: number | null, title: string, caption = 'Fresh this morning.'): Post => ({ id, status, at: day ? at(day) : null, revision: 1, person: 'p2', agent: null, decidedBy: null, decidedAt: null, note: null, publishedAt: null, url: null, numbers: {}, created: now, updated: now, archived: null, content: cleanContent({ title, caption, channels: ['instagram'], format: 'post', pillar: 'teach', slides: [{ t: 'headline', title }] }) });
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
let company = '', companies = 0, posts: Post[] = [], newer = false;
const sent: { url: string, body: Record<string, unknown> & { content?: Post['content'] } }[] = [];
beforeEach(async () => {
 await page.viewport(1440, 900);
 company = `30000000-0000-0000-0000-${String(++companies).padStart(12, '0')}`; posts = []; newer = false; sent.length = 0;
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  if (init?.method !== 'POST') return url.startsWith('/api/studio/posts?') ? answer(url.includes('&post=') ? { events: [] } : { stamp: String(sent.length), posts }) : answer({}, 404);
  const body = JSON.parse(String(init.body)); sent.push({ url, body });
  if (url.startsWith('/api/studio/brand')) return newer ? answer({ error: 'changed' }, 409) : answer({ kit: body.kit, version: 2, by: 'Maya Chen', agents: true });
  if (!url.startsWith('/api/studio/posts')) return answer({});
  const was = posts.find(one => one.id === body.post) ?? post(body.post, 'idea', null, '', '');
  const status = ({ approve: 'approved', send: 'review', changes: 'changes', back: 'draft', publish: 'published' } as Record<string, Post['status']>)[body.act] ?? (body.content?.caption && was.status === 'idea' ? 'draft' : was.status);
  const next = { ...was, status, revision: was.revision + 1, ...body.act === 'save' ? { content: cleanContent(body.content), at: body.at } : {} };
  posts = [...posts.filter(one => one.id !== next.id), next]; return answer({ post: next });
 });
});
afterEach(() => { vi.unstubAllGlobals(); history.replaceState(null, '', location.pathname); });
const show = ({ view = 'calendar' as View, manage = true, canWrite = true } = {}) => render(<div className="gw"><StudioPage view={view} now={now} first={{ stamp: '0', posts }}
 studio={{ company, slug: 'acme', name: 'Acme', handle: 'acme', kit, branded: true, me: 'p1', role: manage ? 'owner' : canWrite ? 'contributor' : 'viewer', manage, canWrite, people: [{ id: 'p1', name: 'Maya Chen' }, { id: 'p2', name: 'Jonah Reed' }], agents: [{ id: 'a1', name: 'Copywriter', main: false }] }}/><ToastHost/></div>);

test('a post is written, checked as it is typed and corrected in one press, then approved', async () => {
 const screen = await show();
 await screen.getByRole('button', { name: 'New post' }).click();
 const words = screen.getByRole('textbox', { name: 'Caption' });
 await words.fill('A cheap cup, at home.');
 await expect.element(screen.getByText(/You do not write/)).toBeVisible();
 await screen.getByRole('button', { name: 'Change', exact: true }).click();
 await expect.element(words).toHaveValue('A fair cup, at home.');
 await expect.poll(() => sent.at(-1)?.body).toMatchObject({ act: 'save', content: { caption: 'A fair cup, at home.' } });
 await screen.getByRole('button', { name: 'Approve' }).click();
 await expect.poll(() => sent.at(-1)?.body.act).toBe('approve');
});

test('a Contributor sends a post for review and is never offered to approve it; a Viewer only reads', async () => {
 posts = [post('one', 'draft', 9, 'Cold brew')]; history.replaceState(null, '', '?post=one');
 const screen = await show({ manage: false });
 await expect.element(screen.getByRole('button', { name: 'Send for review' })).toBeVisible();
 expect(screen.getByRole('button', { name: 'Approve' }).query()).toBeNull();
 await screen.getByRole('button', { name: 'Send for review' }).click();
 await expect.poll(() => sent.at(-1)?.body).toMatchObject({ post: 'one', act: 'send' });
 await screen.unmount();
 const viewer = await show({ manage: false, canWrite: false });
 await expect.element(viewer.getByRole('textbox', { name: 'Caption' })).toHaveAttribute('readonly');
 expect(viewer.getByRole('button', { name: 'New post' }).query()).toBeNull();
});

test('a change someone else saved first is shown, and neither side is lost without a choice', async () => {
 posts = [post('one', 'draft', 9, 'Cold brew')]; history.replaceState(null, '', '?post=one');
 const screen = await show(), theirs = { ...posts[0], revision: 5, content: { ...posts[0].content, caption: 'Theirs.' } };
 const usual = fetch; vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => init?.method === 'POST' && JSON.parse(String(init.body)).expected === 1 ? (posts = [theirs], answer({ error: 'changed' }, 409)) : usual(url, init));
 await screen.getByRole('textbox', { name: 'Caption' }).fill('Mine.');
 await expect.element(screen.getByRole('alert')).toBeVisible();
 await expect.element(screen.getByRole('textbox', { name: 'Caption' })).toHaveValue('Mine.');
 await screen.getByRole('button', { name: 'Keep mine' }).click();
 await expect.poll(() => sent.at(-1)?.body).toMatchObject({ expected: 5, content: { caption: 'Mine.' } });
});

test('a month is planned in one press, changed where it stands, and handed to an Agent as one Task', async () => {
 const screen = await show();
 await screen.getByRole('button', { name: 'Plan the month' }).click();
 const plan = screen.getByRole('region', { name: 'Plan the month' }), ideas = () => document.querySelectorAll('.cal__grid .ghost').length;
 await expect.element(plan).toBeVisible(); const all = ideas(); expect(all).toBeGreaterThan(8);
 expect(sent, 'nothing is kept until it is added').toHaveLength(0);
 await screen.getByRole('button', { name: /^Leave out/ }).first().click();
 await expect.poll(ideas).toBe(all - 1);
 await plan.getByRole('combobox', { name: 'Who writes them' }).selectOptions('Copywriter writes them');
 await plan.getByRole('button', { name: `Add ${all - 1} ideas` }).click();
 await expect.poll(() => sent.filter(one => one.url === '/api/board/cards').length).toBe(1);
 const kept = sent.filter(one => one.body.act === 'save'), task = sent.find(one => one.url === '/api/board/cards')!.body;
 expect(kept).toHaveLength(all - 1); expect(task.assignee).toBe('agent:a1');
 for (const one of kept) expect(String(task.description)).toContain(String(one.body.post));
 await expect.element(screen.getByText('Added, and Copywriter has started writing')).toBeVisible();
});

test('coming from Today to plan, the ideas are there and the address says it once', async () => {
 history.replaceState(null, '', '?plan=1'); const screen = await show();
 await expect.element(screen.getByRole('region', { name: 'Plan the month' })).toBeVisible(); expect(location.search).toBe('');
});

test('at 390 px each view fits the phone and a post opens over the whole of it', async () => {
 await page.viewport(390, 844); posts = [post('one', 'review', 9, 'Cold brew'), post('two', 'approved', 10, 'Behind the roast'), post('three', 'idea', null, 'Why we slurp', '')];
 for (const view of ['calendar', 'feed', 'pipeline'] as const) { const screen = await show({ view }); await expect.element(screen.getByText('Cold brew').first()).toBeInTheDocument(); expect(document.documentElement.scrollWidth, view).toBeLessThanOrEqual(390); await screen.unmount(); }
 history.replaceState(null, '', '?post=one'); const screen = await show();
 await expect.element(screen.getByRole('dialog', { name: 'Cold brew' })).toBeVisible();
 await expect.poll(() => screen.getByRole('dialog', { name: 'Cold brew' }).element().getBoundingClientRect().width).toBe(390);
 await screen.getByRole('button', { name: 'Close' }).click(); await expect.poll(() => location.search).toBe('');
});

const brand = (manage = true) => render(<div className="gw"><BrandPage company={company} name="Acme" manage={manage} first={{ kit, version: 1, by: 'Maya Chen' } as ComponentProps<typeof BrandPage>['first']}/><ToastHost/></div>);
test('the Brand is saved whole and against the version it was read at; a newer one is never written over', async () => {
 newer = true; const screen = await brand();
 expect(screen.getByRole('region', { name: 'You have unsaved changes' }).query()).toBeNull();
 const first = screen.getByRole('textbox', { name: 'How you sound' }); await first.fill('Plain and warm.');
 const bar = screen.getByRole('region', { name: 'You have unsaved changes' }); await bar.getByRole('button', { name: 'Save' }).click();
 await expect.element(screen.getByText(/Someone saved a newer version/)).toBeVisible(); await expect.element(first).toHaveValue('Plain and warm.');
 newer = false; await bar.getByRole('button', { name: 'Save' }).click();
 await expect.element(screen.getByText('Saved. Your Agents now write this way.')).toBeVisible();
 expect(sent.at(-1)!.body.expected).toBe(1); expect(Object.keys(sent.at(-1)!.body.kit as object).sort()).toEqual(Object.keys(kit).sort());
 await expect.element(screen.getByRole('button', { name: /^Version 2/ })).toBeVisible(); await expect.element(bar).not.toBeInTheDocument();
});

test('someone who does not manage the Company reads the Brand and cannot change it', async () => {
 const screen = await brand(false);
 await expect.element(screen.getByRole('textbox', { name: 'How you sound' })).toBeDisabled();
 await userEvent.tab(); expect(screen.getByRole('button', { name: 'Save' }).query()).toBeNull();
});
