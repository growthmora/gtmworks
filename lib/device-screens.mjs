// The Device app (ADR 0115, #5783): gtmworks's screens run from files the browser keeps, and ask only for what they show.
// This is the one list of the screens that have moved to it. A device whose person turned it on (Settings › Your account)
// carries the cookie; proxy.ts then answers an address below with the Device app, and every other as before. The Device app's
// own router (device/router.ts) reads the same list: an address not on it is loaded from the server.
export const deviceCookie = 'gw-device-app';

/** Each moved screen with its addresses in a Company, and the values of its address its read takes. */
export const movedScreens = /** @type {const} */ ({
 conversations: { path: 'conversations', asks: ['tab'] },
});
/** @typedef {keyof typeof movedScreens} MovedScreen */

const names = /** @type {MovedScreen[]} */ (Object.keys(movedScreens));
/** The moved screen at an address, with the Company it is of; null for an address the server answers.
 * @param {string} pathname @returns {{screen:MovedScreen,slug:string}|null} */
export function movedScreen(pathname) {
 const [, slug, path] = /^\/c\/([^/]+)\/(.+?)\/?$/.exec(pathname) ?? [];
 const screen = names.find(name => movedScreens[name].path === path);
 return screen ? { screen, slug } : null;
}
