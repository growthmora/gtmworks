import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import MemberNote from '@/app/member-note';
import { LanguageProvider } from '@/lib/i18n-client';

vi.mock('@/app/member-note-actions', () => ({ saveMemberNote: vi.fn(async () => '') }));

// #1927: the member note draws the same counter as "How it works" and the Company knowledge pages, counting what the
// database keeps (trimmed) against its own 4,000.
test('the member note counts its trimmed characters with the shared counter, against its own 4,000 limit', async () => {
 const screen = await render(<LanguageProvider language="en"><div className="gw"><div className="sov">
  <MemberNote company="10000000-0000-0000-0000-000000000001" note="Answer briefly."/>
 </div></div></LanguageProvider>);
 const note = screen.getByRole('textbox', { name: 'Your note for the agents' });
 await expect.element(note).toHaveValue('Answer briefly.');
 await expect.element(screen.getByText('15 / 4,000')).toBeVisible();
 await note.fill('  Answer briefly.\n ');
 await expect.element(screen.getByText('15 / 4,000')).toBeVisible();
 expect(screen.container.querySelector('#ac-note-count')?.className).toContain('set-count num');
});
