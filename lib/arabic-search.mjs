// How a search in the interface compares text (the reference's arNorm, design-reference/app.js): case aside, and in
// Arabic without its marks or tatweel, with every hamza seat read as its letter (أ إ آ as alef, ؤ as waw, ئ as ya), alef
// wasla as alef, alef maqsura as ya and teh marbuta as ha. Runs of spaces are one space, and the ends are trimmed.
// Both sides of a comparison go through it: the Apps search (#201) and Find a setting (#613).
const letters = { 0x671: 0x627, 0x649: 0x64A, 0x629: 0x647 };
export const searchFold = text => String(text).toLowerCase().normalize('NFKD').replace(/[ً-ٰٟـ]/g, '')
  .replace(/[ٱىة]/g, letter => String.fromCharCode(letters[letter.charCodeAt(0)])).replace(/\s+/g, ' ').trim();

const wordChar = /[\p{L}\p{N}]/u;
// The Arabic article (alef, lam), which a word typed without it may follow.
const article = String.fromCharCode(0x627, 0x644);

/** Where `word` (already folded) starts a word of `folded`, or -1. @param {string} folded @param {string} word */
function wordStart(folded, word) {
 for (let at = folded.indexOf(word); at >= 0; at = folded.indexOf(word, at + 1)) if (at === 0 || !wordChar.test(folded[at - 1])) return at;
 return -1;
}

/** The same for a word a person typed: an Arabic one is also found after its article ال, which its name may carry
 * and the search leave out. @param {string} folded @param {string} word */
export function typedWordStart(folded, word) {
 const at = wordStart(folded, word);
 if (at >= 0 || !word || word.startsWith(article)) return at;
 const after = wordStart(folded, `${article}${word}`);
 return after < 0 ? -1 : after + article.length;
}

/** Whether every word typed in `query` starts a word of `text` (#3236), an Arabic word also after its article ال, so
 * "ads" never matches inside "reads" while «اعلانات» still finds «الإعلانات». An empty query matches everything.
 * @param {unknown} text @param {unknown} query */
export function startsWords(text, query) {
 const folded = searchFold(text ?? '');
 return searchFold(query ?? '').split(' ').filter(Boolean).every(word => typedWordStart(folded, word) >= 0);
}
