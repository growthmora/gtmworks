import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { Frame, PageFrame } from '@/app/frame';
import { AgentStrip } from '@/app/sidebar-chats';
import { ShellPlace } from '@/app/shell-place';
import '@/app/tokens.css';
import '@/app/shell.css';

const at = vi.hoisted(() => ({ path: '/c/acme/home' }));
vi.mock('next/navigation', () => ({ usePathname: () => at.path, useSelectedLayoutSegments: () => at.path.split('/').slice(3), useRouter: () => ({ back: () => {}, forward: () => {}, push: () => {}, replace: () => {}, prefetch: () => {} }) }));

// The Agent strip (#3796, #3809; design-reference-layout/system/shell.js astrip(), components.css .astrip): 48px down
// the end edge of the frame, below the top bar, one face per Agent the reader sees, each opening that Agent's Team chat,
// and New agent for an Owner. A phone has none (components.css: `.astrip { display: none }` under the tab bar).
// The app's base reset (Tailwind's preflight, app/globals.css) sizes every box by its border; the strip's 48px include its
// hairline.
document.head.insertAdjacentHTML('beforeend', '<style>*,::before,::after{box-sizing:border-box}</style>');
const agents = [{ id: 'lead', name: 'Lead' }, { id: 'nadia', name: 'Nadia' }];
const show = (owner: boolean) => render(<ShellPlace chatAgents={{}}><Frame rail={<nav className="shell-rail" aria-label="Places"/>} top={<header className="shell-top"/>}
 agentStrip={<AgentStrip slug="acme" agents={agents} owner={owner}/>} sidebar={<nav aria-label="Navigation"/>}>
 <PageFrame title="Home"><main/></PageFrame></Frame></ShellPlace>);

test('on a computer the strip is 48px at the end edge under the top bar, with a face per Agent that opens its Team chat', async () => {
 at.path = '/c/acme/team/nadia';
 await page.viewport(1440, 900);
 const screen = await show(true);
 const strip = screen.getByRole('complementary', { name: 'Agents' });
 await expect.element(strip).toBeVisible();
 const box = strip.element().getBoundingClientRect();
 expect({ x: box.x, y: box.y, width: box.width, height: box.height }).toEqual({ x: 1392, y: 40, width: 48, height: 860 });
 const lead = screen.getByRole('link', { name: 'Lead · Idle' });
 await expect.element(lead).toHaveAttribute('href', '/c/acme/team/lead');
 await expect.element(lead).not.toHaveAttribute('aria-current');
 // The Agent whose Team chat is open is the current one.
 await expect.element(screen.getByRole('link', { name: 'Nadia · Idle' })).toHaveAttribute('aria-current', 'page');
 await expect.element(screen.getByRole('link', { name: 'New agent' })).toHaveAttribute('href', '/c/acme/chat?new=agent');
 // The page ends where the strip starts.
 expect(document.querySelector('.shell')!.getBoundingClientRect().right).toBe(1392);
});

test('a reader who is not an Owner has no New agent, and a phone has no strip', async () => {
 at.path = '/c/acme/home';
 await page.viewport(1440, 900);
 const screen = await show(false);
 await expect.element(screen.getByRole('link', { name: 'Lead · Idle' })).toBeVisible();
 expect(document.querySelector('.astrip a[href$="new=agent"]')).toBeNull();
 await page.viewport(390, 844);
 await expect.poll(() => getComputedStyle(document.querySelector('.astrip')!).display).toBe('none');
});
