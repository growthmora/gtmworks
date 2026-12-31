import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { AgentDetails } from '@/app/agent-details';
import { MadeArea, useOpenMade } from '@/app/artifact-area';
import { useDetailsPanel } from '@/app/details-panel';
import { Frame, PageFrame, useShellFrame } from '@/app/frame';
import { LeadDock } from '@/app/lead-dock';
import { keptWidths, panelParts, type PanelPart } from '@/lib/panel-cookies';
import '@/app/tokens.css';
import '@/app/shell.css';
import { givenTabs } from './given-tabs';

vi.mock('@/app/agent-details-drawn', () => import('./given-tabs'));
vi.mock('next/navigation', () => ({ usePathname: () => '/c/pq/home', useSelectedLayoutSegments: () => ['home'], useRouter: () => ({ back: () => {}, forward: () => {}, push: () => {}, replace: () => {}, prefetch: () => {} }) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
document.head.insertAdjacentHTML('beforeend', '<style>*,::before,::after{box-sizing:border-box}</style>');

// #4436: the side panel's edge. The person drags it, moves it by the arrow keys or double-clicks it back; what they chose is
// kept on this device, and the first frame is drawn so (app/c/[slug]/frame-read.ts reads the cookie).
const kept = (part: PanelPart = 'side') => document.cookie.split('; ').find(one => one.startsWith(`${panelParts[part].cookie}=`))?.split('=')[1];
const forget = () => { for (const { cookie } of Object.values(panelParts)) document.cookie = `${cookie}=; path=/; max-age=0`; };
afterEach(forget);
const show = async (width: number, own: number | null = null) => {
 forget(); await page.viewport(width, 800);
 const screen = await render(<Frame kept={{ rest: true, work: false, widths: { side: own } }} rail={<nav aria-label="Places"/>} sidebar={<p>Chats</p>}><PageFrame title="Home"><p>Page</p></PageFrame></Frame>);
 return screen.getByRole('separator', { name: 'Side panel width' });
};
const wide = () => document.querySelector<HTMLElement>('#sidebar')!.offsetWidth;
const drag = (edge: Element, by: number[]) => {
 const { left, top } = edge.getBoundingClientRect(); const from = left + 4;
 const send = (type: string, x: number) => edge.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, clientX: x, clientY: top + 100 }));
 // A pointer the test makes cannot be captured by the browser.
 (edge as HTMLElement).setPointerCapture = () => {};
 send('pointerdown', from); for (const one of by) send('pointermove', from + one); send('lostpointercapture', from + by.at(-1)!);
};

test('the panel is 300 px from a 1280 px window up and 248 below, and the tokens are the widths its edge keeps to', async () => {
 const edge = await show(1280);
 expect(wide()).toBe(300);
 await expect.element(edge).toHaveAttribute('aria-valuenow', '300');
 await page.viewport(1279, 800);
 expect(wide()).toBe(248);
 await expect.element(edge).toHaveAttribute('aria-valuenow', '248');
 const token = (name: string) => Number.parseInt(getComputedStyle(document.querySelector('.gw')!).getPropertyValue(name));
 expect({ least: token('--gw-panel-w'), most: token('--gw-panel-most-w'), own: token('--gw-panel-wide-w') }).toMatchObject({ least: panelParts.side.least, most: panelParts.side.most, own: panelParts.side.own });
 const { details, beside, dock } = panelParts;
 expect([token('--gw-details-least-w'), token('--gw-details-most-w'), token('--gw-details-w')]).toEqual([details.least, details.most, 300]);
 expect([token('--gw-beside-least-w'), token('--gw-dock-least-w'), token('--gw-dock-most-w'), token('--gw-dock-w')]).toEqual([beside.least, dock.least, dock.most, dock.own]);
});

test('it is dragged between 248 and 420, kept when let go, and a double-click gives the panel its own width back', async () => {
 const edge = await show(1440);
 drag(edge.element(), [40]);
 await expect.poll(wide).toBe(340);
 expect(kept()).toBe('340');
 await expect.element(edge).toHaveAttribute('aria-valuenow', '340');
 drag(edge.element(), [500]);
 await expect.poll(wide).toBe(420);
 drag(edge.element(), [-900]);
 await expect.poll(wide).toBe(248);
 // A press that moves nothing keeps nothing new.
 drag(edge.element(), [1]);
 expect(kept()).toBe('248');
 await edge.dblClick();
 await expect.poll(wide).toBe(300);
 expect(kept()).toBeUndefined();
});

test('the arrow keys move it, a longer step with Shift, and Home and End go to its ends', async () => {
 const edge = await show(1440);
 (edge.element() as HTMLElement).focus();
 for (const [keys, to] of [['{ArrowRight}', 308], ['{Shift>}{ArrowLeft}{/Shift}', 276], ['{End}', 420], ['{ArrowRight}', 420], ['{Home}', 248]] as const) {
  await userEvent.keyboard(keys);
  await expect.poll(wide).toBe(to);
  expect(kept()).toBe(String(to));
 }
});

test('the width kept is drawn from the first frame, gives way on a narrower window so the chat keeps 320 px, and comes back', async () => {
 await show(1440, 420);
 expect(wide()).toBe(420);
 await page.viewport(1024, 800);
 // The rail, the Agent strip and the Agent's details stand beside the chat here.
 expect(wide()).toBe(1024 - 64 - 48 - 300 - 320);
 await page.viewport(1440, 800);
 expect(wide()).toBe(420);
});

test('a move that shows no other width in a narrow window leaves the width kept as it was', async () => {
 const edge = await show(1024, 420);
 const shown = wide();
 (edge.element() as HTMLElement).focus();
 await userEvent.keyboard('{ArrowRight}');
 drag(edge.element(), [60]);
 expect([wide(), kept()]).toEqual([shown, undefined]);
 await page.viewport(1440, 800);
 expect(wide()).toBe(420);
 await page.viewport(1024, 800);
 // Narrower than the window allows is a choice, kept as it shows.
 await userEvent.keyboard('{ArrowLeft}');
 await expect.poll(wide).toBe(shown - 8);
 expect(kept()).toBe(String(shown - 8));
});

test('what the cookie says is a width the edge allows, or none', () => {
 const read = (value: string | undefined) => keptWidths(() => value);
 expect(['340', '9', '9000', '', 'wide', '3e2', undefined].map(value => read(value).side)).toEqual([340, 248, 420, null, null, null, null]);
 expect([read('9'), read('9000')]).toEqual([{ side: 248, details: 264, beside: 360, dock: 320 }, { side: 420, details: 480, beside: 9000, dock: 640 }]);
 // Each panel has a cookie of its own.
 expect(keptWidths(name => name === 'gw-dock-width' ? '500' : undefined)).toEqual({ side: null, details: null, beside: null, dock: 500 });
});

// #5146: what stands at the end of the page has the same edge, at its start, so it grows as the edge goes left.
const tabs = { activity: <p>Nothing yet</p>, tasks: <p>No cards</p>, files: <p>No files</p>, memory: <p>No notes</p>, log: <p>No log</p> };
function OpenPage() { const open = useOpenMade(); return <button type="button" onClick={event => open({ card: { kind: 'artifact', type: 'page', title: 'Plan', name: 'plan.html', text: '<h1>Plan</h1>' } as never, version: 1 }, event.currentTarget)}>Open the page</button>; }
function Page() {
 const panel = useDetailsPanel('nadia'); const { setDock } = useShellFrame();
 return <main className="convo-page h-full"><div className="convo"><div className="chat"><button type="button" onClick={() => setDock(true)}>Ask Lead</button>
   <MadeArea chat="c" texts={[]} files={[]} c={key => key}><OpenPage/></MadeArea><textarea aria-label="Message"/></div>
  <AgentDetails panel={panel} agent={{ id: 'nadia', name: 'Nadia', connection_id: 'c-1', main: false }} details={givenTabs(tabs)} slug="pq"/></div></main>;
}
type EndPart = Exclude<PanelPart, 'side'>;
const parts: Record<EndPart, { name: string, at: string, open?: string }> = {
 details: { name: 'Agent details width', at: '#details' }, beside: { name: 'Width beside the chat', at: '#made', open: 'Open the page' }, dock: { name: 'Dock width', at: '#lead-dock', open: 'Ask Lead' } };
const place = (selector: string) => document.querySelector<HTMLElement>(selector)!;
const size = (selector: string) => place(selector).offsetWidth;
async function beside(part: EndPart, width: number, own: number | null = null) {
 forget(); await page.viewport(width, 800);
 const screen = await render(<Frame kept={{ rest: true, work: false, widths: { [part]: own } }} rail={<nav className="shell-rail" aria-label="Places"/>} agentStrip={<div className="astrip"/>} sidebar={<p>Chats</p>}
  dock={<LeadDock slug="pq" lead="a3701000-0000-4000-8000-000000000002" name="Lead" viewer={false} face={null}/>}><PageFrame title="Chat"><Page/></PageFrame></Frame>);
 const { name, at, open } = parts[part];
 if (open) await screen.getByRole('button', { name: open }).click();
 // The pane's code is asked for as it is opened.
 await expect.poll(() => document.querySelector(at), { timeout: 10000 }).toBeTruthy();
 return { edge: screen.getByRole('separator', { name }), wide: () => size(at), screen };
}

test('with nothing dragged each panel at the end of the page is as wide as it always was, at 1024, 1280, 1440 and 1920', async () => {
 for (const [part, widths] of [['details', [300, 264, 276, 320]], ['dock', [360, 360, 360, 360]]] as const) {
  const { wide, screen } = await beside(part, 1024);
  for (const [at, width] of [1024, 1280, 1440, 1920].entries()) { await page.viewport(width, 800); expect(wide(), `${part} at ${width}`).toBe(widths[at]); }
  await screen.unmount();
 }
 // Three parts of five of what the chat has, once the chat has its 360 px.
 await beside('beside', 1280);
 for (const width of [1280, 1440, 1920]) { await page.viewport(width, 800); const room = place('.convo').clientWidth; expect(place('#made').getBoundingClientRect().width).toBeCloseTo(Math.min(room * .6, room - 360), 0); }
});

test.each(['details', 'beside', 'dock'] as const)('the edge of %s is dragged, moved by the keys the way they point and sent to its ends, and a double-click gives back the width of the app', async part => {
 const { edge, wide } = await beside(part, 1600); const own = wide(); const { least } = panelParts[part];
 const most = part === 'beside' ? place('.convo').clientWidth - 360 : panelParts[part].most!;
 await expect.element(edge).toHaveAttribute('aria-valuenow', String(own));
 await expect.element(edge).toHaveAttribute('aria-valuemin', String(least));
 await expect.element(edge).toHaveAttribute('aria-valuemax', String(most));
 await expect.element(edge).toHaveAttribute('aria-controls', place(parts[part].at).id);
 drag(edge.element(), [-20, -40]);
 await expect.poll(wide).toBe(own + 40);
 expect(kept(part)).toBe(String(own + 40)); expect(kept()).toBeUndefined();
 drag(edge.element(), [-3000]); await expect.poll(wide).toBe(most);
 drag(edge.element(), [3000]); await expect.poll(wide).toBe(least);
 (edge.element() as HTMLElement).focus();
 for (const [keys, to] of [['{ArrowLeft}', least + 8], ['{Shift>}{ArrowLeft}{/Shift}', least + 40], ['{ArrowRight}', least + 32], ['{End}', most], ['{ArrowLeft}', most], ['{Home}', least]] as const) {
  await userEvent.keyboard(keys); await expect.poll(wide).toBe(to); await expect.element(edge).toHaveAttribute('aria-valuenow', String(to));
 }
 await edge.dblClick();
 await expect.poll(wide).toBe(own); expect(kept(part)).toBeUndefined();
});

test('the width kept is drawn from the first frame, and a narrower window leaves the chat 320 px beside the details and 360 beside a pane, never the panel under its least', async () => {
 const details = await beside('details', 1600, 480);
 expect(details.wide()).toBe(480);
 for (const width of [1024, 1100, 1279, 1280, 1440]) { await page.viewport(width, 800); expect(size('.chat'), `the chat at ${width}`).toBeGreaterThanOrEqual(320); expect(details.wide()).toBeGreaterThanOrEqual(264); expect(details.wide() === 480 || size('.chat') === 320).toBe(true); }
 await page.viewport(1600, 800); expect(details.wide()).toBe(480);
 await details.screen.unmount();
 const pane = await beside('beside', 1920, 1100);
 expect(pane.wide()).toBe(1100);
 for (const width of [1280, 1300, 1440]) { await page.viewport(width, 800); expect(size('.chat')).toBe(360); expect(pane.wide()).toBe(place('.convo').clientWidth - 360); }
 await page.viewport(1920, 800); expect(pane.wide()).toBe(1100);
 await pane.screen.unmount();
 const dock = await beside('dock', 1600, 640); const left = () => place('.shell').getBoundingClientRect().left, main = left();
 expect(dock.wide()).toBe(640); expect(left()).toBe(main);
 await page.viewport(900, 800); expect(dock.wide()).toBe(place('.shell').offsetWidth);
});

test('while an edge is dragged no page in a frame takes the pointer, and the message being written stays', async () => {
 const { edge, screen } = await beside('beside', 1600);
 const box = screen.getByRole('textbox', { name: 'Message' }); await box.fill('Make it shorter');
 const frame = await expect.poll(() => document.querySelector('#made iframe')).toBeTruthy().then(() => place('#made iframe'));
 const element = edge.element() as HTMLElement; element.setPointerCapture = () => {};
 const send = (type: string, x: number) => element.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, clientX: x, clientY: 100 }));
 const node = box.element();
 send('pointerdown', 800); send('pointermove', 860);
 await expect.poll(() => getComputedStyle(frame).pointerEvents).toBe('none');
 send('lostpointercapture', 860);
 await expect.poll(() => getComputedStyle(frame).pointerEvents).not.toBe('none');
 expect(box.element()).toBe(node); await expect.element(box).toHaveValue('Make it shorter');
});

test('a panel closed while its edge is dragged opens again at the width it had, as its cookie says', async () => {
 const { edge, wide, screen } = await beside('dock', 1600, 400); expect(wide()).toBe(400);
 const element = edge.element() as HTMLElement; element.setPointerCapture = () => {};
 const send = (type: string, x: number) => element.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, clientX: x, clientY: 100 }));
 send('pointerdown', 800); send('pointermove', 700); await expect.poll(wide).toBe(500);
 await userEvent.keyboard('{Escape}'); await expect.poll(() => place('#lead-dock .panel-edge')).toBeNull();
 await screen.getByRole('button', { name: 'Ask Lead' }).click(); await expect.poll(() => place('#lead-dock')?.offsetWidth).toBe(400); expect(kept('dock')).toBeUndefined();
});

test('below 768 px no edge is drawn, and none on the details while they cover the chat', async () => {
 const { screen } = await beside('details', 1023); const seen = () => [...document.querySelectorAll<HTMLElement>('.panel-edge')].filter(edge => edge.getClientRects().length).map(edge => edge.getAttribute('aria-label'));
 expect(seen()).toEqual(['Side panel width']);
 await screen.getByRole('button', { name: 'Ask Lead' }).click();
 await expect.poll(seen).toEqual(['Side panel width', 'Dock width']);
 await page.viewport(767, 800); expect(seen()).toEqual([]);
});
