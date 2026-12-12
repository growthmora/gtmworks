// Next 16 sends `x-nextjs-rewritten-query: ""` on every answer it rewrote, an intercepted route's (Settings over a page,
// `@settings/(.)settings`) among them, though the page was drawn with the request's own search (vercel/next.js#100540,
// #101082). The browser then takes the page as drawn with no search, and a link that only changes the search (Settings ›
// a Skill's Back to Learning) draws nothing new. gtmworks's server drops that empty header (lib/rendered-search.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { keepRenderedSearch } from '../lib/rendered-search.mjs';

const response = () => {
 const set = new Map();
 const answer = { setHeader(name, value) { set.set(name.toLowerCase(), value); return this; }, getHeader: name => set.get(name.toLowerCase()) };
 return { answer, set };
};

test('an empty rewritten query is never written, so the browser reads the search from the address it asked for', () => {
 const { answer, set } = response();
 keepRenderedSearch(answer);
 answer.setHeader('x-nextjs-rewritten-query', '');
 answer.setHeader('X-NextJS-Rewritten-Query', '');
 assert.equal(set.has('x-nextjs-rewritten-query'), false);
});

test('a rewritten query with a value, and every other header, is written as Next sets it', () => {
 const { answer, set } = response();
 keepRenderedSearch(answer);
 assert.equal(answer.setHeader('x-nextjs-rewritten-query', 'section=learning'), answer);
 answer.setHeader('x-nextjs-rewritten-path', '/c/acme/settings');
 answer.setHeader('cache-control', '');
 assert.deepEqual([...set], [['x-nextjs-rewritten-query', 'section=learning'], ['x-nextjs-rewritten-path', '/c/acme/settings'], ['cache-control', '']]);
});

test('the web server drops it from every answer Next writes', async () => {
 const { readFileSync } = await import('node:fs');
 assert.match(readFileSync('scripts/web-server.mjs', 'utf8'), /keepRenderedSearch\(response\); void handle\(request, response\);/);
});
