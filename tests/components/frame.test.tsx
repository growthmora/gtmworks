import { expect, onTestFinished, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { Frame, PageFrame, usePageHolds, useShellFrame } from '@/app/frame';
import { continuePage } from '@/lib/page-fade';
import { setPageBeingOpened } from '@/lib/page-opening';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/paperclip/ui/dropdown-menu';
import '@/app/tokens.css';
import '@/app/shell.css';
import { ToastHost, toast } from '@/app/toast';
import { motionEnded } from '../settled';
import '@/app/c/[slug]/plan/[[...path]]/plan-frame.css';

const route = vi.hoisted(() => ({ pathname: '/c/pq-learning/home' }));
vi.mock('next/navigation', () => ({ usePathname: () => route.pathname }));

// Links stay on the test page: a new page is the pathname changing, as the app's router changes it. The frame stays, as
// the Company's layout keeps it (#789); each route draws a page frame of its own (`segment`, its key).
const stay = (event: { preventDefault: () => void }) => event.preventDefault();
const frame = (segment = '') => <><Frame sidebar={<nav aria-label="Navigation">
 <a href="#chats" onClick={stay}>Chats</a><a href="#board" onClick={stay}>Kanban board</a><button type="button">More</button>
</nav>}><PageFrame key={segment} title="Home"><main className="page"><a href="#card" onClick={stay}>A card on the page</a></main></PageFrame></Frame></>;
const show = async (width: number) => { route.pathname = '/c/pq-learning/home'; await page.viewport(width, 900); return render(frame()); };

const sidebar = () => document.querySelector<HTMLElement>('.sidebar')!;
const scrim = () => document.querySelector<HTMLElement>('.scrim')!;
const content = () => document.querySelector<HTMLElement>('.app-content')!;
const inside = () => !!document.activeElement?.closest('.sidebar');
const targets = 3;
async function tabs(key: string) {
 const stayed: boolean[] = [];
 for (let step = 0; step < targets + 2; step++) { await userEvent.keyboard(key); stayed.push(inside()); }
 return stayed;
}

test('in the open drawer, Escape closes a menu of the drawer alone, and the next Escape closes the drawer', async () => {
 route.pathname = '/c/pq-learning/home'; await page.viewport(390, 844);
 const screen = await render(<Frame sidebar={<DropdownMenu><DropdownMenuTrigger asChild><button type="button">Choose company</button></DropdownMenuTrigger>
  <DropdownMenuContent><DropdownMenuItem>Alder</DropdownMenuItem></DropdownMenuContent></DropdownMenu>}><PageFrame title="Home"><main className="page">Home</main></PageFrame></Frame>);
 await screen.getByRole('button', { name: 'Open menu' }).click();
 const choose = screen.getByRole('button', { name: 'Choose company' });
 await choose.click();
 await expect.element(screen.getByRole('menuitem', { name: 'Alder' })).toBeVisible();
 await userEvent.keyboard('{Escape}');
 await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();
 await expect.element(sidebar()).toBeVisible();
 await expect.element(choose).toHaveFocus();
 await userEvent.keyboard('{Escape}');
 await expect.element(sidebar()).not.toBeVisible();
});

test('on a narrow screen the sidebar waits behind the menu button, slides in over a scrim and holds the keyboard until it closes', async () => {
 const screen = await show(390);
 const menu = screen.getByRole('button', { name: 'Open menu' });
 await expect.element(sidebar()).not.toBeVisible();
 await expect.element(scrim()).not.toBeVisible();
 await menu.click();
 await expect.element(menu).toHaveAttribute('aria-expanded', 'true');
 await expect.element(screen.getByRole('dialog', { name: 'Main menu' })).toBeVisible();
 await expect.element(scrim()).toBeVisible();
 expect(inside()).toBe(true);
 expect(content().inert).toBe(true);
 expect(await tabs('{Tab}')).toEqual(Array(targets + 2).fill(true));
 expect(await tabs('{Shift>}{Tab}{/Shift}')).toEqual(Array(targets + 2).fill(true));
 await userEvent.keyboard('{Escape}');
 await expect.element(sidebar()).not.toBeVisible();
 await expect.element(menu).toHaveFocus();
 expect(content().inert).toBe(false);
 await menu.click();
 await page.elementLocator(scrim()).click({ position: { x: 380, y: 450 } });
 await expect.element(sidebar()).not.toBeVisible();
 await expect.element(menu).toHaveFocus();
 await menu.click();
 await screen.getByRole('link', { name: 'Kanban board' }).click();
 route.pathname = '/c/pq-learning/work/kanban';
 await screen.rerender(frame());
 await expect.element(sidebar()).not.toBeVisible();
 expect(document.documentElement.scrollWidth).toBe(390);
});

test('the sidebar holds the keyboard only while it covers the page', async () => {
 const screen = await show(390);
 const menu = screen.getByRole('button', { name: 'Open menu' });
 const tabLeaves = async () => {
  await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
  await expect.element(scrim()).not.toBeVisible();
  expect(content().inert).toBe(false);
  sidebar().querySelector('a')!.focus();
  return (await tabs('{Tab}')).includes(false);
 };
 await menu.click();
 await expect.element(screen.getByRole('dialog', { name: 'Main menu' })).toBeVisible();
 await page.viewport(1440, 900);
 expect(await tabLeaves(), 'widened: Tab leaves the sidebar').toBe(true);
 await page.viewport(390, 900);
 await expect.element(screen.getByRole('dialog', { name: 'Main menu' })).toBeVisible();
 sidebar().querySelector('a')!.focus();
 expect(await tabs('{Tab}'), 'narrowed again: Tab stays in the drawer').toEqual(Array(targets + 2).fill(true));
 await userEvent.keyboard('{Escape}');
 await expect.element(sidebar()).not.toBeVisible();
 await page.viewport(1440, 900);
 await menu.click();
 await expect.element(menu).toHaveAttribute('aria-expanded', 'true');
 expect(await tabLeaves(), 'wide: Tab leaves the sidebar').toBe(true);
 await userEvent.keyboard('{Escape}');
 await expect.element(menu).toHaveAttribute('aria-expanded', 'false');
});

// Each animation that starts in the page, as the test names it.
const watchStarts = (name: (event: AnimationEvent) => string) => {
 const starts: string[] = [];
 const listen = (event: AnimationEvent) => { starts.push(name(event)); };
 document.addEventListener('animationstart', listen);
 onTestFinished(() => document.removeEventListener('animationstart', listen));
 return starts;
};

// Every page fades in once when it opens, as the reference's view does (#135, design-reference setView): a new pathname
// replays the fadeIn of the page drawn in the page region, whether its route keeps the frame or draws a new one (`segment`); a redraw of the same
// page (a poll, a save, the details panel) and a frame mounting again on the same page do not, and the sidebar and the
// menu button never fade. Each test starts on a page of its own, since the frame remembers the page it last showed.
const settle = () => motionEnded(document.documentElement, 'the page', { subtree: true });
test('a new page fades in once; a redraw, a frame drawn again on the same page and the sidebar do not', async () => {
 const screen = await show(1440);
 const starts = watchStarts(event => `${(event.target as Element).className.split(' ')[0]} ${event.animationName}`);
 await settle();
 starts.length = 0;
 for (const [path, segment] of [['/c/pq-learning/work/kanban', 'board'], ['/c/pq-learning/work/list', 'board'], ['/c/pq-learning/numbers', 'numbers'], ['/c/pq-learning/log', 'log'], ['/c/pq-learning/conversations/7', 'conversation']]) {
  route.pathname = path;
  await screen.rerender(frame(segment));
  await expect.poll(() => starts.length, { message: path }).toBe(1);
  expect(starts.pop()).toBe('page gw-fade-in');
  const style = getComputedStyle(content().querySelector('.page')!);
  expect([style.animationDuration, style.animationTimingFunction]).toEqual(['0.18s', 'cubic-bezier(0.16, 1, 0.3, 1)']);
  await settle();
  for (let redraw = 0; redraw < 3; redraw++) await screen.rerender(frame(segment));
  await screen.rerender(frame(`${segment} again`));
  await new Promise(resolve => setTimeout(resolve, 250));
  expect(starts, `${path}: a redraw or a frame drawn again does not fade`).toEqual([]);
 }
 for (const part of [sidebar(), document.querySelector('.mobile-menu')!]) expect(getComputedStyle(part).animationName).toBe('none');
 expect(getComputedStyle(sidebar()).opacity).toBe('1');
});

// #771: a press whose page has not landed after 100ms draws that page's loading frame in the page's own top bar and
// content area, beside the same sidebar: one top bar, its title the pressed page's, the content busy; the page left
// stays mounted out of sight. The page that lands takes the frame's place and fades in once; the loading frame itself
// does not fade. A press on the page shown draws none; Settings are a page of the frame (#3812) and draw theirs.
test('a press whose page is on its way draws its loading frame in the page\'s place until the page lands', async () => {
 const screen = await show(1440);
 const starts = watchStarts(event => event.animationName);
 const pageShown = () => getComputedStyle(document.querySelector('main.page')!).display !== 'none';
 setPageBeingOpened('/c/pq-learning/log');
 await new Promise(resolve => setTimeout(resolve, 50));
 expect(document.querySelector('.app-content[aria-busy]'), 'not before 100ms').toBeNull();
 const loading = screen.getByRole('status');
 await expect.element(loading).toHaveTextContent('Opening page');
 expect(document.querySelector('.app-content[aria-busy="true"]')).not.toBeNull();
 expect(document.querySelectorAll('.topbar').length, 'one top bar').toBe(1);
 expect(document.querySelector('.topbar h1')!.textContent).toBe('Activity log');
 await settle();
 starts.length = 0;
 expect(pageShown()).toBe(false);
 expect(document.querySelector('a[href="#card"]'), 'the page left stays mounted').not.toBeNull();
 await expect.element(screen.getByRole('navigation', { name: 'Navigation' })).toBeVisible();
 route.pathname = '/c/pq-learning/log';
 await screen.rerender(frame('log'));
 expect(document.querySelector('.app-content[aria-busy]'), 'the page landed').toBeNull();
 expect(pageShown()).toBe(true);
 await expect.poll(() => starts, { message: 'the page that landed fades in once' }).toEqual(['gw-fade-in']);
 setPageBeingOpened(null);
 setPageBeingOpened('/c/pq-learning/log');
 await new Promise(resolve => setTimeout(resolve, 200));
 expect(document.querySelector('.app-content[aria-busy]'), 'the page shown').toBeNull();
 setPageBeingOpened(null);
 setPageBeingOpened('/c/pq-learning/settings');
 await expect.element(screen.getByRole('status')).toHaveTextContent('Opening page');
 setPageBeingOpened(null);
 await expect.poll(() => document.querySelector('.app-content[aria-busy]'), { message: 'Settings landed' }).toBeNull();
});

// #4909: a page on its way shows something to see where its content will be, never an empty area: a chat's placeholder for a
// chat, plain lines for any other page. It is drawn as the frame is, 100ms after the press.
test('the loading frame of a chat draws the chat placeholder, and that of another page its own lines', async () => {
 await show(1440);
 onTestFinished(() => setPageBeingOpened(null));
 const loading = () => document.querySelector<HTMLElement>('.app-content[aria-busy="true"] > .page-loading');
 for (const address of ['chat/nour', 'team/lead', 'conversations/7', 'chat']) {
  setPageBeingOpened(`/c/pq-learning/${address}`);
  await expect.poll(() => loading()?.querySelectorAll('.transcript .sk-msg').length, { message: address }).toBe(3);
  await expect.element(page.elementLocator(loading()!.querySelector<HTMLElement>('.sk')!)).toBeVisible();
  expect(loading()!.querySelector('.transcript')!.getBoundingClientRect().height, address).toBeGreaterThan(200);
  expect(document.querySelectorAll('.topbar').length, 'one top bar').toBe(1);
  setPageBeingOpened(null);
  await expect.poll(loading).toBeNull();
 }
 for (const address of ['log', 'numbers', 'settings']) {
  setPageBeingOpened(`/c/pq-learning/${address}`);
  await expect.poll(() => loading()?.querySelectorAll('.sk').length ?? 0, { message: address }).toBeGreaterThan(3);
  expect(loading()!.querySelector('.transcript'), address).toBeNull();
  await expect.element(page.elementLocator(loading()!.querySelector<HTMLElement>('.sk')!)).toBeVisible();
  await expect.element(page.getByRole('status')).toHaveTextContent('Opening page');
  setPageBeingOpened(null);
  await expect.poll(loading).toBeNull();
 }
});

// A new chat whose first message starts its Conversation goes on as the same page (lib/page-fade), as the reference's
// send() draws the thread without setView; the next page fades again.
test('a new chat going on as its Conversation does not fade again, in its frame or a new one; the next page does', async () => {
 const screen = await show(1440);
 const starts = watchStarts(event => event.animationName);
 route.pathname = '/c/pq-learning/chat/lead';
 await screen.rerender(frame('chat'));
 await expect.poll(() => starts).toEqual(['gw-fade-in']);
 await settle();
 starts.length = 0;
 continuePage('/c/pq-learning/conversations/8');
 route.pathname = '/c/pq-learning/conversations/8';
 await screen.rerender(frame('chat'));
 await new Promise(resolve => setTimeout(resolve, 250));
 expect(starts, 'in the same frame').toEqual([]);
 route.pathname = '/c/pq-learning/chat/nour';
 await screen.rerender(frame('chat'));
 await expect.poll(() => starts).toEqual(['gw-fade-in']);
 await settle();
 continuePage('/c/pq-learning/conversations/9');
 route.pathname = '/c/pq-learning/conversations/9';
 await screen.rerender(frame('conversation'));
 await new Promise(resolve => setTimeout(resolve, 250));
 expect(starts, 'in a frame of its own').toEqual(['gw-fade-in']);
 expect(content().classList.contains('view-enter')).toBe(false);
 route.pathname = '/c/pq-learning/conversations/10';
 await screen.rerender(frame('conversation'));
 await expect.poll(() => starts).toEqual(['gw-fade-in', 'gw-fade-in']);
});

// On a chat page the chat fades and the details panel beside it does not, as the reference's #details sits outside the
// view that fades (#135); the panel's scrim, over the chat on a narrow screen, does not fade either.
const chatPage = (segment: string) => <><Frame chat sidebar={<nav aria-label="Navigation"><a href="#chats" onClick={stay}>Chats</a></nav>}><PageFrame key={segment} title="Chats">
 <main className="convo-page"><div className="convo"><div className="chat">A chat</div><div className="dp-scrim"/><aside id="details" className="details">Lead</aside></div></main>
</PageFrame></Frame></>;
test('on a chat page the chat fades in and the details panel and its scrim do not', async () => {
 route.pathname = '/c/pq-learning/chat/lead'; await page.viewport(1440, 900);
 const screen = await render(chatPage('chat'));
 const starts = watchStarts(event => `${(event.target as Element).className} ${event.animationName}`);
 await settle();
 starts.length = 0;
 for (const path of ['/c/pq-learning/chat/nour', '/c/pq-learning/chat/mona']) {
  route.pathname = path;
  await screen.rerender(chatPage('chat'));
  await expect.poll(() => starts, { message: path }).toEqual(['chat gw-fade-in']);
  for (const part of [content(), document.querySelector('.details')!, document.querySelector('.dp-scrim')!]) expect(getComputedStyle(part).animationName).toBe('none');
  await settle();
  starts.length = 0;
 }
});

// #1456: a press on a link in the open drawer closes it, even when the page it opens keeps the pathname ("New agent" from
// Chats opens /chat?new=agent; "New chat" from /chat opens the same address), so the person sees where the press led. A
// press that opens the link elsewhere (a new tab or window) leaves the drawer as it is.
test('on a narrow screen a press on any link in the drawer closes it, even to the page shown', async () => {
 const screen = await show(390);
 const menu = screen.getByRole('button', { name: 'Open menu' });
 const chats = screen.getByRole('link', { name: 'Chats' });
 await menu.click();
 await expect.element(screen.getByRole('dialog', { name: 'Main menu' })).toBeVisible();
 await userEvent.keyboard('{Control>}');
 await chats.click();
 await userEvent.keyboard('{/Control}');
 await expect.element(menu, { message: 'a press for a new tab' }).toHaveAttribute('aria-expanded', 'true');
 await chats.click();
 await expect.element(sidebar()).not.toBeVisible();
 await expect.element(menu).toHaveAttribute('aria-expanded', 'false');
 await expect.element(menu).toHaveFocus();
 expect(content().inert).toBe(false);
 await menu.click();
 await expect.element(screen.getByRole('dialog', { name: 'Main menu' })).toBeVisible();
 await userEvent.keyboard('{Enter}');
 await expect.element(sidebar(), { message: 'Enter on a link' }).not.toBeVisible();
 await menu.click();
 await screen.getByRole('button', { name: 'More', exact: true }).click();
 await expect.element(screen.getByRole('dialog', { name: 'Main menu' }), { message: 'a button that is no link' }).toBeVisible();
});

// The phone shell's one overlay (#3984, ADR 0075): the drawer and Lead's dock are one state, so opening one closes the
// other, and either makes the page behind inert.
function DockClose() { const { setDock } = useShellFrame(); return <button type="button" onClick={() => setDock(false)}>Close dock</button>; }
const withDock = () => <Frame sidebar={<nav aria-label="Navigation"><a href="#chats" onClick={stay}>Chats</a></nav>}
 dock={<aside className="lead-dock" aria-label="Lead's dock"><DockClose/></aside>}><PageFrame title="Home"><main className="page">The page</main></PageFrame></Frame>;
test('on a phone the drawer and the dock are one overlay: opening one closes the other, and the page behind is inert while one is open', async () => {
 route.pathname = '/c/pq-learning/home'; await page.viewport(390, 844);
 const screen = await render(withDock());
 const menu = screen.getByRole('button', { name: 'Open menu' });
 const dock = () => document.querySelector('.lead-dock');
 const layout = () => document.querySelector<HTMLElement>('.app-layout')!;
 await menu.click();
 await expect.element(screen.getByRole('dialog', { name: 'Main menu' })).toBeVisible();
 await userEvent.keyboard('{Control>}j{/Control}');
 await expect.poll(dock).not.toBeNull();
 await expect.element(sidebar()).not.toBeVisible();
 expect(layout().dataset.overlay).toBe('dock');
 expect(content().inert).toBe(true);
 expect(document.querySelector<HTMLElement>('.m-top')!.inert).toBe(true);
 expect(sidebar().getAttribute('aria-modal')).toBeNull();
 // A press that opens the drawer while the dock is open (its button under the dock) closes the dock.
 menu.element().dispatchEvent(new MouseEvent('click', { bubbles: true }));
 await expect.element(screen.getByRole('dialog', { name: 'Main menu' })).toBeVisible();
 expect(dock()).toBeNull();
 expect(layout().dataset.overlay).toBe('drawer');
 // Escape closes it, and the page behind is live again; the dock's own control closes the dock (Back: phone-overlay.spec.ts).
 await userEvent.keyboard('{Escape}');
 await expect.element(sidebar()).not.toBeVisible();
 expect(layout().dataset.overlay).toBeUndefined();
 expect(content().inert).toBe(false);
 // The closed overlay takes its history entry back asynchronously; wait until it has before opening the dock.
 await expect.poll(()=>!!(history.state as {gwOverlay?:boolean}|null)?.gwOverlay).toBe(false);
 await userEvent.keyboard('{Control>}j{/Control}');
 await expect.poll(dock).not.toBeNull();
 await screen.getByRole('button', { name: 'Close dock' }).click();
 await expect.poll(dock).toBeNull();
 expect(content().inert).toBe(false);
 await expect.poll(()=>!!(history.state as {gwOverlay?:boolean}|null)?.gwOverlay).toBe(false);
});

// Screen notes are in the same one state, but hide nothing (#4399): the page is what the person points at, so it stays
// live, and only an overlay that hides it makes it inert.
test('on a phone Screen notes close the drawer or the dock and leave the page, its top bar and its tab bar live', async () => {
 route.pathname = '/c/pq-learning/home'; await page.viewport(390, 844);
 const screen = await render(<Frame sidebar={<nav aria-label="Navigation"/>} tabbar={<nav className="shell-tabbar" aria-label="Places"/>}
  dock={<aside className="lead-dock" aria-label="Lead's dock"><DockClose/></aside>}><PageFrame title="Home"><main className="page">The page</main></PageFrame></Frame>);
 const layout = () => document.querySelector<HTMLElement>('.app-layout')!;
 const inert = () => ['.app-content', '.m-title', '.page-title', '.shell-tabbar'].filter(part => document.querySelector(part)!.closest('[inert]'));
 const notes = (open: boolean) => window.dispatchEvent(new CustomEvent('gw:screen-notes-overlay', { detail: { open } }));
 await screen.getByRole('button', { name: 'Open menu' }).click();
 await expect.element(screen.getByRole('dialog', { name: 'Main menu' })).toBeVisible();
 expect(inert()).toEqual(['.app-content', '.m-title', '.page-title', '.shell-tabbar']);
 notes(true);
 await expect.element(sidebar()).not.toBeVisible();
 expect(inert()).toEqual([]);
 expect(layout().dataset.overlay).toBeUndefined();
 await userEvent.keyboard('{Control>}j{/Control}');
 await expect.poll(() => document.querySelector('.lead-dock')).not.toBeNull();
 expect(inert()).toEqual(['.app-content', '.m-title', '.page-title', '.shell-tabbar']);
 expect(layout().dataset.overlay).toBe('dock');
 notes(true);
 await expect.poll(() => document.querySelector('.lead-dock')).toBeNull();
 expect(inert()).toEqual([]);
 notes(false);
 await expect.poll(()=>!!(history.state as {gwOverlay?:boolean}|null)?.gwOverlay).toBe(false);
});

// A page that has its own controls in its bar has a title there too, and a phone's top bar over it says the same name.
// The eye reads it once at each size; a screen reader has the page's heading at both.
for (const [width, bar] of [[390, 'm-title'], [1440, 'page-title']] as const) test(`at ${width} px a page with its own controls shows its name once`, async () => {
 route.pathname = '/c/pq-learning/skills'; await page.viewport(width, 900);
 const screen = await render(<Frame rail={<nav aria-label="Places"/>} sidebar={<nav aria-label="Navigation"/>}><PageFrame title="Skills" actions={<button type="button">Add a skill</button>}><main className="page"/></PageFrame></Frame>);
 const seen = [...document.querySelectorAll<HTMLElement>('.m-title, .page-title')].filter(each => { const box = each.closest('.heading')?.getBoundingClientRect() ?? each.getBoundingClientRect(); return box.width > 1 && box.height > 1; });
 expect(seen.map(each => [each.className.split(' ')[0], each.textContent])).toEqual([[bar, 'Skills']]);
 expect(screen.getByRole('heading', { level: 1, name: 'Skills' }).elements()).toHaveLength(1);
 await expect.element(screen.getByRole('button', { name: 'Add a skill' })).toBeVisible();
});

// #4324 (code review of #4435): the drawer is a modal dialog, so a message shown over it is read and reached inside it.
test('on a phone a message’s action is inside the open drawer, where Tab reaches it, and the message goes back to the page as the drawer closes', async () => {
 const undone = vi.fn();
 route.pathname = '/c/pq-learning/home'; await page.viewport(390, 900);
 const screen = await render(<>{frame()}<ToastHost/></>);
 const region = () => document.querySelector('.toast-host')!;
 expect(region().closest('[aria-modal]')).toBeNull();
 await screen.getByRole('button', { name: 'Open menu' }).click();
 await expect.element(screen.getByRole('dialog', { name: 'Main menu' })).toBeVisible();
 await motionEnded(sidebar(), 'the drawer');
 toast('Archived', { action: { label: 'Undo', run: undone } });
 const undo = screen.getByRole('button', { name: 'Undo' });
 await expect.element(undo).toBeVisible();
 expect(undo.element().closest('[aria-modal="true"]')).toBe(sidebar());
 // Still at the middle of the screen, not of the drawer.
 const box = document.querySelector('.toast')!.getBoundingClientRect();
 expect(Math.abs(box.left + box.width / 2 - 195)).toBeLessThan(1);
 const reached: (string | null | undefined)[] = [];
 for (let step = 0; step < targets + 1; step++) { await userEvent.keyboard('{Tab}'); reached.push(document.activeElement?.textContent); }
 expect(reached).toEqual(['Kanban board', 'More', 'Undo', 'Chats']);
 await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
 await expect.element(undo).toHaveFocus();
 await userEvent.keyboard('{Enter}');
 expect(undone).toHaveBeenCalledOnce();
 await userEvent.keyboard('{Escape}');
 await expect.element(sidebar()).not.toBeVisible();
 expect(region().closest('[aria-modal]')).toBeNull();
 await expect.element(undo).toBeVisible();
});

// #5407: what a page holds is said on its head rows, where the stylesheet reads it, and never looked for in the page.
function Says({ board, card }: { board?: boolean, card?: boolean }) { usePageHolds({ board, card }); return null; }
const holding = (holds: Parameters<typeof PageFrame>[0]['holds'], says?: { board?: boolean, card?: boolean }) =>
 <Frame rail={<nav aria-label="Places"/>} sidebar={null}><PageFrame title="Home" holds={holds} actions={<button type="button">Do</button>}><main className="page">{says && <Says {...says}/>}</main></PageFrame></Frame>;
const drawn = (selector: string) => getComputedStyle(document.querySelector(selector)!).display !== 'none';

test('the head row gives way to a chat with a head of its own until another page is opened over it', async () => {
 route.pathname = '/c/pq-learning/home';
 onTestFinished(() => setPageBeingOpened(null));
 await page.viewport(1280, 900);
 await render(holding({ chat: true }));
 expect(drawn('.frame-head')).toBe(false);
 setPageBeingOpened('/c/pq-learning/log');
 await expect.poll(() => drawn('.frame-head')).toBe(true);
});

test('what a part of the page says stands over what the server drew, for the Plan board\'s head and a card on a phone', async () => {
 route.pathname = '/c/pq-learning/home';
 await page.viewport(390, 900);
 const screen = await render(holding({ board: true, card: true }));
 expect([drawn('.m-top'), drawn('.frame-head')]).toEqual([false, false]);
 await screen.rerender(holding({ board: true, card: true }, { board: false, card: false }));
 expect([drawn('.m-top'), drawn('.frame-head')]).toEqual([true, true]);
 await screen.rerender(holding({}, { board: true, card: true }));
 expect([drawn('.m-top'), drawn('.frame-head')]).toEqual([false, false]);
 await screen.rerender(holding({}));
 expect([drawn('.m-top'), drawn('.frame-head')]).toEqual([true, true]);
});
