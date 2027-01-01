import { afterEach, expect, test, vi } from 'vitest';

// Between a page of the server's and one of the Device app's the window loads anew (#5791, #5792): what a press hands to the page it
// opens goes over to the document its own link opened, once, and to no other.
const key = `${window.name}|gtmworks:handed-on`;
let pages = 0;
/** The page that comes, loaded with this waiting in the tab for it. */
async function comes(over: Record<string, unknown>, from: string) {
 sessionStorage.setItem(key, JSON.stringify({ from, over }));
 // A module of its own for each page: a browser runs one of the same address once.
 return import(/* @vite-ignore */ `/lib/quiet-moment.ts?page=${++pages}`) as Promise<typeof import('@/lib/quiet-moment')>;
}
const none = () => null;
afterEach(() => sessionStorage.removeItem(key));

test('a page the left one\'s own link opened takes what it was handed, once, and the tab keeps none of it', async () => {
 const { handsOn } = await comes({ composer: 'Plan the week', toast: 'Saved' }, document.referrer);
 expect(handsOn('composer', none)).toBe('Plan the week');
 expect(handsOn('composer', none)).toBeNull();
 expect(handsOn('toast', none)).toBe('Saved');
 expect(sessionStorage.getItem(key)).toBeNull();
});

test('an address typed, or a link from elsewhere, takes nothing', async () => {
 const { handsOn } = await comes({ composer: 'Plan the week' }, 'https://elsewhere.example/c/pq/log');
 expect(handsOn('composer', none)).toBeNull();
});

test('a page the browser\'s Back or Forward loads, or the person\'s own reload, takes nothing', async () => {
 for (const type of ['back_forward', 'reload']) {
  const entries = vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ type }] as unknown as PerformanceEntryList);
  try { const { handsOn } = await comes({ composer: 'Plan the week' }, document.referrer); expect(handsOn('composer', none)).toBeNull(); }
  finally { entries.mockRestore(); }
 }
});

test('a page that goes hands on what its parts give as it goes, and nothing of a part that gives none', async () => {
 const { handsOn } = await comes({}, 'https://elsewhere.example/');
 let words: string | null = null;
 handsOn('composer', () => words); handsOn('beside', none);
 words = 'Plan the week';
 window.dispatchEvent(new PageTransitionEvent('pagehide'));
 expect(JSON.parse(sessionStorage.getItem(key)!)).toEqual({ from: location.href.split('#')[0], over: { composer: 'Plan the week' } });
});
