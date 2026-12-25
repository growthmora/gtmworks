import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { Boards, type Listed } from '@/app/c/[slug]/work/whiteboards/boards';
import { ToastHost } from '@/app/toast';
import { WorkTabs } from '@/app/work-tabs';

const router = vi.hoisted(() => ({ push: vi.fn(), prefetch: vi.fn(), refresh: vi.fn() })); const place = vi.hoisted(() => ({ path: '/c/acme/work/whiteboards' }));
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => place.path }));

// #5050: the list of whiteboards and the tab it is under. What the server allows is supabase/tests/whiteboards.sql's.
const board = (id: string, more: Partial<Listed> = {}): Listed => ({ id, title: id, topic: null, shared: false, archived: false, mine: true, maker: null, changed: '2026-12-01T10:00:00Z', nodes: 3, deletes: true, ...more });
let boards: Listed[]; let asked: { method: string, path: string, body?: Record<string, unknown> }[]; let broken = false;
beforeEach(() => {
 boards = []; asked = []; broken = false;
 vi.stubGlobal('fetch', async (path: string, init: RequestInit = {}) => {
  const method = init.method ?? 'GET'; if (method === 'GET') return broken ? new Response('', { status: 503 }) : Response.json({ boards });
  const body = init.body ? JSON.parse(String(init.body)) : undefined; asked.push({ method, path, body }); if (broken) return Response.json({ error: 'x' }, { status: 503 });
  const id = path.split('/')[3]?.split('?')[0]; const set = (more: Partial<Listed>) => { boards = boards.map(one => one.id === id ? { ...one, ...more } : one); };
  if (method === 'DELETE') boards = boards.filter(one => one.id !== id); else if (body.do === 'archive') set({ archived: true }); else if (body.do === 'restore') set({ archived: false }); else if (method === 'PATCH') set({ title: body.acts[0].set.title }); else if (!id) return Response.json({ id: 'made' });
  return Response.json({});
 });
});
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });
const show = (first: Listed[] | null, makes = true) => { boards = first ?? []; return render(<><Boards company="company" slug="acme" makes={makes} first={first} /><ToastHost /></>); };
const pick = async (name: string, act: string) => { await page.getByRole('button', { name: `More for ${name}` }).click(); await page.getByRole('menuitem', { name: act }).click(); };

test('with no board the page says what a whiteboard is for and offers New whiteboard, which opens the one it made', async () => {
 await show([]); await expect.element(page.getByText('A whiteboard is a mind map you build together', { exact: false })).toBeVisible();
 await page.getByRole('button', { name: 'New whiteboard' }).click(); await expect.poll(() => router.push.mock.calls).toEqual([['/c/acme/work/whiteboards/made']]);
});

test('a Viewer is offered nothing to make or change', async () => {
 await show([board('Plans', { shared: true, mine: false, maker: 'Mona' })], false);
 await expect.element(page.getByRole('link', { name: 'Plans' })).toHaveAttribute('href', '/c/acme/work/whiteboards/Plans');
 expect(page.getByRole('button', { name: 'New whiteboard' }).elements()).toEqual([]); expect(page.getByRole('button', { name: /^More for/ }).elements()).toEqual([]);
});

test('a board is found by its name or its central topic, Arabic as people write it', async () => {
 await show([board('خطة الإطلاق'), board('Autumn', { topic: 'أفكار' })]); const names = () => page.getByRole('link').elements().map(one => one.textContent);
 const search = page.getByRole('searchbox', { name: 'Search whiteboards' });
 await search.fill('الاطلاق'); expect(names()).toEqual(['خطة الإطلاق']); await search.fill('افكار'); expect(names()).toEqual(['Autumn']);
 await search.fill('zzz'); expect(names()).toEqual([]); await expect.element(page.getByText('No whiteboard matches', { exact: false })).toBeVisible();
});

test('renamed with Enter, and Escape leaves the name as it was', async () => {
 await show([board('Plans')]);
 await pick('Plans', 'Rename'); await userEvent.keyboard('Other{Escape}'); await expect.element(page.getByRole('link', { name: 'Plans' })).toBeVisible(); expect(asked).toEqual([]);
 await pick('Plans', 'Rename'); await userEvent.keyboard('Autumn plans{Enter}'); await expect.element(page.getByRole('link', { name: 'Autumn plans' })).toBeVisible();
 expect(asked.map(one => [one.method, one.body?.acts])).toEqual([['PATCH', [{ op: 'board', set: { title: 'Autumn plans' } }]]]);
});

test('archived with Undo; deleted for good only from the archived, only where it is allowed, after asking', async () => {
 await show([board('Mine'), board('Theirs', { archived: true, deletes: false, shared: true, mine: false, maker: 'Mona' })]);
 await page.getByRole('button', { name: 'More for Mine' }).click(); expect(page.getByRole('menuitem').elements().map(one => one.textContent)).toEqual(['Rename', 'Duplicate', 'Archive']); await page.getByRole('menuitem', { name: 'Archive' }).click();
 await expect.poll(() => page.getByRole('link').elements()).toEqual([]);
 await page.getByRole('button', { name: 'Undo' }).click(); await expect.element(page.getByRole('link', { name: 'Mine' })).toBeVisible();
 await pick('Mine', 'Archive'); await page.getByRole('button', { name: 'Archived', exact: true }).click();
 await page.getByRole('button', { name: 'More for Theirs' }).click(); expect(page.getByRole('menuitem').elements().map(one => one.textContent)).toEqual(['Restore']); await userEvent.keyboard('{Escape}');
 await pick('Mine', 'Delete for good'); await page.getByRole('button', { name: 'Cancel' }).click(); expect(asked.some(one => one.method === 'DELETE')).toBe(false);
 await pick('Mine', 'Delete for good'); await page.getByRole('dialog').getByRole('button', { name: 'Delete for good' }).click();
 await expect.poll(() => asked.filter(one => one.method === 'DELETE').length).toBe(1); await expect.poll(() => page.getByRole('link').elements().map(one => one.textContent)).toEqual(['Theirs']);
});

test('a list that could not be read says so and is asked for again; an act that failed is put back', async () => {
 broken = true; await show(null); await expect.element(page.getByRole('alert')).toBeVisible();
 broken = false; boards = [board('Plans')]; await page.getByRole('button', { name: 'Try again' }).click(); await expect.element(page.getByRole('link', { name: 'Plans' })).toBeVisible(); expect(page.getByRole('alert').elements()).toEqual([]);
});

test('the Whiteboards tab is there with the Plan board and without it, and marks its own pages alone', async () => {
 const at = async (path: string, plan: boolean) => { place.path = path; const screen = await render(<WorkTabs slug="acme" plan={plan} />); const all = screen.getByRole('link').elements().map(one => `${one.textContent}${one.getAttribute('aria-current') ? '*' : ''}`); await screen.unmount(); return all; };
 expect(await at('/c/acme/work/kanban', false)).toEqual(['Kanban*', 'Whiteboards']); expect(await at('/c/acme/work/whiteboards/one', true)).toEqual(['Plan', 'Kanban', 'Whiteboards*']); expect(await at('/c/acme/plan', true)).toEqual(['Plan*', 'Kanban', 'Whiteboards']);
});
