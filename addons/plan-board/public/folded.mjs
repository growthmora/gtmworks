// Text as the board's filter and search compare it (#1390): lower case, and with the marks a person may or may not type
// left out, so a word is found however it was written. Latin accents go (é is e); in Arabic the short vowels and the
// other marks over and under a letter (tashkeel), the tatweel that stretches a word, and the hamza over or under an alef
// (or a madda on it: all are the bare alef), which NFKD writes as a mark after the letter; alef wasla is alef, alef maqsura is ya and teh marbuta is ha,
// a hamza on its own is left out, the Persian keyboard's ya and kaf are the Arabic ones, the digits of either keyboard are
// one digit, and the direction marks a phone leaves in copied text are nothing; and a name in
// Abd is one word however it was spaced (Abd Allah and Abdallah). The rest of gtmworks compares them so too
// (lib/arabic-search.mjs). The page folds a card's words with `folded`, and the store folds a column the same way in SQL with `foldedSql` (store/search.mjs). This file imports nothing.

/** The marks left out, as a class of a regular expression both JavaScript and PostgreSQL read. */
const marks='[\\u0300-\\u036f\\u064b-\\u065f\\u0670\\u0640\\u0621\\u200b-\\u200f\\u202a-\\u202e\\u2066-\\u2069\\ufeff]';
const markPattern=new RegExp(marks,'gu');
/** The letters and digits written one way or the other, and the one each is read as. */
const from='ٱىةیک'+'٠١٢٣٤٥٦٧٨٩'+'۰۱۲۳۴۵۶۷۸۹', to='ايهيك'+'0123456789'+'0123456789';
/** Abd before a name with its article, as written apart and as one word. */
const apart='\u0639\u0628\u062f \u0627\u0644', together='\u0639\u0628\u062f\u0627\u0644';
const otherWay=new RegExp(`[${from}]`,'gu');

/** Text folded for comparing. @param {unknown} text */
export const folded=text=>String(text??'').toLowerCase().normalize('NFKD').replace(markPattern,'').replace(otherWay,letter=>to[from.indexOf(letter)]).replaceAll(apart,together);

/** What a person typed, folded as it is looked for: without the article of its first word, which the text may not carry
 * ("the campaign" finds "Ramadan campaign"), and with nothing at its ends. @param {unknown} typed */
export const sought=typed=>folded(typed).trim().replace(/^\u0627\u0644(?=[\u0621-\u064a]{3})/u,'');

/** Whether a text holds what a person typed to find it: as typed, or each of its words, in any order. @param {unknown} text @param {string} typed */
export const holds=(text,typed)=>{ const inside=folded(text); return folded(typed).trim().split(/\s+/).every(word=>inside.includes(sought(word))); };

/** Where in a text the first word a person typed is, as written: [start, end], or null. @param {string} text @param {string} typed @returns {[number,number]|null} */
export function foundAt(text,typed) {
 const wanted=sought(folded(typed).trim().split(/\s+/)[0]); if(!wanted) return null;
 let inside=''; /** @type {number[]} */ const places=[]; let at=0;
 for(const letter of text) { const as=folded(letter); inside+=as; for(let unit=0;unit<as.length;unit++) places.push(at); at+=letter.length; }
 const start=inside.indexOf(wanted); if(start<0) return null;
 // Up to where the next letter found starts, so the marks over the last one are its own.
 return [places[start],places[start+wanted.length]??text.length];
}

/** An SQL text expression folded as `folded` folds text: an empty text for null. @param {string} column */
export const foldedSql=column=>`replace(translate(regexp_replace(normalize(lower(coalesce(${column},'')),NFKD),'${marks}','','g'),'${from}','${to}'),'${apart}','${together}')`;

/** A text's %, _ and \ as only themselves in an SQL `like` pattern. @param {string} text */
export const likeText=text=>text.replace(/[%_\\]/g,mark=>`\\${mark}`);

/** What a person typed as the SQL `like` patterns that each find one of its words anywhere. @param {unknown} typed */
export const likes=typed=>folded(typed).trim().split(/\s+/).map(word=>`%${likeText(sought(word))}%`);

const collator=new Intl.Collator('en',{numeric:true,sensitivity:'base'});
/** The order of two names: as they are read, so Ahmed with a bare alef stands with Ahmed with a hamza on it and not after Esraa, and then as they are written.
 * @param {unknown} one @param {unknown} other */
export const compareNames=(one,other)=>collator.compare(folded(one),folded(other))||collator.compare(String(one??''),String(other??''));
/** The same order in SQL, for `order by`. @param {string} column */
export const nameOrder=column=>`${foldedSql(column)},${column}`;
