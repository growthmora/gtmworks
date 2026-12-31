import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { committed, follow, opened, router, written, type State } from '@/device/router';

// The Device app's router apart from the page it draws (#5783): what it asks for, and which answer the page is drawn from, when
// one thing is asked for before the last is drawn. tests/device-app.spec.ts and the specs of tests/doors.ts prove it whole.
const home = '/c/saltmarsh/conversations';
const here = location.href;
let asked: string[], state: State, waiting: ((state: State) => State)[], stop: () => void;
/** React's part: the changes that waited are applied in order, then the page is on. */
const drawn = () => { for (const next of waiting.splice(0)) state = next(state); written(state); committed(state); return state; };
const screenOf = async () => ((await state.reads.screen)?.data as { answer: number }).answer;
beforeEach(() => {
 history.pushState(null, '', home); asked = []; waiting = [];
 vi.stubGlobal('fetch', async (address: string) => { asked.push(address); return Response.json({ kind: 'screen', person: 'ana', data: { answer: asked.length } }); });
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
