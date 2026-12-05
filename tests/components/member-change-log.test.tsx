import { expect, test } from 'vitest';
import { render } from 'vitest-browser-react';
import { MemberChangeLog } from '@/app/member-change-log';
import { LanguageProvider } from '@/lib/i18n-client';
import { i18n } from '@/lib/i18n.mjs';

const t = i18n('en').t as Parameters<typeof MemberChangeLog>[0]['t'];
const log = (audit: Parameters<typeof MemberChangeLog>[0]['audit']) => render(<LanguageProvider language="en"><MemberChangeLog t={t} audit={audit} names={{}}/></LanguageProvider>);

// #1351: a change log the server could not read says so, and is never shown as a history with nothing in it.
test('an unread change log says it was not read, and an empty one that nothing was recorded', async () => {
 const unread = await log(null);
 await expect.element(unread.getByRole('status')).toHaveTextContent('The change log could not be read. Reload and try again.');
 expect(unread.container.textContent).not.toContain('No changes recorded yet');
 unread.unmount();
 const empty = await log([]);
 await expect.element(empty.getByText('No changes recorded yet.', { exact: true })).toBeVisible();
});
