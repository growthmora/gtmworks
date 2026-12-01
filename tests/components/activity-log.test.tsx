import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import { act, type ComponentProps } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { render } from 'vitest-browser-react';
import { cdp, page } from 'vitest/browser';
// Gives cdp() Playwright's session type (its send), as the config's provider does at run time.
import type {} from '@vitest/browser-playwright';
import { FeedWhen, LogDays, LogFilters } from '@/app/c/[slug]/log/log-client';
import { LogEntry } from '@/app/c/[slug]/log/entries';
import { LogEmpty } from '@/app/c/[slug]/log/parts';
import { LanguageProvider } from '@/lib/i18n-client';
import { i18n } from '@/lib/i18n.mjs';
import { logEmptyNote } from '@/lib/activity-log.mjs';
import '@/app/globals.css';
import '@/app/log.css';

// The Activity log's filters and its empty note, as the page draws them (moved from activity-log.spec.ts, #218). A
// choice reloads the page with the filter in its address, so the router's push is what a choice does.
const push = vi.hoisted(() => vi.fn<(href: string) => void>());
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { push.mockClear(); });

const gone = 'a:ffffffff-ffff-ffff-ffff-ffffffffffff';
const people = [{ value: 'p:20000000-0000-0000-0000-000000000002', label: 'مدير' }];
const agents = [{ value: 'a:30000000-0000-0000-0000-000000000001', label: 'وكيل المحتوى' }];
const log = (who: string, total: number) => <LanguageProvider language="en">
 <LogFilters slug="rs-learning" who={who} people={people} agents={agents} count={0}/>
 <div className="lgp-body"><LogEmpty t={i18n('en').t} slug="rs-learning" note={logEmptyNote({ companyRows: total })}/></div>
</LanguageProvider>;
// A frame for the filters' first effect to run, as a page that has finished loading has.
const loaded = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));

test('a filter that matches nothing says so, still holds once the page has loaded, and offers everything back', async () => {
 const screen = await render(log(gone, 12));
 await expect.element(screen.getByText('No entries match this filter. Try “Everyone”, or someone else.')).toBeVisible();
 // The filters draw their own Show everything link; the note's is the one inside the note.
 await expect.element(page.elementLocator(document.querySelector('.lgp-empty')!).getByRole('link', { name: 'Show everything' })).toHaveAttribute('href', '/c/rs-learning/log');
 await loaded();
 expect(push).not.toHaveBeenCalled();
 await expect.element(screen.getByLabelText('Who')).toHaveValue(gone);
 await screen.unmount();

 // A log with no rows at all says it is empty, and has nothing to offer back.
 const empty = await render(log('all', 0));
 await expect.element(empty.getByText(/^Nothing in the log yet\./)).toBeVisible();
 expect(document.querySelector('.lgp-empty a')).toBeNull();
});

test('a filter whose person or Agent is no longer listed shows as such, and Everyone clears it', async () => {
 const screen = await render(log(gone, 12));
 const who = screen.getByLabelText('Who');
 await expect.element(who).toHaveValue(gone);
 expect((who.element() as HTMLSelectElement).selectedOptions[0].textContent).toBe('No longer listed');
 await loaded();
 expect(push).not.toHaveBeenCalled();
 await who.selectOptions('all');
 expect(push.mock.calls).toEqual([['/c/rs-learning/log']]);
 await screen.rerender(log('all', 12));
 await expect.element(screen.getByLabelText('Who')).toHaveValue('all');
 // The old board's Card filter left with it (#846).
 expect(screen.getByLabelText('Card').elements()).toHaveLength(0);
});

// #818: the log draws its times and day headings through the one reader-zone rule (app/agent-made.tsx). The server, in
// UTC, draws them in UTC and hidden; once the page hydrates in Cairo (two hours ahead in November, so 22:30 UTC is the
// next day there) the day heading, the row's numeric hour and a feed's day · time read Cairo's, with no hydration error.
test('the log\'s day headings and times the server drew in UTC read in the reader\'s own zone once it hydrates', async () => {
 const zone = (timezoneId: string) => cdp().send('Emulation.setTimezoneOverride', { timezoneId });
 onTestFinished(async () => { await zone(''); });
 const row = { id: 1, created_at: '2025-11-12T22:30:00Z', actor_kind: 'system', actor_id: null, subject: 'company', action: 'company.created' } as const;
 const view = (language: 'en' | 'ar') => <LanguageProvider language={language}><div className="gw"><div className="log-page">
  <LogDays items={[{ id: 1, at: row.created_at, node: <LogEntry row={row} people={{} as never} me="" t={i18n(language).t} language={language}/> }]}/>
  <FeedWhen value="2025-11-12T06:05:00Z"/>
 </div></div></LanguageProvider>;
 for (const [language, utc, cairo] of [
  ['en', ['Wed, Nov 12', '10:30 PM', 'Wed, Nov 12 · 6:05 AM'], ['Thu, Nov 13', '12:30 AM', 'Wed, Nov 12 · 8:05 AM']],
  ['ar', ['الأربعاء، 12 نوفمبر', '10:30 م', 'الأربعاء، 12 نوفمبر · 6:05 ص'], ['الخميس، 13 نوفمبر', '12:30 ص', 'الأربعاء، 12 نوفمبر · 8:05 ص']],
 ] as const) {
  await zone('UTC');
  const host = document.body.appendChild(document.createElement('div'));
  host.innerHTML = renderToString(view(language));
  const drawn = () => [...host.querySelectorAll('.lg-day__h, time')];
  expect(drawn().map(node => [node.textContent, getComputedStyle(node).visibility])).toEqual(utc.map(text => [text, 'hidden']));
  await zone('Africa/Cairo');
  const recoverable = vi.fn();
  const root = await act(async () => hydrateRoot(host, view(language), { onRecoverableError: recoverable }));
  try {
   await expect.poll(() => drawn().map(node => node.textContent)).toEqual(cairo);
   expect(drawn().map(node => getComputedStyle(node).visibility)).toEqual(cairo.map(() => 'visible'));
   expect(recoverable).not.toHaveBeenCalled();
  } finally { act(() => root.unmount()); host.remove(); }
 }
});
