import { afterEach, expect, test } from 'vitest';

// Between a page of the server's and one of the Device app's the window loads anew (#5792): what only the page's memory held goes over
// to a page its own link opened, and to no other. The test's page is in a frame, so the page around it is the one loaded.
const key = 'gtmworks:over-load', own = `${window.name}|`;
let pages = 0;
/** The page that comes, loaded with this waiting in the tab for it. */
async function comes(over: Record<string, unknown>, from?: string) {
 sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), over: Object.fromEntries(Object.entries(over).map(([name, value]) => [own + name, value])), from }));
 // A module of its own for each page: a browser runs one of the same address once.
 return import(/* @vite-ignore */ `/lib/quiet-moment.ts?page=${++pages}`) as Promise<typeof import('@/lib/quiet-moment')>;
}
const here = window.top!.document.referrer;
afterEach(() => sessionStorage.removeItem(key));

test('a page the left one\'s own link opened takes what it gave, and knows a link opened it', async () => {
 const { broughtOver, cameByLink } = await comes({ 'place:/c/pq/log': 40 }, here);
 expect(cameByLink()).toBe(true);
 expect(broughtOver('place:')).toEqual([['/c/pq/log', 40]]);
});

test('an address typed, or a link from elsewhere, takes nothing', async () => {
 const { broughtOver, cameByLink } = await comes({ 'place:/c/pq/log': 40 }, 'https://elsewhere.example/c/pq/log');
 expect(cameByLink()).toBe(false);
 expect(broughtOver('place:')).toEqual([]);
});

test('a page that loaded itself takes it as before, and no link opened it', async () => {
 const { broughtOver, cameByLink } = await comes({ 'place:/c/pq/log': 40 });
 expect(cameByLink()).toBe(false);
 expect(broughtOver('place:')).toEqual([['/c/pq/log', 40]]);
});

test('what no part of the page has taken goes on to the next', async () => {
 const { bringOver, broughtOver } = await comes({ 'place:/c/pq/log': 40, 'list-reach:': 70 }, here);
 broughtOver('place:'); bringOver(document, 'https://gtmworks.example/c/pq/numbers');
 const { over, from } = JSON.parse(sessionStorage.getItem(key)!);
 expect(over).toEqual({ [`${own}list-reach:`]: 70 });
 expect(from).toBe('https://gtmworks.example/c/pq/numbers');
});
