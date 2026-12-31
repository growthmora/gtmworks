import { afterEach, expect, test, vi } from 'vitest';
import { useState } from 'react';
import { act } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { AppsSheetProvider } from '@/app/apps-sheet';
import AppsSection from '@/app/settings-apps';
import { useAppsReader } from '@/app/apps-sheet-open';
import { useCompanyApps, retestApp, readApps, appsChanged, useSignedIn, useHeldApps, useAppsChanges, useAppsBusy } from '@/app/company-apps-read';
import type { AppItem } from '@/app/settings-apps-client';
import { apps } from '@/lib/app-catalogue.mjs';
import { settingsReads } from '@/lib/settings-part-queue.mjs';
import { fakeClock, nextTask, untilDrawn } from './fake-clock';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq/settings', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: object) => <a {...props}/>, pageBeingOpened: () => null }));

// Settings › Apps (#2634, ADR 0063): the Shell's button and the section of Settings both ask for the Company's apps as the
// page draws. They share one read of the list and one test of each app, and an app's test answer that was asked before
// another's never replaces the newer one.
// The tests of one tab share Settings' queue of four: a test a case leaves unanswered is answered when the case ends.
const open: Asked[] = [];
// A test left unanswered is answered with a state, never a failure: a failed test is asked again after a pause, and that retry
// would land in the next case's stub.
afterEach(() => { for (const asked of open.splice(0)) asked.answers.splice(0).forEach(answer => answer(tested('connected'))); vi.useRealTimers(); vi.unstubAllGlobals(); });
const item = (key: string, state: AppItem['state']): AppItem => {
 const app = apps.find(each => each.key === key)!;
 return { key, name: app.name, mark: app.mark, category: app.category, source: app.source, state, agents: [{ id: 'a-1', name: 'Lead', connection: 'c-1', main: true, own: true, state }], use: '', can: '', words: app.name };
};
type Asked = { kept: number, lists: number, tests: string[], answers: ((response: Response) => void)[] };
// A list answer names the person it was read for (#3252): the tests that sign a person in are answered for them.
function engine(list: AppItem[], person = 'p-owner') {
 const asked: Asked = { kept: 0, lists: 0, tests: [], answers: [] }; open.push(asked);
 vi.stubGlobal('fetch', (url: string) => {
  const address = new URL(url, 'http://gtm.test');
  if (address.searchParams.has('test')) { asked.tests.push(address.searchParams.get('test')!); return new Promise<Response>(resolve => asked.answers.push(resolve)); }
  if (address.searchParams.has('kept')) { asked.kept++; return Promise.resolve(Response.json({ kept: false })); }
  asked.lists++;
  return Promise.resolve(Response.json({ apps: list, person }));
 });
 return asked;
}
let companies = 0;
const tested = (state: string) => new Response(JSON.stringify({ state, agents: [{ id: 'a-1', state }] }), { status: 200 });

test('one page draw makes one read of the apps and one test of each app that is on, however many parts show them', async () => {
 const asked = engine([item('linear', 'checking'), item('klaviyo', 'checking'), item('notion', 'off')]);
 const company = `c-once-${++companies}`;
 const Parts = () => <><AppsSection slug="pq" company={company} owner failed={false}/><Second company={company}/></>;
 function Second({ company }: { company: string }) { useCompanyApps(useAppsReader(company)); return null; }
 await render(<><AppsSheetProvider company={company} person="p-owner" owner><Parts/></AppsSheetProvider></>);
 await expect.poll(() => asked.tests.length, { timeout: 4000 }).toBe(2);
 await new Promise(resolve => setTimeout(resolve, 100));
 expect(asked.lists).toBe(1);
 expect(asked.kept).toBe(1);
 expect([...asked.tests].sort()).toEqual(['klaviyo', 'linear']);
});

test('a test asked again for an app is the one that answers: the older test\'s answer, landing last, never replaces it', async () => {
 const asked = engine([item('linear', 'checking')]);
 const company = `c-order-${++companies}`;
 const reader = { company, person: '' };
 function Show() { const held = useCompanyApps(reader); return <p data-state>{held?.find(each => each.key === 'linear')?.state ?? 'none'}</p>; }
 await render(<><Show/></>);
 await expect.poll(() => asked.answers.length, { timeout: 4000 }).toBe(1);
 retestApp(reader, 'linear');
 await expect.poll(() => asked.answers.length, { timeout: 4000 }).toBe(2);
 const [first, second] = asked.answers;
 const state = () => document.querySelector('[data-state]')?.textContent;
 second(tested('connected'));
 await expect.poll(state, { timeout: 4000 }).toBe('connected');
 first(tested('attention'));
 await new Promise(resolve => setTimeout(resolve, 100));
 expect(state()).toBe('connected');
});

test('an older test that answers first does not stop the newer one from answering after it', async () => {
 const asked = engine([item('linear', 'checking')]);
 const company = `c-first-${++companies}`;
 const reader = { company, person: '' };
 function Show() { const held = useCompanyApps(reader); return <p data-state>{held?.find(each => each.key === 'linear')?.state ?? 'none'}</p>; }
 await render(<><Show/></>);
 await expect.poll(() => asked.answers.length, { timeout: 4000 }).toBe(1);
 retestApp(reader, 'linear');
 await expect.poll(() => asked.answers.length, { timeout: 4000 }).toBe(2);
 const [first, second] = asked.answers;
 const state = () => document.querySelector('[data-state]')?.textContent;
 first(tested('attention'));
 await expect.poll(state, { timeout: 4000 }).toBe('attention');
 second(tested('connected'));
 await expect.poll(state, { timeout: 4000 }).toBe('connected');
});

// A list read the test answers itself, one at a time: `lists` holds each read's answer to give, in the order they were asked.
function held(list: () => AppItem[], person = 'p-a') {
 const lists: ((apps: AppItem[]) => void)[] = []; const asked = engine(list()); const tests = vi.fn();
 vi.stubGlobal('fetch', (url: string) => {
  const address = new URL(url, 'http://gtm.test');
  if (address.searchParams.has('test')) { tests(); return new Promise<Response>(resolve => asked.answers.push(resolve)); }
  if (address.searchParams.has('kept')) return Promise.resolve(Response.json({ kept: false }));
  return new Promise<Response>(resolve => lists.push(apps => resolve(Response.json({ apps, person }))));
 });
 return lists;
}

test('a change to an app lets go of the read still on its way, so the page is never given a list from before the change', async () => {
 const lists = held(() => [item('linear', 'checking')]);
 const company = `c-change-${++companies}`;
 const reader = { company, person: '' };
 void readApps(reader);
 await expect.poll(() => lists.length, { timeout: 4000 }).toBe(1);
 void appsChanged(reader);
 // The change asks the list again (#3236): a read of its own, not the one begun before it.
 await expect.poll(() => lists.length, { timeout: 4000 }).toBe(2);
 // The page asking now is given that new read, never the retired one.
 void readApps(reader);
 await new Promise(resolve => setTimeout(resolve, 50));
 expect(lists.length).toBe(2);
 lists.forEach(answer => answer([item('linear', 'off')]));
});

test('a list read that began under an earlier sign-in takes no place in the order of the one that follows it', async () => {
 const lists = held(() => []);
 const company = `c-epoch-${++companies}`;
 const as = (person: string) => ({ company, person });
 let show = (person: string) => {};
 function Show() {
  const [person, setPerson] = useState('p-a'); show = setPerson; useSignedIn(person);
  const apps = useHeldApps(as('p-a'));
  return <p data-state>{apps?.find(each => each.key === 'linear')?.state ?? 'none'}</p>;
 }
 await render(<><Show/></>);
 await vi.waitFor(() => expect(document.querySelector('[data-state]')).not.toBeNull());
 // A's first read lands, so its later reads (after two changes) are the ones still on their way.
 void readApps(as('p-a'));
 await expect.poll(() => lists.length, { timeout: 4000 }).toBe(1);
 lists[0]([item('linear', 'checking')]);
 await expect.poll(() => document.querySelector('[data-state]')?.textContent, { timeout: 4000 }).toBe('checking');
 void appsChanged(as('p-a'));
 await expect.poll(() => lists.length, { timeout: 4000 }).toBe(2);
 void appsChanged(as('p-a'));
 await expect.poll(() => lists.length, { timeout: 4000 }).toBe(3);
 // A is signed out for B and back in: its ordering starts again, and A's new first read lands at once.
 await act(async () => { show('p-b'); }); await act(async () => { show('p-a'); });
 void readApps(as('p-a'));
 await expect.poll(() => lists.length, { timeout: 4000 }).toBe(4);
 lists[3]([item('linear', 'connected')]);
 await expect.poll(() => document.querySelector('[data-state]')?.textContent, { timeout: 4000 }).toBe('connected');
 // The read of the earlier sign-in lands late: it says nothing, and does not take the number the next read will be given.
 lists[2]([item('linear', 'off')]);
 await new Promise(resolve => setTimeout(resolve, 50));
 void appsChanged(as('p-a'));
 await expect.poll(() => lists.length, { timeout: 4000 }).toBe(5);
 lists[4]([item('linear', 'attention')]);
 await expect.poll(() => document.querySelector('[data-state]')?.textContent, { timeout: 4000 }).toBe('attention');
});

// #2614: an App removed in another tab of this browser no longer reads as on here, and a tab come back to after a while
// reads its list again, so a press never acts on an App another tab or another Administrator removed.
test('a change made in another tab, or a tab come back to after a while, reads the apps again', async () => {
 let list = [item('linear', 'connected')];
 const asked = { lists: 0 };
 vi.stubGlobal('fetch', (url: string) => {
  const address = new URL(url, 'http://gtm.test');
  if (address.searchParams.has('kept')) return Promise.resolve(Response.json({ kept: false }));
  if (address.searchParams.has('test')) return Promise.resolve(tested('connected'));
  asked.lists++;
  return Promise.resolve(Response.json({ apps: list }));
 });
 const company = `c-tabs-${++companies}`;
 const reader = { company, person: '' };
 function Show() { const held = useCompanyApps(reader); const changed = useAppsChanges(); return <p data-state data-changes={changed}>{held ? held.map(each => each.key).join(',') || 'none' : 'reading'}</p>; }
 const changes = () => Number(document.querySelector('[data-state]')?.getAttribute('data-changes'));
 await render(<><Show/></>);
 await expect.poll(() => document.querySelector('[data-state]')?.textContent, { timeout: 4000 }).toBe('linear');
 // Another tab removes it and says so.
 list = [];
 const other = new BroadcastChannel('gtmworks-apps');
 other.postMessage({ company, person: '' });
 await expect.poll(() => document.querySelector('[data-state]')?.textContent, { timeout: 4000 }).toBe('none');
 const heard = asked.lists;
 // Another browser adds it again; this tab, come back to after more than a few seconds, reads again.
 list = [item('linear', 'connected')];
 window.dispatchEvent(new Event('focus'));
 await new Promise(resolve => setTimeout(resolve, 50));
 expect(asked.lists).toBe(heard);
 const before = changes();
 const now = Date.now();
 const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 20_000);
 window.dispatchEvent(new Event('focus'));
 await expect.poll(() => document.querySelector('[data-state]')?.textContent, { timeout: 4000 }).toBe('linear');
 // A part that reads one Agent's Apps itself (the Conversation's sign-in line) hears of what the read found changed, and
 // of nothing when it found the same.
 await expect.poll(changes, { timeout: 4000 }).toBe(before + 1);
 const lists = asked.lists;
 clock.mockReturnValue(now + 40_000);
 window.dispatchEvent(new Event('focus'));
 await expect.poll(() => asked.lists, { timeout: 4000 }).toBe(lists + 1);
 await new Promise(resolve => setTimeout(resolve, 50));
 expect(changes()).toBe(before + 1);
 clock.mockRestore(); other.close();
});

// #3236: a re-read that follows a change (another tab's, or a tab come back to) is read at once, never behind Settings' reads,
// and a read a change retired while it waited is never sent.
function heldReads(person = 'p-before') {
 const asked = { lists: 0, list: [item('linear', 'connected')], hang: false };
 vi.stubGlobal('fetch', (url: string) => {
  const address = new URL(url, 'http://gtm.test');
  if (address.searchParams.has('kept')) return Promise.resolve(Response.json({ kept: false }));
  if (address.searchParams.has('test')) return Promise.resolve(tested('connected'));
  asked.lists++;
  return asked.hang ? new Promise<Response>(() => {}) : Promise.resolve(Response.json({ apps: asked.list, person }));
 });
 return asked;
}
test('a tab come back to reads its kept list at once while a Settings part is read, and tells what changed', async () => {
 const asked = heldReads();
 const company = `c-back-now-${++companies}`;
 const reader = { company, person: '' };
 function Show() { const held = useCompanyApps(reader); const changed = useAppsChanges(); return <p data-back data-changes={changed}>{held ? held.map(each => each.key).join(',') || 'none' : 'reading'}</p>; }
 await render(<><Show/></>);
 await expect.poll(() => document.querySelector('[data-back]')?.textContent, { timeout: 4000 }).toBe('linear');
 const before = Number(document.querySelector('[data-back]')?.getAttribute('data-changes'));
 const lists = asked.lists;
 asked.list = [];
 const part = settingsReads.hold();
 const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 20_000);
 try {
  document.dispatchEvent(new Event('visibilitychange'));
  await expect.poll(() => asked.lists, { timeout: 2000, message: 'the list is read at once, not behind the Settings part' }).toBe(lists + 1);
  await expect.poll(() => document.querySelector('[data-back]')?.textContent, { timeout: 2000 }).toBe('none');
  await expect.poll(() => Number(document.querySelector('[data-back]')?.getAttribute('data-changes')), { timeout: 2000 }).toBe(before + 1);
 } finally { part(); clock.mockRestore(); }
});

test('a change heard from another tab reads the list at once while a Settings part is read', async () => {
 const asked = heldReads();
 const company = `c-heard-now-${++companies}`;
 const reader = { company, person: '' };
 await readApps(reader, { now: true });
 // The channel listens once a part has asked for the list through the hook.
 function Show() { useCompanyApps(reader); return null; }
 await render(<><Show/></>);
 await new Promise(resolve => setTimeout(resolve, 50));
 const lists = asked.lists;
 const part = settingsReads.hold();
 const other = new BroadcastChannel('gtmworks-apps');
 try {
  other.postMessage({ company, person: '' });
  await expect.poll(() => asked.lists, { timeout: 2000 }).toBe(lists + 1);
 } finally { part(); other.close(); }
});

test('a read a change retires while it waits behind Settings\' reads is never sent, nor woken by a later read', async () => {
 const asked = heldReads();
 const company = `c-retired-${++companies}`;
 const reader = { company, person: '' };
 await readApps(reader, { now: true });
 const lists = asked.lists;
 const part = settingsReads.hold();
 try {
  void readApps(reader);
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(asked.lists, 'the read waits behind the Settings part').toBe(lists);
  // The change's own read stays on its way, so a later `now` read is given it, not the retired one.
  asked.hang = true;
  void appsChanged(reader);
  await expect.poll(() => asked.lists, { timeout: 2000 }).toBe(lists + 1);
  void readApps(reader, { now: true });
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(asked.lists, 'a later read does not wake the retired one').toBe(lists + 1);
 } finally { part(); }
 await new Promise(resolve => setTimeout(resolve, 100));
 expect(asked.lists, 'releasing the Settings part sends nothing for the retired read').toBe(lists + 1);
});

test('a read a sign-in retires while it waits behind Settings\' reads is never sent', async () => {
 const asked = heldReads();
 const company = `c-retired-sign-in-${++companies}`;
 function SignedIn({ person }: { person: string }) { useSignedIn(person); return null; }
 const screen = await render(<SignedIn person="p-before"/>);
 const reader = { company, person: 'p-before' };
 await readApps(reader, { now: true });
 const lists = asked.lists;
 const part = settingsReads.hold();
 try {
  void readApps(reader);
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(asked.lists, 'the read waits behind the Settings part').toBe(lists);
  await screen.rerender(<SignedIn person="p-after"/>);
 } finally { part(); }
 await new Promise(resolve => setTimeout(resolve, 100));
 expect(asked.lists, 'releasing the Settings part sends nothing for the read of the person before').toBe(lists);
});

// #3236 review: a change heard while a read is on its way retires it and asks again, and a retired read refused still drops
// what the web process kept.
function answeredByHand(kept: AppItem[] | null) {
 const lists: ((response: Response) => void)[] = [];
 vi.stubGlobal('fetch', (url: string) => {
  const address = new URL(url, 'http://gtm.test');
  if (address.searchParams.has('kept')) return Promise.resolve(Response.json(kept ? { apps: kept, readAt: 1, kept: true } : { kept: false }));
  if (address.searchParams.has('test')) return Promise.resolve(tested('connected'));
  return new Promise<Response>(resolve => lists.push(resolve));
 });
 return lists;
}
test('a change heard from another tab while the first read is on its way reads the list again', async () => {
 const lists = answeredByHand(null);
 const company = `c-heard-first-${++companies}`;
 const reader = { company, person: '' };
 function Show() { const held = useCompanyApps(reader); return <p data-first>{held ? held.map(each => each.key).join(',') || 'none' : 'reading'}</p>; }
 await render(<><Show/></>);
 await expect.poll(() => lists.length, { timeout: 2000 }).toBe(1);
 const other = new BroadcastChannel('gtmworks-apps');
 try {
  other.postMessage({ company, person: '' });
  await expect.poll(() => lists.length, { timeout: 2000, message: 'the retired first read is asked again' }).toBe(2);
  lists[0](Response.json({ apps: [item('notion', 'connected')] }));
  lists[1](Response.json({ apps: [item('linear', 'connected')] }));
  await expect.poll(() => document.querySelector('[data-first]')?.textContent, { timeout: 2000 }).toBe('linear');
 } finally { other.close(); }
});

test('a change heard from another tab while the first read is on its way leaves a part that shows states testing the apps', async () => {
 const lists: ((response: Response) => void)[] = []; const tests: string[] = [];
 vi.stubGlobal('fetch', (url: string) => {
  const address = new URL(url, 'http://gtm.test');
  if (address.searchParams.has('kept')) return Promise.resolve(Response.json({ kept: false }));
  if (address.searchParams.has('test')) { tests.push(address.searchParams.get('test')!); return Promise.resolve(tested('connected')); }
  return new Promise<Response>(resolve => lists.push(resolve));
 });
 const company = `c-heard-tests-${++companies}`;
 const reader = { company, person: '' };
 function Show() { const held = useCompanyApps(reader, { shows: true, tests: true }); return <p data-tested>{held?.find(each => each.key === 'linear')?.state ?? 'reading'}</p>; }
 await render(<><Show/></>);
 await expect.poll(() => lists.length, { timeout: 2000 }).toBe(1);
 const other = new BroadcastChannel('gtmworks-apps');
 try {
  other.postMessage({ company, person: '' });
  await expect.poll(() => lists.length, { timeout: 2000 }).toBe(2);
  lists[0](Response.json({ apps: [item('linear', 'connected')], person: '' }));
  lists[1](Response.json({ apps: [item('linear', 'checking')], person: '' }));
  await expect.poll(() => tests, { timeout: 2000, message: 'the part that shows states tests its apps after the change' }).toEqual(['linear']);
  await expect.poll(() => document.querySelector('[data-tested]')?.textContent, { timeout: 2000 }).toBe('connected');
 } finally { other.close(); }
});

test('a retired read the server refuses still drops the list the web process kept', async () => {
 const lists = answeredByHand([item('linear', 'connected')]);
 const company = `c-retired-refused-${++companies}`;
 const reader = { company, person: '' };
 function Show() { const held = useCompanyApps(reader); return <p data-refused>{held === null ? 'unreadable' : held ? held.map(each => each.key).join(',') || 'none' : 'reading'}</p>; }
 await render(<><Show/></>);
 await expect.poll(() => document.querySelector('[data-refused]')?.textContent, { timeout: 2000 }).toBe('linear');
 await expect.poll(() => lists.length, { timeout: 2000 }).toBe(1);
 const other = new BroadcastChannel('gtmworks-apps');
 try {
  other.postMessage({ company, person: '' });
  await expect.poll(() => lists.length, { timeout: 2000 }).toBe(2);
  lists[0](new Response('{}', { status: 403 }));
  await new Promise(resolve => setTimeout(resolve, 50));
  lists[1](new Response('{}', { status: 500 }));
  await expect.poll(() => document.querySelector('[data-refused]')?.textContent, { timeout: 2000 }).toBe('unreadable');
 } finally { other.close(); }
});

// #3252: a list carried forward by a failed read is still not this tab's own read, and a refusal is remembered, so a kept list
// is never left shown, nor drawn later, for a person the server refused.
test('a kept list a failed read carried forward is dropped when the retired read it replaced is refused after it', async () => {
 const lists = answeredByHand([item('linear', 'connected')]);
 const company = `c-carried-refused-${++companies}`;
 const reader = { company, person: '' };
 function Show() { const held = useCompanyApps(reader); return <p data-carried>{held === null ? 'unreadable' : held ? held.map(each => each.key).join(',') || 'none' : 'reading'}</p>; }
 await render(<><Show/></>);
 await expect.poll(() => document.querySelector('[data-carried]')?.textContent, { timeout: 2000 }).toBe('linear');
 await expect.poll(() => lists.length, { timeout: 2000 }).toBe(1);
 const other = new BroadcastChannel('gtmworks-apps');
 try {
  other.postMessage({ company, person: '' });
  await expect.poll(() => lists.length, { timeout: 2000 }).toBe(2);
  lists[1](new Response('{}', { status: 500 }));
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(document.querySelector('[data-carried]')?.textContent, 'the failed read carries the kept list forward').toBe('linear');
  lists[0](new Response('{}', { status: 403 }));
  await expect.poll(() => document.querySelector('[data-carried]')?.textContent, { timeout: 2000 }).toBe('unreadable');
 } finally { other.close(); }
});

test('a kept list that answers after a retired read was refused is not drawn', async () => {
 const lists: ((response: Response) => void)[] = []; const kept: ((response: Response) => void)[] = [];
 vi.stubGlobal('fetch', (url: string) => {
  const address = new URL(url, 'http://gtm.test');
  if (address.searchParams.has('kept')) return new Promise<Response>(resolve => kept.push(resolve));
  if (address.searchParams.has('test')) return Promise.resolve(tested('connected'));
  return new Promise<Response>(resolve => lists.push(resolve));
 });
 const company = `c-refused-before-kept-${++companies}`;
 const reader = { company, person: '' };
 function Show() { const held = useHeldApps(reader); return <p data-late>{held === null ? 'unreadable' : held ? held.map(each => each.key).join(',') || 'none' : 'reading'}</p>; }
 await render(<><Show/></>);
 void readApps(reader, { now: true });
 await expect.poll(() => lists.length, { timeout: 2000 }).toBe(1);
 void appsChanged(reader);
 await expect.poll(() => lists.length, { timeout: 2000 }).toBe(2);
 await expect.poll(() => kept.length, { timeout: 2000 }).toBe(2);
 lists[0](new Response('{}', { status: 403 }));
 await new Promise(resolve => setTimeout(resolve, 50));
 kept.forEach(answer => answer(Response.json({ apps: [item('linear', 'connected')], readAt: 1, kept: true })));
 await new Promise(resolve => setTimeout(resolve, 100));
 expect(document.querySelector('[data-late]')?.textContent).not.toBe('linear');
 lists[1](new Response('{}', { status: 403 }));
 await expect.poll(() => document.querySelector('[data-late]')?.textContent, { timeout: 2000 }).toBe('unreadable');
});

// #3261: an answer read for another person is not drawn, but leaves the reader settled: a list with nothing held reads as one that
// could not be read, not as reading with nothing on its way.
test('a list answered for another person than the one the tab draws is not drawn for them, and reads as unreadable, not reading', async () => {
 vi.stubGlobal('fetch', (url: string) => {
  const address = new URL(url, 'http://gtm.test');
  if (address.searchParams.has('kept')) return Promise.resolve(Response.json({ apps: [item('notion', 'connected')], readAt: 1, kept: true, person: 'p-other' }));
  if (address.searchParams.has('test')) return Promise.resolve(Response.json({ state: 'connected', agents: [{ id: 'a-1', state: 'connected' }], person: 'p-other' }));
  return Promise.resolve(Response.json({ apps: [item('linear', 'connected')], person: 'p-other' }));
 });
 const company = `c-other-person-${++companies}`;
 const reader = { company, person: 'p-me' };
 function Show() { useSignedIn('p-me'); const held = useCompanyApps(reader, { shows: true }); const busy = useAppsBusy(reader); return <p data-whose data-busy={String(busy)}>{held === null ? 'unreadable' : held ? held.map(each => each.key).join(',') || 'none' : 'reading'}</p>; }
 await render(<><Show/></>);
 await expect.poll(() => document.querySelector('[data-whose]')?.textContent, { timeout: 2000 }).toBe('unreadable');
 expect(document.querySelector('[data-whose]')?.getAttribute('data-busy')).toBe('false');
});

// A failed test's retry is held by the case instead of a timer (#3272), so none outlives the case into a later one's stub. Only
// the pauses `testApp` waits before a retry are held; every other timer runs.
const retryPauses = new Set<number | undefined>([3000, 10000, 30000]);
function heldRetries() {
 const retries: (() => void)[] = [];
 const real = globalThis.setTimeout;
 const spy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((run: () => void, ms?: number) => {
  if (retryPauses.has(ms)) { retries.push(run); return 0 as unknown as ReturnType<typeof setTimeout>; }
  return real(run, ms);
 }) as typeof setTimeout);
 return { retries, restore: () => spy.mockRestore() };
}

test('an app\'s test answered for another person than the one the tab draws does not change the app', async () => {
 vi.stubGlobal('fetch', (url: string) => {
  const address = new URL(url, 'http://gtm.test');
  if (address.searchParams.has('kept')) return Promise.resolve(Response.json({ kept: false, person: 'p-mine' }));
  if (address.searchParams.has('test')) return Promise.resolve(Response.json({ state: 'connected', agents: [{ id: 'a-1', state: 'connected' }], person: 'p-other' }));
  return Promise.resolve(Response.json({ apps: [item('linear', 'checking')], person: 'p-mine' }));
 });
 const company = `c-other-test-${++companies}`;
 const reader = { company, person: 'p-mine' };
 const asked = vi.fn();
 const real = globalThis.fetch; vi.stubGlobal('fetch', (url: string) => { if (url.includes('&test=')) asked(); return real(url); });
 const pending = heldRetries();
 try {
  function Show({ person }: { person: string }) { useSignedIn(person); const held = useCompanyApps(reader, { shows: true }); return <p data-test-whose>{held?.find(each => each.key === 'linear')?.state ?? 'none'}</p>; }
  const screen = await render(<><Show person="p-mine"/></>);
  await expect.poll(() => document.querySelector('[data-test-whose]')?.textContent, { timeout: 2000 }).toBe('checking');
  await expect.poll(() => asked.mock.calls.length, { timeout: 2000 }).toBe(1);
  await expect.poll(() => pending.retries.length, { timeout: 2000, message: 'the foreign answer is a failed test, asked again' }).toBe(1);
  expect(document.querySelector('[data-test-whose]')?.textContent).toBe('checking');
  // The case ends with another person signed in, so the retry it holds no longer speaks for its reader and sends nothing.
  await screen.rerender(<><Show person="p-gone"/></>);
  pending.retries.splice(0).forEach(retry => retry());
  await new Promise(resolve => setTimeout(resolve, 100));
  expect(asked.mock.calls.length, 'the retry of the person before sends no test').toBe(1);
  expect(pending.retries, 'no retry is left for a later case').toEqual([]);
 } finally { pending.restore(); }
});

test('an app\'s test answered for another person each time ends, after its retries, with the app no longer awaited', async () => {
 const asked = vi.fn();
 vi.stubGlobal('fetch', (url: string) => {
  const address = new URL(url, 'http://gtm.test');
  if (address.searchParams.has('kept')) return Promise.resolve(Response.json({ kept: false }));
  if (address.searchParams.has('test')) { asked(); return Promise.resolve(Response.json({ state: 'connected', agents: [{ id: 'a-1', state: 'connected' }], person: 'p-other' })); }
  return Promise.resolve(Response.json({ apps: [item('linear', 'checking')], person: 'p-mine' }));
 });
 // The pauses between a failed test and the next are cut short, so the five retries run within the case.
 const real = globalThis.setTimeout;
 const quick = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((run: () => void, ms?: number) => real(run, ms !== undefined && ms >= 3000 ? 1 : ms)) as typeof setTimeout);
 try {
  const company = `c-other-test-retries-${++companies}`;
  const reader = { company, person: 'p-mine' };
  function Show() { useSignedIn('p-mine'); const held = useCompanyApps(reader, { shows: true }); const busy = useAppsBusy(reader); return <p data-retried data-busy={String(busy)}>{held?.find(each => each.key === 'linear')?.state ?? 'none'}</p>; }
  await render(<><Show/></>);
  await expect.poll(() => asked.mock.calls.length, { timeout: 4000 }).toBe(6);
  await expect.poll(() => document.querySelector('[data-retried]')?.getAttribute('data-busy'), { timeout: 2000 }).toBe('false');
  expect(document.querySelector('[data-retried]')?.textContent, 'the app no test answered for this person is not left checking').toBe('unchecked');
 } finally { quick.mockRestore(); }
});

// #3261: a refusal is the person's, of the Company: a list the web process kept, carried forward by a read that failed, is
// dropped, and its kept answers are not drawn after it.
test('a refusal drops a list a failed read carried forward, and its later kept answer', async () => {
 const lists: ((response: Response) => void)[] = [];
 let kept: object = { apps: [item('linear', 'connected')], readAt: 1, kept: true };
 vi.stubGlobal('fetch', (url: string) => {
  const address = new URL(url, 'http://gtm.test');
  if (address.searchParams.has('kept')) return Promise.resolve(Response.json(kept));
  if (address.searchParams.has('test')) return Promise.resolve(tested('connected'));
  return new Promise<Response>(resolve => lists.push(resolve));
 });
 const company = `c-refused-carried-${++companies}`;
 const reader = { company, person: '' };
 const words = (held: AppItem[] | null | undefined) => held === null ? 'unreadable' : held ? held.map(each => each.key).join(',') || 'none' : 'reading';
 function Show() { return <p data-carried-refused>{words(useHeldApps(reader))}</p>; }
 await render(<><Show/></>);
 const shown = () => document.querySelector('[data-carried-refused]')?.textContent;
 void readApps(reader, { now: true });
 await expect.poll(shown, { timeout: 2000 }).toBe('linear');
 await expect.poll(() => lists.length, { timeout: 2000 }).toBe(1);
 lists[0](new Response('{}', { status: 500 }));
 await new Promise(resolve => setTimeout(resolve, 50));
 expect(shown(), 'the failed read carries the kept list forward').toBe('linear');
 kept = { kept: false };
 void readApps(reader, { now: true });
 await expect.poll(() => lists.length, { timeout: 2000 }).toBe(2);
 lists[1](new Response('{}', { status: 403 }));
 await expect.poll(shown, { timeout: 2000 }).toBe('unreadable');
 kept = { apps: [item('notion', 'connected')], readAt: 1, kept: true };
 void readApps(reader, { now: true });
 await expect.poll(() => lists.length, { timeout: 2000 }).toBe(3);
 await new Promise(resolve => setTimeout(resolve, 100));
 expect(shown(), 'a kept answer after the refusal is not drawn').toBe('unreadable');
 lists[2](new Response('{}', { status: 500 }));
 await new Promise(resolve => setTimeout(resolve, 50));
 expect(shown()).toBe('unreadable');
});

// #3262: a refusal names whom it refused. One of another person (another tab signed in as someone without access) is an
// answer for someone else: this reader's kept list stays, and their kept answers are still drawn; one of this person drops it.
test('a refusal naming another person keeps this reader\'s kept list; one naming this person drops it', async () => {
 let refused = 'p-other';
 let kept = [item('linear', 'connected')];
 vi.stubGlobal('fetch', (url: string) => {
  const address = new URL(url, 'http://gtm.test');
  if (address.searchParams.has('kept')) return Promise.resolve(Response.json({ apps: kept, readAt: 1, kept: true, person: 'p-me' }));
  if (address.searchParams.has('test')) return Promise.resolve(Response.json({ state: 'connected', agents: [{ id: 'a-1', state: 'connected' }], person: 'p-me' }));
  return Promise.resolve(Response.json({ error: 'appsNotAllowed', person: refused }, { status: 403 }));
 });
 const company = `c-refused-whom-${++companies}`; const other = `c-refused-me-${++companies}`;
 const later = `c-refused-later-${++companies}`;
 const english = { company, person: 'p-me' }; const fresh = { company: later, person: 'p-me' };
 const mine = { company: other, person: 'p-me' };
 const words = (held: AppItem[] | null | undefined) => held === null ? 'unreadable' : held ? held.map(each => each.key).join(',') || 'none' : 'reading';
 function Show() { useSignedIn('p-me'); return <><p data-en>{words(useHeldApps(english))}</p><p data-fresh>{words(useHeldApps(fresh))}</p><p data-mine>{words(useHeldApps(mine))}</p></>; }
 await render(<><Show/></>);
 const text = (part: string) => document.querySelector(`[data-${part}]`)?.textContent;
 await readApps(english, { now: true });
 await new Promise(resolve => setTimeout(resolve, 50));
 expect(text('en'), 'the refusal of another person leaves this reader\'s kept list').toBe('linear');
 kept = [item('notion', 'connected')];
 await readApps(fresh, { now: true });
 await expect.poll(() => text('fresh'), { timeout: 2000, message: 'a later kept answer is drawn' }).toBe('notion');
 refused = 'p-me'; kept = [item('linear', 'connected')];
 await readApps(mine, { now: true });
 await expect.poll(() => text('mine'), { timeout: 2000 }).toBe('unreadable');
});

// #3272: a failed test's retry is sent only while its list and sign-in still wait for it.
const testedFor = (person: string) => Response.json({ state: 'connected', agents: [{ id: 'a-1', state: 'connected' }], person });
test('a failed test\'s retry for a list read again sends nothing, and leaves the new list\'s test to settle the apps', async () => {
 const asked = engine([item('linear', 'checking')]);
 const pending = heldRetries();
 try {
  const company = `c-retry-relisted-${++companies}`;
  const reader = { company, person: 'p-owner' };
  function Show() { useSignedIn('p-owner'); useCompanyApps(reader, { shows: true }); return <p data-relisted data-busy={String(useAppsBusy(reader))}/>; }
  await render(<><Show/></>);
  const busy = () => document.querySelector('[data-relisted]')?.getAttribute('data-busy');
  await expect.poll(() => asked.answers.length, { timeout: 4000 }).toBe(1);
  asked.answers[0](new Response('', { status: 502 }));
  await expect.poll(() => pending.retries.length, { timeout: 2000 }).toBe(1);
  await readApps(reader, { now: true });
  await expect.poll(() => asked.answers.length, { timeout: 4000, message: 'the new list tests the app' }).toBe(2);
  pending.retries.splice(0).forEach(retry => retry());
  await new Promise(resolve => setTimeout(resolve, 50));
  asked.answers[1](testedFor('p-owner'));
  await expect.poll(busy, { timeout: 2000, message: 'the new list\'s test settles the apps' }).toBe('false');
  expect(asked.tests, 'the old list\'s retry is never sent').toEqual(['linear', 'linear']);
 } finally { pending.restore(); }
});

test('a failed test\'s retry pending when another person signs in sends nothing', async () => {
 const asked = engine([item('linear', 'checking')], 'p-before');
 const pending = heldRetries();
 try {
  const company = `c-retry-sign-in-${++companies}`;
  const reader = { company, person: 'p-before' };
  function SignedIn({ person }: { person: string }) { useSignedIn(person); return null; }
  const screen = await render(<SignedIn person="p-before"/>);
  await readApps(reader, { now: true });
  await expect.poll(() => asked.answers.length, { timeout: 4000 }).toBe(1);
  asked.answers[0](new Response('', { status: 502 }));
  await expect.poll(() => pending.retries.length, { timeout: 2000 }).toBe(1);
  await screen.rerender(<SignedIn person="p-after"/>);
  pending.retries.splice(0).forEach(retry => retry());
  await new Promise(resolve => setTimeout(resolve, 100));
  expect(asked.tests, 'the retry of the person before is never sent').toEqual(['linear']);
 } finally { pending.restore(); }
});

// The server keeps each Agent's own verdict as its test ends (#2612), so a list read while an App is being tested on its Agents
// one after another names some of them connected and the rest still checking (#4455).
const halfway = (states: [string, AppItem['state']][], state: AppItem['state'] = 'connected'): AppItem =>
 ({ ...item('linear', state), agents: states.map(([id, each]) => ({ id, name: id, connection: `c-${id}`, main: id === 'a-1', own: true, state: each })) });
const states = (reader: { company: string, person: string }) => function Show() {
 const held = useCompanyApps(reader)?.find(each => each.key === 'linear');
 return <p data-state aria-busy={useAppsBusy(reader)}>{held ? `${held.state}: ${held.agents.map(agent => agent.state).join(' ')}` : 'none'}</p>;
};
const shown = () => document.querySelector('[data-state]')?.textContent;

test('an App read halfway through its test, connected on one Agent and checking on another, is tested and leaves neither checking', async () => {
 const asked = engine([halfway([['a-1', 'checking'], ['a-2', 'connected']])]);
 const reader = { company: `c-halfway-${++companies}`, person: '' };
 const Show = states(reader);
 await render(<Show/>);
 await expect.poll(shown, { timeout: 4000 }).toBe('connected: checking connected');
 await expect.poll(() => asked.tests, { timeout: 4000 }).toEqual(['linear']);
 expect(document.querySelector('[data-state]')?.getAttribute('aria-busy')).toBe('true');
 asked.answers.shift()!(new Response(JSON.stringify({ state: 'connected', agents: [{ id: 'a-1', state: 'connected' }, { id: 'a-2', state: 'connected' }] })));
 await expect.poll(shown, { timeout: 4000 }).toBe('connected: connected connected');
 expect(document.querySelector('[data-state]')?.getAttribute('aria-busy')).toBe('false');
});

test('a later list keeps the last tested state only of the Agents it reads as checking, and shows the others as it reads them', async () => {
 const lists = [[halfway([['a-1', 'checking'], ['a-2', 'checking'], ['a-3', 'checking']], 'checking')], [halfway([['a-1', 'checking'], ['a-2', 'connected'], ['a-3', 'off']])]];
 const asked = engine(lists[0]);
 const reader = { company: `c-halfway-${++companies}`, person: '' };
 const Show = states(reader);
 await render(<Show/>);
 await expect.poll(() => asked.answers.length, { timeout: 4000 }).toBe(1);
 asked.answers.shift()!(new Response(JSON.stringify({ state: 'attention', agents: ['a-1', 'a-2', 'a-3'].map(id => ({ id, state: 'attention' })) })));
 await expect.poll(shown, { timeout: 4000 }).toBe('attention: attention attention attention');
 const again = engine(lists[1]);
 await act(async () => { await readApps(reader, { now: true }); });
 expect(shown()).toBe('connected: attention connected off');
 await expect.poll(() => again.tests, { timeout: 4000 }).toEqual(['linear']);
});

// #5042: a read never answered (a phone changed network, a computer slept) kept its App on its checking line for good, with its
// place among the four reads Settings opens at once, and one of the list held every later read of it.
const stateOf = (key: string) => document.querySelector(`[data-app="${key}"]`)?.textContent;
const rowsOf = (reader: { company: string, person: string }) => function Rows() {
 const held = useCompanyApps(reader, { shows: true });
 return <>{held === null ? <p data-unread/> : held?.map(each => <p key={each.key} data-app={each.key}>{each.state}</p>)}</>;
};
const keys = ['linear', 'klaviyo', 'notion', 'canva', 'mixpanel'];

test('an App whose test is never answered is asked again and shows that answer, and the first one\'s late answer changes nothing', async () => {
 const asked = engine([item('linear', 'checking')]); fakeClock();
 const Rows = rowsOf({ company: `c-silent-test-${++companies}`, person: '' });
 await render(<Rows/>);
 await untilDrawn(() => asked.answers.length === 1, 'the test');
 // A slow App's answer is still waited for.
 await vi.advanceTimersByTimeAsync(55_000);
 expect(asked.tests).toHaveLength(1);
 await vi.advanceTimersByTimeAsync(5000 + 3000);
 expect(asked.tests).toEqual(['linear', 'linear']);
 asked.answers[1](tested('connected'));
 await untilDrawn(() => stateOf('linear') === 'connected', 'the second test\'s answer');
 asked.answers[0](tested('attention'));
 for (let task = 0; task < 5; task++) await nextTask();
 expect(stateOf('linear')).toBe('connected');
});

test('an App whose every test is never answered reads as unchecked in the end, keeping the Agents its list knew, and is no longer awaited', async () => {
 const asked = engine([halfway([['a-1', 'checking'], ['a-2', 'waiting']], 'checking')]); fakeClock();
 const Show = states({ company: `c-silent-every-${++companies}`, person: '' });
 await render(<Show/>);
 await untilDrawn(() => asked.answers.length === 1, 'the first test');
 // Six tests, each a minute, with the pauses between them: 3 s, 10 s and three of 30 s.
 await vi.advanceTimersByTimeAsync(6 * 60_000 + 103_000 - 1000);
 expect(asked.tests).toHaveLength(6);
 expect(shown()).toBe('checking: checking waiting');
 await vi.advanceTimersByTimeAsync(1000);
 await untilDrawn(() => shown() === 'waiting: unchecked waiting', 'the App no test answered');
 expect(document.querySelector('[data-state]')?.getAttribute('aria-busy')).toBe('false');
 await vi.advanceTimersByTimeAsync(120_000);
 expect(asked.tests).toHaveLength(6);
});

test('a test whose answer stops before its body ends is given up on as one never answered', async () => {
 const asked = engine([item('linear', 'checking')]); fakeClock();
 const Rows = rowsOf({ company: `c-half-test-${++companies}`, person: '' });
 await render(<Rows/>);
 await untilDrawn(() => asked.answers.length === 1, 'the test');
 asked.answers[0](new Response(new ReadableStream({ start: body => body.enqueue(new TextEncoder().encode('{"state":')) })));
 await vi.advanceTimersByTimeAsync(60_000 + 3000);
 expect(asked.tests).toEqual(['linear', 'linear']);
});

test('four tests that are never answered do not hold the fifth App\'s, whose own time starts once it is sent', async () => {
 const asked = engine(keys.map(key => item(key, 'checking'))); fakeClock();
 const Rows = rowsOf({ company: `c-silent-four-${++companies}`, person: '' });
 await render(<Rows/>);
 await untilDrawn(() => asked.answers.length === 4, 'the first four tests');
 await vi.advanceTimersByTimeAsync(60_000);
 expect(asked.tests).toEqual(keys);
 await vi.advanceTimersByTimeAsync(2000);
 asked.answers[4](tested('connected'));
 await untilDrawn(() => stateOf('mixpanel') === 'connected', 'the fifth App\'s answer');
});

for (const [how, first] of [['is never answered', null], ['stops before its body ends', '{"apps":[']] as const) test(`a list whose read ${how} reads as unreadable at its limit, and the next read of it goes and is drawn`, async () => {
 let lists = 0;
 vi.stubGlobal('fetch', (url: string) => {
  const address = new URL(url, 'http://gtm.test');
  if (address.searchParams.has('kept')) return Promise.resolve(Response.json({ kept: false }));
  if (++lists > 1) return Promise.resolve(Response.json({ apps: [item('linear', 'off')] }));
  return first === null ? new Promise<Response>(() => {}) : Promise.resolve(new Response(new ReadableStream({ start: body => body.enqueue(new TextEncoder().encode(first)) })));
 });
 fakeClock();
 const reader = { company: `c-silent-list-${++companies}`, person: '' };
 const Rows = rowsOf(reader);
 await render(<Rows/>);
 await untilDrawn(() => lists === 1, 'the read of the list');
 // Until its limit it is one a slow Engine may still answer: the next part to ask is given that read.
 await vi.advanceTimersByTimeAsync(55_000);
 void readApps(reader, { now: true });
 expect(lists).toBe(1);
 await vi.advanceTimersByTimeAsync(5000);
 await untilDrawn(() => document.querySelector('[data-unread]') !== null, 'the list that could not be read');
 void readApps(reader, { now: true });
 expect(lists).toBe(2);
 await untilDrawn(() => stateOf('linear') === 'off', 'the second read\'s list');
});

test('a token typed on one app\u2019s page is not in the field of the next app\u2019s page', async () => {
 const header = (key: string): AppItem => ({ ...item(key, 'off'), auth: 'header' });
 engine([header('linear'), header('notion')]);
 const company = `c-token-${++companies}`;
 const page = (app: string) => <AppsSheetProvider company={company} person="p-owner" owner><div className="gw"><AppsSection slug="pq" company={company} owner app={app} failed={false}/></div></AppsSheetProvider>;
 const screen = await render(page('linear'));
 const token = () => document.querySelector<HTMLInputElement>('#app-token');
 await expect.poll(() => !!token(), { timeout: 4000 }).toBe(true);
 await userEvent.fill(token()!, 'made-up-token');
 await screen.rerender(page('notion'));
 await expect.poll(() => document.querySelector('.sov-apps')?.textContent).toContain('Notion');
 expect(token()!.value).toBe('');
});

