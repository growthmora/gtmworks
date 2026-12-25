// Which open whiteboards are told that one changed (#5050): a route that wrote says the board's id here, and the web server's
// sockets on it (./stream.mjs) read what is new as the person each belongs to. Nothing but the id passes. The state is the
// process's own, as the web server and each Next bundle load a copy of this module (lib/holding.mjs does the same).
/** @type {Map<string,Set<()=>void>>} */
const open = /** @type {any} */ (globalThis)[Symbol.for('gtmworks.whiteboards')] ??= new Map();

/** @param {string} board @param {()=>void} told @returns {()=>void} the end of it */
export function onChange(board, told) {
 const all = open.get(board) ?? new Set(); open.set(board, all); all.add(told);
 return () => { all.delete(told); if (!all.size && open.get(board) === all) open.delete(board); };
}
/** @param {string} board */
export const nudge = board => { for (const told of open.get(board) ?? []) told(); };
