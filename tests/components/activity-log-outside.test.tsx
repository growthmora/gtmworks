import { expect, test } from 'vitest';
import { render } from 'vitest-browser-react';
import { OutwardRow } from '@/app/c/[slug]/log/outward';
import { LogOutsideEmpty } from '@/app/c/[slug]/log/parts';
import { i18n } from '@/lib/i18n.mjs';
import type { OutwardEntry } from '@/lib/log-outside-entry';
import '@/app/globals.css';
import '@/app/log.css';

// A line of what Agents changed outside (#5939), as the Activity log draws it from plain data.
const { t } = i18n();
const entry = (said: Partial<OutwardEntry>): OutwardEntry => ({ id: 1, at: '2026-12-30T09:00:00.000Z', who: { kind: 'agent', id: null, name: 'Ads' }, state: 'done', app: 'Meta Ads', tool: 'update_entities',
 marked: true, message: false, target: '', fields: [], link: '', why: '', yes: 'nobody', place: 'chat', ...said } as OutwardEntry);

test('each way an act ended has one plain sentence of its own', async () => {
 const said: [Partial<OutwardEntry>, string][] = [[{}, 'Ads changed something in Meta Ads'], [{ marked: false }, 'Ads may have changed something in Meta Ads'], [{ message: true }, 'Ads sent a message through Meta Ads'],
  [{ state: 'started' }, 'Ads started a change in Meta Ads that has not ended yet'], [{ state: 'failed', message: true }, 'Ads tried to change something in Meta Ads, and it failed'],
  [{ state: 'refused' }, 'Ads was refused a change in Meta Ads'], [{ state: 'unknown' }, 'Ads may have changed something in Meta Ads: no answer came back'],
  [{ state: 'missing', place: '' }, 'Ads may have changed something outside here, and its line could not be written']];
 const screen = await render(<>{said.map(([one], at) => <div key={at} className="lg-row"><OutwardRow entry={entry(one)} t={t}/></div>)}</>);
 expect([...screen.container.querySelectorAll('.lg-line')].map(one => one.textContent)).toEqual(said.map(([, words]) => words));
 // A line that stands for one that could not be written has nothing to open.
 expect(screen.container.querySelectorAll('details')).toHaveLength(said.length - 1);
});

test('the details keep an address as it is written, and say a field that was cleared', async () => {
 const screen = await render(<div className="gw"><OutwardRow entry={entry({ target: 'to mona_h-ali@example.com', fields: [{ name: 'endTime', before: '2027-01-02' }] })} t={t}/></div>);
 await screen.getByText('Details').click();
 await expect.element(screen.getByText('to mona_h-ali@example.com')).toBeVisible();
 await expect.element(screen.getByText('end Time')).toBeVisible(); await expect.element(screen.getByText('2027-01-02')).toBeVisible();
 await expect.element(screen.getByText('Nobody’s')).toBeVisible();
});

test('an unread log is an alert with its way back, and an empty one is not', async () => {
 const screen = await render(<LogOutsideEmpty t={t} slug="pq-learning" note="unread" again="/c/pq-learning/log?kind=outside"/>);
 await expect.element(screen.getByRole('alert')).toHaveTextContent('What agents changed outside could not be read just now.');
 await expect.element(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', '/c/pq-learning/log?kind=outside');
 await screen.rerender(<LogOutsideEmpty t={t} slug="pq-learning" note="empty" again="/"/>);
 expect(screen.container.querySelector('[role=alert],a')).toBeNull();
});
