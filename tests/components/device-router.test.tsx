import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { partsType } from '@/lib/page-read.mjs';
import { drawWith } from '@/device/reads';
import { committed, follow, opened, router, written, type State } from '@/device/router';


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
// What draws a screen, and the code it brings, are no matter of the router's.
drawWith(async () => () => null);
beforeEach(() => {
 history.pushState(null, '', home); asked = []; waiting = []; answers = () => undefined;
 vi.stubGlobal('fetch', async (address: string) => { asked.push(address); return answers(address) ?? Response.json({ kind: 'screen', person: 'ana', data: { answer: asked.length } }); });
 state = opened()!; written(state); committed(state);
 stop = follow(next => { waiting.push(next); });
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
 let send = (_answer: Response) => {};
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
 answers = address => address.startsWith('/api/screens/log') ? new Response(new ReadableStream<string>({ start(to) { out = to; } }).pipeThrough(new TextEncoderStream()), { headers: { 'Content-Type': partsType } }) : undefined;
 // One line of the answer may come in two pieces.
 const open = async (address: string) => { router.push(address); drawn(); await expect.poll(() => screensAsked().at(-1)).toContain('/api/screens/log'); out.enqueue('{"kind":"screen","person":"ana",'); out.enqueue('"data":{"role":"owner"}}\n'); return state.reads.screen; };
 const page = await open('/c/saltmarsh/log');
 expect(page).toMatchObject({ kind: 'screen', data: { role: 'owner' } });
 out.enqueue('{"rest":{"count":3}}\n'); out.close();
 expect(await page!.rest).toEqual({ count: 3 });
 const failed = await open('/c/saltmarsh/log?who=s'); out.enqueue('{"error":"screenUnread"}\n'); out.close();
 await expect(failed!.rest).rejects.toThrow('/api/screens/log was answered with status 503');
 const cut = await open('/c/saltmarsh/log?who=t'); out.close();
 await expect(cut!.rest).rejects.toThrow('ended before its last line');
});

test('a screen that stands alone is drawn with no frame, whatever the frame\'s own read says', async () => {
 answers = address => address.startsWith('/api/screens/frame') ? go('/no-company') : address.startsWith('/api/screens/plan') ? Response.json({ kind: 'screen', person: 'pia', alone: true, data: {} }) : undefined;
 router.push('/c/elsewhere/plan/b/b1'); drawn();
 expect(await state.reads.to).toBeNull();
 expect(await state.reads.frame).toBeNull();
 expect((await state.reads.screen)?.person).toBe('pia');
});

test('a page whose rest could not be read is asked again when it is opened again', async () => {
 answers = address => address.startsWith('/api/screens/numbers') ? new Response('{"kind":"screen","person":"ana","data":{}}\n{"error":"screenUnread"}\n', { headers: { 'Content-Type': partsType } }) : undefined;
 router.push('/c/saltmarsh/numbers?period=30'); drawn(); await expect((await state.reads.screen)!.rest).rejects.toThrow('status 503');
 router.push(home); drawn(); asked = []; answers = () => undefined;
 router.push('/c/saltmarsh/numbers?period=30'); drawn();
 expect(screensAsked()).toHaveLength(1);
 expect((await state.reads.screen)!.rest).toBeUndefined();
});

test('a page whose code did not come is asked again when it is opened again', async () => {
 drawWith(async () => { throw new Error('Not here'); });
 try { router.push('/c/saltmarsh/work/whiteboards'); drawn(); await expect(state.reads.draw).rejects.toThrow('Not here'); } finally { drawWith(async () => () => null); }
 router.push(home); drawn(); router.push('/c/saltmarsh/work/whiteboards'); drawn();
 expect(await state.reads.draw).toBeTypeOf('function');
});

test('a page that is not there says so, wherever the frame would send the person', async () => {
 answers = address => address.startsWith('/api/screens/frame') ? go('/no-company?removed=Elsewhere') : address.startsWith('/api/screens/plan') ? Response.json({ kind: 'missing' }) : undefined;
 router.push('/c/removed/plan/c/k1'); drawn();
 expect(await state.reads.to).toBeNull();
 expect(await state.reads.screen).toBeNull();
});
