import { expect, test } from 'vitest';
import { render } from 'vitest-browser-react';
import { ReadOnlyNote } from '@/app/settings-overlay-parts';
import { LearningSection } from '@/app/settings-learning';
import { LanguageProvider } from '@/lib/i18n-client';
import { i18n, type Language } from '@/lib/i18n.mjs';
import { readOnlyNote } from '@/lib/settings-read-only.mjs';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

// #3404: a Contributor reading a section is told who changes it, from the section's own permission
// (lib/route-permissions.mjs): Company knowledge and the Members' Roles are the Managers' too, so their note names
// Administrators and Managers; the Company's name is an Administrator's alone, so its note names Administrators.
const drawn = async (language: Language, section: string) => {
  const screen = await render(<LanguageProvider language={language}><ReadOnlyNote text={i18n(language).t(readOnlyNote(section))}/></LanguageProvider>);
  const text = document.querySelector('.ro-note')?.textContent;
  await screen.unmount();
  return text;
};

test('Company knowledge, Members, Routines and Learning name Administrators and Managers; the Company and Providers name Administrators', async () => {
  for (const section of ['knowledge', 'members', 'routines', 'learning']) expect(await drawn('en', section), section).toBe('Administrators and Managers change this. You see it read only.');
  for (const section of ['company', 'models']) expect(await drawn('en', section), section).toBe('Administrators change this. You see it read only.');
  expect(await drawn('ar', 'knowledge')).toBe('ده بيغيّره الأدمنز والمديرين بس. انت شايفه قراءة بس.');
  expect(await drawn('ar', 'company')).toBe('ده بيغيّره الأدمنز بس. انت شايفه قراءة بس.');
});

test('no section a Manager changes says Administrator only', async () => {
  for (const section of ['knowledge', 'members']) expect(await drawn('en', section)).not.toMatch(/Administrators? (change this|only)\./);
});

test('Learning drawn for a Contributor names Administrators and Managers', async () => {
  const screen = await render(<LanguageProvider language="en"><LearningSection t={i18n('en').t} slug="rs" canManage={false} data={null} readOnly={readOnlyNote('learning')}/></LanguageProvider>);
  await expect.element(screen.getByText('Administrators and Managers change this. You see it read only.', { exact: true })).toBeVisible();
});
