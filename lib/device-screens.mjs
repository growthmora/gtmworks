// The Device app (ADR 0115, #5783): gtmworks's screens run from files the browser keeps, and ask only for what they show.
// This is the one list of the screens that have moved to it. A device whose person turned it on (Settings › Your account)
// carries the cookie; proxy.ts then answers an address below with the Device app, and every other as before. The Device app's
// own router (device/router.ts) reads the same list: an address not on it is loaded from the server.
export const deviceCookie = 'gw-device-app';

/** Each moved screen by its read's name (`GET /api/screens/<screen>`): its address in a Company, where `:name` is a value of the path
 * and `:name?` one that may be left out; the values of its query that its read takes; and `around`, the read of what stands around it
 * while a person moves inside it, for a screen that has one. */
export const movedScreens = /** @type {const} */ ({
 agent: { path: 'agents/:agent/:tab?', asks: ['view'] },
 agents: { path: 'agents', asks: [] },
 conversation: { path: 'conversations/:id', asks: ['tab', 'first', 'invites'] },
 conversations: { path: 'conversations', asks: ['tab'] },
 library: { path: 'library', asks: [] },
 'new-chat': { path: 'chat/:agent?', asks: ['new', 'tab', 'first', 'invites', 'project', 'role', 'back', 'say', 'q', 'cat'] },
 'settings-section': { path: 'settings', asks: ['section', 'agent', 'period', 'part', 'app', 'signin', 'skill', 'tab', 'routine'], around: 'settings' },
 skills: { path: 'skills', asks: ['add'] },
 'team-chat': { path: 'team/:agent', asks: [] },
});
/** @typedef {keyof typeof movedScreens} MovedScreen */

const addresses = /** @type {MovedScreen[]} */ (Object.keys(movedScreens)).map(screen => ({ screen,
 pattern: new RegExp(`^${movedScreens[screen].path.replace(/\/:(\w+)\?/g, '(?:/(?<$1>[^/]+))?').replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`) }));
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
