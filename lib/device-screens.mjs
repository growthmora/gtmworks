import * as areas from './device-screens/areas.mjs';

// The Device app (ADR 0115, #5783): gtmworks's screens run from files the browser keeps, and ask only for what they show.
// This is the one list of the screens that have moved to it. A device whose person turned it on (Settings › Your account)
// carries the cookie; proxy.ts then answers an address below with the Device app, and every other as before. The Device app's
// own router (device/router.ts) reads the same list: an address not on it is loaded from the server.
export const deviceCookie = 'gw-device-app';

/** @template Area @typedef {Area extends unknown ? keyof Area : never} NamedIn */
/** @typedef {NamedIn<typeof areas[keyof typeof areas]>} MovedScreen */
/** @typedef {{path:string,asks?:readonly string[]|'all',query?:string,given?:Record<string,string>,around?:string}} Moved */
/** Each moved screen by its read's name (`GET /api/screens/<screen>`), with its address in a Company and what of it the read takes. In
 * `path`, `:name` is one part of the address, `:name?` one that may be left out and `*name` whatever stands after it, each given to the
 * read by that name; the first that fits is the one. `asks`: the values of its query by name, or all of them; `query`: the name the whole
 * query is given under; `given`: what the read takes beside; `around`: the read of what stands around it while a person moves inside it.
 * The screens are in lib/device-screens/, one file for each area of the app, so two tickets on different areas never edit one file (#5865).
 * @type {Record<MovedScreen,Moved>} */
export const movedScreens = Object.assign({}, ...Object.values(areas));

/** What the server alone answers under a path above: the Plan board Add-on's own pages, which its frame holds. */
const notScreens = /^plan\/addon(?:\/|$)/;
const addresses = /** @type {MovedScreen[]} */ (Object.keys(movedScreens)).map(screen => ({ screen,
 pattern: new RegExp(`^${movedScreens[screen].path.replace(/\/\*(\w+)$/, '(?:/(?<$1>.+))?').replace(/\/:(\w+)\?/g, '(?:/(?<$1>[^/]+))?').replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`) }));
/** What follows a Company's address at each moved screen, as the source of a pattern, for the service worker (device/worker.js). */
export const movedPaths = addresses.map(({ pattern }) => `^(?!${notScreens.source.slice(1)})${pattern.source.slice(1)}`);
/** The moved screen at an address, with the Company it is of and the named parts of its path, each as the address writes it; null for
 * an address the server answers.
 * @param {string} pathname @returns {{screen:MovedScreen,slug:string,path:string,parts:Record<string,string|undefined>}|null} */
export function movedScreen(pathname) {
 const [, slug, path] = /^\/c\/([^/]+)\/(.+?)\/?$/.exec(pathname) ?? [];
 if (!path || notScreens.test(path)) return null;
 for (const { screen, pattern } of addresses) { const found = pattern.exec(path); if (found) return { screen, slug, path, parts: { ...found.groups } }; }
 return null;
}
