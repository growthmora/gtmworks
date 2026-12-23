// Whom an open page was drawn for, said with each of its writes (app/session-lost.ts, proxy.ts). A browser holds one session
// for all its tabs, so a tab left open for one person would otherwise write under the name of whoever signed in after them.
export const drawnForHeader = 'x-gtmworks-drawn-for';
const reads = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Whether a request is a write of a page drawn for another person than the one signed in now. One with no session is the
 * route's own to refuse, as signed out. @param {{method:string,drawnFor?:string|null,signedIn?:string|null}} request */
export const drawnForAnother = ({ method, drawnFor, signedIn }) => !reads.has(method.toUpperCase()) && Boolean(drawnFor) && Boolean(signedIn) && drawnFor !== signedIn;

/**
 * `fetch`, with the page's person named on each write to gtmworks itself, while `on` says the page still stands.
 * @param {typeof fetch} fetching @param {{person:string,origin:string,on:()=>boolean}} page @returns {typeof fetch}
 */
export const fetchFor = (fetching, { person, origin, on }) => (input, init) => {
 const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
 if (!on() || reads.has(method.toUpperCase()) || new URL(input instanceof Request ? input.url : String(input), origin).origin !== origin) return fetching(input, init);
 const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
 headers.set(drawnForHeader, person);
 return fetching(input, { ...init, headers });
};
