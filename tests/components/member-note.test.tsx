import { expect, test, vi } from 'vitest';
import { saveMemberNote } from '@/app/member-note-actions';
import { render } from 'vitest-browser-react';
import MemberNote from '@/app/member-note';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh, replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }) }));
vi.mock('@/app/member-note-actions', () => ({ saveMemberNote: vi.fn(async () => '') }));

// #1927: the member note draws the same counter as "How it works" and the Company knowledge pages, counting what the
// database keeps (trimmed) against its own 4,000.
test('the member note counts its trimmed characters with the shared counter, against its own 4,000 limit', async () => {
 const screen = await render(<><div className="gw"><div className="sov">
  <MemberNote company="10000000-0000-0000-0000-000000000001" note="Answer briefly."/>
 </div></div></>);
 const note = screen.getByRole('textbox', { name: 'Your note for the agents' });
 await expect.element(note).toHaveValue('Answer briefly.');
 await expect.element(screen.getByText('15 / 4,000')).toBeVisible();
 await note.fill('  Answer briefly.\n ');
 await expect.element(screen.getByText('15 / 4,000')).toBeVisible();
 expect(screen.container.querySelector('#ac-note-count')?.className).toContain('set-count num');
});

// Save rests until there is something to save, as every other Save of Your account and Your profile does.
test('Save note waits for a change, rests once it is saved, and can be pressed again after a refusal', async () => {
 vi.mocked(saveMemberNote).mockResolvedValueOnce('memberNoteSaved').mockResolvedValueOnce('memberNoteFailed');
 const screen = await render(<><div className="gw"><div className="sov">
  <MemberNote company="10000000-0000-0000-0000-000000000001" note="Answer briefly."/>
 </div></div></>);
 const note = screen.getByRole('textbox', { name: 'Your note for the agents' }), save = screen.getByRole('button', { name: 'Save note' });
 await expect.element(save).toBeDisabled();
 await note.fill('Answer in one line.');
 await save.click();
 await expect.element(screen.getByText('Note saved.')).toBeVisible();
 await expect.element(save).toBeDisabled();
 await note.fill('Answer in two lines.');
 await save.click();
 await expect.element(screen.getByRole('alert')).toBeVisible();
 await expect.element(save).toBeEnabled();
});

test('a note whose save cannot be sent keeps its words and says so, and the page stays', async () => {
 vi.mocked(saveMemberNote).mockRejectedValueOnce(new TypeError('Failed to fetch'));
 const screen = await render(<><div className="gw"><div className="sov">
  <MemberNote company="10000000-0000-0000-0000-000000000001" note=""/>
 </div></div></>);
 const note = screen.getByRole('textbox', { name: 'Your note for the agents' });
 await note.fill('Answer in Arabic.');
 await screen.getByRole('button', { name: 'Save note' }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Couldn’t save the note. Try again.');
 await expect.element(note).toHaveValue('Answer in Arabic.');
});
