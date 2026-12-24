import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { CompanyProfile, type CompanyDetails } from '@/app/settings-company-profile';
import { CompanyName } from '@/app/settings-company-name';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }) }));

// ADR 0073: a value its reader cannot change is a fact, never a field to type in or a switch that does nothing. Settings ›
// Company drew an Administrator's fields for everyone and told the others under them that only an Administrator may.
const details: CompanyDetails = { shortName: 'copperleaf', website: '', description: 'A small-batch coffee roaster.', logo: null, ai: false };
const page = (owner: boolean) => <CompanyProfile company="10000000-0000-4000-8000-000000000001" companyName="Copperleaf Coffee" details={details} owner={owner}/>;

test('a Member who is not an Administrator reads the Company\'s details as facts, with nothing to type in or press', async () => {
 const screen = await render(page(false));
 for (const role of ['textbox', 'switch', 'button'] as const) expect(screen.getByRole(role).elements(), role).toHaveLength(0);
 const facts = Object.fromEntries([...document.querySelectorAll('[data-fact]')].map(fact => [fact.querySelector('.fact__l')?.textContent, fact.querySelector('.fact__v')?.textContent]));
 expect(facts).toEqual({ 'Short name': 'copperleaf', Website: '—', Description: 'A small-batch coffee roaster.', 'Plan board AI': 'Off' });
});

test('an Administrator changes them in the same place', async () => {
 const screen = await render(page(true));
 await expect.element(screen.getByRole('textbox', { name: 'Short name' })).toHaveValue('copperleaf');
 await expect.element(screen.getByRole('switch', { name: 'Plan board AI' })).toHaveAttribute('aria-checked', 'false');
 await expect.element(screen.getByRole('button', { name: 'Upload logo' })).toBeVisible();
});

// The browser's own words for a lost connection are no message of ours: read as one, they took the page to the error screen.
test('Company-wide AI pressed with no connection goes back and says so, and the page stays', async () => {
 vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
 try {
  const screen = await render(page(true));
  const ai = screen.getByRole('switch', { name: 'Plan board AI' });
  await ai.click();
  await expect.element(screen.getByRole('alert')).toBeVisible();
  await expect.element(ai).toHaveAttribute('aria-checked', 'false');
 } finally { vi.unstubAllGlobals(); }
});

// Two Administrators setting the Company up at once, each with the page open: saving all three fields wrote this page's old
// ones over what the other had just saved.
test('a save sends only what was edited here', async () => {
 const sent: unknown[] = [];
 vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return Response.json({ shortName: 'copperleaf', website: 'https://copperleaf.example.com', description: 'Written by a colleague.' }); }));
 try {
  const screen = await render(page(true));
  await screen.getByRole('textbox', { name: 'Website' }).fill('https://copperleaf.example.com');
  await screen.getByRole('button', { name: 'Save details' }).click();
  await expect.element(screen.getByRole('textbox', { name: 'Description' })).toHaveValue('Written by a colleague.');
  expect(sent).toEqual([{ company: '10000000-0000-4000-8000-000000000001', website: 'https://copperleaf.example.com' }]);
 } finally { vi.unstubAllGlobals(); }
});

test('a name that could not be saved is not called a wrong name', async () => {
 vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
 try {
  const screen = await render(<CompanyName company="10000000-0000-4000-8000-000000000001" name="Copperleaf Coffee"/>);
  await screen.getByRole('textbox').fill('Copperleaf');
  await screen.getByRole('button', { name: 'Save' }).click();
  await expect.element(screen.getByRole('alert')).toHaveTextContent('The name could not be saved. Try again.');
 } finally { vi.unstubAllGlobals(); }
});
