// What kind of Plan card a name makes (#1378, spec #1365 story 36), read by the store and by the page alike, so both
// say the same: a name of three or more hyphens and nothing else is a separator, which divides a list; a name that is
// one web address and nothing else is a link card, which points to that page; and one whose address is a Plan board's
// own (/c/<Company>/plan/b/<board id>, or the Add-on's own …/plan/addon/b/<board id>) is a link to that board, shown with the board's name to whoever reads it. The kind follows
// the name: renaming a card changes it, and a card renamed back to words is a card again.

const separator = /^-{3,}$/;
const boardPath = /^\/c\/[^/]+\/plan\/(?:addon\/)?b\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i;

/**
 * A card's kind by its name: `{role:'separator'}`, `{role:'link',url}`, `{role:'board',url,board}` (the id of the
 * board its address names), or null for a card of words. Only http and https addresses make a link. Given the origin
 * gtmworks is served at (the page knows it, the store does not), an address on another site is a web link whatever
 * its path, so a front never opens one of the Company's boards in place of a page somewhere else.
 * @param {unknown} name @param {string} [here] @returns {{role:'separator'}|{role:'link',url:string}|{role:'board',url:string,board:string}|null}
 */
export function roleOf(name, here) {
  if (typeof name !== 'string') return null;
  const text = name.trim();
  if (separator.test(text)) return { role: 'separator' };
  if (/\s/.test(text) || !/^https?:\/\//i.test(text)) return null;
  let url;
  try { url = new URL(text); } catch { return null; }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !url.hostname) return null;
  const board = here === undefined || url.origin === here ? boardPath.exec(url.pathname)?.[1] : undefined;
  return board ? { role: 'board', url: url.href, board: board.toLowerCase() } : { role: 'link', url: url.href };
}
