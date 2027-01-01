// @ts-check
import { waitingPath, waitingSaid } from './address.mjs';

const waitMs = 30_000;
/**
 * What an install answered when asked what waits on the person signed in to it: `behind` is an install from before the
 * question (#5797).
 * @typedef {{ state: 'read', person: string, companies: import('./address.mjs').CompanyWaiting[] } | { state: 'signedOut' | 'noAnswer' | 'behind' }} Waits
 */

/** Asks an install with its own sign-in, which its own storage holds and no other install's request carries.
 * @param {import('electron').Session} own @param {string} origin @returns {Promise<Waits>} */
export async function askWaiting(own, origin) {
  try {
    const answer = await own.fetch(origin + waitingPath, { credentials: 'include', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(waitMs) });
    const body = await answer.text();
    if (answer.status === 401) return { state: 'signedOut' };
    if (answer.status === 404) return { state: 'behind' };
    const said = answer.status === 200 ? waitingSaid(body) : null;
    return said ? { state: 'read', ...said } : { state: 'noAnswer' };
  } catch { return { state: 'noAnswer' }; }
}
