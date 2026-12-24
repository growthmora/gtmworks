// Text as the board's filter and search compare it (#1390): lower case, and with the marks a person may or may not type
// left out, so a word is found however it was written. Latin accents go (é is e); in Arabic the short vowels and the
// other marks over and under a letter (tashkeel), the tatweel that stretches a word, and the hamza over or under an alef
// (أ إ آ are ا), which NFKD writes as a mark after the letter; alef wasla is alef, alef maqsura is ya and teh marbuta is ha,
// as the rest of gtmworks compares them (lib/arabic-search.mjs). The page folds a card's words with `folded`, and the
// store folds a column the same way in SQL with `foldedSql` (store/search.mjs). This file imports nothing.

/** The marks left out, as a class of a regular expression both JavaScript and PostgreSQL read. */
const marks='[\\u0300-\\u036f\\u064b-\\u065f\\u0670\\u0640]';
const markPattern=new RegExp(marks,'gu');
/** The letters written one way or the other, and the one each is read as. */
const from='ٱىة', to='ايه';

/** Text folded for comparing. @param {unknown} text */
export const folded=text=>String(text??'').toLowerCase().normalize('NFKD').replace(markPattern,'').replace(/[ٱىة]/g,letter=>to[from.indexOf(letter)]);

/** Whether a text holds what a person typed to find it, both folded. @param {unknown} text @param {string} typed */
export const holds=(text,typed)=>folded(text).includes(folded(typed).trim());

/** An SQL text expression folded as `folded` folds text: an empty text for null. @param {string} column */
export const foldedSql=column=>`translate(regexp_replace(normalize(lower(coalesce(${column},'')),NFKD),'${marks}','','g'),'${from}','${to}')`;
