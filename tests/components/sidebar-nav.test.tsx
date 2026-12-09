import { expect, test, vi } from 'vitest';
import type { ComponentProps, MouseEvent } from 'react';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { Frame, PageFrame } from '@/app/frame';
import { ShellPlace } from '@/app/shell-place';
import { SidebarEntry } from '@/app/sidebar-entry';
import { knowledgePath, routinesPath, shellNav } from '@/lib/navigation';
import { LanguageProvider } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import en from '@/lib/messages/en.json';
import ar from '@/lib/messages/ar.json';
import '@/app/tokens.css';
import '@/app/shell.css';

// #1826, #2062: Recurring tasks and Company knowledge are main entries of the sidebar, after Marketing board and after
// Activity log, for every Role that may open their Settings pages; it draws the same sidebar app/shell.tsx does, and each
// entry is marked current while its Settings page is open.
const route = vi.hoisted(() => ({ pathname: '/c/rs-learning/home', search: '' }));
vi.mock('next/navigation', () => ({
 usePathname: () => route.pathname,
 useSearchParams: () => new URLSearchParams(route.search),
 useSelectedLayoutSegments: () => ['home'],
}));
vi.mock('@/lib/link', () => ({ default: ({ onClick, ...props }: ComponentProps<'a'>) => <a {...props} onClick={(event: MouseEvent<HTMLAnchorElement>) => { onClick?.(event); event.preventDefault(); }}/> }));

const t = (key: string, language: 'en' | 'ar' = 'en') => ((language === 'ar' ? ar : en) as Record<string, string>)[key] ?? key;
const sidebar = (role: string, language: 'en' | 'ar' = 'en') => <LanguageProvider language={language}><ShellPlace lead="lead" chatAgents={{}}>
 <Frame sidebar={<nav className="nav" aria-label={t('navigation', language)}><div className="sb-nav">{shellNav(role).map(([path, label, icon]) => <div key={path} className="sb-row">
  <SidebarEntry className="sb-item" href={`/c/rs-learning/${path}`} entry={path}><ShellIcon name={icon}/><span className="od-fill">{t(label, language)}</span></SidebarEntry>
 </div>)}</div></nav>}>
  <PageFrame title="Home"><main className="page">Home</main></PageFrame>
 </Frame>
</ShellPlace></LanguageProvider>;
const names = () => [...document.querySelectorAll('.sb-nav .sb-item')].map(link => link.textContent);
const entries = ['Chats', 'Marketing board', 'Recurring tasks', 'Numbers', 'Activity log', 'Company knowledge'];

test('Recurring tasks and Company knowledge sit in the sidebar, at 1440 and in the 390 drawer', async () => {
 route.pathname = '/c/rs-learning/home'; route.search = '';
 await page.viewport(1440, 900);
 const wide = await render(sidebar('contributor'));
 expect(names()).toEqual(entries);
 for (const [name, path] of [['Recurring tasks', routinesPath], ['Company knowledge', knowledgePath]]) {
  await expect.element(wide.getByRole('link', { name })).toBeVisible();
  await expect.element(wide.getByRole('link', { name })).toHaveAttribute('href', `/c/rs-learning/${path}`);
 }
 await wide.unmount();
 await page.viewport(390, 900);
 const narrow = await render(sidebar('contributor'));
 expect(names()).toEqual(entries);
 await narrow.getByRole('button', { name: 'Open menu' }).click();
 await expect.element(narrow.getByRole('link', { name: 'Recurring tasks' })).toBeVisible();
 await expect.element(narrow.getByRole('link', { name: 'Company knowledge' })).toBeVisible();
});

test('only a Role that may open the Settings pages is shown the entries, and their words are in both languages', async () => {
 await page.viewport(1440, 900);
 for (const role of ['owner', 'manager', 'contributor']) {
  route.pathname = '/c/rs-learning/home';
  const screen = await render(sidebar(role));
  await expect.element(screen.getByRole('link', { name: 'Recurring tasks' })).toBeVisible();
  await expect.element(screen.getByRole('link', { name: 'Company knowledge' })).toBeVisible();
  await screen.unmount();
 }
 const viewer = await render(sidebar('viewer'));
 await expect.element(viewer.getByRole('link', { name: 'Recurring tasks' })).not.toBeInTheDocument();
 await expect.element(viewer.getByRole('link', { name: 'Company knowledge' })).not.toBeInTheDocument();
 await viewer.unmount();
 for (const [path, english, arabic] of [[routinesPath, 'Recurring tasks', 'المهام المتكررة'], [knowledgePath, 'Company knowledge', 'معرفة الشركة']] as const) {
  const label = shellNav('owner').find(([entry]) => entry === path)![1];
  expect((en as Record<string, string>)[label]).toBe(english);
  expect((ar as Record<string, string>)[label]).toBe(arabic);
 }
 // Company knowledge draws the book icon Settings already uses for it.
 expect(shellNav('owner').find(([entry]) => entry === knowledgePath)![2]).toBe('book');
 // Arabic: the entry is drawn with its catalogue words, as its neighbours are.
 const arabic = await render(sidebar('owner', 'ar'));
 await expect.element(arabic.getByRole('link', { name: 'معرفة الشركة' })).toBeVisible();
 await expect.element(arabic.getByRole('link', { name: 'المهام المتكررة' })).toBeVisible();
});

test('the entries remember the page they were opened from, so closing Settings returns there', async () => {
 await page.viewport(1440, 900);
 route.pathname = '/c/rs-learning/home'; route.search = '';
 for (const name of ['Recurring tasks', 'Company knowledge']) {
  sessionStorage.removeItem('gw-settings-from');
  const screen = await render(sidebar('owner'));
  await screen.getByRole('link', { name }).click();
  expect(JSON.parse(sessionStorage.getItem('gw-settings-from')!)).toEqual({ from: `${location.pathname}${location.search}`, focus: null });
  await screen.unmount();
 }
 // A modified press opens the overlay elsewhere, so it records no opener in this tab.
 sessionStorage.removeItem('gw-settings-from');
 const modified = await render(sidebar('owner'));
 modified.getByRole('link', { name: 'Company knowledge' }).element().dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
 expect(sessionStorage.getItem('gw-settings-from')).toBeNull();
});

test('each entry is marked current while its Settings page is open, and on no other section', async () => {
 await page.viewport(1440, 900);
 const current = () => [...document.querySelectorAll('.sb-nav [aria-current="page"]')].map(link => link.textContent);
 route.pathname = '/c/rs-learning/settings'; route.search = 'section=routines';
 const screen = await render(sidebar('owner'));
 expect(current()).toEqual(['Recurring tasks']);
 route.search = 'section=knowledge';
 await screen.rerender(sidebar('owner'));
 expect(current()).toEqual(['Company knowledge']);
 route.search = 'section=apps';
 await screen.rerender(sidebar('owner'));
 expect(current()).toEqual([]);
 route.pathname = '/c/rs-learning/home'; route.search = '';
 await screen.rerender(sidebar('owner'));
 expect(current()).toEqual([]);
});
