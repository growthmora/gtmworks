import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { WorkTabs } from '@/app/work-tabs';
import { PlanBoardFrame } from '@/app/c/[slug]/plan/[[...path]]/plan-frame';
import { lendBeside } from '@/app/beside-store';
import { goToWork, openOnBoard, usePlanBoardShown } from '@/lib/plan-board-open';
import { pageBeingOpened, setPageBeingOpened } from '@/lib/page-opening';

const at = vi.hoisted(() => ({ path: '/c/acme/work/kanban', search: '' }));
const router = vi.hoisted(() => ({ push: vi.fn(), prefetch: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => at.path, useSearchParams: () => new URLSearchParams(at.search) }));
vi.mock('@/app/shell-bell', () => ({ ShellBell: () => null }));

// #4547: a press of the Plan tab, as of the rail's Work, asks which board the person viewed last as it is made, so a board
// opened since the press before is the one that opens; and it goes nowhere the person no longer wants.
const boardA = '70000000-0000-4000-8000-00000000000a', boardB = '70000000-0000-4000-8000-00000000000b';
const last = vi.fn<(url: string) => Promise<Response>>();
const says = (board: string | null) => last.mockResolvedValueOnce(Response.json({ board }));
beforeEach(() => { vi.stubGlobal('fetch', last); });
afterEach(() => { vi.unstubAllGlobals(); vi.resetAllMocks(); setPageBeingOpened(null); at.path = '/c/acme/work/kanban'; at.search = ''; });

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
 // Pressed again while the first is still asked: the later press counts, and the first one's answer opens nothing.
 says(boardB);
 await plan.click();
 await expect.poll(() => router.push.mock.calls).toEqual([[`/c/acme/plan/b/${boardB}`]]);
 answer(Response.json({ board: boardA }));
 await expect.poll(pageBeingOpened).toBeNull();
 expect(router.push).toHaveBeenCalledTimes(1);
});

test('of two controls pressed one after the other, only the later one\'s answer opens a board', async () => {
 const screen = await render(<><WorkTabs slug="acme" plan/><div data-testid="other"><WorkTabs slug="acme" plan/></div></>);
 const [first, second] = screen.getByRole('link', { name: 'Plan' }).all();
 const answers: ((response: Response) => void)[] = [];
 last.mockImplementation(() => new Promise(resolve => { answers.push(resolve); }));
 await first!.click();
 await second!.click();
 answers[0]!(Response.json({ board: boardA }));
 // The first one's answer has been read by the time a later one has.
 await expect.poll(() => answers.length).toBe(2);
 answers[1]!(Response.json({ board: boardB }));
 await expect.poll(() => router.push.mock.calls).toEqual([[`/c/acme/plan/b/${boardB}`]]);
 await expect.poll(pageBeingOpened).toBeNull();
});

test('Work from the search box or the Company menu opens the last board there, and nothing once the person goes elsewhere', async () => {
 const push = vi.fn();
 says(boardA);
 await goToWork('birch', push, '/c/birch/work');
 expect(last.mock.lastCall?.[0]).toBe('/c/birch/plan/addon/api/me/last-board');
 // That Company has no Plan board to say one: the server sends its Work on.
 last.mockResolvedValueOnce(new Response('', { status: 404 }));
 await goToWork('birch', push, '/c/birch/work');
 expect(push.mock.calls).toEqual([[`/c/birch/plan/b/${boardA}`], ['/c/birch/work']]);
 says(boardB);
 const late = goToWork('birch', push);
 setPageBeingOpened('/c/acme/numbers');
 await late;
 expect(push).toHaveBeenCalledTimes(2);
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

// #5009: what the router opened last says nothing of where the page inside is now, so the frame goes there itself.
test('a card or comment opened again goes to it wherever the page inside is, and one already shown keeps its filter', async () => {
 const card = '/c/acme/plan/c/80000000-0000-4000-8000-00000000000a', comment = '90000000-0000-4000-8000-00000000000a';
 await render(<PlanBoardFrame title="Plan board" frame="/c/acme/plan" addon="/c/acme/plan/addon" page={card.slice('/c/acme/plan'.length)}/>);
 const inside = () => { const { pathname, search, hash } = document.querySelector('iframe')!.contentWindow!.location; return `${pathname}${search}${hash}`; };
 const shown = card.replace('/plan/', '/plan/addon/');
 await expect.poll(inside).toBe(shown);
 // The card closed: the page inside is at its board, under a filter.
 document.querySelector('iframe')!.contentWindow!.history.pushState(null, '', `/c/acme/plan/addon/b/${boardA}?filter=complete:yes`);
 expect(openOnBoard(card)).toBe(true);
 await expect.poll(inside).toBe(shown);
 // The card shown under a filter: its comment is a place on that page, and the card asked for alone changes nothing.
 document.querySelector('iframe')!.contentWindow!.history.replaceState(null, '', `${shown}?filter=complete:yes`);
 expect(openOnBoard(`${card}?comment=${comment}`)).toBe(true);
 await expect.poll(inside).toBe(`${shown}?filter=complete:yes#comment-${comment}`);
 expect(openOnBoard(card)).toBe(true);
 expect(inside()).toBe(`${shown}?filter=complete:yes#comment-${comment}`);
 // Another Company's board is the router's to open.
 expect(openOnBoard('/c/birch/plan')).toBe(false);
 // So is an Agent's Run on a card, gtmworks's own page under the board's address (#5284).
 expect(openOnBoard(`/c/acme/plan/runs/${comment.slice(-36)}`)).toBe(false);
});

// #5171: gone back to from another page, the router draws the board it opened last at the address the page inside had gone on to.
test('the page inside starts at the address in the address bar, and the board it goes to is told from the press', async () => {
 at.path = `/c/acme/plan/b/${boardB}`; at.search = 'filter=mine';
 function Shown() { return <output>{String(usePlanBoardShown())}</output>; }
 const screen = await render(<><Shown/><PlanBoardFrame title="Plan board" frame="/c/acme/plan" addon="/c/acme/plan/addon" page={`/b/${boardA}`}/></>);
 const inside = () => { const { pathname, search } = document.querySelector('iframe')!.contentWindow!.location; return `${pathname}${search}`; };
 await expect.poll(inside).toBe(`/c/acme/plan/addon/b/${boardB}?filter=mine`);
 // The same board under a filter set since is under it still.
 at.path = `/c/acme/plan/b/${boardA}`; await screen.rerender(<><Shown/><PlanBoardFrame key="back" title="Plan board" frame="/c/acme/plan" addon="/c/acme/plan/addon" page={`/b/${boardA}`}/></>); await expect.poll(inside).toBe(`/c/acme/plan/addon/b/${boardA}?filter=mine`);
 expect(openOnBoard(`/c/acme/plan/b/${boardB}`)).toBe(true); await expect.element(screen.getByRole('status')).toHaveTextContent(boardB);
 await screen.rerender(<Shown/>); await expect.element(screen.getByRole('status')).toHaveTextContent('undefined');
});

// #5284: a link out of the board is the router's to open, so the app around the board, Lead's chat with it, stays as it is.
test('a link out of the board opens through the router, the Plan tab at the board viewed last, and one pressed with Ctrl is the browser\'s', async () => {
 const opened = vi.fn(); const back = lendBeside(opened);
 await render(<PlanBoardFrame title="Plan board" frame="/c/acme/plan" addon="/c/acme/plan/addon" page={`/b/${boardA}`}/>);
 const inside = document.querySelector('iframe')!;
 await expect.poll(() => inside.contentWindow!.location.pathname === `/c/acme/plan/addon/b/${boardA}` && inside.contentDocument!.readyState).toBe('complete');
 const left: string[] = [];
 // What reaches the page inside is the browser's to do; here it goes nowhere.
 inside.contentDocument!.addEventListener('click', event => { left.push((event.target as HTMLAnchorElement).pathname); event.preventDefault(); });
 const press = (href: string, held: MouseEventInit = {}) => {
  const link = inside.contentDocument!.createElement('a'); link.href = href; link.target = '_top'; inside.contentDocument!.body.append(link);
  link.dispatchEvent(new (inside.contentWindow as Window & typeof globalThis).MouseEvent('click', { bubbles: true, cancelable: true, ...held }));
 };
 const kanban = '/c/acme/work/kanban';
 // Its load is told a moment after the page inside is complete: until then the browser follows its links.
 await expect.poll(() => { if (!opened.mock.calls.length) press(kanban); return opened.mock.lastCall; }).toEqual([`${location.origin}${kanban}`]);
 left.length = 0; opened.mockClear();
 press(kanban, { ctrlKey: true }); press(kanban, { metaKey: true }); press(kanban, { shiftKey: true });
 expect(left).toEqual([kanban, kanban, kanban]);
 expect(opened).not.toHaveBeenCalled();
 says(boardB);
 press('/c/acme/work');
 // The board on screen goes there itself.
 await expect.poll(() => inside.contentWindow!.location.pathname).toBe(`/c/acme/plan/addon/b/${boardB}`);
 expect(opened).not.toHaveBeenCalled();
 back();
});
