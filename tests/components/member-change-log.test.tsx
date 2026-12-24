import { expect, test } from 'vitest';
import { render } from 'vitest-browser-react';
import { MemberChangeLog } from '@/app/member-change-log';
import { i18n } from '@/lib/i18n.mjs';

const t = i18n().t as Parameters<typeof MemberChangeLog>[0]['t'];
const log = (audit: Parameters<typeof MemberChangeLog>[0]['audit']) => render(<MemberChangeLog t={t} audit={audit} names={{}}/>);

// #1351: a change log the server could not read says so, and is never shown as a history with nothing in it.
test('an unread change log says it was not read, and an empty one that nothing was recorded', async () => {
 const unread = await log(null);
 await expect.element(unread.getByRole('status')).toHaveTextContent('Couldn’t read the change log. Reload the page.');
 expect(unread.container.textContent).not.toContain('No changes recorded yet');
 await unread.unmount();
 const empty = await log([]);
 await expect.element(empty.getByText('No changes recorded yet.', { exact: true })).toBeVisible();
});

// A Member who leaves removed nobody: the log named them twice, as the remover and the removed.
test('a Member who left is said to have left, and one who was removed names who removed them', async () => {
 const row = (id: number, actor: string, person: string) => ({ id, action: 'DELETE', created_at: '2026-12-24T05:56:00Z', actor_id: actor, actor_name: actor, person_id: person, person_name: person, before_data: null, after_data: null });
 const screen = await log([row(2, 'Mona', 'Mona'), row(1, 'Sara', 'Vic')]);
 await expect.element(screen.getByText('Left the Company', { exact: false })).toBeVisible();
 const lines = [...document.querySelectorAll('.panel-row__t')].map(line => line.textContent);
 expect(lines).toEqual(['Mona: Left the Company', 'Sara: Removed a member · Vic']);
});
