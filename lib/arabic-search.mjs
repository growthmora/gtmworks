// How a search in the interface compares text (the reference's arNorm, design-reference/app.js): case aside, and in
// Arabic without its marks or tatweel, with every hamza seat read as its letter (over or under alef, or a madda on it, as alef, on waw as waw, on ya as ya) and a
// hamza on its own left out, alef wasla as alef, alef maqsura as ya and teh marbuta as ha. The digits of either keyboard
// are one digit (2026 in either), the Persian keyboard's ya and kaf are the Arabic ones, and the direction marks a phone
// leaves in copied text are nothing. Runs of spaces are one space, and the ends are trimmed. Both sides of a comparison go
// through it. A name in Abd is one word however it was spaced (Abd Allah and Abdallah). The Plan board's own (addons/plan-board/public/folded.mjs) reads the same letters the same way.
const letters = { 0x671: 0x627, 0x649: 0x64A, 0x629: 0x647, 0x6CC: 0x64A, 0x6A9: 0x643 };
// Abd and the article after it, as one word.
const abd = String.fromCharCode(0x639, 0x628, 0x62f, 0x627, 0x644);
export const searchFold = text => String(text).toLowerCase().normalize('NFKD').replace(/[\u064b-\u065f\u0670\u0640\u0621\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
  .replace(/[ٱىةیک]/g, letter => String.fromCharCode(letters[letter.charCodeAt(0)])).replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 15))
  .replace(/\s+/g, ' ').replace(/\u0639\u0628\u062f \u0627\u0644/g, abd).trim();

const wordChar = /[\p{L}\p{N}]/u;
// What Arabic writes joined to the front of a word: "and" or "so", then "in", "as" or "for", then the article, whose alef
// goes after "for" ("for the campaign" is lam, lam and the word); and Abd, to the name after it. A name may carry them and the search leave them out, or the other way round for the article.
const joined = /^[\u0648\u0641]?(?:\u0639\u0628\u062f(?:\u0627\u0644)?|[\u0628\u0643]?\u0627\u0644|\u0644\u0644|[\u0628\u0643\u0644])?$/;
const article = /^\u0627\u0644(?=[\u0621-\u064a]{3})/;

/** Where `word` (already folded) starts a word of `folded`, or -1; an Arabic one also after what is joined to its front.
 * @param {string} folded @param {string} word */
function wordStart(folded, word) {
 for (let at = folded.indexOf(word); at >= 0; at = folded.indexOf(word, at + 1)) if (at === 0 || !wordChar.test(folded[at - 1])) return at;
 if (!/^[\u0621-\u064a]{2}/.test(word)) return -1;
 for (let at = folded.indexOf(word); at >= 0; at = folded.indexOf(word, at + 1)) {
  let start = at; while (start > 0 && at - start < 5 && wordChar.test(folded[start - 1])) start--;
  // One letter alone joins to a word of three letters or more, so a search for "reply" (reh, dal) is not answered with "roses" (waw, reh, dal).
  if (joined.test(folded.slice(start, at)) && (at - start > 1 || word.length > 2)) return at;
 }
 return -1;
}

/** Where a word a person typed starts a word of `folded`: its [start, end] there, or null. Both are already folded.
 * @param {string} folded @param {string} word @returns {[number, number]|null} */
export function typedWordSpan(folded, word) {
 for (const wanted of new Set([word, word.replace(article, '')])) { const at = wordStart(folded, wanted); if (at >= 0) return [at, at + wanted.length]; }
 return null;
}

/** Whether every word typed in `query` starts a word of `text` (#3236), an Arabic word with or without its article and what
 * is joined to it, so "ads" never matches inside "reads" while "ads" in Arabic still finds "with the ads", one word there, and "the campaign" finds
 * "Ramadan campaign". An empty query matches everything.
 * @param {unknown} text @param {unknown} query */
export function startsWords(text, query) {
 const folded = searchFold(text ?? '');
 return searchFold(query ?? '').split(' ').filter(Boolean).every(word => typedWordSpan(folded, word) !== null);
}

/** Whether `query` is somewhere in `text`, part of a word included, or every word typed starts a word of it, in any order,
 * a number as a whole one ("plan 0" is no plan 10 whose id holds a 0). An empty query matches everything.
 * @param {unknown} text @param {unknown} query */
export function holdsWords(text, query) {
 const folded = searchFold(text ?? ''), typed = searchFold(query ?? '');
 return folded.includes(typed.replace(article, '')) || typed.split(' ').every(word => {
  const span = typedWordSpan(folded, word);
  return span !== null && !(/^[0-9]+$/.test(word) && wordChar.test(folded[span[1]] ?? ''));
 });
}

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
/** The order of two names: as they are read, so Ahmed with a bare alef stands with Ahmed with a hamza on it and not after Esraa, and then as they are written.
 * @param {unknown} one @param {unknown} other */
export const compareNames = (one, other) => collator.compare(searchFold(one ?? ''), searchFold(other ?? '')) || collator.compare(String(one ?? ''), String(other ?? ''));
