import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { beforeEach, expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { PagePlace } from '@/app/page-place';

// #5363: a page that scrolls inside a box of its own comes back on Back and Forward as far down as it was left, once it is tall enough
// to; a page opened by a link stands at its top.
// What the page before this one left, read as this one's parts are first used: Back came to a list that keeps its own place (#5793).
const brought = vi.hoisted(() => { const at = '/c/nile/brought/conversations'; sessionStorage.setItem('gtmworks:over-load', JSON.stringify({ at: Date.now(), over: { [`${window.name}|place:${at}`]: { box: '.cvp', top: 900 } } })); return at; });
const router = vi.hoisted(() => ({ at: '', told: new Set<() => void>() }));
const useAddress = () => useSyncExternalStore(told => { router.told.add(told); return () => router.told.delete(told); }, () => router.at);
vi.mock('next/navigation', () => ({ usePathname: () => useAddress().split('?')[0], useSearchParams: () => new URLSearchParams(useAddress().split('?')[1]) }));

// Next's own way round: the address moves first, and the page of it is drawn after.
const drawn = () => { router.at = location.pathname + location.search; for (const each of router.told) each(); };
const link = (to: string) => { history.pushState(null, '', to); drawn(); };
const step = async (by: number) => { const gone = new Promise(done => addEventListener('popstate', done, { once: true })); history.go(by); await gone; };
/** Two frames: a scroll is told at the next one. */
const told = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
/** Longer than a page that is all in is held at its place. */
const longer = () => new Promise(done => setTimeout(done, 500));
let n = 0, base = '';
beforeEach(() => { first = { height: 3000, reads: false }; n += 1; base = `/c/nile/${n}`; link(`${base}/home`); });

/** What Settings holds as it is next drawn, or now: how tall it is, and whether a part of it is still being read. */
let first = { height: 3000, reads: false };
const holds = (height: number, reads = false) => { const part = document.querySelector('.sov-main > div')!; part.setAttribute('style', `height: ${height}px`); part.setAttribute('aria-busy', `${reads}`); };
function Page() {
 const at = useAddress();
 return <div key={at.split('?')[0]} className="app-content" style={{ height: 300, overflow: 'auto' }}>{/settings|conversations/.test(at) ? <div className={at.includes('settings') ? 'sov-main' : 'cvp'} key={at} style={{ height: 300, overflow: 'auto' }}><div style={{ height: first.height }} aria-busy={first.reads}/></div> : <div style={{ height: 3000 }}/>}</div>;
}
const draw = () => render(<><PagePlace/><Page/><button type="button">Elsewhere</button></>);
const box = () => document.querySelector<HTMLElement>('.sov-main,.cvp') ?? document.querySelector<HTMLElement>('.app-content')!;
const down = async (to: number) => { box().scrollTop = to; await told(); };

test('Back and Forward bring each page to where it was left, and a link opens it at its top', async () => {
 await draw(); await down(400);
 link(`${base}/settings?section=models`); await vi.waitFor(() => expect(box().className).toBe('sov-main')); expect(box().scrollTop).toBe(0); await down(900);
 link(`${base}/settings?section=people`); await told(); expect(box().scrollTop).toBe(0);
 await step(-1); drawn(); await expect.poll(() => box().scrollTop).toBe(900);
 await step(-1); drawn(); await expect.poll(() => [box().className, box().scrollTop]).toEqual(['app-content', 400]);
 await step(1); drawn(); await expect.poll(() => [box().className, box().scrollTop]).toEqual(['sov-main', 900]);
 link(`${base}/home`); await told(); expect([box().className, box().scrollTop]).toEqual(['app-content', 0]);
});

test('a page whose content arrives late is brought to its place then, and one left again before that keeps it', async () => {
 await draw(); link(`${base}/settings?section=models`); await told(); await down(900); link(`${base}/home`); await told();
 first.height = 500; await step(-1); drawn(); await told(); expect(box().scrollTop).toBe(200);
 link(`${base}/home`); await told(); await step(-1); drawn(); await longer();
 holds(3000); await expect.poll(() => box().scrollTop).toBe(900);
 // Tall enough at once, with a part still being read that is short for a moment as it lands: held there until it is all in.
 link(`${base}/home`); await told(); first = { height: 3000, reads: true }; await step(-1); drawn(); await told(); expect(box().scrollTop).toBe(900);
 await longer(); holds(500, true); await told(); expect(box().scrollTop).toBe(200);
 holds(3000); await expect.poll(() => box().scrollTop).toBe(900);
});

test('a page that is there at once and shorter for a moment, as its parts settle, is held at its place', async () => {
 await draw(); link(`${base}/settings?section=models`); await told(); await down(900); link(`${base}/home`); await told();
 await step(-1); drawn(); await told(); expect(box().scrollTop).toBe(900);
 holds(500); await told(); holds(3000); await expect.poll(() => box().scrollTop).toBe(900);
 // Then it is the person's to move.
 await expect.poll(async () => { await down(40); await told(); return box().scrollTop; }).toBe(40);
});

test('a person who acts before the page is all there stays where they are', async () => {
 await draw(); link(`${base}/settings?section=models`); await told(); await down(900); link(`${base}/home`); await told();
 first.height = 500; await step(-1); drawn(); await told(); await userEvent.keyboard('{Tab}');
 holds(3000); await told(); await told(); expect(box().scrollTop).toBe(200);
});

test('the page left says nothing of its place as it goes: scrolled by itself while the next is on its way', async () => {
 await draw(); await down(700);
 // Under the frame of the page on its way what it holds is out of sight, and the browser puts its box at its head.
 document.querySelector('.app-content')!.setAttribute('data-page-opening', ''); await down(0); document.querySelector('.app-content')!.removeAttribute('data-page-opening');
 link(`${base}/other`); await told(); await step(-1);
 // Back is on its way and the page left still drawn: a scroll of it is its own, not the place of the one to come.
 await down(55); drawn(); await expect.poll(() => box().scrollTop).toBe(700);
 await step(1); drawn(); await expect.poll(() => box().scrollTop).toBe(55);
});

test('an entry of the same page, as an overlay takes on a phone, moves nothing, and a link pressed after it opens at its top', async () => {
 await draw(); link(`${base}/other`); await told(); await down(300); link(`${base}/home`); await told(); await down(500);
 history.pushState(null, ''); await step(-1); await told(); expect(box().scrollTop).toBe(500);
 link(`${base}/other`); await told(); expect(box().scrollTop).toBe(0);
});

test('a link to the page Back last came to opens it at its top', async () => {
 await draw(); await down(500); link(`${base}/other`); await told();
 await step(-1); drawn(); await expect.poll(() => box().scrollTop).toBe(500);
 link(`${base}/other`); await told(); link(`${base}/home`); await told(); expect(box().scrollTop).toBe(0);
});

// #5793: a page of the Device app and one the server draws are each a load for the other.
/** What a page just loaded finds of the places the one before it left: the module as that page's own first use of it reads it. */
const found = async (type: string, time = '') => {
 const entries = vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ type } as PerformanceNavigationTiming]);
 try { const loaded = `/lib/quiet-moment.ts?${type}=${n}${time}`; return (await import(/* @vite-ignore */ loaded) as typeof import('@/lib/quiet-moment')).broughtOver('place:'); } finally { entries.mockRestore(); }
};
test('a page that goes leaves its place for the one Back loads, and one a link or a reload loads finds none', async () => {
 const at = `${base}/settings?section=models`;
 await draw(); link(at); await told(); await down(900);
 window.dispatchEvent(new Event('pagehide'));
 expect(Object.fromEntries(await found('back_forward'))).toMatchObject({ [at]: { box: '.sov-main', top: 900 } });
 expect([await found('navigate'), await found('reload')]).toEqual([[], []]);
 // An earlier page left a place of an address this one leaves at its top.
 const kept = JSON.parse(sessionStorage.getItem('gtmworks:left-behind')!), key = Object.keys(kept).find(one => one.endsWith(at))!;
 sessionStorage.setItem('gtmworks:left-behind', JSON.stringify({ ...kept, [key.replace('models', 'about')]: kept[key] }));
 link(`${base}/settings?section=about`); await told(); window.dispatchEvent(new Event('pagehide'));
 const again = (await found('back_forward', 'again')).map(([address]) => address);
 expect([again.includes(at), again.includes(`${base}/settings?section=about`)]).toEqual([true, false]);
});

test('a list that keeps its own place is brought to where it was last left, not to where an earlier page left it', async () => {
 // Come to by Back, over an entry of the page before this one: a link to it would open it at its top.
 await draw(); history.pushState(null, '', brought); link(`${base}/other`); await told(); await step(-1); drawn(); await expect.poll(() => box().scrollTop).toBe(900);
 await longer(); await down(80); link(`${base}/home`); await told(); await step(-1); drawn();
 await longer(); expect(box().scrollTop).toBe(80);
});

test('a link that opens an address again drops the place of the earlier visit for the page Back loads too (#5859)', async () => {
 const settings = `${base}/settings?section=models`, list = `${base}/conversations`;
 await draw(); link(settings); await told(); await down(900); window.dispatchEvent(new Event('pagehide'));
 // Opened again and left at its top, with another page after it when this one goes.
 link(`${base}/home`); await told(); link(settings); await told(); expect(box().scrollTop).toBe(0); link(`${base}/other`); await told();
 window.dispatchEvent(new Event('pagehide')); expect(Object.fromEntries(await found('back_forward'))).not.toHaveProperty([settings]);
 // So does a list that keeps its own place.
 link(list); await told(); await down(400); window.dispatchEvent(new Event('pagehide'));
 expect(Object.fromEntries(await found('back_forward', 'list'))).toHaveProperty([list], { box: '.cvp', top: 400 });
 link(`${base}/home`); await told(); link(list); await told(); expect(box().scrollTop).toBe(0); window.dispatchEvent(new Event('pagehide'));
 expect(Object.fromEntries(await found('back_forward', 'again'))).not.toHaveProperty([list]);
});

test('a page opened by a link and left at its top comes back at its top, not where an earlier visit left it (#5859)', async () => {
 await draw(); await down(500); link(`${base}/other`); await told();
 link(`${base}/home`); await told(); expect(box().scrollTop).toBe(0); link(`${base}/other`); await told();
 await step(-1); drawn(); await longer(); expect(box().scrollTop).toBe(0);
});

test('a page whose address changes and changes back under a person who stays where they are keeps their place (#5859)', async () => {
 await draw(); await down(500); link(`${base}/home?file=plan`); await told(); link(`${base}/home`); await told(); expect(box().scrollTop).toBe(500);
 link(`${base}/other`); await told(); expect(box().scrollTop).toBe(0); await step(-1); drawn(); await expect.poll(() => box().scrollTop).toBe(500);
});

// #5792: the Device app holds what a page is drawn from, and listens for Back before this does.
test('a page that Back has drawn before anyone else hears of it comes back to its place', async () => {
 const at = () => flushSync(drawn); addEventListener('popstate', at);
 try {
  await draw(); link(`${base}/settings?section=models`); await told(); await down(900); link(`${base}/home`); await told();
  await step(-1); await expect.poll(() => box().scrollTop).toBe(900);
 } finally { removeEventListener('popstate', at); }
});

// #5792: on the way to the other door's page, whose loading frame stands over the one being left.
test('a page out of sight as it goes over a load hands over the place it was left at', async () => {
 await draw(); link(`${base}/settings?section=models`); await told(); await down(900);
 box().style.display = 'none'; await told();
 const over: Record<string, unknown> = {}; window.dispatchEvent(new CustomEvent('gtmworks:loads', { detail: over }));
 expect(over[`place:${base}/settings?section=models`]).toEqual({ box: '.sov-main', top: 900 });
 // All conversations keeps its own place within one door, and is noted for the other's.
 box().style.display = ''; box().className = 'cvp'; const list = document.querySelector<HTMLElement>('.cvp')!; list.scrollTop = 700; await told(); list.style.display = 'none'; await told();
 window.dispatchEvent(new CustomEvent('gtmworks:loads', { detail: over }));
 expect(over[`place:${base}/settings?section=models`]).toEqual({ box: '.cvp', top: 700 });
});
