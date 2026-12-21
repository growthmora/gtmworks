// Next 16 writes `x-nextjs-rewritten-query: ""` on every answer it rewrote, an intercepted route's among them (Settings
// were drawn over a page by one until #3812 made them a page of the frame), because the rewrite keeps the search in its query and its own
// comparison reads the empty `search` beside it (next/dist/server/lib/router-utils/resolve-routes.js; vercel/next.js#100540,
// #101082, not fixed in a release yet). The browser takes that header as the search the page was drawn with, so a link
// that only changes the search, as Settings › a Skill's Back to Learning does, draws nothing new for minutes (#2886).
// gtmworks has no rewrite of its own that drops a search, so an empty one is always that fault: it is not written, and
// the browser reads the search from the address it asked for, as it does for an answer Next did not rewrite. This goes
// once a Next release writes the header only when the search really changed.
const header = 'x-nextjs-rewritten-query';

/** Makes a response never carry an empty rewritten query. @param {{setHeader:(name:string,value:unknown)=>unknown}} response */
export function keepRenderedSearch(response) {
 const setHeader = response.setHeader;
 response.setHeader = function (name, value) {
  if (String(name).toLowerCase() === header && value === '') return this;
  return setHeader.call(this, name, value);
 };
}
