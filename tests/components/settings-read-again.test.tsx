import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { AddonsSection } from '@/app/settings-addons';
import { CompanyAssistants } from '@/app/settings-assistants';
import MemberNote from '@/app/member-note';
import words from '@/lib/messages/areas/settings-addons.en.json';

// A Settings part the server could not read says so, and gives the person the way to ask again: an installed web app on a
// phone has no reload, and the browser keeps the failed page for minutes.
const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh, replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }) }));
vi.mock('@/app/addons-actions', () => ({ readAddons: async () => ({}) }));
vi.mock('@/app/outside-assistant-actions', () => ({}));
vi.mock('@/app/member-note-actions', () => ({ saveMemberNote: vi.fn() }));
afterEach(() => { refresh.mockReset(); });

test('Add-ons that could not be read are asked for again with one press, and shown once they are', async () => {
 const drawn = (initial: [] | null) => <AddonsSection company="c-1" companyName="RS Learning" initial={initial} available/>;
 const screen = await render(drawn(null));
 await screen.getByRole('button', { name: 'Try again' }).click();
 expect(refresh).toHaveBeenCalledTimes(1);
 await screen.rerender(drawn([]));
 await expect.element(screen.getByRole('button', { name: words.addonInstall })).toBeVisible();
});

test('the members\' assistants that could not be read are asked for again with one press', async () => {
 const screen = await render(<CompanyAssistants company="c-1" assistants={null}/>);
 await screen.getByRole('button', { name: 'Try again' }).click();
 expect(refresh).toHaveBeenCalledTimes(1);
});

// A save sends the whole box, so an empty box over a note that was never read would replace what the person wrote.
test('a person\'s own note that could not be read has no box to save over it, and is shown once it is read', async () => {
 const screen = await render(<MemberNote company="c-1" note={null}/>);
 expect(screen.container.querySelector('textarea')).toBeNull();
 await screen.getByRole('button', { name: 'Try again' }).click();
 expect(refresh).toHaveBeenCalledTimes(1);
 await screen.rerender(<MemberNote company="c-1" note="Answer briefly."/>);
 await expect.element(screen.getByRole('textbox', { name: 'Your note for the agents' })).toHaveValue('Answer briefly.');
});
