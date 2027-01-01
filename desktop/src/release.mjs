// @ts-check
import { originOf } from './address.mjs';

// Which of gtmworks's releases carries a newer program (#5798). A release whose desktop/ did not change carries none, so the
// newest release is not always the one. No Electron here: updates.mjs asks.

/** The file of a release that says which program it carries, written by scripts/desktop-release.mjs. */
export const programFile = 'gtmworks-desktop.json';
/** @typedef {{ version: string, file: string, size: number, sha512: string }} Program `sha512` in hex */

const partsOf = (/** @type {string} */ version) => /^(\d+)\.(\d+)\.(\d+)$/.exec(version)?.slice(1).map(Number) ?? null;
/** Whether one X.Y.Z is after another. @param {string} one @param {string} other */
export function newer(one, other) {
  const [a, b] = [partsOf(one), partsOf(other)];
  if (!a || !b) return false;
  const at = a.findIndex((part, n) => part !== b[n]);
  return at >= 0 && a[at] > b[at];
}

/**
 * The newest release that carries a program, by its version and never by its date, and where each of its files is.
 * @param {unknown} listed what GitHub lists @returns {{ version: string, files: Map<string, string> } | null}
 */
export function newestWithProgram(listed) {
  if (!Array.isArray(listed)) return null;
  const carry = listed.flatMap(one => {
    const version = /^v(\d+\.\d+\.\d+)$/.exec(one?.tag_name)?.[1];
    if (!version || one.draft || one.prerelease || !Array.isArray(one.assets)) return [];
    /** @type {Map<string, string>} */
    const files = new Map(one.assets.map((/** @type {any} */ asset) => [String(asset?.name), String(asset?.browser_download_url)]));
    return files.has(programFile) ? [{ version, files }] : [];
  });
  return carry.reduce((/** @type {typeof carry[number] | null} */ best, one) => !best || newer(one.version, best.version) ? one : best, null);
}

/**
 * The program a release says it carries, with where its file is; null for anything this program would not run: another
 * release's, a file it does not name, or an address that is not HTTPS.
 * @param {string} body @param {NonNullable<ReturnType<typeof newestWithProgram>>} release @returns {(Program & { url: string }) | null}
 */
export function programSaid(body, { version, files }) {
  let said;
  try { said = JSON.parse(body); } catch { return null; }
  const url = files.get(said?.file);
  if (said?.version !== version || said.file !== `gtmworks-setup-${version}.exe` || !url || 'problem' in originOf(url)) return null;
  return Number.isSafeInteger(said.size) && said.size > 0 && /^[a-f0-9]{128}$/.test(said.sha512) ? { version, file: said.file, size: said.size, sha512: said.sha512, url } : null;
}
