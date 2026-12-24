import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { cdp, page, userEvent } from 'vitest/browser';
import type {} from '@vitest/browser-playwright';
import { Frame, PageFrame } from '@/app/frame';
import { AgentStrip } from '@/app/sidebar-chats';
import { AgentAboutsValue } from '@/app/agent-abouts';
import { SidebarLive } from '@/app/sidebar-live';
import { ShellPlace } from '@/app/shell-place';
import type { AgentFaceState } from '@/lib/agent-face-states';
import { setPageBeingOpened } from '@/lib/page-opening';
import '@/app/tokens.css';
import '@/app/shell.css';

const at = vi.hoisted(() => ({ path: '/c/acme/home' }));
vi.mock('next/navigation', () => ({ usePathname: () => at.path, useSelectedLayoutSegments: () => at.path.split('/').slice(3), useRouter: () => ({ back: () => {}, forward: () => {}, push: () => {}, replace: () => {}, prefetch: () => {} }) }));
const reducedMotion = (on: boolean) => cdp().send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: on ? 'reduce' : 'no-preference' }] });
// A link a test follows leaves its page being opened, and the next test's frame would draw that instead of its own.
afterEach(async () => { setPageBeingOpened(null); await reducedMotion(false); });
const finishTransitions = (element: Element) => { element.getAnimations({ subtree: true }).forEach(animation => { if (animation instanceof CSSTransition) animation.finish(); }); };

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

// #4586: the strip stands in the Company's layout, which outlives the page: a link of the card that is followed closes it.
test('a link of the card closes it as its page opens, the focus not taken back to the face, and a new tab leaves it open', async () => {
 at.path = '/c/acme/home';
 await page.viewport(1440, 900);
 const screen = await show(true);
 const face = screen.getByRole('button', { name: 'Lead · Idle' });
 const card = screen.getByRole('dialog', { name: 'Lead' });
 // The test's own page stays where it is: the press goes no further than the app's own handlers.
 const stay = (event: Event) => event.preventDefault();
 window.addEventListener('click', stay);
 window.addEventListener('auxclick', stay);
 try {
  for (const name of ['Open its page', 'Talk', 'Screen']) {
   await face.click();
   await expect.element(card).toBeVisible();
   for (const press of [{ modifiers: ['Control'] }, { modifiers: ['Meta'] }, { button: 'middle' }] as const) {
    await card.getByRole('link', { name }).click(press as Parameters<ReturnType<typeof card.getByRole>['click']>[0]);
    await expect.element(card).toBeVisible();
   }
   await card.getByRole('link', { name }).click();
   await expect.element(card).not.toBeInTheDocument();
   expect(document.activeElement).not.toBe(face.element());
  }
 } finally { window.removeEventListener('click', stay); window.removeEventListener('auxclick', stay); }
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

// #4548: the face of the Agent whose private chat is open shows its details, and still says what is new in its Team chat.
test('the current Agent\'s face keeps its marks in a private chat, and is quiet about the Team chat that is open', async () => {
 at.path = '/c/acme/chat/lead';
 await page.viewport(1440, 900);
 const news = { team: { lead: '2026-12-20T09:00:00Z' } };
 const screen = await show(false, news);
 const lead = screen.getByRole('button', { name: 'Lead · Idle' });
 await expect.element(lead).toHaveAttribute('aria-current', 'page');
 expect(lead.element().querySelector('.newdot')).not.toBeNull();
 await screen.unmount();
 const waits = await show(false, { ...news, states: { lead: 'waiting' } });
 await expect.element(waits.getByRole('button', { name: 'Lead · Waiting on you' })).toHaveAttribute('aria-current', 'page');
 await waits.unmount();
 at.path = '/c/acme/team/lead';
 const open = await show(false, news);
 const quiet = open.getByRole('button', { name: 'Lead · Idle' });
 await expect.element(quiet).toHaveAttribute('aria-current', 'page');
 expect(quiet.element().querySelector('.newdot')).toBeNull();
});

// #4168: the strip's faces, the current one included, and New agent answer the pointer; hover, current and current under
// the pointer each show a different fill, the face lifts, and the state dot's ring follows the fill behind it.
test('every face and New agent answer the pointer, and a hovered face never looks the same as the current one', async () => {
 at.path = '/c/acme/team/nadia';
 await page.viewport(1440, 900);
 const screen = await show(true, { states: { lead: 'idle', nadia: 'idle' } });
 const lead = screen.getByRole('button', { name: 'Lead · Idle' });
 const nadia = screen.getByRole('button', { name: 'Nadia · Idle' });
 const plus = screen.getByRole('link', { name: 'New agent' });
 const bg = (element: Element) => getComputedStyle(element).backgroundColor;
 const faceOf = (element: Element) => getComputedStyle(element.querySelector('.face')!).transform;
 const ringOf = (element: Element) => getComputedStyle(element.querySelector('.fw > .dot')!).boxShadow;
 const atRest = { lead: bg(lead.element()), nadia: bg(nadia.element()), plus: bg(plus.element()), plusColour: getComputedStyle(plus.element()).color, leadFace: faceOf(lead.element()), nadiaFace: faceOf(nadia.element()), leadRing: ringOf(lead.element()) };
 await lead.hover();
 await expect.poll(() => bg(lead.element())).not.toBe(atRest.lead);
 finishTransitions(lead.element());
 const hovered = { bg: bg(lead.element()), face: faceOf(lead.element()), ring: ringOf(lead.element()) };
 expect(hovered.bg).not.toBe(atRest.lead);
 expect(hovered.bg).not.toBe(atRest.nadia);
 expect(hovered.face).not.toBe(atRest.leadFace);
 expect(hovered.face).not.toBe(atRest.nadiaFace);
 expect(hovered.ring).not.toBe(atRest.leadRing);
 await nadia.hover();
 await expect.poll(() => bg(nadia.element())).not.toBe(atRest.nadia);
 finishTransitions(nadia.element());
 expect(bg(nadia.element())).not.toBe(atRest.nadia);
 expect(bg(nadia.element())).not.toBe(hovered.bg);
 expect(faceOf(nadia.element())).not.toBe(atRest.nadiaFace);
 await plus.hover();
 await expect.poll(() => bg(plus.element())).not.toBe(atRest.plus);
 finishTransitions(plus.element());
 expect(bg(plus.element())).not.toBe(atRest.plus);
 expect(getComputedStyle(plus.element()).color).not.toBe(atRest.plusColour);
});

// #4168: a small label beside the strip names the face and its state at once on the pointer and on keyboard focus; the
// browser's title is gone, the open card never carries the label over it, and the accessible names stay as they were.
test('the Agent name and state show beside the strip on hover and focus, leave on leaving, and never show for the open card', async () => {
 at.path = '/c/acme/team/nadia';
 await page.viewport(1440, 900);
 const screen = await show(true, { states: { lead: 'idle', nadia: 'idle' } });
 const strip = screen.getByRole('complementary', { name: 'Agents' });
 const lead = screen.getByRole('button', { name: 'Lead · Idle' });
 const nadia = screen.getByRole('button', { name: 'Nadia · Idle' });
 const plus = screen.getByRole('link', { name: 'New agent' });
 const tip = () => document.querySelector('.astrip-tip');
 expect(lead.element().getAttribute('title')).toBeNull();
 expect(plus.element().getAttribute('title')).toBeNull();
 expect(tip()).toBeNull();
 await lead.hover();
 await expect.poll(() => tip()?.textContent).toBe('Lead · Idle');
 const box = tip()!.getBoundingClientRect();
 expect(Math.round(box.right)).toBeLessThanOrEqual(Math.round(strip.element().getBoundingClientRect().left));
 const centre = (element: Element) => { const one = element.getBoundingClientRect(); return one.top + one.height / 2; };
 expect(Math.abs(box.top + box.height / 2 - centre(lead.element()))).toBeLessThan(2);
 await plus.hover();
 await expect.poll(() => tip()?.textContent).toBe('New agent');
 await screen.getByRole('heading', { name: 'Home' }).hover();
 await expect.poll(() => tip()).toBeNull();
 // Keyboard focus shows the same label, fill and lift.
 const resting = getComputedStyle(lead.element()).backgroundColor;
 (document.activeElement as HTMLElement | null)?.blur();
 // The side panel's edge comes before the strip (#4436).
 await userEvent.tab();
 await expect.element(screen.getByRole('separator', { name: 'Side panel width' })).toHaveFocus();
 await userEvent.tab();
 await expect.element(lead).toHaveFocus();
 await expect.poll(() => tip()?.textContent).toBe('Lead · Idle');
 finishTransitions(lead.element());
 expect(getComputedStyle(lead.element()).backgroundColor).not.toBe(resting);
 expect(getComputedStyle(lead.element().querySelector('.face')!).transform).not.toBe('none');
 (lead.element() as HTMLElement).blur();
 await expect.poll(() => tip()).toBeNull();
 // A press opens the card with no label left over it, on the pointer or the focus.
 await lead.click();
 await expect.element(screen.getByRole('dialog', { name: 'Lead' })).toBeVisible();
 expect(tip()).toBeNull();
 await screen.getByRole('heading', { name: 'Home' }).hover();
 await lead.hover();
 expect(tip()?.textContent).not.toBe('Lead · Idle');
 await nadia.hover();
 await expect.poll(() => tip()?.textContent).toBe('Nadia · Idle');
});

// #4168: the fill and the "+" colour fade on --gw-dur-fast, a press gives a small push back, and neither the movement nor
// the label makes the strip clip, scroll or move anything in it.
test('the strip fades its fill over the fast token, gives under a press, and stays put without clipping or a scroll bar', async () => {
 at.path = '/c/acme/home';
 await page.viewport(1440, 900);
 const screen = await show(true);
 const strip = screen.getByRole('complementary', { name: 'Agents' });
 const lead = screen.getByRole('button', { name: 'Lead · Idle' });
 const plus = screen.getByRole('link', { name: 'New agent' });
 for (const element of [lead.element(), plus.element()]) {
  const style = getComputedStyle(element);
  expect(style.transitionProperty.split(', ')).toEqual(expect.arrayContaining(['background-color', 'color', 'transform']));
  expect(style.transitionDuration.split(', ').every(time => time === '0.12s')).toBe(true);
 }
 const boxes = () => [...document.querySelectorAll('.astrip :is(a, .aface)')].map(element => { const box = element.getBoundingClientRect(); return [box.x, box.y, box.width, box.height].map(Math.round); });
 const before = boxes();
 await lead.hover();
 await expect.poll(() => document.querySelector('.astrip-tip')?.textContent).toBe('Lead · Idle');
 finishTransitions(lead.element());
 expect(boxes()).toEqual(before);
 const stripBox = strip.element();
 expect(stripBox.scrollWidth).toBeLessThanOrEqual(stripBox.clientWidth);
 expect(stripBox.scrollHeight).toBeLessThanOrEqual(stripBox.clientHeight);
 const label = document.querySelector('.astrip-tip')!.getBoundingClientRect();
 expect(label.left).toBeGreaterThanOrEqual(0);
 expect(label.right).toBeLessThanOrEqual(window.innerWidth);
 // Held down, the button gives to 96%.
 const face = lead.element(); const rect = face.getBoundingClientRect();
 const point = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, button: 'left', clickCount: 1 } as const;
 await cdp().send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point });
 try {
  finishTransitions(face);
  expect(getComputedStyle(face).transform).toBe('matrix(0.96, 0, 0, 0.96, 0, 0)');
  expect(stripBox.scrollWidth).toBeLessThanOrEqual(stripBox.clientWidth);
  expect(stripBox.scrollHeight).toBeLessThanOrEqual(stripBox.clientHeight);
 } finally { await cdp().send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point }); }
});

// #4168: with reduced motion the colour changes with no travel; a touch leaves no hover or label stuck on.
test('with reduced motion the strip keeps its colour change and moves nothing, and a touch leaves nothing stuck', async () => {
 at.path = '/c/acme/home';
 await page.viewport(1440, 900);
 await reducedMotion(true);
 const screen = await show(true);
 const lead = screen.getByRole('button', { name: 'Lead · Idle' });
 const rest = getComputedStyle(lead.element()).backgroundColor;
 const face = lead.element().querySelector('.face')!;
 await lead.hover();
 await expect.poll(() => getComputedStyle(lead.element()).backgroundColor).not.toBe(rest);
 expect(getComputedStyle(face).transform).toBe('none');
 expect(getComputedStyle(lead.element()).transitionDuration.split(', ').every(time => time === '0s')).toBe(true);
 await screen.getByRole('heading', { name: 'Home' }).hover();
 // A touch's pointerenter shows no label, and :hover is kept inside @media (hover: hover) in the stylesheet.
 lead.element().dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'touch' }));
 await new Promise(resolve => setTimeout(resolve, 20));
 expect(document.querySelector('.astrip-tip')).toBeNull();
 expect(getComputedStyle(lead.element()).backgroundColor).toBe(rest);
});
