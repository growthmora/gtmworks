import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { AddonsSection } from '@/app/settings-addons';
import type { AddonRow } from '@/lib/addons.mjs';
import words from '@/lib/messages/areas/settings-addons.en.json';

const refresh = vi.fn(), replace = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh, replace, push: vi.fn(), prefetch: vi.fn() }) }));
const installAddon = vi.fn(), removeAddon = vi.fn();
vi.mock('@/app/addons-actions', () => ({ installAddon: (...args: unknown[]) => installAddon(...args), readAddons: vi.fn(), updateAddon: vi.fn(), removeAddon: (...args: unknown[]) => removeAddon(...args), deleteAddonData: vi.fn() }));
afterEach(() => { refresh.mockReset(); replace.mockReset(); installAddon.mockReset(); removeAddon.mockReset(); });

// #3035: the Add-ons no longer revalidate the Company's layout from their server actions, which reloads the whole page at
// Settings' own address; the page draws itself again after a change instead. A change the database made whose rows were not
// read again after it (`done` with no rows) still draws the page again, so the Company's navigation follows it, and says the
// request was received rather than asking for it again.
test('an Add-on change made whose rows were not read again draws the page again and says the request was received', async () => {
 installAddon.mockResolvedValue({ outcome: 'addonDoneUnread', done: true });
 const screen = await render(<AddonsSection company="c-1" companyName="RS Learning" initial={[]} available/>);
 await screen.getByRole('button', { name: words.addonInstall }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent(words.addonDoneUnread);
 expect(installAddon).toHaveBeenCalledWith('c-1', 'plan-board');
 expect(refresh, 'off Settings\' address the page is drawn again with a refresh').toHaveBeenCalledTimes(1);
});

test('a refused Add-on change draws nothing again and says why', async () => {
 installAddon.mockResolvedValue({ outcome: 'addonNotAllowed' });
 const screen = await render(<AddonsSection company="c-1" companyName="RS Learning" initial={[]} available/>);
 await screen.getByRole('button', { name: words.addonInstall }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent(words.addonNotAllowed);
 expect(refresh).not.toHaveBeenCalled();
});

// #4186: one press took the Plan board from the whole Company with no question.
test('Remove asks first: Cancel keeps the Add-on, and only the second press removes it for everyone', async () => {
 const row = { addon: 'plan-board', on: true, removed: false, erasing: false, version: '0.10.0', state: 'done', changedAt: null } as unknown as AddonRow;
 removeAddon.mockResolvedValue({ outcome: 'addonActionFailed' });
 const screen = await render(<AddonsSection company="c-1" companyName="RS Learning" initial={[row]} available/>);
 const remove = screen.getByRole('button', { name: words.addonRemove, exact: true });
 const asked = screen.getByText(/^This removes Plan board for everyone in RS Learning\./);
 await remove.click();
 await expect.element(asked).toBeVisible();
 expect(removeAddon).not.toHaveBeenCalled();
 await screen.getByRole('button', { name: 'Cancel' }).click();
 await expect.element(asked).not.toBeInTheDocument();
 await expect.element(remove).toHaveFocus();
 expect(removeAddon).not.toHaveBeenCalled();
 await remove.click();
 await screen.getByRole('button', { name: words.addonRemoveGo }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent(words.addonActionFailed);
 expect(removeAddon).toHaveBeenCalledTimes(1);
 expect(removeAddon).toHaveBeenCalledWith('c-1', 'plan-board');
});
