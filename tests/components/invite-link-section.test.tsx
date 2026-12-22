import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { InviteLinkSection, type MakeLink } from '@/app/invite-link-section';
import { ToastHost } from '@/app/toast';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

// #950: the Administrator makes an Invite link on the Team page with the Person's name, a Role that is never
// Administrator and the Agents the Person will see; the full link is shown once, with a copy button and a confirmation.
const make = vi.fn<MakeLink>();
afterEach(() => { make.mockReset(); vi.unstubAllGlobals(); });
const link = `http://127.0.0.1:3000/join#code=${'c'.repeat(64)}`;
const agents = [{ id: 'a-2', name: 'Meta Ads' }, { id: 'a-3', name: 'SEO' }];
const show = () => render(<>
 <div className="gw"><div className="sov"><InviteLinkSection company="co-1" agents={agents} make={make}/></div></div><ToastHost/>
</>);

test('the form takes a name, a Role without Administrator and the Agents, and shows the made link once with a copy button', async () => {
 const copied: string[] = [];
 vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: async (text: string) => { copied.push(text); } } });
 make.mockResolvedValue({ link });
 const screen = await show();
 await screen.getByRole('button', { name: 'Make an invite link' }).click();
 await expect.poll(() => document.activeElement?.id).toBe('lnk-label');
 const role = document.getElementById('lnk-role') as HTMLSelectElement;
 expect([...role.options].map(option => option.value)).toEqual(['manager', 'contributor', 'viewer']);
 expect(role.value).toBe('contributor');
 // Nothing is made without a name.
 await screen.getByRole('button', { name: 'Make the link' }).click();
 await expect.element(screen.getByText('Write the person’s name, so you know whose link it is.')).toBeVisible();
 expect(make).not.toHaveBeenCalled();
 await userEvent.type(document.getElementById('lnk-label')!, 'Nour Salah');
 await userEvent.selectOptions(role, 'viewer');
 await screen.getByRole('switch', { name: 'SEO' }).click();
 await expect.element(screen.getByRole('switch', { name: 'SEO' })).toHaveAttribute('aria-checked', 'true');
 await expect.element(screen.getByRole('switch', { name: 'Meta Ads' })).toHaveAttribute('aria-checked', 'false');
 await expect.element(screen.getByText('The main agent is shown to everyone.')).toBeVisible();
 await screen.getByRole('button', { name: 'Make the link' }).click();
 expect(make).toHaveBeenCalledWith('Nour Salah', 'viewer', ['a-3']);
 // The link in full, read-only, and the copy button with the focus on it.
 await expect.element(screen.getByLabelText('Invite link for Nour Salah')).toHaveValue(link);
 await expect.poll(() => document.activeElement?.id).toBe('lnk-copy');
 await screen.getByRole('button', { name: 'Copy the link' }).click();
 expect(copied).toEqual([link]);
 await expect.element(screen.getByText('Link copied. Send it to Nour Salah any way you like.')).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Copied' })).toBeVisible();
 // Closing it keeps nothing: the link is gone from the page.
 await screen.getByRole('button', { name: 'Done' }).click();
 expect(document.body.textContent).not.toContain('c'.repeat(64));
 await expect.poll(() => document.activeElement?.id).toBe('lnk-toggle');
});

test('a refused make shows why and keeps the form', async () => {
 make.mockResolvedValue({ error: 'inviteLinkFailed' });
 const screen = await show();
 await screen.getByRole('button', { name: 'Make an invite link' }).click();
 await userEvent.type(document.getElementById('lnk-label')!, 'نور');
 await screen.getByRole('button', { name: 'Make the link' }).click();
 await expect.element(screen.getByText('Couldn’t make the link. Try again.')).toBeVisible();
 expect(document.getElementById('lnk-link')).toBeNull();
 await expect.element(screen.getByText('Agents they’ll see')).toBeVisible();
});

// #313, #953: the form that replaced the email invitation keeps the promise its test held (#257 removed the compared
// screens): on a phone its controls reach 44px under a finger, and its small controls keep their 22px size.
const tapArea = (node: Element) => {
 const own = node.getBoundingClientRect(), ring = getComputedStyle(node, '::before');
 const grow = ring.content === 'none' ? 0 : -(parseFloat(ring.top) || 0) - (parseFloat(ring.bottom) || 0);
 return { reach: own.height + Math.max(0, grow), seen: node.clientHeight };
};
test(`on a phone the Invite link form's controls reach 44px, and its small controls keep their 22px size`, async () => {
 await page.viewport(390, 900);
 const screen = await show();
 make.mockResolvedValue({ link });
 const closed = tapArea(document.getElementById('lnk-toggle')!);
 expect(closed.reach, '"Make an invite link" reaches 44px').toBeGreaterThanOrEqual(44);
 expect(closed.seen, '"Make an invite link" keeps at least 22px').toBeGreaterThanOrEqual(22);
 await screen.getByRole('button', { name: 'Make an invite link' }).click();
 const fields = [...document.querySelectorAll('.inv-sec .inv :is(input#lnk-label, select, button[type=submit])')];
 expect(fields).toHaveLength(3);
 for (const field of fields) {
  const area = tapArea(field);
  expect(area.reach, `${field.id || field.tagName} reaches 44px`).toBeGreaterThanOrEqual(44);
  expect(area.seen, `${field.id || field.tagName} keeps at least 22px`).toBeGreaterThanOrEqual(22);
 }
 const cancel = tapArea(document.querySelector('.inv-sec .dp-label .link-btn')!);
 expect(cancel.reach, 'Cancel reaches 44px').toBeGreaterThanOrEqual(44);
 expect(cancel.seen, 'Cancel keeps at least 22px').toBeGreaterThanOrEqual(22);
 await userEvent.type(document.getElementById('lnk-label')!, 'Nour Salah');
 await screen.getByRole('button', { name: 'Make the link' }).click();
 await expect.element(screen.getByLabelText('Invite link for Nour Salah')).toHaveValue(link);
 for (const control of [document.getElementById('lnk-link')!, document.getElementById('lnk-copy')!, document.querySelector('.inv-sec .dp-label .link-btn')!]) {
  const area = tapArea(control);
  expect(area.reach, `${control.id || control.textContent} reaches 44px`).toBeGreaterThanOrEqual(44);
  expect(area.seen, `${control.id || control.textContent} keeps at least 22px`).toBeGreaterThanOrEqual(22);
 }
});

// #3993: the inviter picks the Agents before making the link, at a phone's 390 and a computer's 1440.
// #3999: the form offers no email or note field.
for (const width of [390, 1440]) test(`the Agents choice comes before Make the link at ${width}px, with no email or note field`, async () => {
 await page.viewport(width, 900);
 const screen = await show();
 await screen.getByRole('button', { name: 'Make an invite link' }).click();
 expect(document.getElementById('lnk-email')).toBeNull();
 expect(document.getElementById('lnk-note')).toBeNull();
 expect(document.querySelector('.inv-sec form input[type="email"], .inv-sec form textarea')).toBeNull();
 const agents = document.querySelector('.inv-agents')!;
 const submit = screen.getByRole('button', { name: 'Make the link' }).element();
 await expect.element(screen.getByRole('button', { name: 'Make the link' })).toBeVisible();
 expect(agents.compareDocumentPosition(submit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 expect(agents.getBoundingClientRect().bottom).toBeLessThanOrEqual(submit.getBoundingClientRect().top + 1);
});

// #3993: a phone that supports the Web Share API offers Share beside Copy; Copy stays everywhere.
test('a phone that supports the Web Share API offers Share beside Copy, and Copy stays', async () => {
 const share = vi.fn(async () => ({}));
 const copied: string[] = [];
 vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: async (text: string) => { copied.push(text); } }, share });
 await page.viewport(390, 900);
 make.mockResolvedValue({ link });
 const screen = await show();
 await screen.getByRole('button', { name: 'Make an invite link' }).click();
 await userEvent.type(document.getElementById('lnk-label')!, 'Nour Salah');
 await screen.getByRole('button', { name: 'Make the link' }).click();
 await expect.element(screen.getByRole('button', { name: 'Share' })).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Copy the link' })).toBeVisible();
 await screen.getByRole('button', { name: 'Share' }).click();
 expect(share).toHaveBeenCalledWith({ title: 'Invite link for Nour Salah', url: link });
 await screen.getByRole('button', { name: 'Copy the link' }).click();
 expect(copied).toEqual([link]);
 for (const id of ['lnk-share', 'lnk-copy']) {
  const area = tapArea(document.getElementById(id)!);
  expect(area.reach, `${id} reaches 44px`).toBeGreaterThanOrEqual(44);
 }
});

test('without the Web Share API no Share button is drawn and Copy stays', async () => {
 const copied: string[] = [];
 vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: async (text: string) => { copied.push(text); } }, share: undefined });
 make.mockResolvedValue({ link });
 const screen = await show();
 await screen.getByRole('button', { name: 'Make an invite link' }).click();
 await userEvent.type(document.getElementById('lnk-label')!, 'Nour Salah');
 await screen.getByRole('button', { name: 'Make the link' }).click();
 await expect.element(screen.getByRole('button', { name: 'Copy the link' })).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Share' })).not.toBeInTheDocument();
 await screen.getByRole('button', { name: 'Copy the link' }).click();
 expect(copied).toEqual([link]);
});

// #3171: the page drawn again after a make (app/settings-redraw.ts) can answer with its tree drawn anew above the section,
// so React mounts a new section in the old one's place in the same commit. The link is shown only once: the new section
// still shows it, until Done. Another Company's section, or a section drawn later (the page left and opened again), shows none.
test('a made link stays shown when its section is drawn anew in the same place, and another Company\'s section or one drawn later shows none', async () => {
 make.mockResolvedValue({ link });
 const drawn = (key: string, company = 'co-1') => <><div className="gw"><div className="sov" key={key}><InviteLinkSection company={company} agents={agents} make={make}/></div></div><ToastHost/></>;
 const screen = await render(drawn('before'));
 await screen.getByRole('button', { name: 'Make an invite link' }).click();
 await userEvent.type(document.getElementById('lnk-label')!, 'Nour Salah');
 await screen.getByRole('button', { name: 'Make the link' }).click();
 await expect.element(screen.getByLabelText('Invite link for Nour Salah')).toHaveValue(link);
 const before = document.getElementById('lnk-link');
 // The page's redraw: a new section where the old one was.
 await screen.rerender(drawn('after'));
 await expect.element(screen.getByLabelText('Invite link for Nour Salah')).toHaveValue(link);
 expect(document.getElementById('lnk-link'), 'the section was drawn anew').not.toBe(before);
 await screen.getByRole('button', { name: 'Done' }).click();
 expect(document.body.textContent).not.toContain('c'.repeat(64));
 // Made again and left: a section drawn afterwards starts closed.
 await screen.getByRole('button', { name: 'Make an invite link' }).click();
 await userEvent.type(document.getElementById('lnk-label')!, 'Nour Salah');
 await screen.getByRole('button', { name: 'Make the link' }).click();
 await expect.element(screen.getByLabelText('Invite link for Nour Salah')).toHaveValue(link);
 // Another Company's section drawn in its place takes none of it.
 await screen.rerender(drawn('other', 'co-2'));
 await expect.element(screen.getByRole('button', { name: 'Make an invite link' })).toBeVisible();
 expect(document.body.textContent).not.toContain('c'.repeat(64));
 await screen.rerender(drawn('back'));
 await screen.getByRole('button', { name: 'Make an invite link' }).click();
 await userEvent.type(document.getElementById('lnk-label')!, 'Nour Salah');
 await screen.getByRole('button', { name: 'Make the link' }).click();
 await expect.element(screen.getByLabelText('Invite link for Nour Salah')).toHaveValue(link);
 screen.unmount();
 // The drop waits one task: the next one finds nothing carried.
 await new Promise(resolve => setTimeout(resolve, 0));
 const later = await render(drawn('later'));
 await expect.element(later.getByRole('button', { name: 'Make an invite link' })).toBeVisible();
 expect(document.body.textContent).not.toContain('c'.repeat(64));
});

// #3171: the focus on Copy is kept when the section is drawn anew.
test('a section drawn anew keeps the focus on Copy', async () => {
 const drawn = (key: string) => <><div className="gw"><div className="sov" key={key}><InviteLinkSection company="co-1" agents={agents} make={make}/></div></div><ToastHost/></>;
 make.mockResolvedValue({ link });
 const screen = await render(drawn('one'));
 await screen.getByRole('button', { name: 'Make an invite link' }).click();
 await userEvent.type(document.getElementById('lnk-label')!, 'Nour Salah');
 await screen.getByRole('button', { name: 'Make the link' }).click();
 await expect.poll(() => document.activeElement?.id).toBe('lnk-copy');
 const before = document.getElementById('lnk-copy');
 await screen.rerender(drawn('two'));
 await expect.element(screen.getByLabelText('Invite link for Nour Salah')).toHaveValue(link);
 expect(document.getElementById('lnk-copy')).not.toBe(before);
 await expect.poll(() => document.activeElement?.id).toBe('lnk-copy');
});

// #3171: a second section of the same Company drawn beside one still showing a link (Members reached again with the Team
// dialog open) takes none of it.
test('a second section drawn beside one still showing a made link shows none', async () => {
 make.mockResolvedValue({ link });
 const both = (second: boolean) => <><div className="gw"><div className="sov"><InviteLinkSection company="co-1" agents={agents} make={make}/></div>
  {second && <div className="sov" id="second"><InviteLinkSection company="co-1" agents={agents} make={make}/></div>}</div><ToastHost/></>;
 const screen = await render(both(false));
 await screen.getByRole('button', { name: 'Make an invite link' }).click();
 await userEvent.type(document.getElementById('lnk-label')!, 'Nour Salah');
 await screen.getByRole('button', { name: 'Make the link' }).click();
 await expect.element(screen.getByLabelText('Invite link for Nour Salah')).toHaveValue(link);
 await screen.rerender(both(true));
 await expect.element(screen.getByLabelText('Invite link for Nour Salah')).toHaveValue(link);
 expect(document.getElementById('second')!.textContent).not.toContain('c'.repeat(64));
 expect(document.getElementById('second')!.querySelector('.inv-open')).not.toBeNull();
});
