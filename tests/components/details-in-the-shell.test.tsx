import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { Frame, PageFrame } from '@/app/frame';
import { ShellTop } from '@/app/shell-top';
import { ShellPlace } from '@/app/shell-place';
import { AgentStrip } from '@/app/sidebar-chats';
import { SidebarLive } from '@/app/sidebar-live';
import { useDetailsPanel } from '@/app/details-panel';
import { AgentDetails, HeadPill } from '@/app/agent-details';
import '@/app/tokens.css';
import '@/app/shell.css';
import { givenTabs } from './given-tabs';

// #4548: the button that ends the top bar and the face of the Agent whose chat is open show and hide one panel beside the
// chat, which the page draws; the top bar and the strip stand in the Shell around it.
const at = vi.hoisted(() => ({ path: '/c/acme/chat/nadia' }));
vi.mock('@/app/agent-details-drawn', () => import('./given-tabs'));
vi.mock('next/navigation', () => ({ usePathname: () => at.path, useSelectedLayoutSegments: () => at.path.split('/').slice(3), useRouter: () => ({ back: () => {}, forward: () => {}, push: () => {}, replace: () => {}, prefetch: () => {} }) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.stubGlobal('fetch', () => new Promise<Response>(() => {}));
document.head.insertAdjacentHTML('beforeend', '<style>*,::before,::after{box-sizing:border-box}</style>');
afterEach(() => { document.cookie = 'gw-details=; max-age=0; path=/'; });

const agents = [{ id: 'lead', name: 'Lead', is_default: true }, { id: 'nadia', name: 'Nadia', is_default: false }];
const tabs = { activity: <p>Nothing yet</p>, tasks: <p>No cards</p>, files: <p>No files</p>, memory: <p>No notes</p>, log: <p>No log</p> };
function Chat({ agent }: { agent: { id: string, name: string } | null }) {
 const panel = useDetailsPanel(agent?.id ?? null);
 return <div className="convo"><div className="chat"><HeadPill panel={panel} agent={agent?.name} face={null} title="A chat"/></div>
  {agent && <AgentDetails panel={panel} agent={{ ...agent, connection_id: 'c-1', main: false }} details={givenTabs(tabs)} slug="acme" pen/>}</div>;
}
// The Shell stays while the page under it changes, as the Company's layout keeps it.
const shell = (path: string, agent: { id: string, name: string } | null | undefined) => { at.path = path; return <SidebarLive company="co-1" person="p-1" agents={agents.map(one => one.id)} states={{}}><ShellPlace lead="lead" chatAgents={{ 'cv-1': 'nadia' }}>
 <Frame rail={<nav className="shell-rail" aria-label="Places"/>} kept={{ rest: true, work: false, details: true }} top={<ShellTop slug="acme" lead="Lead" viewer={false} face={null}/>}
  agentStrip={<AgentStrip slug="acme" agents={agents} owner={false} writer/>} sidebar={<nav aria-label="Navigation"/>}>
  <PageFrame key={path} title="Page">{agent === undefined ? <main/> : <main className="convo-page"><Chat agent={agent}/></main>}</PageFrame></Frame></ShellPlace></SidebarLive>; };
const [lead, nadia] = agents;
const button = () => document.getElementById('btn-details')!;
const box = () => { const { x, y, width, height } = button().getBoundingClientRect(); return { x, y, width, height }; };
const panel = () => document.getElementById('details')!;

test('the button is the last in the top bar, in one place in every chat with the panel open or closed, and a page with no details has none', async () => {
 await page.viewport(1440, 900);
 const screen = await render(shell('/c/acme/conversations/cv-1', nadia));
 const fold = screen.getByRole('button', { name: 'Hide the side panel' });
 const hide = screen.getByRole('button', { name: 'Hide details', exact: true });
 await expect.element(hide).toHaveAttribute('aria-pressed', 'true');
 await expect.element(hide).toHaveAttribute('title', 'Hide details');
 await expect.element(hide).toHaveAttribute('aria-controls', 'details');
 expect([...document.querySelectorAll('.shell-top button')].at(-1)).toBe(button());
 // The mirror of the button that folds the side panel: its size, its pressed look, its icon turned round.
 const look = (element: Element) => { const { width, height, backgroundColor, color, borderRadius } = getComputedStyle(element); return { width, height, backgroundColor, color, borderRadius }; };
 expect(look(button())).toEqual(look(fold.element()));
 expect(getComputedStyle(button().querySelector('.gw-icon')!).transform).toBe('matrix(-1, 0, 0, 1, 0, 0)');
 const place = box();
 await hide.click();
 const show = screen.getByRole('button', { name: 'Show details', exact: true });
 await expect.element(show).toHaveAttribute('aria-pressed', 'false');
 await expect.element(panel()).not.toBeVisible();
 expect(document.cookie).toContain('gw-details=0');
 expect(box()).toEqual(place);
 // The choice and the place hold in another Agent's chat and in a Team chat.
 await screen.rerender(shell('/c/acme/chat', lead));
 expect([button().getAttribute('aria-pressed'), box()]).toEqual(['false', place]);
 await screen.rerender(shell('/c/acme/team/nadia', nadia));
 expect([button().getAttribute('aria-pressed'), box()]).toEqual(['false', place]);
 // From the keyboard.
 (show.element() as HTMLElement).focus();
 await userEvent.keyboard('{Enter}');
 await expect.element(panel()).toBeVisible();
 expect(box()).toEqual(place);
 // A Conversation whose Agent is gone has no details, and another page has no chat.
 await screen.rerender(shell('/c/acme/conversations/cv-2', null));
 await expect.element(button()).not.toBeVisible();
 await screen.rerender(shell('/c/acme/home', undefined));
 expect(button()).toBeNull();
});

test('the face of the Agent whose chat is open shows and hides its panel, is the current one in each chat, and every other face opens its card', async () => {
 await page.viewport(1440, 900);
 const screen = await render(shell('/c/acme/chat/nadia', nadia));
 for (const path of ['/c/acme/chat/nadia', '/c/acme/conversations/cv-1', '/c/acme/team/nadia']) {
  await screen.rerender(shell(path, nadia));
  const face = screen.getByRole('button', { name: 'Nadia · Idle' });
  await expect.element(face).toHaveAttribute('aria-current', 'page');
  await expect.element(face).toHaveAttribute('aria-expanded', 'true');
  await expect.element(face).toHaveAttribute('aria-controls', 'details');
  await expect.element(face).not.toHaveAttribute('aria-haspopup');
  await face.click();
  await expect.element(face).toHaveAttribute('aria-expanded', 'false');
  await expect.element(panel()).not.toBeVisible();
  expect(button().getAttribute('aria-pressed')).toBe('false');
  await face.click();
  await expect.element(panel()).toBeVisible();
  expect(document.querySelector('.astrip-card')).toBeNull();
 }
 const other = screen.getByRole('button', { name: 'Lead · Idle' });
 await expect.element(other).not.toHaveAttribute('aria-current');
 await other.click();
 await expect.element(screen.getByRole('dialog', { name: 'Lead' })).toBeVisible();
 // Its card gives way to its chat, opened from the card's own Talk.
 await screen.rerender(shell('/c/acme/chat/lead', lead));
 await expect.element(screen.getByRole('dialog', { name: 'Lead' })).not.toBeInTheDocument();
 await expect.element(other).toHaveAttribute('aria-controls', 'details');
 // A chat whose details are not there yet, such as a Team chat that could not be read, is still its Agent's: its face is the
 // current one, and opens the card, for there is no panel.
 await screen.rerender(shell('/c/acme/team/nadia', null));
 const nadias = screen.getByRole('button', { name: 'Nadia · Idle' });
 await expect.element(nadias).toHaveAttribute('aria-current', 'page');
 await expect.element(button()).not.toBeVisible();
 await nadias.click();
 await expect.element(screen.getByRole('dialog', { name: 'Nadia' })).toBeVisible();
 // With no chat open every face opens its card.
 await screen.rerender(shell('/c/acme/home', undefined));
 await expect.element(other).not.toHaveAttribute('aria-current');
 await other.click();
 await expect.element(screen.getByRole('dialog', { name: 'Lead' })).toBeVisible();
});

test('where the panel covers the chat the button and the face open it, and Escape, a press outside and Close give the focus back to the one that did', async () => {
 await page.viewport(900, 900);
 document.cookie = 'gw-details=1; path=/';
 const screen = await render(shell('/c/acme/chat/nadia', nadia));
 const face = screen.getByRole('button', { name: 'Nadia · Idle' }).element() as HTMLElement;
 await expect.element(button()).toHaveAttribute('aria-pressed', 'false');
 const close = () => screen.getByRole('button', { name: 'Close details' });
 const ways = [() => userEvent.keyboard('{Escape}'), () => page.elementLocator(document.querySelector('.dp-scrim')!).click({ position: { x: 100, y: 450 } }), () => close().click()];
 for (const opener of [button(), face]) for (const leave of ways) {
  await page.elementLocator(opener).click();
  await expect.element(close()).toHaveFocus();
  await leave();
  await expect.element(panel()).not.toBeVisible();
  await expect.element(opener).toHaveFocus();
 }
 // The kept choice is the wide one, which none of this touched.
 expect(document.cookie).toContain('gw-details=1');
});

test('the panel leads to the Agent\'s page, its settings and a new private chat, as its card does for the others', async () => {
 await page.viewport(1440, 900);
 const screen = await render(shell('/c/acme/chat/nadia', nadia));
 const details = screen.getByRole('complementary', { name: 'Details: Nadia' });
 await expect.element(details.getByRole('link', { name: 'Open its page' })).toHaveAttribute('href', '/c/acme/agents/nadia');
 await expect.element(details.getByRole('link', { name: 'Settings for Nadia' })).toHaveAttribute('href', '/c/acme/agents/nadia/settings');
 await expect.element(details.getByRole('link', { name: 'New private conversation with Nadia' })).toHaveAttribute('href', '/c/acme/chat/nadia');
 expect(screen.getByRole('button', { name: 'Close details' }).elements()).toHaveLength(0);
});
