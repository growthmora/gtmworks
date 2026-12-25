// Two pages beside each other (#5172, ADR 0094): which pages may stand in a side, which side a page opens in, the room the two need
// and the pairs a person saved. A page is its address below the Company's (`team/<agent>`, `plan/b/<board>?…`), as a tab's key is
// (lib/chat-tabs.mjs). The page the window opened on is the *host*, and the one in the frame beside it the `guest`.
import { isTab } from './chat-tabs.mjs';

/** @typedef {'left'|'right'} Side */
/** @typedef {'window'|'guest'} Who */
/** `left` and `right`: the pages by their tabs' keys. `share`: how much of the two the left one has. */
/** @typedef {{left:string,right:string,share:number}} Pair */
/** What this browser keeps for one person in one Company: the share, null for the middle, and the pairs. */
/** @typedef {{share:number|null,pairs:Pair[]}} BesideKept */

/** The least width of a side, what the two need between them, and how many pairs are kept, in px and pairs (DESIGN.md "Two pages"). */
export const leastSide = 360, leastPair = 1100, mostPairs = 10;
/** @type {BesideKept} */
export const nothingKept = { share: null, pairs: [] };

const kinds = new Map([['chat', 'chat'], ['conversations', 'chat'], ['team', 'chat'], ['plan', 'board'], ['work', 'board']]);
/** Whether a page is a chat or a board, with the lists of each; null for a page that stands alone in the window (Inbox, Agents, Numbers,
 * Settings). @param {string|null|undefined} page @returns {'chat'|'board'|null} */
export const besideKind = page => /** @type {any} */ (kinds.get(page?.split(/[/?#]/)[0] ?? '') ?? null);

/** The page an address of this Company's is, or null for any other address. @param {string} slug @param {string} address @param {string} base the address it is read from */
export function pageAt(slug, address, base) {
 let url; try { url = new URL(address, base); } catch { return null; }
 const start = `/c/${slug}/`;
 return url.origin === new URL(base).origin && url.pathname.startsWith(start) ? `${url.pathname.slice(start.length).replace(/\/$/, '')}${url.search}${url.hash}` : null;
}

/**
 * The side a page opens in while two are open: the one that shows it already, else the one that shows its kind when the other does
 * not (a board takes the board's place, a chat the chat's), else the one used last. `same`: whether two addresses are one page.
 * @param {{host:string,guest:string,used:Who,page:string,same:(one:string,other:string)=>boolean}} at @returns {Who}
 */
export function sideFor({ host, guest, used, page, same }) {
 if (same(page, host)) return 'window';
 if (same(page, guest)) return 'guest';
 const kind = besideKind(page), hosts = besideKind(host), guests = besideKind(guest);
 return hosts !== guests && kind === hosts ? 'window' : hosts !== guests && kind === guests ? 'guest' : used;
}

/**
 * Whether the window has the room for two, and what makes it: the Agents' strip steps aside first, then the side panel gives way down
 * to its least. `panel`: the side panel's width now, 0 when folded; `rail` and `strip`: what stands beside the two.
 * @param {{window:number,rail:number,strip:number,panel:number,panelLeast:number}} at @returns {{fits:boolean,strip:boolean,panel:number}}
 */
export function roomFor({ window, rail, strip, panel, panelLeast }) {
 const left = window - rail - leastPair;
 if (left >= panel + strip) return { fits: true, strip: true, panel };
 if (!panel || left >= panel) return { fits: left >= panel, strip: false, panel };
 return { fits: left >= panelLeast, strip: false, panel: Math.max(panelLeast, left) };
}

/** The left page's share, each side held at its least. @param {number|null} share @param {number} width the two sides' */
export function shareWithin(share, width) {
 const least = width > 0 ? Math.min(0.5, leastSide / width) : 0;
 return Math.max(least, Math.min(1 - least, share ?? 0.5));
}

const isShare = (/** @type {unknown} */ value) => typeof value === 'number' && value > 0 && value < 1;
const isPair = (/** @type {any} */ one) => typeof one?.left === 'string' && typeof one?.right === 'string' && one.left !== one.right && isTab(one.left) && isTab(one.right);
const samePair = (/** @type {Pair} */ one, /** @type {{left:string,right:string}} */ other) => one.left === other.left && one.right === other.right || one.left === other.right && one.right === other.left;

/** What the browser kept, with anything that is none of it left out. @param {unknown} stored @returns {BesideKept} */
export function readBeside(stored) {
 const kept = /** @type {any} */ (stored);
 const pairs = (Array.isArray(kept?.pairs) ? kept.pairs : []).filter(isPair).map((/** @type {any} */ one) => ({ left: one.left, right: one.right, share: isShare(one.share) ? one.share : 0.5 }));
 return { share: isShare(kept?.share) ? kept.share : null, pairs: pairs.slice(0, mostPairs) };
}
/** A pair kept, the newest first: the same two pages again only take their sides and their share now. Null when there is no place for one more.
 * @param {Pair[]} pairs @param {Pair} pair @returns {Pair[]|null} */
export function savePair(pairs, pair) {
 const rest = pairs.filter(one => !samePair(one, pair));
 return rest.length >= mostPairs ? null : [pair, ...rest];
}
/** @param {Pair[]} pairs @param {{left:string,right:string}} pair */
export const dropPair = (pairs, pair) => pairs.filter(one => !samePair(one, pair));

/** The page beside, as an entry of the browser's history keeps it (`history.state`), or null. @param {any} state @returns {{page:string,side:Side}|null} */
export function pairIn(state) {
 const kept = state?.[pairMark];
 return typeof kept?.page === 'string' && besideKind(kept.page) && (kept.side === 'left' || kept.side === 'right') ? { page: kept.page, side: kept.side } : null;
}
export const pairMark = 'gwBeside';
