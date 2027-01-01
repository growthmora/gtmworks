import * as areas from './device-screens/areas.mjs';

// The Device app (ADR 0115, #5783): gtmworks's screens run from files the browser keeps, and ask only for what they show.
// This is the one list of the screens that have moved to it. A device whose person turned it on (Settings › Your account)
// carries the cookie; proxy.ts then answers an address below with the Device app, and every other as before. The Device app's
// own router (device/router.ts) reads the same list: an address not on it is loaded from the server.
export const deviceCookie = 'gw-device-app';

/** @template Area @typedef {Area extends unknown ? keyof Area : never} NamedIn */
/** @typedef {NamedIn<typeof areas[keyof typeof areas]>} MovedScreen */
/** Each moved screen by its read's name (`GET /api/screens/<screen>`): its address in a Company, where `:name` is a value of the path
 * and `:name?` one that may be left out; the values of its query that its read takes; and `around`, the read of what stands around it
 * while a person moves inside it, for a screen that has one. The screens are in lib/device-screens/, one file for each area of the app, so
 * two tickets on different areas never edit one file (#5865).
 * @type {Record<MovedScreen,{path:string,asks:readonly string[],around?:string}>} */
export const movedScreens = Object.assign({}, ...Object.values(areas));

const addresses = /** @type {MovedScreen[]} */ (Object.keys(movedScreens)).map(screen => ({ screen,
 pattern: new RegExp(`^${movedScreens[screen].path.replace(/\/:(\w+)\?/g, '(?:/(?<$1>[^/]+))?').replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`) }));
/** What follows a Company's address at each moved screen, as the source of a pattern, for the service worker (device/worker.js). */
export const movedPaths = addresses.map(({ pattern }) => pattern.source);
/** The moved screen at an address, with the Company it is of and the values of its path; null for an address the server answers.
 * @param {string} pathname @returns {{screen:MovedScreen,slug:string,values:Record<string,string|undefined>}|null} */
export function movedScreen(pathname) {
 const [, slug, path] = /^\/c\/([^/]+)\/(.+?)\/?$/.exec(pathname) ?? [];
 for (const { screen, pattern } of path ? addresses : []) {
  const found = pattern.exec(path);
  if (found) return { screen, slug, values: { ...found.groups } };
 }
 return null;
}
