// @ts-check
// What a person types to add an install, and what the install answers about itself. No Electron here: ask-install.mjs asks.

/** The public read an install answers the program (`lib/device-contract.mjs` on its side): fields are added, never removed. */
export const installPath = '/api/device/v1/install';
/** What waits on the person signed in to an install (#5797), which an install older than it answers 404. */
export const waitingPath = '/api/device/v1/waiting';
/**
 * The contract this program speaks. An install raises its own only when an older program can no longer work with it: a field
 * or a route it gains does not.
 */
export const contractKnown = 1;
/** The cookie that chooses the Device app on this device (ADR 0115), as `lib/device-contract.mjs` names it. */
export const deviceAppCookie = { name: 'gw-device-app', value: 'on' };
/** What the program named it before #5922, when no install read it. */
export const deviceAppCookieBefore = 'gtmworks-door';

const loopback = (/** @type {string} */ host) => host === 'localhost' || host.endsWith('.localhost') || host === '[::1]' || /^127(\.\d{1,3}){3}$/.test(host);

/**
 * The origin of an address as typed: a whole address copied from a browser and a bare name are both taken. HTTPS alone,
 * but on this very computer, where nothing travels.
 * @param {string} typed @returns {{ origin: string } | { problem: 'invalid' | 'notHttps' }}
 */
export function originOf(typed) {
  const text = typed.trim();
  if (!text || /\s/.test(text)) return { problem: 'invalid' };
  let url;
  try {
    const named = /^[a-z][a-z\d+.-]*:\/\//i.test(text);
    url = new URL(named ? text : `https://${text}`);
    if (!named && loopback(url.hostname)) url = new URL(`http://${text}`);
  } catch { return { problem: 'invalid' }; }
  if (url.protocol === 'http:') return loopback(url.hostname) ? { origin: url.origin } : { problem: 'notHttps' };
  return url.protocol === 'https:' ? { origin: url.origin } : { problem: 'invalid' };
}

/**
 * What an install said of itself, or null when the answer is no gtmworks'.
 * @param {string} body @returns {{ name: string, release: string, contract: number } | null}
 */
export function installSaid(body) {
  let said;
  try { said = JSON.parse(body); } catch { return null; }
  const { name, release, contract } = said ?? {};
  return typeof name === 'string' && name.trim() && typeof release === 'string' && Number.isInteger(contract) && contract > 0
    ? { name: nameOf(name), release, contract } : null;
}

/** @typedef {{ key: string, who: string, what: string, since: string, address: string }} Thing one thing that waits */
/** @typedef {{ company: string, name: string, count: number | null, unread: ('rows' | 'tasks')[], things: Thing[] }} CompanyWaiting `count` is null when some of it could not be read, which `unread` names */

const text = (/** @type {unknown} */ value, most = 300) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, most) : '';
/** An address on the install that said it, never another site's: a path alone. @param {unknown} value */
const pathOf = value => { try { const at = new URL(String(value), 'https://install.invalid'); return at.origin === 'https://install.invalid' ? at.pathname + at.search + at.hash : null; } catch { return null; } };
/**
 * What an install said waits on the person signed in to it, or null when the answer is none of its.
 * @param {string} body @returns {{ person: string, companies: CompanyWaiting[] } | null}
 */
export function waitingSaid(body) {
  let said;
  try { said = JSON.parse(body); } catch { return null; }
  if (typeof said?.person !== 'string' || !Array.isArray(said.companies)) return null;
  return { person: said.person, companies: said.companies.flatMap((/** @type {any} */ one) => typeof one?.company === 'string' && Array.isArray(one.things) ? [{
    company: one.company, name: text(one.name) || one.company, count: Number.isInteger(one.count) ? one.count : null,
    unread: /** @type {const} */ (['rows', 'tasks']).filter(part => Array.isArray(one.unread) && one.unread.includes(part)),
    things: one.things.flatMap((/** @type {any} */ thing) => {
      const address = pathOf(thing?.address);
      return typeof thing?.key === 'string' && address && !Number.isNaN(Date.parse(thing.since)) ? [{ key: thing.key, who: text(thing.who), what: text(thing.what), since: thing.since, address }] : [];
    }),
  }] : []) };
}

/** A name as the program keeps it: one line, never longer than a strip's label can say. @param {string} name */
export const nameOf = name => name.replace(/\s+/g, ' ').trim().slice(0, 60);

/** The one or two letters an install's mark shows. @param {string} name */
export function markOf(name) {
  const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const letters = words.length > 1 ? words.slice(0, 2).map(word => [...word][0]) : [...words[0] ?? '?'].slice(0, 2);
  return letters.join('').toUpperCase();
}
