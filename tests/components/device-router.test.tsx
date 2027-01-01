import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { linesType } from '@/lib/page-read.mjs';
import { apart } from '@/device/apart';
import { keepReads, keptAt } from '@/device/kept';
import { restOf } from '@/device/landed';
import { cutOffSince } from '@/lib/install-reach';
import { forgetReads } from '@/lib/kept-reads';
import { keepsPage } from '@/lib/quiet-moment';
import { committed, follow, followSteps, opened, router, written, type State } from '@/device/router';

// The Device app's router apart from the page it draws (#5783): what it asks for, and which answer the page is drawn from, when
// one thing is asked for before the last is drawn. tests/device-app.spec.ts and the specs of tests/doors.ts prove it whole.
const home = '/c/saltmarsh/conversations';
const here = location.href;
/** What the server answers an address, where a test says more than "a screen". */
let answers: (address: string) => Response | undefined;
let asked: string[], state: State, waiting: ((state: State) => State)[], stop: () => void;
/** React's part: the changes that waited are applied in order, then the page is on. */
const drawn = () => { for (const next of waiting.splice(0)) state = next(state); written(state); committed(state); return state; };
const screenOf = async () => ((await state.reads.screen)?.data as { answer: number }).answer;
beforeEach(() => {
 document.cookie = 'gw-device-app=on; path=/';
 history.pushState(null, '', home); asked = []; waiting = []; answers = () => undefined;
 vi.stubGlobal('fetch', async (address: string) => { asked.push(address); return answers(address) ?? Response.json({ kind: 'screen', person: 'ana', data: { answer: asked.length } }); });
 state = opened()!; written(state); committed(state);
 const stops = [follow(next => { waiting.push(next); }), followSteps()]; stop = () => stops.forEach(each => each());
 asked = [];
});
afterEach(() => { vi.restoreAllMocks(); stop(); vi.unstubAllGlobals(); history.pushState(null, '', here); });

test('a second refresh before the first is drawn is not lost: the page is drawn from the last read asked for', async () => {
 router.refresh(); router.refresh();
 drawn();
 const screens = asked.map((address, at) => [address, at + 1] as const).filter(([address]) => address.startsWith('/api/screens/conversations'));
 expect(screens).toHaveLength(2);
 expect(await screenOf()).toBe(screens[1][1]);
});

test('a refresh while a page is being opened asks for that page again, and it opens as it was asked for', async () => {
 // Counted as they are added: a browser keeps 50 entries, so the length of a full history says nothing.
 const added = vi.spyOn(history, 'pushState');
 router.push(`${home}?tab=both`); router.refresh();
 drawn();
 expect(asked.at(-2)).toContain('tab=both');
 expect(location.search).toBe('?tab=both');
 expect(added).toHaveBeenCalledTimes(1);
 // Once it is open, a refresh asks for the address as it is and adds no entry.
 router.refresh(); drawn();
 expect(state.place.ask).toContain('tab=both');
 expect(added).toHaveBeenCalledTimes(1);
});

test('a component\'s own change of the address asks for nothing and does not scroll the page again', () => {
 router.push(`${home}?tab=both`); drawn();
 expect(state.scroll).toBe(true);
 asked = [];
 history.replaceState(history.state, '', `${home}?tab=archived`); drawn();
 expect(state.search).toBe('?tab=archived');
 expect(state.scroll).toBe(false);
 expect(asked).toEqual([]);
});

const screensAsked = () => asked.filter(address => !address.startsWith('/api/screens/frame'));
const go = (to: string) => Response.json({ kind: 'go', to });

test('Work opens the board it is sent to inside the app, as one step of the history', async () => {
 answers = address => address.startsWith('/api/screens/section') ? go('/c/saltmarsh/work/kanban?board=b1') : undefined;
 const added = vi.spyOn(history, 'pushState');
 router.push('/c/saltmarsh/work');
 await expect.poll(() => screensAsked().at(-1)).toContain('/api/screens/kanban');
 drawn();
 expect(state.place.screen).toBe('kanban');
 expect(location.pathname + location.search).toBe('/c/saltmarsh/work/kanban?board=b1');
 expect(added).toHaveBeenCalledTimes(1);
});

test('a page sent on after another was asked for leads nowhere: the last one asked for opens', async () => {
 let send: (answer: Response) => void = () => {};
 vi.stubGlobal('fetch', (address: string) => { asked.push(address); return address.startsWith('/api/screens/section') ? new Promise<Response>(done => { send = done; }) : Promise.resolve(Response.json({ kind: 'screen', person: 'ana', data: {} })); });
 router.push('/c/saltmarsh/work'); router.push('/c/saltmarsh/numbers');
 send(go('/c/saltmarsh/work/kanban')); await new Promise(done => setTimeout(done));
 drawn();
 expect(state.place.screen).toBe('numbers');
 expect(screensAsked().some(address => address.startsWith('/api/screens/kanban'))).toBe(false);
});

test('Back to a page whose address a component changed in place draws it from what it was drawn from', async () => {
 router.push('/c/saltmarsh/work/kanban'); drawn();
 history.replaceState(history.state, '', '/c/saltmarsh/work/kanban?board=b2'); drawn();
 const { screen } = state.reads;
 router.push('/c/saltmarsh/numbers'); drawn();
 asked = [];
 history.back(); await expect.poll(() => waiting.length).toBeGreaterThan(0); drawn();
 expect(state.search).toBe('?board=b2');
 expect(state.reads.screen).toBe(screen);
 expect(asked).toEqual([]);
});

test('a page that draws its head first is given it before the rest has come, and a rest that failed is a failed read', async () => {
 let out!: ReadableStreamDefaultController<string>;
 answers = address => address.startsWith('/api/screens/log') ? new Response(new ReadableStream<string>({ start(to) { out = to; } }).pipeThrough(new TextEncoderStream()), { headers: { 'Content-Type': linesType } }) : undefined;
 // One line of the answer may come in two pieces.
 const open = async (address: string) => { router.push(address); drawn(); await expect.poll(() => screensAsked().at(-1)).toContain('/api/screens/log'); out.enqueue('{"kind":"screen","person":"ana",'); out.enqueue('"data":{"role":"owner"},"coming":["rest"]}\n'); return state.reads.screen; };
 const page = await open('/c/saltmarsh/log');
 expect(page).toMatchObject({ kind: 'screen', data: { role: 'owner' } });
 out.enqueue('{"part":"rest","value":{"count":3}}\n'); out.close();
 expect(await restOf(page!.data as object)).toEqual({ count: 3 });
 const failed = await open('/c/saltmarsh/log?who=s'); out.enqueue('{"part":"rest"}\n'); out.close();
 await expect(restOf(failed!.data as object)).rejects.toThrow('The server could not read the rest');
 const cut = await open('/c/saltmarsh/log?who=t'); out.close();
 await expect(restOf(cut!.data as object)).rejects.toThrow('ended before all of it had come');
});

test('a screen that stands alone is drawn with no frame, whatever the frame\'s own read says', async () => {
 answers = address => address.startsWith('/api/screens/frame') ? go('/no-company') : address.startsWith('/api/screens/plan') ? Response.json({ kind: 'screen', person: 'pia', alone: true, data: {} }) : undefined;
 router.push('/c/elsewhere/plan/b/b1'); drawn();
 expect(await state.reads.to).toBeNull();
 expect(await state.reads.frame).toBeNull();
 expect((await state.reads.screen)?.person).toBe('pia');
});

test('a page whose rest could not be read is asked again when it is opened again', async () => {
 answers = address => address.startsWith('/api/screens/numbers') ? new Response('{"kind":"screen","person":"ana","data":{},"coming":["rest"]}\n{"part":"rest"}\n', { headers: { 'Content-Type': linesType } }) : undefined;
 router.push('/c/saltmarsh/numbers?period=30'); drawn(); await expect(restOf((await state.reads.screen)!.data as object)).rejects.toThrow('could not read the rest');
 router.push(home); drawn(); asked = []; answers = () => undefined;
 router.push('/c/saltmarsh/numbers?period=30'); drawn();
 expect(screensAsked()).toHaveLength(1);
 expect(await screenOf()).toBe(1);
});

test('the code of a page is asked for with its read, once, and again after it did not come', async () => {
 const load = vi.fn(async () => { throw new Error('Not here'); });
 apart(['whiteboards'], load);
 router.push('/c/saltmarsh/work/whiteboards'); await new Promise(done => setTimeout(done)); drawn();
 expect(load).toHaveBeenCalledTimes(1);
 load.mockImplementation(async () => undefined as never);
 router.push(home); drawn(); router.push('/c/saltmarsh/work/whiteboards'); drawn(); router.push('/c/saltmarsh/work/whiteboards'); drawn();
 expect(load).toHaveBeenCalledTimes(2);
});

test('with no connection the code of a page waits for it, as its read does', async () => {
 const load = vi.fn(async () => undefined), network = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
 apart(['whiteboard'], load);
 router.push('/c/saltmarsh/work/whiteboards/w1'); drawn();
 expect(load).not.toHaveBeenCalled();
 network.mockReturnValue(true); window.dispatchEvent(new Event('online'));
 await expect.poll(() => load.mock.calls.length).toBe(1);
});

test('a page taken away to save what it holds, on the way to a page of the server\'s, makes no step of the history', async () => {
 // The browser's own way out is held shut: this page is the test's.
 vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
 vi.stubGlobal('fetch', (address: string) => address.startsWith('/api/') ? Promise.resolve(Response.json({ kind: 'screen', person: 'ana', data: {} })) : new Promise<Response>(() => {}));
 const asks = (event: Event) => event.preventDefault(); window.addEventListener('beforeunload', asks);
 try {
  router.push(`${home}?tab=both`); drawn();
  const added = vi.spyOn(history, 'pushState');
  router.push('/c/saltmarsh/chats'); await expect.poll(() => waiting.length).toBe(2); drawn();
  expect(state).toMatchObject({ leaving: true, gone: true });
  expect(added).not.toHaveBeenCalled();
 } finally { window.removeEventListener('beforeunload', asks); }
});

test('a page that is not there says so, wherever the frame would send the person', async () => {
 answers = address => address.startsWith('/api/screens/frame') ? go('/no-company?removed=Elsewhere') : address.startsWith('/api/screens/plan') ? Response.json({ kind: 'missing' }) : undefined;
 router.push('/c/removed/plan/c/k1'); drawn();
 expect(await state.reads.to).toBeNull();
 expect(await state.reads.screen).toBeNull();
});

test('a section of Settings is asked for with the frame of Settings, the Company\'s frame on the page stays, and a fragment goes on with the person', async () => {
 router.push('/c/saltmarsh/settings?section=members'); drawn();
 expect(asked).toEqual(['/api/screens/settings-section?slug=saltmarsh&section=members', '/api/screens/settings?slug=saltmarsh']);
 asked = []; router.push('/c/saltmarsh/agents/a1/tools#set-h-tools'); drawn();
 expect(asked).toEqual(['/api/screens/agent?slug=saltmarsh&agent=a1&tab=tools']);
 expect([location.pathname, location.hash]).toEqual(['/c/saltmarsh/agents/a1/tools', '#set-h-tools']);
});

test('with no connection a page of the server\'s is waited for with this one in place, and another page asked for meanwhile is the one that opens', async () => {
 vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
 let reached = () => {};
 vi.stubGlobal('fetch', async (address: string) => { asked.push(address); if (address.startsWith('/api/')) return Response.json({ kind: 'screen', person: 'ana', data: { answer: 1 } });
  await new Promise<void>(done => { reached = done; }); return new Response(null); });
 router.push('/c/saltmarsh/numbers-of-the-server'); drawn();
 expect(asked).toEqual(['/manifest.webmanifest']);
 expect([state.leaving, location.pathname]).toEqual([true, home]);
 router.push(`${home}?tab=both`); drawn(); reached(); await screenOf();
 expect([state.leaving, location.pathname, location.search]).toEqual([false, home, '?tab=both']);
});

test('a refresh while a page is being opened keeps the fragment it was asked for with, for where the person is sent on to', async () => {
 vi.stubGlobal('fetch', async (address: string) => { asked.push(address); return Response.json(address.includes('settings-section') ? { kind: 'go', to: home } : { kind: 'screen', person: 'ana', data: { answer: 1 } }); });
 router.push('/c/saltmarsh/settings?section=agents&agent=a1#set-h-tools'); router.refresh();
 // Sent on to a moved screen, the app opens it itself (#5792).
 await expect.poll(() => waiting.length).toBe(3); drawn();
 expect(location.hash).toBe('#set-h-tools');
 expect(location.pathname).toBe(home);
});

test('once the app is turned off the next page is the server\'s, and a refresh while it waits for a connection does not stop the way there', async () => {
 document.cookie = 'gw-device-app=; path=/; max-age=0';
 vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
 let reached = () => {};
 vi.stubGlobal('fetch', async (address: string) => { asked.push(address); await new Promise<void>(done => { reached = done; }); return new Response(null); });
 router.push(`${home}#next`); router.refresh(); drawn();
 expect(asked).toEqual(['/manifest.webmanifest']);
 expect([state.leaving, location.hash]).toEqual([true, '']);
 reached();
 await expect.poll(() => location.hash).toBe('#next');
});

// #5796: the screen under a person's words while the install, or its release, changes.
test('a page read again and answered by a newer release stays as it is while a load would lose something on it', async () => {
 const own = process.env.NEXT_DEPLOYMENT_ID; process.env.NEXT_DEPLOYMENT_ID = 'gA'; const end = keepsPage(() => true);
 try {
  vi.stubGlobal('fetch', async (address: string) => { asked.push(address); return Response.json({ kind: 'screen', person: 'ana', data: { answer: 9 } }, { headers: { 'x-gtmworks-build': 'gB' } }); });
  const before = state.reads; router.refresh(); await expect.poll(() => waiting.length).toBe(2); drawn();
  expect(state.reads).toBe(before); expect([state.leaving, location.pathname]).toEqual([false, home]); expect(await screenOf()).toBeLessThan(9);
 } finally { end(); process.env.NEXT_DEPLOYMENT_ID = own; }
});

test('a page of the server\'s is waited for while the install does not answer, though the browser is on its network', async () => {
 window.dispatchEvent(new Event('offline')); let reached = () => {};
 try {
  vi.stubGlobal('fetch', async (address: string) => { asked.push(address); await new Promise<void>(done => { reached = done; }); return new Response(null); });
  router.push('/c/saltmarsh/numbers-of-the-server'); drawn(); expect(asked).toEqual(['/manifest.webmanifest']); expect([state.leaving, location.pathname]).toEqual([true, home]);
  router.push(home);
 } finally { vi.stubGlobal('fetch', async () => new Response(null)); window.dispatchEvent(new Event('online')); reached(); await expect.poll(cutOffSince).toBeNull(); }
});

test('a page drawn from the last reads is read from the install as soon as it answers', async () => {
 const fetched = window.fetch, person = '20000000-0000-4000-8000-00000000000a'; document.cookie = `sb-test-auth-token=base64-${btoa(JSON.stringify({ access_token: `h.${btoa(JSON.stringify({ sub: person }))}.s` }))}; path=/; max-age=600`;
 let there = true, answer = 1; const ask = async (address: string) => { asked.push(address); if (!there) throw new TypeError('Failed to fetch'); return address.startsWith('/api/screens/') ? Response.json({ kind: 'screen', person, data: { answer: answer++ } }) : new Response(null); };
 vi.stubGlobal('fetch', ask); keepReads();
 try {
  router.refresh(); drawn(); const read = await screenOf(), at = state.place.ask; await expect.poll(async () => !!await caches.match(at)).toBe(true);
  there = false; window.dispatchEvent(new Event('offline')); router.refresh(); drawn(); expect(await screenOf()).toBe(read); expect(keptAt(at)).not.toBeNull();
  there = true; asked = []; window.dispatchEvent(new Event('online')); await expect.poll(() => asked.filter(address => address === at).length).toBe(1); drawn(); expect(await screenOf()).toBeGreaterThan(read); expect(keptAt(at)).toBeNull();
 } finally { window.fetch = fetched; document.cookie = 'sb-test-auth-token=; path=/; max-age=0'; await forgetReads(); }
});
