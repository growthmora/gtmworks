import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { SidebarViewProvider, useSidebarView } from '@/app/sidebar-view';
import { sidebarSections } from '@/lib/sidebar.mjs';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/sidebar-view.css';

// #4324: Customize the sidebar ends in its two buttons, Reset view at the footer's start and Done at its end.
afterEach(() => { vi.unstubAllGlobals(); });
function Door() {
 const { customize } = useSidebarView();
 return <button type="button" onClick={() => customize()}>open</button>;
}

test.each([1440, 390])('at %i px Done stands at the inner end of the footer of Customize the sidebar, Reset view at its start (#4324)', async width => {
 await page.viewport(width, 900);
 const screen = await render(<SidebarViewProvider company="c4324000-0000-4000-8000-000000000001" person="a4324000-0000-4000-8000-000000000001" initial={{ known: true, view: null, revision: 0 }} agents={[]} drawn={sidebarSections}><Door/></SidebarViewProvider>);
 await screen.getByRole('button', { name: 'open' }).click();
 const done = screen.getByRole('button', { name: 'Done' }), reset = screen.getByRole('button', { name: 'Reset view' });
 await expect.element(done).toBeVisible();
 const foot = done.element().closest('footer')!, box = foot.getBoundingClientRect(), style = getComputedStyle(foot);
 expect(Math.abs(done.element().getBoundingClientRect().right - (box.right - parseFloat(style.paddingRight)))).toBeLessThan(1);
 expect(Math.abs(reset.element().getBoundingClientRect().left - (box.left + parseFloat(style.paddingLeft)))).toBeLessThan(1);
});
