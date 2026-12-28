import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { AddMemberSection, type AddMember } from '@/app/add-member-section';
import { ToastHost } from '@/app/toast';
import { CompanyHere } from '@/app/company-here';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/' }));

// #952: an Administrator adds a Person who is a Member of another Company they administer, from the Team page, with the
// Person and their Company, a Role that is never Administrator and the Agents they will see; no link is made.
const add = vi.fn<AddMember>();
afterEach(() => { add.mockReset(); });
const people = [{ person_id: 'p-1', name: 'Nour Salah', company: 'Aleem' }, { person_id: 'p-2', name: 'Mona', company: 'R&S Consultations' }];
const agents = [{ id: 'a-2', name: 'Meta Ads' }, { id: 'a-3', name: 'SEO' }];
const show = () => render(<>
 <div className="gw"><div className="sov"><AddMemberSection people={people} agents={agents} add={add}/></div></div><ToastHost/>
</>);

test('the form offers the People with their Company, a Role without Administrator and the Agents, and adds with no link', async () => {
 add.mockResolvedValue({});
 const screen = await show();
 await screen.getByRole('button', { name: 'Add someone from another company' }).click();
 await expect.poll(() => document.activeElement?.id).toBe('addm-person');
 const person = document.getElementById('addm-person') as HTMLSelectElement;
 expect([...person.options].map(option => option.text)).toEqual(['Nour Salah · Aleem', 'Mona · R&S Consultations']);
 const role = document.getElementById('addm-role') as HTMLSelectElement;
 expect([...role.options].map(option => option.value)).toEqual(['manager', 'contributor', 'viewer']);
 expect(role.value).toBe('contributor');
 await userEvent.selectOptions(person, 'p-2');
 await userEvent.selectOptions(role, 'viewer');
 await screen.getByRole('switch', { name: 'Mona · SEO' }).click();
 await expect.element(screen.getByRole('switch', { name: 'Mona · SEO' })).toHaveAttribute('aria-checked', 'true');
 await screen.getByRole('button', { name: 'Add member' }).click();
 expect(add).toHaveBeenCalledWith('p-2', 'viewer', ['a-3']);
 await expect.element(screen.getByText('Mona was added to the team.')).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Add someone from another company' })).toBeVisible();
});

test('a refused add shows why and keeps the form', async () => {
 add.mockResolvedValue({ error: 'addMemberAlready' });
 const screen = await show();
 await screen.getByRole('button', { name: 'Add someone from another company' }).click();
 await screen.getByRole('button', { name: 'Add member' }).click();
 await expect.element(screen.getByText('They’re already a member of this company.')).toBeVisible();
 expect(document.getElementById('addm-person')).not.toBeNull();
});

// #5463: the list says the Company each comes from, so the form's heading says the one they join.
test('the open form names the Company the Person joins, one written in Arabic or with & too, and the closed button does not', async () => {
 for (const company of ['R&S Consultations', 'شركة الأمل']) {
  const screen = await render(<CompanyHere name={company}><div className="gw"><div className="sov"><AddMemberSection people={people} agents={agents} add={add}/></div></div></CompanyHere>);
  await screen.getByRole('button', { name: 'Add someone from another company', exact: true }).click();
  const heading = screen.getByRole('heading').element();
  await expect.poll(() => heading.querySelector('span')?.textContent).toBe(`Add someone from another company to ${company}`);
  expect(heading.querySelector('bdi')?.textContent).toBe(company);
  await screen.unmount();
 }
});

// The list's arrow is drawn on the right, so a name written in Arabic is not turned to start under it (#5463).
test('a Person whose name is written in Arabic is read clear of the list’s arrow', async () => {
 const screen = await render(<div className="gw"><div className="sov"><AddMemberSection people={[{ person_id: 'p-3', name: 'منى', company: 'RS Learning' }]} agents={agents} add={add}/></div></div>);
 await screen.getByRole('button', { name: 'Add someone from another company' }).click();
 const person = document.getElementById('addm-person') as HTMLSelectElement;
 expect(person.options[0].text).toBe('منى · RS Learning');
 expect(getComputedStyle(person).direction).toBe('ltr');
});
