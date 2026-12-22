import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { SidebarCompanyMenu } from '@/components/paperclip/SidebarCompanyMenu';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }) }));

// The Company's logo, uploaded in Settings › Company, stands in the rail's square where its first letter was (#4086). A
// Company with none keeps the letter, and another Company's logo is never drawn for the one shown.
const company = '10000000-0000-4000-8000-000000000001', other = '10000000-0000-4000-8000-000000000002';
const rail = (logo: string | null) => <SidebarCompanyMenu rail slug="copperleaf" section="chat" initial="C"
 companies={[{ id: company, slug: 'copperleaf', name: 'Copperleaf Coffee', logo }, { id: other, slug: 'rs', name: 'RS Learning', logo: `${other}/${'b'.repeat(32)}.png` }]}/>;

test('the rail shows the Company\'s own logo, and its first letter while it has none', async () => {
 const screen = await render(rail(null));
 const square = screen.getByRole('button', { name: 'Choose company' });
 await expect.element(square).toHaveTextContent('C');
 expect(square.element().querySelector('img')).toBeNull();
 await screen.rerender(rail(`${company}/${'a'.repeat(32)}.png`));
 expect(square.element().querySelector('img')?.getAttribute('src')).toBe(`/api/company-logo?company=${company}&v=${'a'.repeat(32)}.png`);
 await expect.element(square).toHaveTextContent('');
});
