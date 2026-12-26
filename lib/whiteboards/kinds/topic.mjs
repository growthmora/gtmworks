import { colorOf, linkOf, wordsOf } from '../clean.mjs';
import { joinOf } from '../joins.mjs';
import { levelOf } from '../levels.mjs';

// A node of the mind map (#5050): its title, a longer note (its details, in Markdown, #5207), a link and a colour. `hue` is the colour a main branch was
// given when it was made, `color` one a person chose, `level` what it is for (#5239, ../levels.mjs), `side` the side of the central topic it grows on, `folded` whether
// its branch is hidden, `join` the Task or Plan card it became (#5053, ../joins.mjs),
// `past` the one it was last joined to before a person unjoined it, so a Task made of it again is a new one (#5149, ../tasks.mjs).
/** The most a node's title holds, in letters, and its details. */
export const longestTitle = 500;
export const longestNote = 10_000;
/** The same as the database counts a thing, whose letters are of one to four bytes. */
const largestNote = 30_000;
/** How many letters are to be taken off the end of these details for a node to keep them; 0 when it keeps them all. @param {string} note */
export function noteOver(note) {
 let letters = 0; let bytes = 0; let kept = 0;
 for (const letter of note.trim()) { const code = /** @type {number} */ (letter.codePointAt(0)); letters += 1; bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4; if (letters <= longestNote && bytes <= largestNote) kept = letters; }
 return letters - kept;
}
/** @type {import('../kinds.mjs').Kind} */
export const topic = {
 kind: 'topic',
 tree: true,
 clean: data => ({
  title: wordsOf(data.title, longestTitle), note: wordsOf(data.note, longestNote, true), link: linkOf(data.link),
  color: colorOf(data.color), hue: colorOf(data.hue), level: levelOf(data.level),
  side: data.side === 'left' || data.side === 'right' ? data.side : null, folded: data.folded === true ? true : null, join: joinOf(data.join), past: joinOf(data.past),
 }),
};
