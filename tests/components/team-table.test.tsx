import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { TeamTable, type CancelLink, type ChangeMember, type SaveSwitch, type TeamLink } from '@/app/team-table';
import type { MakePasswordLink } from '@/app/password-link-section';
import { i18n } from '@/lib/i18n.mjs';
import { roleDescription } from '@/lib/member-roles.mjs';
import { openRows } from './open-rows';
import { ToastHost } from '@/app/toast';

const refresh = vi.hoisted(() => ({ calls: 0 }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: () => { refresh.calls += 1; }, replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/work/kanban' }));

// #187: the Team table's switches. The main Agent is shown to all, so one switch stands beside it for the other Agent.
const agents = [{ id: 'a-1', connection_id: 'c-1', name: 'Lead', is_default: true }, { id: 'a-2', connection_id: 'c-2', name: 'Meta Ads', is_default: false }];
const save = vi.fn<SaveSwitch>(async () => '');
const table = (allowed: string[]) => <>
 <TeamTable company="co-1" members={[{ person_id: 'p-1', role: 'contributor', people: { name: 'Nour' } }]} ended={[]} agents={agents}
  allowed={new Set(allowed)} userId="p-0" owner={false} save={save}/>
</>;
const switchOf = () => document.querySelector<HTMLButtonElement>('.switch')!;

test('a switch shows the access the table was read with again, not the value it first drew', async () => {
 const screen = await render(table([]));
 expect(switchOf().getAttribute('aria-checked')).toBe('false');
 // The dialog read the table again (after a link was made, or a refresh) and this Member now sees the Agent.
 await screen.rerender(table(['p-1:a-2']));
 await expect.poll(() => switchOf().getAttribute('aria-checked')).toBe('true');
 // And back off again.
 await screen.rerender(table([]));
 await expect.poll(() => switchOf().getAttribute('aria-checked')).toBe('false');
});

// #1406: a save that cannot reach the server (a lost connection) throws instead of answering. The switch turns back and
// says in its own line that nothing was saved, and the table stays where it was.
test('a switch whose save cannot be sent turns back and says so, keeping the table', async () => {
 const offline = vi.fn<SaveSwitch>(async () => { throw new TypeError('Failed to fetch'); });
 const screen = await render(<>
  <TeamTable company="co-1" members={[{ person_id: 'p-1', role: 'contributor', people: { name: 'Nour' } }]} ended={[]} agents={agents}
   allowed={new Set()} userId="p-0" owner={false} save={offline}/>
 </>);
 await openRows();
 await screen.getByRole('switch', { name: 'Nour · Meta Ads' }).click();
 expect(offline).toHaveBeenCalledWith('co-1', 'p-1', 'a-2', true);
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Not saved: no connection. Try again.');
 await expect.poll(() => switchOf().getAttribute('aria-checked')).toBe('false');
 await expect.element(screen.getByRole('switch', { name: 'Nour · Meta Ads' })).toBeEnabled();
});

test('a switch whose save throws for another reason turns back with the refusal line, not no connection', async () => {
 const broken = vi.fn<SaveSwitch>(async () => { throw new Error('An error occurred in the Server Components render.'); });
 const screen = await render(<>
  <TeamTable company="co-1" members={[{ person_id: 'p-1', role: 'contributor', people: { name: 'Nour' } }]} ended={[]} agents={agents}
   allowed={new Set()} userId="p-0" owner={false} save={broken}/>
 </>);
 await openRows();
 await screen.getByRole('switch', { name: 'Nour · Meta Ads' }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Couldn’t change who sees this agent. Try again.');
 await expect.poll(() => switchOf().getAttribute('aria-checked')).toBe('false');
});

// #902: the Role that can do everything reads Administrator in the Team table and the role's description; the old
// name, Owner, is nowhere.
for (const [name, seesAll, description] of [
 ['Administrator', 'Administrators see every agent', 'Sees every Agent, approves everything, and alone approves model or tool changes.'],
] as const) test(`the Team table and the Invite link form name the Role ${name}`, async () => {
 const screen = await render(<>
  <TeamTable company="co-1" members={[{ person_id: 'p-0', role: 'owner', people: { name: 'Omar' } }, { person_id: 'p-1', role: 'contributor', people: { name: 'Nour' } }]} ended={[]} agents={agents}
   allowed={new Set()} userId="p-0" owner={true} save={save}/>
 </>);
 await openRows();
 const omar = screen.getByRole('row').filter({ hasText: 'Omar' });
 await expect.element(omar.getByText(name, { exact: true })).toBeVisible();
 await expect.element(omar.getByText(seesAll, { exact: true })).toBeVisible();
 expect(i18n().t(roleDescription.owner)).toBe(description);
 expect(document.body.textContent).not.toMatch(/Owner/);
});

// #951: an Administrator sees each Invite link still waiting for its Person with its label, Role, maker and end; Cancel
// stops it and it leaves the table, and a refusal says why and keeps it.
const link:TeamLink={id:'l-1',label:'Nour Salah',role:'viewer',made_by_name:'Omar',ends_at:'2026-12-04T10:00:00+00:00',agents:['SEO']};
const tableWithLinks = (cancelLink:CancelLink, links:TeamLink[] = [link]) => <><ToastHost/>
 <TeamTable company="co-1" members={[]} ended={[]} links={links} agents={agents}
  allowed={new Set()} userId="p-0" owner={true} save={save} cancelLink={cancelLink}/>
</>;

test('a pending Invite link shows its label, Role, maker and end, and Cancel stops it and takes it away', async () => {
 const cancelLink=vi.fn<CancelLink>(async () => ({outcome:'cancelled'}));
 const screen=await render(tableWithLinks(cancelLink));
 const row=screen.getByRole('row').filter({hasText:'Nour Salah'});
 await expect.element(row.getByText('Viewer · Agents: SEO · Ends Dec 4')).toBeVisible();
 await expect.element(screen.getByRole('row', {name:'Invite links · Made by Omar'})).toBeVisible();
 await screen.getByRole('button', {name:'Cancel Nour Salah’s invite link'}).click();
 expect(cancelLink).toHaveBeenCalledWith('l-1');
 await expect.element(screen.getByText('The invite link for Nour Salah was cancelled.')).toBeVisible();
 await screen.rerender(tableWithLinks(cancelLink, []));
 await expect.element(screen.getByText('Nour Salah')).not.toBeInTheDocument();
});

test('a cancelled link leaves the keyboard on the next waiting link\u2019s Cancel', async () => {
 const cancelLink=vi.fn<CancelLink>(async () => ({outcome:'cancelled'}));
 const next={...link,id:'l-2',label:'Karim Adel'};
 const screen=await render(tableWithLinks(cancelLink,[link,next]));
 (screen.getByRole('button', {name:'Cancel Nour Salah\u2019s invite link'}).element() as HTMLElement).focus();
 await userEvent.keyboard('{Enter}');
 await expect.element(screen.getByText('The invite link for Nour Salah was cancelled.')).toBeVisible();
 await screen.rerender(tableWithLinks(cancelLink,[next]));
 await expect.element(screen.getByRole('button', {name:'Cancel Karim Adel\u2019s invite link'})).toHaveFocus();
});

test('the last waiting link cancelled leaves the keyboard on the button that makes one, never on a member\u2019s Password link', async () => {
 const cancelLink=vi.fn<CancelLink>(async () => ({outcome:'cancelled'}));
 const drawn=(links:TeamLink[])=><><ToastHost/>
  <TeamTable company="co-1" members={[{ person_id:'p-1', role:'contributor', people:{ name:'Vera' } }]} ended={[]} links={links} agents={agents} allowed={new Set()}
   userId="p-0" owner={true} save={save} cancelLink={cancelLink} makePasswordLink={vi.fn<MakePasswordLink>()} makeLink={vi.fn()}/></>;
 const screen=await render(drawn([link]));
 (screen.getByRole('button', {name:'Cancel Nour Salah\u2019s invite link'}).element() as HTMLElement).focus();
 await userEvent.keyboard('{Enter}');
 await expect.element(screen.getByText('The invite link for Nour Salah was cancelled.')).toBeVisible();
 await screen.rerender(drawn([]));
 await expect.element(screen.getByRole('button', {name:'Make an invite link'})).toHaveFocus();
});

// #4462: what is the same on every row is said once above them; who made a link goes back on its row when they differ.
test('links made by two Administrators each say who made them, and the heading names neither', async () => {
 const screen=await render(tableWithLinks(async () => ({outcome:'cancelled'}), [link, {...link,id:'l-2',label:'Karim Adel',made_by_name:'Mona'}]));
 await expect.element(screen.getByRole('row', {name:'Invite links', exact:true})).toBeVisible();
 await expect.element(screen.getByText('Viewer · Agents: SEO · Made by Omar · Ends Dec 4')).toBeVisible();
 await expect.element(screen.getByText('Viewer · Agents: SEO · Made by Mona · Ends Dec 4')).toBeVisible();
});

test('a cancel the database refuses says why and keeps the link in the table', async () => {
 const screen=await render(tableWithLinks(async () => ({error:'inviteLinkCancelFailed'})));
 await screen.getByRole('button', {name:'Cancel Nour Salah’s invite link'}).click();
 await expect.element(screen.getByText('Couldn’t cancel the link. Try again.')).toBeVisible();
 await expect.element(screen.getByText('Nour Salah')).toBeVisible();
});

// #3401: a press on a row the table had not redrawn yet, for a link its Person already joined with or one already ended,
// says so and never that it was cancelled.
test('Cancel on a link already used says its Person already joined, and never that it was cancelled', async () => {
 const screen=await render(tableWithLinks(async () => ({outcome:'used',name:'Salma (test)'})));
 await screen.getByRole('button', {name:'Cancel Nour Salah’s invite link'}).click();
 await expect.element(screen.getByText('Salma (test) already joined with this link.')).toBeVisible();
 expect(document.body.textContent).not.toContain('was cancelled');
});

test('Cancel on a link already ended says it had already ended, and never that it was cancelled', async () => {
 const screen=await render(tableWithLinks(async () => ({outcome:'ended'})));
 await screen.getByRole('button', {name:'Cancel Nour Salah’s invite link'}).click();
 await expect.element(screen.getByText('This link had already ended.')).toBeVisible();
 expect(document.body.textContent).not.toContain('was cancelled');
});

// #954: a password link per Member. An Administrator sees it on every other Member's row, a Manager on every row but
// an Administrator's, and nobody on their own. The made link is shown once below the table; a refusal stays on the row.
const people = [{ person_id: 'p-0', role: 'owner', people: { name: 'Omar' } }, { person_id: 'p-2', role: 'manager', people: { name: 'Mona' } }, { person_id: 'p-1', role: 'contributor', people: { name: 'Nour' } }];
const tableWithPasswords = (userId: string, owner: boolean, makePasswordLink: MakePasswordLink) => <>
 <TeamTable company="co-1" members={people} ended={[]} agents={agents} allowed={new Set()} userId={userId} owner={owner}
  save={save} makePasswordLink={makePasswordLink}/>
</>;

test('an Administrator makes a password link for another Member and sees it once to copy', async () => {
 const make = vi.fn<MakePasswordLink>(async () => ({ link: 'https://app.example.test/password#code=abc' }));
 const screen = await render(tableWithPasswords('p-0', true, make));
 await openRows();
 expect(document.querySelector('[aria-label="Make a password link for Omar"]')).toBeNull();
 await expect.element(screen.getByRole('button', { name: 'Make a password link for Mona' })).toBeVisible();
 await screen.getByRole('button', { name: 'Make a password link for Nour' }).click();
 expect(make).toHaveBeenCalledWith('p-1');
 await expect.element(screen.getByRole('heading', { name: /^Password link for Nour/ })).toBeVisible();
 await expect.element(screen.getByRole('textbox')).toHaveValue('https://app.example.test/password#code=abc');
 await expect.element(screen.getByText('Works once, for 24 hours. Shown only now; a newer link replaces it.')).toBeVisible();
 await screen.getByRole('button', { name: 'Done' }).click();
 expect(document.querySelector('#pwl-link')).toBeNull();
});

test('a Manager gets no password link for an Administrator, and a refusal says why on the row', async () => {
 const make = vi.fn<MakePasswordLink>(async () => ({ error: 'passwordLinkNotAllowed' }));
 const screen = await render(tableWithPasswords('p-2', false, make));
 await openRows();
 expect(document.querySelector('[aria-label="Make a password link for Omar"]')).toBeNull();
 expect(document.querySelector('[aria-label="Make a password link for Mona"]')).toBeNull();
 await screen.getByRole('button', { name: 'Make a password link for Nour' }).click();
 await expect.element(screen.getByRole('row').filter({ hasText: 'Nour' }).getByRole('alert')).toHaveTextContent('You can’t make this link: it opens every Company they’re in, so it takes an Administrator of each one, or a Manager where they aren’t an Administrator.');
 expect(document.querySelector('#pwl-link')).toBeNull();
});

// #953: an email invitation left pending at the release is ended by the migration and shows as ended; no switch is drawn
// for it and it cannot be claimed, so the Administrator makes the person an Invite link instead.
test('an ended email invitation shows the name made from its email, its Role and "Email invite ended", with no switch', async () => {
 const screen=await render(<>
  <TeamTable company="co-1" members={[]} ended={[{id:'i-1',email:'nour.salah@example.test',role:'viewer'}]} agents={agents}
   allowed={new Set()} userId="p-0" owner={true} save={save}/>
 </>);
 const row=screen.getByRole('row').filter({hasText:'Nour'});
 await expect.element(row.getByText('Viewer · nour.salah@example.test')).toBeVisible();
 await expect.element(screen.getByRole('row', {name:'Email invite ended'})).toBeVisible();
 expect(document.querySelector('.switch')).toBeNull();
});

// #1351: a Member's Role and their removal on their row, offered as guard_member allows (#774): an Administrator on every
// row, Administrator among the Roles; a Manager on no Administrator's row, not on their own, and never Administrator.
const tableWithChanges = (userId: string, owner: boolean, change: ChangeMember) => <><ToastHost/>
 <TeamTable company="co-1" members={people} ended={[]} agents={agents} allowed={new Set()} userId={userId} owner={owner} save={save} change={change}/>
</>;
const roleSelect = (name: string) => document.querySelector<HTMLSelectElement>(`select[aria-label="Member role · ${name}"]`);
const optionsOf = (name: string) => Array.from(roleSelect(name)!.options).map(option => option.value);

test('an Administrator changes any Member\'s Role, Administrator among them, and sees it saved', async () => {
 const change = vi.fn<ChangeMember>(async () => '');
 const screen = await render(tableWithChanges('p-0', true, change));
 await openRows();
 for (const name of ['Omar', 'Mona', 'Nour']) expect(optionsOf(name)).toEqual(['owner', 'manager', 'contributor', 'viewer']);
 const save = screen.getByRole('button', { name: 'Save · Nour' });
 await expect.element(save).toBeDisabled();
 await screen.getByRole('combobox', { name: 'Member role · Nour' }).selectOptions('owner');
 await save.click();
 expect(change).toHaveBeenCalledWith('p-1', { op: 'update', role: 'owner', from: 'contributor' });
 await expect.element(screen.getByText('Nour is now Administrator')).toBeVisible();
});

test('a Manager is offered no change on an Administrator\'s row or their own, and no Administrator Role', async () => {
 const screen = await render(tableWithChanges('p-2', false, vi.fn<ChangeMember>(async () => '')));
 await openRows();
 expect(roleSelect('Omar')).toBeNull();
 expect(roleSelect('Mona')).toBeNull();
 expect(document.querySelector('[aria-label="Remove · Omar"], [aria-label="Remove · Mona"]')).toBeNull();
 expect(optionsOf('Nour')).toEqual(['manager', 'contributor', 'viewer']);
 await expect.element(screen.getByRole('button', { name: 'Remove · Nour' })).toBeVisible();
});

test('Remove asks first in a line that names the Member, and Cancel removes nobody', async () => {
 const change = vi.fn<ChangeMember>(async () => '');
 const screen = await render(tableWithChanges('p-0', true, change));
 await openRows();
 await screen.getByRole('button', { name: 'Remove · Nour' }).click();
 const ask = screen.getByRole('group', { name: 'Remove Nour' });
 await expect.element(ask.getByText('Remove Nour? They lose access to this Company at once. The Activity log keeps their name.')).toBeVisible();
 await expect.element(ask.getByRole('button', { name: 'Cancel' })).toHaveFocus();
 await ask.getByRole('button', { name: 'Cancel' }).click();
 expect(change).not.toHaveBeenCalled();
 await expect.element(screen.getByRole('button', { name: 'Remove · Nour' })).toHaveFocus();
 await screen.getByRole('button', { name: 'Remove · Nour' }).click();
 await screen.getByRole('button', { name: 'Remove Nour', exact: true }).click();
 expect(change).toHaveBeenCalledWith('p-1', { op: 'remove' });
 await expect.element(screen.getByText('Nour was removed from the team')).toBeVisible();
});

test('a change the database refuses says why on the row: the last Administrator stays', async () => {
 const screen = await render(tableWithChanges('p-0', true, async () => 'theLastOwnerCannotBeRemovedOrHave'));
 await openRows();
 await screen.getByRole('button', { name: 'Remove · Omar' }).click();
 await screen.getByRole('button', { name: 'Remove Omar', exact: true }).click();
 await expect.element(screen.getByRole('row').filter({ hasText: 'Omar' }).getByRole('alert')).toHaveTextContent('The last Administrator can’t be removed or given another Role.');
});

// #3465: a Manager's own row draws which Agents they see as words, no switch, as an Administrator's row does: one tap no
// longer hides an Agent from themselves.
test('a Manager\'s own row shows its Agents as words, with no switch; another Member\'s row keeps its switch', async () => {
 const screen = await render(<>
  <TeamTable company="co-1" members={people} ended={[]} agents={[...agents, { id: 'a-3', connection_id: 'c-3', name: 'Writer', is_default: false }]}
   allowed={new Set(['p-2:a-2'])} userId="p-2" owner={false} save={save}/>
 </>);
 await openRows();
 const mona = screen.getByRole('row').filter({ hasText: 'Mona' });
 await expect.element(mona.getByText('Shown', { exact: true })).toBeVisible();
 await expect.element(mona.getByText('Hidden', { exact: true })).toBeVisible();
 expect(mona.getByRole('switch').query()).toBeNull();
 await expect.element(screen.getByRole('switch', { name: 'Nour · Meta Ads' })).toBeVisible();
});

// #3465: a refusal on a stale row says what happened, names the Member and draws the table again; a lost connection says
// there is no connection, not "check permissions".
for (const [answer, line] of [
 ['memberGone', 'Nour is no longer in the team. The list is up to date now.'],
 ['memberNotAllowedNow', 'Your Role no longer lets you change Nour. Ask an Administrator.'],
 ['memberRowChanged', 'Nour was changed meanwhile. The list is up to date now.'],
] as const) test(`a Save, a switch and a password link answered ${answer} each say so and draw the table again`, async () => {
 const make = vi.fn<MakePasswordLink>(async () => ({ error: answer }));
 const screen = await render(<><ToastHost/>
  <TeamTable company="co-1" members={people} ended={[]} agents={agents} allowed={new Set()} userId="p-0" owner={true}
   save={async () => answer} change={async () => answer} makePasswordLink={make}/>
 </>);
 await openRows();
 for (const press of [
  async () => { await screen.getByRole('combobox', { name: 'Member role · Nour' }).selectOptions('viewer'); await screen.getByRole('button', { name: 'Save · Nour' }).click(); },
  () => screen.getByRole('switch', { name: 'Nour · Meta Ads' }).click(),
  () => screen.getByRole('button', { name: 'Make a password link for Nour' }).click(),
 ]) {
  const before = refresh.calls;
  await press();
  await expect.element(screen.getByText(line).last()).toBeVisible();
  await expect.poll(() => refresh.calls).toBeGreaterThan(before);
 }
 expect(screen.getByRole('row').filter({ hasText: 'Nour' }).getByRole('alert').query()).toBeNull();
});

test('a Save that cannot be sent says there is no connection', async () => {
 const offline = await render(tableWithChanges('p-0', true, async () => { throw new TypeError('Failed to fetch'); }));
 await openRows();
 await offline.getByRole('combobox', { name: 'Member role · Nour' }).selectOptions('viewer');
 await offline.getByRole('button', { name: 'Save · Nour' }).click();
 await expect.element(offline.getByRole('row').filter({ hasText: 'Nour' }).getByRole('alert')).toHaveTextContent('Not saved: no connection. Try again.');
});

test('a Save refused for another reason says to try again, naming the Member', async () => {
 const refused = await render(tableWithChanges('p-0', true, async () => 'memberChangeFailed'));
 await openRows();
 await refused.getByRole('combobox', { name: 'Member role · Nour' }).selectOptions('viewer');
 await refused.getByRole('button', { name: 'Save · Nour' }).click();
 await expect.element(refused.getByRole('row').filter({ hasText: 'Nour' }).getByRole('alert')).toHaveTextContent('Couldn’t save the change for Nour. Try again.');
});

// #3427: the Members table's search, sort and filter: by name or Role, with Role as a filter.
test('Members are searched by name or Role, sorted by name or Role, and filtered by Role', async () => {
 const screen = await render(tableWithChanges('p-0', true, async () => ''));
 const names = () => [...screen.container.querySelectorAll('tr.ta-member:not([hidden]) .ta-name bdi')].map(name => name.textContent);
 await expect.poll(names).toEqual(['Mona', 'Nour', 'Omar']);
 await screen.getByRole('searchbox', { name: 'Search members' }).fill('man');
 await expect.poll(names).toEqual(['Mona']);
 await expect.element(screen.getByRole('status').filter({ hasText: 'shown' })).toHaveTextContent('1 of 3 shown');
 await screen.getByRole('searchbox', { name: 'Search members' }).fill('');
 await screen.getByRole('button', { name: 'Sort: Name' }).click();
 await screen.getByRole('menuitemradio', { name: 'Role' }).click();
 await expect.poll(names).toEqual(['Omar', 'Mona', 'Nour']);
 await expect.element(screen.getByRole('button', { name: 'Sort: Role' })).toHaveFocus();
 await screen.getByRole('button', { name: 'Filter: All' }).click();
 await expect.element(screen.getByRole('menu', { name: 'Filter' })).toBeVisible();
 await screen.getByRole('menuitemradio', { name: 'Contributor' }).click();
 await expect.poll(names).toEqual(['Nour']);
 await screen.getByRole('searchbox', { name: 'Search members' }).fill('Omar');
 await expect.element(screen.getByText('Nothing matches.')).toBeVisible();
 await screen.getByRole('button', { name: 'Clear', exact: true }).click();
 await expect.poll(names).toEqual(['Omar', 'Mona', 'Nour']);
 await expect.element(screen.getByRole('searchbox', { name: 'Search members' })).toHaveFocus();
});

// #3485: a switch or a Role's Save pressed with the keyboard keeps the focus while its save runs, instead of the page
// taking it (the disabled attribute would): the save is held open, a second press does nothing, and the focus stays.
const held = <T,>() => { let finish!: (answer: T) => void; const saving = new Promise<T>(resolve => { finish = resolve; }); return { saving, finish }; };
test('an Agent switch pressed with Space keeps the focus while its save runs and after', async () => {
 const open = held<string>();
 const slow = vi.fn<SaveSwitch>(() => open.saving);
 const screen = await render(<><ToastHost/>
  <TeamTable company="co-1" members={[{ person_id: 'p-1', role: 'contributor', people: { name: 'Nour' } }]} ended={[]} agents={agents}
   allowed={new Set()} userId="p-0" owner={false} save={slow}/>
 </>);
 await openRows();
 const toggle = screen.getByRole('switch', { name: 'Nour · Meta Ads' });
 (toggle.element() as HTMLElement).focus();
 await userEvent.keyboard(' ');
 await expect.element(toggle).toHaveAttribute('aria-disabled', 'true');
 expect(document.activeElement).toBe(toggle.element());
 await userEvent.keyboard(' ');
 expect(slow).toHaveBeenCalledOnce();
 open.finish('');
 await expect.element(toggle).not.toHaveAttribute('aria-disabled');
 expect(toggle.element().getAttribute('aria-checked')).toBe('true');
 expect(document.activeElement).toBe(toggle.element());
});

test('a Role\'s Save pressed with Enter keeps the focus while it saves, then gives it to the row\'s Role select, also once the row is drawn anew', async () => {
 const open = held<Awaited<ReturnType<ChangeMember>>>();
 const change = vi.fn<ChangeMember>(() => open.saving);
 const members = (role: string) => [{ person_id: 'p-1', role, people: { name: 'Nour' } }];
 const draw = (role: string) => <><ToastHost/>
  <TeamTable company="co-1" members={members(role)} ended={[]} agents={agents} allowed={new Set()} userId="p-0" owner save={save} change={change}/>
 </>;
 const screen = await render(draw('contributor'));
 await openRows();
 await screen.getByRole('combobox', { name: 'Member role · Nour' }).selectOptions('viewer');
 const saveButton = screen.getByRole('button', { name: 'Save · Nour' });
 (saveButton.element() as HTMLElement).focus();
 await userEvent.keyboard('{Enter}');
 await expect.element(saveButton).toHaveAttribute('aria-disabled', 'true');
 expect(document.activeElement).toBe(saveButton.element());
 await userEvent.keyboard('{Enter}');
 expect(change).toHaveBeenCalledOnce();
 open.finish('');
 await expect.element(screen.getByText('Nour is now Viewer')).toBeVisible();
 await expect.element(screen.getByRole('combobox', { name: 'Member role · Nour' })).toHaveFocus();
 // The table read again holds the new Role: the row's controls are drawn anew, and the new select has the focus.
 await screen.rerender(draw('viewer'));
 await expect.element(screen.getByRole('combobox', { name: 'Member role · Nour' })).toHaveValue('viewer');
 await expect.element(screen.getByRole('combobox', { name: 'Member role · Nour' })).toHaveFocus();
});

// #3994: a Member's Role choice says what the chosen Role may do, Administrator included.
test('each Role chosen on a Member\'s row says what it may do, Administrator included', async () => {
 const screen = await render(tableWithChanges('p-0', true, vi.fn<ChangeMember>(async () => '')));
 await openRows();
 const select = screen.getByRole('combobox', { name: 'Member role · Nour' });
 expect(document.getElementById('role-hint-p-1')).toBeNull();
 expect(select.element().getAttribute('aria-describedby')).toBeNull();
 for (const role of ['viewer', 'manager', 'owner'] as const) {
  await select.selectOptions(role);
  expect((select.element() as HTMLSelectElement).value).toBe(role);
 }
});

// #4465: a closed row says who the Member is and how many Agents they work with; the keyboard opens it to the controls, and
// the redraw a saved switch brings keeps it open with the new count.
test('a Member\'s row says how many Agents they work with and opens to their switches', async () => {
 const nour = (allowed: string[], boards = 0) => <TeamTable company="co-1" members={[{ person_id: 'p-1', role: 'contributor', people: { name: 'Nour' }, boards }, { person_id: 'p-0', role: 'owner', people: { name: 'Omar' } }]} ended={[]}
  agents={[...agents, { id: 'a-3', connection_id: 'c-3', name: 'Writer', is_default: false }]} allowed={new Set(allowed)} userId="p-0" owner save={save} change={vi.fn<ChangeMember>(async () => '')}/>;
 const screen = await render(nour(['p-1:a-2']));
 const row = screen.getByRole('row').filter({ hasText: 'Nour' }), opener = row.getByRole('button', { name: /^Nour/ });
 await expect.element(row.getByText('Agents: 2 of 3')).toBeVisible();
 await expect.element(screen.getByRole('row').filter({ hasText: 'Omar' }).getByText('Agents: 3 of 3')).toBeVisible();
 expect(screen.getByRole('switch').query()).toBeNull();
 expect(screen.getByRole('combobox', { name: 'Member role · Nour' }).query()).toBeNull();
 // On no board, nothing is said of boards.
 expect(document.body.textContent).not.toContain('Boards');
 (opener.element() as HTMLElement).focus();
 await userEvent.keyboard('{Enter}');
 await expect.element(opener).toHaveAttribute('aria-expanded', 'true');
 await expect.element(row.getByRole('switch', { name: 'Nour · Writer' })).toBeVisible();
 await expect.element(row.getByRole('button', { name: 'Remove · Nour' })).toBeVisible();
 await screen.rerender(nour(['p-1:a-2', 'p-1:a-3'], 2));
 await expect.element(row.getByText('Agents: 3 of 3')).toBeVisible();
 await expect.element(row.getByText('Boards (2)')).toBeVisible();
 await expect.element(row.getByRole('switch', { name: 'Nour · Writer' })).toBeVisible();
});

// #4465: a refusal that comes back after the row was closed opens it, so it is read.
test('a switch refused after its Member\'s row was closed opens the row with why', async () => {
 const open = held<string>();
 const screen = await render(<><ToastHost/>
  <TeamTable company="co-1" members={[{ person_id: 'p-1', role: 'contributor', people: { name: 'Nour' } }]} ended={[]} agents={agents}
   allowed={new Set()} userId="p-0" owner={false} save={() => open.saving}/>
 </>);
 await openRows();
 await screen.getByRole('switch', { name: 'Nour · Meta Ads' }).click();
 const opener = screen.getByRole('button', { name: /^Nour/ });
 await opener.click();
 await expect.element(opener).toHaveAttribute('aria-expanded', 'false');
 open.finish('agentVisibilityFailed');
 await expect.element(opener).toHaveAttribute('aria-expanded', 'true');
 await expect.element(screen.getByRole('alert')).toBeVisible();
});

// #4796: the Company's only Administrator, with another Member there, is told to name a second; the link opens the first
// other Member's Role control, a search that hid the row emptied first. Nobody else sees it.
const tableOf = (members: typeof people, userId: string, owner: boolean) => <TeamTable company="co-1" members={members} ended={[]} agents={agents}
 allowed={new Set()} userId={userId} owner={owner} save={save} change={async () => ''}/>;
const oneAdministrator = /You’re the only Administrator/;

test('the only Administrator is told to name a second, and the link opens a Role select even from under a search', async () => {
 const screen = await render(tableOf(people, 'p-0', true));
 await expect.element(screen.getByText(oneAdministrator)).toBeVisible();
 await userEvent.type(screen.getByRole('searchbox'), 'Omar');
 await expect.element(screen.getByRole('button', { name: /^Mona/ })).not.toBeInTheDocument();
 await screen.getByRole('button', { name: 'Change a Role' }).click();
 const role = screen.getByRole('combobox', { name: 'Member role · Mona' });
 await expect.element(role).toBeVisible();
 await expect.element(role).toHaveFocus();
 await expect.element(role).toHaveValue('manager');
 // Two Administrators: the line is gone.
 await screen.rerender(tableOf(people.map(member => member.person_id === 'p-2' ? { ...member, role: 'owner' } : member), 'p-0', true));
 await expect.element(screen.getByText(oneAdministrator)).not.toBeInTheDocument();
});

test('a Manager, and an Administrator alone in the Company, see no line about a second Administrator', async () => {
 const screen = await render(tableOf(people, 'p-2', false));
 await expect.element(screen.getByRole('button', { name: /^Omar/ })).toBeVisible();
 await expect.element(screen.getByText(oneAdministrator)).not.toBeInTheDocument();
 await screen.rerender(tableOf(people.slice(0, 1), 'p-0', true));
 await expect.element(screen.getByRole('button', { name: /^Mona/ })).not.toBeInTheDocument();
 await expect.element(screen.getByText(oneAdministrator)).not.toBeInTheDocument();
});
