import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import type { ComponentProps } from 'react';
import { SettingsChrome } from '@/app/settings-page-chrome';
import { BackupSection } from '@/app/settings-backup';
import { i18n } from '@/lib/i18n.mjs';
import { pickSection } from '@/lib/settings-sections.mjs';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

// #33: Settings › Backup is read-only. It says what a backup holds and leaves out, and shows the commands; only the
// copy button does anything. The server decides the install owner rule (#917; pickSection, tested in tests/settings-page).
const writeText = vi.fn<(text: string) => Promise<void>>();
beforeEach(async () => {
  await page.viewport(1440, 900);
  writeText.mockReset();
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
});
afterEach(() => { writeText.mockReset(); });

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'> & { replace?: boolean }) => <a {...Object.fromEntries(Object.entries(props).filter(([name]) => name !== 'replace'))}/> }));

const backup = () => render(<>
  <BackupSection t={i18n().t}/>
</>);

// The overlay as the server draws it for this Role and whether they are the install owner (#917).
const overlay = (role: string, installOwner = false) => {
  const section = pickSection('backup', role, installOwner);
  return render(<>
    <SettingsChrome t={i18n().t} slug="rs-learning" role={role} installOwner={installOwner} section={section}>
      {section === 'backup' ? <BackupSection t={i18n().t}/> : <p>{section}</p>}
    </SettingsChrome>
  </>);
};

test('the install owner sees Backup in Settings, whatever their Role; no one else does, and the server opens another section for them', async () => {
  // The install owner, as this Company's Owner, a Manager, a Contributor and a Viewer (#917): the flag alone.
  for (const role of ['owner', 'manager', 'contributor', 'viewer']) {
    const screen = await overlay(role, true);
    await expect.element(screen.getByRole('link', { name: 'Backups' })).toBeVisible();
    await expect.element(screen.getByRole('heading', { name: 'What a backup holds' })).toBeVisible();
    await screen.unmount();
  }

  // Everyone else, an Administrator of this Company who is not the install owner included.
  for (const role of ['owner', 'manager', 'contributor', 'viewer']) {
    expect(pickSection('backup', role)).not.toBe('backup');
    const screen = await overlay(role);
    expect(screen.getByRole('link', { name: 'Backups' }).elements()).toHaveLength(0);
    expect(screen.getByRole('heading', { name: 'What a backup holds' }).elements()).toHaveLength(0);
    await screen.unmount();
  }
});

test('the section says what a backup holds, what it leaves out, and the four commands', async () => {
  const screen = await backup();
  await expect.element(screen.getByRole('heading', { name: 'What a backup holds' })).toBeVisible();
  for (const text of [
    'Included', 'Not included',
    'The database', 'File storage', "The install's keys", '.env.install', "Every Company's Engine",
    "Every Company's work folder",
    "The model provider's account and keys outside the install", "The connected apps' own data", 'The Docker images',
    'The tool caches in a work folder',
    'Take a backup', 'gtmworks backup',
    'Restore a backup', 'gtmworks restore <archive>',
    'A restore goes into an empty install only.',
    'From a source checkout', 'sh scripts/install.sh backup', 'sh scripts/install.sh restore <archive>',
  ]) await expect.element(screen.getByText(text, { exact: true })).toBeVisible();
});

test('every command copies on one press, and copy is the only action in the section', async () => {
  const screen = await backup();
  // The head's explanation waits behind its "i" (#614); every other button copies a command.
  await expect.element(screen.getByRole('button', { name: 'More about Backups' })).toBeVisible();
  const buttons = screen.getByRole('button').elements().filter(button => !button.classList.contains('info__btn'));
  expect(buttons).toHaveLength(4);
  expect(buttons.map(button => button.getAttribute('aria-label'))).toEqual([
    'Copy the command gtmworks backup',
    'Copy the command gtmworks restore <archive>',
    'Copy the command sh scripts/install.sh backup',
    'Copy the command sh scripts/install.sh restore <archive>',
  ]);

  const first = screen.getByRole('button', { name: 'Copy the command gtmworks backup' });
  await first.click();
  expect(writeText).toHaveBeenCalledExactlyOnceWith('gtmworks backup');
  await expect.element(first).toHaveTextContent('Copied');

  const last = screen.getByRole('button', { name: 'Copy the command sh scripts/install.sh restore <archive>' });
  await last.click();
  expect(writeText).toHaveBeenLastCalledWith('sh scripts/install.sh restore <archive>');
});
