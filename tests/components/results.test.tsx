import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent, type Locator } from 'vitest/browser';
import type { ComponentProps } from 'react';
import { NumbersBoard, type Results } from '@/app/results/numbers';
import { cleanKit } from '@/lib/studio/brand.mjs';
import { cleanContent, type Post } from '@/lib/studio/posts.mjs';
import { ToastHost } from '@/app/toast';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/numbers.css';
import '@/app/studio/ui.css';
import '@/app/results/results.css';

// The Numbers page (lab): what a person reads, picks and keeps on it. The figures' own sums are tests/results.test.mjs's.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/acme/numbers' }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/app/c/[slug]/numbers/numbers-board', () => ({ AgentsFigures: () => null }));
afterEach(() => { vi.unstubAllGlobals(); history.replaceState(null, '', location.pathname); });

const today = '2026-06-20', back = (days: number) => new Date(Date.parse(`${today}T00:00:00Z`) - days * 86400000).toISOString().slice(0, 10);
const rows = Array.from({ length: 60 }, (_, at) => at + 1).flatMap(days => [
 { day: back(days), channel: 'instagram', spend: 100, leads: days <= 30 ? 10 : 5, revenue: 900 },
 { day: back(days), channel: 'tiktok', spend: 100, leads: 1 },
]);
const kept: Results = { rows, goals: { leads: 600 }, currency: 'EGP', keeps: [{ id: 'k1', person: 'p1', agent: null, source: 'pasted', rows: 120, first: back(60), last: back(1), at: '2026-06-20T08:00:00Z', undone: false }] };
const nothing: Results = { rows: [], goals: {}, currency: '', keeps: [] };
const post = { id: 'x1', status: 'published', at: `${back(3)}T09:00:00Z`, publishedAt: `${back(3)}T09:00:00Z`, content: cleanContent({ title: 'Sour or bitter?', caption: 'Taste it.' }) } as unknown as Post;
const board = (first: Results, { canWrite = true, manage = true, posts = [] as Post[] } = {}) => <div className="gw"><main className="numbers-page"><div className="gw st rs"><NumbersBoard first={first} posts={posts} period={30}
 place={{ company: 'c1', slug: 'acme', name: 'Acme', kit: cleanKit({}), today, zone: 'UTC', canWrite, manage, people: [{ id: 'p1', name: 'Maya' }], agents: [{ id: 'a1', name: 'Ads Analyst', main: false }] }}><p>The older panels</p></NumbersBoard></div></main><ToastHost/></div>;

const says = (part: Locator, words: string) => expect.poll(() => part.element().textContent).toContain(words);

test('the four figures choose what the one chart shows, and each says how it moved against the days before', async () => {
 await page.viewport(1440, 900);
 const screen = await render(board(kept));
 const figures = screen.getByRole('group', { name: 'Choose what the chart shows' }), leads = figures.getByRole('button', { name: /^Leads/ }), spend = figures.getByRole('button', { name: /^Spend/ });
 await expect.element(leads).toHaveAttribute('aria-pressed', 'true');
 await says(leads, '330');
 await says(leads, '83% more');
 await says(figures.getByRole('button', { name: /^Cost per lead/ }), 'EGP18.2');
 await says(spend, 'Same as before');
 await spend.click();
 await expect.element(spend).toHaveAttribute('aria-pressed', 'true');
 await expect.element(leads).toHaveAttribute('aria-pressed', 'false');
});

test('the figures say in plain words which channel costs more than it brings', async () => {
 const screen = await render(board(kept));
 await says(screen.getByRole('region', { name: 'What the numbers say' }), 'TikTok takes 50% of the spend and brings 9% of the leads');
});

test('a period is kept in the address, so the page opened again shows it', async () => {
 const screen = await render(board(kept));
 await screen.getByRole('button', { name: '7 days' }).click();
 expect(new URLSearchParams(location.search).get('period')).toBe('7');
 await says(screen.getByRole('group', { name: 'Choose what the chart shows' }).getByRole('button', { name: /^Leads/ }), '77');
 await screen.getByRole('button', { name: '30 days' }).click();
 expect(location.search).toBe('');
});

test('a day a post went out is marked on the chart, and the table under it has every day', async () => {
 const screen = await render(board(kept, { posts: [post] }));
 await expect.element(screen.getByText('A post went out')).toBeVisible();
 expect(document.querySelectorAll('.rs-post')).toHaveLength(1);
 await screen.getByRole('button', { name: 'As a table' }).click();
 expect(document.querySelectorAll('.rs-trend tbody tr')).toHaveLength(30);
});

test('a pasted sheet is read, shown before it is kept, kept, and taken back', async () => {
 const sent: Record<string, unknown>[] = [];
 vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => { const asked = JSON.parse(String(init?.body)); sent.push(asked); return new Response(JSON.stringify(asked.act === 'undo' ? nothing : kept), { status: 200, headers: { 'Content-Type': 'application/json' } }); });
 const screen = await render(board(nothing));
 await screen.getByRole('button', { name: /Paste a sheet/ }).click();
 const dialog = screen.getByRole('dialog');
 await userEvent.fill(dialog.getByRole('textbox').element(), 'Day\tPlatform\tAmount spent (EGP)\tResults\n2026-06-18\tInstagram\t1,200\t30\n2026-06-19\tInstagram\t900\t21');
 await dialog.getByRole('button', { name: 'Keep 2 rows' }).click();
 await expect.poll(() => sent.length).toBe(1);
 expect(sent[0]).toMatchObject({ act: 'keep', source: 'pasted', currency: 'EGP', rows: [{ day: '2026-06-18', channel: 'instagram', spend: 1200, leads: 30 }, { day: '2026-06-19', channel: 'instagram', spend: 900, leads: 21 }] });
 await expect.element(screen.getByRole('group', { name: 'Choose what the chart shows' })).toBeVisible();
 await screen.getByRole('button', { name: 'Undo' }).click();
 await expect.poll(() => sent[1]).toMatchObject({ act: 'undo', keep: sent[0].keep });
 await expect.element(screen.getByRole('button', { name: /Paste a sheet/ })).toBeVisible();
});

test('a Viewer reads every figure and is offered no way to change one', async () => {
 const screen = await render(board(kept, { canWrite: false, manage: false }));
 await expect.element(screen.getByRole('group', { name: 'Choose what the chart shows' })).toBeVisible();
 expect(screen.getByRole('button', { name: 'Add numbers' }).elements()).toHaveLength(0);
 expect(screen.getByRole('button', { name: 'Change' }).elements()).toHaveLength(0);
 await screen.rerender(board(nothing, { canWrite: false, manage: false }));
 expect(screen.getByRole('button', { name: /Paste a sheet/ }).elements()).toHaveLength(0);
});

test('at 390 px nothing on the page is wider than the phone', async () => {
 await page.viewport(390, 844);
 await render(board(kept, { posts: [post] }));
 expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
});
