// The Device app (ADR 0115, #5783): gtmworks's screens run from files the browser keeps, and ask only for what they show.
// This is the one list of the screens that have moved to it. A device whose person turned it on (Settings › Your account)
// carries the cookie; proxy.ts then answers an address below with the Device app, and every other as before. The Device app's
// own router (device/router.ts) reads the same list: an address not on it is loaded from the server.
export const deviceCookie = 'gw-device-app';

/** The values of a section's address that its read takes, to return to it after a sign-in (app/c/[slug]/[[...section]]/section-read.ts). */
export const sectionAsks = /** @type {const} */ (['section', 'agent', 'period', 'card', 'board', 'routine', 'app', 'tab']);

/** @typedef {{path:string,asks?:readonly string[]|'all',query?:string,given?:Record<string,string>}} Moved */
/** Each moved screen, by the name of its read (`GET /api/screens/<name>`), with its addresses in a Company and what of the
 * address its read takes. In `path`, `:name` is one part of the address and `*name` whatever stands after it, each given to the
 * read by that name; the first that fits is the one. `asks`: the values of the address's query by name, or all of them; `query`: the
 * name the whole query is given under; `given`: what the read takes beside. */
export const movedScreens = /** @satisfies {Record<string,Moved>} */ ({
 conversations: { path: 'conversations', asks: ['tab'] },
 home: { path: 'home', asks: sectionAsks },
 inbox: { path: 'approvals', asks: ['view', ...sectionAsks] },
 kanban: { path: 'work/kanban', asks: ['card', 'board'] },
 'new-task': { path: 'work/new', asks: ['card', 'board'] },
 whiteboards: { path: 'work/whiteboards' },
 whiteboard: { path: 'work/whiteboards/:board' },
 // Work itself is no screen: its read says which board it opens.
 section: { path: 'work', asks: sectionAsks, given: { path: 'work' } },
 'plan-run': { path: 'plan/runs/:mention' },
 plan: { path: 'plan/*path', query: 'query' },
 numbers: { path: 'numbers', asks: ['period'] },
 log: { path: 'log', asks: 'all' },
 'routine-run': { path: 'routines/:agent/runs/:session', asks: ['routine'] },
});
/** @typedef {keyof typeof movedScreens} MovedScreen */

/** What the server alone answers under a path above: the Plan board Add-on's own pages, which its frame holds. */
const notScreens = /^plan\/addon(?:\/|$)/;
const shapes = /** @type {[MovedScreen,RegExp][]} */ (Object.entries(movedScreens).map(([name, { path }]) =>
 [name, new RegExp(`^${path.replace(/\/\*(\w+)$/, '(?:/(?<$1>.+))?').replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`)]));
/** The moved screen at an address, with the Company it is of and the named parts of its path, each as the address writes it; null for
 * an address the server answers.
 * @param {string} pathname @returns {{screen:MovedScreen,slug:string,path:string,parts:Record<string,string|undefined>}|null} */
export function movedScreen(pathname) {
 const [, slug, path] = /^\/c\/([^/]+)\/(.+?)\/?$/.exec(pathname) ?? [];
 if (!path || notScreens.test(path)) return null;
 for (const [screen, shape] of shapes) { const fits = shape.exec(path); if (fits) return { screen, slug, path, parts: { ...fits.groups } }; }
 return null;
}
