import { expect, test } from 'vitest';
import { render } from 'vitest-browser-react';
import { addonsShown, SidebarAddon } from '@/app/sidebar-addons';

// #3141: an Add-on's sidebar entry (app/sidebar-addons.tsx) shows while the Add-on is on for the Company, as the server read
// it (public.addons_on), and follows at once what the Add-ons page reads back after an install or a removal, even where the
// page cannot draw the sidebar again (Settings at their own address, #3035). A later read of the server's is followed again.
const row = (on: boolean, version: string | null = '0.4.0') => ({ addon: 'plan-board', on, removed: !on, erasing: false, version, state: 'idle' as const, changedAt: null });
const entry = (company: string, on: boolean) => <SidebarAddon company={company} addon="plan-board" on={on}><button type="button">Plan board</button></SidebarAddon>;

test('an entry off for the Company shows once the Add-ons page reads it on, and goes once it reads it off', async () => {
 const screen = await render(entry('c-install', false));
 expect(screen.container.textContent).toBe('');
 addonsShown('c-install', [row(true)]);
 await expect.element(screen.getByRole('button', { name: 'Plan board' })).toBeVisible();
 addonsShown('c-install', [row(false)]);
 await expect.poll(() => screen.container.textContent).toBe('');
});

test('an install still waiting for the updater shows no entry, and another Company\'s change leaves this one as it is', async () => {
 const screen = await render(entry('c-wait', false));
 addonsShown('c-wait', [row(true, null)]);
 addonsShown('c-other', [row(true)]);
 await new Promise(resolve => setTimeout(resolve, 50));
 expect(screen.container.textContent).toBe('');
});

test('a new read of the server\'s is followed again after the page\'s', async () => {
 const screen = await render(entry('c-later', false));
 addonsShown('c-later', [row(true)]);
 await expect.element(screen.getByRole('button', { name: 'Plan board' })).toBeVisible();
 // Another Administrator removed it meanwhile, and the sidebar is read again (Settings left): the server's read holds.
 await screen.rerender(entry('c-later', true));
 await screen.rerender(entry('c-later', false));
 await expect.poll(() => screen.container.textContent).toBe('');
});
