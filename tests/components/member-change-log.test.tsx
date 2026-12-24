import type { ComponentProps } from 'react';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { MemberChangeLog } from '@/app/member-change-log';
import { i18n } from '@/lib/i18n.mjs';

vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));

const t = i18n().t as Parameters<typeof MemberChangeLog>[0]['t'];
const log = (audit: Parameters<typeof MemberChangeLog>[0]['audit'], count = audit?.length ?? 0) => render(<><MemberChangeLog t={t} audit={audit} count={count} slug="acme" names={{}}/></>);

// #1351: a change log the server could not read says so, and is never shown as a history with nothing in it.
test('an unread change log says it was not read, and an empty one that nothing was recorded', async () => {
 const unread = await log(null);
 await expect.element(unread.getByRole('status')).toHaveTextContent('Couldn’t read the change log. Reload the page.');
 expect(unread.container.textContent).not.toContain('No changes recorded yet');
 await unread.unmount();
 const empty = await log([]);
 await expect.element(empty.getByText('No changes recorded yet.', { exact: true })).toBeVisible();
});

// A year of changes is more than the page holds: the list says it is the newest of them, and where the rest are.
test('a change log cut to its newest says how many there are and opens the rest in the Activity log', async () => {
 const entry = { id: 1, action: 'DELETE', created_at: '2026-01-01T00:00:00Z', actor_id: null, actor_name: 'Sam', person_id: 'p-1', person_name: 'Noor', before_data: null, after_data: null };
 const cut = await log([entry], 2106);
 await expect.element(cut.getByText('Showing the newest 1 of 2,106 changes.', { exact: false })).toBeVisible();
 await expect.element(cut.getByRole('link', { name: 'See every change in the Activity log' })).toHaveAttribute('href', '/c/acme/log?kind=members');
 await cut.unmount();
 const whole = await log([entry]);
 await expect.element(whole.getByText('Noor', { exact: true })).toBeVisible();
 expect(whole.container.textContent).not.toContain('Showing the newest');
});
