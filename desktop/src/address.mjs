// @ts-check
// What a person types to add an install, and what the install answers about itself. No Electron here: ask-install.mjs asks.

/** The public read an install answers the program (`lib/device-contract.mjs` on its side): fields are added, never removed. */
export const installPath = '/api/device/v1/install';
/** The cookie that chooses the Device app on this device (ADR 0115), as `lib/device-contract.mjs` names it. */
export const deviceAppCookie = { name: 'gtmworks-door', value: 'device' };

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

/** A name as the program keeps it: one line, never longer than a strip's label can say. @param {string} name */
export const nameOf = name => name.replace(/\s+/g, ' ').trim().slice(0, 60);

/** The one or two letters an install's mark shows. @param {string} name */
export function markOf(name) {
  const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const letters = words.length > 1 ? words.slice(0, 2).map(word => [...word][0]) : [...words[0] ?? '?'].slice(0, 2);
  return letters.join('').toUpperCase();
}
