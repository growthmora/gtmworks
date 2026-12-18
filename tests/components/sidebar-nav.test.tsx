import { expect, test, vi } from 'vitest';
import type { ComponentProps, MouseEvent } from 'react';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { Frame, PageFrame } from '@/app/frame';
import { RailMore } from '@/app/shell-rail';
import { ShellPlace } from '@/app/shell-place';
import { knowledgePath, railMore, routinesPath } from '@/lib/navigation';
import { messages as appMessages } from '@/lib/i18n.mjs';
const en = appMessages;
import '@/app/tokens.css';
import '@/app/shell.css';

// #1826, #2062, #3701: Routines and Company knowledge are in the rail's More menu (on a phone the tab bar's), after
// Activity log, for every Role that may open their Settings pages; it draws the same menu app/shell.tsx does, and each
// entry is marked current while its Settings page is open.
const route = vi.hoisted(() => ({ pathname: '/c/rs-learning/home', search: '' }));
vi.mock('next/navigation', () => ({
 usePathname: () => route.pathname,
 useSearchParams: () => new URLSearchParams(route.search),
 useSelectedLayoutSegments: () => route.pathname.split('/').slice(3),
}));
vi.mock('@/lib/link', () => ({ default: ({ onClick, ...props }: ComponentProps<'a'>) => <a {...props} onClick={(event: MouseEvent<HTMLAnchorElement>) => { onClick?.(event); event.preventDefault(); }}/> }));

const t = (key: string) => ((en) as Record<string, string>)[key] ?? key;
const sidebar = (role: string) => <><ShellPlace lead="lead" chatAgents={{}}>
 <Frame sidebar={<nav aria-label="Chats"/>} rail={<nav className="shell-rail" aria-label={t('navigation')}><RailMore slug="rs-learning" role={role}/></nav>} tabbar={<nav className="shell-tabbar" aria-label={t('railTabs')}><RailMore slug="rs-learning" role={role} tab/></nav>}>
  <PageFrame title="Home"><main className="page">Home</main></PageFrame>
 </Frame>
</ShellPlace></>;
const more = async (screen: Awaited<ReturnType<typeof render>>) => {
 const button = screen.getByRole('button', { name: t('shellMoreButton') });
 if (button.element().getAttribute('aria-expanded') !== 'true') await button.click();
};
const names = () => [...document.querySelectorAll('[role="menu"] a[role="menuitem"]')].map(link => link.textContent);
const entries = ['Activity log', 'Routines', 'Company knowledge', 'Home', 'Skills', 'Library', 'Usage'];

test('Routines and Company knowledge sit in More, on the rail at 1440 and on the tab bar at 390, where Numbers comes first', async () => {
 route.pathname = '/c/rs-learning/home'; route.search = '';
 await page.viewport(1440, 900);
 const wide = await render(sidebar('contributor'));
 await more(wide);
 expect(names()).toEqual(entries);
 for (const [name, path] of [['Routines', routinesPath], ['Company knowledge', knowledgePath]]) {
  await expect.element(wide.getByRole('menuitem', { name })).toBeVisible();
  await expect.element(wide.getByRole('menuitem', { name })).toHaveAttribute('href', `/c/rs-learning/${path}`);
 }
 await wide.unmount();
 await page.viewport(390, 900);
 const narrow = await render(sidebar('contributor'));
 await more(narrow);
 // The phone's More starts with the rail's place its tab bar has no room for.
 expect(names()).toEqual(['Numbers', ...entries]);
 await expect.element(narrow.getByRole('menuitem', { name: 'Numbers' })).toHaveAttribute('href', '/c/rs-learning/numbers');
 await expect.element(narrow.getByRole('menuitem', { name: 'Routines' })).toBeVisible();
 await expect.element(narrow.getByRole('menuitem', { name: 'Company knowledge' })).toBeVisible();
});

test('only a Role that may open the Settings pages is shown the entries, and their words are', async () => {
 await page.viewport(1440, 900);
 for (const role of ['owner', 'manager', 'contributor']) {
  route.pathname = '/c/rs-learning/home';
  const screen = await render(sidebar(role));
  await more(screen);
  await expect.element(screen.getByRole('menuitem', { name: 'Routines' })).toBeVisible();
  await expect.element(screen.getByRole('menuitem', { name: 'Company knowledge' })).toBeVisible();
  await screen.unmount();
 }
 const viewer = await render(sidebar('viewer'));
 await more(viewer);
 await expect.element(viewer.getByRole('menuitem', { name: 'Activity log' })).toBeVisible();
 await expect.element(viewer.getByRole('menuitem', { name: 'Routines' })).not.toBeInTheDocument();
 await expect.element(viewer.getByRole('menuitem', { name: 'Company knowledge' })).not.toBeInTheDocument();
 await viewer.unmount();
 for (const [path, english] of [[routinesPath, 'Routines'], [knowledgePath, 'Company knowledge']] as const) {
  const label = railMore('owner').find(([entry]) => entry === path)![1];
  expect((en as Record<string, string>)[label]).toBe(english);
 }
 // Company knowledge draws the book icon Settings already uses for it.
 expect(railMore('owner').find(([entry]) => entry === knowledgePath)![2]).toBe('book');
});

test('the entries remember the page they were opened from, so closing Settings returns there', async () => {
 await page.viewport(1440, 900);
 route.pathname = '/c/rs-learning/home'; route.search = '';
 for (const name of ['Routines', 'Company knowledge']) {
  sessionStorage.removeItem('gw-settings-from');
  const screen = await render(sidebar('owner'));
  await more(screen);
  await screen.getByRole('menuitem', { name }).click();
  expect(JSON.parse(sessionStorage.getItem('gw-settings-from')!)).toEqual({ from: `${location.pathname}${location.search}`, focus: null });
  await screen.unmount();
 }
 // A modified press opens the overlay elsewhere, so it records no opener in this tab.
 sessionStorage.removeItem('gw-settings-from');
 const modified = await render(sidebar('owner'));
 await more(modified);
 modified.getByRole('menuitem', { name: 'Company knowledge' }).element().dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
 expect(sessionStorage.getItem('gw-settings-from')).toBeNull();
});

test('each entry is marked current while its Settings page is open, and on no other section', async () => {
 await page.viewport(1440, 900);
 const current = () => [...document.querySelectorAll('[role="menu"] [aria-current="page"]')].map(link => link.textContent);
 // A fresh menu for each address: the mocked router has no subscription that would redraw a menu already open.
 for (const [pathname, search, marked] of [['/c/rs-learning/settings', 'section=routines', ['Routines']], ['/c/rs-learning/settings', 'section=knowledge', ['Company knowledge']], ['/c/rs-learning/settings', 'section=apps', []], ['/c/rs-learning/agents', '', []]] as const) {
  route.pathname = pathname; route.search = search;
  const screen = await render(sidebar('owner'));
  await more(screen);
  expect(current()).toEqual(marked);
  await screen.unmount();
 }
});
