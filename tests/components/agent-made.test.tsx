import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import { act, type ComponentProps } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { render } from 'vitest-browser-react';
import { cdp } from 'vitest/browser';
// Gives cdp() Playwright's session type (its send), as the config's provider does at run time.
import type {} from '@vitest/browser-playwright';
import { AgentMadeToast, MadeLine, ReaderDateTime, ReaderTime } from '@/app/agent-made';
import { ToastHost } from '@/app/toast';
import '@/app/globals.css';

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/conversations/c-1' }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));

// #169: the page asks the server whether this Agent's toast is still due. A true answer marks the record, so it is the
// only toast that Agent will raise; an answer that arrives after the effect was cleaned up still raises it, as React's
// development double effect cleans the first effect between its two asks.
type Reply = (response: { ok: boolean, json: () => Promise<{ shown?: boolean }> }) => void;
const answers: Reply[] = [];
const holdFetch = () => { answers.length = 0; vi.stubGlobal('fetch', vi.fn(() => new Promise(resolve => { answers.push(resolve as Reply); }))); };
const asked = (agent: { id: string, name: string }) => <><AgentMadeToast company="co-1" slug="pq-learning" agent={agent}/></>;
afterEach(() => { vi.unstubAllGlobals(); push.mockReset(); answers.length = 0; });

test('an answer that says the toast is due raises it even when it arrives after the effect was cleaned up, and a later ask adds no second one', async () => {
 holdFetch();
 await render(<><ToastHost/></>);
 const first = await render(asked({ id: 'a-1', name: 'Meta Ads' }));
 await expect.poll(() => answers.length).toBe(1);
 // The first effect is cleaned up before its answer arrives: the record is already marked shown with this answer.
 await first.unmount();
 answers[0]({ ok: true, json: async () => ({ shown: true }) });
 await expect.poll(() => document.querySelector('.toast')?.textContent).toContain('Meta Ads was made and shows in your agents');
 // The second ask, as a reload's, is answered false and raises nothing more.
 const second = await render(asked({ id: 'a-1', name: 'Meta Ads' }));
 await expect.poll(() => answers.length).toBe(2);
 answers[1]({ ok: true, json: async () => ({ shown: false }) });
 await new Promise(resolve => setTimeout(resolve, 50));
 expect(document.querySelectorAll('.toast')).toHaveLength(1);
 expect(document.querySelector('.toast')!.textContent).toContain('Meta Ads was made and shows in your agents');
 expect(push).not.toHaveBeenCalled();
 await second.unmount();
});

// #719: one component draws a time in the reader's own zone for every screen. The server, in UTC, draws it in UTC and
// hidden; once the page hydrates in Cairo it reads Cairo's time, visible, with no hydration error. Asked for its day, it
// gives the time today and the day another day (Cairo is three hours ahead in June, so 22:30 UTC is the next day there);
// asked for its day with it, as a chat's message is, it has both (#4081). An hour never has a leading zero.
test('a time the server drew in UTC shows in the reader\'s own zone once it hydrates, and another day its day, alone or with the time, when asked', async () => {
 const zone = (timezoneId: string) => cdp().send('Emulation.setTimezoneOverride', { timezoneId });
 onTestFinished(async () => { await zone(''); });
 const view = <><p><ReaderTime at="2026-11-12T22:30:00Z" className="sender__time"/><ReaderTime at="2025-06-10T22:30:00Z" orDay/><ReaderTime at="2025-06-10T06:05:00Z" withDay/></p></>;
 await zone('UTC');
 const host = document.body.appendChild(document.createElement('div'));
 host.innerHTML = renderToString(view);
 const times = () => [...host.querySelectorAll('time')];
 expect(times().map(time => [time.textContent, time.getAttribute('datetime'), getComputedStyle(time).visibility])).toEqual([['10:30 PM', '2026-11-12T22:30:00Z', 'hidden'], ['Jun 10, 2025', '2025-06-10T22:30:00Z', 'hidden'], ['Jun 10, 2025, 6:05 AM', '2025-06-10T06:05:00Z', 'hidden']]);
 expect(times()[0].className).toBe('sender__time');
 await zone('Africa/Cairo');
 const recoverable = vi.fn();
 const root = await act(async () => hydrateRoot(host, view, { onRecoverableError: recoverable }));
 try {
  await expect.poll(() => times().map(time => time.textContent)).toEqual(['12:30 AM', 'Jun 11, 2025', 'Jun 10, 2025, 9:05 AM']);
  expect(times().map(time => getComputedStyle(time).visibility)).toEqual(['visible', 'visible', 'visible']);
  expect(recoverable).not.toHaveBeenCalled();
 } finally { act(() => root.unmount()); host.remove(); }
});

// #1351: the Members' change log draws each change's day and time the same way: in UTC and hidden from the server, then in
// the reader's own zone once hydrated (22:30 UTC on 12 November is 00:30 on 13 November in Cairo), with no hydration error.
test('a change log\'s day and time the server drew in UTC show in the reader\'s own zone once it hydrates', async () => {
 const zone = (timezoneId: string) => cdp().send('Emulation.setTimezoneOverride', { timezoneId });
 onTestFinished(async () => { await zone(''); });
 const view = <><p><ReaderDateTime at="2026-11-12T22:30:00Z"/></p></>;
 await zone('UTC');
 const host = document.body.appendChild(document.createElement('div'));
 host.innerHTML = renderToString(view);
 const time = () => host.querySelector('time')!;
 expect([time().textContent, getComputedStyle(time()).visibility]).toEqual(['Nov 12, 2026, 10:30 PM', 'hidden']);
 await zone('Africa/Cairo');
 const recoverable = vi.fn();
 const root = await act(async () => hydrateRoot(host, view, { onRecoverableError: recoverable }));
 try {
  await expect.poll(() => time().textContent).toBe('Nov 13, 2026, 12:30 AM');
  expect(getComputedStyle(time()).visibility).toBe('visible');
  expect(recoverable).not.toHaveBeenCalled();
 } finally { act(() => root.unmount()); host.remove(); }
});

// #5880: the made line says the year of a day of another year and no year for one of this year, whatever day this runs.
test('the line that says when an Agent was made says its year once that year is over', async () => {
 const zone = (timezoneId: string) => cdp().send('Emulation.setTimezoneOverride', { timezoneId });
 vi.useFakeTimers({ toFake: ['Date'] });
 onTestFinished(async () => { vi.useRealTimers(); await zone(''); });
 await zone('UTC');
 const said = async (now: string) => {
  vi.setSystemTime(new Date(now));
  const screen = await render(<><MadeLine made={{ at: '2026-06-11T09:01:00Z', by: 'Salma', mine: false }} where="sov"/></>);
  const text = screen.container.textContent;
  await screen.unmount();
  return text;
 };
 expect(await said('2026-12-30T12:00:00Z')).toBe('Made on Jun 11 at the request of Salma');
 expect(await said('2027-01-02T12:00:00Z')).toBe('Made on Jun 11, 2026 at the request of Salma');
});
