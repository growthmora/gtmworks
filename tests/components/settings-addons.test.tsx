import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { AddonsSection } from '@/app/settings-addons';
import UpdateReady, { hiddenKey } from '@/app/update-ready';
import { updateKey } from '@/lib/updates.mjs';
import type { AddonRow } from '@/lib/addons.mjs';
import words from '@/lib/messages/areas/settings-addons.en.json';

const refresh = vi.fn(), replace = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh, replace, push: vi.fn(), prefetch: vi.fn() }) }));
const installAddon = vi.fn(), removeAddon = vi.fn(), updateAddon = vi.fn();
vi.mock('@/app/addons-actions', () => ({ installAddon: (...args: unknown[]) => installAddon(...args), readAddons: async () => ({}), updateAddon: (...args: unknown[]) => updateAddon(...args), removeAddon: (...args: unknown[]) => removeAddon(...args), deleteAddonData: vi.fn() }));
afterEach(() => { refresh.mockReset(); replace.mockReset(); installAddon.mockReset(); removeAddon.mockReset(); updateAddon.mockReset(); vi.unstubAllGlobals(); });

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
 const row = { addon: 'plan-board', on: true, removed: false, erasing: false, version: '0.11.0', state: 'done', changedAt: null } as unknown as AddonRow;
 removeAddon.mockResolvedValue({ outcome: 'addonActionFailed' });
 const screen = await render(<AddonsSection company="c-1" companyName="RS Learning" initial={[row]} available/>);
 const remove = screen.getByRole('button', { name: words.addonRemove, exact: true });
 const asked = screen.getByText(/^Removes Plan board for everyone in RS Learning\./);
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

// #4535: Update showed whatever was published, and a request that changed nothing said the version "is the newest".
const running = '0.10.0 (main 311e168)', published = '0.10.0 (main 2f437a0)';
const on = (state: string, more = {}) => ({ addon: 'plan-board', on: true, removed: false, erasing: false, version: running, state, changedAt: new Date().toISOString(), ...more }) as unknown as AddonRow;
const update = { version: 'main', date: '2026-12-20', entries: [], addon: `ghcr.io/x/y-plan-board:main@sha256:${'b'.repeat(64)}` };
// The check's answer, and the install owner's own read of the update beside it.
const checked = (addon: unknown, status = 200) => {
 const fetched = vi.fn(async (url: string) => String(url).startsWith('/api/addon-update') ? new Response(JSON.stringify({ addon }), { status })
  : String(url).startsWith('/api/update') ? new Response(JSON.stringify({ update, shipped: [] })) : new Response('{}', { status: 404 }));
 vi.stubGlobal('fetch', fetched);
 return fetched;
};
const drawn = async (row: AddonRow, more: { installOwner?: boolean, bySource?: boolean } = {}) => {
 const screen = await render(<AddonsSection company="c-1" companyName="RS Learning" initial={[row]} available installOwner {...more}/>);
 const button = (name: string) => screen.getByRole('button', { name, exact: true });
 return { screen, button, version: () => screen.container.querySelector<HTMLElement>('#addon-plan-board-version') };
};
const answered = (fetched: ReturnType<typeof checked>) => vi.waitFor(async () => { expect(fetched).toHaveBeenCalledWith('/api/addon-update?company=c-1', { cache: 'no-store' }); await Promise.all(fetched.mock.results.map(result => result.value)); });

test('with nothing newer published, the row says it is up to date and has no Update', async () => {
 checked({ version: running, changed: false });
 const { screen, button, version } = await drawn(on('idle'));
 await expect.element(version()).toHaveTextContent(`Version ${running} · Up to date`);
 await expect.element(screen.getByText(words.addonOnHere, { exact: true })).toBeVisible();
 await expect.element(button(words.addonUpdate)).not.toBeInTheDocument();
 await expect.element(button(words.addonRemove)).toBeVisible();
});

test('with a newer one published, the row names both versions, and Update opens the updates window, one hidden there too', async () => {
 checked({ version: published, changed: true });
 const person = 'p-1';
 localStorage.setItem(hiddenKey(person), updateKey(update));
 const screen = await render(<div className="gw"><UpdateReady person={person} installOwner/><AddonsSection company="c-1" companyName="RS Learning" initial={[on('current')]} available installOwner/></div>);
 try {
  await expect.element(screen.getByText(`Version ${running} → ${published}`, { exact: true })).toBeVisible();
  await expect.element(screen.getByText(words.addonComesWithUpdate, { exact: true })).toBeVisible();
  await expect.element(screen.getByRole('button', { name: /^Update ready/ })).not.toBeInTheDocument();
  await screen.getByRole('button', { name: words.addonUpdate, exact: true }).click();
  const dialog = screen.getByRole('dialog', { name: 'Updates' });
  await expect.element(dialog.getByRole('heading', { name: 'Update ready' })).toBeVisible();
  await expect.element(dialog.getByText('gtmworks update', { exact: true })).toBeVisible();
  expect(updateAddon, 'the Add-on is never updated alone').not.toHaveBeenCalled();
  // Closed, it stays hidden from the sidebar.
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(screen.getByRole('button', { name: /^Update ready/ })).not.toBeInTheDocument();
 } finally { localStorage.removeItem(hiddenKey(person)); }
});

test('a newer version whose name could not be read is said without a number', async () => {
 checked({ version: '', changed: true });
 const { button, version } = await drawn(on('idle'));
 await expect.element(version()).toHaveTextContent(`Version ${running} · Newer version available`);
 await expect.element(button(words.addonUpdate)).toBeVisible();
});

test('an Administrator who does not run the server sees both versions, who updates it, and no Update', async () => {
 checked({ version: published, changed: true });
 const { screen, button, version } = await drawn(on('idle'), { installOwner: false });
 await expect.element(version()).toHaveTextContent(`Version ${running} → ${published}`);
 await expect.element(screen.getByText(words.addonServerUpdates, { exact: true })).toBeVisible();
 await expect.element(button(words.addonUpdate)).not.toBeInTheDocument();
});

test.each([['refused', null, 502], ['unable to tell', null, 200]] as const)('a check that is %s leaves the version alone, never up to date, also after a request that changed nothing', async (_, addon, status) => {
 const fetched = checked(addon, status);
 const { screen, button, version } = await drawn(on('current'));
 await answered(fetched);
 await new Promise(resolve => setTimeout(resolve, 50));
 expect(version()?.textContent).toBe(`Version ${running}`);
 expect(screen.container.textContent).not.toMatch(/up to date|newest/i);
 await expect.element(button(words.addonUpdate)).not.toBeInTheDocument();
});

test('after a start that failed, the row says so and Try again asks the updater again', async () => {
 const fetched = checked({ version: published, changed: true });
 updateAddon.mockResolvedValue({ rows: [on('requested')] });
 const { screen, button, version } = await drawn(on('failed'));
 await answered(fetched);
 await expect.element(screen.getByText(words.addonFailed)).toBeVisible();
 expect(version()?.textContent).toBe(`Version ${running}`);
 await expect.element(button(words.addonUpdate)).not.toBeInTheDocument();
 await button('Try again').click();
 expect(updateAddon).toHaveBeenCalledWith('c-1', 'plan-board');
 await expect.element(screen.getByText(words.addonUpdateRequested)).toBeVisible();
 await expect.element(button('Try again')).not.toBeInTheDocument();
});

test('an install that runs from its source checks nothing, and its Update asks for the Add-on again', async () => {
 const fetched = checked({ version: running, changed: false });
 updateAddon.mockResolvedValue({ rows: [on('requested')] });
 const { button, version } = await drawn(on('idle'), { bySource: true });
 await button(words.addonUpdate).click();
 expect(updateAddon).toHaveBeenCalledWith('c-1', 'plan-board');
 expect(version()?.textContent).toBe(`Version ${running}`);
 expect(fetched).not.toHaveBeenCalled();
});

test.each([['requested', 'addonUpdateRequested'], ['working', 'addonUpdating']] as const)('while the updater has it %s, the row shows the progress and the version, with no Update', async (state, said) => {
 const fetched = checked({ version: published, changed: true });
 const { screen, button, version } = await drawn(on(state));
 await answered(fetched);
 await expect.element(screen.getByText(words[said], { exact: true })).toBeVisible();
 expect(version()?.textContent).toBe(`Version ${running}`);
 for (const name of [words.addonUpdate, 'Try again']) await expect.element(button(name)).not.toBeInTheDocument();
});
