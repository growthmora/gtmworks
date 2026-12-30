import { plainLines } from './clean.mjs';
import { headingOf, headsIn, isPart, partNamed, partsOf, underEnds } from './levels.mjs';

// A small change to a node's details (#5240): one part of them written, a paragraph added, or words that are there once
// changed for others. Every other line stays letter for letter as it was. A change that cannot be done says why, by a word of
// gtmworks-plugin/whiteboards.py's.
/** @typedef {import('./levels.mjs').Level} Level @typedef {ReturnType<typeof headsIn>} Heads */
/** @typedef {{note:string,what:string,away?:true}|{why:string}} Changed `what`: the heading the change stands under, no words for none; `away`: the part was taken away, its heading with it */

const filled = (/** @type {string} */ line) => line.trim() !== '';
/** Words an Agent gives, without the empty lines around them. @param {unknown} words */
const given = words => plainLines(String(words ?? '')).replace(/^(?:[^\S\n]*\n)+|\s+$/g, '');
/** The headings a name means: a part of a level in either language, else the same words. @param {Heads} of @param {string} name */
function meant({ heads }, name) {
 const part = partNamed(name); const own = headsIn(`# ${name.replace(/^[\s#]+/, '')}`).heads[0]?.name;
 return { part, known: Boolean(part || own), found: heads.filter(head => part ? head.part === part : own && head.name === own) };
}
/** What stands under a heading, without the empty lines around it; null when there is none, or more than one. `headed`: with the heading itself.
 * @param {string} note @param {Level|null} level @param {string} name @param {boolean} [headed] @returns {string|null} */
export function partText(note, level, name, headed = false) {
 const of = headsIn(note); const { found } = meant(of, name); return found.length === 1 ? given(of.lines.slice(found[0].at + (headed ? 0 : 1), underEnds(level, of, found[0])).join('\n')) : null;
}
/** Text fit to stand under one heading of this size: its own heading, said again, is left out, and code nobody closed is closed.
 * @param {string} text @param {Level|null} level @param {string} name @param {number} size @returns {string|null} null when another part would begin in it */
function underOne(text, level, name, size) {
 let words = given(text); const of = headsIn(words); const [first] = of.heads; if (first?.at === 0 && meant(of, name).found[0] === first) words = given(of.lines.slice(1).join('\n'));
 const { heads, open } = headsIn(words); return heads.some(head => head.size <= size || isPart(level, head)) ? null : open ? `${words}\n\`\`\`` : words;
}
/** Lines with others put in at a place, an empty line kept between them and what stands before and after. @param {Heads} of @param {number} at @param {string[]} put */
function putIn({ lines, open }, at, put) {
 const before = lines.slice(0, at); const after = lines.slice(at); if (!after.some(filled) && open) before.push('```');
 return [...before, ...before.length && filled(before[before.length - 1]) ? [''] : [], ...put, ...after.length && filled(after[0]) ? [''] : [], ...after].join('\n');
}
/** Where a part that is missing goes: after those that come before it in its level, before those that come after it, else at the end. @param {Heads} of @param {Level|null} level @param {string|null} part */
function placeOf(of, level, part) {
 const order = partsOf(level); const own = part ? order.indexOf(part) : -1; const end = of.lines.length; if (own < 0) return end;
 const place = (/** @type {import('./levels.mjs').Heading} */ head) => head.part ? order.indexOf(head.part) : -1;
 const before = of.heads.findLast(head => place(head) >= 0 && place(head) < own); if (before) return underEnds(level, of, before);
 return of.heads.find(head => place(head) > own)?.at ?? end;
}

/** Details with this text under a heading, which is added in its level's order when it is missing; empty text takes the part away.
 * @param {string} note @param {{level:Level|null,part:string,text:unknown,title:string}} ask `title`: the node's, whose language a new heading is in when no other says @returns {Changed} */
export function writePart(note, { level, part: name, text, title }) {
 const of = headsIn(note); const { part, known, found } = meant(of, name); if (!known) return { why: 'noPart' }; if (found.length > 1) return { why: 'partTwice' };
 const [head] = found; const size = head?.size ?? of.heads.find(one => isPart(level, one))?.size ?? 2; const words = underOne(String(text ?? ''), level, name, size); if (words === null) return { why: 'partHeading' };
 if (!head) {
  if (!words) return { why: 'partGone' };
  // In the language of the headings that are there, else of the title.
  const beside = of.heads.find(one => one.part); const heading = part ? headingOf(part, beside ? beside.words : title) : given(name).replace(/^[\s#]+/, '').replace(/\s*\n\s*/g, ' ');
  const lines = [`${'#'.repeat(size)} ${heading}`, ...words.split('\n')]; return { note: note.trim() ? putIn(of, placeOf(of, level, part), lines) : lines.join('\n'), what: heading };
 }
 const end = underEnds(level, of, head); if (!words) return { note: [...of.lines.slice(0, head.at), ...of.lines.slice(end)].join('\n'), what: head.words, away: true };
 const under = of.lines.slice(head.at + 1, end); const first = under.findIndex(filled); const last = under.findLastIndex(filled); const after = under.slice(last + 1);
 return { note: [...of.lines.slice(0, head.at + 1), ...first > 0 ? under.slice(0, first) : [], ...words.split('\n'), ...after.length || end === of.lines.length ? after : [''], ...of.lines.slice(end)].join('\n'), what: head.words };
}

/** What a line is one of, when the next one of its kind goes right under it: an item of a list, a row of a table. @param {string|undefined} line */
const rowOf = line => /^\s*(?:[-*+]|\d+[.)])\s/.test(line ?? '') ? 'item' : /^\s*\|/.test(line ?? '') ? 'row' : null;
/** Details with a paragraph more, at the end of a part or of them all. A part that is missing is added with it.
 * @param {string} note @param {{level:Level|null,part?:string,more:unknown,title:string}} ask @returns {Changed} */
export function addMore(note, { level, part: name, more, title }) {
 const of = headsIn(note); const found = name === undefined ? [] : meant(of, name).found; if (name !== undefined && found.length !== 1) return given(more) ? writePart(note, { level, part: name, text: more, title }) : { why: 'noWords' };
 const [head] = found; const words = head && name !== undefined ? underOne(String(more ?? ''), level, name, head.size) : given(more); if (words === null) return { why: 'partHeading' }; if (!words) return { why: 'noWords' };
 const start = head ? head.at + 1 : 0; const end = head ? underEnds(level, of, head) : of.lines.length; const last = of.lines.slice(start, end).findLastIndex(filled); const what = head?.words ?? '';
 if (last < 0) return head && name !== undefined ? writePart(note, { level, part: name, text: words, title }) : { note: words, what };
 const at = start + last + 1; const put = words.split('\n'); const open = of.open && !of.lines.slice(at).some(filled);
 const joined = !open && rowOf(of.lines[at - 1]) !== null && rowOf(of.lines[at - 1]) === rowOf(put[0]);
 return { note: joined ? [...of.lines.slice(0, at), ...put, ...of.lines.slice(at)].join('\n') : putIn(of, at, put), what };
}

/** The whole lines these words stand in: a word more on one of them can turn what it says. @param {string} note @param {unknown} old */
export const linesWith = (note, old) => { const words = plainLines(String(old ?? '')); const at = note.indexOf(words); const end = note.indexOf('\n', at + words.length); return note.slice(note.lastIndexOf('\n', at - 1) + 1, end < 0 ? undefined : end); };
/** Details with words that are there once changed for others. @param {string} note @param {{old:unknown,with:unknown}} ask @returns {Changed} */
export function changeWords(note, { old, with: put }) {
 const words = plainLines(String(old ?? '')); if (!words.trim()) return { why: 'noWords' };
 const at = note.indexOf(words); if (at < 0) return { why: 'oldMissing' }; if (note.indexOf(words, at + 1) >= 0) return { why: 'oldTwice' };
 const line = note.slice(0, at).split('\n').length - 1; const head = headsIn(note).heads.findLast(one => one.at <= line);
 return { note: `${note.slice(0, at)}${plainLines(String(put ?? ''))}${note.slice(at + words.length)}`, what: head?.words ?? '' };
}
