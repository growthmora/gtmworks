import { expect, test, vi } from 'vitest';
import type { ComponentProps, MouseEvent } from 'react';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { Frame, PageFrame } from '@/app/frame';
import { ShellPlace } from '@/app/shell-place';
import { SidebarEntry } from '@/app/sidebar-entry';
import { routinesPath, shellNav } from '@/lib/navigation';
import { LanguageProvider } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import en from '@/lib/messages/en.json';
import ar from '@/lib/messages/ar.json';
import '@/app/tokens.css';
import '@/app/shell.css';

// #1826: Recurring tasks is a main entry of the sidebar, after Marketing board, for every Role that may open Settings ›
// Recurring tasks; it draws the same sidebar app/shell.tsx does, and it is marked current while that Settings page is open.
const route = vi.hoisted(() => ({ pathname: '/c/rs-learning/home', search: '' }));
vi.mock('next/navigation', () => ({
 usePathname: () => route.pathname,
 useSearchParams: () => new URLSearchParams(route.search),
 useSelectedLayoutSegments: () => ['home'],
}));
vi.mock('@/lib/link', () => ({ default: ({ onClick, ...props }: ComponentProps<'a'>) => <a {...props} onClick={(event: MouseEvent<HTMLAnchorElement>) => { onClick?.(event); event.preventDefault(); }}/> }));

const t = (key: string) => (en as Record<string, string>)[key] ?? key;
const sidebar = (role: string) => <LanguageProvider language="en"><ShellPlace lead="lead" chatAgents={{}}>
 <Frame sidebar={<nav className="nav" aria-label={t('navigation')}><div className="sb-nav">{shellNav(role).map(([path, label, icon]) => <div key={path} className="sb-row">
  <SidebarEntry className="sb-item" href={`/c/rs-learning/${path}`} entry={path}><ShellIcon name={icon}/><span className="od-fill">{t(label)}</span></SidebarEntry>
 </div>)}</div></nav>}>
  <PageFrame title="Home"><main className="page">Home</main></PageFrame>
 </Frame>
</ShellPlace></LanguageProvider>;
const names = () => [...document.querySelectorAll('.sb-nav .sb-item')].map(link => link.textContent);

test('Recurring tasks sits after Marketing board in the sidebar, at 1440 and in the 390 drawer', async () => {
 route.pathname = '/c/rs-learning/home'; route.search = '';
 await page.viewport(1440, 900);
 const wide = await render(sidebar('contributor'));
 expect(names()).toEqual(['Chats', 'Marketing board', 'Recurring tasks', 'Numbers', 'Activity log']);
 await expect.element(wide.getByRole('link', { name: 'Recurring tasks' })).toBeVisible();
 await expect.element(wide.getByRole('link', { name: 'Recurring tasks' })).toHaveAttribute('href', `/c/rs-learning/${routinesPath}`);
 await wide.unmount();
 await page.viewport(390, 900);
 const narrow = await render(sidebar('contributor'));
 expect(names()).toEqual(['Chats', 'Marketing board', 'Recurring tasks', 'Numbers', 'Activity log']);
 await narrow.getByRole('button', { name: 'Open menu' }).click();
 await expect.element(narrow.getByRole('link', { name: 'Recurring tasks' })).toBeVisible();
});

test('only a Role that may open Settings › Recurring tasks is shown the entry, and its words are in both languages', async () => {
 await page.viewport(1440, 900);
 for (const role of ['owner', 'manager', 'contributor']) {
  route.pathname = '/c/rs-learning/home';
  const screen = await render(sidebar(role));
  await expect.element(screen.getByRole('link', { name: 'Recurring tasks' })).toBeVisible();
  await screen.unmount();
 }
 const viewer = await render(sidebar('viewer'));
 await expect.element(viewer.getByRole('link', { name: 'Recurring tasks' })).not.toBeInTheDocument();
 const label = shellNav('owner').find(([path]) => path === routinesPath)![1];
 expect((en as Record<string, string>)[label]).toBe('Recurring tasks');
 expect((ar as Record<string, string>)[label]).toBe('المهام المتكررة');
});

test('the entry remembers the page it was opened from, so closing Settings returns there', async () => {
 await page.viewport(1440, 900);
 route.pathname = '/c/rs-learning/home'; route.search = '';
 sessionStorage.removeItem('gw-settings-from');
 const screen = await render(sidebar('owner'));
 await screen.getByRole('link', { name: 'Recurring tasks' }).click();
 expect(JSON.parse(sessionStorage.getItem('gw-settings-from')!)).toEqual({ from: `${location.pathname}${location.search}`, focus: null });
});

test('the entry is marked current while Settings › Recurring tasks is open', async () => {
 await page.viewport(1440, 900);
 route.pathname = '/c/rs-learning/settings'; route.search = 'section=routines';
 const screen = await render(sidebar('owner'));
 const current = () => [...document.querySelectorAll('.sb-nav [aria-current="page"]')].map(link => link.textContent);
 expect(current()).toEqual(['Recurring tasks']);
 route.search = 'section=apps';
 await screen.rerender(sidebar('owner'));
 expect(current()).toEqual([]);
 route.pathname = '/c/rs-learning/home'; route.search = '';
 await screen.rerender(sidebar('owner'));
 expect(current()).toEqual([]);
});
