import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { WorkTabs } from '@/app/work-tabs';
import { PlanBoardFrame } from '@/app/c/[slug]/plan/[[...path]]/plan-frame';
import { pageBeingOpened, setPageBeingOpened } from '@/lib/page-opening';

const router = vi.hoisted(() => ({ push: vi.fn(), prefetch: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => '/c/acme/work/kanban' }));
vi.mock('@/app/shell-bell', () => ({ ShellBell: () => null }));

// #4547: a press of the Plan tab, as of the rail's Work, asks which board the person viewed last as it is made, so a board
// opened since the press before is the one that opens; and it goes nowhere the person no longer wants.
const boardA = '70000000-0000-4000-8000-00000000000a', boardB = '70000000-0000-4000-8000-00000000000b';
const last = vi.fn<(url: string) => Promise<Response>>();
const says = (board: string | null) => last.mockResolvedValueOnce(Response.json({ board }));
beforeEach(() => { vi.stubGlobal('fetch', last); });
afterEach(() => { vi.unstubAllGlobals(); vi.resetAllMocks(); setPageBeingOpened(null); });

test('each press opens the board viewed last by then, and prepares no page before it', async () => {
 const screen = await render(<WorkTabs slug="acme" plan/>);
 const plan = screen.getByRole('link', { name: 'Plan' });
 says(boardA);
 await plan.click();
 await expect.poll(() => router.push.mock.calls).toEqual([[`/c/acme/plan/b/${boardA}`]]);
 expect(last.mock.lastCall?.[0]).toBe('/c/acme/plan/addon/api/me/last-board');
 await expect.poll(pageBeingOpened).toBeNull();
 says(boardB);
 await plan.click();
 await expect.poll(() => router.push.mock.lastCall).toEqual([`/c/acme/plan/b/${boardB}`]);
 expect(router.prefetch).not.toHaveBeenCalled();
 // A new tab asks the server, which leads to the same board.
 expect(plan.element().getAttribute('href')).toBe('/c/acme/work');
});

test('with no last board, or none that can be read, the Plan board\'s Home opens', async () => {
 const plan = (await render(<WorkTabs slug="acme" plan/>)).getByRole('link', { name: 'Plan' });
 for (const answer of [() => says(null), () => last.mockResolvedValueOnce(new Response('', { status: 503 })), () => last.mockRejectedValueOnce(new TypeError('Failed to fetch'))]) {
  router.push.mockClear();
  answer();
  await plan.click();
  await expect.poll(() => router.push.mock.calls).toEqual([['/c/acme/plan']]);
  await expect.poll(pageBeingOpened).toBeNull();
 }
});

test('a person who opened another page while it was asked stays there', async () => {
 const plan = (await render(<WorkTabs slug="acme" plan/>)).getByRole('link', { name: 'Plan' });
 let answer: (response: Response) => void = () => {};
 last.mockReturnValueOnce(new Promise(resolve => { answer = resolve; }));
 await plan.click();
 expect(pageBeingOpened()).toBe('/c/acme/plan');
 setPageBeingOpened('/c/acme/numbers');
 answer(Response.json({ board: boardA }));
 // The next press is the only one that goes anywhere: the first one's answer opened nothing.
 says(boardB);
 await expect.poll(async () => { await plan.click(); return router.push.mock.calls; }).toEqual([[`/c/acme/plan/b/${boardB}`]]);
});

test('with the Plan board on screen, its own page goes to the board and the router stays', async () => {
 const screen = await render(<><WorkTabs slug="acme" plan/><PlanBoardFrame title="Plan board" frame="/c/acme/plan" addon="/c/acme/plan/addon" page=""/></>);
 const inside = () => document.querySelector('iframe')!.contentWindow!.location.pathname;
 await expect.poll(inside).toBe('/c/acme/plan/addon');
 says(boardA);
 await screen.getByRole('link', { name: 'Plan' }).click();
 await expect.poll(inside).toBe(`/c/acme/plan/addon/b/${boardA}`);
 expect(router.push).not.toHaveBeenCalled();
 expect(pageBeingOpened()).toBeNull();
});
