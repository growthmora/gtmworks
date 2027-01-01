import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cutOffSince, doubtReach, onReach, reaches, reopens } from '@/lib/install-reach';

// #5796: the one place of a page that knows whether the install answers, and the one rule by which what it holds open is opened again.
// That a page's own sockets and reads follow it is their tests' (board-live, page-open, live-steps); the whole, tests/device-app-offline.spec.ts.
let answers: boolean, asked: number, seen = 'visible';
const seconds = (count: number) => vi.advanceTimersByTimeAsync(count * 1000);
const undo: (() => void)[] = [];
beforeEach(() => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
 answers = true; asked = 0; seen = 'visible'; vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => seen as DocumentVisibilityState);
 vi.stubGlobal('fetch', async (address: string) => { expect(address).toBe('/api/health'); asked++; if (!answers) throw new TypeError('Failed to fetch'); return new Response(null); });
});
afterEach(async () => {
 // The page has one state for its life: each test leaves it in reach.
 answers = true; window.dispatchEvent(new Event('online')); await seconds(1); undo.splice(0).forEach(each => each());
 vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks();
});
const told = () => { const goOn = vi.fn<() => void>(), cut = vi.fn<() => void>(); undo.push(onReach(goOn, cut)); return { goOn, cut }; };

test('one request lost is no cut; an install that misses twice is one, since the first miss, and it is asked with growing waits until it answers', async () => {
 const part = told(); doubtReach(); await seconds(0); expect([cutOffSince(), part.cut.mock.calls.length]).toEqual([null, 0]);
 answers = false; const from = Date.now(); doubtReach(); doubtReach(); await seconds(0); expect([asked, cutOffSince()]).toEqual([2, null]);
 await seconds(1); expect(cutOffSince()).toBe(from); expect(part.cut).toHaveBeenCalledOnce();
 // After 3, 10, 30 and 30 seconds more.
 asked = 0; await seconds(73); expect(asked).toBe(4); expect(part.goOn).not.toHaveBeenCalled();
 answers = true; await seconds(30); expect([cutOffSince(), part.goOn.mock.calls.length]).toEqual([null, 1]);
 await seconds(120); expect(asked).toBe(5);
});

test('a browser off its network is cut off at once, and the network back, the install is asked at once and the parts go on as it answers', async () => {
 const part = told(); answers = false; window.dispatchEvent(new Event('offline')); expect(cutOffSince()).toBe(Date.now()); expect(part.cut).toHaveBeenCalledOnce();
 // A part that begins on a page cut off is told so.
 expect(told().cut).toHaveBeenCalledOnce();
 await seconds(60); window.dispatchEvent(new Event('online')); await seconds(0); expect(part.goOn).not.toHaveBeenCalled(); expect(cutOffSince()).not.toBeNull();
 answers = true; await seconds(1); expect(part.goOn).toHaveBeenCalledOnce(); expect(cutOffSince()).toBeNull();
});

test('a computer that slept is tried at once as it wakes, on the page in sight', async () => {
 const beat = () => { document.dispatchEvent(new Event('visibilitychange')); };
 beat(); const part = told(); await seconds(5); beat(); expect(part.goOn).not.toHaveBeenCalled();
 vi.setSystemTime(Date.now() + 600_000); beat(); expect(part.goOn).toHaveBeenCalledOnce();
 seen = 'hidden'; vi.setSystemTime(Date.now() + 600_000); beat(); expect(part.goOn).toHaveBeenCalledOnce();
 // Found awake while it was out of sight, it is tried as it is seen again.
 seen = 'visible'; beat(); expect(part.goOn).toHaveBeenCalledTimes(2); beat(); expect(part.goOn).toHaveBeenCalledTimes(2);
});

test('an answer of the gateway with no server behind it is none, and one of the install with another status is one', async () => {
 let status = 502; vi.stubGlobal('fetch', async () => new Response(null, { status })); expect(await Promise.all([reaches(), seconds(2)])).toEqual([false, vi]);
 status = 404; await seconds(5); expect(cutOffSince()).toBeNull(); expect(await Promise.all([reaches(), seconds(1)])).toEqual([true, vi]);
});

test('what stays open is opened again after 1, 3, 10 and 30 seconds while the install answers, at once once it does again, and never once it is not wanted', async () => {
 const open = vi.fn<() => void>(), again = reopens(open); undo.push(again.end);
 for (const wait of [1, 3, 10, 30, 30]) { open.mockClear(); again.closed(); expect(again.waits()).toBe(true); await seconds(wait - 0.1); expect(open).not.toHaveBeenCalled(); await seconds(0.2); expect(open).toHaveBeenCalledOnce(); }
 again.opened(); open.mockClear(); again.closed(); await seconds(1); expect(open, 'it worked, so the first wait again').toHaveBeenCalledOnce();
 open.mockClear(); again.closed(true); expect(open, 'another process of the server has it now').toHaveBeenCalledOnce();
 answers = false; open.mockClear(); again.closed(); await seconds(60); expect(open, 'no try into the cut').not.toHaveBeenCalled();
 answers = true; window.dispatchEvent(new Event('online')); await seconds(0); expect(open).toHaveBeenCalledOnce();
 open.mockClear(); again.closed(); again.end(); await seconds(60); expect(open).not.toHaveBeenCalled();
});
