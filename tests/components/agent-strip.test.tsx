import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { Frame, PageFrame } from '@/app/frame';
import { AgentStrip } from '@/app/sidebar-chats';
import { AgentAboutsValue } from '@/app/agent-abouts';
import { SidebarLive } from '@/app/sidebar-live';
import { ShellPlace } from '@/app/shell-place';
import type { AgentFaceState } from '@/lib/agent-face-states';
import '@/app/tokens.css';
import '@/app/shell.css';

const at = vi.hoisted(() => ({ path: '/c/acme/home' }));
vi.mock('next/navigation', () => ({ usePathname: () => at.path, useSelectedLayoutSegments: () => at.path.split('/').slice(3), useRouter: () => ({ back: () => {}, forward: () => {}, push: () => {}, replace: () => {}, prefetch: () => {} }) }));

// The Agent strip (#3796, #3809; design-reference-layout/system/shell.js astrip(), components.css .astrip): 48px down
// the end edge of the frame, below the top bar, one face per Agent the reader sees, each opening its Agent's card
// beside the strip (design-reference-layout/app/agents.js GW.pops.agentCard), and New agent for an Owner. A face whose
// Team chat has something new carries a white dot, left off while the Agent waits on the reader. A phone has none
// (components.css: `.astrip { display: none }` under the tab bar).
// The app's base reset (Tailwind's preflight, app/globals.css) sizes every box by its border; the strip's 48px include its
// hairline.
document.head.insertAdjacentHTML('beforeend', '<style>*,::before,::after{box-sizing:border-box}</style>');
const agents = [{ id: 'lead', name: 'Lead', is_default: true }, { id: 'nadia', name: 'Nadia', is_default: false }];
type ShowOptions = { writer?: boolean, team?: Record<string, string>, abouts?: Record<string, string>, states?: Record<string, AgentFaceState> };
const show = (owner: boolean, { writer = true, team = {}, abouts = { lead: 'Runs the ads.' }, states = {} }: ShowOptions = {}) => render(
 <AgentAboutsValue abouts={abouts}><SidebarLive company="co-1" person="p-1" agents={agents.map(agent => agent.id)} states={states}>
  <ShellPlace chatAgents={{}}><Frame rail={<nav className="shell-rail" aria-label="Places"/>} top={<header className="shell-top"/>}
   agentStrip={<AgentStrip slug="acme" agents={agents} owner={owner} writer={writer} team={team}/>} sidebar={<nav aria-label="Navigation"/>}>
   <PageFrame title="Home"><main/></PageFrame></Frame></ShellPlace>
 </SidebarLive></AgentAboutsValue>);

test('on a computer the strip is 48px at the end edge under the top bar, with a face per Agent that opens its card', async () => {
 at.path = '/c/acme/team/nadia';
 await page.viewport(1440, 900);
 const screen = await show(true);
 const strip = screen.getByRole('complementary', { name: 'Agents' });
 await expect.element(strip).toBeVisible();
 const box = strip.element().getBoundingClientRect();
 expect({ x: box.x, y: box.y, width: box.width, height: box.height }).toEqual({ x: 1392, y: 40, width: 48, height: 860 });
 const lead = screen.getByRole('button', { name: 'Lead · Idle' });
 await expect.element(lead).toHaveAttribute('aria-haspopup', 'dialog');
 await expect.element(lead).not.toHaveAttribute('aria-current');
 // The Agent whose Team chat is open is the current one.
 await expect.element(screen.getByRole('button', { name: 'Nadia · Idle' })).toHaveAttribute('aria-current', 'page');
 await expect.element(screen.getByRole('link', { name: 'New agent' })).toHaveAttribute('href', '/c/acme/chat?new=agent');
 // The page ends where the strip starts.
 expect(document.querySelector('.shell')!.getBoundingClientRect().right).toBe(1392);
});

test('a reader who is not an Owner has no New agent, and a phone has no strip', async () => {
 at.path = '/c/acme/home';
 await page.viewport(1440, 900);
 const screen = await show(false);
 await expect.element(screen.getByRole('button', { name: 'Lead · Idle' })).toBeVisible();
 expect(document.querySelector('.astrip a[href$="new=agent"]')).toBeNull();
 await page.viewport(390, 844);
 await expect.poll(() => getComputedStyle(document.querySelector('.astrip')!).display).toBe('none');
});

test('pressing a face opens its card with Open its page, Talk and Screen, and Escape closes it with the focus back on the face', async () => {
 at.path = '/c/acme/home';
 await page.viewport(1440, 900);
 const screen = await show(true);
 const face = screen.getByRole('button', { name: 'Lead · Idle' });
 await face.click();
 await expect.element(face).toHaveAttribute('aria-expanded', 'true');
 const card = screen.getByRole('dialog', { name: 'Lead' });
 await expect.element(card).toBeVisible();
 await expect.element(card.getByRole('link', { name: 'Open its page' })).toHaveAttribute('href', '/c/acme/agents/lead');
 await expect.element(card.getByRole('link', { name: 'Talk' })).toHaveAttribute('href', '/c/acme/chat/lead');
 await expect.element(card.getByRole('link', { name: 'Screen' })).toHaveAttribute('href', '/c/acme/agents/lead');
 expect(card.element().textContent).toContain('Main');
 expect(card.element().textContent).toContain('Runs the ads.');
 await userEvent.keyboard('{Escape}');
 await expect.element(card).not.toBeInTheDocument();
 await expect.element(face).toHaveFocus();
 await expect.element(face).toHaveAttribute('aria-expanded', 'false');
 // A press outside closes it too.
 await face.click();
 await expect.element(card).toBeVisible();
 await screen.getByRole('heading', { name: 'Home' }).click();
 await expect.element(card).not.toBeInTheDocument();
});

test('a Viewer has no Talk on the card', async () => {
 at.path = '/c/acme/home';
 await page.viewport(1440, 900);
 const screen = await show(false, { writer: false });
 await screen.getByRole('button', { name: 'Lead · Idle' }).click();
 const card = screen.getByRole('dialog', { name: 'Lead' });
 await expect.element(card).toBeVisible();
 await expect.element(card.getByRole('link', { name: 'Open its page' })).toBeVisible();
 await expect.element(card.getByRole('link', { name: 'Screen' })).toBeVisible();
 await expect.element(card.getByRole('link', { name: 'Talk' })).not.toBeInTheDocument();
});

test('a new Team chat message shows the white dot, and a waiting Agent keeps it off', async () => {
 at.path = '/c/acme/home';
 await page.viewport(1440, 900);
 const screen = await show(false, {
  team: { lead: '2026-12-20T09:00:00Z', nadia: '2026-12-20T09:00:00Z' },
  states: { lead: 'idle', nadia: 'waiting' },
 });
 await expect.element(screen.getByRole('button', { name: 'Lead · Idle' })).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Nadia · Waiting on you' })).toBeVisible();
 expect(document.querySelectorAll('.astrip .newdot')).toHaveLength(1);
 expect(document.querySelector('.astrip .aface[aria-label="Lead · Idle"] .newdot')?.hasAttribute('data-new')).toBe(true);
 expect(document.querySelector('.astrip .aface[aria-label="Nadia · Waiting on you"] .newdot')).toBeNull();
});
