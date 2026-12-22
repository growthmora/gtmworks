import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { CompanyProfile, type CompanyDetails } from '@/app/settings-company-profile';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }) }));

// ADR 0073: a value its reader cannot change is a fact, never a field to type in or a switch that does nothing. Settings ›
// Company drew an Administrator's fields for everyone and told the others under them that only an Administrator may.
const details: CompanyDetails = { shortName: 'copperleaf', website: '', description: 'A small-batch coffee roaster.', logo: null, ai: false };
const page = (owner: boolean) => <CompanyProfile company="10000000-0000-4000-8000-000000000001" companyName="Copperleaf Coffee" details={details} owner={owner}/>;

test('a Member who is not an Administrator reads the Company\'s details as facts, with nothing to type in or press', async () => {
 const screen = await render(page(false));
 for (const role of ['textbox', 'switch', 'button'] as const) expect(screen.getByRole(role).elements(), role).toHaveLength(0);
 const facts = Object.fromEntries([...document.querySelectorAll('[data-fact]')].map(fact => [fact.querySelector('.fact__l')?.textContent, fact.querySelector('.fact__v')?.textContent]));
 expect(facts).toEqual({ 'Short name': 'copperleaf', Website: '—', Description: 'A small-batch coffee roaster.', 'Company-wide AI': 'Off' });
});

test('an Administrator changes them in the same place', async () => {
 const screen = await render(page(true));
 await expect.element(screen.getByRole('textbox', { name: 'Short name' })).toHaveValue('copperleaf');
 await expect.element(screen.getByRole('switch', { name: 'Company-wide AI' })).toHaveAttribute('aria-checked', 'false');
 await expect.element(screen.getByRole('button', { name: 'Upload a logo' })).toBeVisible();
});
