import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import SidebarChats, { type SidebarAgent } from '@/app/sidebar-chats';
import { AgentAboutsValue } from '@/app/agent-abouts';
import { LanguageProvider } from '@/lib/i18n-client';
import '@/app/tokens.css';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ usePathname: () => '/c/rs/home', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(async () => { Object.assign(document.documentElement, { lang: 'en', dir: 'ltr' }); await page.viewport(1440, 900); });

// #1553: the menu lists the same Agents twice, so each heading says which chat its entries open: the person's own
// ("Private chats", each tile to /chat/<agent>) and the one the team shares ("Team chats · shared", each row to
// /team/<agent>). The menu the Shell draws is app/sidebar-chats.tsx.
const agents: SidebarAgent[] = [{ id: 'reach', name: 'Reach', is_default: false, fresh: false }];
const menu = async (language: 'en' | 'ar' = 'en', team: Record<string, string> = {}) => {
 Object.assign(document.documentElement, { lang: language, dir: language === 'ar' ? 'rtl' : 'ltr' });
 return render(<LanguageProvider language={language}><AgentAboutsValue abouts={{ reach: 'Runs the ads.' }}><div className="gw"><aside className="sidebar is-open">
  <SidebarChats slug="rs" company="co-1" agents={agents} owner={false} team={team}/>
 </aside></div></AgentAboutsValue></LanguageProvider>);
};

// The heading says who reads each chat, in both languages, at a phone's width and a desktop's.
for (const language of ['en', 'ar'] as const) for (const width of [390, 1440]) test(`the menu heads its tile section and its team chats for the reader in ${language} at ${width}`, async () => {
 await page.viewport(width, 900);
 const screen = await menu(language);
 const [tiles, chats] = language === 'en' ? ['Private chats', 'Team chats · shared'] : ['شاتات خاصة', 'شاتات الفريق · مشتركة'];
 await expect.element(screen.getByRole('heading', { name: tiles })).toBeVisible();
 await expect.element(screen.getByRole('heading', { name: chats })).toBeVisible();
});

// A screen reader hears which chat a link opens, not only the Agent's name; an unread team chat still says so.
test('a tile is named as the reader\'s private chat and a team chat row as shared with the team', async () => {
 const screen = await menu();
 const tile = screen.getByRole('link', { name: 'Private chat with Reach · Runs the ads. · Idle' });
 await expect.element(tile).toBeVisible();
 await expect.element(tile).toHaveAttribute('href', '/c/rs/chat/reach');
 await expect.element(screen.getByRole('link', { name: 'Team chat with Reach, shared with the team' })).toHaveAttribute('href', '/c/rs/team/reach');
 screen.unmount();
 const unread = await menu('en', { reach: '2026-12-08T09:00:00Z' });
 await expect.element(unread.getByRole('link', { name: 'Team chat with Reach, shared with the team, New messages' })).toBeVisible();
});
