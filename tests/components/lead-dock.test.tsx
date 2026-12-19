import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { Frame, PageFrame } from '@/app/frame';
import { ShellTop } from '@/app/shell-top';
import { LeadDock } from '@/app/lead-dock';
import '@/app/tokens.css';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ usePathname: () => '/c/rs-learning/home', useRouter: () => ({ back: () => {}, forward: () => {}, push: () => {} }) }));

// Lead's dock (#3701; design-reference-layout/system/shell.js): Escape closes it from anywhere, not only from inside it,
// and leaves it open while the key belongs to an open menu or dialog.
const show = () => render(<Frame sidebar={<nav aria-label="Navigation"/>} top={<ShellTop slug="acme" lead="Lead" viewer={false} face={null}/>}
 dock={<LeadDock slug="rs-learning" lead="a3701000-0000-4000-8000-000000000002" name="Lead" viewer={false} face={null}/>}>
 <PageFrame title="Home"><main><button type="button">On the page</button><div role="menu" aria-label="A menu" hidden/></main></PageFrame></Frame>);

test('Escape pressed on the page closes the dock; with a menu open it stays', async () => {
 await page.viewport(1440, 900);
 const screen = await show();
 const lead = screen.getByRole('button', { name: 'Ask Lead beside this page' });
 await lead.click();
 await expect.element(screen.getByRole('complementary', { name: /Lead/ })).toBeVisible();

 // A menu open on the page has the key: the dock stays.
 const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
 menu.hidden = false;
 await screen.getByRole('button', { name: 'On the page' }).click();
 await userEvent.keyboard('{Escape}');
 await expect.element(screen.getByRole('complementary', { name: /Lead/ })).toBeVisible();

 // With nothing else holding it, Escape on the page closes the dock.
 menu.hidden = true;
 await screen.getByRole('button', { name: 'On the page' }).click();
 await userEvent.keyboard('{Escape}');
 await expect.element(lead).toHaveAttribute('aria-pressed', 'false');
 expect(document.querySelector('.lead-dock')).toBeNull();
});

// CRITIQUE Fix 8: the dock opens on Private for a person who writes; a Company Viewer's opens on Team, offers no Private
// and says why the chat is read-only.
test('a writer\'s dock opens on Private; a Viewer\'s on Team, with no Private and the reason it is read-only', async () => {
 await page.viewport(1440, 900);
 const dock = (viewer: boolean) => render(<LeadDock slug="rs-learning" lead="a3701000-0000-4000-8000-000000000002" name="Lead" viewer={viewer} face={null}/>);
 const writer = await dock(false);
 await expect.element(writer.getByRole('button', { name: 'Private', exact: true })).toHaveAttribute('aria-pressed', 'true');
 await expect.element(writer.getByRole('button', { name: 'Team', exact: true })).toHaveAttribute('aria-pressed', 'false');
 expect(document.querySelector('.dock-frame')?.getAttribute('src')).toBe('/c/rs-learning/chat/a3701000-0000-4000-8000-000000000002');
 writer.unmount();
 const viewer = await dock(true);
 await expect.element(viewer.getByRole('button', { name: 'Team', exact: true })).toHaveAttribute('aria-pressed', 'true');
 await expect.element(viewer.getByRole('button', { name: 'Private', exact: true })).not.toBeInTheDocument();
 expect(document.querySelector('.dock-foot')?.textContent).toMatch(/^You read here\. A Viewer doesn/);
 expect(document.querySelector('.dock-frame')?.getAttribute('src')).toBe('/c/rs-learning/team/a3701000-0000-4000-8000-000000000002');
});
