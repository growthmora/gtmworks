// The words of a whiteboard an Agent has been given whole in a chat (#5240, ADR 0092), so none is written over that it has not
// seen as it is now (./agent-acts.mjs): by the Engine's own session, whose Agent forgets them when the session is compacted, as a
// new one begins then. Kept in the web server's memory alone, as ./here.mjs is, and never more than an Agent was told: what is
// forgotten here is refused once, with the words, and known again.
/** @typedef {{title?:string,note?:string,link?:string,parts?:string}} Words Each as it was given, '' for none; `parts`: of a node whose details were not given whole, the parts the Agent wrote itself, under their headings
 * @typedef {{things:Map<string,Words>,name?:string,upTo?:number,titles?:Map<string,string>}} Seen `name`: the board's own; `upTo`: the version whose changes it has all been told, `titles` what was there then, so what is new since is told from what was renamed */
/** @type {Map<string,{seen:Seen,at:number,long:number}>} */
const chats = /** @type {any} */ (globalThis)[Symbol.for('gtmworks.whiteboards.seen')] ??= new Map();
/** How many letters are kept for all chats together, and for how long one that is not used. */
const mostLetters = 20_000_000; const lasts = 24 * 60 * 60 * 1000;
const keyOf = (/** @type {string} */ session, /** @type {string} */ board) => `${session}\n${board.toLowerCase()}`;
const longOf = (/** @type {Seen} */ { things, titles }) => { let long = 1000; for (const title of titles?.values() ?? []) long += 100 + title.length; for (const words of things.values()) long += 100 + (words.title?.length ?? 0) + (words.note?.length ?? 0) + (words.link?.length ?? 0) + (words.parts?.length ?? 0); return long; };

/** What a chat has been given of a board. @param {string} session @param {string} board @returns {Seen} */
export function seenIn(session, board) { const kept = chats.get(keyOf(session, board)); return kept && kept.at > Date.now() - lasts ? kept.seen : { things: new Map() }; }
/** A chat was given more of a board: the newest of each word stands. @param {string} session @param {string} board @param {{things?:Iterable<[string,Words]>,name?:string,upTo?:number,titles?:Map<string,string>}} more */
export function given(session, board, { things = [], ...rest }) {
 const key = keyOf(session, board); const { things: known, ...head } = seenIn(session, board); const all = new Map(known); for (const [id, words] of things) all.set(id, { ...all.get(id), ...words });
 const seen = { ...head, ...rest, things: all }; chats.delete(key); chats.set(key, { seen, at: Date.now(), long: longOf(seen) });
 // The one used longest ago goes first, and never the one just given.
 let long = 0; for (const one of chats.values()) long += one.long; for (const [other, one] of chats) { if (other === key || long <= mostLetters && one.at > Date.now() - lasts) break; chats.delete(other); long -= one.long; }
}
