import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import type { ComponentProps } from 'react';
import { SettingsChrome } from '@/app/settings-page-chrome';
import { i18n } from '@/lib/i18n.mjs';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

// Finding a setting by name (#613), in the overlay's own chrome as the server draws it.
const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'> & { replace?: boolean }) => <a {...Object.fromEntries(Object.entries(props).filter(([name]) => name !== 'replace'))}/> }));

// A section link pressed here stays on the test's page; the address it would open is kept.
const opened: string[] = [];
const keep = (event: MouseEvent) => { const link = (event.target as Element).closest('a'); if(link) { event.preventDefault(); opened.push(link.getAttribute('href')!); } };
beforeEach(async () => { await page.viewport(1440, 900); document.addEventListener('click', keep); });
afterEach(async () => { await page.viewport(1440, 900); document.removeEventListener('click', keep); opened.length = 0; push.mockReset(); });

// The overlay's chrome as the server draws it: the install owner is an Administrator here (its row in this test), and a
// Viewer is not one.
const settings = (role = 'owner', installOwner = role === 'owner', list = false) => render(<>
 <SettingsChrome t={i18n().t} slug="pq-learning" role={role} installOwner={installOwner} section="account" list={list}>
  <label>{'Note'}<input/></label>
 </SettingsChrome>
</>);
// What a finger can reach: the control's box, grown by the invisible ring around it.
const tapArea = (node: Element) => {
 const own = node.getBoundingClientRect(), ring = getComputedStyle(node, '::before');
 const top = parseFloat(ring.top) || 0, bottom = parseFloat(ring.bottom) || 0, left = parseFloat(ring.left) || 0, right = parseFloat(ring.right) || 0;
 return ring.content === 'none' ? [own.width, own.height] : [own.width - left - right, own.height - top - bottom];
};
const names = (screen: Awaited<ReturnType<typeof settings>>) => screen.getByRole('navigation').getByRole('link').elements().map(link => link.textContent);

test('/ outside a field finds a setting by name, Enter opens it, and clearing the search brings every section back', async () => {
 const screen = await settings();
 const find = screen.getByRole('searchbox', { name: 'Find a setting' });
 await expect.element(screen.getByRole('main', { name: 'Settings' })).toBeVisible();
 await userEvent.keyboard('/');
 await expect.element(find).toHaveFocus();
 await expect.element(find).toHaveValue('');
 await userEvent.keyboard('routines');
 await expect.poll(() => names(screen)).toEqual(['Routines']);
 await userEvent.keyboard('{Enter}');
 expect(opened).toEqual(['/c/pq-learning/settings?section=routines']);
 await screen.getByRole('button', { name: 'Clear search' }).click();
 await expect.element(find).toHaveValue('');
 await expect.element(find).toHaveFocus();
 expect(names(screen)).toHaveLength(21);
});

test('a name nothing is called says so, offers to clear, and Escape clears the search without closing Settings', async () => {
 const screen = await settings();
 const find = screen.getByRole('searchbox', { name: 'Find a setting' });
 await find.fill('zzz');
 await expect.element(screen.getByText('No setting matches “zzz”.')).toBeVisible();
 expect(names(screen)).toEqual([]);
 await userEvent.keyboard('{Escape}');
 await expect.element(find).toHaveValue('');
 expect(names(screen)).toHaveLength(21);
 expect(push).not.toHaveBeenCalled();
 await expect.element(screen.getByRole('main', { name: 'Settings' })).toBeVisible();
});

test('Enter and Escape that confirm a word being composed (an input method) neither open a section nor clear the search', async () => {
 const screen = await settings();
 const find = screen.getByRole('searchbox', { name: 'Find a setting' });
 await find.fill('tasks');
 for (const key of ['Enter', 'Escape']) find.element().dispatchEvent(new KeyboardEvent('keydown', { key, isComposing: true, bubbles: true, cancelable: true }));
 expect(opened).toEqual([]);
 await expect.element(find).toHaveValue('tasks');
 expect(push).not.toHaveBeenCalled();
});

test('/ typed in a field of the page stays in that field', async () => {
 const screen = await settings();
 const note = screen.getByRole('textbox', { name: 'Note' });
 await note.click();
 await userEvent.keyboard('a/b');
 await expect.element(note).toHaveFocus();
 await expect.element(note).toHaveValue('a/b');
 await expect.element(screen.getByRole('searchbox', { name: 'Find a setting' })).toHaveValue('');
 expect(names(screen)).toHaveLength(21);
});

test('on a phone the search sits above the column of sections, its field and Clear search each a 44px tap area', async () => {
 await page.viewport(390, 900);
 const screen = await settings('owner', true, true);
 const find = screen.getByRole('searchbox', { name: 'Find a setting' }).element().closest('label')!.getBoundingClientRect();
 const first = screen.getByRole('navigation').getByRole('link').first().element().getBoundingClientRect();
 expect(find.height).toBeGreaterThanOrEqual(44);
 expect(find.bottom).toBeLessThanOrEqual(first.top);
 expect(document.getElementById('sov-nav')!.scrollWidth).toBe(document.getElementById('sov-nav')!.clientWidth);
 // Clear search, beside a section found and under a name nothing has, is a 44px tap area too.
 for(const text of ['account', 'zzz']) {
  await screen.getByRole('searchbox', { name: 'Find a setting' }).fill(text);
  const [width, height] = tapArea(screen.getByRole('button', { name: 'Clear search' }).element());
  expect(Math.min(width, height), text).toBeGreaterThanOrEqual(44);
 }
});

test('/ pressed in a modal opened over Settings stays with that modal', async () => {
 const screen = await settings();
 const modal = document.createElement('dialog');
 modal.innerHTML = '<button type="button">Preview</button>';
 document.body.append(modal);
 try {
  modal.showModal();
  const inside = modal.querySelector('button')!;
  inside.focus();
  // Registered after the overlay's own listener, so it sees whether Settings took the key.
  let taken: boolean | undefined;
  const seen = (event: KeyboardEvent) => { taken = event.defaultPrevented; };
  document.addEventListener('keydown', seen);
  await userEvent.keyboard('/');
  document.removeEventListener('keydown', seen);
  expect(taken).toBe(false);
  expect(document.activeElement).toBe(inside);
  await expect.element(screen.getByRole('searchbox', { name: 'Find a setting', includeHidden: true })).toHaveValue('');
 } finally { modal.remove(); }
});

test('the key of / finds a setting on an Arabic keyboard too, and a name typed with it on finds the section (#5334)', async () => {
 const screen = await settings();
 const find = screen.getByRole('searchbox', { name: 'Find a setting' });
 await expect.element(screen.getByRole('main', { name: 'Settings' })).toBeVisible();
 // The browser driver has no Arabic keyboard: the press is sent as one makes it.
 document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ظ', code: 'Slash', bubbles: true, cancelable: true }));
 await expect.element(find).toHaveFocus();
 await userEvent.keyboard('قخعفهىثس');
 await expect.poll(() => names(screen)).toEqual(['Routines']);
});
