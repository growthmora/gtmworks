import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { Frame, PageFrame } from '@/app/frame';
import { keptPanelWidth, panelCookies, panelWidths } from '@/lib/panel-cookies';
import '@/app/tokens.css';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ usePathname: () => '/c/rs/home' }));

// #4436: the side panel's edge. The person drags it, moves it by the arrow keys or double-clicks it back; what they chose is
// kept on this device, and the server draws it (app/shell.tsx reads the cookie).
const kept = () => document.cookie.split('; ').find(one => one.startsWith(`${panelCookies.width}=`))?.split('=')[1];
const forget = () => { document.cookie = `${panelCookies.width}=; path=/; max-age=0`; };
afterEach(forget);
const show = async (width: number, own: number | null = null) => {
 forget(); await page.viewport(width, 800);
 const screen = await render(<Frame kept={{ rest: true, work: false, width: own }} rail={<nav aria-label="Places"/>} sidebar={<p>Chats</p>}><PageFrame title="Home"><p>Page</p></PageFrame></Frame>);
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
 expect({ least: token('--gw-panel-w'), most: token('--gw-panel-most-w'), wide: token('--gw-panel-wide-w') }).toEqual(panelWidths);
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
 expect(['340', '9', '9000', '', 'wide', '3e2', undefined].map(keptPanelWidth)).toEqual([340, 248, 420, null, null, null, null]);
});
